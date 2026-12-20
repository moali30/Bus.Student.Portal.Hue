import { useEffect, useState, type ReactNode } from 'react';
import {
  ArchiveRestore,
  CheckCircle2,
  CloudCog,
  Download,
  FolderOpen,
  HardDriveDownload,
  ImageIcon,
  Laptop,
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import { DEFAULT_RELAY_URL } from '@shared/config';
import type { BackupInfo } from '@shared/api';
import type { Settings } from '@shared/types';
import { call, cleanError, fmtDate } from '../lib/api';
import { useApp } from '../lib/app-state';
import { Badge, Button, Card, Field, Input, Loading, PageHeader, ProgressBar, Select, useConfirm, useToast } from '../components/ui';
import { APP_NAME, LogoMark } from '../components/Logo';

export function SettingsPage() {
  const { settings, info } = useApp();
  if (!settings || !info) return <Loading />;
  return (
    <div className="min-h-full animate-fade-in">
      <PageHeader
        inner="mx-auto max-w-4xl px-8"
        title="الإعدادات"
        meta={
          <span className="flex items-center gap-2">
            <LogoMark size={18} />
            {APP_NAME} · الإصدار <span className="num font-semibold text-slate-700" dir="ltr">{info.version}</span>
          </span>
        }
      />
      <div className="mx-auto max-w-4xl space-y-6 px-8 py-7">
        <DeviceSection settings={settings} />
        <PrintSection settings={settings} />
        <BackupSection />
        <SyncSection settings={settings} />
        <UpdateSection />
      </div>
    </div>
  );
}

function Section({ icon, title, text, children }: { icon: ReactNode; title: string; text?: ReactNode; children: ReactNode }) {
  return (
    <Card className="p-6">
      <div className="mb-5 flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-100">{icon}</div>
        <div>
          <h2 className="font-display text-[17px] font-semibold text-slate-900">{title}</h2>
          {text && <p className="mt-0.5 text-sm text-slate-500">{text}</p>}
        </div>
      </div>
      {children}
    </Card>
  );
}

/** نموذج صغير بيحفظ مجموعة إعدادات مع بعض */
function useDraft<K extends keyof Settings>(settings: Settings, keys: K[]) {
  const pick = () => Object.fromEntries(keys.map((k) => [k, settings[k]])) as Pick<Settings, K>;
  const [draft, setDraft] = useState(pick);
  const key = JSON.stringify(pick());
  useEffect(() => setDraft(pick()), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(draft) !== key;
  return { draft, setDraft, dirty, reset: () => setDraft(pick()) };
}

function SaveBar({ dirty, onSave, onReset }: { dirty: boolean; onSave: () => Promise<void>; onReset: () => void }) {
  const [busy, setBusy] = useState(false);
  if (!dirty) return null;
  return (
    <div className="mt-5 flex gap-2">
      <Button
        variant="primary"
        loading={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await onSave();
          } finally {
            setBusy(false);
          }
        }}
      >
        حفظ
      </Button>
      <Button onClick={onReset}>تراجع</Button>
    </div>
  );
}

function DeviceSection({ settings }: { settings: Settings }) {
  const { saveSettings } = useApp();
  const toast = useToast();
  const { draft, setDraft, dirty, reset } = useDraft(settings, ['deviceName']);
  return (
    <Section icon={<Laptop className="size-5" />} title="الجهاز ده" text="الاسم بيظهر لزمايلك في المشاركة وفي سجل التعديلات (مين عدل إيه).">
      <Field label="اسمك / اسم الجهاز" className="max-w-md">
        <Input value={draft.deviceName} onChange={(e) => setDraft({ deviceName: e.target.value })} placeholder="مثلاً: د. أحمد" />
      </Field>
      <SaveBar
        dirty={dirty && !!draft.deviceName.trim()}
        onReset={reset}
        onSave={async () => {
          await saveSettings({ deviceName: draft.deviceName.trim() });
          toast('اتحفظ الاسم');
        }}
      />
    </Section>
  );
}

