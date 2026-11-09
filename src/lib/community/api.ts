/**
 * 交流层 API 的公共件
 *
 * 这里只放三件所有路由都要做的事：错误响应格式、取路线、鉴权。
 * 刻意不做成"框架" —— 四个路由各自的业务差异比共性大。
 */

import { NextResponse } from "next/server";

import { getRouteById } from "@/lib/db";
import { currentAuthor, communityEnabled, type Author } from "@/lib/community/identity";
import type { Route } from "@/lib/schema";

export function jsonError(message: string, status: number, extra?: Record<string, unknown>) {
  return NextResponse.json({ ok: false, error: message, ...extra }, { status });
}

export const NOT_ENABLED =
  "交流功能未启用。在 .env.local 里配置 HIKEER_INVITE_CODE 后重启服务即可开启。";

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
    return { ok: false, res: jsonError(NOT_ENABLED, 503) };
  }
  const author = await currentAuthor();
  if (!author) {
    return { ok: false, res: jsonError("请先用邀请码进入。", 401) };
  }
  return { ok: true, author };
}

/** 取路线。实测**必须**挂在一条真实存在的路线上 —— 没有路线的实测不入库。 */
export function loadRoute(
  id: string,
): { ok: true; route: Route } | { ok: false; res: NextResponse } {
  const route = getRouteById(id);
  if (!route) return { ok: false, res: jsonError(`没有这条路线：${id}`, 404) };
  return { ok: true, route };
}
