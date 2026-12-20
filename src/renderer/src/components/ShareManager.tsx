import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Copy,
  Crown,
  KeyRound,
  LogOut,
  Pencil,
  Share2,
  ShieldCheck,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  WifiOff,
} from 'lucide-react';
import { permsSummary } from '@shared/permissions';
import type { RemoteMemberStatus } from '@shared/api';
import type { Access, Member, MemberPerms, ShareInfo, ShareScopeType } from '@shared/types';
import { call, cleanError, timeAgo, useLive } from '../lib/api';
import { Badge, Button, Card, Field, Input, Modal, cx, useConfirm, useToast } from './ui';

const STATUS_TEXT: Record<ShareInfo['status'], { text: string; color: 'green' | 'amber' | 'red' | 'slate' | 'brand' }> = {
  ok: { text: 'متزامنة', color: 'green' },
  syncing: { text: 'بتتزامن', color: 'brand' },
  pending: { text: 'لسه هتتزامن', color: 'slate' },
  offline: { text: 'مفيش نت', color: 'amber' },
  error: { text: 'فيه مشكلة', color: 'red' },
  revoked: { text: 'اتلغت صلاحيتك', color: 'red' },
  deleted: { text: 'المشاركة اتقفلت', color: 'red' },
};

export function ShareStatusBadge({ share }: { share: ShareInfo }) {
  const s = STATUS_TEXT[share.status];
  return <Badge color={s.color}>{s.text}</Badge>;
}

export function ShareManager({ scopeType, scopeId, yearId, access }: { scopeType: ShareScopeType; scopeId: string; yearId: string; access: Access }) {
  const shares = useLive(() => call('listShares'), [scopeId], (ev) => ev.shares);
  const [starting, setStarting] = useState(false);
  const toast = useToast();
  const list = shares.data ?? [];
  const label = scopeType === 'course' ? 'المادة' : 'السنة';

  const own = list.find((s) => s.role === 'owner' && s.scopeType === scopeType && s.scopeId === scopeId);
  const parentYear = scopeType === 'course' ? list.find((s) => s.role === 'owner' && s.scopeType === 'year' && s.scopeId === yearId) : undefined;
  const childCourses = scopeType === 'year' ? list.filter((s) => s.role === 'owner' && s.scopeType === 'course' && s.yearId === yearId) : [];
  const received = list.filter(
    (s) => s.role === 'member' && ((s.scopeType === scopeType && s.scopeId === scopeId) || (scopeType === 'course' && s.scopeType === 'year' && s.scopeId === yearId)),
  );

  const start = async () => {
    setStarting(true);
    try {
      await call('createShare', scopeType, scopeId);
      toast(`المشاركة اشتغلت. ضيف اللي هيرصد معاك`);
    } catch (e) {
      toast(cleanError(e).includes('offline') ? 'محتاج نت عشان تبدأ المشاركة' : cleanError(e), 'error');
    } finally {
      setStarting(false);
    }
  };

  if (received.length) {
    return (
      <div className="space-y-4">
        {received.map((s) => (
          <ReceivedShare key={s.id} share={s} />
        ))}
      </div>
    );
  }

  if (access.role !== 'owner') {
    return <p className="text-sm text-slate-500">المشاركة متاحة لصاحب البيانات بس.</p>;
  }

  return (
    <div className="space-y-5">
      {parentYear && (
        <div className="flex items-center gap-3 rounded-xl border border-brand-100 bg-brand-50/60 px-4 py-3 text-sm text-brand-800">
          <Share2 className="size-4 shrink-0" />
          السنة كلها متشاركة مع {parentYear.members.filter((m) => !m.owner && !m.revoked).map((m) => m.name).join('، ') || 'محدش لسه'}، والمادة دي ضمنها.
        </div>
      )}
      {childCourses.length > 0 && (
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
          <Share2 className="size-4 shrink-0" />
          فيه {childCourses.length} مادة من السنة دي متشاركة لوحدها.
        </div>
      )}
      {!own ? (
        <Card className="p-6">
          <div className="flex items-start gap-4">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
              <Users className="size-6" />
            </div>
            <div className="flex-1">
              <h3 className="font-display text-base font-semibold text-slate-900">رصد {label} مع حد تاني</h3>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-600">
                لما تشارك {label}، كل اللي بتضيفهم بياخدوا نسخة كاملة على جهازهم ويرصدوا حتى من غير نت، والتعديلات بتتجمع وتتزامن أول ما النت يرجع. إنت اللي بتحدد كل واحد يقدر يعمل إيه، وتقدر تلغي أي حد في أي وقت.
              </p>
              <p className="mt-2 max-w-2xl text-xs leading-relaxed text-slate-500">
                البيانات بتعدي على سيرفر المزامنة متشفرة بمفتاح موجود في كود الدعوة بس، فالسيرفر نفسه مش بيقدر يقراها.
              </p>
              <Button className="mt-4" variant="primary" loading={starting} icon={<Share2 className="size-4" />} onClick={() => void start()}>
                ابدأ مشاركة {label}
              </Button>
            </div>
          </div>
        </Card>
      ) : (
        <OwnedShare share={own} scopeType={scopeType} />
      )}
    </div>
  );
}

