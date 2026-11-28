/**
 * PWA manifest（按语言生成）
 * ==========================
 *
 * 浏览器把「添加到主屏幕」的名称、启动项文案都从这份 JSON 读，所以它也得
 * 跟着语言走 —— 英文用户装出来的 App 不该叫「徒步路线决策引擎」。
 *
 * 为什么不是 `app/manifest.ts`：那份是静态的、拿不到 URL 段，只能写死一种语言。
 * 所以放到 `[locale]` 下做 Route Handler，由 `layout.tsx` 的 metadata 按当前
 * 语言指到对应的 `/zh/manifest.webmanifest`、`/en/manifest.webmanifest`。
 *
 * 中间件把 `.webmanifest` 当静态文件放行（见 `src/middleware.ts` 的 PUBLIC_FILE），
 * 所以带前缀的这条路径不会被重写，能直接到达这里。
 *
 * ── 为什么没有 service worker ──
 *
 * 故意不做离线缓存。这是个安全相关的工具：准入状态会变（临时闭园、暴雪封路），
 * 用户看到的必须是刚取回来的数据。离线缓存会让人在山上打开一个显示
 * 「可以进入」的旧页面 —— 而那天可能正好封了。宁可打不开，也不给过期判定。
 */

import { palette } from "@/lib/palette";
import { copy } from "@/i18n/copy";
import { DEFAULT_LOCALE, LOCALES, HTML_LANG, type Locale } from "@/i18n/config";

const COPY = copy({
  zh: {
    name: "hikeer · 徒步路线决策引擎",
    description: "热门徒步路线的准入判定、地形剖面与全链路溯源",
    routes: "路线库",
    routesDesc: "浏览全部路线",
    plan: "全年规划",
    planDesc: "按月份看哪些线能走",
  },
  en: {
    name: "hikeer · Hiking route decision engine",
    description: "Permit rules, terrain profiles and full sourcing for popular hiking routes",
    routes: "Routes",
    routesDesc: "Browse every route",
    plan: "Year planner",
    planDesc: "See which routes are walkable month by month",
  },
});

export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ locale: string }> },
) {
  const { locale: raw } = await params;
  const locale: Locale = LOCALES.includes(raw as Locale) ? (raw as Locale) : DEFAULT_LOCALE;
  const t = COPY[locale];

  const manifest = {
    name: t.name,
    short_name: "hikeer",
    description: t.description,
    start_url: locale === DEFAULT_LOCALE ? "/" : `/${locale}`,
    scope: "/",
    display: "standalone",
    orientation: "portrait-primary",
    // 启动画面 / 浏览器 UI 的主色。和 layout.tsx 的 themeColor 同源，别各写各的
    background_color: palette.paper,
    theme_color: palette.paper,
    lang: HTML_LANG[locale],
    categories: ["travel", "health", "utilities"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // maskable 必须单独提供：Android 会把它裁成圆形，图形得留出安全区
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png", purpose: "any" },
    ],
    shortcuts: [
      { name: t.routes, url: "/?browse=1", description: t.routesDesc },
      { name: t.plan, url: "/plan", description: t.planDesc },
    ],
  };

  return new Response(JSON.stringify(manifest), {
    headers: {
      "content-type": "application/manifest+json; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
}
