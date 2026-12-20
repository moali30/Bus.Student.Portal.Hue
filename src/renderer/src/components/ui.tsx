import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from 'lucide-react';

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft';

const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-brand-600 text-white hover:bg-brand-700 active:bg-brand-800 shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_1px_2px_rgb(20_31_69/0.25)]',
  secondary:
    'bg-white text-slate-700 border border-line hover:bg-slate-50 hover:border-slate-300 active:bg-slate-100 shadow-[0_1px_2px_rgb(16_24_40/0.04)]',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
  danger: 'bg-rose-600 text-white hover:bg-rose-700 shadow-[inset_0_1px_0_rgb(255_255_255/0.14)]',
  soft: 'bg-brand-50 text-brand-700 hover:bg-brand-100',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  loading,
  icon,
  className,
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon?: ReactNode;
}) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-[10px] font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap',
        size === 'sm' && 'h-8 px-3 text-xs',
        size === 'md' && 'h-10 px-4 text-sm',
        size === 'lg' && 'h-12 px-6 text-base',
        VARIANTS[variant],
        className,
      )}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      {...rest}
      title={label}
      aria-label={label}
      className={cx(
        'inline-flex items-center justify-center rounded-[10px] text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors disabled:opacity-40',
        !/(^|\s)size-/.test(className ?? '') && 'size-8',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx('rounded-2xl border border-line bg-white shadow-[0_1px_2px_rgb(16_24_40/0.04),0_4px_16px_-8px_rgb(20_31_69/0.08)]', className)}>{children}</div>;
}

export function Field({ label, hint, error, children, className }: { label: string; hint?: ReactNode; error?: string | null; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="mb-1.5 block text-sm font-semibold text-slate-700">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-xs font-medium text-rose-600">{error}</span> : hint ? <span className="mt-1 block text-xs text-slate-500">{hint}</span> : null}
    </label>
  );
}

export const inputClass =
  'h-10 w-full rounded-[10px] border border-line bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 shadow-[0_1px_2px_rgb(16_24_40/0.04)] focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/12 disabled:bg-slate-50 disabled:text-slate-500';

/** لو الاستخدام حدد عرض (w-44 مثلاً) نشيل w-full عشان ميتعارضوش */
function fieldClass(className?: string): string {
  const custom = /(^|\s)(w-|min-w-|max-w-|flex-1)/.test(className ?? '');
  return cx(custom ? inputClass.replace(' w-full', '') : inputClass, className);
}

export function Input({ className, ...rest }: ComponentProps<'input'>) {
  return <input {...rest} className={fieldClass(className)} />;
}

export function Select({ className, children, ...rest }: ComponentProps<'select'>) {
  return (
    <select {...rest} className={fieldClass(cx('pl-8', className))}>
      {children}
    </select>
  );
}

export function Toggle({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: ReactNode }) {
  return (
    <label className={cx('inline-flex items-center gap-3', disabled ? 'opacity-50' : 'cursor-pointer')}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx('relative h-6 w-11 shrink-0 rounded-full transition-colors', checked ? 'bg-brand-600' : 'bg-slate-300')}
      >
        <span className={cx('absolute top-1 size-4 rounded-full bg-white shadow transition-all', checked ? 'right-6' : 'right-1')} />
      </button>
      {label && <span className="text-sm font-medium text-slate-700">{label}</span>}
    </label>
  );
}

const BADGE: Record<string, string> = {
  slate: 'bg-slate-100 text-slate-600 ring-slate-200/70',
  brand: 'bg-brand-50 text-brand-700 ring-brand-100',
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-100',
  amber: 'bg-amber-50 text-amber-800 ring-amber-100',
  red: 'bg-rose-50 text-rose-700 ring-rose-100',
  sky: 'bg-sky-50 text-sky-700 ring-sky-100',
  gold: 'bg-gold-50 text-gold-700 ring-gold-100',
};

export function Badge({ color = 'slate', children, className, icon }: { color?: keyof typeof BADGE; children: ReactNode; className?: string; icon?: ReactNode }) {
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset', BADGE[color], className)}>
      {icon}
      {children}
    </span>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('size-5 animate-spin text-brand-600', className)} />;
}

export function Loading({ text = 'جاري التحميل...' }: { text?: string }) {
  return (
    <div className="flex h-64 items-center justify-center gap-3 text-slate-500">
      <Spinner />
      <span className="text-sm font-medium">{text}</span>
    </div>
  );
}

