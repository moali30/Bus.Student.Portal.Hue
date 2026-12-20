import { useMemo, useRef, useState } from 'react';
import { ArrowLeft, FileDown, FileSpreadsheet, FileUp } from 'lucide-react';
import { assessmentLabel, assessments, formatScore } from '@shared/grading';
import { canAssessment } from '@shared/permissions';
import { setScore } from '@shared/actions';
import type { Change, CourseData } from '@shared/types';
import { call, cleanError } from '../../lib/api';
import { downloadGradeTemplate, parseGrades, type GradeImport } from '../../lib/excel';
import { Badge, Button, Card, cx, useToast } from '../ui';

/** رفع درجات تقييم (أو أكتر) من ملف Excel */
export function UploadGrades({ data }: { data: CourseData }) {
  const { course, students, access } = data;
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const allowed = useMemo(
    () =>
      assessments(course.config).filter(
        (a) => access.role === 'owner' || (access.role === 'member' && canAssessment({ perms: access.perms, memberIds: access.memberIds, work: course.workAssignments }, a.key)),
      ),
    [course, access],
  );
  const [selected, setSelected] = useState<string[]>(allowed[0] ? [allowed[0].key] : []);
  const [result, setResult] = useState<GradeImport | null>(null);
  const [busy, setBusy] = useState(false);

  if (!allowed.length) {
    return <Card className="p-8 text-center text-sm text-slate-500">مفيش تقييمات مسموح لك ترصدها في المادة دي.</Card>;
  }

  const toggle = (k: string) => setSelected((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]));

  const onFile = async (file: File) => {
    try {
      const r = parseGrades(await file.arrayBuffer(), course, students, selected.length === 1 ? selected[0] : null);
      if (!r.keys.length) {
        toast('مقدرناش نلاقي عمود درجات معروف. سمّي العمود باسم التقييم (مثلاً «كويز 1») أو اختار تقييم واحد بس قبل الرفع', 'error');
        return;
      }
      const forbidden = r.keys.filter((k) => !allowed.some((a) => a.key === k));
      if (forbidden.length) toast(`الأعمدة دي مش مسموح لك ترصدها وهتتساب: ${forbidden.map(assessmentLabel).join('، ')}`, 'warning');
      setResult(r);
    } catch (e) {
      toast(`مقدرناش نقرا الملف: ${cleanError(e)}`, 'error');
    }
  };

  const apply = async () => {
    if (!result) return;
    setBusy(true);
    try {
      const allowedKeys = new Set(allowed.map((a) => a.key));
      const changes: Change[] = [];
      for (const row of result.rows) {
        if (!row.student) continue;
        for (const c of row.cells) if (c.changed && !c.error && c.value !== undefined && allowedKeys.has(c.key)) changes.push(setScore(row.student, c.key, c.value));
      }
      const r = await call('mutate', changes);
      if (r.rejected.length) toast(`${r.rejected.length} درجة اترفضت: ${r.rejected[0].reason}`, 'warning');
      else toast(`اترصدت ${r.applied} درجة`);
      setResult(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Step n={1} title="اختار التقييمات">
          <div className="flex flex-wrap gap-1.5">
            {allowed.map((a) => (
              <button
                key={a.key}
                onClick={() => toggle(a.key)}
                className={cx('rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors', selected.includes(a.key) ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 text-slate-600 hover:border-slate-300')}
              >
                {a.label}
              </button>
            ))}
          </div>
        </Step>
        <Step n={2} title="نزّل القالب واملاه">
          <p className="mb-3 text-xs text-slate-500">القالب فيه كل الطلاب بأرقام الجلوس، وعمود لكل تقييم اخترته.</p>
          <Button disabled={!selected.length} icon={<FileDown className="size-4" />} onClick={() => void downloadGradeTemplate(course, students, selected)}>
            تنزيل القالب
          </Button>
        </Step>
        <Step n={3} title="ارفع الملف">
          <p className="mb-3 text-xs text-slate-500">هتشوف كل التغييرات قبل ما تتحفظ.</p>
          <Button variant="primary" icon={<FileUp className="size-4" />} onClick={() => fileRef.current?.click()}>
            رفع ملف Excel
          </Button>
          <input
            ref={fileRef}
            type="file"
            hidden
            accept=".xlsx,.xls,.csv"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onFile(f);
              e.target.value = '';
            }}
          />
        </Step>
      </div>

      {result && (
        <Card className="overflow-hidden animate-fade-in">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-3">
            <FileSpreadsheet className="size-5 text-emerald-600" />
            <span className="font-bold text-slate-800">مراجعة قبل الحفظ</span>
            <span className="text-sm text-slate-500">({result.keys.map(assessmentLabel).join('، ')})</span>
            <div className="mr-auto flex gap-2">
              <Badge color="green">{result.changes} درجة هتتغير</Badge>
              {result.unknown > 0 && <Badge color="amber">{result.unknown} رقم جلوس مش في الكشف</Badge>}
              {result.invalid > 0 && <Badge color="red">{result.invalid} قيمة غلط</Badge>}
            </div>
          </div>
          <div className="max-h-[55vh] overflow-auto">
            <table className="num w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-2 text-right">رقم الجلوس</th>
                  <th className="px-4 py-2 text-right">الاسم</th>
                  {result.keys.map((k) => (
                    <th key={k} className="px-3 py-2 text-center">
                      {assessmentLabel(k)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.rows
                  .filter((r) => !r.student || r.cells.some((c) => c.changed || c.error))
                  .map((r) => (
                    <tr key={r.sid} className={cx(!r.student && 'bg-amber-50/50')}>
                      <td className="px-4 py-1.5 font-mono">{r.sid}</td>
                      <td className="px-4 py-1.5">{r.student ? r.student.name : <span className="text-amber-700">{r.name || '—'} (مش في الكشف)</span>}</td>
                      {result.keys.map((k) => {
                        const c = r.cells.find((x) => x.key === k);
                        if (!c) return <td key={k} className="px-3 text-center text-slate-300">—</td>;
                        if (c.error)
                          return (
                            <td key={k} className="px-3 text-center text-xs font-semibold text-rose-600" title={c.error}>
                              {String(c.raw)} ✕
                            </td>
                          );
                        return (
                          <td key={k} className="px-3 text-center">
                            {c.changed ? (
                              <span className="inline-flex items-center gap-1.5">
                                <span className="text-slate-400 line-through">{formatScore(c.old) || '—'}</span>
                                <ArrowLeft className="size-3 text-slate-300" />
                                <span className="font-bold text-emerald-700">{formatScore(c.value ?? null)}</span>
                              </span>
                            ) : (
                              <span className="text-slate-400">{formatScore(c.value ?? null)}</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
              </tbody>
            </table>
            {result.changes === 0 && result.unknown === 0 && result.invalid === 0 && <p className="py-8 text-center text-sm text-slate-500">كل الدرجات في الملف زي اللي في البرنامج بالظبط.</p>}
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3">
            <Button onClick={() => setResult(null)}>إلغاء</Button>
            <Button variant="primary" loading={busy} disabled={!result.changes} onClick={() => void apply()}>
              حفظ {result.changes} درجة
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center gap-2">
        <span className="flex size-6 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">{n}</span>
        <h3 className="text-sm font-bold text-slate-800">{title}</h3>
      </div>
      {children}
    </Card>
  );
}