function PrintSection({ settings }: { settings: Settings }) {
  const { saveSettings } = useApp();
  const toast = useToast();
  const { draft, setDraft, dirty, reset } = useDraft(settings, [
    'printUniversity',
    'printUniversityAr',
    'printFaculty',
    'printFacultyAr',
    'printCommittee',
    'printLogo',
    'printLanguage',
  ]);
  const set = (patch: Partial<typeof draft>) => setDraft({ ...draft, ...patch });
  const pickLogo = async (file: File | undefined) => {
    if (!file) return;
    try {
      set({ printLogo: await imageToDataUrl(file, 320) });
    } catch {
      toast('مقدرتش أقرا الصورة دي، جرّب PNG أو JPG', 'error');
    }
  };
  return (
    <Section icon={<Printer className="size-5" />} title="رأس الكشف" text="بيانات جهتك اللي بتتطبع فوق كشف الدرجات. سيب أي خانة فاضية لو مش محتاجها.">
      <div className="mb-5 flex items-center gap-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-4">
        <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white">
          {draft.printLogo ? (
            <img src={draft.printLogo} alt="" className="max-h-full max-w-full object-contain p-1.5" />
          ) : (
            <ImageIcon className="size-7 text-slate-300" />
          )}
        </div>
        <div className="flex-1">
          <div className="text-sm font-semibold text-slate-800">شعار الجهة</div>
          <p className="mt-0.5 text-xs text-slate-500">صورة PNG أو JPG، ويُفضّل تكون بخلفية شفافة. هتظهر في ركن الكشف.</p>
          <div className="mt-2.5 flex gap-2">
            <label className="inline-flex">
              <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" onChange={(e) => { void pickLogo(e.target.files?.[0]); e.target.value = ''; }} />
              <span className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50">
                <Upload className="size-4" /> {draft.printLogo ? 'تغيير الصورة' : 'اختار صورة'}
              </span>
            </label>
            {draft.printLogo && (
              <Button size="sm" variant="ghost" onClick={() => set({ printLogo: '' })}>
                شيل الشعار
              </Button>
            )}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field label="اسم الجهة / الجامعة (عربي)">
          <Input value={draft.printUniversityAr} onChange={(e) => set({ printUniversityAr: e.target.value })} placeholder="مثلاً: جامعة ..." />
        </Field>
        <Field label="اسم الجهة / الجامعة (إنجليزي)">
          <Input dir="ltr" value={draft.printUniversity} onChange={(e) => set({ printUniversity: e.target.value })} placeholder="e.g. ... University" />
        </Field>
        <Field label="الكلية / القسم (عربي)">
          <Input value={draft.printFacultyAr} onChange={(e) => set({ printFacultyAr: e.target.value })} />
        </Field>
        <Field label="الكلية / القسم (إنجليزي)">
          <Input dir="ltr" value={draft.printFaculty} onChange={(e) => set({ printFaculty: e.target.value })} />
        </Field>
        <Field label="الجهة المعتمِدة (سطر ثالث + خانة التوقيع)">
          <Input value={draft.printCommittee} onChange={(e) => set({ printCommittee: e.target.value })} placeholder="مثلاً: لجنة الكنترول" />
        </Field>
        <Field label="لغة الكشف الافتراضية">
          <Select value={draft.printLanguage} onChange={(e) => set({ printLanguage: e.target.value as 'en' | 'ar' })}>
            <option value="ar">عربي</option>
            <option value="en">إنجليزي</option>
          </Select>
        </Field>
      </div>
      <SaveBar
        dirty={dirty}
        onReset={reset}
        onSave={async () => {
          await saveSettings(draft);
          toast('اتحفظت بيانات الكشف');
        }}
      />
    </Section>
  );
}

