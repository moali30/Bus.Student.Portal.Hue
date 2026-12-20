import { describe, expect, it } from 'vitest';
import { decodeInvite, decrypt, encodeInvite, encrypt, newInviteSecret, newShareKey } from '../src/main/crypto';
import {
  DEFAULT_CONFIG,
  courseStats,
  normalizeStudentId,
  parseScoreInput,
  quizTotal,
  sectionAllAbsent,
  studentTotal,
} from '../src/shared/grading';
import { Hlc } from '../src/shared/hlc';
import { canWrite } from '../src/shared/permissions';
import type { Student } from '../src/shared/types';

function student(quiz: Student['quiz'], assignment: Student['assignment'], bonus: Student['bonus'] = null): Student {
  return { id: 'x', courseId: 'c', yearId: 'y', studentId: '1', name: 'n', program: '', quiz, assignment, bonus, meta: {} };
}

describe('حساب الدرجات (نفس البرنامج القديم)', () => {
  it('أفضل 3 من 5 كويزات + أفضل 2 من 4 تكليفات + البونص', () => {
    const s = student([5, 4, 3, 2, 1], [5, 3, null, 'غ'], 1.5);
    expect(studentTotal(s, DEFAULT_CONFIG)).toBe(5 + 4 + 3 + 5 + 3 + 1.5);
  });

  it('الدرجات العظمى المختلفة لكل كويز بتتحول لنفس المقياس', () => {
    const cfg = { ...DEFAULT_CONFIG, quizIndividualMaxScores: [10, 5, 5, 5, 5], quizBestOf: 1 };
    expect(quizTotal([10, 0, 0, 0, 0], cfg)).toBe(5);
    expect(quizTotal([6, 0, 0, 0, 0], cfg)).toBe(3);
  });

  it('البونص مش بيتحسب لو مقفول', () => {
    expect(studentTotal(student([5, 5, 5, 0, 0], [5, 5, 0, 0], 3), { ...DEFAULT_CONFIG, enableBonus: false })).toBe(25);
  });

  it('قراءة الخانة', () => {
    expect(parseScoreInput('٤٫٥', 5)).toEqual({ ok: true, value: 4.5 });
    expect(parseScoreInput('غ', 5)).toEqual({ ok: true, value: 'غ' });
    expect(parseScoreInput('', 5)).toEqual({ ok: true, value: null });
    expect(parseScoreInput('6', 5).ok).toBe(false);
    expect(parseScoreInput('-1', 5).ok).toBe(false);
    expect(parseScoreInput('abc', 5).ok).toBe(false);
  });

  it('الغياب في الكشف', () => {
    expect(sectionAllAbsent([null, 'غ', null], 3)).toBe(true);
    expect(sectionAllAbsent([null, 0, null], 3)).toBe(false);
  });

  it('رقم الجلوس من Excel', () => {
    expect(normalizeStudentId(2024001)).toBe('2024001');
    expect(normalizeStudentId('2024001.0')).toBe('2024001');
    expect(normalizeStudentId(' ٢٠٢٤ ')).toBe('2024');
  });

  it('الإحصائيات', () => {
    const st = courseStats(
      [student([5, 5, 5, 5, 5], [5, 5, 5, 5]), student([1, 1, 1, null, null], [1, 1, null, null]), student([], [])],
      DEFAULT_CONFIG,
    );
    expect(st.count).toBe(3);
    expect(st.passCount).toBe(1);
    expect(st.max).toBe(25);
    expect(st.atRisk).toHaveLength(2);
  });
});

describe('الساعة والصلاحيات والتشفير', () => {
  it('الساعة بتزيد حتى لو الوقت ثابت', () => {
    const h = new Hlc('dev', () => 1000);
    const a = h.tick();
    const b = h.tick();
    expect(b > a).toBe(true);
    h.receive(new Hlc('other', () => 5000).tick());
    expect(h.tick() > '00000003w').toBe(true);
  });

  it('صلاحيات التوزيع', () => {
    const ctx = { perms: { grades: 'assigned' as const, roster: false, settings: false }, memberIds: ['m1'], work: { q0: ['m1'] }, yearScope: false };
    expect(canWrite(ctx, 'student', 'q0')).toBe(true);
    expect(canWrite(ctx, 'student', 'q1')).toBe(false);
    expect(canWrite(ctx, 'student', 'name')).toBe(false);
    expect(canWrite(ctx, 'course', 'config')).toBe(false);
    expect(canWrite({ ...ctx, perms: { grades: 'all', roster: true, settings: true } }, 'year', 'name')).toBe(false);
  });

  it('كود الدعوة والتشفير', () => {
    const key = newShareKey();
    const p = {
      shareId: crypto.randomUUID(),
      memberId: crypto.randomUUID(),
      inviteSecret: newInviteSecret(),
      key,
    };
    const code = encodeInvite(p);
    expect(code.startsWith('HUE1-')).toBe(true);
    expect(decodeInvite(`  ${code}\n`)).toEqual(p);
    expect(decodeInvite('HUE1-abc')).toBeNull();
    const ct = encrypt(key, 'share', [{ a: 'درجة' }]);
    expect(decrypt(key, 'share', ct)).toEqual([{ a: 'درجة' }]);
    expect(() => decrypt(key, 'other', ct)).toThrow();
    expect(() => decrypt(newShareKey(), 'share', ct)).toThrow();
  });
});
