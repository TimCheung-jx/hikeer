/**
 * 交流层视图：鉴权 + 组装给界面的数据
 * ==================================
 *
 * ⚠ **鉴权全部在这一层做完。** 客户端组件拿到的每一个字段都是
 * "这个访客有权看到的东西"，它不做任何过滤判断。
 *
 * 理由很直接：一旦把"哪些能看"的判断放进客户端，那个判断就成了摆设 ——
 * 禁用 JS、或直接调接口都能绕过。所以 `canView` 在这里被调用，
 * 到了 `CommunitySection` 那边就只剩渲染。
 */

import type { Route } from "@/lib/schema";
import type { Locale } from "@/i18n/config";
import { listComments, listReports } from "./db";
import type { CommunityDTO, DiffItemDTO, ReportDTO } from "./dto";
import { communityEnabled, currentAuthor } from "./identity";
import { canView, effectivePhotoVisibility, policyFor } from "./policy";
import { reconcile } from "./reconcile";

export type { CommunityDTO, CommentDTO, DiffItemDTO, PhotoDTO, ReportDTO } from "./dto";

/**
 * 组装一条路线的交流层视图。
 *
 * `route` 必须由调用方传入（而不是按 id 再查一次）——
 * 对账要用它、可见性档位要用它，多查一次就多一处可能不一致的来源。
 */
export async function buildCommunityView(route: Route, locale: Locale = "zh"): Promise<CommunityDTO> {
  const policy = policyFor(route.permit.status, locale);
  const enabled = communityEnabled();
  const viewer = await currentAuthor();
  const viewerId = viewer?.id ?? null;

  const base: CommunityDTO = {
    enabled,
    viewer,
    tier: policy.tier,
    reason: policy.reason,
    reportDefault: policy.reportDefault,
    reportCeiling: policy.reportCeiling,
    reports: [],
    hiddenFromViewer: 0,
  };

  const all = listReports(route.id);
  if (all.length === 0) return base;

  const readable = all.filter((r) => canView(r.visibility, r, viewerId, r.status));
  base.hiddenFromViewer = all.length - readable.length;

  base.reports = readable.map((r) => {
    /*
      照片可见性由 policy 的档位表推导（唯一一处实现），
      再套 canView 做最终鉴权。两道都过才把照片交给客户端。
    */
    const photoVis = effectivePhotoVisibility(r.visibility, route.permit.status);
    const photos = r.photos
      .filter((p) => canView(photoVis, r, viewerId, r.status))
      .map((p) => ({ id: p.id, mime: p.mime, bytes: p.bytes }));

    // 评论跟随报告本身的可见性：能看报告，就能看它的回复
    const comments = listComments(r.id)
      .filter((c) => canView(r.visibility, c, viewerId, c.status))
      .map((c) => ({
        id: c.id,
        authorName: c.authorName,
        body: c.body,
        createdAt: c.createdAt,
        isMine: c.authorId === viewerId,
      }));

    const rec = reconcile(route, r, locale);

    return {
      id: r.id,
      authorName: r.authorName,
      isMine: r.authorId === viewerId,
      startDate: r.startDate,
      endDate: r.endDate,
      daysActual: r.daysActual,
      distanceActualKm: r.distanceActualKm,
      maxAltitudeActualM: r.maxAltitudeActualM,
      crowdObserved: r.crowdObserved,
      entryOutcome: r.entryOutcome,
      body: r.body,
      visibility: r.visibility,
      pendingReview: r.status === "hidden",
      photos,
      // 有图但看不到的张数 —— 界面上要说出来，不能让人以为作者没发图
      photosHidden: r.photos.length - photos.length,
      comments,
      diffs: rec.items,
      triggersReview: rec.triggersReview,
      hasConflict: rec.hasConflict,
    };
  });

  return base;
}
