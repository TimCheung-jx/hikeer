/**
 * 交流层 API 的公共件
 *
 * 这里只放三件所有路由都要做的事：错误响应格式、取路线、鉴权。
 * 刻意不做成"框架" —— 四个路由各自的业务差异比共性大。
 *
 * ── 错误信息为什么是 async 的 ──
 *
 * 用户看到的错误文案要跟当前语言走，而语言存在请求 cookie 里。
 * `jsonError` 统一在这里读一次 `requestLocale()`，调用方继续
 * `return jsonError(...)` 即可 —— 它们本来就都在 async handler 里。
 * 文案本体在 `./messages.ts`，这里只传 key 或已翻译的字符串。
 */

import { NextResponse } from "next/server";

import { getRouteById } from "@/lib/db";
import { currentAuthor, communityEnabled, type Author } from "@/lib/community/identity";
import { messageFor, requestLocale, type MessageSpec } from "@/lib/community/messages";
import type { Route } from "@/lib/schema";

/**
 * 统一的错误响应。
 *
 * 传 `MessageSpec`（key + 占位符）时按请求语言翻译；传字符串时原样返回
 * （路由层已经带动态值的旧写法，逐步迁到 key）。
 */
export async function jsonError(
  err: string | MessageSpec,
  status: number,
  extra?: Record<string, unknown>,
): Promise<NextResponse> {
  const text = typeof err === "string" ? err : messageFor(await requestLocale(), err);
  return NextResponse.json({ ok: false, error: text, ...extra }, { status });
}

export const NOT_ENABLED: MessageSpec = { key: "notEnabled" };

/**
 * 取当前作者。
 *
 * ⚠ 未启用交流功能时返回 503 而不是 401 —— 这两件事对用户含义完全不同：
 * 前者是"这个站没开这个功能"，后者是"你没登录"。
 */
export async function requireAuthor(): Promise<
  { ok: true; author: Author } | { ok: false; res: NextResponse }
> {
  if (!communityEnabled()) {
    return { ok: false, res: await jsonError(NOT_ENABLED, 503) };
  }
  const author = await currentAuthor();
  if (!author) {
    return { ok: false, res: await jsonError({ key: "inviteRequired" }, 401) };
  }
  return { ok: true, author };
}

/** 取路线。实测**必须**挂在一条真实存在的路线上 —— 没有路线的实测不入库。 */
export async function loadRoute(
  id: string,
): Promise<{ ok: true; route: Route } | { ok: false; res: NextResponse }> {
  const route = getRouteById(id);
  if (!route) {
    return { ok: false, res: await jsonError({ key: "routeNotFound", vars: { id } }, 404) };
  }
  return { ok: true, route };
}
