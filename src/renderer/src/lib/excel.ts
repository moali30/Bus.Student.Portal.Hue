/** كل حاجة ليها علاقة بملفات Excel: القوالب، الاستيراد، والتصدير للكنترول */
import * as XLSX from 'xlsx';
import {
  assessmentLabel,
  assessments,
  assignmentTotal,
  formatScore,
  getScore,
  isPassing,
  normalizeStudentId,
  parseScoreInput,
  quizTotal,
  round,
  sectionAllAbsent,
  studentTotal,
} from '@shared/grading';
import { ABSENT, type Course, type CourseData, type Score, type Student } from '@shared/types';
import { call } from './api';

const PROGRAM_ALIASES: Record<string, string> = {
  general: 'عام',
  accounting: 'محاسبة',
  management: 'إدارة',
  'business administration': 'إدارة',
};

function normHeader(h: string): string {
  return String(h ?? '')
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[_\-.:()]/g, ' ')
    .replace(/\s+/g, ' ');
}

const ID_HEADERS = ['student id', 'id', 'رقم الجلوس', 'الرقم', 'رقم', 'كود الطالب', 'الكود', 'code', 'seat number', 'رقم الطالب'].map(normHeader);
const NAME_HEADERS = ['student name', 'name', 'full name', 'الاسم', 'اسم الطالب', 'الطالب'].map(normHeader);
const PROGRAM_HEADERS = ['program', 'البرنامج', 'الشعبه', 'القسم', 'التخصص'].map(normHeader);
const GENERIC_GRADE = ['grade', 'score', 'mark', 'الدرجه', 'درجه'].map(normHeader);

export function headerToKey(header: string): string | null {
  const h = normHeader(header);
  let m = /^(quiz|q|كويز|ك|اختبار|اختبار قصير)\s*(\d+)$/.exec(h);
  if (m) return `q${Number(m[2]) - 1}`;
  m = /^(assignment|assign|task|a|تكليف|ت|واجب|ورقه عمل|اوراق العمل)\s*(\d+)$/.exec(h);
  if (m) return `a${Number(m[2]) - 1}`;
  if (['bonus', 'بونص', 'درجه اضافيه', 'اضافي'].includes(h)) return 'b';
  return null;
}

function readBook(data: ArrayBuffer): Record<string, unknown>[] {
  const wb = XLSX.read(data, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) return [];
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
}

function pick(row: Record<string, unknown>, candidates: string[]): unknown {
  for (const [k, v] of Object.entries(row)) if (candidates.includes(normHeader(k))) return v;
  return undefined;
}

export interface RosterRow {
  studentId: string;
  name: string;
  program: string;
}

export function parseRoster(data: ArrayBuffer, programs: string[]): RosterRow[] {
  const rows = readBook(data);
  const out: RosterRow[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const sid = normalizeStudentId(pick(r, ID_HEADERS));
    const name = String(pick(r, NAME_HEADERS) ?? '').trim();
    if (!sid || !name || seen.has(sid)) continue;
    seen.add(sid);
    let program = String(pick(r, PROGRAM_HEADERS) ?? '').trim();
    if (program) {
      const alias = PROGRAM_ALIASES[program.toLowerCase()];
      if (alias) program = alias;
    } else program = programs[0] ?? '';
    out.push({ studentId: sid, name, program });
  }
  return out;
}

function makeBook(): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  return wb;
}

function sheetName(name: string, used: Set<string>): string {
  let base = name.replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 28) || 'ورقة';
  let n = base;
  let i = 2;
  while (used.has(n)) n = `${base.slice(0, 25)} ${i++}`;
  used.add(n);
  return n;
}

async function saveBook(wb: XLSX.WorkBook, defaultName: string): Promise<string | null> {
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return call('saveFile', {
    defaultName,
    filters: [{ name: 'Excel', extensions: ['xlsx'] }],
    data: new Uint8Array(buf),
  });
}

