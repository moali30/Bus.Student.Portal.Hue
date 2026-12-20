/**
 * قاعدة البيانات المحلية (SQLite مدمجة في Electron/Node).
 *
 * كل البيانات متخزنة كحقول: (نوع الكيان، المعرّف، الحقل) ← قيمة + ختم زمني.
 * أي تعديل (محلي أو جاي من جهاز تاني) بيتسجل في oplog (سجل التعديلات)،
 * وبيتطبق على fields لو ختمه أحدث (آخر تعديل يفضل).
 * التعديلات المحلية اللي محتاجة تتبعت لمشاركات بتتحط في outbox.
 */
import { DEFAULT_RELAY_URL } from '../shared/config';
import { randomUUID } from 'node:crypto';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { assessmentLabel, normalizeConfig, DEFAULT_PROGRAMS, getScore, isEmpty, assessments } from '../shared/grading';
import { Hlc, hlcTime } from '../shared/hlc';
import { canWrite, mergePerms, type PermContext } from '../shared/permissions';
import {
  FULL_PERMS,
  NO_PERMS,
  type Access,
  type AuditEntry,
  type Change,
  type ChangeEvent,
  type Course,
  type CourseData,
  type CourseSummary,
  type EntityType,
  type FieldMeta,
  type Member,
  type MemberPerms,
  type MutateResult,
  type Op,
  type Score,
  type Settings,
  type ShareInfo,
  type ShareRole,
  type ShareScopeType,
  type ShareStatus,
  type Student,
  type Year,
  type YearData,
  type YearSummary,
} from '../shared/types';

export { DEFAULT_RELAY_URL };

export interface ShareRow {
  id: string;
  role: ShareRole;
  scope_type: ShareScopeType;
  scope_id: string;
  year_id: string | null;
  key: string;
  member_id: string;
  token: string;
  owner_member_id: string | null;
  last_seq: number;
  status: ShareStatus;
  error: string | null;
  last_sync_at: number | null;
  created_at: number;
}

interface FieldRow {
  e: EntityType;
  i: string;
  f: string;
  v: string;
  t: string;
  a: string;
  n: string;
  y: string | null;
  c: string | null;
  s: string | null;
  op: string;
}

