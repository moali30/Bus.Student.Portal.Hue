/** الأنواع المشتركة بين العملية الرئيسية والواجهة */

export type EntityType = 'year' | 'course' | 'student' | 'member';

/** تعديل واحد على حقل واحد: الوحدة الأساسية للحفظ والمزامنة والسجل */
export interface Op {
  /** معرّف فريد للتعديل */
  id: string;
  e: EntityType;
  /** معرّف الكيان */
  i: string;
  /** اسم الحقل */
  f: string;
  /** القيمة (JSON) */
  v: unknown;
  /** ساعة منطقية هجينة: ترتيب التعديلات بين الأجهزة */
  t: string;
  /** السنة اللي التعديل تابع لها */
  y: string | null;
  /** المادة اللي التعديل تابع لها */
  c: string | null;
  /** المشاركة (لسجلات الأعضاء بس) */
  s: string | null;
  /** الجهاز اللي عمل التعديل */
  a: string;
  /** اسم صاحب الجهاز وقت التعديل */
  n: string;
}

/** طلب تعديل من الواجهة: العملية الرئيسية تكمّله وتحوله لـ Op */
export interface Change {
  e: EntityType;
  i: string;
  f: string;
  v: unknown;
  y: string | null;
  c: string | null;
  s?: string | null;
}

export interface GradingConfig {
  totalTargetScore: number;
  quizCount: number;
  quizMaxScore: number;
  quizIndividualMaxScores: number[];
  quizBestOf: number;
  assignmentCount: number;
  assignmentMaxScore: number;
  assignmentIndividualMaxScores: number[];
  assignmentBestOf: number;
  enableBonus: boolean;
}

/** الدرجة: رقم، أو فاضية (null)، أو غياب صريح */
export type Score = number | null | 'غ';
export const ABSENT = 'غ' as const;

export interface FieldMeta {
  /** اسم آخر واحد عدّل الحقل */
  n: string;
  /** وقت آخر تعديل (ms) */
  at: number;
}

export interface Student {
  id: string;
  courseId: string;
  yearId: string;
  studentId: string;
  name: string;
  program: string;
  quiz: Score[];
  assignment: Score[];
  bonus: Score;
  /** بيانات آخر تعديل لكل خانة درجات */
  meta: Record<string, FieldMeta>;
}

export interface Course {
  id: string;
  yearId: string;
  name: string;
  code: string;
  instructor: string;
  config: GradingConfig;
  /** توزيع الرصد: مفتاح التقييم (q0, a1, b) ← أعضاء مسموح لهم */
  workAssignments: Record<string, string[]>;
  createdAt: number;
  deleted: boolean;
}

export interface Year {
  id: string;
  name: string;
  programs: string[];
  archived: boolean;
  createdAt: number;
  deleted: boolean;
}

export interface MemberPerms {
  /** all: كل التقييمات، assigned: المخصصة له بس، none: مشاهدة بس */
  grades: 'all' | 'assigned' | 'none';
  /** إضافة وتعديل وحذف الطلاب */
  roster: boolean;
  /** إعدادات المادة ونظام الدرجات (وفي مشاركة السنة: إضافة مواد والبرامج) */
  settings: boolean;
}

export const FULL_PERMS: MemberPerms = { grades: 'all', roster: true, settings: true };
export const NO_PERMS: MemberPerms = { grades: 'none', roster: false, settings: false };

export interface Member {
  id: string;
  shareId: string;
  name: string;
  perms: MemberPerms;
  owner: boolean;
  revoked: boolean;
}

export type ShareScopeType = 'year' | 'course';
export type ShareRole = 'owner' | 'member';
export type ShareStatus = 'ok' | 'syncing' | 'offline' | 'error' | 'revoked' | 'deleted' | 'pending';

export interface ShareInfo {
  id: string;
  role: ShareRole;
  scopeType: ShareScopeType;
  scopeId: string;
  yearId: string | null;
  memberId: string;
  status: ShareStatus;
  error: string | null;
  lastSyncAt: number | null;
  pending: number;
  createdAt: number;
  title: string;
  members: Member[];
}

/** صلاحيات الجهاز الحالي على نطاق معين */
export interface Access {
  role: 'owner' | 'member' | 'readonly';
  perms: MemberPerms;
  /** معرّفات العضوية بتاعتي في المشاركات اللي بتغطي النطاق (للتوزيع) */
  memberIds: string[];
}

export interface YearSummary extends Year {
  access: Access;
  courseCount: number;
  studentCount: number;
  shared: boolean;
  receivedFrom: string | null;
}

export interface CourseSummary extends Course {
  studentCount: number;
  gradedPercent: number;
  shared: boolean;
}

export interface CourseData {
  course: Course;
  year: Year;
  students: Student[];
  access: Access;
  members: Member[];
  shares: ShareInfo[];
}

export interface YearData {
  year: Year;
  courses: CourseSummary[];
  access: Access;
  shares: ShareInfo[];
}

export interface AuditEntry {
  id: string;
  e: EntityType;
  i: string;
  f: string;
  v: unknown;
  prev: unknown;
  n: string;
  at: number;
  applied: boolean;
  remote: boolean;
  courseId: string | null;
  label: string;
}

export interface Settings {
  deviceId: string;
  deviceName: string;
  relayUrl: string;
  printUniversity: string;
  printUniversityAr: string;
  printFaculty: string;
  printFacultyAr: string;
  printCommittee: string;
  /** صورة الشعار (data URL) أو فاضي */
  printLogo: string;
  printLanguage: 'en' | 'ar';
}

export interface SyncOverview {
  state: 'local' | 'ok' | 'syncing' | 'offline' | 'error';
  pending: number;
  lastSyncAt: number | null;
  shares: number;
}

export interface ChangeEvent {
  years: string[];
  courses: string[];
  shares: boolean;
  all?: boolean;
}

export interface MutateResult {
  applied: number;
  rejected: { change: Change; reason: string }[];
}
