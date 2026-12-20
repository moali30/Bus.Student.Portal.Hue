import { useMemo, useState } from 'react';
import { FileText, Printer } from 'lucide-react';
import {
  assignmentSectionMax,
  assignmentTotal,
  quizSectionMax,
  quizTotal,
  round,
  scoreValue,
  sectionAllAbsent,
  studentTotal,
} from '@shared/grading';
import type { CourseData, Student } from '@shared/types';
import { call, cleanError } from '../../lib/api';
import { useApp } from '../../lib/app-state';
import { Button, Card, Select, Toggle, cx, useToast } from '../ui';

const T = {
  en: {
    sheet: 'Course Mark Sheet',
    course: 'Course Title',
    program: 'Academic Program',
    code: 'Code',
    page: 'Page',
    no: '#',
    name: 'Student Name',
    id: 'ID Code',
    assign: 'Assign.',
    quiz: 'Quiz',
    bonus: 'Bonus',
    total: 'Total',
    all: 'All Programs',
    abs: 'Abs',
    empty: 'No students registered in this program.',
    year: 'Academic Year',
    instructor: 'Instructor',
  },
  ar: {
    sheet: 'كشف درجات أعمال السنة',
    course: 'اسم المقرر',
    program: 'البرنامج',
    code: 'الكود',
    page: 'صفحة',
    no: 'م',
    name: 'اسم الطالب',
    id: 'رقم الجلوس',
    assign: 'التكليفات',
    quiz: 'الكويزات',
    bonus: 'البونص',
    total: 'المجموع',
    all: 'كل البرامج',
    abs: 'غ',
    empty: 'مفيش طلاب في البرنامج ده.',
    year: 'العام الدراسي',
    instructor: 'أستاذ المقرر',
  },
};

