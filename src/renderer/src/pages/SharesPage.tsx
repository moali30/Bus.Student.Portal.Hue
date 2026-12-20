import { useState } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, BookOpen, CalendarRange, Clock, KeyRound, Lock, RefreshCw, Share2, UploadCloud, Users } from 'lucide-react';
import type { ShareInfo } from '@shared/types';
import { call, timeAgo, useLive } from '../lib/api';
import { useApp } from '../lib/app-state';
import { Badge, Button, Card, EmptyState, Loading } from '../components/ui';
import { ShareStatusBadge } from '../components/ShareManager';
import { JoinDialog } from '../components/JoinDialog';

export function SharesPage() {
  const shares = useLive(() => call('listShares'), [], (ev) => ev.shares);
  const { sync, syncNow } = useApp();
  const [joining, setJoining] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const list = shares.data ?? [];
  const owned = list.filter((s) => s.role === 'owner');
  const received = list.filter((s) => s.role === 'member');

  return (
    <div className="mx-auto max-w-5xl px-8 py-8 animate-fade-in">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">المشاركة</h1>
          <p className="mt-1 text-sm text-slate-500">كل السنين والمواد اللي بترصدها مع حد تاني</p>
        </div>
        <div className="flex gap-2">
          {list.length > 0 && (
            <Button
              icon={<RefreshCw className={syncing ? 'size-4 animate-spin' : 'size-4'} />}
              disabled={syncing}
              onClick={async () => {
                setSyncing(true);
                try {
                  await syncNow();
                } finally {
                  setSyncing(false);
                }
              }}
            >
              زامن دلوقتي
            </Button>
          )}
          <Button variant="primary" icon={<KeyRound className="size-4" />} onClick={() => setJoining(true)}>
            انضم بكود دعوة
          </Button>
        </div>
      </div>

      {shares.loading && !shares.data ? (
        <Loading />
      ) : list.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Share2 className="size-8" />}
            title="مفيش مشاركات لسه"
            text="عشان ترصد مع زميل: افتح السنة أو المادة ← تبويب «المشاركة» ← ابدأ مشاركة وضيفه. هيوصلك كود تبعتهوله، وهو يدخله هنا من «انضم بكود دعوة»."
          />
        </Card>
      ) : (
        <div className="space-y-8">
          {sync.pending > 0 && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
              <UploadCloud className="size-4 shrink-0" />
              فيه <span className="num font-bold">{sync.pending}</span> تعديل محفوظين على الجهاز ومستنيين النت عشان يتبعتوا.
            </div>
          )}
          {owned.length > 0 && (
            <Section title="أنا اللي مشاركها" count={owned.length}>
              {owned.map((s) => (
                <ShareRow key={s.id} share={s} />
              ))}
            </Section>
          )}
          {received.length > 0 && (
            <Section title="متشاركة معايا" count={received.length}>
              {received.map((s) => (
                <ShareRow key={s.id} share={s} />
              ))}
            </Section>
          )}
        </div>
      )}

      <Card className="mt-8 p-6">
        <h3 className="font-bold text-slate-800">إزاي المشاركة بتشتغل؟</h3>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          <Step n={1} title="ابدأ المشاركة" text="من تبويب «المشاركة» في السنة أو المادة. حدد كل واحد يقدر يرصد إيه: كل الدرجات، أو التقييمات المتوزعة عليه بس." />
          <Step n={2} title="ابعت الكود" text="كل شخص بياخد كود خاص بيه يتستخدم مرة واحدة. ابعتهوله واتساب أو إيميل، وهو يدخله في «انضم بكود دعوة»." />
          <Step n={3} title="ارصدوا عادي" text="كل جهاز شايل نسخة كاملة ويشتغل من غير نت. أول ما النت يرجع التعديلات بتتجمع، ولو اتنين عدلوا نفس الخانة الأحدث هو اللي بيفضل، والسجل بيحتفظ بالاتنين." />
        </div>
        <p className="mt-4 flex items-center gap-2 text-xs text-slate-500">
          <Lock className="size-3.5" />
          البيانات متشفرة من جهازك لجهاز زميلك، وسيرفر المزامنة مش بيشوف غير بيانات متشفرة.
        </p>
      </Card>

      <JoinDialog open={joining} onClose={() => setJoining(false)} />
    </div>
  );
}

function Section({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-500">
        {title}
        <span className="num rounded-full bg-slate-200/70 px-2 text-xs text-slate-600">{count}</span>
      </h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function ShareRow({ share }: { share: ShareInfo }) {
  const isYear = share.scopeType === 'year';
  const active = share.members.filter((m) => !m.owner && !m.revoked);
  const owner = share.members.find((m) => m.owner);
  const to = isYear ? `/years/${share.scopeId}` : `/courses/${share.scopeId}`;
  const gone = share.status === 'revoked' || share.status === 'deleted';
  return (
    <Link to={to} state={{ yearId: share.yearId }} className="group block">
      <Card className="flex items-center gap-4 p-4 transition-all group-hover:border-brand-200 group-hover:shadow-md">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
          {isYear ? <CalendarRange className="size-5" /> : <BookOpen className="size-5" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate font-bold text-slate-900">{share.title || (isYear ? 'سنة دراسية' : 'مادة')}</span>
            <Badge>{isYear ? 'سنة كاملة' : 'مادة'}</Badge>
            <ShareStatusBadge share={share} />
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
            {share.role === 'owner' ? (
              <span className="flex items-center gap-1">
                <Users className="size-3.5" />
                {active.length ? active.map((m) => m.name).join('، ') : 'محدش انضم لسه'}
              </span>
            ) : (
              <span className="flex items-center gap-1">
                <Users className="size-3.5" />
                من {owner?.name || 'صاحب البيانات'}
              </span>
            )}
            <span className="flex items-center gap-1">
              <Clock className="size-3.5" />
              {share.lastSyncAt ? `آخر مزامنة ${timeAgo(share.lastSyncAt)}` : 'لسه متزامنتش'}
            </span>
            {share.pending > 0 && !gone && (
              <span className="flex items-center gap-1 text-amber-700">
                <UploadCloud className="size-3.5" />
                <span className="num">{share.pending}</span> مستني يتبعت
              </span>
            )}
            {share.error && share.status === 'error' && <span className="text-rose-600">{share.error}</span>}
          </div>
        </div>
        <ArrowLeft className="size-4 shrink-0 text-slate-300 transition-transform group-hover:-translate-x-1 group-hover:text-brand-500" />
      </Card>
    </Link>
  );
}

function Step({ n, title, text }: { n: number; title: string; text: string }) {
  return (
    <div className="rounded-xl bg-slate-50 p-4">
      <div className="flex items-center gap-2">
        <span className="num flex size-6 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">{n}</span>
        <span className="font-semibold text-slate-800">{title}</span>
      </div>
      <p className="mt-2 text-sm leading-relaxed text-slate-600">{text}</p>
    </div>
  );
}
