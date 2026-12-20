import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  BookPlus,
  ChevronLeft,
  Download,
  History,
  ListChecks,
  Pencil,
  RotateCcw,
  Share2,
  Tags,
  Trash2,
  Users,
} from 'lucide-react';
import { createCourse, updateCourse, updateYear, type CourseInput } from '@shared/actions';
import type { Change, CourseSummary, YearData } from '@shared/types';
import { call, cleanError, useLive } from '../lib/api';
import { exportYearWorkbook } from '../lib/excel';
import { Badge, Button, Card, EmptyState, Field, IconButton, Input, Kpi, Loading, Modal, PageHeader, ProgressBar, Tabs, useConfirm, useToast } from '../components/ui';
import { CourseEditor, emptyCourse, validCourse } from '../components/CourseEditor';
import { ShareManager } from '../components/ShareManager';
import { AuditLog } from '../components/AuditLog';
import { ProgramsEditor } from '../components/ProgramsEditor';

export function YearPage() {
  const { yearId = '' } = useParams();
  const data = useLive(() => call('getYear', yearId), [yearId], (ev) => ev.years.includes(yearId) || ev.shares);
  const [tab, setTab] = useState('courses');
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();

  if (data.loading && !data.data) return <Loading />;
  if (!data.data || data.data.year.deleted) {
    return (
      <div className="p-8">
        <EmptyState icon={<BookOpen className="size-8" />} title="السنة دي مش موجودة" action={<Button onClick={() => navigate('/')}>رجوع</Button>} />
      </div>
    );
  }
  const { year, courses, access } = data.data;
  const canEdit = access.role === 'owner' || (access.role === 'member' && access.perms.settings);
  const isOwner = access.role === 'owner';

  const mutate = async (changes: Change[], msg?: string) => {
    const r = await call('mutate', changes);
    if (r.rejected.length) toast(r.rejected[0].reason, 'error');
    else if (msg) toast(msg);
  };

  const students = courses.reduce((a, c) => a + c.studentCount, 0);
  const graded = students ? Math.round(courses.reduce((a, c) => a + c.gradedPercent * c.studentCount, 0) / students) : 0;

  return (
    <div className="min-h-full animate-fade-in">
      <PageHeader
        crumbs={
          <>
            <Link to="/" className="hover:text-slate-800">
              السنوات الدراسية
            </Link>
            <ChevronLeft className="size-3.5" />
          </>
        }
        title={year.name}
        badges={
          <>
            {year.archived && <Badge>مؤرشفة</Badge>}
            {access.role === 'member' && <Badge color="sky">متشاركة معاك</Badge>}
            {access.role === 'readonly' && <Badge color="amber">مشاهدة بس</Badge>}
          </>
        }
        meta={<span>البرامج: {year.programs.join('، ') || '—'}</span>}
        actions={
          <>
            <Button
              icon={<Download className="size-4" />}
              onClick={async () => {
                try {
                  if (await exportYearWorkbook(year.id)) toast('اتحفظ ملف Excel للسنة كاملة');
                } catch (e) {
                  toast(cleanError(e), 'error');
                }
              }}
            >
              تصدير Excel
            </Button>
            {canEdit && (
              <>
                <IconButton label="تعديل الاسم" className="size-10 border border-line bg-white" onClick={() => setRenaming(true)}>
                  <Pencil className="size-4" />
                </IconButton>
                <IconButton
                  label={year.archived ? 'إلغاء الأرشفة' : 'أرشفة'}
                  className="size-10 border border-line bg-white"
                  onClick={() => void mutate(updateYear(year.id, { archived: !year.archived }), year.archived ? 'رجعت السنة من الأرشيف' : 'اتأرشفت السنة')}
                >
                  {year.archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
                </IconButton>
              </>
            )}
            {isOwner && (
              <IconButton
                label="حذف السنة"
                className="size-10 border border-line bg-white text-rose-500 hover:bg-rose-50 hover:text-rose-600"
                onClick={async () => {
                  const ok = await confirm({
                    title: `حذف ${year.name}؟`,
                    text: 'السنة بكل موادها هتختفي. تقدر ترجعها بعدين من «سنوات محذوفة» في الصفحة الرئيسية.',
                    confirm: 'حذف',
                    danger: true,
                  });
                  if (!ok) return;
                  await mutate(updateYear(year.id, { deleted: true }), 'اتحذفت السنة');
                  navigate('/');
                }}
              >
                <Trash2 className="size-4" />
              </IconButton>
            )}
            {canEdit && (
              <Button variant="primary" icon={<BookPlus className="size-4" />} onClick={() => setCreating(true)}>
                مادة جديدة
              </Button>
            )}
          </>
        }
        tabs={
          <Tabs
            flush
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'courses', label: 'المواد', icon: <BookOpen className="size-4" /> },
              { id: 'programs', label: 'البرامج', icon: <Tags className="size-4" /> },
              { id: 'share', label: 'المشاركة', icon: <Share2 className="size-4" /> },
              { id: 'log', label: 'سجل التعديلات', icon: <History className="size-4" /> },
            ]}
          />
        }
      >
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Kpi label="المواد" value={courses.length} icon={<BookOpen className="size-5" />} />
          <Kpi label="قيود الطلاب" value={students} icon={<Users className="size-5" />} />
          <Kpi label="نسبة الرصد" value={`${graded}%`} icon={<ListChecks className="size-5" />} tone={graded === 100 ? 'green' : 'brand'} progress={graded} />
          <Kpi label="البرامج" value={year.programs.length} icon={<Tags className="size-5" />} tone="gold" />
        </div>
      </PageHeader>

      <div className="mx-auto max-w-6xl px-8 py-7">
        {tab === 'courses' && <CoursesTab data={data.data} canCreate={canEdit} onCreate={() => setCreating(true)} />}
        {tab === 'programs' && <ProgramsTab data={data.data} canEdit={canEdit} />}
        {tab === 'share' && <ShareManager scopeType="year" scopeId={year.id} yearId={year.id} access={access} />}
        {tab === 'log' && <AuditLog yearId={year.id} />}
      </div>

      <CreateCourseDialog open={creating} yearId={year.id} onClose={() => setCreating(false)} />
      <RenameDialog
        open={renaming}
        initial={year.name}
        onClose={() => setRenaming(false)}
        onSave={async (name) => {
          await mutate(updateYear(year.id, { name }), 'اتغير الاسم');
          setRenaming(false);
        }}
      />
    </div>
  );
}

