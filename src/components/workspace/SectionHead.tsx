import type { ReactNode } from "react";

/**
 * 右栏小节标题与图标系统 v3
 * =========================
 *
 * 每个工作台分区拥有一枚柔和底色徽标（图标 + 精炼半粗标题 + 右对齐元信息），
 * 让长工作台在快速滚动时拥有极高的视觉识别度与专业工具质感。
 */

export type PaneIconName =
  | "numbers"
  | "calendar"
  | "route"
  | "weather"
  | "permit"
  | "access"
  | "gear"
  | "community"
  | "sources"
  | "photos";

const ICONS: Record<PaneIconName, ReactNode> = {
  numbers: <path d="M3 17.2 7.8 10.2l3.4 4.8L15 6.8l3 5.8" />,
  calendar: (
    <>
      <rect x="3" y="5" width="15" height="13.2" rx="2.2" />
      <path d="M3 9.4h15M7.2 3v3.4M13.8 3v3.4" />
    </>
  ),
  route: (
    <>
      <path d="M3.5 16.5c3 0 3.2-4 6-4s2.8 4.5 6 4.5" />
      <circle cx="3.5" cy="16.5" r="1.5" />
      <circle cx="16.5" cy="17" r="1.5" />
    </>
  ),
  weather: (
    <>
      <circle cx="8" cy="8" r="2.6" />
      <path d="M8 3.2V1.8M8 14.2v-1.4M3.2 8H1.8M3.9 3.9 2.9 2.9M12.1 3.9l1-1" />
      <path d="M10.5 16.2h5.3a2.6 2.6 0 0 0 .2-5.2 3.4 3.4 0 0 0-6.4-.9" />
    </>
  ),
  permit: (
    <>
      <path d="M10.5 2.8 17 5v5.4c0 4-2.8 6.6-6.5 7.8-3.7-1.2-6.5-3.8-6.5-7.8V5l6.5-2.2Z" />
      <path d="m7.8 10.2 2 2 3.2-3.4" />
    </>
  ),
  access: (
    <>
      <path d="M10.5 18s-6-5.2-6-9.2a6 6 0 1 1 12 0c0 4-6 9.2-6 9.2Z" />
      <circle cx="10.5" cy="8.6" r="2.1" />
    </>
  ),
  gear: (
    <>
      <path d="M6 7V5.5A2.5 2.5 0 0 1 8.5 3h4A2.5 2.5 0 0 1 15 5.5V7" />
      <rect x="4" y="7" width="13" height="10.5" rx="2.2" />
      <path d="M4 11.5h13M8.5 14.5h4" />
    </>
  ),
  community: (
    <path d="M4 4.5h13a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H9.5L5 18v-3.5H4A1.5 1.5 0 0 1 2.5 13V6A1.5 1.5 0 0 1 4 4.5Z" />
  ),
  sources: (
    <>
      <path d="M10.5 2.6l2 1.5 2.5-.2.8 2.4 2 1.5-1 2.3 1 2.3-2 1.5-.8 2.4-2.5-.2-2 1.5-2-1.5-2.5.2-.8-2.4-2-1.5 1-2.3-1-2.3 2-1.5.8-2.4 2.5.2 2-1.5Z" />
      <path d="m7.8 10.4 1.9 1.9 3.2-3.5" />
    </>
  ),
  photos: (
    <>
      <rect x="3" y="4" width="15" height="13" rx="2.2" />
      <circle cx="7.5" cy="8.5" r="1.4" />
      <path d="m4 15.5 4-4 3 3 2-2 4 3.5" />
    </>
  ),
};

const ICON_ACCENT: Record<PaneIconName, string> = {
  numbers: "bg-brand-soft text-brand",
  calendar: "bg-sage-soft text-ok-ink",
  route: "bg-brand-soft text-brand",
  weather: "bg-warn-soft text-warn-ink",
  permit: "bg-blaze-soft text-blaze-ink",
  access: "bg-paper-deep text-ink-soft",
  gear: "bg-sage-soft text-ok-ink",
  community: "bg-brand-soft text-brand",
  sources: "bg-paper-deep text-ink-soft",
  photos: "bg-blaze-soft text-blaze-ink",
};

export function PaneIcon({
  name,
  className = "h-4 w-4",
}: {
  name: PaneIconName;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 21 21"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {ICONS[name]}
    </svg>
  );
}

export function SectionHead({
  icon,
  title,
  meta,
  action,
}: {
  icon: PaneIconName;
  title: string;
  meta?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-2.5 gap-y-1">
      <span
        className={`inline-flex size-7 items-center justify-center rounded-md ${ICON_ACCENT[icon]}`}
        aria-hidden
      >
        <PaneIcon name={icon} className="size-4" />
      </span>
      <h2 className="text-sub font-semibold tracking-tight text-ink">{title}</h2>
      {(meta || action) && (
        <div className="ml-auto flex items-center gap-2 text-ann text-ink-faint">
          {meta}
          {action}
        </div>
      )}
    </div>
  );
}
