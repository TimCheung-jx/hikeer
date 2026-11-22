/**
 * 记录一次搜索
 * ============
 *
 * 只接受 `{ q: string, hits: number }`，别的字段一律忽略 —— 想多存也存不进去。
 *
 * 为什么要单独开一个 Route Handler，而不是在结果页的服务端组件里写库：
 * 服务端组件在开发、预渲染、重试时都可能被重复执行，把写副作用放在那里
 * 会产生不可控的重复记录。这里由客户端在页面挂载后发一次，路径明确、可去重。
 */

import { recordSearch } from "@/lib/search-log";

export const runtime = "nodejs";

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return new Response(null, { status: 400 });
  }

  const o = body as { q?: unknown; hits?: unknown };
  const q = typeof o?.q === "string" ? o.q.trim() : "";
  const hits = typeof o?.hits === "number" ? o.hits : Number.NaN;

  // 上限 60 字是宽的（最长路线名 34 字），下限 1 —— 空词不记，那是用户手滑
  if (q.length === 0 || q.length > 60) return new Response(null, { status: 400 });
  if (!Number.isFinite(hits) || hits < 0 || hits > 100_000) {
    return new Response(null, { status: 400 });
  }

  recordSearch(q, hits);
  return new Response(null, { status: 204 });
}
