import { useMemo, useRef, useState } from 'react';
import { FileDown, FileUp, Pencil, Search, Trash2, UserPlus, Users } from 'lucide-react';
import { deleteStudent, editStudent, upsertStudent } from '@shared/actions';
import { normalizeStudentId } from '@shared/grading';
import type { Change, CourseData, Student } from '@shared/types';
import { call, cleanError } from '../../lib/api';
import { downloadRosterTemplate, parseRoster, type RosterRow } from '../../lib/excel';
import { Badge, Button, Card, EmptyState, Field, Input, Modal, Select, useConfirm, useToast } from '../ui';

export function RosterTab({ data }: { data: CourseData }) {
  const { course, students, year, access } = data;
  const canEdit = access.role === 'owner' || (access.role === 'member' && access.perms.roster);
  const toast = useToast();
  const confirm = useConfirm();
  const [search, setSearch] = useState('');
  const [program, setProgram] = useState('ALL');
  const [sid, setSid] = useState('');
  const [name, setName] = useState('');
  const [prog, setProg] = useState(year.programs[0] ?? '');
  const [editing, setEditing] = useState<Student | null>(null);
  const [preview, setPreview] = useState<RosterRow[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const sidRef = useRef<HTMLInputElement>(null);

  const programs = useMemo(() => {
    const set = new Set(year.programs);
    for (const s of students) if (s.program) set.add(s.program);
    return [...set];
  }, [year.programs, students]);

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => (program === 'ALL' || s.program === program) && (!q || s.name.toLowerCase().includes(q) || s.studentId.includes(q)));
  }, [students, search, program]);

  const mutate = async (changes: Change[], msg?: string) => {
    const r = await call('mutate', changes);
    if (r.rejected.length) toast(r.rejected[0].reason, 'error');
    else if (msg) toast(msg);
    return r;
  };

  const add = async () => {
    const id = normalizeStudentId(sid);
    if (!id || !name.trim()) return;
    if (students.some((s) => normalizeStudentId(s.studentId) === id)) {
      toast('رقم الجلوس ده موجود بالفعل في المادة', 'error');
      return;
    }
    await mutate(upsertStudent(course, { studentId: id, name, program: prog }), `اتضاف ${name.trim()}`);
    setSid('');
    setName('');
    sidRef.current?.focus();
  };

  const onFile = async (file: File) => {
    try {
      const rows = parseRoster(await file.arrayBuffer(), year.programs);
      if (!rows.length) {
        toast('مفيش بيانات طلاب في الملف. لازم يبقى فيه عمود «رقم الجلوس» وعمود «الاسم»', 'error');
        return;
      }
      setPreview(rows);
    } catch (e) {
      toast(`مقدرناش نقرا الملف: ${cleanError(e)}`, 'error');
    }
  };

  const bySid = new Map(students.map((s) => [normalizeStudentId(s.studentId), s]));
  const previewStats = preview
    ? preview.reduce(
        (acc, r) => {
          const ex = bySid.get(r.studentId);
          if (!ex) acc.added++;
          else if (ex.name !== r.name || ex.program !== r.program) acc.updated++;
          else acc.same++;
          return acc;
        },
        { added: 0, updated: 0, same: 0 },
      )
    : null;

  const applyImport = async () => {
    if (!preview) return;
    const changes: Change[] = [];
    for (const r of preview) changes.push(...upsertStudent(course, r, bySid.get(r.studentId)));
    const res = await mutate(changes);
    if (!res.rejected.length) toast(`اتحدث الكشف: ${previewStats!.added} جديد، ${previewStats!.updated} اتعدل`);
    setPreview(null);
  };

  return (
    <div className="space-y-4">
      {canEdit && (
        <Card className="p-4">
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void add();
            }}
          >
            <Field label="رقم الجلوس" className="w-40">
              <Input ref={sidRef} dir="ltr" className="num text-right" value={sid} onChange={(e) => setSid(e.target.value)} placeholder="2025001" />
            </Field>
            <Field label="اسم الطالب" className="min-w-[260px] flex-1">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="الاسم بالكامل" />
            </Field>
            <Field label="البرنامج" className="w-44">
              <Select value={prog} onChange={(e) => setProg(e.target.value)}>
                {programs.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </Select>
            </Field>
            <Button type="submit" variant="primary" icon={<UserPlus className="size-4" />} disabled={!sid.trim() || !name.trim()}>
              إضافة
            </Button>
            <div className="mr-auto flex gap-2">
              <Button type="button" icon={<FileDown className="size-4" />} onClick={() => void downloadRosterTemplate(year.programs)}>
                قالب Excel
              </Button>
              <Button type="button" variant="soft" icon={<FileUp className="size-4" />} onClick={() => fileRef.current?.click()}>
                استيراد من Excel
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onFile(f);
                  e.target.value = '';
                }}
              />
            </div>
          </form>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-72">
          <Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث" className="pr-9" />
        </div>
        <Select value={program} onChange={(e) => setProgram(e.target.value)} className="w-44">
          <option value="ALL">كل البرامج</option>
          {programs.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </Select>
        <div className="mr-auto flex gap-2">
          {programs.map((p) => (
            <Badge key={p}>
              {p}: <span className="num">{students.filter((s) => s.program === p).length}</span>
            </Badge>
          ))}
        </div>
      </div>

      <Card className="overflow-hidden">
        {list.length === 0 ? (
          <EmptyState icon={<Users className="size-8" />} title={students.length ? 'مفيش نتايج' : 'الكشف فاضي'} text={students.length ? undefined : 'ضيف الطلاب واحد واحد، أو استوردهم مرة واحدة من ملف Excel.'} />
        ) : (
          <table className="num w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="w-14 px-4 py-2.5 text-right font-bold">م</th>
                <th className="w-36 px-4 py-2.5 text-right font-bold">رقم الجلوس</th>
                <th className="px-4 py-2.5 text-right font-bold">الاسم</th>
                <th className="w-40 px-4 py-2.5 text-right font-bold">البرنامج</th>
                {canEdit && <th className="w-28" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.map((s, i) => (
                <tr key={s.id} className="group hover:bg-slate-50/60">
                  <td className="px-4 py-2 text-slate-400">{i + 1}</td>
                  <td className="px-4 py-2 font-mono font-semibold text-slate-600">{s.studentId}</td>
                  <td className="px-4 py-2 font-semibold text-slate-800">{s.name}</td>
                  <td className="px-4 py-2 text-slate-600">{s.program}</td>
                  {canEdit && (
                    <td className="px-2 py-1 text-left opacity-0 group-hover:opacity-100">
                      <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(s)} />
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-rose-600 hover:bg-rose-50"
                        icon={<Trash2 className="size-3.5" />}
                        onClick={async () => {
                          const ok = await confirm({
                            title: `حذف ${s.name}؟`,
                            text: 'الطالب ودرجاته هيختفوا من المادة. لو ضفته تاني بنفس رقم الجلوس، درجاته القديمة بترجع.',
                            confirm: 'حذف',
                            danger: true,
                          });
                          if (ok) await mutate(deleteStudent(s), 'اتحذف الطالب');
                        }}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {editing && (
        <EditStudentDialog
          student={editing}
          programs={programs}
          existing={students}
          onClose={() => setEditing(null)}
          onSave={async (patch) => {
            const r = await mutate(editStudent(editing, patch), 'اتحفظ');
            if (!r.rejected.length) setEditing(null);
          }}
        />
      )}

      <Modal
        open={!!preview}
        onClose={() => setPreview(null)}
        title="استيراد كشف الطلاب"
        width="max-w-3xl"
        footer={
          <>
            <Button onClick={() => setPreview(null)}>إلغاء</Button>
            <Button variant="primary" onClick={() => void applyImport()} disabled={!previewStats || previewStats.added + previewStats.updated === 0}>
              تطبيق
            </Button>
          </>
        }
      >
        {previewStats && (
          <div className="mb-4 flex gap-2">
            <Badge color="green">{previewStats.added} طالب جديد</Badge>
            <Badge color="amber">{previewStats.updated} هيتعدل اسمه أو برنامجه</Badge>
            <Badge>{previewStats.same} زي ما هو</Badge>
          </div>
        )}
        <div className="max-h-[50vh] overflow-auto rounded-xl border border-slate-200">
          <table className="num w-full text-sm">
            <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-3 py-2 text-right">رقم الجلوس</th>
                <th className="px-3 py-2 text-right">الاسم</th>
                <th className="px-3 py-2 text-right">البرنامج</th>
                <th className="px-3 py-2 text-right">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {preview?.map((r) => {
                const ex = bySid.get(r.studentId);
                const state = !ex ? 'جديد' : ex.name !== r.name || ex.program !== r.program ? 'تعديل' : '—';
                return (
                  <tr key={r.studentId}>
                    <td className="px-3 py-1.5 font-mono">{r.studentId}</td>
                    <td className="px-3 py-1.5">{r.name}</td>
                    <td className="px-3 py-1.5">{r.program}</td>
                    <td className="px-3 py-1.5 text-xs font-semibold">{state === 'جديد' ? <span className="text-emerald-600">جديد</span> : state === 'تعديل' ? <span className="text-amber-600">تعديل</span> : <span className="text-slate-400">—</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-slate-500">الطلاب الموجودين في المادة ومش موجودين في الملف مش هيتحذفوا.</p>
      </Modal>
    </div>
  );
}

function EditStudentDialog({
  student,
  programs,
  existing,
  onClose,
  onSave,
}: {
  student: Student;
  programs: string[];
  existing: Student[];
  onClose: () => void;
  onSave: (p: { studentId?: string; name?: string; program?: string }) => Promise<void>;
}) {
  const [sid, setSid] = useState(student.studentId);
  const [name, setName] = useState(student.name);
  const [program, setProgram] = useState(student.program);
  const dup = normalizeStudentId(sid) !== normalizeStudentId(student.studentId) && existing.some((s) => normalizeStudentId(s.studentId) === normalizeStudentId(sid));
  return (
    <Modal
      open
      onClose={onClose}
      title="تعديل بيانات الطالب"
      width="max-w-md"
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={!sid.trim() || !name.trim() || dup}
            onClick={() =>
              void onSave({
                studentId: sid !== student.studentId ? sid : undefined,
                name: name !== student.name ? name : undefined,
                program: program !== student.program ? program : undefined,
              })
            }
          >
            حفظ
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="رقم الجلوس" error={dup ? 'الرقم ده موجود لطالب تاني' : null}>
          <Input dir="ltr" className="num text-right" value={sid} onChange={(e) => setSid(e.target.value)} />
        </Field>
        <Field label="الاسم">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="البرنامج">
          <Select value={program} onChange={(e) => setProgram(e.target.value)}>
            {!programs.includes(program) && <option>{program}</option>}
            {programs.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </Select>
        </Field>
      </div>
    </Modal>
  );
}
