/**
 * الصلاحيات: مين يقدر يعدّل إيه.
 * نفس الدالة بتستخدم في 3 أماكن:
 *  1. الواجهة (تقفل الخانات اللي مش مسموحة)
 *  2. قبل الحفظ المحلي
 *  3. لما تعديل يوصل من جهاز تاني (لو جهاز اتلعب فيه، تعديلاته المرفوضة بتتجاهل)
 */
import type { EntityType, MemberPerms } from './types';

export const ROSTER_FIELDS = new Set(['sid', 'name', 'program', 'deleted']);
export const COURSE_SETTINGS_FIELDS = new Set(['name', 'code', 'instructor', 'config', 'deleted', 'work', 'createdAt']);

export function isScoreField(f: string): boolean {
  return f === 'b' || /^[qa]\d+$/.test(f);
}

export interface PermContext {
  perms: MemberPerms;
  /** معرّفات العضوية بتاعة الكاتب */
  memberIds: string[];
  /** توزيع الرصد للمادة اللي التعديل فيها */
  work?: Record<string, string[]>;
  /** هل المشاركة دي بتغطي السنة كلها؟ (تعديل السنة وإضافة مواد) */
  yearScope: boolean;
}

export function canAssessment(ctx: Pick<PermContext, 'perms' | 'memberIds' | 'work'>, key: string): boolean {
  if (ctx.perms.grades === 'all') return true;
  if (ctx.perms.grades === 'none') return false;
  const allowed = ctx.work?.[key] ?? [];
  return ctx.memberIds.some((m) => allowed.includes(m));
}

export function canWrite(ctx: PermContext, e: EntityType, f: string): boolean {
  switch (e) {
    case 'member':
      return false; // أعضاء المشاركة: المالك بس
    case 'year':
      return ctx.yearScope && ctx.perms.settings;
    case 'course':
      if (!COURSE_SETTINGS_FIELDS.has(f)) return false;
      return ctx.perms.settings;
    case 'student':
      if (ROSTER_FIELDS.has(f)) return ctx.perms.roster;
      if (isScoreField(f)) return canAssessment(ctx, f);
      return false;
    default:
      return false;
  }
}

export function permsSummary(p: MemberPerms): string {
  const parts: string[] = [];
  parts.push(p.grades === 'all' ? 'يرصد كل التقييمات' : p.grades === 'assigned' ? 'يرصد التقييمات المخصصة له' : 'مشاهدة بس');
  if (p.roster) parts.push('يعدّل الطلاب');
  if (p.settings) parts.push('يعدّل الإعدادات');
  return parts.join('، ');
}

export function mergePerms(a: MemberPerms, b: MemberPerms): MemberPerms {
  const rank = { none: 0, assigned: 1, all: 2 } as const;
  return {
    grades: rank[a.grades] >= rank[b.grades] ? a.grades : b.grades,
    roster: a.roster || b.roster,
    settings: a.settings || b.settings,
  };
}
