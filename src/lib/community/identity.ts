/**
 * 身份：邀请码 + 昵称
 * ==================
 *
 * 选的是 docs/PRD-community.md §6 的 A 档：**不做账号系统**。
 * 一个共享邀请码进门，cookie 记一枚随机作者 id 与昵称。
 * 不做密码、不做找回、不做邮箱。
 *
 * ── 为什么用随机 id 而不是"昵称派生 id" ──
 *
 * 昵称派生（HMAC(昵称)）看着更优雅 —— 同一个人换设备也是同一个 id。
 * 但它意味着**谁先用了你的昵称，谁就是你**。在一个靠邀请码进门的小圈子里，
 * 冒名顶替的成本不该低到"打三个字"。
 * 代价是同一个人两台设备算两个作者，这个代价我们愿意付。
 *
 * ── 为什么没配邀请码就整个关闭 ──
 *
 * 失败关闭（fail closed）。这个功能在公网隧道上跑过（见
 * 「hikeer 分享到公网.command」里那句"没有任何访问控制"），
 * 默认开放发帖等于给机器人一个入口。
 * 没配 `HIKEER_INVITE_CODE` 就不允许写入 —— 而不是"配了才限制"。
 */

import crypto from "node:crypto";
import { cookies } from "next/headers";

import { LIMITS } from "./schema";

export const AUTHOR_COOKIE = "hikeer_author";

const NAME_MAX = LIMITS.nicknameChars;

export function inviteCode(): string | null {
  const raw = process.env.HIKEER_INVITE_CODE?.trim();
  return raw && raw.length >= 4 ? raw : null;
}

/** 交流功能是否开启。未配置邀请码 = 关闭。 */
export function communityEnabled(): boolean {
  return inviteCode() !== null;
}

/**
 * 邀请码比对用定长比较。
 *
 * 邀请码是小范围流通的共享口令，不是高价值机密 —— 但既然比的是密钥材料，
 * 就没有理由用会因前缀匹配长度而提前返回的 `===`。成本是一次 HMAC。
 */
export function verifyInviteCode(input: string): boolean {
  const key = inviteCode();
  if (!key || !input) return false;
  const a = crypto.createHmac("sha256", "invite").update(input).digest();
  const b = crypto.createHmac("sha256", "invite").update(key).digest();
  return crypto.timingSafeEqual(a, b);
}

export interface Author {
  id: string;
  name: string;
}

/* ────────────────────────  token  ──────────────────────── */

/**
 * cookie 值 = `<id>.<昵称base64url>.<HMAC>`。
 *
 * 用邀请码本身当 HMAC 密钥：不引入任何新的密钥管理，
 * 而邀请码本来就只在小圈子里流通。
 * 换邀请码 = 所有旧 cookie 失效，这是一个可接受的副作用（甚至是个好性质）。
 */
function sign(payload: string, key: string): string {
  return crypto.createHmac("sha256", key).update(payload).digest("base64url");
}

export function issueToken(name: string): Author & { token: string } {
  const key = inviteCode();
  // 开发者断言：API 层（join / reports / comments）都先查 communityEnabled()，
  // 走不到这里；即便走到，抛出的也是服务端错误（用户只看到 500），不是界面文案，
  // 所以用英文写，避免在英文页的日志里留下中文。
  if (!key) throw new Error("Community features are disabled (HIKEER_INVITE_CODE is missing)");

  const name64 = Buffer.from(name, "utf8").toString("base64url");
  const id = crypto.randomBytes(12).toString("base64url");
  const payload = `${id}.${name64}`;
  return { id, name, token: `${payload}.${sign(payload, key)}` };
}

export function readToken(token: string | undefined): Author | null {
  const key = inviteCode();
  if (!key || !token) return null;

  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [id, name64, mac] = parts;

  const expected = sign(`${id}.${name64}`, key);
  // 定长比较，避免用比较耗时当旁路
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  let name: string;
  try {
    name = Buffer.from(name64, "base64url").toString("utf8");
  } catch {
    return null;
  }
  if (!name || name.length > NAME_MAX) return null;

  return { id, name };
}

/* ────────────────────────  cookie 读写  ──────────────────────── */

/** 读出当前访客。未登录返回 null —— 调用方必须处理这个情况，不能假定有身份。 */
export async function currentAuthor(): Promise<Author | null> {
  const jar = await cookies();
  return readToken(jar.get(AUTHOR_COOKIE)?.value);
}

export const AUTHOR_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  maxAge: 60 * 60 * 24 * 365,
};

/** 昵称校验。与 zod 的 Nickname 同源规则，供 API 层给出更早的错误。 */
export function normalizeName(raw: string): string | null {
  const s = raw.trim();
  if (!s || s.length > NAME_MAX) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029\ufeff]/.test(s)) return null;
  return s;
}
