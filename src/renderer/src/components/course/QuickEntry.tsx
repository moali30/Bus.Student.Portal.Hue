import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ListOrdered, Search, Undo2, Zap } from 'lucide-react';
import { assessments, formatScore, getScore, isEmpty, parseScoreInput } from '@shared/grading';
import { canAssessment } from '@shared/permissions';
import { setScore } from '@shared/actions';
import type { CourseData, Score, Student } from '@shared/types';
import { call } from '../../lib/api';
import { Button, Card, Input, ProgressBar, Select, cx, useToast } from '../ui';

interface Recent {
  student: Student;
  key: string;
  value: Score;
  prev: Score;
}

/** الرصد السريع: تختار التقييم، تكتب رقم الجلوس أو الاسم، تكتب الدرجة، Enter */
export function QuickEntry({ data }: { data: CourseData }) {
  const { course, students, access } = data;
  const toast = useToast();
  const options = useMemo(
    () =>
      assessments(course.config).filter(
        (a) => access.role === 'owner' || (access.role === 'member' && canAssessment({ perms: access.perms, memberIds: access.memberIds, work: course.workAssignments }, a.key)),
      ),
    [course, access],
  );
  const [key, setKey] = useState(options[0]?.key ?? '');
  const [mode, setMode] = useState<'search' | 'sequence'>('search');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Student | null>(null);
  const [grade, setGrade] = useState('');
  const [seqIndex, setSeqIndex] = useState(0);
  const [onlyEmpty, setOnlyEmpty] = useState(true);
  const [recent, setRecent] = useState<Recent[]>([]);
  const queryRef = useRef<HTMLInputElement>(null);
  const gradeRef = useRef<HTMLInputElement>(null);

  const assessment = options.find((o) => o.key === key);
  const filled = students.filter((s) => !isEmpty(getScore(s, key))).length;

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const exact = students.filter((s) => s.studentId === q);
    if (exact.length) return exact;
    return students.filter((s) => s.studentId.startsWith(q) || s.name.toLowerCase().includes(q)).slice(0, 8);
  }, [query, students]);

  const sequence = useMemo(() => (onlyEmpty ? students.filter((s) => isEmpty(getScore(s, key))) : students), [students, key, onlyEmpty]);
  const seqStudent = mode === 'sequence' ? (sequence[Math.min(seqIndex, sequence.length - 1)] ?? null) : null;
  const current = mode === 'sequence' ? seqStudent : picked;

  useEffect(() => {
    setPicked(null);
    setQuery('');
    setGrade('');
    setSeqIndex(0);
    setTimeout(() => (mode === 'search' ? queryRef.current : gradeRef.current)?.focus(), 50);
  }, [key, mode]);

  if (!options.length) {
    return (
      <Card className="p-8 text-center text-sm text-slate-500">
        {access.role === 'readonly' ? 'البيانات دي للقراية بس.' : 'مفيش تقييمات مسموح لك ترصدها في المادة دي.'}
      </Card>
    );
  }

  const pick = (s: Student) => {
    setPicked(s);
    setGrade(formatScore(getScore(s, key)));
    setTimeout(() => gradeRef.current?.select(), 20);
  };

  const submit = async () => {
    if (!current || !assessment) return;
    const parsed = parseScoreInput(grade, assessment.max);
    if (!parsed.ok) {
      toast(parsed.error, 'error');
      gradeRef.current?.select();
      return;
    }
    const prev = getScore(current, key);
    if (parsed.value !== prev) {
      const r = await call('mutate', [setScore(current, key, parsed.value)]);
      if (r.rejected.length) {
        toast(r.rejected[0].reason, 'error');
        return;
      }
      setRecent((l) => [{ student: current, key, value: parsed.value, prev }, ...l].slice(0, 12));
    }
    setGrade('');
    if (mode === 'search') {
      setPicked(null);
      setQuery('');
      queryRef.current?.focus();
    } else {
      if (!onlyEmpty) setSeqIndex((i) => i + 1);
      setTimeout(() => gradeRef.current?.focus(), 20);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
      <Card className="p-6">
        <div className="flex flex-wrap items-center gap-3">
          <Select value={key} onChange={(e) => setKey(e.target.value)} className="w-48">
            {options.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
                {o.max !== null ? ` (من ${o.max})` : ''}
              </option>
            ))}
          </Select>
          <div className="flex rounded-xl bg-slate-100 p-1">
            <button className={cx('flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold', mode === 'search' ? 'bg-white shadow-sm' : 'text-slate-500')} onClick={() => setMode('search')}>
              <Search className="size-4" /> بالبحث
            </button>
            <button className={cx('flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold', mode === 'sequence' ? 'bg-white shadow-sm' : 'text-slate-500')} onClick={() => setMode('sequence')}>
              <ListOrdered className="size-4" /> بالترتيب
            </button>
          </div>
          {mode === 'sequence' && (
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" className="accent-brand-600" checked={onlyEmpty} onChange={(e) => setOnlyEmpty(e.target.checked)} />
              الفاضيين بس
            </label>
          )}
          <div className="mr-auto w-48">
            <div className="mb-1 flex justify-between text-xs text-slate-500">
              <span>اترصد</span>
              <span className="num font-semibold">
                {filled} / {students.length}
              </span>
            </div>
            <ProgressBar value={students.length ? (filled / students.length) * 100 : 0} tone={filled === students.length ? 'green' : 'brand'} />
          </div>
        </div>

        <div className="mx-auto mt-10 max-w-xl">
          {mode === 'search' && (
            <div className="relative">
              <label className="mb-2 block text-sm font-semibold text-slate-600">رقم الجلوس أو الاسم</label>
              <Input
                ref={queryRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPicked(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && matches[0]) {
                    e.preventDefault();
                    pick(matches[0]);
                  }
                }}
                className="num h-14 text-lg"
                placeholder="اكتب واضغط Enter"
              />
              {!picked && matches.length > 0 && (
                <div className="absolute inset-x-0 top-full z-10 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
                  {matches.map((s, i) => (
                    <button key={s.id} onClick={() => pick(s)} className={cx('flex w-full items-center justify-between px-4 py-2.5 text-right text-sm hover:bg-slate-50', i === 0 && 'bg-brand-50/50')}>
                      <span className="font-semibold text-slate-800">{s.name}</span>
                      <span className="num font-mono text-slate-500">{s.studentId}</span>
                    </button>
                  ))}
                </div>
              )}
              {query && !matches.length && <p className="mt-2 text-sm text-rose-600">مفيش طالب بالرقم أو الاسم ده</p>}
            </div>
          )}

          {current ? (
            <div className="mt-6 rounded-2xl border border-brand-100 bg-brand-50/40 p-6 animate-fade-in">
              <div className="flex items-baseline justify-between">
                <div>
                  <div className="text-xl font-bold text-slate-900">{current.name}</div>
                  <div className="num font-mono text-sm text-slate-500">
                    {current.studentId} · {current.program}
                  </div>
                </div>
                {!isEmpty(getScore(current, key)) && <span className="text-xs text-slate-500">الحالية: {formatScore(getScore(current, key))}</span>}
              </div>
              <div className="mt-5 flex items-center gap-3">
                <Input
                  ref={gradeRef}
                  dir="ltr"
                  value={grade}
                  onChange={(e) => setGrade(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void submit();
                    }
                    if (e.key === 'Escape' && mode === 'search') {
                      setPicked(null);
                      queryRef.current?.focus();
                    }
                  }}
                  className="num h-16 w-40 text-center text-3xl font-bold"
                  placeholder="—"
                />
                <div className="text-sm text-slate-500">
                  {assessment?.max !== null && <div className="num">من {assessment?.max}</div>}
                  <div>«غ» للغياب</div>
                </div>
                <Button variant="primary" size="lg" className="mr-auto" icon={<Zap className="size-5" />} onClick={() => void submit()}>
                  حفظ واللي بعده
                </Button>
              </div>
              {mode === 'sequence' && (
                <div className="mt-4 flex justify-between text-xs text-slate-500">
                  <button disabled={seqIndex === 0} className="hover:text-slate-800 disabled:opacity-30" onClick={() => setSeqIndex((i) => Math.max(0, i - 1))}>
                    → السابق
                  </button>
                  <span className="num">
                    {Math.min(seqIndex + 1, sequence.length)} من {sequence.length}
                  </span>
                  <button disabled={seqIndex >= sequence.length - 1} className="hover:text-slate-800 disabled:opacity-30" onClick={() => setSeqIndex((i) => i + 1)}>
                    التالي ←
                  </button>
                </div>
              )}
            </div>
          ) : mode === 'sequence' ? (
            <div className="mt-6 rounded-2xl border border-emerald-100 bg-emerald-50 p-8 text-center text-emerald-700">
              <Check className="mx-auto mb-2 size-8" />
              <div className="font-bold">خلصت {assessment?.label} لكل الطلاب</div>
            </div>
          ) : null}
        </div>
      </Card>

      <Card className="p-5">
        <h3 className="mb-3 text-sm font-bold text-slate-700">آخر اللي اترصد</h3>
        {recent.length === 0 ? (
          <p className="text-sm text-slate-400">لسه مفيش</p>
        ) : (
          <ul className="space-y-1.5">
            {recent.map((r, i) => (
              <li key={i} className="flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50">
                <span className="num w-10 text-center font-bold text-brand-700">{formatScore(r.value)}</span>
                <span className="min-w-0 flex-1 truncate text-slate-700">{r.student.name}</span>
                <button
                  title="تراجع"
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  onClick={async () => {
                    await call('mutate', [setScore(r.student, r.key, r.prev)]);
                    setRecent((l) => l.filter((_, j) => j !== i));
                    toast('اترجعت الدرجة القديمة', 'info');
                  }}
                >
                  <Undo2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
