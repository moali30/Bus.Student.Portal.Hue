import { useEffect, useState } from 'react';
import { Info, UsersRound } from 'lucide-react';
import { assessments } from '@shared/grading';
import { updateCourse } from '@shared/actions';
import type { CourseData } from '@shared/types';
import { call } from '../../lib/api';
import { Button, Card, EmptyState, cx, useToast } from '../ui';

/** توزيع الرصد: كل كويز/تكليف مين يرصده (للأعضاء اللي صلاحيتهم «المخصص له بس») */
export function WorkDivision({ data }: { data: CourseData }) {
  const { course, members, access } = data;
  const toast = useToast();
  const canEdit = access.role === 'owner' || (access.role === 'member' && access.perms.settings);
  const list = assessments(course.config);
  const people = members.filter((m) => !m.owner && !m.revoked);
  const [work, setWork] = useState(course.workAssignments);
  useEffect(() => setWork(course.workAssignments), [course.workAssignments]);
  const dirty = JSON.stringify(work) !== JSON.stringify(course.workAssignments);

  if (!people.length) {
    return (
      <Card>
        <EmptyState
          icon={<UsersRound className="size-8" />}
          title="مفيش حد مشارك في المادة"
          text="لما تشارك المادة (أو السنة) مع زملاء صلاحيتهم «يرصد التقييمات المخصصة له بس»، تقدر هنا توزع عليهم الكويزات والتكليفات."
        />
      </Card>
    );
  }

  const toggle = (key: string, memberId: string) => {
    if (!canEdit) return;
    setWork((w) => {
      const cur = w[key] ?? [];
      return { ...w, [key]: cur.includes(memberId) ? cur.filter((x) => x !== memberId) : [...cur, memberId] };
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-xl border border-sky-100 bg-sky-50 px-4 py-3 text-sm text-sky-800">
        <Info className="mt-0.5 size-4 shrink-0" />
        <div>
          علّم على التقييمات اللي كل شخص يرصدها. التوزيع بيأثر بس على اللي صلاحيتهم «المخصص له بس»؛ اللي صلاحيته «كل التقييمات» يقدر يرصد أي حاجة. وإنت كصاحب المادة تقدر ترصد كله.
        </div>
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>
              <th className="px-4 py-3 text-right font-bold">التقييم</th>
              {people.map((m) => (
                <th key={m.id} className="px-4 py-3 text-center font-bold">
                  <div className="text-slate-800">{m.name}</div>
                  <div className="font-medium text-slate-400">{m.perms.grades === 'all' ? 'كل التقييمات' : m.perms.grades === 'assigned' ? 'المخصص له' : 'مشاهدة'}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {list.map((a) => (
              <tr key={a.key}>
                <td className="px-4 py-2.5 font-semibold text-slate-700">{a.label}</td>
                {people.map((m) => {
                  const on = (work[a.key] ?? []).includes(m.id);
                  const implicit = m.perms.grades === 'all';
                  return (
                    <td key={m.id} className="px-4 py-2 text-center">
                      <button
                        disabled={!canEdit || implicit || m.perms.grades === 'none'}
                        onClick={() => toggle(a.key, m.id)}
                        className={cx(
                          'size-7 rounded-lg border-2 text-xs font-bold transition-colors',
                          implicit ? 'border-emerald-200 bg-emerald-50 text-emerald-600' : on ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 hover:border-slate-300',
                          m.perms.grades === 'none' && 'opacity-30',
                        )}
                      >
                        {implicit || on ? '✓' : ''}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {canEdit && dirty && (
        <div className="flex gap-2">
          <Button
            variant="primary"
            onClick={async () => {
              const r = await call('mutate', updateCourse(course, { work }));
              if (r.rejected.length) toast(r.rejected[0].reason, 'error');
              else toast('اتحفظ التوزيع');
            }}
          >
            حفظ التوزيع
          </Button>
          <Button onClick={() => setWork(course.workAssignments)}>تراجع</Button>
        </div>
      )}
    </div>
  );
}
