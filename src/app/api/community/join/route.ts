/**
 * 用邀请码换取身份
 * ================
 *
 * POST { inviteCode, name } → 种下一枚 httpOnly cookie。
 *
 * 这里**没有密码、没有找回、没有邮箱**（docs/PRD-community.md §6 的 A 档）。
 * 邀请码同时就是第一道审核：能进门的人是你认识的。
 */

import { NextResponse } from "next/server";

import { jsonError, NOT_ENABLED } from "@/lib/community/api";
import {
  AUTHOR_COOKIE,
  AUTHOR_COOKIE_OPTIONS,
  communityEnabled,
  issueToken,
  normalizeName,
  verifyInviteCode,
} from "@/lib/community/identity";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!communityEnabled()) {
    return jsonError(NOT_ENABLED, 503);
  }

  let payload: { inviteCode?: unknown; name?: unknown };
  try {
    payload = await req.json();
  } catch {
    return jsonError({ key: "badRequest" }, 400);
  }

  const name = typeof payload.name === "string" ? normalizeName(payload.name) : null;
  if (!name) return jsonError({ key: "nicknameInvalid" }, 400);

  const code = typeof payload.inviteCode === "string" ? payload.inviteCode.trim() : "";
  if (!verifyInviteCode(code)) {
    // 刻意不区分"码错"和"码空" —— 不给出任何可用于爆破的区分信息
    return jsonError({ key: "inviteInvalid" }, 403);
  }

  const { token, id } = issueToken(name);
  const res = NextResponse.json({ ok: true, author: { id, name } });
  res.cookies.set(AUTHOR_COOKIE, token, AUTHOR_COOKIE_OPTIONS);
  return res;
}

/** 退出：清掉 cookie。 */
export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(AUTHOR_COOKIE, "", { ...AUTHOR_COOKIE_OPTIONS, maxAge: 0 });
  return res;
}
