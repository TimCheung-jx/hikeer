"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { classifyGear, gearLevelMeta, type GearLevel } from "@/lib/gear";
import { copy } from "@/i18n/copy";
import { useCopy, useLocale } from "@/i18n/client";

/**
 * 装备准备度（规范 §3.6）
 * ======================
 *
 * 规范要求：两栏分类、勾选持久化、`装备就绪度: 8/11 (72%)`、一键复制到剪贴板。
 *
 * 复制这个功能看着小，但它是**从屏幕走到背包**的那一步 ——
 * 出发前最后一件事通常是发微信给同行的人、或者对着手机装包，
 * 能一键复制一份纯文本清单，比在界面上打勾有用得多。
 *
 * ⚠ 复制出去的是**带分类的纯文本**，不含任何链接与标记：
 * 粘到微信里要能直接读，而不是一坨 HTML。
 */

const COPY = copy({
  zh: {
    listTitle: "{name} · 装备清单",
    listGroup: "【{title}】",
    listReadiness: "就绪度 {done}/{total}（{pct}%）",
    promptCopy: "复制下面这份清单：",

    noneChecked: "还没有勾选装备",
    allPacked: "已备齐",
    deviceNote: "勾选只存在这台设备上，按路线分别记录",
    safetyTitle: "核心安全装备的完成情况 —— 它比总数更重要",
    safetyProgress: "安全项 {done}/{total}",

    copyList: "复制清单",
    copied: "✓ 已复制",
    reset: "重置",

    itemsSuffix: "{n} 项",
    ringTitle: "已备齐 {done} / {total} 项",

    footnoteA: "分类是我们按通用经验分的，",
    footnoteB: "不是官方要求",
    footnoteC: "。勾选只存在你这台设备上，按路线分别记录。",
  },
  en: {
    listTitle: "{name} · Gear checklist",
    listGroup: "[{title}]",
    listReadiness: "Readiness {done}/{total} ({pct}%)",
    promptCopy: "Copy this checklist:",

    noneChecked: "Nothing checked off yet",
    allPacked: "Packed",
    deviceNote: "Checkmarks live only on this device, per route",
    safetyTitle: "Core safety gear progress — it matters more than the total",
    safetyProgress: "Safety {done}/{total}",

    copyList: "Copy list",
    copied: "✓ Copied",
    reset: "Reset",

    itemsSuffix: "{n} items",
    ringTitle: "{done} / {total} packed",

    footnoteA: "The categories are our own general-practice grouping — ",
    footnoteB: "not an official requirement",
    footnoteC: ". Checkmarks live only on this device, per route.",
  },
});

const STORAGE_PREFIX = "hikeer.gear.";

interface Props {
  routeId: string;
  routeName: string;
  items: string[];
  /** 外层已经给了卡片容器时不再自带边框（右栏各块统一成一种卡） */
  bare?: boolean;
}

