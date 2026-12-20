import { useState } from 'react';
import { ArrowLeft, Cloud, History, Undo2 } from 'lucide-react';
import type { AuditEntry } from '@shared/types';
import { call, fmtDate, timeAgo, useLive } from '../lib/api';
import { Badge, Button, Card, EmptyState, Loading, cx } from './ui';

function isBlank(v: unknown): boolean {
  return v === null || v === undefined || v === '';
}

function show(v: unknown): string {
  if (isBlank(v)) return 'فاضي';
  if (v === true) return 'نعم';
  if (v === false) return 'لا';
  if (typeof v === 'object') return '…';
  return String(v);
}

function dayKey(ms: number): string {
  return new Date(ms).toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export function AuditLog({ courseId, yearId }: { courseId?: string; yearId?: string }) {
  const [limit, setLimit] = useState(150);
  const log = useLive(
    () => call('getAudit', { courseId, yearId, limit }),
    [courseId, yearId, limit],
    (ev) => (courseId ? ev.courses.includes(courseId) : yearId ? ev.years.includes(yearId) : true),
  );
  if (log.loading && !log.data) return <Loading />;
  const entries = (log.data?.entries ?? []).filter((e) => !(e.f === 'deleted' && e.v === false && isBlank(e.prev)));
  if (!entries.length) {
    return (
      <Card>
        <EmptyState icon={<History className="size-8" />} title="لسه مفيش تعديلات" text="كل تعديل بيتعمل (منك أو من اللي بيرصد معاك) بيتسجل هنا: مين عدّل، وإمتى، والقيمة اتغيرت من كام لكام." />
      </Card>
    );
  }
  const groups: { day: string; items: AuditEntry[] }[] = [];
  for (const e of entries) {
    const d = dayKey(e.at);
    const last = groups[groups.length - 1];
    if (last && last.day === d) last.items.push(e);
    else groups.push({ day: d, items: [e] });
  }
  return (
    <div className="space-y-6">
      {groups.map((g) => (
        <div key={g.day}>
          <h4 className="mb-2 text-xs font-bold text-slate-500">{g.day}</h4>
          <Card className="divide-y divide-slate-100 overflow-hidden">
            {g.items.map((e) => (
              <div key={e.id} className={cx('flex items-center gap-4 px-4 py-2.5 text-sm', !e.applied && 'bg-slate-50/80')}>
                <div className="w-32 shrink-0">
                  <div className="truncate font-semibold text-slate-800">{e.n}</div>
                  <div className="num text-[11px] text-slate-400" title={fmtDate(e.at)}>
                    {timeAgo(e.at)}
                  </div>
                </div>
                <div className="min-w-0 flex-1 truncate text-slate-600">{e.label}</div>
                {e.f !== 'createdAt' && e.f !== 'config' && e.f !== 'work' && e.f !== 'programs' && (
                  <div className="num flex max-w-[40%] shrink-0 items-center gap-2 text-[13px]">
                    <span className={cx('truncate text-slate-400', !isBlank(e.prev) && 'line-through decoration-slate-300')}>{show(e.prev)}</span>
                    <ArrowLeft className="size-3.5 text-slate-300" />
                    <span className={cx('truncate font-semibold', e.applied ? 'text-slate-900' : 'text-slate-400')}>{show(e.v)}</span>
                  </div>
                )}
                <div className="flex w-36 shrink-0 justify-end gap-1">
                  {e.remote && (
                    <Badge color="sky" icon={<Cloud className="size-3" />}>
                      جهاز تاني
                    </Badge>
                  )}
                  {!e.applied && (
                    <Badge color="amber" icon={<Undo2 className="size-3" />}>
                      اتغطى بتعديل أحدث
                    </Badge>
                  )}
                </div>
              </div>
            ))}
          </Card>
        </div>
      ))}
      {log.data && log.data.total > entries.length && (
        <div className="text-center">
          <Button onClick={() => setLimit((l) => l + 300)}>عرض أقدم ({log.data.total - entries.length})</Button>
        </div>
      )}
    </div>
  );
}
