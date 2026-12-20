/** دوال بتبني التعديلات (Change) لكل عملية في الواجهة */
import { DEFAULT_PROGRAMS, normalizeConfig, normalizeStudentId } from './grading';
import type { Change, Course, GradingConfig, Score, Student } from './types';

export function newId(): string {
  return crypto.randomUUID();
}

export function createYear(name: string, programs: string[] = DEFAULT_PROGRAMS): { id: string; changes: Change[] } {
  const id = newId();
  const base = { e: 'year' as const, i: id, y: id, c: null };
  return {
    id,
    changes: [
      { ...base, f: 'name', v: name.trim() },
      { ...base, f: 'programs', v: programs },
      { ...base, f: 'archived', v: false },
      { ...base, f: 'createdAt', v: Date.now() },
    ],
  };
}

export function updateYear(yearId: string, patch: { name?: string; programs?: string[]; archived?: boolean; deleted?: boolean }): Change[] {
  return Object.entries(patch)
    .filter(([, v]) => v !== undefined)
    .map(([f, v]) => ({ e: 'year' as const, i: yearId, f, v, y: yearId, c: null }));
}

export interface CourseInput {
  name: string;
  code: string;
  instructor: string;
  config: GradingConfig;
}

export function createCourse(yearId: string, input: CourseInput): { id: string; changes: Change[] } {
  const id = newId();
  const base = { e: 'course' as const, i: id, y: yearId, c: id };
  return {
    id,
    changes: [
      { ...base, f: 'name', v: input.name.trim() },
      { ...base, f: 'code', v: input.code.trim().toUpperCase() },
      { ...base, f: 'instructor', v: input.instructor.trim() },
      { ...base, f: 'config', v: normalizeConfig(input.config) },
      { ...base, f: 'createdAt', v: Date.now() },
    ],
  };
}

export function updateCourse(course: Pick<Course, 'id' | 'yearId'>, patch: Partial<CourseInput> & { deleted?: boolean; work?: Record<string, string[]> }): Change[] {
  const base = { e: 'course' as const, i: course.id, y: course.yearId, c: course.id };
  const out: Change[] = [];
  if (patch.name !== undefined) out.push({ ...base, f: 'name', v: patch.name.trim() });
  if (patch.code !== undefined) out.push({ ...base, f: 'code', v: patch.code.trim().toUpperCase() });
  if (patch.instructor !== undefined) out.push({ ...base, f: 'instructor', v: patch.instructor.trim() });
  if (patch.config !== undefined) out.push({ ...base, f: 'config', v: normalizeConfig(patch.config) });
  if (patch.deleted !== undefined) out.push({ ...base, f: 'deleted', v: patch.deleted });
  if (patch.work !== undefined) out.push({ ...base, f: 'work', v: patch.work });
  return out;
}

/** معرّف الطالب ثابت من رقم الجلوس: لو جهازين ضافوا نفس الطالب في نفس الوقت يبقوا سجل واحد */
export function studentEntityId(courseId: string, studentId: string): string {
  return `${courseId}:${normalizeStudentId(studentId)}`;
}

export function upsertStudent(
  course: Pick<Course, 'id' | 'yearId'>,
  data: { studentId: string; name: string; program: string },
  existing?: Pick<Student, 'id' | 'name' | 'program'>,
): Change[] {
  const sid = normalizeStudentId(data.studentId);
  const id = existing?.id ?? studentEntityId(course.id, sid);
  const base = { e: 'student' as const, i: id, y: course.yearId, c: course.id };
  const out: Change[] = [];
  if (!existing) {
    out.push({ ...base, f: 'sid', v: sid });
    out.push({ ...base, f: 'deleted', v: false });
  }
  if (!existing || existing.name !== data.name.trim()) out.push({ ...base, f: 'name', v: data.name.trim() });
  if (!existing || existing.program !== data.program) out.push({ ...base, f: 'program', v: data.program });
  return out;
}

export function editStudent(student: Student, patch: { studentId?: string; name?: string; program?: string }): Change[] {
  const base = { e: 'student' as const, i: student.id, y: student.yearId, c: student.courseId };
  const out: Change[] = [];
  if (patch.studentId !== undefined) out.push({ ...base, f: 'sid', v: normalizeStudentId(patch.studentId) });
  if (patch.name !== undefined) out.push({ ...base, f: 'name', v: patch.name.trim() });
  if (patch.program !== undefined) out.push({ ...base, f: 'program', v: patch.program });
  return out;
}

export function deleteStudent(student: Pick<Student, 'id' | 'yearId' | 'courseId'>): Change[] {
  return [{ e: 'student', i: student.id, f: 'deleted', v: true, y: student.yearId, c: student.courseId }];
}

export function setScore(student: Pick<Student, 'id' | 'yearId' | 'courseId'>, key: string, value: Score): Change {
  return { e: 'student', i: student.id, f: key, v: value, y: student.yearId, c: student.courseId };
}
