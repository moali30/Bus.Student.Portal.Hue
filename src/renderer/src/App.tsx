import { useState } from 'react';
import { HashRouter, NavLink, Route, Routes, useLocation } from 'react-router';
import {
  ArrowDownCircle,
  CalendarRange,
  Cloud,
  CloudOff,
  HardDrive,
  LayoutDashboard,
  Loader2,
  RefreshCw,
  Settings as SettingsIcon,
  Share2,
  TriangleAlert,
  UserRound,
} from 'lucide-react';
import { AppStateProvider, useApp } from './lib/app-state';
import { call, cleanError, timeAgo, useLive } from './lib/api';
import { Button, ConfirmProvider, Field, Input, Modal, ToastProvider, cx, useToast } from './components/ui';
import { LogoMark, APP_NAME } from './components/Logo';
import { HomePage } from './pages/HomePage';
import { YearPage } from './pages/YearPage';
import { CoursePage } from './pages/CoursePage';
import { SharesPage } from './pages/SharesPage';
import { SettingsPage } from './pages/SettingsPage';

export function App() {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <AppStateProvider>
          <HashRouter>
            <Shell />
          </HashRouter>
        </AppStateProvider>
      </ConfirmProvider>
    </ToastProvider>
  );
}

function Shell() {
  const { settings } = useApp();
  return (
    <div className="flex h-full">
      <Sidebar />
      <main className="relative flex-1 overflow-y-auto">
        <UpdateBanner />
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/years/:yearId" element={<YearPage />} />
          <Route path="/courses/:courseId" element={<CoursePage />} />
          <Route path="/shares" element={<SharesPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
      </main>
      {settings && !settings.deviceName && <WelcomeDialog />}
    </div>
  );
}

function Sidebar() {
  const location = useLocation();
  const { settings } = useApp();
  const years = useLive(() => call('listYears'), [], (ev) => ev.years.length > 0 || ev.shares);
  const active = (years.data ?? []).filter((y) => !y.archived);
  const nav = [
    { to: '/', label: 'الرئيسية', icon: <LayoutDashboard className="size-[18px]" /> },
    { to: '/shares', label: 'المشاركة', icon: <Share2 className="size-[18px]" /> },
    { to: '/settings', label: 'الإعدادات', icon: <SettingsIcon className="size-[18px]" /> },
  ];
  const name = settings?.deviceName || '';
  return (
    <aside className="night-sky relative flex w-[264px] shrink-0 flex-col text-slate-300 no-print">
      <div className="stars pointer-events-none absolute inset-x-0 top-0 h-56" />
      <div className="relative flex items-center gap-3 px-5 pb-6 pt-6">
        <LogoMark size={44} className="shrink-0 drop-shadow-[0_6px_16px_rgba(61,102,240,0.45)]" />
        <div>
          <div className="font-display text-[22px] font-semibold leading-none text-white">{APP_NAME}</div>
          <div className="mt-1.5 text-xs text-slate-400">رصد الدرجات · أوفلاين ومتزامن</div>
        </div>
      </div>
      <nav className="relative space-y-1 px-3">
        {nav.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.to === '/'}
            className={({ isActive }) =>
              cx(
                'relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors',
                isActive ? 'bg-white/[0.09] text-white' : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-100',
              )
            }
          >
            {({ isActive }) => (
              <>
                {isActive && <span className="absolute inset-y-2 right-0 w-[3px] rounded-l-full bg-gold-400" />}
                <span className={isActive ? 'text-gold-300' : ''}>{n.icon}</span>
                {n.label}
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <div className="relative mt-7 flex min-h-0 flex-1 flex-col">
        <div className="flex items-center justify-between px-6 pb-2">
          <span className="text-[11px] font-bold tracking-wide text-slate-500">السنوات الحالية</span>
          {active.length > 0 && <span className="num rounded-full bg-white/[0.06] px-2 text-[11px] font-semibold text-slate-400">{active.length}</span>}
        </div>
        <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-3 [scrollbar-color:rgba(255,255,255,.15)_transparent]">
          {active.length === 0 && <div className="px-3 py-2 text-xs leading-relaxed text-slate-500">لسه مفيش سنوات. اعمل أول سنة من الرئيسية.</div>}
          {active.map((y) => (
            <NavLink
              key={y.id}
              to={`/years/${y.id}`}
              className={({ isActive }) =>
                cx(
                  'flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] transition-colors',
                  isActive || location.state?.yearId === y.id
                    ? 'bg-white/[0.07] font-semibold text-white'
                    : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-200',
                )
              }
            >
              <CalendarRange className="size-4 shrink-0 opacity-70" />
              <span className="truncate">{y.name}</span>
              {(y.shared || y.receivedFrom) && <Share2 className="mr-auto size-3.5 shrink-0 text-brand-300" />}
            </NavLink>
          ))}
        </div>
      </div>
      <div className="relative space-y-2 border-t border-white/[0.07] p-3">
        <SyncPill />
        <NavLink to="/settings" className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-white/[0.04]">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-500/25 text-xs font-bold text-brand-100 ring-1 ring-brand-400/30">
            {name ? name.replace(/^(د|م|أ)\.\s*/, '').trim().charAt(0) : <UserRound className="size-3.5" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-semibold text-slate-200">{name || '—'}</span>
            <span className="block text-[11px] text-slate-500">الجهاز ده</span>
          </span>
        </NavLink>
      </div>
    </aside>
  );
}

function SyncPill() {
  const { sync, syncNow } = useApp();
  const map = {
    local: { icon: <HardDrive className="size-4" />, text: 'محفوظ على الجهاز', dot: 'bg-slate-400' },
    ok: { icon: <Cloud className="size-4" />, text: 'متزامن', dot: 'bg-emerald-400' },
    syncing: { icon: <Loader2 className="size-4 animate-spin" />, text: 'جاري المزامنة...', dot: 'bg-brand-300' },
    offline: { icon: <CloudOff className="size-4" />, text: 'مفيش اتصال', dot: 'bg-amber-400' },
    error: { icon: <TriangleAlert className="size-4" />, text: 'مشكلة في المزامنة', dot: 'bg-rose-400' },
  }[sync.state];
  const detail =
    sync.state === 'local'
      ? 'مفيش مشاركات: البيانات هنا بس'
      : sync.pending
        ? `${sync.pending} تعديل مستني يتبعت`
        : `آخر مزامنة ${timeAgo(sync.lastSyncAt)}`;
  return (
    <div className="flex items-center gap-2.5 rounded-xl bg-white/[0.05] px-3 py-2.5 ring-1 ring-inset ring-white/[0.06]">
      <span className="relative text-slate-300">
        {map.icon}
        <span className={cx('absolute -bottom-0.5 -left-0.5 size-2 rounded-full ring-2 ring-night-900', map.dot)} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-xs font-bold text-slate-100">{map.text}</div>
        <div className="truncate text-[11px] text-slate-400">{detail}</div>
      </div>
      {sync.shares > 0 && (
        <button onClick={() => void syncNow()} title="زامن دلوقتي" className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white">
          <RefreshCw className="size-3.5" />
        </button>
      )}
    </div>
  );
}

function UpdateBanner() {
  const { update } = useApp();
  if (update.state !== 'ready') return null;
  return (
    <div className="sticky top-0 z-30 flex items-center justify-center gap-3 bg-night-900 px-4 py-2 text-sm text-white no-print">
      <span className="size-1.5 rotate-45 rounded-[1px] bg-gold-400" />
      <ArrowDownCircle className="size-4" />
      <span>نسخة جديدة من البرنامج ({update.version}) جاهزة، وهتتثبت لما تقفل البرنامج.</span>
      <button className="rounded-lg bg-white/15 px-3 py-1 font-semibold hover:bg-white/25" onClick={() => void call('installUpdate')}>
        ثبّتها دلوقتي
      </button>
    </div>
  );
}

function WelcomeDialog() {
  const { saveSettings } = useApp();
  const toast = useToast();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await saveSettings({ deviceName: name.trim() });
    } catch (e) {
      toast(cleanError(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={() => {}}
      dismissable={false}
      title={
        <span className="flex items-center gap-3">
          <LogoMark size={40} />
          <span>
            أهلاً بيك في {APP_NAME}
            <span className="block text-sm font-normal text-slate-500">رصد الدرجات على جهازك، ومشاركتها مع زمايلك لما تحب</span>
          </span>
        </span>
      }
      footer={
        <Button variant="primary" onClick={() => void save()} loading={busy} disabled={!name.trim()}>
          يلا نبدأ
        </Button>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="اسمك" hint="الاسم ده بيظهر جنب التعديلات اللي بتعملها، عشان اللي بيرصد معاك يعرف مين عدّل إيه.">
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="مثلاً: د. محمد أحمد" />
        </Field>
      </form>
    </Modal>
  );
}
