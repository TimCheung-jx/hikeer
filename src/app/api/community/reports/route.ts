/**
 * 提交实测报告
 * ============
 *
 * `POST multipart/form-data`
 *   routeId, startDate, endDate, entryOutcome, visibility, body
 *   distanceActualKm?, maxAltitudeActualM?, crowdObserved?
 *   photos[]  ← 0..9 张
 *
 * 一次请求同时落报告与照片。**刻意不做"先建报告再补图"** ——
 * 那样中途失败会留下一条没有照片的半成品，而用户以为自己传完了。
 *
 * 顺序上有一处是刻意的：**所有照片先剥离完元数据，再写库**。
 * 任何一张剥离失败就整单拒绝，不会出现"图进去了但 GPS 还在"的中间态。
 */

import { NextResponse } from "next/server";

import { getRouteById } from "@/lib/db";
import { jsonError, requireAuthor } from "@/lib/community/api";
import { addReport, reportsInLastDay, UPLOADS_DIR, type NewPhotoInput } from "@/lib/community/db";
import { screenContent } from "@/lib/community/moderation";
import { stripMetadata } from "@/lib/community/photos";
import { message, requestLocale, validationMessage } from "@/lib/community/messages";
import { clampVisibility, policyFor } from "@/lib/community/policy";
import { LIMITS, ReportInputSchema } from "@/lib/community/schema";

export const dynamic = "force-dynamic";

/** 空字符串 → null。"没填"和"填了 0"必须可区分。 */
function optionalNumber(form: FormData, key: string): number | null {
  const raw = String(form.get(key) ?? "").trim();
  if (raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function optionalText(form: FormData, key: string): string | null {
  const raw = String(form.get(key) ?? "").trim();
  return raw === "" ? null : raw;
}

export async function POST(req: Request) {
  const locale = await requestLocale();
  const auth = await requireAuthor();
  if (!auth.ok) return auth.res;

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return jsonError({ key: "badRequestMultipart" }, 400);
  }

  const routeId = String(form.get("routeId") ?? "").trim();
  const route = getRouteById(routeId);
  if (!route) return jsonError({ key: "routeNotFound", vars: { id: routeId } }, 404);

  /* ── 限流 ── */
  const recent = reportsInLastDay(auth.author.id);
  if (recent >= LIMITS.reportsPerDay) {
    return jsonError({ key: "dailyReportLimit", vars: { n: LIMITS.reportsPerDay } }, 429);
  }

  /* ── 校验 ── */
  const policy = policyFor(route.permit.status);
  const parsed = ReportInputSchema.safeParse({
    routeId,
    startDate: String(form.get("startDate") ?? ""),
    endDate: String(form.get("endDate") ?? ""),
    distanceActualKm: optionalNumber(form, "distanceActualKm"),
    maxAltitudeActualM: optionalNumber(form, "maxAltitudeActualM"),
    crowdObserved: optionalText(form, "crowdObserved"),
    entryOutcome: String(form.get("entryOutcome") ?? ""),
    body: String(form.get("body") ?? ""),
    // 前端没给就按路线档位的默认值 —— 默认值本身就是一道安全措施
    visibility: optionalText(form, "visibility") ?? policy.reportDefault,
  });
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return jsonError(validationMessage(locale, first?.message), 400, {
      field: first?.path.join("."),
    });
  }

  /*
    可见性**按路线档位夹紧**，用户只能改得更私密。
    静默降级而不是报错：报错会让人去试"怎么绕过"，而这是不该被绕过的东西。
  */
  const visibility = clampVisibility(parsed.data.visibility, policy.reportCeiling);

  /* ── 照片：先全部剥离，再写库 ── */
  const files = form
    .getAll("photos")
    .filter((v): v is File => typeof v === "object" && v !== null && "arrayBuffer" in v)
    .filter((f) => f.size > 0);

  if (files.length > LIMITS.photosPerReport) {
    return jsonError({ key: "tooManyPhotos", vars: { n: LIMITS.photosPerReport } }, 400);
  }

  const photos: NewPhotoInput[] = [];
  for (const file of files) {
    const buf = Buffer.from(await file.arrayBuffer());
    const stripped = stripMetadata(buf, { maxBytes: LIMITS.photoBytes }, locale);
    if (!stripped.ok) {
      // 报错里带上文件名，用户才知道是哪一张被拒了
      return jsonError(
        {
          key: "photoRejected",
          vars: { name: file.name || message(locale, "photoFallbackName"), reason: stripped.reason },
        },
        400,
      );
    }
    photos.push({ buf: stripped.buf, mime: stripped.mime, strippedSegments: stripped.removed });
  }

  /* ── 审核 ── */
  const verdict = screenContent(parsed.data.body, route.name, route.permit.status);

  const report = addReport({
    ...parsed.data,
    visibility,
    authorId: auth.author.id,
    authorName: auth.author.name,
    photos,
    moderationHits: verdict.hits,
  });

  return NextResponse.json({
    ok: true,
    // 命中规则时如实告诉作者"待审"，而不是让他以为被吞了
    pendingReview: report.status === "hidden",
    visibility,
    visibilityClamped: visibility !== parsed.data.visibility,
    id: report.id,
    uploadsDir: UPLOADS_DIR.replace(process.cwd(), "."),
  });
}