export function PrintSheet({ data }: { data: CourseData }) {
  const { course, students, year } = data;
  const config = course.config;
  const { settings } = useApp();
  const toast = useToast();
  const [lang, setLang] = useState<'en' | 'ar'>(settings?.printLanguage ?? 'en');
  const [program, setProgram] = useState('ALL');
  const [perPage, setPerPage] = useState(30);
  const [sort, setSort] = useState<'sid' | 'name'>('sid');
  const [showBonus, setShowBonus] = useState(false);
  const [showTotal, setShowTotal] = useState(false);
  const t = T[lang];

  const programs = useMemo(() => {
    const set = new Set(year.programs);
    for (const s of students) if (s.program) set.add(s.program);
    return [...set];
  }, [year.programs, students]);

  const list = useMemo(() => {
    const l = students.filter((s) => program === 'ALL' || s.program === program);
    if (sort === 'name') l.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    return l;
  }, [students, program, sort]);

  const pages: Student[][] = [];
  for (let i = 0; i < list.length; i += perPage) pages.push(list.slice(i, i + perPage));
  if (!pages.length) pages.push([]);

  const section = (scores: Student['quiz'], count: number, kind: 'q' | 'a', s: Student) => {
    if (count === 0) return '—';
    if (sectionAllAbsent(scores, count)) return t.abs;
    return round(kind === 'q' ? quizTotal(s.quiz, config) : assignmentTotal(s.assignment, config), 1);
  };

  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const uni = lang === 'ar' ? settings?.printUniversityAr : settings?.printUniversity;
  const fac = lang === 'ar' ? settings?.printFacultyAr : settings?.printFaculty;
  const align = lang === 'ar' ? 'text-right' : 'text-left';

  return (
    <div className="flex gap-6">
      <Card className="sticky top-4 h-fit w-72 shrink-0 space-y-4 p-5 no-print">
        <h3 className="font-bold text-slate-800">إعدادات الكشف</h3>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-500">البرنامج</span>
          <Select value={program} onChange={(e) => setProgram(e.target.value)}>
            <option value="ALL">كل البرامج</option>
            {programs.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </Select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-500">لغة الكشف</span>
          <Select value={lang} onChange={(e) => setLang(e.target.value as 'en' | 'ar')}>
            <option value="en">English (زي الكشف القديم)</option>
            <option value="ar">عربي</option>
          </Select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-500">طالب في الصفحة</span>
            <Select value={perPage} onChange={(e) => setPerPage(Number(e.target.value))}>
              {[20, 25, 30, 35, 40].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </Select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-500">الترتيب</span>
            <Select value={sort} onChange={(e) => setSort(e.target.value as 'sid' | 'name')}>
              <option value="sid">رقم الجلوس</option>
              <option value="name">الاسم</option>
            </Select>
          </label>
        </div>
        {config.enableBonus && <Toggle checked={showBonus} onChange={setShowBonus} label="عمود البونص" />}
        <Toggle checked={showTotal} onChange={setShowTotal} label="عمود المجموع" />
        <div className="space-y-2 border-t border-slate-100 pt-4">
          <Button variant="primary" className="w-full" icon={<Printer className="size-4" />} onClick={() => void call('printPage')}>
            طباعة
          </Button>
          <Button
            className="w-full"
            icon={<FileText className="size-4" />}
            onClick={async () => {
              try {
                const p = await call('printToPdf', `${course.name} - ${program === 'ALL' ? 'كل البرامج' : program}.pdf`);
                if (p) toast('اتحفظ ملف PDF');
              } catch (e) {
                toast(cleanError(e), 'error');
              }
            }}
          >
            حفظ PDF
          </Button>
          <p className="text-center text-xs text-slate-500">{pages.length} صفحة · {list.length} طالب</p>
        </div>
      </Card>

      <div className="print-area flex-1 space-y-6 overflow-x-auto pb-10">
        {pages.map((rows, p) => (
          <div
            key={p}
            dir={dir}
            className="print-sheet mx-auto flex flex-col bg-white text-black shadow-lg"
            style={{ width: '210mm', height: '297mm', padding: '12mm 14mm', fontFamily: lang === 'en' ? 'Arial, sans-serif' : undefined }}
          >
            <div className="flex items-center justify-between border-b-2 border-black pb-3">
              <div className="flex items-center gap-3">
                <div className="flex size-14 items-center justify-center rounded-lg border-2 border-black text-lg font-black" dir="ltr" style={{ fontFamily: 'Arial, sans-serif' }}>
                  {settings?.printLogoText || 'HUE'}
                </div>
                <div>
                  <div className="text-base font-black">{uni}</div>
                  <div className="text-sm font-semibold">{fac}</div>
                  <div className="text-xs">{settings?.printCommittee}</div>
                </div>
              </div>
              <div className={cx(lang === 'ar' ? 'text-left' : 'text-right')}>
                <div className="text-lg font-black uppercase tracking-wide">{t.sheet}</div>
                <div className="text-xs font-semibold">
                  {t.year}: {year.name}
                </div>
              </div>
            </div>

            <div className="my-3 grid grid-cols-4 gap-0 border border-black text-xs">
              <Info label={t.course} value={course.name} className="col-span-2" />
              <Info label={t.program} value={program === 'ALL' ? t.all : program} />
              <Info label={t.code} value={course.code || '—'} ltr />
              <Info label={t.instructor} value={course.instructor || '—'} className="col-span-3" />
              <Info label={t.page} value={`${p + 1} / ${pages.length}`} ltr />
            </div>

            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-slate-100">
                  <th className="w-9 border border-black py-1.5">{t.no}</th>
                  <th className={cx('border border-black px-2 py-1.5', align)}>{t.name}</th>
                  <th className="w-24 border border-black py-1.5">{t.id}</th>
                  {config.assignmentCount > 0 && (
                    <th className="w-20 border border-black py-1.5">
                      {t.assign} <span className="text-[9px] opacity-70">({assignmentSectionMax(config)})</span>
                    </th>
                  )}
                  {config.quizCount > 0 && (
                    <th className="w-20 border border-black py-1.5">
                      {t.quiz} <span className="text-[9px] opacity-70">({quizSectionMax(config)})</span>
                    </th>
                  )}
                  {showBonus && config.enableBonus && <th className="w-16 border border-black py-1.5">{t.bonus}</th>}
                  {showTotal && (
                    <th className="w-20 border border-black py-1.5">
                      {t.total} <span className="text-[9px] opacity-70">({config.totalTargetScore})</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((s, i) => (
                  <tr key={s.id} className="break-inside-avoid">
                    <td className="border border-black py-[3px] text-center">{p * perPage + i + 1}</td>
                    <td className={cx('max-w-[260px] truncate border border-black px-2 py-[3px] font-semibold', align)}>{s.name}</td>
                    <td className="border border-black py-[3px] text-center font-mono">{s.studentId}</td>
                    {config.assignmentCount > 0 && <td className="border border-black py-[3px] text-center">{section(s.assignment, config.assignmentCount, 'a', s)}</td>}
                    {config.quizCount > 0 && <td className="border border-black py-[3px] text-center">{section(s.quiz, config.quizCount, 'q', s)}</td>}
                    {showBonus && config.enableBonus && <td className="border border-black py-[3px] text-center">{s.bonus === null ? '' : scoreValue(s.bonus)}</td>}
                    {showTotal && <td className="border border-black py-[3px] text-center font-bold">{studentTotal(s, config)}</td>}
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="border border-black p-8 text-center italic text-slate-500">
                      {t.empty}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            <div className="mt-auto flex items-end justify-between pt-8 text-xs" dir="rtl">
              <div className="text-center">
                <div className="mb-8 font-bold">توقيع أستاذ المقرر</div>
                <div className="w-48 border-t border-black" />
              </div>
              <div className="text-center">
                <div className="mb-8 font-bold">{settings?.printCommittee}</div>
                <div className="w-48 border-t border-black" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Info({ label, value, className, ltr }: { label: string; value: string; className?: string; ltr?: boolean }) {
  return (
    <div className={cx('border border-black px-2 py-1', className)}>
      <div className="text-[9px] font-bold uppercase opacity-60">{label}</div>
      <div className="truncate text-xs font-bold" dir={ltr ? 'ltr' : undefined}>
        {value}
      </div>
    </div>
  );
}
