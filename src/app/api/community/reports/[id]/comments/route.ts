/**
 * 发表评论
 * ========
 *
 * `POST { body }` → 单层回复，锚在报告上（不做楼中楼）。
 *
 * 两条规矩：
 *   ① **能看见这条报告，才能评论它。** 否则会出现"给一条自己看不到的
 *      禁入线报告留言"这种事。
 *   ② 命中审核规则的评论**直接拒收**并说明原因，而不是静默隐藏 ——
 *      评论很短，让用户改一句的成本远低于让他以为自己发出去了。
 */

import { NextResponse } from "next/server";

import { getRouteById } from "@/lib/db";
import { jsonError, requireAuthor } from "@/lib/community/api";
import { requestLocale, validationMessage } from "@/lib/community/messages";
import { addComment, getReport } from "@/lib/community/db";
import { screenContent } from "@/lib/community/moderation";
import { canView } from "@/lib/community/policy";
import { CommentInputSchema } from "@/lib/community/schema";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireAuthor();
  if (!auth.ok) return auth.res;

  const { id } = await ctx.params;
  const report = getReport(id);
  if (!report) return jsonError({ key: "reportNotFound" }, 404);

  if (!canView(report.visibility, report, auth.author.id, report.status)) {
    return jsonError({ key: "reportForbidden" }, 403);
  }

  let payload: { body?: unknown };
  try {
    payload = await req.json();
  } catch {
    return jsonError({ key: "badRequest" }, 400);
  }

  const parsed = CommentInputSchema.safeParse({
    reportId: id,
    body: typeof payload.body === "string" ? payload.body : "",
  });
  if (!parsed.success) {
    return jsonError(validationMessage(await requestLocale(), parsed.error.issues[0]?.message), 400);
  }

  const route = getRouteById(report.routeId);
  const verdict = screenContent(parsed.data.body, route?.name ?? "", route?.permit.status ?? null);
  if (verdict.flagged) {
    return jsonError(
      { key: "commentBlocked", vars: { hits: verdict.hits.join("; ") } },
      422,
    );
  }

  const comment = addComment(id, parsed.data, auth.author);
  return NextResponse.json({ ok: true, comment });
}
