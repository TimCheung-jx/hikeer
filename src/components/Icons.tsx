/**
 * 统一矢量图标系统
 * ================
 *
 * 取代散落在各处的 Unicode 符号（⌕ ▸ ✓ ⛔ ▣ ⚠ ← ↗），
 * 统一 20×20 网格、1.75px 描边与圆润端帽，让按钮、标签与导航在任意操作系统下
 * 拥有完全一致的视觉精度与呼吸感。
 */

interface IconProps {
  className?: string;
  strokeWidth?: number;
}

const base = (className?: string) => `shrink-0 ${className ?? "size-4"}`;

export function SearchIcon({ className, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <circle cx="9" cy="9" r="5.5" stroke="currentColor" strokeWidth={strokeWidth} />
      <path
        d="m13.2 13.2 3.8 3.8"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ArrowRightIcon({ className, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <path
        d="M4.2 10h11.6m0 0-4.4-4.4M15.8 10l-4.4 4.4"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ArrowLeftIcon({ className, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <path
        d="M15.8 10H4.2m0 0 4.4-4.4M4.2 10l4.4 4.4"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ArrowUpRightIcon({ className, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <path
        d="M6 14 14 6m0 0H7.5M14 6v6.5"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ChevronRightIcon({ className, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <path
        d="m7.5 4.8 5.2 5.2-5.2 5.2"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ChevronLeftIcon({ className, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <path
        d="m12.5 4.8-5.2 5.2 5.2 5.2"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CompassIcon({ className, strokeWidth = 1.7 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth={strokeWidth} />
      <path
        d="m13 7-1.6 4.4L7 13l1.6-4.4L13 7Z"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <circle cx="10" cy="10" r="0.9" fill="currentColor" />
    </svg>
  );
}

export function MountainIcon({ className, strokeWidth = 1.7 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <path
        d="M2.5 15.8 7.8 6l3.4 5.4 2.1-3.1 4.2 7.5H2.5Z"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <path
        d="m6.1 9.2 1.7 1.3 1.4-1.1"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CalendarIcon({ className, strokeWidth = 1.7 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <rect x="3" y="4.5" width="14" height="12.5" rx="2.2" stroke="currentColor" strokeWidth={strokeWidth} />
      <path
        d="M3 8.8h14M6.8 2.8v3M13.2 2.8v3"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
    </svg>
  );
}

export function FilterSlidersIcon({ className, strokeWidth = 1.7 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <path
        d="M3.5 6h9m3 0h1M3.5 10h3m3 0h7M3.5 14h7m3 0h3"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
      <circle cx="14" cy="6" r="1.5" stroke="currentColor" strokeWidth={strokeWidth} />
      <circle cx="8" cy="10" r="1.5" stroke="currentColor" strokeWidth={strokeWidth} />
      <circle cx="12" cy="14" r="1.5" stroke="currentColor" strokeWidth={strokeWidth} />
    </svg>
  );
}

export function MapIcon({ className, strokeWidth = 1.7 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <path
        d="M3 5.2 7.5 3.5l5 2L17 3.8v11l-4.5 1.7-5-2L3 16.2v-11Z"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <path d="M7.5 3.5v11M12.5 5.5v11" stroke="currentColor" strokeWidth={strokeWidth} />
    </svg>
  );
}

export function CameraIcon({ className, strokeWidth = 1.7 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <rect x="2.8" y="4.5" width="14.4" height="11.5" rx="2.2" stroke="currentColor" strokeWidth={strokeWidth} />
      <circle cx="7.4" cy="8.6" r="1.3" stroke="currentColor" strokeWidth={strokeWidth} />
      <path
        d="m3.5 14.5 3.8-3.8 2.8 2.7 2.1-2.1 4.3 3.2"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function DownloadIcon({ className, strokeWidth = 1.7 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <path
        d="M10 3.5v9m0 0-3.3-3.3M10 12.5l3.3-3.3M4 15.5h12"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PrinterIcon({ className, strokeWidth = 1.7 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <path
        d="M6 7V3.8h8V7M6 14H4.5A1.5 1.5 0 0 1 3 12.5v-3A2.5 2.5 0 0 1 5.5 7h9A2.5 2.5 0 0 1 17 9.5v3a1.5 1.5 0 0 1-1.5 1.5H14"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="6" y="11.5" width="8" height="5" rx="1" stroke="currentColor" strokeWidth={strokeWidth} />
    </svg>
  );
}

export function CompareIcon({ className, strokeWidth = 1.7 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <rect x="3" y="4" width="5.5" height="12" rx="1.4" stroke="currentColor" strokeWidth={strokeWidth} />
      <rect x="11.5" y="4" width="5.5" height="12" rx="1.4" stroke="currentColor" strokeWidth={strokeWidth} />
    </svg>
  );
}

export function CheckCircleIcon({ className, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth={strokeWidth} />
      <path
        d="m6.8 10.2 2.1 2.1 4.4-4.6"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ShieldIcon({ className, strokeWidth = 1.7 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <path
        d="M10 2.8 16.2 5v4.8c0 3.8-2.6 6.4-6.2 7.6-3.6-1.2-6.2-3.8-6.2-7.6V5L10 2.8Z"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <path
        d="m7.5 10.1 1.7 1.7 3.3-3.5"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AlertIcon({ className, strokeWidth = 1.7 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <path
        d="M8.7 4.1a1.5 1.5 0 0 1 2.6 0l5.4 9.7a1.5 1.5 0 0 1-1.3 2.2H4.6a1.5 1.5 0 0 1-1.3-2.2l5.4-9.7Z"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <path d="M10 8.2v3.3" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" />
      <circle cx="10" cy="13.7" r="0.85" fill="currentColor" />
    </svg>
  );
}

export function BanIcon({ className, strokeWidth = 1.7 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth={strokeWidth} />
      <path d="m5.2 5.2 9.6 9.6" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" />
    </svg>
  );
}

export function HelpCircleIcon({ className, strokeWidth = 1.7 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth={strokeWidth} strokeDasharray="2.5 2" />
      <path
        d="M8.1 7.9a2 2 0 0 1 3.8.7c0 1.3-1.9 1.6-1.9 2.9"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
      <circle cx="10" cy="14" r="0.85" fill="currentColor" />
    </svg>
  );
}

export function CloseIcon({ className, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <path
        d="m5.5 5.5 9 9m0-9-9 9"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
    </svg>
  );
}

export function CheckIcon({ className, strokeWidth = 2 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <path
        d="m4.8 10.4 3.4 3.4 7-7.4"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function VerifiedBadgeIcon({ className, strokeWidth = 1.7 }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={base(className)}>
      <path
        d="m10 2.5 2 1.4 2.4-.2.8 2.3 2 1.4-1 2.2 1 2.2-2 1.4-.8 2.3-2.4-.2-2 1.4-2-1.4-2.4.2-.8-2.3-2-1.4 1-2.2-1-2.2 2-1.4.8-2.3 2.4.2 2-1.4Z"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <path
        d="m7.4 10 1.8 1.8 3.5-3.6"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** 统一状态图标：按五态 tone 渲染清晰矢量图标 */
export function VerdictIcon({
  tone,
  className = "size-4",
}: {
  tone: "ok" | "advisory" | "restricted" | "danger" | "unknown";
  className?: string;
}) {
  if (tone === "ok") return <CheckCircleIcon className={className} />;
  if (tone === "advisory") return <AlertIcon className={className} />;
  if (tone === "restricted") return <ShieldIcon className={className} />;
  if (tone === "danger") return <BanIcon className={className} />;
  return <HelpCircleIcon className={className} />;
}
