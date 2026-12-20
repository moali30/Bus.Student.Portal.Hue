/**
 * حساب الدرجات: منقول بالظبط من البرنامج القديم.
 * - كل كويز/تكليف بيتحول لنفس المقياس: (الدرجة ÷ عظمى التقييم) × الدرجة الافتراضية
 * - بناخد أفضل N من M
 * - البونص بيتضاف لو مفعّل
 */
import { ABSENT, type GradingConfig, type Score, type Student } from './types';

export const DEFAULT_CONFIG: GradingConfig = {
  totalTargetScore: 25,
  quizCount: 5,
  quizMaxScore: 5,
  quizIndividualMaxScores: [5, 5, 5, 5, 5],
  quizBestOf: 3,
  assignmentCount: 4,
  assignmentMaxScore: 5,
  assignmentIndividualMaxScores: [5, 5, 5, 5],
  assignmentBestOf: 2,
  enableBonus: true,
};

export const DEFAULT_PROGRAMS = ['عام', 'محاسبة', 'إدارة'];

export type AssessmentKind = 'q' | 'a' | 'b';

export interface Assessment {
  key: string;
  kind: AssessmentKind;
  index: number;
  label: string;
  shortLabel: string;
  max: number | null;
}

export function scoreValue(s: Score | undefined): number {
  if (s === null || s === undefined || s === ABSENT) return 0;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

export function isEmpty(s: Score | undefined): boolean {
  return s === null || s === undefined || (s as unknown) === '';
}

export function quizMax(config: GradingConfig, i: number): number {
  const v = config.quizIndividualMaxScores?.[i];
  return v && v > 0 ? Number(v) : Number(config.quizMaxScore);
}

export function assignmentMax(config: GradingConfig, i: number): number {
  const v = config.assignmentIndividualMaxScores?.[i];
  return v && v > 0 ? Number(v) : Number(config.assignmentMaxScore);
}

function bestOf(scores: Score[], count: number, maxFor: (i: number) => number, unit: number, take: number): number {
  const normalized: number[] = [];
  for (let i = 0; i < count; i++) {
    const max = maxFor(i);
    normalized.push(max === 0 ? 0 : (scoreValue(scores[i]) / max) * unit);
  }
  return normalized
    .sort((x, y) => y - x)
    .slice(0, Math.max(0, take))
    .reduce((s, v) => s + v, 0);
}

export function quizTotal(scores: Score[], config: GradingConfig): number {
  return bestOf(scores, config.quizCount, (i) => quizMax(config, i), Number(config.quizMaxScore), config.quizBestOf);
}

export function assignmentTotal(scores: Score[], config: GradingConfig): number {
  return bestOf(
    scores,
    config.assignmentCount,
    (i) => assignmentMax(config, i),
    Number(config.assignmentMaxScore),
    config.assignmentBestOf,
  );
}

export function round(n: number, digits = 2): number {
  return parseFloat(n.toFixed(digits));
}

/** المجموع النهائي (زي الدالة Vs في البرنامج القديم) */
export function studentTotal(student: Pick<Student, 'quiz' | 'assignment' | 'bonus'>, config: GradingConfig): number {
  const q = quizTotal(student.quiz, config);
  const a = assignmentTotal(student.assignment, config);
  const b = config.enableBonus ? scoreValue(student.bonus) : 0;
  return round(q + a + b, 2);
}

export function quizSectionMax(config: GradingConfig): number {
  return config.quizBestOf * config.quizMaxScore;
}

export function assignmentSectionMax(config: GradingConfig): number {
  return config.assignmentBestOf * config.assignmentMaxScore;
}

export function passMark(config: GradingConfig): number {
  return config.totalTargetScore * 0.5;
}

export function isPassing(total: number, config: GradingConfig): boolean {
  return total >= passMark(config);
}

/** لو كل خانات القسم فاضية أو غياب: الكشف بيكتب "غ" (Abs في القديم) */
export function sectionAllAbsent(scores: Score[], count: number): boolean {
  if (count === 0) return false;
  for (let i = 0; i < count; i++) {
    const s = scores[i];
    if (!isEmpty(s) && s !== ABSENT) return false;
  }
  return true;
}

export function assessments(config: GradingConfig): Assessment[] {
  const list: Assessment[] = [];
  for (let i = 0; i < config.quizCount; i++) {
    list.push({ key: `q${i}`, kind: 'q', index: i, label: `كويز ${i + 1}`, shortLabel: `ك${i + 1}`, max: quizMax(config, i) });
  }
  for (let i = 0; i < config.assignmentCount; i++) {
    list.push({
      key: `a${i}`,
      kind: 'a',
      index: i,
      label: `تكليف ${i + 1}`,
      shortLabel: `ت${i + 1}`,
      max: assignmentMax(config, i),
    });
  }
  if (config.enableBonus) list.push({ key: 'b', kind: 'b', index: 0, label: 'بونص', shortLabel: 'بونص', max: null });
  return list;
}

export function assessmentLabel(key: string): string {
  if (key === 'b') return 'البونص';
  const m = /^([qa])(\d+)$/.exec(key);
  if (!m) return key;
  return `${m[1] === 'q' ? 'كويز' : 'تكليف'} ${Number(m[2]) + 1}`;
}

export function getScore(student: Student, key: string): Score {
  if (key === 'b') return student.bonus;
  const m = /^([qa])(\d+)$/.exec(key);
  if (!m) return null;
  const arr = m[1] === 'q' ? student.quiz : student.assignment;
  return arr[Number(m[2])] ?? null;
}

/**
 * تحويل اللي اتكتب في الخانة لدرجة.
 * "غ" أو "غياب" أو "abs" = غياب، والفاضي = مسح.
 */
export function parseScoreInput(raw: unknown, max: number | null): { ok: true; value: Score } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  const text = String(raw)
    .trim()
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[٫,]/g, '.');
  if (text === '') return { ok: true, value: null };
  const lower = text.toLowerCase();
  if (['غ', 'غياب', 'غائب', 'abs', 'a', 'absent', 'g'].includes(lower)) return { ok: true, value: ABSENT };
  const n = Number(text);
  if (!Number.isFinite(n)) return { ok: false, error: 'اكتب رقم، أو "غ" للغياب' };
  if (n < 0) return { ok: false, error: 'الدرجة مينفعش تبقى بالسالب' };
  if (max !== null && n > max) return { ok: false, error: `أقصى درجة هنا ${max}` };
  return { ok: true, value: round(n, 2) };
}

