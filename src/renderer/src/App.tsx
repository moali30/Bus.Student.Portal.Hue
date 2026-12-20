import { useState } from 'react';
import { HashRouter, NavLink, Route, Routes, useLocation } from 'react-router';
import {
  ArrowDownCircle,
  CalendarRange,
  Cloud,
  CloudOff,
  HardDrive,
  Home,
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
    { to: '/', label: 'السنوات الدراسية', icon: <Home className="size-[18px]" /> },
    { to: '/shares', label: 'المشاركة', icon: <Share2 className="size-[18px]" /> },
    { to: '/settings', label: 'الإعدادات', icon: <SettingsIcon className="size-[18px]" /> },
  ];
  return (
    <aside className="flex w-64 shrink-0 flex-col border-l border-slate-200 bg-white no-print">
      <div className="flex items-center gap-3 px-5 pb-5 pt-6">
        <div className="flex size-11 items-center justify-center rounded-xl bg-brand-600 text-[15px] font-black tracking-tight text-white shadow-md shadow-brand-600/30" dir="ltr">
          HUE
        </div>
        <div>
          <div className="text-[15px] font-bold text-slate-900">رصد الدرجات</div>
          <div className="text-xs text-slate-500">لجنة القياس والتقويم</div>
        </div>
      </div>
      <nav className="space-y-1 px-3">
        {nav.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.to === '/'}
            className={({ isActive }) =>
              cx(
                'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors',
                isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
              )
            }
          >
            {n.icon}
            {n.label}
          </NavLink>
        ))}
      </nav>
      {active.length > 0 && (
        <div className="mt-6 min-h-0 flex-1 overflow-y-auto px-3">
          <div className="px-3 pb-2 text-xs font-bold text-slate-400">السنوات الحالية</div>
          <div className="space-y-0.5">
            {active.map((y) => (
              <NavLink
                key={y.id}
                to={`/years/${y.id}`}
                className={({ isActive }) =>
                  cx(
                    'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors',
                    isActive || location.state?.yearId === y.id
                      ? 'bg-slate-100 font-semibold text-slate-900'
                      : 'text-slate-600 hover:bg-slate-50',
                  )
                }
              >
                <CalendarRange className="size-4 shrink-0 text-slate-400" />
                <span className="truncate">{y.name}</span>
                {(y.shared || y.receivedFrom) && <Share2 className="mr-auto size-3.5 shrink-0 text-brand-500" />}
              </NavLink>
            ))}
          </div>
        </div>
      )}
      <div className="mt-auto border-t border-slate-100 p-3">
        <SyncPill />
        <div className="mt-2 flex items-center gap-2 px-2 text-xs text-slate-500">
          <UserRound className="size-3.5" />
          <span className="truncate">{settings?.deviceName || '—'}</span>
        </div>
      </div>
    </aside>
  );
}

function SyncPill() {
  const { sync, syncNow } = useApp();
  const map = {
    local: { icon: <HardDrive className="size-4" />, text: 'محفوظ على الجهاز', tone: 'text-slate-600 bg-slate-50' },
    ok: { icon: <Cloud className="size-4" />, text: 'متزامن', tone: 'text-emerald-700 bg-emerald-50' },
    syncing: { icon: <Loader2 className="size-4 animate-spin" />, text: 'جاري المزامنة...', tone: 'text-brand-700 bg-brand-50' },
    offline: { icon: <CloudOff className="size-4" />, text: 'مفيش اتصال', tone: 'text-amber-700 bg-amber-50' },
    error: { icon: <TriangleAlert className="size-4" />, text: 'مشكلة في المزامنة', tone: 'text-rose-700 bg-rose-50' },
  }[sync.state];
  const detail =
    sync.state === 'local'
      ? 'مفيش مشاركات: البيانات على الجهاز ده بس'
      : sync.pending
        ? `${sync.pending} تعديل مستني يتبعت`
        : `آخر مزامنة ${timeAgo(sync.lastSyncAt)}`;
  return (
    <div className={cx('flex items-center gap-2 rounded-xl px-3 py-2', map.tone)}>
      {map.icon}
      <div className="min-w-0 flex-1">
        <div className="text-xs font-bold">{map.text}</div>
        <div className="truncate text-[11px] opacity-80">{detail}</div>
      </div>
      {sync.shares > 0 && (
        <button onClick={() => void syncNow()} title="زامن دلوقتي" className="rounded-md p-1 hover:bg-white/60">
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
    <div className="sticky top-0 z-30 flex items-center justify-center gap-3 bg-brand-600 px-4 py-2 text-sm text-white no-print">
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
      title="أهلاً بيك في برنامج رصد الدرجات"
      subtitle="خطوة واحدة قبل ما نبدأ"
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
