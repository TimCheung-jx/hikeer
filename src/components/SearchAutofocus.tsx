"use client";

import { useEffect, useRef } from "react";

/**
 * 桌面端自动聚焦搜索框
 * ====================
 *
 * 首屏只有一个输入框，让它直接可以打字是最短路径 —— 所以原本用的是
 * `<input autoFocus>`。但 `autoFocus` 在手机上是灾难：页面一加载就弹起软键盘，
 * 把标题和搜索框顶出屏幕，用户还没看清这是什么就得先收键盘。
 *
 * 规范（Web Interface Guidelines）把这条写在 Touch & Interaction 里：
 * autoFocus 要节制，只给桌面端、且只有一个主输入框的场景。
 *
 * 所以拆成一个极小的客户端组件：只在**精确指针**（鼠标/触控板）且
 * 宽度 ≥ 640px 时聚焦。触屏笔记本的主指针是 coarse 时不会抢焦点。
 *
 * 用 `closest("form")` 找输入框而不是传 ref：OmniSearch 仍是服务端组件，
 * 这个组件可以独立插在它内部，不用把整棵树拉进客户端边界。
 */
export function SearchAutofocus() {
  const marker = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    // 触屏设备不抢焦点：软键盘会顶飞首屏
    if (!window.matchMedia("(pointer: fine)").matches) return;
    if (!window.matchMedia("(min-width: 640px)").matches) return;
    // 用户已经点了别处（比如直接在地址栏回车），不要抢回来
    const active = document.activeElement;
    if (active && active !== document.body) return;

    marker.current
      ?.closest("form")
      ?.querySelector<HTMLInputElement>('input[name="q"]')
      ?.focus({ preventScroll: true });
  }, []);

  return <span ref={marker} hidden aria-hidden />;
}
