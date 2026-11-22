"use client";

import { useEffect, useRef } from "react";

/**
 * 搜索记录上报
 * ============
 *
 * 只在有查询词的结果页渲染。挂载后发一次，然后就没事了。
 *
 * ── 为什么用 sendBeacon ──
 *
 * 用户搜完可能立刻点某条路线走掉，`fetch` 还没发出去页面就卸载了。
 * `sendBeacon` 是浏览器保证「就算页面关了也尽量发出去」的接口，
 * 正好是这个场景该用的东西。不支持时退回 `keepalive: true` 的 fetch。
 *
 * 上报失败一律静默 —— 少一条记录不影响用户，弹个错反而更糟。
 */
export function SearchLog({ q, hits }: { q: string; hits: number }) {
  const sent = useRef<string | null>(null);

  useEffect(() => {
    const key = `${q}|${hits}`;
    if (sent.current === key) return;
    sent.current = key;

    const body = JSON.stringify({ q, hits });
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const ok = navigator.sendBeacon(
        "/api/search-log",
        new Blob([body], { type: "application/json" }),
      );
      if (ok) return;
    }
    void fetch("/api/search-log", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => {});
  }, [q, hits]);

  return null;
}