/** بيصغّر الصورة لحد أقصى (بكسل) ويرجعها data URL عشان تتخزن في الإعدادات */
function imageToDataUrl(file: File, max: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const w = img.naturalWidth || max;
      const h = img.naturalHeight || max;
      const k = Math.min(1, max / Math.max(w, h));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w * k));
      canvas.height = Math.max(1, Math.round(h * k));
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('canvas'));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('image'));
    };
    img.src = url;
  });
}

function fmtSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function BackupSection() {
  const toast = useToast();
  const confirm = useConfirm();
  const [list, setList] = useState<BackupInfo[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = () => void call('listBackups').then(setList);
  useEffect(load, []);

  const restore = async (path?: string) => {
    setBusy(path ?? 'file');
    try {
      await call('restoreBackup', path);
    } catch (e) {
      toast(cleanError(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Section
      icon={<HardDriveDownload className="size-5" />}
      title="النسخ الاحتياطي"
      text="البرنامج بياخد نسخة تلقائي كل يوم ويحتفظ بآخر 15 نسخة. وتقدر تاخد نسخة في ملف تحطه على فلاشة أو درايف."
    >
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          icon={<Download className="size-4" />}
          loading={busy === 'export'}
          onClick={async () => {
            setBusy('export');
            try {
              const p = await call('exportBackup');
              if (p) {
                toast('اتحفظت النسخة الاحتياطية');
                void call('showInFolder', p);
              }
            } catch (e) {
              toast(cleanError(e), 'error');
            } finally {
              setBusy(null);
            }
          }}
        >
          حفظ نسخة احتياطية في ملف
        </Button>
        <Button icon={<ArchiveRestore className="size-4" />} loading={busy === 'file'} onClick={() => void restore()}>
          استرجاع من ملف
        </Button>
        <Button variant="ghost" icon={<FolderOpen className="size-4" />} onClick={() => void call('openBackupsFolder')}>
          فتح فولدر النسخ
        </Button>
      </div>

      <div className="mt-5">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-600">النسخ التلقائية</h3>
          <button className="text-xs text-slate-400 hover:text-slate-600" onClick={load}>
            تحديث
          </button>
        </div>
        {!list ? (
          <p className="text-sm text-slate-400">...</p>
        ) : list.length === 0 ? (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-500">لسه مفيش نسخ. أول نسخة بتتاخد بعد ما البرنامج يفتح بشوية.</p>
        ) : (
          <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-100">
            {list.slice(0, 8).map((b) => (
              <div key={b.path} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <span className="flex-1 text-slate-700">{fmtDate(b.at)}</span>
                <span className="num text-xs text-slate-400" dir="ltr">
                  {fmtSize(b.size)}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<RotateCcw className="size-3.5" />}
                  loading={busy === b.path}
                  onClick={async () => {
                    const ok = await confirm({
                      title: 'ترجع للنسخة دي؟',
                      text: `البيانات الحالية هتتبدل بنسخة ${fmtDate(b.at)}. هناخد نسخة من الحالي الأول عشان تقدر ترجعله.`,
                      confirm: 'استرجاع',
                    });
                    if (ok) await restore(b.path);
                  }}
                >
                  استرجاع
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>
    </Section>
  );
}

function SyncSection({ settings }: { settings: Settings }) {
  const { saveSettings, sync } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const { draft, setDraft, dirty, reset } = useDraft(settings, ['relayUrl']);
  const [health, setHealth] = useState<'idle' | 'checking' | 'ok' | 'fail'>('idle');
  const check = async () => {
    setHealth('checking');
    try {
      setHealth((await call('relayHealth')) ? 'ok' : 'fail');
    } catch {
      setHealth('fail');
    }
  };
  const valid = /^https?:\/\/[^\s/]+/.test(draft.relayUrl.trim());

  return (
    <Section
      icon={<CloudCog className="size-5" />}
      title="سيرفر المزامنة"
      text="السيرفر اللي التعديلات بتعدي عليه بين الأجهزة المتشاركة. البيانات بتوصله متشفرة."
    >
      <div className="flex flex-wrap items-end gap-3">
        <Field label="عنوان السيرفر" className="min-w-[320px] flex-1">
          <Input dir="ltr" value={draft.relayUrl} onChange={(e) => setDraft({ relayUrl: e.target.value })} />
        </Field>
        <Button icon={<RefreshCw className={health === 'checking' ? 'size-4 animate-spin' : 'size-4'} />} onClick={() => void check()}>
          اختبار الاتصال
        </Button>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        {health === 'ok' && (
          <Badge color="green" icon={<CheckCircle2 className="size-3" />}>
            السيرفر شغال
          </Badge>
        )}
        {health === 'fail' && (
          <Badge color="red" icon={<XCircle className="size-3" />}>
            مش قادر أوصل للسيرفر (اتأكد من النت)
          </Badge>
        )}
        {settings.relayUrl !== DEFAULT_RELAY_URL && (
          <button
            className="text-xs font-semibold text-brand-700 hover:underline"
            onClick={async () => {
              await saveSettings({ relayUrl: DEFAULT_RELAY_URL });
              toast('رجع للسيرفر الافتراضي');
            }}
          >
            رجوع للسيرفر الافتراضي
          </button>
        )}
      </div>
      <SaveBar
        dirty={dirty && valid}
        onReset={reset}
        onSave={async () => {
          if (sync.shares > 0) {
            const ok = await confirm({
              title: 'تغيير السيرفر؟',
              text: 'المشاركات الحالية متسجلة على السيرفر القديم، ولو غيرته هتقف لحد ما ترجعه. غيّره بس لو عارف إنت بتعمل إيه.',
              confirm: 'غيّره',
              danger: true,
            });
            if (!ok) return;
          }
          await saveSettings({ relayUrl: draft.relayUrl.trim().replace(/\/+$/, '') });
          toast('اتحفظ عنوان السيرفر');
          setHealth('idle');
        }}
      />
    </Section>
  );
}

function UpdateSection() {
  const { update, info } = useApp();
  const toast = useToast();
  const text: Record<typeof update.state, string> = {
    idle: 'البرنامج بيدور على تحديثات لوحده كل كام ساعة.',
    checking: 'بيدور على تحديث...',
    available: `فيه نسخة جديدة ${update.version ?? ''} وبتتحمل.`,
    downloading: `بيحمّل النسخة ${update.version ?? ''}...`,
    ready: `النسخة ${update.version ?? ''} جاهزة وهتتثبت لما تقفل البرنامج.`,
    none: 'إنت على آخر نسخة.',
    error: `حصلت مشكلة: ${update.message ?? ''}`,
    dev: 'التحديث التلقائي بيشتغل في النسخة المتثبتة بس.',
  };
  return (
    <Section icon={<ShieldCheck className="size-5" />} title="التحديثات" text={text[update.state]}>
      {update.state === 'downloading' && <ProgressBar value={update.percent ?? 0} className="mb-4 max-w-md" />}
      <div className="flex flex-wrap gap-2">
        {update.state === 'ready' ? (
          <Button variant="primary" onClick={() => void call('installUpdate')}>
            ثبّت التحديث دلوقتي
          </Button>
        ) : (
          <Button
            icon={<RefreshCw className={update.state === 'checking' ? 'size-4 animate-spin' : 'size-4'} />}
            disabled={update.state === 'checking' || update.state === 'downloading' || update.state === 'dev'}
            onClick={async () => {
              try {
                await call('checkForUpdates');
              } catch (e) {
                toast(cleanError(e), 'error');
              }
            }}
          >
            دوّر على تحديث
          </Button>
        )}
        {info && (
          <Button variant="ghost" icon={<FolderOpen className="size-4" />} onClick={() => void call('showInFolder', info.dataPath)}>
            مكان البيانات على الجهاز
          </Button>
        )}
      </div>
    </Section>
  );
}
