import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { Archive, ArrowLeft, BookOpen, CalendarPlus, CalendarRange, ChevronDown, Download, KeyRound, RotateCcw, Share2, Users } from 'lucide-react';
import { createYear, updateYear } from '@shared/actions';
import { DEFAULT_PROGRAMS } from '@shared/grading';
import type { YearSummary } from '@shared/types';
import { call, cleanError, useLive } from '../lib/api';
import { useApp } from '../lib/app-state';
import { Badge, Button, Card, EmptyState, Field, Input, Kpi, Loading, Modal, PageHeader, cx, useToast } from '../components/ui';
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
  const { settings, sync } = useApp();
  const years = useLive(() => call('listYears'), [], (ev) => ev.years.length > 0 || ev.shares);
  const trash = useLive(() => call('getTrash', null), [], (ev) => ev.years.length > 0);
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const toast = useToast();

  const list = years.data ?? [];
  const current = list.filter((y) => !y.archived);
  const archived = list.filter((y) => y.archived);
  const courseTotal = current.reduce((a, y) => a + y.courseCount, 0);
  const studentTotal = current.reduce((a, y) => a + y.studentCount, 0);
  const sharedYears = current.filter((y) => y.shared || y.receivedFrom).length;

  return (
    <div className="min-h-full animate-fade-in">
      <PageHeader
        eyebrow={`${greeting()}${settings?.deviceName ? `، ${settings.deviceName}` : ''}`}
        title="السنوات الدراسية"
        meta={<span>كل سنة جواها المواد اللي بترصدها. اختار سنة تكمّل فيها، أو ابدأ سنة جديدة.</span>}
        actions={
          <>
            <Button icon={<KeyRound className="size-4" />} onClick={() => setJoining(true)}>
              انضمام لمشاركة
            </Button>
            <Button variant="primary" icon={<CalendarPlus className="size-4" />} onClick={() => setCreating(true)}>
              سنة دراسية جديدة
            </Button>
          </>
        }
      >
        {current.length > 0 && (
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Kpi label="سنوات حالية" value={current.length} icon={<CalendarRange className="size-5" />} />
            <Kpi label="مواد" value={courseTotal} icon={<BookOpen className="size-5" />} />
            <Kpi label="قيود طلاب" value={studentTotal} sub="في كل المواد" icon={<Users className="size-5" />} />
            <Kpi
              label="المشاركة"
              value={sharedYears ? sharedYears : sync.shares}
              sub={sync.shares ? (sync.state === 'ok' ? 'متزامنة' : sync.state === 'offline' ? 'مستنية اتصال' : 'مشاركة شغالة') : 'مفيش مشاركات'}
              tone="gold"
              icon={<Share2 className="size-5" />}
            />
          </div>
        )}
      </PageHeader>

      <div className="mx-auto max-w-6xl px-8 py-7">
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
          <>
            <SectionTitle>السنوات الحالية</SectionTitle>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {current.map((y) => (
                <YearCard key={y.id} year={y} />
              ))}
              <button
                onClick={() => setCreating(true)}
                className="flex min-h-[170px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line text-slate-500 transition-colors hover:border-brand-300 hover:bg-brand-50/40 hover:text-brand-700"
              >
                <CalendarPlus className="size-6" />
                <span className="text-sm font-semibold">سنة دراسية جديدة</span>
              </button>
            </div>
          </>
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
            <SectionTitle>سنوات محذوفة</SectionTitle>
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
      </div>

      <CreateYearDialog open={creating} onClose={() => setCreating(false)} />
      <JoinDialog open={joining} onClose={() => setJoining(false)} />
    </div>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-500">
      <span className="size-1.5 rotate-45 rounded-[1px] bg-gold-400" />
      {children}
    </h2>
  );
}

function YearCard({ year }: { year: YearSummary }) {
  const toast = useToast();
  return (
    <Link to={`/years/${year.id}`} className="group block">
      <Card className="flex h-full flex-col justify-between p-5 transition-all group-hover:-translate-y-0.5 group-hover:border-brand-200 group-hover:shadow-[0_12px_28px_-12px_rgb(33_64_176/0.28)]">
        <div className="flex items-start gap-3">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-b from-night-700 to-night-900 text-brand-200 shadow-[inset_0_1px_0_rgb(255_255_255/0.1)]">
            <CalendarRange className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="font-display truncate text-lg font-semibold text-slate-900">{year.name}</h3>
            <div className="mt-1 flex flex-wrap gap-1.5">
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
              {!year.archived && !year.shared && !year.receivedFrom && year.access.role !== 'readonly' && <Badge>على الجهاز ده</Badge>}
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
        <div className="mt-5 flex items-end gap-8 border-t border-line pt-4">
          <div>
            <div className="text-xs text-slate-500">المواد</div>
            <div className="num font-display text-xl font-semibold text-slate-900">{year.courseCount}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">قيود الطلاب</div>
            <div className="num font-display text-xl font-semibold text-slate-900">{year.studentCount}</div>
          </div>
          <div className="mr-auto flex items-center gap-1 pb-1 text-xs font-semibold text-brand-600 opacity-0 transition-opacity group-hover:opacity-100">
            افتح
            <ArrowLeft className="size-3.5" />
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
