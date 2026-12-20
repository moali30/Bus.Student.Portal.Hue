import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Archive, BookOpen, CalendarPlus, ChevronDown, Download, KeyRound, RotateCcw, Share2, Users } from 'lucide-react';
import { createYear, updateYear } from '@shared/actions';
import { DEFAULT_PROGRAMS } from '@shared/grading';
import type { YearSummary } from '@shared/types';
import { call, cleanError, useLive } from '../lib/api';
import { useApp } from '../lib/app-state';
import { Badge, Button, Card, EmptyState, Field, Input, Loading, Modal, cx, useToast } from '../components/ui';
import { JoinDialog } from '../components/JoinDialog';
import { ProgramsEditor } from '../components/ProgramsEditor';
import { exportYearWorkbook } from '../lib/excel';

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'صباح الخير';
  if (h < 18) return 'مساء الخير';
  return 'مساء النور';
}

export function HomePage() {
  const { settings } = useApp();
  const years = useLive(() => call('listYears'), [], (ev) => ev.years.length > 0 || ev.shares);
  const trash = useLive(() => call('getTrash', null), [], (ev) => ev.years.length > 0);
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const toast = useToast();

  const list = years.data ?? [];
  const current = list.filter((y) => !y.archived);
  const archived = list.filter((y) => y.archived);

  return (
    <div className="mx-auto max-w-6xl px-8 py-8 animate-fade-in">
      <div className="mb-8 flex items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-slate-500">{greeting()}{settings?.deviceName ? `، ${settings.deviceName}` : ''}</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">السنوات الدراسية</h1>
        </div>
        <div className="flex gap-2">
          <Button icon={<KeyRound className="size-4" />} onClick={() => setJoining(true)}>
            انضمام لمشاركة
          </Button>
          <Button variant="primary" icon={<CalendarPlus className="size-4" />} onClick={() => setCreating(true)}>
            سنة دراسية جديدة
          </Button>
        </div>
      </div>

      {years.loading && !years.data ? (
        <Loading />
      ) : current.length === 0 ? (
        <Card>
          <EmptyState
            icon={<CalendarPlus className="size-8" />}
            title="ابدأ بإنشاء سنة دراسية"
            text="جوه السنة الدراسية هتضيف المواد اللي هترصدها. ولو زميلك بعتلك كود مشاركة، دوس على «انضمام لمشاركة»."
            action={
              <div className="flex gap-2">
                <Button onClick={() => setJoining(true)} icon={<KeyRound className="size-4" />}>
                  انضمام لمشاركة
                </Button>
                <Button variant="primary" onClick={() => setCreating(true)} icon={<CalendarPlus className="size-4" />}>
                  سنة دراسية جديدة
                </Button>
              </div>
            }
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {current.map((y) => (
            <YearCard key={y.id} year={y} />
          ))}
        </div>
      )}

      {archived.length > 0 && (
        <div className="mt-10">
          <button onClick={() => setShowArchived((v) => !v)} className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-500 hover:text-slate-800">
            <Archive className="size-4" />
            السنوات المؤرشفة ({archived.length})
            <ChevronDown className={cx('size-4 transition-transform', showArchived && 'rotate-180')} />
          </button>
          {showArchived && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {archived.map((y) => (
                <YearCard key={y.id} year={y} />
              ))}
            </div>
          )}
        </div>
      )}

      {(trash.data?.years.length ?? 0) > 0 && (
        <div className="mt-10">
          <h3 className="mb-3 text-sm font-bold text-slate-500">سنوات محذوفة</h3>
          <div className="flex flex-wrap gap-2">
            {trash.data!.years.map((y) => (
              <div key={y.id} className="flex items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-white px-4 py-2 text-sm">
                <span className="text-slate-600">{y.name}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<RotateCcw className="size-3.5" />}
                  onClick={async () => {
                    const r = await call('mutate', updateYear(y.id, { deleted: false }));
                    if (r.rejected.length) toast(r.rejected[0].reason, 'error');
                    else toast('رجّعنا السنة');
                  }}
                >
                  استرجاع
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      <CreateYearDialog open={creating} onClose={() => setCreating(false)} />
      <JoinDialog open={joining} onClose={() => setJoining(false)} />
    </div>
  );
}

function YearCard({ year }: { year: YearSummary }) {
  const toast = useToast();
  return (
    <Link to={`/years/${year.id}`} className="group block">
      <Card className="h-full p-5 transition-all group-hover:-translate-y-0.5 group-hover:border-brand-200 group-hover:shadow-md">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-lg font-bold text-slate-900">{year.name}</h3>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {year.archived && <Badge>مؤرشفة</Badge>}
              {year.shared && (
                <Badge color="brand" icon={<Share2 className="size-3" />}>
                  متشاركة
                </Badge>
              )}
              {year.receivedFrom && (
                <Badge color="sky" icon={<Users className="size-3" />}>
                  من {year.receivedFrom}
                </Badge>
              )}
              {year.access.role === 'readonly' && <Badge color="amber">مشاهدة بس</Badge>}
            </div>
          </div>
          <button
            title="تصدير Excel للسنة كاملة"
            className="rounded-lg p-2 text-slate-400 opacity-0 transition-opacity hover:bg-slate-100 hover:text-slate-700 group-hover:opacity-100"
            onClick={async (e) => {
              e.preventDefault();
              e.stopPropagation();
              try {
                const path = await exportYearWorkbook(year.id);
                if (path) toast('اتحفظ ملف Excel');
              } catch (err) {
                toast(cleanError(err), 'error');
              }
            }}
          >
            <Download className="size-4" />
          </button>
        </div>
        <div className="mt-5 flex gap-6 text-sm text-slate-600">
          <div className="flex items-center gap-2">
            <BookOpen className="size-4 text-slate-400" />
            <span className="num font-bold text-slate-900">{year.courseCount}</span> مادة
          </div>
          <div className="flex items-center gap-2">
            <Users className="size-4 text-slate-400" />
            <span className="num font-bold text-slate-900">{year.studentCount}</span> قيد طالب
          </div>
        </div>
      </Card>
    </Link>
  );
}

function CreateYearDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const navigate = useNavigate();
  const now = new Date();
  const startYear = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
  const [name, setName] = useState(`${startYear}/${startYear + 1}`);
  const [programs, setPrograms] = useState<string[]>(DEFAULT_PROGRAMS);
  const [busy, setBusy] = useState(false);
  const years = useLive(() => call('listYears'), [open]);

  const lastPrograms = years.data?.[0]?.programs;

  const save = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const y = createYear(name, programs.length ? programs : DEFAULT_PROGRAMS);
      await call('mutate', y.changes);
      toast('اتعملت السنة الدراسية');
      onClose();
      navigate(`/years/${y.id}`);
    } catch (e) {
      toast(cleanError(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="سنة دراسية جديدة"
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button variant="primary" onClick={() => void save()} loading={busy} disabled={!name.trim()}>
            إنشاء
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Field label="اسم السنة" hint="مثلاً: 2025/2026 أو الفصل الدراسي الأول 2025/2026">
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-700">البرامج</span>
            {lastPrograms && JSON.stringify(lastPrograms) !== JSON.stringify(programs) && (
              <button className="text-xs font-semibold text-brand-600 hover:underline" onClick={() => setPrograms(lastPrograms)}>
                نفس برامج آخر سنة
              </button>
            )}
          </div>
          <ProgramsEditor value={programs} onChange={setPrograms} />
        </div>
      </div>
    </Modal>
  );
}
