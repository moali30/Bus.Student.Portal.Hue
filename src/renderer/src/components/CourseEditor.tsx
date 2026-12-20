import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { DEFAULT_CONFIG, normalizeConfig } from '@shared/grading';
import type { CourseInput } from '@shared/actions';
import type { GradingConfig } from '@shared/types';
import { Field, Input, Toggle, cx } from './ui';

export function emptyCourse(): CourseInput {
  return { name: '', code: '', instructor: '', config: { ...DEFAULT_CONFIG } };
}

function num(v: string): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** نموذج بيانات المادة ونظام الدرجات (نفس "Course Architecture" في البرنامج القديم) */
export function CourseEditor({ value, onChange, disabled }: { value: CourseInput; onChange: (v: CourseInput) => void; disabled?: boolean }) {
  const c = value.config;
  const setConfig = (patch: Partial<GradingConfig>) => onChange({ ...value, config: { ...c, ...patch } });

  const setCount = (kind: 'quiz' | 'assignment', count: number) => {
    count = Math.max(0, Math.min(20, Math.floor(count)));
    if (kind === 'quiz') {
      const arr = Array.from({ length: count }, (_, i) => c.quizIndividualMaxScores[i] ?? c.quizMaxScore);
      setConfig({ quizCount: count, quizIndividualMaxScores: arr, quizBestOf: Math.min(c.quizBestOf, count) });
    } else {
      const arr = Array.from({ length: count }, (_, i) => c.assignmentIndividualMaxScores[i] ?? c.assignmentMaxScore);
      setConfig({ assignmentCount: count, assignmentIndividualMaxScores: arr, assignmentBestOf: Math.min(c.assignmentBestOf, count) });
    }
  };

  const quizSum = c.quizBestOf * c.quizMaxScore;
  const assignSum = c.assignmentBestOf * c.assignmentMaxScore;
  const sum = quizSum + assignSum;
  const matches = Math.abs(sum - c.totalTargetScore) < 0.001;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Field label="اسم المادة" className="md:col-span-2">
          <Input disabled={disabled} value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} placeholder="مثلاً: مبادئ المحاسبة" />
        </Field>
        <Field label="كود المادة">
          <Input disabled={disabled} dir="ltr" className="text-right uppercase" value={value.code} onChange={(e) => onChange({ ...value, code: e.target.value })} placeholder="ACC101" />
        </Field>
        <Field label="أستاذ المقرر" hint="بيظهر في الكشف الرسمي" className="md:col-span-2">
          <Input disabled={disabled} value={value.instructor} onChange={(e) => onChange({ ...value, instructor: e.target.value })} />
        </Field>
        <Field label="الدرجة الكلية للأعمال">
          <Input disabled={disabled} type="number" min={0} className="num" value={c.totalTargetScore} onChange={(e) => setConfig({ totalTargetScore: num(e.target.value) })} />
        </Field>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section
          title="الكويزات"
          disabled={disabled}
          count={c.quizCount}
          max={c.quizMaxScore}
          best={c.quizBestOf}
          individual={c.quizIndividualMaxScores}
          label="كويز"
          onCount={(n) => setCount('quiz', n)}
          onMax={(m) =>
            setConfig({
              quizMaxScore: m,
              quizIndividualMaxScores: c.quizIndividualMaxScores.map((x) => (x === c.quizMaxScore ? m : x)),
            })
          }
          onBest={(b) => setConfig({ quizBestOf: Math.max(0, Math.min(c.quizCount, Math.floor(b))) })}
          onIndividual={(i, v) => {
            const arr = [...c.quizIndividualMaxScores];
            arr[i] = v;
            setConfig({ quizIndividualMaxScores: arr });
          }}
        />
        <Section
          title="التكليفات (أوراق العمل)"
          disabled={disabled}
          count={c.assignmentCount}
          max={c.assignmentMaxScore}
          best={c.assignmentBestOf}
          individual={c.assignmentIndividualMaxScores}
          label="تكليف"
          onCount={(n) => setCount('assignment', n)}
          onMax={(m) =>
            setConfig({
              assignmentMaxScore: m,
              assignmentIndividualMaxScores: c.assignmentIndividualMaxScores.map((x) => (x === c.assignmentMaxScore ? m : x)),
            })
          }
          onBest={(b) => setConfig({ assignmentBestOf: Math.max(0, Math.min(c.assignmentCount, Math.floor(b))) })}
          onIndividual={(i, v) => {
            const arr = [...c.assignmentIndividualMaxScores];
            arr[i] = v;
            setConfig({ assignmentIndividualMaxScores: arr });
          }}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
        <Toggle disabled={disabled} checked={c.enableBonus} onChange={(v) => setConfig({ enableBonus: v })} label="درجة بونص (بتتضاف على المجموع)" />
        <div className={cx('flex items-center gap-2 text-sm font-medium', matches ? 'text-emerald-700' : 'text-amber-700')}>
          {matches ? <CheckCircle2 className="size-4" /> : <AlertTriangle className="size-4" />}
          <span className="num">
            الكويزات {quizSum} + التكليفات {assignSum} = {sum}
            {matches ? ' — مطابق للدرجة الكلية' : ` — الدرجة الكلية ${c.totalTargetScore}`}
          </span>
        </div>
      </div>
    </div>
  );
}