export function formatScore(s: Score | undefined): string {
  if (s === ABSENT) return 'غ';
  if (s === null || s === undefined) return '';
  return String(s);
}

/** تنظيف رقم الجلوس (زي Ki في القديم): بيشيل المسافات والكسور العشرية اللي Excel بيضيفها */
export function normalizeStudentId(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  let s = String(raw).trim();
  s = s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '');
  return s;
}

export function normalizeConfig(input: Partial<GradingConfig> | undefined): GradingConfig {
  const c = { ...DEFAULT_CONFIG, ...(input ?? {}) };
  const qc = Math.max(0, Math.min(30, Math.floor(Number(c.quizCount) || 0)));
  const ac = Math.max(0, Math.min(30, Math.floor(Number(c.assignmentCount) || 0)));
  const qm = Math.max(0, Number(c.quizMaxScore) || 0);
  const am = Math.max(0, Number(c.assignmentMaxScore) || 0);
  const qi = Array.from({ length: qc }, (_, i) => Number(c.quizIndividualMaxScores?.[i]) || qm);
  const ai = Array.from({ length: ac }, (_, i) => Number(c.assignmentIndividualMaxScores?.[i]) || am);
  return {
    totalTargetScore: Math.max(0, Number(c.totalTargetScore) || 0),
    quizCount: qc,
    quizMaxScore: qm,
    quizIndividualMaxScores: qi,
    quizBestOf: Math.max(0, Math.min(qc, Math.floor(Number(c.quizBestOf) || 0))),
    assignmentCount: ac,
    assignmentMaxScore: am,
    assignmentIndividualMaxScores: ai,
    assignmentBestOf: Math.max(0, Math.min(ac, Math.floor(Number(c.assignmentBestOf) || 0))),
    enableBonus: !!c.enableBonus,
  };
}

