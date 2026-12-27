/**
 * 路线数据的英文覆盖层
 * ===================
 *
 * 数据源是 `data/routes/*.json`（中文），译文单独存放在
 * `data/i18n/routes/<id>.json`，运行时叠加 —— **绝不改写原数据文件**。
 *
 * 三个必须守住的规则：
 *
 * 1. **只读覆盖层**，不写回 `data/routes/`。原数据是权威源，
 *    一旦让译文混进去，中文页面就得反过来"排除英文"，越用越乱。
 * 2. **逐字段回退**。某一段没译、或中文原文改过（`source[path]` 与当前值
 *    不一致），这一段就显示中文 —— 宁可让英文读者看到一句中文，
 *    也不能给他一句过期/错位的英文。
 * 3. **英文页面显式说明这是机器翻译**（见 `components/MachineNotice.tsx`）。
 *
 * 目前只在服务端调用（页面是 Server Component）。覆盖层文件都很小
 * （单文件几十 KB），按 mtime 缓存即可，不需要预热。
 */

import fs from "node:fs";
import path from "node:path";

import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";
import { setByPath, translatableFields } from "@/lib/i18n-paths";
import type { Route } from "@/lib/schema";

const OVERLAY_DIR = path.join(process.cwd(), "data", "i18n", "routes");

type Overlay = {
  id: string;
  updatedAt?: string;
  source: Record<string, string>;
  en: Record<string, string>;
};

type CacheEntry = { mtimeMs: number; overlay: Overlay | null };

const cache = new Map<string, CacheEntry>();

function loadOverlay(id: string): Overlay | null {
  const file = path.join(OVERLAY_DIR, `${id}.json`);
  let mtimeMs: number;
  try {
    mtimeMs = fs.statSync(file).mtimeMs;
  } catch {
    return null;
  }
  const cached = cache.get(id);
  if (cached && cached.mtimeMs === mtimeMs) return cached.overlay;

  try {
    const overlay = JSON.parse(fs.readFileSync(file, "utf8")) as Overlay;
    cache.set(id, { mtimeMs, overlay });
    return overlay;
  } catch {
    /* 译文文件坏了不该让整页挂掉：当作没有译文，回退中文。 */
    cache.set(id, { mtimeMs, overlay: null });
    return null;
  }
}

/**
 * 把一条路线叠加成指定语言。
 *
 * 中文直接返回原对象（零拷贝、零开销；中文是默认语言，也是绝大多数请求）。
 */
export function localizeRoute<T extends Route>(route: T, locale: Locale): T {
  if (locale === DEFAULT_LOCALE) return route;

  const overlay = loadOverlay(route.id);
  if (!overlay) return route;

  const localized = structuredClone(route);
  let applied = 0;
  for (const { path: fieldPath, value } of translatableFields(route)) {
    const en = overlay.en[fieldPath];
    /* 原文比对：中文改过就不再用旧译文（见文件头第 2 条）。 */
    if (!en || overlay.source[fieldPath] !== value) continue;
    setByPath(localized, fieldPath, en);
    applied += 1;
  }
  /*
   * 一段都没套上时就别返回副本：`structuredClone` 出来的对象在 React 里
   * 是新引用，会让下游的 memo 全部失效（列表页 104 条会白重渲染一轮）。
   */
  return applied > 0 ? localized : route;
}

/**
 * 英文覆盖层是按路由对象缓存的。
 *
 * 页面上同一批路线会被 localize 两三次（列表 + 对比栏），每次 structuredClone
 * 106 条大约 60ms —— 全部白做。路线对象来自 db 的进程内缓存，引用稳定，
 * 所以用 WeakMap 挂在原对象上即可；db 缓存换代后对象换了，这里自然失效。
 */
const localizedMemo = new WeakMap<Route, Route>();

export function localizeRoutes<T extends Route>(routes: T[], locale: Locale): T[] {
  if (locale === DEFAULT_LOCALE) return routes;
  return routes.map((route) => {
    const memo = localizedMemo.get(route);
    if (memo) return memo as T;
    const localized = localizeRoute(route, locale);
    if (localized !== route) localizedMemo.set(route, localized);
    return localized;
  });
}

/** 供 `/en` 页面判断"是否还有中文残留"用（页头提示语据此调整措辞）。 */
export function overlayUpdatedAt(id: string): string | null {
  return loadOverlay(id)?.updatedAt ?? null;
}