function Section(props: {
  title: string;
  label: string;
  disabled?: boolean;
  count: number;
  max: number;
  best: number;
  individual: number[];
  onCount: (n: number) => void;
  onMax: (n: number) => void;
  onBest: (n: number) => void;
  onIndividual: (i: number, v: number) => void;
}) {
  const [showEach, setShowEach] = useState(() => props.individual.some((x) => x !== props.max));
  useEffect(() => {
    if (props.individual.some((x) => x !== props.max)) setShowEach(true);
  }, [props.individual, props.max]);
  return (
    <div className="rounded-xl border border-slate-200 p-4">
      <h4 className="mb-3 text-sm font-bold text-slate-800">{props.title}</h4>
      <div className="grid grid-cols-3 gap-3">
        <Field label="العدد">
          <Input disabled={props.disabled} type="number" min={0} max={20} className="num" value={props.count} onChange={(e) => props.onCount(num(e.target.value))} />
        </Field>
        <Field label="الدرجة لكل واحد">
          <Input disabled={props.disabled} type="number" min={0} className="num" value={props.max} onChange={(e) => props.onMax(num(e.target.value))} />
        </Field>
        <Field label="يتحسب أفضل">
          <Input disabled={props.disabled} type="number" min={0} max={props.count} className="num" value={props.best} onChange={(e) => props.onBest(num(e.target.value))} />
        </Field>
      </div>
      {props.count > 0 && (
        <div className="mt-3">
          <button type="button" className="text-xs font-semibold text-brand-600 hover:underline" onClick={() => setShowEach((v) => !v)}>
            {showEach ? 'إخفاء الدرجات المختلفة' : `درجة مختلفة لكل ${props.label}؟`}
          </button>
          {showEach && (
            <div className="mt-2 grid grid-cols-5 gap-2">
              {props.individual.map((v, i) => (
                <label key={i} className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-slate-500">
                    {props.label} {i + 1}
                  </span>
                  <Input disabled={props.disabled} type="number" min={0} className="num h-9 px-2" value={v} onChange={(e) => props.onIndividual(i, num(e.target.value))} />
                </label>
              ))}
            </div>
          )}
          <p className="mt-2 text-xs text-slate-500">
            كل {props.label} بيتحول لمقياس من {props.max}، وبيتحسب أفضل {props.best} من {props.count}.
          </p>
        </div>
      )}
    </div>
  );
}

export function validCourse(v: CourseInput): string | null {
  if (!v.name.trim()) return 'اكتب اسم المادة';
  const c = normalizeConfig(v.config);
  if (c.quizCount + c.assignmentCount === 0 && !c.enableBonus) return 'لازم يبقى فيه تقييم واحد على الأقل';
  return null;
}
