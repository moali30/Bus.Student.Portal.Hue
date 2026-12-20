import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import {
  BarChart3,
  BookOpen,
  ChevronLeft,
  CircleCheck,
  Download,
  Eye,
  FileSpreadsheet,
  History,
  ListChecks,
  Printer,
  Settings2,
  Share2,
  Sigma,
  Table2,
  Trash2,
  Upload,
  UserRound,
  Users,
  UsersRound,
  Zap,
} from 'lucide-react';
import { updateCourse, type CourseInput } from '@shared/actions';
import { permsSummary } from '@shared/permissions';
import { courseStats, DEFAULT_CONFIG, passMark } from '@shared/grading';
import type { CourseData } from '@shared/types';
import { call, cleanError, useLive } from '../lib/api';
import { exportCourseWorkbook } from '../lib/excel';
import { Badge, Button, Card, EmptyState, Loading, PageHeader, Select, Tabs, cx, useConfirm, useToast } from '../components/ui';
import { CourseEditor, validCourse } from '../components/CourseEditor';
import { ShareManager } from '../components/ShareManager';
import { AuditLog } from '../components/AuditLog';
import { GradeGrid } from '../components/course/GradeGrid';
import { RosterTab } from '../components/course/RosterTab';
import { QuickEntry } from '../components/course/QuickEntry';
import { UploadGrades } from '../components/course/UploadGrades';
import { PrintSheet } from '../components/course/PrintSheet';
import { StatsTab } from '../components/course/StatsTab';
import { WorkDivision } from '../components/course/WorkDivision';

const TAB_KEY = 'marsad:course-tab';