export function EmptyState({ icon, title, text, action }: { icon: ReactNode; title: string; text?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center animate-fade-in">
      <div className="relative mb-5 flex size-16 items-center justify-center rounded-2xl bg-gradient-to-b from-brand-50 to-brand-100/60 text-brand-600 ring-1 ring-brand-100">
        {icon}
        <span className="absolute -left-1 -top-1 size-2.5 rotate-45 rounded-[2px] bg-gold-400" />
      </div>
      <h3 className="font-display text-lg font-semibold text-slate-900">{title}</h3>
      {text && <p className="mt-1.5 max-w-md text-sm leading-relaxed text-slate-500">{text}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = 'max-w-lg',
  dismissable = true,
}: {
  dismissable?: boolean;
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
}) {
  useEffect(() => {
    if (!open || !dismissable) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, dismissable]);
  const downOnBackdrop = useRef(false);
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-night-950/45 p-6 backdrop-blur-[3px] animate-fade-in"
      onMouseDown={(e) => (downOnBackdrop.current = e.target === e.currentTarget)}
      onClick={(e) => {
        // يقفل بس لو الضغطة بدأت وخلصت برا الصندوق (مش سحب من جوا خانة)
        if (dismissable && downOnBackdrop.current && e.target === e.currentTarget) onClose();
        downOnBackdrop.current = false;
      }}
    >
      <div className={cx('flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl animate-pop', width)}>
        <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
          </div>
          {dismissable && (
            <IconButton label="إغلاق" onClick={onClose}>
              <X className="size-5" />
            </IconButton>
          )}
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 border-t border-line bg-canvas/70 px-6 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export interface TabDef {
  id: string;
  label: string;
  icon?: ReactNode;
  hidden?: boolean;
}

export function Tabs({ tabs, value, onChange, flush }: { tabs: TabDef[]; value: string; onChange: (id: string) => void; flush?: boolean }) {
  return (
    <div className={cx('no-scrollbar flex gap-1 overflow-x-auto overflow-y-hidden no-print', !flush && 'border-b border-line')}>
      {tabs
        .filter((t) => !t.hidden)
        .map((t) => (
          <button
            key={t.id}
            onClick={() => onChange(t.id)}
            className={cx(
              '-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-[2.5px] px-3 pb-3 pt-2 text-sm font-semibold transition-colors',
              value === t.id ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800',
            )}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
    </div>
  );
}

export function Stat({ label, value, hint, tone = 'slate', icon }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'slate' | 'green' | 'red' | 'amber' | 'brand'; icon?: ReactNode }) {
  const tones = {
    slate: 'text-slate-900',
    green: 'text-emerald-600',
    red: 'text-rose-600',
    amber: 'text-amber-600',
    brand: 'text-brand-700',
  };
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
        <span>{label}</span>
        {icon && <span className="text-slate-400">{icon}</span>}
      </div>
      <div className={cx('num font-display mt-1.5 text-[26px] font-semibold leading-tight', tones[tone])}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}
    </Card>
  );
}

export function ProgressBar({ value, className, tone = 'brand' }: { value: number; className?: string; tone?: 'brand' | 'green' | 'amber' }) {
  const tones = { brand: 'bg-brand-600', green: 'bg-emerald-500', amber: 'bg-amber-500' };
  return (
    <div className={cx('h-1.5 w-full overflow-hidden rounded-full bg-slate-100', className)}>
      <div className={cx('h-full rounded-full transition-all', tones[tone])} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

// ───────────────────────── هيدر الصفحة ─────────────────────────

export interface Crumb {
  label: string;
  to?: string;
}

/**
 * شريط أبيض في أول الصفحة: مسار التنقل والعنوان والأزرار،
 * وتحتهم مؤشرات أو تبويبات (لو اتبعتت tabs بتلزق في أسفل الشريط).
 */
export function PageHeader({
  crumbs,
  eyebrow,
  title,
  badges,
  meta,
  actions,
  children,
  tabs,
  inner = 'mx-auto max-w-6xl px-8',
}: {
  crumbs?: ReactNode;
  eyebrow?: ReactNode;
  title: ReactNode;
  badges?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  tabs?: ReactNode;
  inner?: string;
}) {
  return (
    <header className="page-band border-b border-line no-print">
      <div className={cx(inner, 'pt-6', !tabs && 'pb-6')}>
        {crumbs && <div className="mb-2 flex items-center gap-1 text-[13px] text-slate-500">{crumbs}</div>}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            {eyebrow && <div className="mb-1 text-[13px] font-semibold text-brand-600">{eyebrow}</div>}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <h1 className="font-display text-[26px] font-semibold leading-tight text-slate-900">{title}</h1>
              {badges}
            </div>
            {meta && <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-500">{meta}</div>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
        {children && <div className="mt-5">{children}</div>}
        {tabs && <div className="mt-4">{tabs}</div>}
      </div>
    </header>
  );
}

/** مؤشر رقمي صغير جوه الهيدر */
export function Kpi({
  label,
  value,
  sub,
  icon,
  tone = 'brand',
  progress,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon?: ReactNode;
  tone?: 'brand' | 'green' | 'amber' | 'red' | 'slate' | 'gold';
  progress?: number;
}) {
  const tones = {
    brand: 'bg-brand-50 text-brand-600 ring-brand-100',
    green: 'bg-emerald-50 text-emerald-600 ring-emerald-100',
    amber: 'bg-amber-50 text-amber-600 ring-amber-100',
    red: 'bg-rose-50 text-rose-600 ring-rose-100',
    slate: 'bg-slate-100 text-slate-600 ring-slate-200',
    gold: 'bg-gold-50 text-gold-600 ring-gold-100',
  };
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-xl border border-line bg-white/80 px-4 py-3">
      {icon && <div className={cx('flex size-10 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset', tones[tone])}>{icon}</div>}
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs font-semibold text-slate-500">{label}</div>
        <div className="flex items-baseline gap-1.5">
          <span className="num font-display text-xl font-semibold text-slate-900">{value}</span>
          {sub && <span className="truncate text-xs text-slate-500">{sub}</span>}
        </div>
        {progress !== undefined && <ProgressBar value={progress} className="mt-1.5" tone={progress >= 100 ? 'green' : 'brand'} />}
      </div>
    </div>
  );
}

// ───────────────────────── التنبيهات ─────────────────────────

type ToastKind = 'success' | 'error' | 'info' | 'warning';
interface ToastItem {
  id: number;
  kind: ToastKind;
  text: string;
}

const ToastCtx = createContext<(text: string, kind?: ToastKind) => void>(() => {});

export function useToast() {
  return useContext(ToastCtx);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const push = useCallback((text: string, kind: ToastKind = 'success') => {
    const id = nextId.current++;
    setItems((l) => [...l.slice(-3), { id, kind, text }]);
    setTimeout(() => setItems((l) => l.filter((t) => t.id !== id)), kind === 'error' ? 6000 : 3500);
  }, []);
  const icons = {
    success: <CheckCircle2 className="size-5 text-emerald-500" />,
    error: <XCircle className="size-5 text-rose-500" />,
    info: <Info className="size-5 text-sky-500" />,
    warning: <AlertTriangle className="size-5 text-amber-500" />,
  };
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-6 left-6 z-[60] flex flex-col gap-2 no-print">
        {items.map((t) => (
          <div key={t.id} className="pointer-events-auto flex max-w-sm items-center gap-3 rounded-xl border border-line bg-white px-4 py-3 shadow-[0_12px_32px_-12px_rgb(20_31_69/0.35)] animate-pop">
            {icons[t.kind]}
            <span className="text-sm font-medium text-slate-800">{t.text}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ───────────────────────── التأكيد ─────────────────────────

interface ConfirmOpts {
  title: string;
  text?: ReactNode;
  confirm?: string;
  cancel?: string;
  danger?: boolean;
}

const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false);

export function useConfirm() {
  return useContext(ConfirmCtx);
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const ask = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setState({ ...o, resolve })), []);
  const close = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  return (
    <ConfirmCtx.Provider value={ask}>
      {children}
      <Modal
        open={!!state}
        onClose={() => close(false)}
        title={state?.title ?? ''}
        width="max-w-md"
        footer={
          <>
            <Button onClick={() => close(false)}>{state?.cancel ?? 'إلغاء'}</Button>
            <Button variant={state?.danger ? 'danger' : 'primary'} onClick={() => close(true)} autoFocus>
              {state?.confirm ?? 'تأكيد'}
            </Button>
          </>
        }
      >
        <div className="text-sm leading-relaxed text-slate-600">{state?.text}</div>
      </Modal>
    </ConfirmCtx.Provider>
  );
}