function CoursesTab({ data, canCreate, onCreate }: { data: YearData; canCreate: boolean; onCreate: () => void }) {
  const trash = useLive(() => call('getTrash', data.year.id), [data.year.id], (ev) => ev.years.includes(data.year.id));
  const toast = useToast();
  if (!data.courses.length) {
    return (
      <Card>
        <EmptyState
          icon={<BookPlus className="size-8" />}
          title="مفيش مواد لسه"
          text="ضيف المادة اللي هترصدها، وحدد نظام الدرجات بتاعها (الكويزات والتكليفات والبونص)."
          action={
            canCreate ? (
              <Button variant="primary" icon={<BookPlus className="size-4" />} onClick={onCreate}>
                مادة جديدة
              </Button>
            ) : undefined
          }
        />
      </Card>
    );
  }
  return (
    <div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data.courses.map((c) => (
          <CourseCard key={c.id} course={c} />
        ))}
        {canCreate && (
          <button
            onClick={onCreate}
            className="flex min-h-[150px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line text-slate-500 transition-colors hover:border-brand-300 hover:bg-brand-50/40 hover:text-brand-700"
          >
            <BookPlus className="size-6" />
            <span className="text-sm font-semibold">مادة جديدة</span>
          </button>
        )}
      </div>
      {(trash.data?.courses.length ?? 0) > 0 && (
        <div className="mt-8">
          <h3 className="mb-3 text-sm font-bold text-slate-500">مواد محذوفة</h3>
          <div className="flex flex-wrap gap-2">
            {trash.data!.courses.map((c) => (
              <div key={c.id} className="flex items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-white px-4 py-2 text-sm">
                <span className="text-slate-600">{c.name}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<RotateCcw className="size-3.5" />}
                  onClick={async () => {
                    const r = await call('mutate', updateCourse(c, { deleted: false }));
                    if (r.rejected.length) toast(r.rejected[0].reason, 'error');
                    else toast('رجّعنا المادة');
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
  );
}

function CourseCard({ course }: { course: CourseSummary }) {
  const c = course.config;
  return (
    <Link to={`/courses/${course.id}`} state={{ yearId: course.yearId }} className="group block">
      <Card className="h-full p-5 transition-all group-hover:-translate-y-0.5 group-hover:border-brand-200 group-hover:shadow-[0_12px_28px_-12px_rgb(33_64_176/0.28)]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-display truncate text-base font-semibold text-slate-900">{course.name}</h3>
            <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
              {course.code && (
                <span dir="ltr" className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-semibold text-slate-600">
                  {course.code}
                </span>
              )}
              {course.instructor && <span className="truncate">{course.instructor}</span>}
            </div>
          </div>
          {course.shared && <Share2 className="size-4 shrink-0 text-brand-500" />}
        </div>
        <div className="mt-4 flex flex-wrap gap-1.5 text-[11px] font-semibold text-slate-500">
          {c.quizCount > 0 && <span className="rounded-md bg-slate-50 px-2 py-1">أفضل {c.quizBestOf} من {c.quizCount} كويز</span>}
          {c.assignmentCount > 0 && <span className="rounded-md bg-slate-50 px-2 py-1">أفضل {c.assignmentBestOf} من {c.assignmentCount} تكليف</span>}
          {c.enableBonus && <span className="rounded-md bg-amber-50 px-2 py-1 text-amber-700">بونص</span>}
          <span className="rounded-md bg-brand-50 px-2 py-1 text-brand-700">من {c.totalTargetScore}</span>
        </div>
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 text-slate-500">
              <Users className="size-3.5" />
              <span className="num font-bold text-slate-700">{course.studentCount}</span> طالب
            </span>
            <span className="flex items-center gap-1 text-slate-500">
              <ListChecks className="size-3.5" />
              اترصد <span className="num font-bold text-slate-700">{course.gradedPercent}%</span>
            </span>
          </div>
          <ProgressBar value={course.gradedPercent} tone={course.gradedPercent === 100 ? 'green' : 'brand'} />
        </div>
      </Card>
    </Link>
  );
}

function ProgramsTab({ data, canEdit }: { data: YearData; canEdit: boolean }) {
  const toast = useToast();
  const [programs, setPrograms] = useState(data.year.programs);
  const dirty = JSON.stringify(programs) !== JSON.stringify(data.year.programs);
  return (
    <Card className="max-w-2xl p-6">
      <h3 className="font-display font-semibold text-slate-900">البرامج</h3>
      <p className="mb-4 mt-1 text-sm text-slate-500">البرامج اللي الطلاب بيتوزعوا عليها (بتستخدم في فلترة الكشوف والإحصائيات).</p>
      <ProgramsEditor value={programs} onChange={setPrograms} disabled={!canEdit} />
      {canEdit && dirty && (
        <div className="mt-5 flex gap-2">
          <Button
            variant="primary"
            onClick={async () => {
              const r = await call('mutate', updateYear(data.year.id, { programs }));
              if (r.rejected.length) toast(r.rejected[0].reason, 'error');
              else toast('اتحفظت البرامج');
            }}
          >
            حفظ
          </Button>
          <Button onClick={() => setPrograms(data.year.programs)}>تراجع</Button>
        </div>
      )}
    </Card>
  );
}

function CreateCourseDialog({ open, yearId, onClose }: { open: boolean; yearId: string; onClose: () => void }) {
  const [value, setValue] = useState<CourseInput>(emptyCourse);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const navigate = useNavigate();
  const error = validCourse(value);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="مادة جديدة"
      subtitle="البيانات الأساسية ونظام الدرجات"
      width="max-w-4xl"
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={!!error}
            title={error ?? undefined}
            onClick={async () => {
              setBusy(true);
              try {
                const c = createCourse(yearId, value);
                const r = await call('mutate', c.changes);
                if (r.rejected.length) {
                  toast(r.rejected[0].reason, 'error');
                  return;
                }
                toast('اتعملت المادة');
                setValue(emptyCourse());
                onClose();
                navigate(`/courses/${c.id}`, { state: { yearId } });
              } finally {
                setBusy(false);
              }
            }}
          >
            إنشاء المادة
          </Button>
        </>
      }
    >
      <CourseEditor value={value} onChange={setValue} />
    </Modal>
  );
}

function RenameDialog({ open, initial, onClose, onSave }: { open: boolean; initial: string; onClose: () => void; onSave: (v: string) => Promise<void> }) {
  const [v, setV] = useState(initial);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="تعديل اسم السنة"
      width="max-w-md"
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button variant="primary" disabled={!v.trim()} onClick={() => void onSave(v.trim())}>
            حفظ
          </Button>
        </>
      }
    >
      <Field label="الاسم">
        <Input autoFocus value={v} onChange={(e) => setV(e.target.value)} />
      </Field>
    </Modal>
  );
}
