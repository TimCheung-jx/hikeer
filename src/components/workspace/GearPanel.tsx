"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { classifyGear, GEAR_LEVEL_META, type GearLevel } from "@/lib/gear";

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

const STORAGE_PREFIX = "hikeer.gear.";

interface Props {
  routeId: string;
  routeName: string;
  items: string[];
}

export function GearPanel({ routeId, routeName, items }: Props) {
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

  const copy = useCallback(async () => {
    const lines = [`${routeName} · 装备清单`, ""];
    (["safety", "recommended"] as GearLevel[]).forEach((level) => {
      if (groups[level].length === 0) return;
      lines.push(`【${GEAR_LEVEL_META[level].title}】`);
      groups[level].forEach(({ item, index }) => {
        lines.push(`${checked.has(index) ? "[x]" : "[ ]"} ${item.raw}`);
      });
      lines.push("");
    });
    lines.push(`就绪度 ${done}/${total}（${pct}%）`);

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // 剪贴板可能被权限挡住，退回让用户自己选
      window.prompt("复制下面这份清单：", lines.join("\n"));
    }
  }, [routeName, groups, checked, done, total, pct]);

  return (
    <div className="rounded-lg border border-line bg-white p-3.5 shadow-[var(--shadow-card)]">
      {/* 就绪度 */}
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[13px] text-ink-soft">
              装备就绪度{" "}
              <span className="font-mono text-[16px] font-bold tabular-nums text-ink">
                {done}/{total}
              </span>
              <span className="ml-1 font-mono text-[12px] tabular-nums text-ink-faint">
                ({pct}%)
              </span>
            </span>
            <span
              className={`font-mono text-[11.5px] tabular-nums ${
                safetyDone === safetyTotal ? "text-ok" : "text-warn"
              }`}
              title="核心安全装备的完成情况 —— 它比总数更重要"
            >
              安全项 {safetyDone}/{safetyTotal}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line-soft">
            <div
              className={`h-full rounded-full transition-all ${
                safetyDone === safetyTotal ? "bg-ok" : "bg-warn"
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={copy}
            className="rounded-md border border-line px-2.5 py-1.5 text-[12px] font-medium text-ink-soft transition hover:border-brand/40 hover:text-brand"
          >
            {copied ? "✓ 已复制" : "复制清单"}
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
              className="text-[11.5px] text-ink-faint transition hover:text-ink"
            >
              重置
            </button>
          )}
        </div>
      </div>

      {/* 两栏分类 */}
      <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
        {(["safety", "recommended"] as GearLevel[]).map((level) => {
          const list = groups[level];
          if (list.length === 0) return null;
          const meta = GEAR_LEVEL_META[level];
          return (
            <div key={level}>
              <div className="mb-1.5 flex items-baseline gap-2 border-b border-line-soft pb-1">
                <span
                  className={`text-[12px] font-bold ${
                    level === "safety" ? "text-danger" : "text-ink-soft"
                  }`}
                >
                  {meta.title}
                </span>
                <span className="text-[10.5px] text-ink-faint">
                  {meta.hint} · {list.length} 项
                </span>
              </div>
              <ul className="space-y-0.5">
                {list.map(({ item, index }) => {
                  const on = checked.has(index);
                  return (
                    <li key={item.raw}>
                      <label className="flex cursor-pointer items-start gap-2 rounded px-1 py-1 transition hover:bg-paper">
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() => toggle(index)}
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer accent-[#059669]"
                        />
                        <span className="min-w-0">
                          <span
                            className={`text-[12.5px] transition ${
                              on ? "text-ink-faint line-through" : "text-ink"
                            }`}
                          >
                            {item.label}
                          </span>
                          {item.note && (
                            <span className="ml-1 text-[11px] leading-snug text-ink-faint">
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

      <p className="mt-2.5 border-t border-line-soft pt-2 text-[11px] leading-relaxed text-ink-faint">
        分类是我们按通用经验分的，<b className="font-medium text-ink-soft">不是官方要求</b>。
        勾选只存在你这台设备上，按路线分别记录。
      </p>
    </div>
  );
}