export function CoursePage() {
  const { courseId = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const data = useLive(() => call('getCourse', courseId), [courseId], (ev) => ev.courses.includes(courseId) || ev.shares);
  const [tab, setTabState] = useState(() => sessionStorage.getItem(TAB_KEY) ?? 'grid');
  const setTab = (t: string) => {
    setTabState(t);
    sessionStorage.setItem(TAB_KEY, t);
  };
  const toast = useToast();

  const yearId = data.data?.year.id ?? (location.state as { yearId?: string } | null)?.yearId ?? '';
  const siblings = useLive(() => (yearId ? call('getYear', yearId) : Promise.resolve(null)), [yearId], (ev) => ev.years.includes(yearId));

  const stats = useMemo(
    () => courseStats(data.data?.students ?? [], data.data?.course.config ?? DEFAULT_CONFIG),
    [data.data?.students, data.data?.course.config],
  );

  if (data.loading && !data.data) return <Loading />;
  if (!data.data || data.data.course.deleted || data.data.year.deleted) {
    return (
      <div className="p-8">
        <EmptyState
          icon={<BookOpen className="size-8" />}
          title="المادة دي مش موجودة"
          text="ممكن تكون اتحذفت، أو المشاركة اللي كانت جاية منها اتلغت."
          action={<Button onClick={() => navigate(yearId ? `/years/${yearId}` : '/')}>رجوع</Button>}
        />
      </div>
    );
  }

  const d = data.data;
  const { course, year, access, students } = d;
  const isOwner = access.role === 'owner';
  const canSettings = isOwner || (access.role === 'member' && access.perms.settings);
  const hasShares = d.shares.length > 0;
  const courses = siblings.data?.courses ?? [];

  return (
    <div className="flex min-h-full flex-col animate-fade-in">
      <PageHeader
        inner="px-6"
        crumbs={
          <>
            <Link to="/" className="hover:text-slate-800">
              السنوات الدراسية
            </Link>
            <ChevronLeft className="size-3.5" />
            <Link to={`/years/${year.id}`} className="hover:text-slate-800">
              {year.name}
            </Link>
            <ChevronLeft className="size-3.5" />
          </>
        }
        title={course.name}
        badges={
          <>
            {course.code && (
              <span dir="ltr" className="rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-sm font-bold text-slate-600 ring-1 ring-inset ring-slate-200/70">
                {course.code}
              </span>
            )}
            {access.role === 'member' && (
              <Badge color="sky" icon={<Share2 className="size-3" />}>
                متشاركة معاك · {permsSummary(access.perms)}
              </Badge>
            )}
            {access.role === 'readonly' && (
              <Badge color="amber" icon={<Eye className="size-3" />}>
                مشاهدة بس
              </Badge>
            )}
            {isOwner && hasShares && d.shares.some((s) => s.role === 'owner') && (
              <Badge color="brand" icon={<Share2 className="size-3" />}>
                مشاركة
              </Badge>
            )}
          </>
        }
        meta={
          <>
            {course.instructor && (
              <span className="flex items-center gap-1.5">
                <UserRound className="size-3.5 text-slate-400" />
                {course.instructor}
              </span>
            )}
            <MetaStat icon={<Users className="size-3.5" />} label="الطلاب" value={students.length} />
            <MetaStat icon={<ListChecks className="size-3.5" />} label="اترصد" value={`${stats.completion}%`} />
            <MetaStat icon={<Sigma className="size-3.5" />} label="المتوسط" value={`${formatNum(stats.average)} / ${course.config.totalTargetScore}`} />
            <MetaStat
              icon={<CircleCheck className="size-3.5" />}
              label="نجاح"
              value={`${stats.passRate}%`}
              tone={students.length === 0 ? undefined : stats.passRate >= 50 ? 'text-emerald-700' : 'text-rose-700'}
            />
          </>
        }
        actions={
          <>
            {courses.length > 1 && (
              <Select
                value={course.id}
                onChange={(e) => navigate(`/courses/${e.target.value}`, { state: { yearId: year.id } })}
                className="w-56"
                aria-label="مادة تانية"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            )}
            <Button
              icon={<Download className="size-4" />}
              onClick={async () => {
                try {
                  if (await exportCourseWorkbook(d)) toast('اتحفظ ملف الكنترول');
                } catch (e) {
                  toast(cleanError(e), 'error');
                }
              }}
            >
              تصدير للكنترول
            </Button>
          </>
        }
        tabs={
          <Tabs
            flush
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'grid', label: 'الرصد', icon: <Table2 className="size-4" /> },
              { id: 'roster', label: 'الطلاب', icon: <Users className="size-4" /> },
              { id: 'quick', label: 'رصد سريع', icon: <Zap className="size-4" /> },
              { id: 'upload', label: 'رفع Excel', icon: <Upload className="size-4" /> },
              { id: 'print', label: 'الكشف', icon: <Printer className="size-4" /> },
              { id: 'stats', label: 'الإحصائيات', icon: <BarChart3 className="size-4" /> },
              { id: 'work', label: 'توزيع الرصد', icon: <UsersRound className="size-4" />, hidden: !hasShares },
              { id: 'share', label: 'المشاركة', icon: <Share2 className="size-4" /> },
              { id: 'log', label: 'السجل', icon: <History className="size-4" /> },
              { id: 'settings', label: 'الإعدادات', icon: <Settings2 className="size-4" /> },
            ]}
          />
        }
      />

      {access.role === 'readonly' && (
        <div className="mx-6 mt-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800 no-print">
          <Eye className="size-4 shrink-0" />
          المادة دي عندك للمشاهدة بس (المشاركة اتلغت أو صلاحياتك اتشالت). تقدر تطبع وتصدّر، لكن مش هتقدر تعدّل.
        </div>
      )}

      <div className="flex-1 px-6 py-5">
        {tab === 'grid' && <GradeGrid data={d} />}
        {tab === 'roster' && <RosterTab data={d} />}
        {tab === 'quick' && <QuickEntry data={d} />}
        {tab === 'upload' && <UploadGrades data={d} />}
        {tab === 'print' && <PrintSheet data={d} />}
        {tab === 'stats' && <StatsTab data={d} />}
        {tab === 'work' && hasShares && <WorkDivision data={d} />}
        {tab === 'work' && !hasShares && <GradeGrid data={d} />}
        {tab === 'share' && <ShareManager scopeType="course" scopeId={course.id} yearId={year.id} access={access} />}
        {tab === 'log' && <AuditLog courseId={course.id} />}
        {tab === 'settings' && <CourseSettings data={d} canEdit={canSettings} />}
      </div>
    </div>
  );
}

function formatNum(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
}

function MetaStat({ icon, label, value, tone }: { icon: ReactNode; label: string; value: ReactNode; tone?: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="text-slate-400">{icon}</span>
      {label}
      <span dir="ltr" className={cx('num font-semibold text-slate-800', tone)}>
        {value}
      </span>
    </span>
  );
}

