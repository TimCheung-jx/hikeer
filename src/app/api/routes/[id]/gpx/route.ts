import { cookies } from "next/headers";

import { pickCopy } from "@/i18n/copy";
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale } from "@/i18n/config";
import { getRouteById } from "@/lib/db";
import { GPX_COPY, buildGpx, canExportGpx } from "@/lib/gpx";
import { localizeRoute } from "@/lib/localize";

/**
 * 导出 GPX
 * ========
 *
 * 用户反馈里最实用的一条：山里没信号，出发前必须能把轨迹存到手机上。
 *
 * 我们把几何存成 [lat, lon]，GPX 要的是 `<trkpt lat="" lon="">`，
 * 所以这里做一次转换，并把具名点位写成 `<wpt>` —— 这样在两步路 / Gaia / OruxMaps
 * 里打开时，营地和垭口会直接显示成航点，而不只是一条线。
 *
 * ⚠ GPX 里带上 `desc` 说明几何来源。用户在野外打开这个文件时，
 * 必须能看到"这条线是实测轨迹还是点位示意" —— 在手机上看不到我们的网页。
 *
 * 组装逻辑在 `src/lib/gpx.ts`（纯函数，可测试）：分段、点位示意、说明文案
 * 三条规则都在那里，这个文件只负责读请求、取路线、拼响应。
 */

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const route = getRouteById(id);

  const cookieLocale = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(cookieLocale) ? cookieLocale : DEFAULT_LOCALE;
  const t = pickCopy(locale, GPX_COPY);

  if (!route) {
    return new Response(t("routeNotFound"), { status: 404 });
  }
  if (!canExportGpx(route.geometry)) {
    return new Response(t("noTrack", { name: route.name }), { status: 404 });
  }

  // 航点名称、路线名同样跟界面语言走 —— 英文用户导出的文件里不该出现中文地名
  const localized = localizeRoute(route, locale);
  const gpx = buildGpx({ route: localized, t });

  // 中文文件名要用 RFC 5987 编码，否则某些浏览器会存成乱码
  const filename = `${route.id}.gpx`;
  const utf8 = encodeURIComponent(`${localized.name}.gpx`);

  return new Response(gpx, {
    headers: {
      "Content-Type": "application/gpx+xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"; filename*=UTF-8''${utf8}`,
      "Cache-Control": "public, max-age=3600",
    },
  });
}
