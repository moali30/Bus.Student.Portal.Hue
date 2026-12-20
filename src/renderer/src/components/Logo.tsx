import { useId } from 'react';

/** شعار «مَرصد»: قبة مرصد فيها أعمدة درجات، ونجمة ذهبية في السما */
export function LogoMark({ size = 40, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox="16 16 480 480" width={size} height={size} className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}bg`} x1="0" y1="0" x2="0.35" y2="1">
          <stop offset="0" stopColor="#1B2F6B" />
          <stop offset="1" stopColor="#0A1330" />
        </linearGradient>
        <radialGradient id={`${id}glow`} cx="0.5" cy="0.72" r="0.55">
          <stop offset="0" stopColor="#3B6BF5" stopOpacity="0.45" />
          <stop offset="1" stopColor="#3B6BF5" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}gold`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFE08A" />
          <stop offset="1" stopColor="#F5B53D" />
        </linearGradient>
      </defs>
      <rect x="16" y="16" width="480" height="480" rx="112" fill={`url(#${id}bg)`} />
      <rect x="16" y="16" width="480" height="480" rx="112" fill={`url(#${id}glow)`} />
      <g fill="#fff" opacity="0.5">
        <circle cx="118" cy="128" r="5" />
        <circle cx="178" cy="84" r="3.5" />
        <circle cx="300" cy="104" r="4" />
        <circle cx="86" cy="208" r="3" />
        <circle cx="430" cy="236" r="3.5" />
      </g>
      <path d="M98 356 A158 158 0 0 1 414 356" fill="none" stroke="#fff" strokeWidth="32" strokeLinecap="round" />
      <path d="M72 396 H440" stroke="#fff" strokeWidth="32" strokeLinecap="round" />
      <rect x="180" y="296" width="40" height="60" rx="11" fill="#8FB0FF" />
      <rect x="236" y="268" width="40" height="88" rx="11" fill="#8FB0FF" />
      <rect x="292" y="240" width="40" height="116" rx="11" fill="#fff" />
      <path
        d="M390 56 C397 104 406 113 454 120 C406 127 397 136 390 184 C383 136 374 127 326 120 C374 113 383 104 390 56 Z"
        fill={`url(#${id}gold)`}
      />
    </svg>
  );
}

export const APP_NAME = 'مَرصد';