interface Entity {
  id: string;
  fields: Record<string, unknown>;
  meta: Record<string, FieldMeta>;
  y: string | null;
  c: string | null;
  s: string | null;
}

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS fields (
  e TEXT NOT NULL, i TEXT NOT NULL, f TEXT NOT NULL,
  v TEXT NOT NULL, t TEXT NOT NULL, a TEXT NOT NULL, n TEXT NOT NULL,
  y TEXT, c TEXT, s TEXT, op TEXT NOT NULL,
  PRIMARY KEY (e, i, f)
);
CREATE INDEX IF NOT EXISTS fields_c ON fields (c, e);
CREATE INDEX IF NOT EXISTS fields_y ON fields (y, e);
CREATE INDEX IF NOT EXISTS fields_s ON fields (s);
CREATE TABLE IF NOT EXISTS oplog (
  id TEXT PRIMARY KEY,
  e TEXT NOT NULL, i TEXT NOT NULL, f TEXT NOT NULL, v TEXT NOT NULL, t TEXT NOT NULL,
  a TEXT NOT NULL, n TEXT NOT NULL, y TEXT, c TEXT, s TEXT,
  prev TEXT, applied INTEGER NOT NULL, src TEXT NOT NULL, mid TEXT, at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS oplog_c ON oplog (c, at);
CREATE INDEX IF NOT EXISTS oplog_y ON oplog (y, at);
CREATE TABLE IF NOT EXISTS outbox (share TEXT NOT NULL, op TEXT NOT NULL, PRIMARY KEY (share, op));
CREATE TABLE IF NOT EXISTS shares (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL,
  scope_type TEXT NOT NULL,
  scope_id TEXT NOT NULL,
  year_id TEXT,
  key TEXT NOT NULL,
  member_id TEXT NOT NULL,
  token TEXT NOT NULL,
  owner_member_id TEXT,
  last_seq INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  error TEXT,
  last_sync_at INTEGER,
  created_at INTEGER NOT NULL
);
`;

const SETTINGS_DEFAULTS: Omit<Settings, 'deviceId'> = {
  deviceName: '',
  relayUrl: DEFAULT_RELAY_URL,
  printUniversity: 'Horus University Egypt',
  printUniversityAr: 'جامعة حورس - مصر',
  printFaculty: 'Faculty of Business Administration',
  printFacultyAr: 'كلية إدارة الأعمال',
  printCommittee: 'لجنة القياس والتقويم',
  printLogoText: 'HUE',
  printLanguage: 'en',
};

function parseJson(text: string | null | undefined): unknown {
  if (text === null || text === undefined) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const INACTIVE: ShareStatus[] = ['revoked', 'deleted'];

export class Store {
  readonly db: DatabaseSync;
  readonly deviceId: string;
  private hlc: Hlc;
  private listeners = new Set<(e: ChangeEvent) => void>();
  private outboxListeners = new Set<(shareIds: string[]) => void>();
  private stmts: Record<string, StatementSync> = {};

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(SCHEMA);
    let deviceId = this.getSetting<string>('deviceId');
    if (!deviceId) {
      deviceId = randomUUID().replace(/-/g, '').slice(0, 16);
      this.setSetting('deviceId', deviceId);
    }
    this.deviceId = deviceId;
    this.hlc = new Hlc(deviceId);
    // لو ساعة الجهاز رجعت لورا: نكمل من آخر ختم اتسجل
    const lastT = (this.db.prepare('SELECT MAX(t) AS t FROM oplog').get() as { t: string | null } | undefined)?.t;
    if (lastT) this.hlc.receive(lastT);
  }

  close() {
    this.db.close();
  }

  private stmt(sql: string): StatementSync {
    let s = this.stmts[sql];
    if (!s) {
      s = this.db.prepare(sql);
      this.stmts[sql] = s;
    }
    return s;
  }

  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  onChange(fn: (e: ChangeEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onOutbox(fn: (shareIds: string[]) => void): () => void {
    this.outboxListeners.add(fn);
    return () => this.outboxListeners.delete(fn);
  }

  emit(e: ChangeEvent) {
    for (const fn of this.listeners) fn(e);
  }

  // ───────────────────────── الإعدادات ─────────────────────────

  getSetting<T>(key: string): T | undefined {
    const row = this.stmt('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
    return row ? (parseJson(row.value) as T) : undefined;
  }

  setSetting(key: string, value: unknown) {
    this.stmt('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(
      key,
      JSON.stringify(value),
    );
  }

  getSettings(): Settings {
    const s: Record<string, unknown> = { deviceId: this.deviceId };
    for (const [k, def] of Object.entries(SETTINGS_DEFAULTS)) {
      const v = this.getSetting(k);
      s[k] = v === undefined || v === null || (k === 'relayUrl' && !v) ? def : v;
    }
    return s as unknown as Settings;
  }

  updateSettings(patch: Partial<Settings>) {
    for (const [k, v] of Object.entries(patch)) {
      if (k === 'deviceId' || !(k in SETTINGS_DEFAULTS)) continue;
      this.setSetting(k, v);
    }
    this.emit({ years: [], courses: [], shares: false, all: true });
  }

  get deviceName(): string {
    return this.getSetting<string>('deviceName') || 'بدون اسم';
  }

  // ───────────────────────── المشاركات ─────────────────────────

  shares(): ShareRow[] {
    return this.stmt('SELECT * FROM shares ORDER BY created_at').all() as unknown as ShareRow[];
  }

  share(id: string): ShareRow | undefined {
    return this.stmt('SELECT * FROM shares WHERE id = ?').get(id) as unknown as ShareRow | undefined;
  }

  insertShare(row: Omit<ShareRow, 'last_seq' | 'error' | 'last_sync_at'>) {
    this.stmt(
      `INSERT INTO shares (id, role, scope_type, scope_id, year_id, key, member_id, token, owner_member_id, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id,
      row.role,
      row.scope_type,
      row.scope_id,
      row.year_id,
      row.key,
      row.member_id,
      row.token,
      row.owner_member_id,
      row.status,
      row.created_at,
    );
  }

  updateShare(id: string, patch: Partial<Pick<ShareRow, 'last_seq' | 'status' | 'error' | 'last_sync_at' | 'year_id' | 'owner_member_id'>>) {
    const keys = Object.keys(patch) as (keyof typeof patch)[];
    if (!keys.length) return;
    const sql = `UPDATE shares SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`;
    this.db.prepare(sql).run(...keys.map((k) => patch[k] as string | number | null), id);
  }

  private activeShares(): ShareRow[] {
    return this.shares().filter((s) => !INACTIVE.includes(s.status));
  }

  /** هل المشاركة بتغطي التعديل ده؟ */
  covers(sh: ShareRow, op: Pick<Op, 'e' | 'i' | 'y' | 'c' | 's'>): boolean {
    if (op.e === 'member') return op.s === sh.id;
    if (sh.scope_type === 'year') {
      if (op.y !== sh.scope_id) return false;
      return op.e !== 'year' || op.i === sh.scope_id;
    }
    if (op.e === 'year') return !!sh.year_id && op.i === sh.year_id && op.y === sh.year_id;
    if (op.c !== sh.scope_id) return false;
    if (sh.year_id && op.y !== sh.year_id) return false;
    return op.e !== 'course' || op.i === sh.scope_id;
  }

  members(shareId: string): Member[] {
    const ents = this.loadEntities(`e = 'member' AND s = ?`, [shareId]);
    return [...ents.values()].map((m) => this.toMember(m, shareId));
  }

  private toMember(m: Entity, shareId: string): Member {
    const p = (m.fields.perms as MemberPerms | undefined) ?? NO_PERMS;
    return {
      id: m.id,
      shareId,
      name: String(m.fields.name ?? 'عضو'),
      perms: { grades: p.grades ?? 'none', roster: !!p.roster, settings: !!p.settings },
      owner: !!m.fields.owner,
      revoked: !!m.fields.revoked,
    };
  }

  private memberPerms(shareId: string, memberId: string): { perms: MemberPerms; revoked: boolean } | null {
    const rows = this.stmt(`SELECT f, v FROM fields WHERE e = 'member' AND i = ? AND s = ?`).all(memberId, shareId) as {
      f: string;
      v: string;
    }[];
    if (!rows.length) return null;
    const f: Record<string, unknown> = {};
    for (const r of rows) f[r.f] = parseJson(r.v);
    if (f.owner) return { perms: FULL_PERMS, revoked: false };
    const p = (f.perms as MemberPerms | undefined) ?? NO_PERMS;
    return { perms: p, revoked: !!f.revoked };
  }

  private courseWork(courseId: string | null): Record<string, string[]> {
    if (!courseId) return {};
    const row = this.stmt(`SELECT v FROM fields WHERE e = 'course' AND i = ? AND f = 'work'`).get(courseId) as
      | { v: string }
      | undefined;
    return (parseJson(row?.v) as Record<string, string[]>) ?? {};
  }

  private ctxForShare(sh: ShareRow, memberId: string, courseId: string | null): PermContext | null {
    const mp = this.memberPerms(sh.id, memberId);
    if (!mp || mp.revoked) return null;
    return {
      perms: mp.perms,
      memberIds: [memberId],
      work: this.courseWork(courseId),
      yearScope: sh.scope_type === 'year',
    };
  }

  /** صلاحيات الجهاز ده على سنة/مادة */
  access(yearId: string, courseId: string | null): Access {
    const related = this.shares().filter((s) => s.role === 'member' && s.year_id === yearId);
    if (!related.length) return { role: 'owner', perms: FULL_PERMS, memberIds: [] };
    const covering = related.filter(
      (s) =>
        !INACTIVE.includes(s.status) &&
        ((s.scope_type === 'year' && s.scope_id === yearId) || (courseId && s.scope_type === 'course' && s.scope_id === courseId)),
    );
    let perms: MemberPerms | null = null;
    const memberIds: string[] = [];
    for (const s of covering) {
      const mp = this.memberPerms(s.id, s.member_id);
      if (!mp || mp.revoked) continue;
      perms = perms ? mergePerms(perms, mp.perms) : mp.perms;
      memberIds.push(s.member_id);
    }
    if (!perms) return { role: 'readonly', perms: NO_PERMS, memberIds };
    if (!courseId && !covering.some((s) => s.scope_type === 'year')) {
      return { role: 'readonly', perms: NO_PERMS, memberIds };
    }
    return { role: 'member', perms, memberIds };
  }

  // ───────────────────────── التعديلات ─────────────────────────

  private applyOp(op: Op, src: string, mid: string | null): { known: boolean; applied: boolean } {
    if (this.stmt('SELECT 1 FROM oplog WHERE id = ?').get(op.id)) return { known: true, applied: false };
    const existing = this.stmt('SELECT v, t FROM fields WHERE e = ? AND i = ? AND f = ?').get(op.e, op.i, op.f) as
      | { v: string; t: string }
      | undefined;
    const value = JSON.stringify(op.v ?? null);
    const applied = !existing || op.t > existing.t;
    if (applied) {
      this.stmt(
        `INSERT INTO fields (e, i, f, v, t, a, n, y, c, s, op) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (e, i, f) DO UPDATE SET v = excluded.v, t = excluded.t, a = excluded.a, n = excluded.n,
           y = excluded.y, c = excluded.c, s = excluded.s, op = excluded.op`,
      ).run(op.e, op.i, op.f, value, op.t, op.a, op.n, op.y, op.c, op.s, op.id);
    }
    this.stmt(
      `INSERT INTO oplog (id, e, i, f, v, t, a, n, y, c, s, prev, applied, src, mid, at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      op.id,
      op.e,
      op.i,
      op.f,
      value,
      op.t,
      op.a,
      op.n,
      op.y,
      op.c,
      op.s,
      existing ? existing.v : null,
      applied ? 1 : 0,
      src,
      mid,
      Date.now(),
    );
    return { known: false, applied };
  }

  private enqueue(shareId: string, opId: string) {
    this.stmt('INSERT OR IGNORE INTO outbox (share, op) VALUES (?, ?)').run(shareId, opId);
  }

  /** المشاركات اللي التعديل المحلي ده لازم يتبعت لها */
  private routeLocal(op: Op): string[] {
    const out: string[] = [];
    for (const sh of this.activeShares()) {
      if (!this.covers(sh, op)) continue;
      if (sh.role === 'member') {
        const ctx = this.ctxForShare(sh, sh.member_id, op.c);
        if (!ctx || !canWrite(ctx, op.e, op.f)) continue;
      } else if (op.e === 'member' && op.s !== sh.id) continue;
      out.push(sh.id);
    }
    return out;
  }

  /** التحقق من صلاحية تعديل محلي */
  checkLocal(ch: Change): string | null {
    if (ch.e === 'member') {
      const sh = ch.s ? this.share(ch.s) : undefined;
      return sh && sh.role === 'owner' ? null : 'المالك بس يقدر يعدّل أعضاء المشاركة';
    }
    const yearId = ch.e === 'year' ? ch.i : ch.y;
    if (!yearId) return 'بيانات ناقصة';
    const memberShares = this.shares().filter((s) => s.role === 'member' && s.year_id === yearId);
    if (!memberShares.length) return null; // بياناتي أنا
    const op = { e: ch.e, i: ch.i, y: yearId, c: ch.c, s: ch.s ?? null };
    for (const sh of memberShares) {
      if (INACTIVE.includes(sh.status) || !this.covers(sh, op)) continue;
      const ctx = this.ctxForShare(sh, sh.member_id, ch.c);
      if (ctx && canWrite(ctx, ch.e, ch.f)) return null;
    }
    return 'مش مسموح لك تعدّل الخانة دي';
  }

  mutate(changes: Change[]): MutateResult {
    const result: MutateResult = { applied: 0, rejected: [] };
    const years = new Set<string>();
    const courses = new Set<string>();
    const touchedShares = new Set<string>();
    let sharesChanged = false;
    const name = this.deviceName;
    this.tx(() => {
      for (const raw of changes) {
        const ch: Change =
          raw.e === 'course' ? { ...raw, c: raw.i } : raw.e === 'year' ? { ...raw, y: raw.i, c: null } : raw;
        const reason = this.checkLocal(ch);
        if (reason) {
          result.rejected.push({ change: ch, reason });
          continue;
        }
        const current = this.stmt('SELECT v FROM fields WHERE e = ? AND i = ? AND f = ?').get(ch.e, ch.i, ch.f) as
          | { v: string }
          | undefined;
        const value = JSON.stringify(ch.v ?? null);
        if (current && current.v === value) continue;
        if (!current && (ch.v === null || ch.v === undefined) && ch.e === 'student') continue;
        const op: Op = {
          id: randomUUID(),
          e: ch.e,
          i: ch.i,
          f: ch.f,
          v: ch.v ?? null,
          t: this.hlc.tick(),
          y: ch.e === 'year' ? ch.i : ch.y,
          c: ch.e === 'course' ? ch.i : ch.c,
          s: ch.e === 'member' ? (ch.s ?? null) : null,
          a: this.deviceId,
          n: name,
        };
        this.applyOp(op, 'local', null);
        result.applied++;
        if (op.y) years.add(op.y);
        if (op.c) courses.add(op.c);
        if (op.e === 'member') sharesChanged = true;
        for (const sid of this.routeLocal(op)) {
          this.enqueue(sid, op.id);
          touchedShares.add(sid);
        }
      }
    });
    if (result.applied) this.emit({ years: [...years], courses: [...courses], shares: sharesChanged });
    if (touchedShares.size) for (const fn of this.outboxListeners) fn([...touchedShares]);
    return result;
  }

  /**
   * تطبيق تعديلات جاية من مشاركة.
   * mid = عضو المشاركة اللي بعتها (السيرفر هو اللي بيحدده، فمينفعش يتزور)
   */
  applyRemote(shareId: string, mid: string, ops: Op[]): { applied: number; rejected: number } {
    const sh = this.share(shareId);
    if (!sh) return { applied: 0, rejected: ops.length };
    let applied = 0;
    let rejected = 0;
    const years = new Set<string>();
    const courses = new Set<string>();
    const bridged = new Set<string>();
    let sharesChanged = false;
    this.tx(() => {
      for (const op of ops) {
        if (!op || typeof op.id !== 'string' || typeof op.t !== 'string' || typeof op.f !== 'string') {
          rejected++;
          continue;
        }
        if (!this.covers(sh, op)) {
          rejected++;
          continue;
        }
        const fromOwner = !!sh.owner_member_id && mid === sh.owner_member_id;
        if (!fromOwner) {
          const ctx = this.ctxForShare(sh, mid, op.c);
          if (!ctx || !canWrite(ctx, op.e, op.f)) {
            rejected++;
            continue;
          }
        }
        this.hlc.receive(op.t);
        const r = this.applyOp(op, shareId, mid);
        if (r.known) continue;
        if (r.applied) applied++;
        if (op.y) years.add(op.y);
        if (op.c) courses.add(op.c);
        if (op.e === 'member') sharesChanged = true;
        // المالك بيوصّل التعديل لباقي مشاركاته اللي بتغطي نفس البيانات
        if (op.e !== 'member') {
          for (const other of this.activeShares()) {
            if (other.id === shareId || other.role !== 'owner' || !this.covers(other, op)) continue;
            this.enqueue(other.id, op.id);
            bridged.add(other.id);
          }
        }
      }
    });
    if (years.size || courses.size || sharesChanged) {
      this.emit({ years: [...years], courses: [...courses], shares: sharesChanged });
    }
    if (bridged.size) for (const fn of this.outboxListeners) fn([...bridged]);
    return { applied, rejected };
  }

  pendingOps(shareId: string, limit: number): Op[] {
    const rows = this.stmt(
      `SELECT o.* FROM outbox x JOIN oplog o ON o.id = x.op WHERE x.share = ? ORDER BY o.t LIMIT ?`,
    ).all(shareId, limit) as unknown as (Omit<Op, 'v'> & { v: string })[];
    return rows.map((r) => ({
      id: r.id,
      e: r.e,
      i: r.i,
      f: r.f,
      v: parseJson(r.v),
      t: r.t,
      y: r.y,
      c: r.c,
      s: r.s,
      a: r.a,
      n: r.n,
    }));
  }

  ackOps(shareId: string, opIds: string[]) {
    this.tx(() => {
      for (const id of opIds) this.stmt('DELETE FROM outbox WHERE share = ? AND op = ?').run(shareId, id);
    });
  }

  pendingCount(shareId?: string): number {
    const row = (
      shareId
        ? this.stmt('SELECT COUNT(*) AS n FROM outbox WHERE share = ?').get(shareId)
        : this.stmt('SELECT COUNT(*) AS n FROM outbox').get()
    ) as { n: number };
    return Number(row.n);
  }

  /** لما مشاركة تتعمل: كل البيانات الحالية في نطاقها تتبعت لها مرة واحدة */
  enqueueSnapshot(shareId: string) {
    const sh = this.share(shareId);
    if (!sh) return;
    const rows = this.stmt('SELECT e, i, f, y, c, s, op FROM fields').all() as unknown as Pick<
      FieldRow,
      'e' | 'i' | 'f' | 'y' | 'c' | 's' | 'op'
    >[];
    const order: Record<string, number> = { member: 0, year: 1, course: 2, student: 3 };
    const selected = rows.filter((r) => this.covers(sh, r)).sort((a, b) => order[a.e] - order[b.e]);
    this.tx(() => {
      for (const r of selected) this.enqueue(shareId, r.op);
    });
    for (const fn of this.outboxListeners) fn([shareId]);
  }

  /** حذف مشاركة من الجهاز (ومعاها بياناتها لو كانت جاية من حد تاني وطلبت ده) */
  removeShareLocal(shareId: string, deleteData: boolean) {
    const sh = this.share(shareId);
    if (!sh) return;
    this.tx(() => {
      this.stmt('DELETE FROM outbox WHERE share = ?').run(shareId);
      this.stmt(`DELETE FROM fields WHERE e = 'member' AND s = ?`).run(shareId);
      this.stmt(`DELETE FROM oplog WHERE e = 'member' AND s = ?`).run(shareId);
      this.stmt('DELETE FROM shares WHERE id = ?').run(shareId);
      if (deleteData && sh.role === 'member') {
        const stillUsed = (id: string) =>
          this.shares().some((o) => o.role === 'member' && (o.year_id === id || o.scope_id === id));
        if (sh.scope_type === 'year' && !stillUsed(sh.scope_id)) {
          this.stmt('DELETE FROM fields WHERE y = ?').run(sh.scope_id);
          this.stmt('DELETE FROM oplog WHERE y = ?').run(sh.scope_id);
        } else if (sh.scope_type === 'course') {
          this.stmt('DELETE FROM fields WHERE c = ?').run(sh.scope_id);
          this.stmt('DELETE FROM oplog WHERE c = ?').run(sh.scope_id);
          if (sh.year_id && !stillUsed(sh.year_id)) {
            const left = this.stmt(`SELECT COUNT(*) AS n FROM fields WHERE e = 'course' AND y = ?`).get(sh.year_id) as {
              n: number;
            };
            if (!Number(left.n)) {
              this.stmt('DELETE FROM fields WHERE y = ?').run(sh.year_id);
              this.stmt('DELETE FROM oplog WHERE y = ?').run(sh.year_id);
            }
          }
        }
      }
    });
    this.emit({ years: [], courses: [], shares: true, all: true });
  }

  // ───────────────────────── القراءة ─────────────────────────

  private loadEntities(where: string, params: (string | number | null)[]): Map<string, Entity> {
    const rows = this.db.prepare(`SELECT * FROM fields WHERE ${where}`).all(...params) as unknown as FieldRow[];
    const map = new Map<string, Entity>();
    for (const r of rows) {
      let ent = map.get(r.i);
      if (!ent) {
        ent = { id: r.i, fields: {}, meta: {}, y: r.y, c: r.c, s: r.s };
        map.set(r.i, ent);
      }
      ent.fields[r.f] = parseJson(r.v);
      ent.meta[r.f] = { n: r.n, at: hlcTime(r.t) };
    }
    return map;
  }

  private toYear(ent: Entity): Year {
    const f = ent.fields;
    const programs = Array.isArray(f.programs) ? (f.programs as string[]) : DEFAULT_PROGRAMS;
    return {
      id: ent.id,
      name: String(f.name ?? 'سنة بدون اسم'),
      programs,
      archived: !!f.archived,
      createdAt: Number(f.createdAt ?? ent.meta.name?.at ?? 0),
      deleted: !!f.deleted,
    };
  }

  private toCourse(ent: Entity): Course {
    const f = ent.fields;
    return {
      id: ent.id,
      yearId: ent.y ?? '',
      name: String(f.name ?? 'مادة بدون اسم'),
      code: String(f.code ?? ''),
      instructor: String(f.instructor ?? ''),
      config: normalizeConfig(f.config as Course['config']),
      workAssignments: (f.work as Record<string, string[]>) ?? {},
      createdAt: Number(f.createdAt ?? ent.meta.name?.at ?? 0),
      deleted: !!f.deleted,
    };
  }

  private toStudent(ent: Entity, course: Course): Student {
    const f = ent.fields;
    const quiz: Score[] = Array.from({ length: course.config.quizCount }, (_, i) => (f[`q${i}`] as Score) ?? null);
    const assignment: Score[] = Array.from(
      { length: course.config.assignmentCount },
      (_, i) => (f[`a${i}`] as Score) ?? null,
    );
    const meta: Record<string, FieldMeta> = {};
    for (const [k, m] of Object.entries(ent.meta)) if (k === 'b' || /^[qa]\d+$/.test(k)) meta[k] = m;
    return {
      id: ent.id,
      courseId: course.id,
      yearId: course.yearId,
      studentId: String(f.sid ?? ''),
      name: String(f.name ?? ''),
      program: String(f.program ?? ''),
      quiz,
      assignment,
      bonus: (f.b as Score) ?? null,
      meta,
    };
  }

  private studentsOf(course: Course): Student[] {
    const ents = this.loadEntities(`e = 'student' AND c = ?`, [course.id]);
    return [...ents.values()]
      .filter((e) => !e.fields.deleted)
      .map((e) => this.toStudent(e, course))
      .sort((a, b) => a.studentId.localeCompare(b.studentId, 'en', { numeric: true }));
  }

  year(id: string): Year | null {
    const ents = this.loadEntities(`e = 'year' AND i = ?`, [id]);
    const ent = ents.get(id);
    return ent ? this.toYear(ent) : null;
  }

  course(id: string): Course | null {
    const ent = this.loadEntities(`e = 'course' AND i = ?`, [id]).get(id);
    return ent ? this.toCourse(ent) : null;
  }

  shareInfos(filter?: (s: ShareRow) => boolean): ShareInfo[] {
    return this.shares()
      .filter((s) => !filter || filter(s))
      .map((s) => this.shareInfo(s));
  }

  shareInfo(s: ShareRow): ShareInfo {
    let title = '';
    if (s.scope_type === 'year') title = this.year(s.scope_id)?.name ?? '';
    else {
      const c = this.course(s.scope_id);
      const y = s.year_id ? this.year(s.year_id) : null;
      title = c ? `${c.name}${y ? ` — ${y.name}` : ''}` : '';
    }
    return {
      id: s.id,
      role: s.role,
      scopeType: s.scope_type,
      scopeId: s.scope_id,
      yearId: s.year_id,
      memberId: s.member_id,
      status: s.status,
      error: s.error,
      lastSyncAt: s.last_sync_at,
      pending: this.pendingCount(s.id),
      createdAt: s.created_at,
      title: title || 'جاري التحميل...',
      members: this.members(s.id),
    };
  }

  listYears(): YearSummary[] {
    const years = [...this.loadEntities(`e = 'year'`, []).values()].map((e) => this.toYear(e)).filter((y) => !y.deleted);
    const courses = [...this.loadEntities(`e = 'course'`, []).values()].map((e) => this.toCourse(e)).filter((c) => !c.deleted);
    const studentCounts = this.db
      .prepare(
        `SELECT y, COUNT(DISTINCT i) AS n FROM fields WHERE e = 'student' AND i NOT IN
           (SELECT i FROM fields WHERE e = 'student' AND f = 'deleted' AND v = 'true') GROUP BY y`,
      )
      .all() as { y: string; n: number }[];
    const shares = this.shares();
    return years
      .map((y) => {
        const received = shares.find((s) => s.role === 'member' && s.year_id === y.id);
        return {
          ...y,
          access: this.access(y.id, null),
          courseCount: courses.filter((c) => c.yearId === y.id).length,
          studentCount: Number(studentCounts.find((r) => r.y === y.id)?.n ?? 0),
          shared: shares.some((s) => s.role === 'owner' && s.year_id === y.id && !INACTIVE.includes(s.status)),
          receivedFrom: received ? (this.members(received.id).find((m) => m.owner)?.name ?? 'زميل') : null,
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  getYear(id: string): YearData | null {
    const year = this.year(id);
    if (!year) return null;
    const courses = [...this.loadEntities(`e = 'course' AND y = ?`, [id]).values()]
      .map((e) => this.toCourse(e))
      .filter((c) => !c.deleted);
    const shares = this.shares();
    const summaries: CourseSummary[] = courses
      .map((c) => {
        const students = this.studentsOf(c);
        const keys = assessments(c.config).filter((a) => a.kind !== 'b');
        const cells = students.length * keys.length;
        let filled = 0;
        for (const s of students) for (const a of keys) if (!isEmpty(getScore(s, a.key))) filled++;
        return {
          ...c,
          studentCount: students.length,
          gradedPercent: cells ? Math.round((filled / cells) * 100) : 0,
          shared: shares.some(
            (s) =>
              !INACTIVE.includes(s.status) &&
              ((s.scope_type === 'course' && s.scope_id === c.id) || (s.scope_type === 'year' && s.scope_id === id)),
          ),
        };
      })
      .sort((a, b) => a.createdAt - b.createdAt);
    return {
      year,
      courses: summaries,
      access: this.access(id, null),
      shares: this.shareInfos((s) => s.year_id === id),
    };
  }

  getCourse(id: string): CourseData | null {
    const course = this.course(id);
    if (!course || course.deleted) return null;
    const year = this.year(course.yearId);
    if (!year) return null;
    const relevant = this.shares().filter(
      (s) => (s.scope_type === 'course' && s.scope_id === id) || (s.scope_type === 'year' && s.scope_id === course.yearId),
    );
    const members: Member[] = [];
    for (const s of relevant) for (const m of this.members(s.id)) if (!members.some((x) => x.id === m.id)) members.push(m);
    return {
      course,
      year,
      students: this.studentsOf(course),
      access: this.access(course.yearId, id),
      members,
      shares: relevant.map((s) => this.shareInfo(s)),
    };
  }

  /** المحذوفات (للاسترجاع) */
  getTrash(yearId: string | null): { years: Year[]; courses: Course[] } {
    const years = yearId
      ? []
      : [...this.loadEntities(`e = 'year'`, []).values()].map((e) => this.toYear(e)).filter((y) => y.deleted);
    const courses = yearId
      ? [...this.loadEntities(`e = 'course' AND y = ?`, [yearId]).values()].map((e) => this.toCourse(e)).filter((c) => c.deleted)
      : [];
    return { years, courses };
  }

  getAudit(opts: { courseId?: string; yearId?: string; limit?: number; offset?: number }): {
    entries: AuditEntry[];
    total: number;
  } {
    const where: string[] = [`e != 'member'`];
    const params: (string | number)[] = [];
    if (opts.courseId) {
      where.push('c = ?');
      params.push(opts.courseId);
    } else if (opts.yearId) {
      where.push('y = ?');
      params.push(opts.yearId);
    }
    const w = where.join(' AND ');
    const total = Number((this.db.prepare(`SELECT COUNT(*) AS n FROM oplog WHERE ${w}`).get(...params) as { n: number }).n);
    const rows = this.db
      .prepare(`SELECT * FROM oplog WHERE ${w} ORDER BY t DESC LIMIT ? OFFSET ?`)
      .all(...params, opts.limit ?? 100, opts.offset ?? 0) as unknown as (FieldRow & {
      id: string;
      prev: string | null;
      applied: number;
      src: string;
    })[];
    const nameCache = new Map<string, string>();
    const entityName = (e: string, i: string): string => {
      const key = `${e}:${i}`;
      if (!nameCache.has(key)) {
        const rowsN = this.stmt(`SELECT f, v FROM fields WHERE e = ? AND i = ? AND f IN ('name', 'sid')`).all(e, i) as {
          f: string;
          v: string;
        }[];
        const f: Record<string, string> = {};
        for (const r of rowsN) f[r.f] = String(parseJson(r.v) ?? '');
        nameCache.set(key, e === 'student' ? `${f.name || 'طالب'}${f.sid ? ` (${f.sid})` : ''}` : f.name || '');
      }
      return nameCache.get(key) ?? '';
    };
    const entries: AuditEntry[] = rows.map((r) => ({
      id: r.id,
      e: r.e,
      i: r.i,
      f: r.f,
      v: parseJson(r.v),
      prev: parseJson(r.prev),
      n: r.n,
      at: hlcTime(r.t),
      applied: !!r.applied,
      remote: r.src !== 'local',
      courseId: r.c,
      label: describe(r.e, r.f, entityName(r.e, r.i), r.c ? this.courseName(r.c) : ''),
    }));
    return { entries, total };
  }

  private courseName(id: string): string {
    const row = this.stmt(`SELECT v FROM fields WHERE e = 'course' AND i = ? AND f = 'name'`).get(id) as
      | { v: string }
      | undefined;
    return String(parseJson(row?.v) ?? '');
  }

  /** نسخة احتياطية كاملة لملف */
  backupTo(path: string) {
    this.db.prepare('VACUUM INTO ?').run(path);
  }
}

function describe(e: EntityType, f: string, name: string, courseName: string): string {
  if (e === 'year') {
    const what: Record<string, string> = {
      name: 'اسم السنة',
      programs: 'البرامج',
      archived: 'أرشفة السنة',
      deleted: 'حذف السنة',
      createdAt: 'إنشاء السنة',
    };
    return `${what[f] ?? f}${name ? ` — ${name}` : ''}`;
  }
  if (e === 'course') {
    const what: Record<string, string> = {
      name: 'اسم المادة',
      code: 'كود المادة',
      instructor: 'أستاذ المقرر',
      config: 'نظام الدرجات',
      work: 'توزيع الرصد',
      deleted: 'حذف المادة',
      createdAt: 'إنشاء المادة',
    };
    return `${what[f] ?? f}${name ? ` — ${name}` : ''}`;
  }
  if (e === 'student') {
    const what: Record<string, string> = {
      sid: 'رقم الجلوس',
      name: 'اسم الطالب',
      program: 'البرنامج',
      deleted: 'حذف الطالب',
    };
    const label = what[f] ?? assessmentLabel(f);
    return `${label} — ${name}${courseName ? ` · ${courseName}` : ''}`;
  }
  return f;
}
