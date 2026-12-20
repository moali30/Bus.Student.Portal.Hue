import { useMemo, useState } from 'react';
import { AlertTriangle, BarChart3 } from 'lucide-react';
import { courseStats, passMark, round, studentTotal } from '@shared/grading';
import type { CourseData } from '@shared/types';
import { Badge, Card, EmptyState, Select, Stat, cx } from '../ui';

export function StatsTab({ data }: { data: CourseData }) {
  const { course, students, year } = data;
  const config = course.config;
  const [program, setProgram] = useState('ALL');
  const programs = useMemo(() => {
    const set = new Set(year.programs);
    for (const s of students) if (s.program) set.add(s.program);
    return [...set].filter((p) => students.some((s) => s.program === p));
  }, [year.programs, students]);
  const list = useMemo(() => students.filter((s) => program === 'ALL' || s.program === program), [students, program]);
  const st = useMemo(() => courseStats(list, config), [list, config]);

  const byProgram = useMemo(
    () =>
      programs.map((p) => {
        const ss = students.filter((s) => s.program === p);
        const totals = ss.map((s) => studentTotal(s, config));
        return { program: p, count: ss.length, average: totals.length ? round(totals.reduce((a, b) => a + b, 0) / totals.length, 2) : 0 };
      }),
    [programs, students, config],
  );

  if (!students.length) {
    return (
      <Card>
        <EmptyState icon={<BarChart3 className="size-8" />} title="مفيش بيانات لسه" text="الإحصائيات بتظهر لما تضيف طلاب وترصد درجات." />
      </Card>
    );
  }

  const target = config.totalTargetScore;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <Select value={program} onChange={(e) => setProgram(e.target.value)} className="w-48">
          <option value="ALL">كل البرامج</option>
          {programs.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </Select>
        <span className="text-sm text-slate-500">
          حد النجاح: <span className="num font-semibold text-slate-700">{passMark(config)}</span> من {target}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="عدد الطلاب" value={st.count} />
        <Stat label="المتوسط" value={st.average} hint={`من ${target} · الوسيط ${st.median}`} tone="brand" />
        <Stat label="نسبة النجاح" value={`${st.passRate}%`} hint={`${st.passCount} ناجح · ${st.failCount} دون الحد`} tone={st.passRate >= 50 ? 'green' : 'red'} />
        <Stat label="اكتمال الرصد" value={`${st.completion}%`} hint={`نسبة الخانات الفاضية أو الغياب ${st.absenceRate}%`} tone={st.completion === 100 ? 'green' : 'amber'} />
        <Stat label="أعلى درجة" value={st.max} />
        <Stat label="أقل درجة" value={st.min} />
        <Stat label="الانحراف المعياري" value={st.stdDev} />
        <Stat label="معامل الاختلاف" value={st.average ? `${round((st.stdDev / st.average) * 100, 1)}%` : '—'} hint="كل ما يقل، الدرجات تبقى أقرب لبعض" />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Card className="p-5">
          <h3 className="text-sm font-bold text-slate-800">توزيع المجاميع</h3>
          <p className="mb-4 text-xs text-slate-500">عدد الطلاب في كل شريحة من الدرجة الكلية</p>
          <Histogram bins={st.histogram} target={target} pass={passMark(config)} />
        </Card>
        <Card className="p-5">
          <h3 className="text-sm font-bold text-slate-800">متوسط كل تقييم</h3>
          <p className="mb-4 text-xs text-slate-500">كنسبة من الدرجة العظمى للتقييم، وجنبه عدد اللي اترصدلهم</p>
          <HBars
            rows={st.perAssessment
              .filter((a) => a.max !== null)
              .map((a) => ({
                label: a.label,
                value: a.max ? round((a.average / a.max) * 100, 0) : 0,
                display: `${a.average} من ${a.max}`,
                extra: `${a.filled}/${st.count}`,
              }))}
            max={100}
            suffix="%"
          />
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {byProgram.length > 1 && (
          <Card className="p-5">
            <h3 className="text-sm font-bold text-slate-800">متوسط المجموع حسب البرنامج</h3>
            <p className="mb-4 text-xs text-slate-500">من {target}</p>
            <HBars rows={byProgram.map((p) => ({ label: p.program, value: p.average, display: String(p.average), extra: `${p.count} طالب` }))} max={target} />
          </Card>
        )}
        <Card className={cx('overflow-hidden', byProgram.length <= 1 && 'xl:col-span-2')}>
          <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-3">
            <AlertTriangle className="size-4 text-rose-500" />
            <h3 className="text-sm font-bold text-slate-800">طلاب تحت حد النجاح</h3>
            <Badge color="red" className="mr-auto">
              {st.atRisk.length}
            </Badge>
          </div>
          {st.atRisk.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-emerald-700">كل الطلاب فوق حد النجاح</p>
          ) : (
            <div className="max-h-80 overflow-y-auto">
              <table className="num w-full text-sm">
                <tbody className="divide-y divide-slate-100">
                  {st.atRisk.map(({ student, total }) => (
                    <tr key={student.id}>
                      <td className="px-5 py-2 font-mono text-xs text-slate-500">{student.studentId}</td>
                      <td className="px-2 py-2 font-semibold text-slate-800">{student.name}</td>
                      <td className="px-2 py-2 text-xs text-slate-500">{student.program}</td>
                      <td className="px-5 py-2 text-left font-bold text-rose-600">
                        {total} <span className="text-xs font-normal text-slate-400">/ {target}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

/** مدرج تكراري: لون واحد، أعمدة رفيعة بمسافة 2px، وخط لحد النجاح */
function Histogram({ bins, target, pass }: { bins: { from: number; to: number; count: number }[]; target: number; pass: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const maxCount = Math.max(1, ...bins.map((b) => b.count));
  const H = 180;
  const passPct = target ? (pass / target) * 100 : 50;
  const ticks = [0, Math.ceil(maxCount / 2), maxCount].filter((v, i, a) => a.indexOf(v) === i);
  return (
    <div dir="ltr" className="num relative select-none">
      <div className="flex">
        <div className="relative w-7 shrink-0 text-[10px] text-slate-400" style={{ height: H }}>
          {ticks.map((t) => (
            <span key={t} className="absolute right-1.5 -translate-y-1/2" style={{ top: H - (t / maxCount) * H }}>
              {t}
            </span>
          ))}
        </div>
        <div className="relative flex-1" style={{ height: H }}>
          {ticks.map((t) => (
            <div key={t} className="absolute inset-x-0 border-t border-slate-100" style={{ top: H - (t / maxCount) * H }} />
          ))}
          <div className="absolute inset-0 flex items-end gap-[2px]">
            {bins.map((b, i) => (
              <div key={i} className="relative flex h-full flex-1 items-end" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <div
                  className={cx('w-full rounded-t-[4px] transition-colors', hover === i ? 'bg-brand-700' : 'bg-brand-500')}
                  style={{ height: b.count ? Math.max(2, (b.count / maxCount) * H) : 0 }}
                />
              </div>
            ))}
          </div>
          <div className="pointer-events-none absolute inset-y-0 border-l-2 border-dashed border-slate-400" style={{ left: `${passPct}%` }}>
            <span className="absolute -top-1 left-1 whitespace-nowrap rounded bg-white/90 px-1 text-[10px] font-semibold text-slate-600" dir="rtl">
              حد النجاح {pass}
            </span>
          </div>
          {hover !== null && (
            <div
              className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs shadow-lg"
              style={{ left: `${((hover + 0.5) / bins.length) * 100}%`, bottom: Math.min(H - 30, (bins[hover].count / maxCount) * H + 6) }}
              dir="rtl"
            >
              <div className="font-semibold text-slate-800">{bins[hover].count} طالب</div>
              <div className="text-slate-500">
                من {bins[hover].from} لـ {bins[hover].to}
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="ml-7 mt-1.5 flex justify-between border-t border-slate-200 pt-1 text-[10px] text-slate-400">
        <span>0</span>
        <span>{round(target / 2, 1)}</span>
        <span>{target}</span>
      </div>
    </div>
  );
}

/** أعمدة أفقية: لون واحد، والقيمة مكتوبة جنب كل عمود */
function HBars({ rows, max, suffix = '' }: { rows: { label: string; value: number; display: string; extra?: string }[]; max: number; suffix?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={r.label} className="flex items-center gap-3 text-xs" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} title={`${r.label}: ${r.display}${r.extra ? ` · ${r.extra}` : ''}`}>
          <span className="w-20 shrink-0 truncate font-semibold text-slate-600">{r.label}</span>
          <div className="relative h-5 flex-1 rounded bg-slate-50">
            <div
              className={cx('h-full rounded-l-[4px] transition-colors', hover === i ? 'bg-brand-700' : 'bg-brand-500')}
              style={{ width: `${max ? Math.max(0, Math.min(100, (r.value / max) * 100)) : 0}%` }}
            />
          </div>
          <span className="num w-16 shrink-0 font-semibold text-slate-700">
            {r.value}
            {suffix}
          </span>
          {r.extra && <span className="num w-14 shrink-0 text-slate-400">{r.extra}</span>}
        </div>
      ))}
    </div>
  );
}
