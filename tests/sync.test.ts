/**
 * اختبار تكامل: 3 أجهزة بتتزامن عن طريق نسخة محلية من سيرفر المزامنة.
 * شغّل السيرفر الأول:  cd relay && npx wrangler dev --port 8787
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCourse, createYear, setScore, upsertStudent, updateCourse, studentEntityId } from '../src/shared/actions';
import { DEFAULT_CONFIG } from '../src/shared/grading';
import { Store } from '../src/main/store';
import { SyncEngine } from '../src/main/sync';
import { encrypt } from '../src/main/crypto';
import type { Op } from '../src/shared/types';

const RELAY = process.env.RELAY_URL ?? 'http://localhost:8787';

async function relayUp(): Promise<boolean> {
  try {
    return (await fetch(`${RELAY}/v1/health`)).ok;
  } catch {
    return false;
  }
}

function device(name: string) {
  const dir = mkdtempSync(join(tmpdir(), 'marsad-test-'));
  const store = new Store(join(dir, 'data.db'));
  store.updateSettings({ deviceName: name });
  const sync = new SyncEngine(store, () => RELAY, { sockets: false, pollMs: 3_600_000 });
  return { store, sync };
}

const up = await relayUp();

describe.skipIf(!up)('مزامنة بين أكتر من جهاز', () => {
  const A = device('د. أحمد');
  const B = device('م. سارة');
  const C = device('م. خالد');
  let yearId = '';
  let courseId = '';
  const course = () => A.store.course(courseId)!;

  beforeAll(() => {
    const y = createYear('2025/2026');
    yearId = y.id;
    A.store.mutate(y.changes);
    const c = createCourse(yearId, { name: 'مبادئ المحاسبة', code: 'acc101', instructor: 'د. أحمد', config: DEFAULT_CONFIG });
    courseId = c.id;
    A.store.mutate(c.changes);
    for (const [sid, name] of [
      ['1001', 'علي محمود'],
      ['1002', 'منى حسن'],
      ['1003', 'يوسف إبراهيم'],
    ]) {
      A.store.mutate(upsertStudent(course(), { studentId: sid, name, program: 'محاسبة' }));
    }
    const s1 = A.store.getCourse(courseId)!.students[0];
    A.store.mutate([setScore(s1, 'q0', 4), setScore(s1, 'a0', 5)]);
  });

  afterAll(() => {
    for (const d of [A, B, C]) {
      d.sync.stop();
      d.store.close();
    }
  });

  let courseShare = '';
  let yearShare = '';
  let bMember = '';

  it('المالك يشارك المادة ويدعو زميل بصلاحية محددة', async () => {
    const info = await A.sync.createShare('course', courseId);
    courseShare = info.id;
    const inv = await A.sync.inviteMember(courseShare, 'م. سارة', { grades: 'assigned', roster: false, settings: false });
    bMember = inv.memberId;
    A.store.mutate(updateCourse(course(), { work: { q0: [bMember], q1: [] } }));
    await A.sync.syncNow();
    expect(A.store.share(courseShare)!.status).toBe('ok');
    expect(A.store.pendingCount(courseShare)).toBe(0);

    const joined = await B.sync.joinShare(inv.code);
    expect(joined.role).toBe('member');
    const data = B.store.getCourse(courseId)!;
    expect(data.course.name).toBe('مبادئ المحاسبة');
    expect(data.year.name).toBe('2025/2026');
    expect(data.students.map((s) => s.name)).toEqual(['علي محمود', 'منى حسن', 'يوسف إبراهيم']);
    expect(data.students[0].quiz[0]).toBe(4);
    expect(data.access.role).toBe('member');
    expect(data.access.perms.grades).toBe('assigned');
    expect(B.store.listYears()[0].receivedFrom).toBe('د. أحمد');
  });

  it('الكود ميتستخدمش مرتين', async () => {
    const code = A.sync.inviteCode(bMember)!;
    await expect(C.sync.joinShare(code)).rejects.toThrow(/اتستخدم/);
  });

  it('الزميل يرصد التقييم المخصص له بس', async () => {
    const s2 = B.store.getCourse(courseId)!.students[1];
    const r = B.store.mutate([setScore(s2, 'q0', 3), setScore(s2, 'q1', 5)]);
    expect(r.applied).toBe(1);
    expect(r.rejected).toHaveLength(1);
    const r2 = B.store.mutate(upsertStudent(course(), { studentId: '9999', name: 'دخيل', program: 'عام' }));
    expect(r2.applied).toBe(0);
    await B.sync.syncNow();
    await A.sync.syncNow();
    const onA = A.store.getCourse(courseId)!.students[1];
    expect(onA.quiz[0]).toBe(3);
    expect(onA.quiz[1]).toBeNull();
    const audit = A.store.getAudit({ courseId }).entries;
    expect(audit[0].n).toBe('م. سارة');
    expect(audit[0].remote).toBe(true);
  });

  it('لو الاتنين عدلوا نفس الخانة وهما أوفلاين: آخر تعديل يكسب في الجهازين', async () => {
    const sA = A.store.getCourse(courseId)!.students[2];
    A.store.mutate([setScore(sA, 'q0', 1)]);
    await new Promise((r) => setTimeout(r, 15));
    const sB = B.store.getCourse(courseId)!.students[2];
    B.store.mutate([setScore(sB, 'q0', 2)]);
    await A.sync.syncNow();
    await B.sync.syncNow();
    await A.sync.syncNow();
    expect(A.store.getCourse(courseId)!.students[2].quiz[0]).toBe(2);
    expect(B.store.getCourse(courseId)!.students[2].quiz[0]).toBe(2);
    // تعديل أحمد الأقدم وصل لسارة متأخر: بيتسجل في السجل بس من غير ما يتطبق
    const lost = B.store.getAudit({ courseId }).entries.find((e) => e.v === 1 && e.f === 'q0');
    expect(lost?.applied).toBe(false);
    expect(lost?.n).toBe('د. أحمد');
  });

  it('مشاركة السنة كاملة مع جهاز تالت، والتعديلات توصل للكل عن طريق المالك', async () => {
    const info = await A.sync.createShare('year', yearId);
    yearShare = info.id;
    const inv = await A.sync.inviteMember(yearShare, 'م. خالد', { grades: 'all', roster: true, settings: true });
    await A.sync.syncNow();
    await C.sync.joinShare(inv.code);
    const years = C.store.listYears();
    expect(years).toHaveLength(1);
    expect(C.store.getYear(yearId)!.courses).toHaveLength(1);
    expect(C.store.getYear(yearId)!.access.role).toBe('member');

    // خالد يضيف مادة جديدة ويعدّل درجة في المادة المشتركة
    const c2 = createCourse(yearId, { name: 'اقتصاد', code: 'eco', instructor: '', config: DEFAULT_CONFIG });
    expect(C.store.mutate(c2.changes).applied).toBeGreaterThan(0);
    const s = C.store.getCourse(courseId)!.students[0];
    C.store.mutate([setScore(s, 'q1', 5)]);
    await C.sync.syncNow();
    await A.sync.syncNow(); // المالك يستلم ويوصّل لمشاركة المادة
    await A.sync.syncNow();
    await B.sync.syncNow();
    expect(A.store.getYear(yearId)!.courses.map((c) => c.name).sort()).toEqual(['اقتصاد', 'مبادئ المحاسبة'].sort());
    expect(B.store.getCourse(courseId)!.students[0].quiz[1]).toBe(5);
    // سارة مشاركة في المادة بس: المادة الجديدة متوصلهاش
    expect(B.store.getYear(yearId)!.courses).toHaveLength(1);
  });

  it('تعديل مزوّر من جهاز متلاعب فيه بيترفض', async () => {
    const sh = B.store.share(courseShare)!;
    const id = studentEntityId(courseId, '1001');
    const forged: Op = {
      id: crypto.randomUUID(),
      e: 'student',
      i: id,
      f: 'name',
      v: 'اسم مزور',
      t: '0zzzzzzzz.0000.hacker',
      y: yearId,
      c: courseId,
      s: null,
      a: 'hacker',
      n: 'هاكر',
    };
    await B.sync.relay.push(courseShare, { memberId: sh.member_id, token: sh.token }, [encrypt(sh.key, courseShare, [forged])]);
    await A.sync.syncNow();
    expect(A.store.getCourse(courseId)!.students[0].name).toBe('علي محمود');
  });

  it('إلغاء صلاحية زميل', async () => {
    await A.sync.revokeMember(courseShare, bMember);
    await B.sync.syncNow();
    expect(B.store.share(courseShare)!.status).toBe('revoked');
    expect(B.store.getCourse(courseId)!.access.role).toBe('readonly');
    const s = B.store.getCourse(courseId)!.students[0];
    expect(B.store.mutate([setScore(s, 'q0', 0)]).applied).toBe(0);
    // يقدر يحتفظ بنسخة مستقلة
    await B.sync.leaveShare(courseShare, false);
    expect(B.store.getCourse(courseId)!.access.role).toBe('owner');
  });

  it('إيقاف مشاركة السنة', async () => {
    await A.sync.deleteShare(yearShare);
    await C.sync.syncNow();
    expect(C.store.share(yearShare)!.status).toBe('deleted');
    await C.sync.leaveShare(yearShare, true);
    expect(C.store.listYears()).toHaveLength(0);
  });
});
