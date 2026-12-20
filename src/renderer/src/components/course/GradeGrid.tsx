import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Lock, MoreVertical, Search, UserCheck } from 'lucide-react';
import {
  assessments,
  assignmentTotal,
  formatScore,
  getScore,
  isEmpty,
  isPassing,
  parseScoreInput,
  quizTotal,
  round,
  scoreValue,
  studentTotal,
  type Assessment,
} from '@shared/grading';
import { canAssessment } from '@shared/permissions';
import { setScore } from '@shared/actions';
import { ABSENT, type Change, type CourseData, type Score, type Student } from '@shared/types';
import { call, fmtDate } from '../../lib/api';
import { useApp } from '../../lib/app-state';
import { Input, Select, cx, useConfirm, useToast } from '../ui';

interface Col extends Assessment {
  editable: boolean;
  assignees: string[];
  mine: boolean;
}

type SortKey = 'sid' | 'name' | 'total-desc' | 'total-asc';

export function GradeGrid({ data }: { data: CourseData }) {
  const { course, students, access, members, year } = data;
  const config = course.config;
  const { settings } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const [search, setSearch] = useState('');
  const [program, setProgram] = useState('ALL');
  const [sort, setSort] = useState<SortKey>('sid');
  const [active, setActive] = useState<{ r: number; c: number } | null>(null);
  const [editing, setEditingState] = useState<{ r: number; c: number; text: string; typed?: boolean } | null>(null);
  // نسخة متزامنة من حالة التعديل: لو المستخدم كتب بسرعة قبل ما الخانة تفتح، الحروف متضيعش
  const editingRef = useRef(editing);
  const setEditing = (v: typeof editing | ((prev: typeof editing) => typeof editing)) => {
    const next = typeof v === 'function' ? v(editingRef.current) : v;
    editingRef.current = next;
    setEditingState(next);
  };
  const [pending, setPending] = useState<Record<string, Score>>({});
  const [menu, setMenu] = useState<number | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => setPending({}), [students]);

  const cols: Col[] = useMemo(
    () =>
      assessments(config).map((a) => {
        const assignees = course.workAssignments[a.key] ?? [];
        const ctx = { perms: access.perms, memberIds: access.memberIds, work: course.workAssignments };
        const editable = access.role === 'owner' || (access.role === 'member' && canAssessment(ctx, a.key));
        return { ...a, editable, assignees, mine: access.role === 'member' && access.perms.grades === 'assigned' && editable };
      }),
    [config, course.workAssignments, access],
  );

  const programs = useMemo(() => {
    const set = new Set(year.programs);
    for (const s of students) if (s.program) set.add(s.program);
    return [...set];
  }, [year.programs, students]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = students.filter(
      (s) => (program === 'ALL' || s.program === program) && (!q || s.name.toLowerCase().includes(q) || s.studentId.toLowerCase().includes(q)),
    );
    if (sort === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    if (sort === 'total-desc' || sort === 'total-asc') {
      const dir = sort === 'total-desc' ? -1 : 1;
      list = [...list].sort((a, b) => dir * (studentTotal(a, config) - studentTotal(b, config)));
    }
    return list;
  }, [students, search, program, sort, config]);

  const valueOf = useCallback(
    (s: Student, key: string): Score => {
      const pk = `${s.id}|${key}`;
      return pk in pending ? pending[pk] : getScore(s, key);
    },
    [pending],
  );

  const save = useCallback(
    async (changes: Change[], optimistic: Record<string, Score>) => {
      if (!changes.length) return;
      setPending((p) => ({ ...p, ...optimistic }));
      const r = await call('mutate', changes);
      if (r.rejected.length) {
        toast(r.rejected[0].reason, 'error');
        setPending({});
      }
    },
    [toast],
  );

  const focusGrid = () => setTimeout(() => wrapRef.current?.focus({ preventScroll: true }), 0);

  const move = useCallback(
    (dr: number, dc: number) => {
      setActive((a) => {
        if (!a) return rows.length && cols.length ? { r: 0, c: 0 } : null;
        const r = Math.max(0, Math.min(rows.length - 1, a.r + dr));
        const c = Math.max(0, Math.min(cols.length - 1, a.c + dc));
        return { r, c };
      });
    },
    [rows.length, cols.length],
  );

  useEffect(() => {
    if (!active) return;
    const el = wrapRef.current?.querySelector<HTMLElement>(`[data-cell="${active.r}-${active.c}"]`);
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active]);

  const commit = (text: string, at: { r: number; c: number }): boolean => {
    const s = rows[at.r];
    const col = cols[at.c];
    if (!s || !col) return true;
    const parsed = parseScoreInput(text, col.max);
    if (!parsed.ok) {
      toast(parsed.error, 'error');
      return false;
    }
    if (parsed.value !== valueOf(s, col.key)) {
      void save([setScore(s, col.key, parsed.value)], { [`${s.id}|${col.key}`]: parsed.value });
    }
    return true;
  };

  const startEdit = (initial?: string) => {
    if (!active) return;
    const col = cols[active.c];
    if (!col?.editable) {
      toast(access.role === 'readonly' ? 'البيانات دي للقراية بس' : 'مش مسموح لك ترصد التقييم ده', 'warning');
      return;
    }
    const s = rows[active.r];
    setEditing({ ...active, text: initial ?? formatScore(valueOf(s, col.key)), typed: initial !== undefined });
  };

  const onGridKey = (e: ReactKeyboardEvent) => {
    if (editingRef.current) {
      // الخانة لسه بتفتح والحروف وصلت للجدول نفسه: نكمّلها على النص
      if (e.target === e.currentTarget && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        const ch = e.key;
        setEditing((ed) => (ed ? { ...ed, text: ed.text + ch, typed: true } : ed));
      }
      return;
    }
    if (!active) {
      if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(e.key)) {
        e.preventDefault();
        setActive({ r: 0, c: Math.max(0, cols.findIndex((c) => c.editable)) });
      }
      return;
    }
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        move(1, 0);
        return;
      case 'ArrowUp':
        e.preventDefault();
        move(-1, 0);
        return;
      case 'ArrowLeft':
        e.preventDefault();
        move(0, 1);
        return;
      case 'ArrowRight':
        e.preventDefault();
        move(0, -1);
        return;
      case 'Tab':
        e.preventDefault();
        move(0, e.shiftKey ? -1 : 1);
        return;
      case 'Enter':
      case 'F2':
        e.preventDefault();
        startEdit();
        return;
      case 'Delete':
      case 'Backspace': {
        e.preventDefault();
        const col = cols[active.c];
        const s = rows[active.r];
        if (col?.editable && s && !isEmpty(valueOf(s, col.key))) void save([setScore(s, col.key, null)], { [`${s.id}|${col.key}`]: null });
        return;
      }
      case 'Escape':
        setActive(null);
        return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
      const s = rows[active.r];
      const col = cols[active.c];
      if (s && col) void navigator.clipboard.writeText(formatScore(valueOf(s, col.key)));
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      startEdit(e.key);
    }
  };

  const onEditKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    // مفاتيح الخانة متوصلش للجدول (وإلا Enter بيفتح الخانة تاني بالقيمة القديمة)
    e.stopPropagation();
    if (!editing) return;
    const go = (dr: number, dc: number) => {
      e.preventDefault();
      if (!commit(editing.text, editing)) return;
      setEditing(null);
      move(dr, dc);
      focusGrid();
    };
    if (e.key === 'Enter') go(1, 0);
    else if (e.key === 'ArrowDown') go(1, 0);
    else if (e.key === 'ArrowUp') go(-1, 0);
    else if (e.key === 'Tab') go(0, e.shiftKey ? -1 : 1);
    else if (e.key === 'Escape') {
      e.preventDefault();
      setEditing(null);
      focusGrid();
    }
  };

  const onPaste = (e: React.ClipboardEvent) => {
    if (editing || !active) return;
    const text = e.clipboardData.getData('text');
    if (!text) return;
    e.preventDefault();
    const lines = text.replace(/\r/g, '').split('\n');
    if (lines[lines.length - 1] === '') lines.pop();
    const changes: Change[] = [];
    const optimistic: Record<string, Score> = {};
    let errors = 0;
    let locked = 0;
    lines.forEach((line, i) => {
      const s = rows[active.r + i];
      if (!s) return;
      line.split('\t').forEach((cellText, j) => {
        const col = cols[active.c + j];
        if (!col) return;
        if (!col.editable) {
          locked++;
          return;
        }
        const parsed = parseScoreInput(cellText, col.max);
        if (!parsed.ok) {
          errors++;
          return;
        }
        if (parsed.value === valueOf(s, col.key)) return;
        changes.push(setScore(s, col.key, parsed.value));
        optimistic[`${s.id}|${col.key}`] = parsed.value;
      });
    });
    void save(changes, optimistic);
    const parts = [`اتلصق ${changes.length} درجة`];
    if (errors) parts.push(`${errors} خانة فيها قيمة غلط اتسابت`);
    if (locked) parts.push(`${locked} خانة مقفولة عليك`);
    toast(parts.join(' · '), errors || locked ? 'warning' : 'success');
  };

  const columnAction = async (c: number, action: 'absent' | 'clear') => {
    setMenu(null);
    const col = cols[c];
    const target = rows.filter((s) => (action === 'absent' ? isEmpty(valueOf(s, col.key)) : !isEmpty(valueOf(s, col.key))));
    if (!target.length) {
      toast('مفيش خانات تتغير', 'info');
      return;
    }
    const ok = await confirm({
      title: action === 'absent' ? `تسجيل غياب في ${col.label}` : `مسح ${col.label}`,
      text:
        action === 'absent'
          ? `هيتكتب «غ» في ${target.length} خانة فاضية${program !== 'ALL' || search ? ' (في الطلاب الظاهرين بس)' : ''}.`
          : `هتتمسح ${target.length} درجة${program !== 'ALL' || search ? ' (في الطلاب الظاهرين بس)' : ''}.`,
      confirm: action === 'absent' ? 'سجّل الغياب' : 'امسح',
      danger: action === 'clear',
    });
    if (!ok) return;
    const v: Score = action === 'absent' ? ABSENT : null;
    void save(
      target.map((s) => setScore(s, col.key, v)),
      Object.fromEntries(target.map((s) => [`${s.id}|${col.key}`, v])),
    );
  };

  const memberName = (id: string) => members.find((m) => m.id === id)?.name ?? '؟';
  const quizCols = useMemo(() => cols.filter((c) => c.kind === 'q'), [cols]);
  const assignCols = useMemo(() => cols.filter((c) => c.kind === 'a'), [cols]);
  const bonusCol = useMemo(() => cols.find((c) => c.kind === 'b'), [cols]);

  // دوال ثابتة للصفوف (عشان الصف اللي متغيرش ميتعادش رسمه)
  const latest = useRef({
    select: (_r: number, _c: number) => {},
    edit: (_r: number, _c: number) => {},
    text: (_t: string) => {},
    key: (_e: ReactKeyboardEvent<HTMLInputElement>) => {},
    blur: () => {},
  });
  latest.current = {
    select: (r, c) => {
      if (editing) {
        if (!commit(editing.text, editing)) return;
        setEditing(null);
      }
      setActive({ r, c });
      setMenu(null);
      focusGrid();
    },
    edit: (r, c) => {
      setActive({ r, c });
      const col = cols[c];
      const s = rows[r];
      if (!col?.editable || !s) return;
      setEditing({ r, c, text: formatScore(valueOf(s, col.key)) });
    },
    text: (t) => setEditing((e) => (e ? { ...e, text: t } : e)),
    key: (e) => onEditKey(e),
    blur: () => {
      if (editing && commit(editing.text, editing)) setEditing(null);
    },
  };
  const handlers = useMemo(
    () => ({
      onSelect: (r: number, c: number) => latest.current.select(r, c),
      onEdit: (r: number, c: number) => latest.current.edit(r, c),
      onEditText: (t: string) => latest.current.text(t),
      onEditKey: (e: ReactKeyboardEvent<HTMLInputElement>) => latest.current.key(e),
      onEditBlur: () => latest.current.blur(),
    }),
    [],
  );
  const idx = (col: Col) => cols.indexOf(col);
  const myName = settings?.deviceName ?? '';

  const averages = useMemo(() => {
    const avg = (vals: number[]) => (vals.length ? round(vals.reduce((a, b) => a + b, 0) / vals.length, 2) : null);
    const out: Record<string, number | null> = {};
    for (const c of cols) out[c.key] = avg(rows.map((s) => valueOf(s, c.key)).filter((v) => !isEmpty(v)).map(scoreValue));
    out.qsum = avg(rows.map((s) => quizTotal(s.quiz, config)));
    out.asum = avg(rows.map((s) => assignmentTotal(s.assignment, config)));
    out.total = avg(rows.map((s) => studentTotal(s, config)));
    return out;
  }, [rows, cols, config, valueOf]);

  const headerCell = (col: Col) => {
    const c = idx(col);
    return (
      <th key={col.key} className={cx('relative min-w-[64px] px-1 py-2 text-center', col.mine && 'bg-brand-50!')}>
        <button
          className="group flex w-full flex-col items-center gap-0.5"
          onClick={() => col.editable && setMenu(menu === c ? null : c)}
          title={col.assignees.length ? `مخصص لـ: ${col.assignees.map(memberName).join('، ')}` : undefined}
        >
          <span className="flex items-center gap-1 text-xs font-bold text-slate-700">
            {!col.editable && <Lock className="size-3 text-slate-400" />}
            {col.label}
            {col.editable && <MoreVertical className="size-3 text-slate-300 group-hover:text-slate-500" />}
          </span>
          <span className="num text-[10px] font-medium text-slate-400">{col.max === null ? '—' : `من ${col.max}`}</span>
          {col.assignees.length > 0 && access.role === 'owner' && (
            <span className="max-w-[80px] truncate rounded bg-brand-50 px-1 text-[10px] font-semibold text-brand-700">{col.assignees.map(memberName).join('، ')}</span>
          )}
          {col.mine && <span className="rounded bg-brand-600 px-1 text-[10px] font-semibold text-white">عليك</span>}
        </button>
        {menu === c && (
          <div className="absolute right-1/2 top-full z-20 mt-1 w-44 translate-x-1/2 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-right shadow-lg animate-pop">
            <button className="block w-full px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50" onClick={() => void columnAction(c, 'absent')}>
              الخانات الفاضية = غياب (غ)
            </button>
            <button className="block w-full px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50" onClick={() => void columnAction(c, 'clear')}>
              مسح العمود
            </button>
          </div>
        )}
      </th>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="relative w-72">
          <Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث بالاسم أو رقم الجلوس" className="pr-9" />
        </div>
        <Select value={program} onChange={(e) => setProgram(e.target.value)} className="w-44">
          <option value="ALL">كل البرامج</option>
          {programs.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </Select>
        <Select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className="w-48">
          <option value="sid">ترتيب برقم الجلوس</option>
          <option value="name">ترتيب بالاسم</option>
          <option value="total-desc">الأعلى مجموعاً</option>
          <option value="total-asc">الأقل مجموعاً</option>
        </Select>
        <div className="mr-auto text-xs text-slate-500">
          <span className="num font-semibold text-slate-700">{rows.length}</span> طالب ·
          اكتب الدرجة على طول، و<kbd className="mx-1 rounded border border-slate-300 bg-white px-1 font-sans">Enter</kbd>للي بعده، و«غ» للغياب، وتقدر تلصق عمود من Excel
        </div>
      </div>

      <div
        ref={wrapRef}
        tabIndex={0}
        onKeyDown={onGridKey}
        onPaste={onPaste}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setMenu(null);
        }}
        style={{ maxHeight: 'calc(100vh - 300px)' }}
        className="min-h-0 flex-1 overflow-auto rounded-2xl border border-slate-200 bg-white outline-none focus:ring-2 focus:ring-brand-500/20"
      >
        <table className="grid-table num w-full text-sm">
          <thead>
            <tr>
              <th className="sticky-col w-12 px-2 py-2 text-xs font-bold text-slate-500" style={{ right: 0 }}>
                م
              </th>
              <th className="sticky-col w-28 px-3 py-2 text-right text-xs font-bold text-slate-500" style={{ right: 48 }}>
                رقم الجلوس
              </th>
              <th className="sticky-col min-w-[220px] px-3 py-2 text-right text-xs font-bold text-slate-500" style={{ right: 160 }}>
                الاسم
              </th>
              <th className="px-2 py-2 text-xs font-bold text-slate-500">البرنامج</th>
              {quizCols.map(headerCell)}
              {quizCols.length > 0 && (
                <th className="min-w-[72px] bg-slate-100! px-2 py-2 text-center text-xs font-bold text-slate-700">
                  الكويزات
                  <div className="text-[10px] font-medium text-slate-500">أفضل {config.quizBestOf} ({config.quizBestOf * config.quizMaxScore})</div>
                </th>
              )}
              {assignCols.map(headerCell)}
              {assignCols.length > 0 && (
                <th className="min-w-[72px] bg-slate-100! px-2 py-2 text-center text-xs font-bold text-slate-700">
                  التكليفات
                  <div className="text-[10px] font-medium text-slate-500">
                    أفضل {config.assignmentBestOf} ({config.assignmentBestOf * config.assignmentMaxScore})
                  </div>
                </th>
              )}
              {bonusCol && headerCell(bonusCol)}
              <th className="min-w-[80px] bg-brand-50! px-2 py-2 text-center text-xs font-bold text-brand-800">
                المجموع
                <div className="text-[10px] font-medium text-brand-600">من {config.totalTargetScore}</div>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s, r) => (
              <Row
                key={s.id}
                s={s}
                r={r}
                cols={cols}
                quizCols={quizCols}
                assignCols={assignCols}
                bonusCol={bonusCol}
                config={config}
                pending={pending}
                activeCol={active?.r === r ? active.c : -1}
                editing={editing?.r === r ? editing : null}
                myName={myName}
                {...handlers}
              />
            ))}
          </tbody>
          {rows.length > 1 && (
            <tfoot>
              <tr className="bg-slate-50 text-xs font-bold text-slate-500">
                <td className="sticky-col bg-slate-50! px-2 py-2" style={{ right: 0 }} />
                <td className="sticky-col bg-slate-50! px-3 py-2" style={{ right: 48 }} />
                <td className="sticky-col bg-slate-50! px-3 py-2 text-right" style={{ right: 160 }}>
                  المتوسط
                </td>
                <td />
                {quizCols.map((c) => (
                  <td key={c.key} className="px-1 py-2 text-center">
                    {averages[c.key] ?? '—'}
                  </td>
                ))}
                {quizCols.length > 0 && <td className="bg-slate-100 px-1 py-2 text-center text-slate-700">{averages.qsum}</td>}
                {assignCols.map((c) => (
                  <td key={c.key} className="px-1 py-2 text-center">
                    {averages[c.key] ?? '—'}
                  </td>
                ))}
                {assignCols.length > 0 && <td className="bg-slate-100 px-1 py-2 text-center text-slate-700">{averages.asum}</td>}
                {bonusCol && <td className="px-1 py-2 text-center">{averages[bonusCol.key] ?? '—'}</td>}
                <td className="bg-brand-50 px-1 py-2 text-center text-brand-800">{averages.total}</td>
              </tr>
            </tfoot>
          )}
        </table>
        {rows.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-sm text-slate-500">
            <UserCheck className="size-8 text-slate-300" />
            {students.length ? 'مفيش طلاب مطابقين للبحث' : 'مفيش طلاب في المادة لسه. ضيفهم من تبويب «الطلاب»'}
          </div>
        )}
      </div>
    </div>
  );
}