export interface CourseStats {
  count: number;
  average: number;
  median: number;
  stdDev: number;
  min: number;
  max: number;
  passRate: number;
  passCount: number;
  failCount: number;
  absenceRate: number;
  completion: number;
  histogram: { from: number; to: number; count: number }[];
  perAssessment: { key: string; label: string; average: number; max: number | null; filled: number }[];
  atRisk: { student: Student; total: number }[];
}

export function courseStats(students: Student[], config: GradingConfig): CourseStats {
  const totals = students.map((s) => studentTotal(s, config));
  const count = totals.length;
  const sum = totals.reduce((a, b) => a + b, 0);
  const average = count ? sum / count : 0;
  const sorted = [...totals].sort((a, b) => a - b);
  const median = count ? (count % 2 ? sorted[(count - 1) / 2] : (sorted[count / 2 - 1] + sorted[count / 2]) / 2) : 0;
  const variance = count ? totals.reduce((a, t) => a + (t - average) ** 2, 0) / count : 0;
  const passCount = totals.filter((t) => isPassing(t, config)).length;

  let cells = 0;
  let empty = 0;
  for (const s of students) {
    for (let i = 0; i < config.quizCount; i++) {
      cells++;
      if (isEmpty(s.quiz[i]) || s.quiz[i] === ABSENT) empty++;
    }
    for (let i = 0; i < config.assignmentCount; i++) {
      cells++;
      if (isEmpty(s.assignment[i]) || s.assignment[i] === ABSENT) empty++;
    }
  }
  let filled = 0;
  for (const s of students) {
    for (let i = 0; i < config.quizCount; i++) if (!isEmpty(s.quiz[i])) filled++;
    for (let i = 0; i < config.assignmentCount; i++) if (!isEmpty(s.assignment[i])) filled++;
  }

  const target = config.totalTargetScore || 1;
  const bins = 10;
  const histogram = Array.from({ length: bins }, (_, i) => ({
    from: round((target / bins) * i, 1),
    to: round((target / bins) * (i + 1), 1),
    count: 0,
  }));
  for (const t of totals) {
    const idx = Math.min(bins - 1, Math.max(0, Math.floor((t / target) * bins)));
    histogram[idx].count++;
  }

  const perAssessment = assessments(config).map((a) => {
    const values = students.map((s) => getScore(s, a.key)).filter((v) => !isEmpty(v));
    const avg = values.length ? values.reduce<number>((x, v) => x + scoreValue(v), 0) / values.length : 0;
    return { key: a.key, label: a.label, average: round(avg, 2), max: a.max, filled: values.length };
  });

  const atRisk = students
    .map((student, i) => ({ student, total: totals[i] }))
    .filter((x) => !isPassing(x.total, config))
    .sort((a, b) => a.total - b.total);

  return {
    count,
    average: round(average, 2),
    median: round(median, 2),
    stdDev: round(Math.sqrt(variance), 2),
    min: count ? sorted[0] : 0,
    max: count ? sorted[count - 1] : 0,
    passRate: count ? Math.round((passCount / count) * 100) : 0,
    passCount,
    failCount: count - passCount,
    absenceRate: cells ? Math.round((empty / cells) * 100) : 0,
    completion: cells ? Math.round((filled / cells) * 100) : 0,
    histogram,
    perAssessment,
    atRisk,
  };
}