function OwnedShare({ share, scopeType }: { share: ShareInfo; scopeType: ShareScopeType }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [remote, setRemote] = useState<RemoteMemberStatus[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<Member | null>(null);
  const [showCode, setShowCode] = useState<{ name: string; code: string } | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      call('remoteMembers', share.id)
        .then((r) => {
          if (!alive) return;
          setRemote(r);
          setOffline(false);
        })
        .catch(() => alive && setOffline(true));
    void load();
    const t = setInterval(load, 15000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [share.id, share.members.length]);

  const members = share.members.filter((m) => !m.owner);
  const activeMembers = members.filter((m) => !m.revoked);

  const revoke = async (m: Member) => {
    const ok = await confirm({
      title: `إلغاء صلاحية ${m.name}؟`,
      text: 'مش هيقدر يزامن أي تعديلات تاني من اللحظة دي. النسخة اللي اتنزلت على جهازه قبل كده هتفضل عنده للقراية بس.',
      confirm: 'إلغاء الصلاحية',
      danger: true,
    });
    if (!ok) return;
    try {
      await call('revokeMember', share.id, m.id);
      toast(`اتلغت صلاحية ${m.name}`);
    } catch (e) {
      toast(cleanError(e), 'error');
    }
  };

  const stop = async () => {
    const ok = await confirm({
      title: 'إيقاف المشاركة نهائياً؟',
      text: 'كل اللي في المشاركة هيتفصلوا، والبيانات اللي على السيرفر هتتمسح. بياناتك على جهازك مش هتتأثر.',
      confirm: 'إيقاف المشاركة',
      danger: true,
    });
    if (!ok) return;
    try {
      await call('deleteShare', share.id);
      toast('اتقفلت المشاركة');
    } catch (e) {
      toast(cleanError(e), 'error');
    }
  };

  return (
    <Card>
      <div className="flex items-center justify-between gap-4 border-b border-slate-100 px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <Share2 className="size-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-display font-semibold text-slate-900">{scopeType === 'course' ? 'المادة متشاركة' : 'السنة كلها متشاركة'}</h3>
              <ShareStatusBadge share={share} />
            </div>
            <p className="text-xs text-slate-500">
              {activeMembers.length ? `${activeMembers.length} شخص` : 'لسه محدش اتضاف'} · آخر مزامنة {timeAgo(share.lastSyncAt)}
              {share.pending ? ` · ${share.pending} تعديل مستني` : ''}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="primary" icon={<UserPlus className="size-4" />} onClick={() => setInviting(true)}>
            إضافة شخص
          </Button>
          <Button variant="ghost" className="text-rose-600 hover:bg-rose-50" icon={<Trash2 className="size-4" />} onClick={() => void stop()}>
            إيقاف المشاركة
          </Button>
        </div>
      </div>
      {offline && (
        <div className="flex items-center gap-2 bg-amber-50 px-5 py-2 text-xs font-medium text-amber-700">
          <WifiOff className="size-3.5" />
          مفيش اتصال دلوقتي: حالة الأعضاء مش محدثة
        </div>
      )}
      {members.length === 0 ? (
        <div className="px-5 py-8 text-center text-sm text-slate-500">دوس «إضافة شخص» عشان تعمل كود دعوة وتبعته لزميلك.</div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {members.map((m) => {
            const r = remote?.find((x) => x.id === m.id);
            return (
              <li key={m.id} className={cx('flex items-center gap-4 px-5 py-3', m.revoked && 'opacity-50')}>
                <div className="flex size-9 items-center justify-center rounded-full bg-slate-100 text-sm font-bold text-slate-600">{m.name.slice(0, 1)}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-800">{m.name}</span>
                    {m.revoked ? (
                      <Badge color="red">ملغي</Badge>
                    ) : r?.online ? (
                      <Badge color="green" icon={<Circle className="size-2 fill-current" />}>
                        متصل دلوقتي
                      </Badge>
                    ) : r?.joined ? (
                      <Badge color="slate">آخر ظهور {timeAgo(r.lastSeen)}</Badge>
                    ) : r ? (
                      <Badge color="amber">لسه منضمش</Badge>
                    ) : null}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">{permsSummary(m.perms)}</div>
                </div>
                {!m.revoked && (
                  <div className="flex gap-1">
                    {r && !r.joined && (
                      <Button
                        size="sm"
                        variant="soft"
                        icon={<KeyRound className="size-3.5" />}
                        onClick={async () => {
                          const code = await call('inviteCode', m.id);
                          if (code) setShowCode({ name: m.name, code });
                          else toast('الكود مش محفوظ على الجهاز ده. ألغي الشخص وضيفه تاني عشان كود جديد', 'warning');
                        }}
                      >
                        الكود
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(m)}>
                      الصلاحيات
                    </Button>
                    <Button size="sm" variant="ghost" className="text-rose-600 hover:bg-rose-50" icon={<UserMinus className="size-3.5" />} onClick={() => void revoke(m)}>
                      إلغاء
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <InviteDialog
        open={inviting}
        scopeType={scopeType}
        onClose={() => setInviting(false)}
        onInvite={async (name, perms) => {
          const r = await call('inviteMember', share.id, name, perms);
          setInviting(false);
          setShowCode({ name, code: r.code });
        }}
      />
      {editing && (
        <PermsDialog
          member={editing}
          scopeType={scopeType}
          onClose={() => setEditing(null)}
          onSave={async (perms, name) => {
            const res = await call('updateMember', share.id, editing.id, { perms, name });
            if (res.rejected.length) toast(res.rejected[0].reason, 'error');
            else toast('اتحفظت الصلاحيات');
            setEditing(null);
          }}
        />
      )}
      <CodeDialog data={showCode} onClose={() => setShowCode(null)} />
    </Card>
  );
}

export function PermsForm({ value, onChange, scopeType }: { value: MemberPerms; onChange: (p: MemberPerms) => void; scopeType: ShareScopeType }) {
  const grades: { id: MemberPerms['grades']; title: string; text: string }[] = [
    { id: 'all', title: 'يرصد كل التقييمات', text: 'يقدر يكتب ويعدّل أي درجة.' },
    { id: 'assigned', title: 'يرصد التقييمات المخصصة له بس', text: 'إنت بتحدد من «توزيع الرصد» جوه كل مادة هو يرصد أنهي كويزات وتكليفات.' },
    { id: 'none', title: 'مشاهدة بس', text: 'يشوف الدرجات من غير ما يعدّل.' },
  ];
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        {grades.map((g) => (
          <button
            type="button"
            key={g.id}
            onClick={() => onChange({ ...value, grades: g.id })}
            className={cx(
              'flex w-full items-start gap-3 rounded-xl border px-4 py-3 text-right transition-colors',
              value.grades === g.id ? 'border-brand-500 bg-brand-50/60' : 'border-slate-200 hover:border-slate-300',
            )}
          >
            {value.grades === g.id ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-brand-600" /> : <Circle className="mt-0.5 size-5 shrink-0 text-slate-300" />}
            <span>
              <span className="block text-sm font-semibold text-slate-800">{g.title}</span>
              <span className="block text-xs text-slate-500">{g.text}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="space-y-2 rounded-xl border border-slate-200 px-4 py-3">
        <label className="flex cursor-pointer items-center gap-3 text-sm">
          <input type="checkbox" className="size-4 accent-brand-600" checked={value.roster} onChange={(e) => onChange({ ...value, roster: e.target.checked })} />
          <span>
            <span className="font-semibold text-slate-800">يضيف ويعدّل ويحذف طلاب</span>
          </span>
        </label>
        <label className="flex cursor-pointer items-center gap-3 text-sm">
          <input type="checkbox" className="size-4 accent-brand-600" checked={value.settings} onChange={(e) => onChange({ ...value, settings: e.target.checked })} />
          <span className="font-semibold text-slate-800">
            {scopeType === 'year' ? 'يعدّل إعدادات المواد ونظام الدرجات، ويضيف مواد ويعدّل البرامج' : 'يعدّل إعدادات المادة ونظام الدرجات'}
          </span>
        </label>
      </div>
    </div>
  );
}

function InviteDialog({ open, onClose, onInvite, scopeType }: { open: boolean; onClose: () => void; onInvite: (name: string, perms: MemberPerms) => Promise<void>; scopeType: ShareScopeType }) {
  const [name, setName] = useState('');
  const [perms, setPerms] = useState<MemberPerms>({ grades: 'all', roster: false, settings: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setName('');
      setError(null);
      setPerms({ grades: 'all', roster: false, settings: false });
    }
  }, [open]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="إضافة شخص للمشاركة"
      subtitle="هنعمل كود دعوة تبعته له"
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={!name.trim()}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onInvite(name.trim(), perms);
              } catch (e) {
                setError(cleanError(e).includes('offline') ? 'محتاج نت عشان تعمل كود دعوة' : cleanError(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            اعمل كود الدعوة
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Field label="اسمه" hint="عشان تعرفه في القائمة وفي سجل التعديلات">
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="مثلاً: م. سارة" />
        </Field>
        <div>
          <span className="mb-2 block text-sm font-semibold text-slate-700">يقدر يعمل إيه؟</span>
          <PermsForm value={perms} onChange={setPerms} scopeType={scopeType} />
        </div>
        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{error}</p>}
      </div>
    </Modal>
  );
}

function PermsDialog({ member, scopeType, onClose, onSave }: { member: Member; scopeType: ShareScopeType; onClose: () => void; onSave: (p: MemberPerms, name: string) => Promise<void> }) {
  const [perms, setPerms] = useState(member.perms);
  const [name, setName] = useState(member.name);
  return (
    <Modal
      open
      onClose={onClose}
      title={`صلاحيات ${member.name}`}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button variant="primary" onClick={() => void onSave(perms, name.trim() || member.name)}>
            حفظ
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Field label="الاسم">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <PermsForm value={perms} onChange={setPerms} scopeType={scopeType} />
      </div>
    </Modal>
  );
}

function CodeDialog({ data, onClose }: { data: { name: string; code: string } | null; onClose: () => void }) {
  const toast = useToast();
  if (!data) return null;
  return (
    <Modal
      open
      onClose={onClose}
      title={`كود الدعوة لـ ${data.name}`}
      subtitle="ابعت الكود ده له (واتساب أو إيميل)"
      footer={
        <>
          <Button onClick={onClose}>تمام</Button>
          <Button
            variant="primary"
            icon={<Copy className="size-4" />}
            onClick={async () => {
              await navigator.clipboard.writeText(data.code);
              toast('اتنسخ الكود');
            }}
          >
            نسخ الكود
          </Button>
        </>
      }
    >
      <div dir="ltr" className="selectable break-all rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-700">
        {data.code}
      </div>
      <ol className="mt-4 list-inside list-decimal space-y-1 text-sm text-slate-600">
        <li>زميلك يفتح البرنامج على جهازه</li>
        <li>يدوس «انضمام لمشاركة» ويلصق الكود</li>
        <li>البيانات بتنزل عنده، ومن بعدها أي تعديل بيتزامن بينكم</li>
      </ol>
      <p className="mt-3 flex items-center gap-2 text-xs text-slate-500">
        <ShieldCheck className="size-4 text-emerald-600" />
        الكود بيشتغل مرة واحدة بس، على جهاز واحد.
      </p>
    </Modal>
  );
}

function ReceivedShare({ share }: { share: ShareInfo }) {
  const confirm = useConfirm();
  const toast = useToast();
  const owner = share.members.find((m) => m.owner);
  const me = share.members.find((m) => m.id === share.memberId);
  const ended = share.status === 'revoked' || share.status === 'deleted';

  const leave = async (deleteData: boolean) => {
    try {
      await call('leaveShare', share.id, deleteData);
      toast(deleteData ? 'اتمسحت البيانات من الجهاز' : 'البيانات بقت نسخة مستقلة على جهازك');
    } catch (e) {
      toast(cleanError(e), 'error');
    }
  };

  return (
    <Card className="p-5">
      <div className="flex items-start gap-4">
        <div className="flex size-10 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
          <Crown className="size-5" />
        </div>
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <h3 className="font-display font-semibold text-slate-900">
              {share.scopeType === 'year' ? 'سنة' : 'مادة'} متشاركة معاك من {owner?.name ?? 'زميل'}
            </h3>
            <ShareStatusBadge share={share} />
          </div>
          <p className="mt-1 text-sm text-slate-600">صلاحياتك: {me ? permsSummary(me.perms) : '—'}</p>
          <p className="mt-0.5 text-xs text-slate-500">آخر مزامنة {timeAgo(share.lastSyncAt)}{share.pending ? ` · ${share.pending} تعديل مستني يتبعت` : ''}</p>
          {ended ? (
            <div className="mt-4 rounded-xl bg-rose-50 p-4">
              <p className="text-sm font-medium text-rose-800">
                {share.status === 'revoked' ? 'صاحب المشاركة لغى صلاحيتك.' : 'صاحب المشاركة قفلها.'} النسخة اللي عندك متاحة للقراية بس دلوقتي.
              </p>
              <div className="mt-3 flex gap-2">
                <Button size="sm" onClick={() => void leave(false)}>
                  احتفظ بيها كنسخة مستقلة
                </Button>
                <Button size="sm" variant="danger" onClick={() => void leave(true)}>
                  امسحها من الجهاز
                </Button>
              </div>
            </div>
          ) : (
            <Button
              className="mt-4"
              size="sm"
              variant="ghost"
              icon={<LogOut className="size-4" />}
              onClick={async () => {
                const keep = await confirm({
                  title: 'الخروج من المشاركة؟',
                  text: 'تحب تحتفظ بنسخة من البيانات على جهازك؟ (هتبقى نسخة مستقلة ومش هتتزامن)',
                  confirm: 'أيوه، احتفظ بنسخة',
                  cancel: 'لأ',
                });
                const sure = await confirm({
                  title: keep ? 'خروج مع الاحتفاظ بنسخة' : 'خروج ومسح البيانات من الجهاز',
                  text: 'متأكد؟',
                  confirm: 'خروج',
                  danger: !keep,
                });
                if (sure) await leave(!keep);
              }}
            >
              خروج من المشاركة
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}