function CourseSettings({ data, canEdit }: { data: CourseData; canEdit: boolean }) {
  const { course, students } = data;
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const initial = (): CourseInput => ({ name: course.name, code: course.code, instructor: course.instructor, config: course.config });
  const [value, setValue] = useState<CourseInput>(initial);
  const [busy, setBusy] = useState(false);
  // لو حد تاني عدّل الإعدادات واحنا مش بنعدل، نحدّث النموذج
  const serverKey = JSON.stringify(initial());
  const [base, setBase] = useState(serverKey);
  const dirty = JSON.stringify(value) !== base;
  useEffect(() => {
    if (!dirty) {
      setValue(initial());
      setBase(serverKey);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverKey]);
  const error = validCourse(value);

  // تقييمات هتختفي لو قللت العدد وفيها درجات
  const lost: string[] = [];
  const countFilled = (key: string) =>
    students.filter((s) => {
      const kind = key[0];
      const idx = Number(key.slice(1));
      const v = kind === 'q' ? s.quiz[idx] : s.assignment[idx];
      return v !== null && v !== undefined;
    }).length;
  for (let i = value.config.quizCount; i < course.config.quizCount; i++) if (countFilled(`q${i}`)) lost.push(`كويز ${i + 1}`);
  for (let i = value.config.assignmentCount; i < course.config.assignmentCount; i++) if (countFilled(`a${i}`)) lost.push(`تكليف ${i + 1}`);
  if (course.config.enableBonus && !value.config.enableBonus && students.some((s) => s.bonus !== null)) lost.push('البونص');

  const save = async () => {
    if (lost.length) {
      const ok = await confirm({
        title: 'فيه درجات مرصودة هتستخبى',
        text: `${lost.join('، ')} فيهم درجات. الدرجات مش هتتمسح، بس مش هتظهر ولا هتتحسب لحد ما ترجّع العدد زي ما كان. تكمل؟`,
        confirm: 'أيوه، احفظ',
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const r = await call('mutate', updateCourse(course, value));
      if (r.rejected.length) toast(r.rejected[0].reason, 'error');
      else {
        toast('اتحفظت إعدادات المادة');
        setBase(JSON.stringify(value));
      }
    } catch (e) {
      toast(cleanError(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-4xl space-y-5">
      <Card className="p-6">
        {!canEdit && (
          <p className="mb-4 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">صلاحياتك مش بتسمح بتعديل إعدادات المادة. ده للعرض بس.</p>
        )}
        <CourseEditor value={value} onChange={setValue} disabled={!canEdit} />
        {canEdit && (
          <div className="mt-6 flex items-center gap-2 border-t border-slate-100 pt-5">
            <Button variant="primary" loading={busy} disabled={!dirty || !!error} title={error ?? undefined} onClick={() => void save()}>
              حفظ التعديلات
            </Button>
            {dirty && (
              <Button
                onClick={() => {
                  setValue(initial());
                  setBase(serverKey);
                }}
              >
                تراجع
              </Button>
            )}
            {error && <span className="text-sm text-rose-600">{error}</span>}
          </div>
        )}
      </Card>

      {canEdit && (
        <Card className="border-rose-100 p-6">
          <h3 className="font-bold text-rose-700">حذف المادة</h3>
          <p className="mt-1 text-sm text-slate-500">المادة هتختفي من السنة ومن عند كل اللي متشاركين فيها. تقدر ترجعها من «مواد محذوفة» في صفحة السنة.</p>
          <Button
            className="mt-4"
            variant="danger"
            icon={<Trash2 className="size-4" />}
            onClick={async () => {
              const ok = await confirm({ title: `حذف ${course.name}؟`, text: 'تقدر ترجعها بعدين من صفحة السنة.', confirm: 'حذف', danger: true });
              if (!ok) return;
              const r = await call('mutate', updateCourse(course, { deleted: true }));
              if (r.rejected.length) toast(r.rejected[0].reason, 'error');
              else {
                toast('اتحذفت المادة');
                navigate(`/years/${course.yearId}`);
              }
            }}
          >
            حذف المادة
          </Button>
        </Card>
      )}

      <Card className="p-6">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="size-4 text-slate-500" />
          <h3 className="font-bold text-slate-800">طريقة الحساب</h3>
        </div>
        <ul className="mt-3 list-disc space-y-1.5 pr-5 text-sm leading-relaxed text-slate-600">
          <li>كل كويز بيتحول لنسبة من الدرجة العظمى بتاعة الكويزات ({course.config.quizMaxScore})، وبيتاخد أحسن {course.config.quizBestOf} من {course.config.quizCount}.</li>
          <li>
            نفس الكلام في التكليفات: أحسن {course.config.assignmentBestOf} من {course.config.assignmentCount}، كل واحد من {course.config.assignmentMaxScore}.
          </li>
          {course.config.enableBonus && <li>البونص بيتجمع على المجموع زي ما هو.</li>}
          <li>الخانة الفاضية أو «غ» بتتحسب صفر. حد النجاح {passMark(course.config)} من {course.config.totalTargetScore}.</li>
        </ul>
      </Card>
    </div>
  );
}