function safeFileName(s: string): string {
  return s.replace(/[\\/:*?"<>|]/g, '-').trim();
}

export async function downloadRosterTemplate(programs: string[]) {
  const wb = makeBook();
  const ws = XLSX.utils.json_to_sheet([
    { 'رقم الجلوس': '2025001', الاسم: 'اسم الطالب بالكامل', البرنامج: programs[0] ?? 'عام' },
  ]);
  ws['!cols'] = [{ wch: 16 }, { wch: 36 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, ws, 'الطلاب');
  return saveBook(wb, 'قالب-كشف-الطلاب.xlsx');
}

/** قالب رصد: رقم الجلوس والاسم وعمود لكل تقييم مختار (بالدرجات الحالية لو موجودة) */
export async function downloadGradeTemplate(course: Course, students: Student[], keys: string[]) {
  const wb = makeBook();
  const rows = students.map((s) => {
    const row: Record<string, unknown> = { 'رقم الجلوس': s.studentId, الاسم: s.name };
    for (const k of keys) {
      const v = getScore(s, k);
      row[assessmentLabel(k)] = v === null ? '' : v;
    }
    return row;
  });
  if (!rows.length) {
    const row: Record<string, unknown> = { 'رقم الجلوس': '', الاسم: '' };
    for (const k of keys) row[assessmentLabel(k)] = '';
    rows.push(row);
  }
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [{ wch: 16 }, { wch: 34 }, ...keys.map(() => ({ wch: 12 }))];
  XLSX.utils.book_append_sheet(wb, ws, 'الدرجات');
  const suffix = keys.length === 1 ? assessmentLabel(keys[0]) : 'درجات';
  return saveBook(wb, safeFileName(`${course.code || course.name}-${suffix}.xlsx`));
}

export interface GradeCell {
  key: string;
  raw: unknown;
  value?: Score;
  old: Score;
  error?: string;
  changed: boolean;
}

export interface GradeImportRow {
  sid: string;
  name: string;
  student: Student | null;
  cells: GradeCell[];
}

export interface GradeImport {
  keys: string[];
  rows: GradeImportRow[];
  matched: number;
  unknown: number;
  invalid: number;
  changes: number;
}

/**
 * قراءة ملف درجات: بيتعرف على أعمدة "كويز 1" و"Quiz 1" و"تكليف 2" و"بونص"...
 * ولو فيه عمود درجة واحد بس من غير اسم واضح، بيتحط في التقييم المختار.
 */
export function parseGrades(data: ArrayBuffer, course: Course, students: Student[], fallbackKey: string | null): GradeImport {
  const rows = readBook(data);
  const valid = new Set(assessments(course.config).map((a) => a.key));
  const maxOf = new Map(assessments(course.config).map((a) => [a.key, a.max]));
  const headers = rows.length ? Object.keys(rows[0]) : [];
  const mapping: { header: string; key: string }[] = [];
  for (const h of headers) {
    const k = headerToKey(h);
    if (k && valid.has(k)) mapping.push({ header: h, key: k });
  }
  if (!mapping.length && fallbackKey) {
    const generic = headers.find((h) => GENERIC_GRADE.includes(normHeader(h)));
    const others = headers.filter((h) => !ID_HEADERS.includes(normHeader(h)) && !NAME_HEADERS.includes(normHeader(h)) && !PROGRAM_HEADERS.includes(normHeader(h)));
    const h = generic ?? (others.length === 1 ? others[0] : undefined);
    if (h) mapping.push({ header: h, key: fallbackKey });
  }
  const bySid = new Map(students.map((s) => [normalizeStudentId(s.studentId), s]));
  const out: GradeImport = { keys: mapping.map((m) => m.key), rows: [], matched: 0, unknown: 0, invalid: 0, changes: 0 };
  for (const r of rows) {
    const sid = normalizeStudentId(pick(r, ID_HEADERS));
    if (!sid) continue;
    const student = bySid.get(sid) ?? null;
    const cells: GradeCell[] = [];
    for (const m of mapping) {
      const raw = r[m.header];
      const old = student ? getScore(student, m.key) : null;
      if (raw === '' || raw === null || raw === undefined) continue;
      const parsed = parseScoreInput(raw, maxOf.get(m.key) ?? null);
      if (!parsed.ok) {
        cells.push({ key: m.key, raw, old, error: parsed.error, changed: false });
        out.invalid++;
      } else {
        const changed = parsed.value !== old;
        cells.push({ key: m.key, raw, value: parsed.value, old, changed });
        if (student && changed) out.changes++;
      }
    }
    if (student) out.matched++;
    else out.unknown++;
    out.rows.push({ sid, name: String(pick(r, NAME_HEADERS) ?? student?.name ?? ''), student, cells });
  }
  return out;
}

function courseRows(course: Course, students: Student[]) {
  const c = course.config;
  return students.map((s, idx) => {
    const row: Record<string, unknown> = {
      م: idx + 1,
      'رقم الجلوس': s.studentId,
      الاسم: s.name,
      البرنامج: s.program,
    };
    for (let i = 0; i < c.quizCount; i++) row[`كويز ${i + 1}`] = excelScore(s.quiz[i]);
    if (c.quizCount) row[`الكويزات (أفضل ${c.quizBestOf} من ${c.quizBestOf * c.quizMaxScore})`] = sectionAllAbsent(s.quiz, c.quizCount) ? 'غ' : round(quizTotal(s.quiz, c), 2);
    for (let i = 0; i < c.assignmentCount; i++) row[`تكليف ${i + 1}`] = excelScore(s.assignment[i]);
    if (c.assignmentCount)
      row[`التكليفات (أفضل ${c.assignmentBestOf} من ${c.assignmentBestOf * c.assignmentMaxScore})`] = sectionAllAbsent(s.assignment, c.assignmentCount)
        ? 'غ'
        : round(assignmentTotal(s.assignment, c), 2);
    if (c.enableBonus) row['البونص'] = excelScore(s.bonus);
    const total = studentTotal(s, c);
    row[`المجموع (من ${c.totalTargetScore})`] = total;
    row['النسبة %'] = c.totalTargetScore ? round((total / c.totalTargetScore) * 100, 1) : 0;
    row['الحالة'] = isPassing(total, c) ? 'ناجح' : 'دون الحد';
    return row;
  });
}

function excelScore(s: Score): string | number {
  if (s === ABSENT) return 'غ';
  if (s === null || s === undefined) return '';
  return Number(s);
}

/** تصدير المادة كاملة للكنترول */
export async function exportCourseWorkbook(data: CourseData) {
  const wb = makeBook();
  const rows = courseRows(data.course, data.students);
  const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ م: '', 'رقم الجلوس': '', الاسم: '' }]);
  ws['!cols'] = Object.keys(rows[0] ?? { a: 1 }).map((k) => ({ wch: k === 'الاسم' ? 34 : Math.max(10, k.length + 2) }));
  XLSX.utils.book_append_sheet(wb, ws, sheetName(data.course.code || data.course.name, new Set()));
  return saveBook(wb, safeFileName(`${data.course.name} - ${data.year.name}.xlsx`));
}