export function GearPanel({ routeId, routeName, items, bare = false }: Props) {
  const t = useCopy(COPY);
  const locale = useLocale();
  const key = STORAGE_PREFIX + routeId;
  const gear = useMemo(() => classifyGear(items), [items]);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw) setChecked(new Set(JSON.parse(raw) as number[]));
    } catch {
      /* 存坏了就当没勾过 */
    }
  }, [key]);

  const toggle = (i: number) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      try {
        window.localStorage.setItem(key, JSON.stringify([...next]));
      } catch {
        /* 隐私模式下写不进去，本次会话内仍然有效 */
      }
      return next;
    });
  };

  const groups = useMemo(() => {
    const out: Record<GearLevel, { item: (typeof gear)[number]; index: number }[]> = {
      safety: [],
      recommended: [],
    };
    gear.forEach((item, index) => out[item.level].push({ item, index }));
    return out;
  }, [gear]);

  const total = gear.length;
  const done = checked.size;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const safetyTotal = groups.safety.length;
  const safetyDone = groups.safety.filter(({ index }) => checked.has(index)).length;

  const copyList = useCallback(async () => {
    const lines = [t("listTitle", { name: routeName }), ""];
    (["safety", "recommended"] as GearLevel[]).forEach((level) => {
      if (groups[level].length === 0) return;
      lines.push(t("listGroup", { title: gearLevelMeta(level, locale).title }));
      groups[level].forEach(({ item, index }) => {
        lines.push(`${checked.has(index) ? "[x]" : "[ ]"} ${item.raw}`);
      });
      lines.push("");
    });
    lines.push(t("listReadiness", { done, total, pct }));

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // 剪贴板可能被权限挡住，退回让用户自己选
      window.prompt(t("promptCopy"), lines.join("\n"));
    }
  }, [t, locale, routeName, groups, checked, done, total, pct]);

  return (
    <div className={bare ? "" : "rounded-lg border border-line bg-card p-3.5 shadow-card"}>
      {/* 就绪度：进度环 + 一句话 + 复制/重置 */}
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <GearRing done={done} total={total} title={t("ringTitle", { done, total })} />

        <div className="min-w-0 flex-1">
          <div className="text-body text-ink-soft">
            {done === 0 ? (
              <b className="font-medium text-ink">{t("noneChecked")}</b>
            ) : (
              <>
                {t("allPacked")}{" "}
                <span className="font-mono text-body font-bold tabular-nums text-ink">
                  {done}/{total}
                </span>
                <span className="ml-1 font-mono text-ann tabular-nums text-ink-faint">({pct}%)</span>
              </>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-ann text-ink-faint">
            <span>{t("deviceNote")}</span>
            <span
              className={`font-mono tabular-nums ${
                safetyDone === safetyTotal ? "text-ok-ink" : "text-warn-ink"
              }`}
              title={t("safetyTitle")}
            >
              {t("safetyProgress", { done: safetyDone, total: safetyTotal })}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={copyList}
            className="rounded-md border border-line px-2.5 py-1.5 text-aux font-medium text-ink-soft transition hover:border-brand/40 hover:text-brand"
          >
            {copied ? t("copied") : t("copyList")}
          </button>
          {done > 0 && (
            <button
              type="button"
              onClick={() => {
                setChecked(new Set());
                try {
                  window.localStorage.removeItem(key);
                } catch {
                  /* 忽略 */
                }
              }}
              className="text-aux text-ink-faint transition hover:text-ink"
            >
              {t("reset")}
            </button>
          )}
        </div>
      </div>

      {/* 两栏分类 */}
      <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
        {(["safety", "recommended"] as GearLevel[]).map((level) => {
          const list = groups[level];
          if (list.length === 0) return null;
          const meta = gearLevelMeta(level, locale);
          return (
            <div key={level}>
              <div className="mb-1.5 flex items-baseline justify-between gap-2 border-b border-line-soft pb-1">
                <span
                  className={`text-aux font-semibold ${
                    level === "safety" ? "text-danger-ink" : "text-ink-soft"
                  }`}
                >
                  {meta.title}
                </span>
                <span className="text-ann text-ink-faint" title={meta.hint}>
                  {t("itemsSuffix", { n: list.length })}
                </span>
              </div>
              <ul className="space-y-0.5">
                {list.map(({ item, index }) => {
                  const on = checked.has(index);
                  return (
                    <li key={item.raw}>
                      <label className="flex cursor-pointer items-start gap-2 rounded-md px-1 py-1 transition hover:bg-paper">
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() => toggle(index)}
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer accent-ok"
                        />
                        <span className="min-w-0">
                          <span
                            className={`text-body transition ${
                              on ? "text-ink-faint line-through" : "text-ink"
                            }`}
                          >
                            {item.label}
                          </span>
                          {item.note && (
                            <span className="ml-1 text-ann text-ink-faint">
                              {item.note}
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>

      <p className="mt-2.5 border-t border-line-soft pt-2 text-ann text-ink-faint">
        {t("footnoteA")}
        <b className="font-medium text-ink-soft">{t("footnoteB")}</b>
        {t("footnoteC")}
      </p>
    </div>
  );
}

/**
 * 就绪度进度环
 * ============
 *
 * 换掉线性进度条的原因很实际：装备这一块的数字是 `0/6` 这种**小整数**，
 * 线性条在 0% 与 17% 之间几乎没有可读差异；环形至少让"还没开始"和"差一件"
 * 在视觉上分开，也给这块卡片一个别处没有的形状。
 */
function GearRing({ done, total, title }: { done: number; total: number; title: string }) {
  const r = 17;
  const circumference = 2 * Math.PI * r;
  const ratio = total > 0 ? done / total : 0;
  const complete = total > 0 && done === total;

  return (
    <div className="relative h-11 w-11 shrink-0" title={title}>
      <svg viewBox="0 0 42 42" className="h-11 w-11 -rotate-90" aria-hidden="true">
        <circle
          cx="21"
          cy="21"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="3.5"
          className="text-line-soft"
        />
        <circle
          cx="21"
          cy="21"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - ratio)}
          className={`transition-all duration-300 ${complete ? "text-ok-ink" : "text-warn-ink"}`}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center font-mono text-ann font-semibold tabular-nums text-ink">
        {done}/{total}
      </span>
    </div>
  );
}