interface RowProps {
  s: Student;
  r: number;
  cols: Col[];
  quizCols: Col[];
  assignCols: Col[];
  bonusCol: Col | undefined;
  config: CourseData['course']['config'];
  pending: Record<string, Score>;
  activeCol: number;
  editing: { r: number; c: number; text: string; typed?: boolean } | null;
  myName: string;
  onSelect: (r: number, c: number) => void;
  onEdit: (r: number, c: number) => void;
  onEditText: (t: string) => void;
  onEditKey: (e: ReactKeyboardEvent<HTMLInputElement>) => void;
  onEditBlur: () => void;
}

const Row = memo(function Row(p: RowProps) {
  const { s, cols, config } = p;
  const get = (key: string): Score => {
    const pk = `${s.id}|${key}`;
    return pk in p.pending ? p.pending[pk] : getScore(s, key);
  };
  const quiz = s.quiz.map((_, i) => get(`q${i}`));
  const assignment = s.assignment.map((_, i) => get(`a${i}`));
  const bonus = get('b');
  const live = { quiz, assignment, bonus };
  const total = studentTotal(live, config);
  const pass = isPassing(total, config);
  const now = Date.now();

  const cell = (col: Col) => {
    const c = cols.indexOf(col);
    const v = get(col.key);
    const isActive = p.activeCol === c;
    const isEditing = p.editing && p.editing.c === c;
    const meta = s.meta[col.key];
    const fresh = meta && meta.n !== p.myName && now - meta.at < 8000;
    return (
      <td
        key={col.key}
        data-cell={`${p.r}-${c}`}
        onMouseDown={(e) => {
          if (isEditing) return;
          e.preventDefault();
          p.onSelect(p.r, c);
        }}
        onDoubleClick={() => p.onEdit(p.r, c)}
        title={meta ? `آخر تعديل: ${meta.n} — ${fmtDate(meta.at)}` : undefined}
        className={cx(
          'h-9 cursor-cell px-1 text-center',
          !col.editable && 'bg-slate-50/70 text-slate-500',
          col.mine && 'bg-brand-50/30',
          isActive && !isEditing && 'grid-cell-active',
        )}
      >
        {isEditing ? (
          <input
            autoFocus
            dir="ltr"
            value={p.editing!.text}
            onChange={(e) => p.onEditText(e.target.value)}
            onKeyDown={p.onEditKey}
            onBlur={p.onEditBlur}
            onFocus={(e) => {
              const el = e.currentTarget;
              if (p.editing!.typed) el.setSelectionRange(el.value.length, el.value.length);
              else el.select();
            }}
            className="h-7 w-full rounded-md border-2 border-brand-600 bg-white text-center font-semibold outline-none"
          />
        ) : (
          <span key={meta?.at} className={cx('block rounded px-1 py-0.5', fresh && 'animate-flash', v === ABSENT && 'font-bold text-rose-500')}>
            {formatScore(v)}
          </span>
        )}
      </td>
    );
  };

  return (
    <tr className="group hover:bg-slate-50/60">
      <td className="sticky-col px-2 text-center text-xs text-slate-400 group-hover:bg-slate-50" style={{ right: 0 }}>
        {p.r + 1}
      </td>
      <td className="sticky-col px-3 font-mono text-[13px] font-semibold text-slate-600 group-hover:bg-slate-50" style={{ right: 48 }}>
        {s.studentId}
      </td>
      <td className="sticky-col max-w-[260px] truncate px-3 font-semibold text-slate-800 group-hover:bg-slate-50" style={{ right: 160 }} title={s.name}>
        {s.name}
      </td>
      <td className="px-2 text-center text-xs text-slate-500">{s.program}</td>
      {p.quizCols.map(cell)}
      {p.quizCols.length > 0 && <td className="bg-slate-50 px-1 text-center font-semibold text-slate-700">{round(quizTotal(quiz, config), 2)}</td>}
      {p.assignCols.map(cell)}
      {p.assignCols.length > 0 && <td className="bg-slate-50 px-1 text-center font-semibold text-slate-700">{round(assignmentTotal(assignment, config), 2)}</td>}
      {p.bonusCol && cell(p.bonusCol)}
      <td className={cx('px-1 text-center font-bold', pass ? 'bg-brand-50/60 text-brand-800' : 'bg-rose-50/70 text-rose-700')}>{total}</td>
    </tr>
  );
});