/** تصدير السنة كاملة: ورقة مجمعة + ورقة لكل مادة */
export async function exportYearWorkbook(yearId: string) {
  const year = await call('getYear', yearId);
  if (!year) throw new Error('السنة مش موجودة');
  const courses: CourseData[] = [];
  for (const c of year.courses) {
    const d = await call('getCourse', c.id);
    if (d) courses.push(d);
  }
  const wb = makeBook();
  const used = new Set<string>();
  const summary = new Map<string, Record<string, unknown>>();
  for (const d of courses) {
    for (const s of d.students) {
      const key = normalizeStudentId(s.studentId);
      const row = summary.get(key) ?? { 'رقم الجلوس': s.studentId, الاسم: s.name, البرنامج: s.program };
      row[`${d.course.code || d.course.name} (${d.course.config.totalTargetScore})`] = studentTotal(s, d.course.config);
      summary.set(key, row);
    }
  }
  const sumRows = [...summary.values()].sort((a, b) => String(a['رقم الجلوس']).localeCompare(String(b['رقم الجلوس']), 'en', { numeric: true }));
  const sumSheet = XLSX.utils.json_to_sheet(sumRows.length ? sumRows : [{ 'رقم الجلوس': '', الاسم: '' }]);
  sumSheet['!cols'] = [{ wch: 16 }, { wch: 34 }, { wch: 14 }, ...courses.map(() => ({ wch: 14 }))];
  XLSX.utils.book_append_sheet(wb, sumSheet, sheetName('ملخص المجاميع', used));
  for (const d of courses) {
    const rows = courseRows(d.course, d.students);
    const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ م: '' }]);
    ws['!cols'] = Object.keys(rows[0] ?? { a: 1 }).map((k) => ({ wch: k === 'الاسم' ? 34 : Math.max(10, k.length + 2) }));
    XLSX.utils.book_append_sheet(wb, ws, sheetName(d.course.code || d.course.name, used));
  }
  return saveBook(wb, safeFileName(`درجات ${year.year.name}.xlsx`));
}

export function readFile(file: File): Promise<ArrayBuffer> {
  return file.arrayBuffer();
}

export { formatScore };
