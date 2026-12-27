/**
 * 生产入口：Next + 一层页面微缓存
 * =================================
 *
 * 为什么要自己包一层，而不是 `next start`：
 *
 *   服务器实测（2026-12-10）：`/` 平均 1.46s、`/en?browse=1` 平均 5.4s，
 *   一台 2 核 2G 的机器被这些请求吃到 load 2.0、next-server 常驻 99% CPU。
 *   页面本身是**同一份内容**（106 条路线，数据一天才变一次），
 *   每个请求都重新 SSR + gzip 一遍 5MB，纯属浪费。
 *
 *   访问日志里绝大多数请求来自爬虫与扫描器，它们不需要"实时"。
 *
 * 所以这里做一层最朴素的缓存：
 *
 *   · 只缓存 GET 的 HTML（RSC 预取、API、静态资源一律直通）
 *   · 新鲜期 TTL 内直接吐内存里的字节，不碰 Next
 *   · 过期后先吐旧的（stale），后台悄悄重算 —— 用户永远不等
 *   · 同一个 key 同时只回源一次（爬虫并发打同一页不会把 CPU 打满）
 *   · 总量封顶，超了就按最早写入淘汰，不会把 1.2G 的内存吃光
 *
 * 缓存键包含语言 cookie：`/` 会按 `hikeer_locale` 改写，中英文不能混。
 */

import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { gunzipSync } from "node:zlib";

const require = createRequire(import.meta.url);
const nextRoot = path.dirname(require.resolve("next/package.json"));
const next = require(nextRoot);

/** 公网端口：Caddy 反代到这里 */
const PORT = Number(process.env.PORT || 4321);
/** Next 自己的内部端口。middleware 的 `/ → /zh` 改写会回源到它，所以不能被缓存层挡住 */
const UPSTREAM_PORT = Number(process.env.UPSTREAM_PORT || PORT + 1);

/** 新鲜期：这段时间内直接返回内存里的字节 */
const TTL_MS = Number(process.env.PAGE_CACHE_TTL_MS || 120_000);
/** 过期后还能继续吐旧内容的时间窗（同时后台重算） */
const STALE_MS = Number(process.env.PAGE_CACHE_STALE_MS || 900_000);
/** 缓存总字节上限 */
const BUDGET = Number(process.env.PAGE_CACHE_BUDGET || 96 * 1024 * 1024);
/** 单条上限：超过就不缓存（走直通，避免把大响应塞进内存） */
const MAX_ENTRY = Number(process.env.PAGE_CACHE_MAX_ENTRY || 8 * 1024 * 1024);
/** 上游超时，避免一个卡住的请求把单飞名额永久占住 */
const UPSTREAM_TIMEOUT_MS = 60_000;

const CACHEABLE_PATH = /^\/(en|zh)?\/?$/;
const BYPASS_PREFIX = [
  "/_next/",
  "/api/",
  "/_visit/",
  "/icon",
  "/apple-icon",
  "/icons/",
  "/manifest.webmanifest",
  "/robots.txt",
  "/sitemap",
  "/logo.png",
  "/favicon",
];

/** key -> { body, headers, status, storedAt, bytes } */
const cache = new Map();
let cacheBytes = 0;
/** key -> Promise，保证同 key 只回源一次 */
const inflight = new Map();

function isCacheable(req) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  // RSC 预取与客户端导航：载荷不同，别混在一起
  if (req.headers.rsc || req.headers["next-router-state-tree"] || req.headers["next-router-prefetch"]) {
    return false;
  }
  const url = new URL(req.url, "http://localhost");
  if (BYPASS_PREFIX.some((p) => url.pathname.startsWith(p))) return false;
  // 只缓存 HTML 页面（含 ?browse / ?compare 这类视图参数）
  return url.pathname === "/" || url.pathname === "/en" || url.pathname === "/zh" || /^\/route\//.test(url.pathname);
}

function localeOf(req) {
  const raw = req.headers.cookie || "";
  const match = /(?:^|;\s*)hikeer_locale=([^;]+)/.exec(raw);
  return match ? match[1] : "";
}

function cacheKey(req) {
  const url = new URL(req.url, "http://localhost");
  return `${url.pathname}${url.search}|${localeOf(req)}`;
}

function sweep() {
  const now = Date.now();
  for (const [key, entry] of cache) {
    if (now - entry.storedAt > TTL_MS + STALE_MS) {
      cache.delete(key);
      cacheBytes -= entry.bytes;
    }
  }
  // 仍然超预算：按写入时间从旧到新淘汰
  if (cacheBytes > BUDGET) {
    const entries = [...cache.entries()].sort((a, b) => a[1].storedAt - b[1].storedAt);
    for (const [key, entry] of entries) {
      if (cacheBytes <= BUDGET) break;
      cache.delete(key);
      cacheBytes -= entry.bytes;
    }
  }
}

/**
 * 回源取一次。成功后写入缓存并返回条目。
 * 只缓存 200 + HTML，其它一律原样返回。
 */
function fetchUpstream(req) {
  const key = cacheKey(req);
  const existing = inflight.get(key);
  if (existing) return existing;

  const promise = new Promise((resolve) => {
    const upstream = http.request(
      {
        host: "127.0.0.1",
        port: UPSTREAM_PORT,
        method: req.method,
        path: req.url,
        headers: {
          ...req.headers,
          // 固定成 gzip：同一条内容只留一份字节，浏览器不支持时再就地解压
          "accept-encoding": "gzip",
          host: `localhost:${UPSTREAM_PORT}`,
        },
        timeout: UPSTREAM_TIMEOUT_MS,
      },
      (res) => {
        const chunks = [];
        let size = 0;
        let overflow = false;
        res.on("data", (chunk) => {
          size += chunk.length;
          if (size > MAX_ENTRY) overflow = true;
          if (!overflow) chunks.push(chunk);
        });
        res.on("end", () => {
          const body = Buffer.concat(chunks);
          const entry = {
            status: res.statusCode || 200,
            headers: res.headers,
            body,
            bytes: body.length,
            storedAt: Date.now(),
          };
          const type = String(entry.headers["content-type"] || "");
          const cacheable =
            !overflow && entry.status === 200 && /text\/html/.test(type) && req.method === "GET";
          if (cacheable) {
            const prev = cache.get(key);
            if (prev) cacheBytes -= prev.bytes;
            cache.set(key, entry);
            cacheBytes += entry.bytes;
            sweep();
          }
          resolve(entry);
        });
      },
    );

    upstream.on("timeout", () => upstream.destroy(new Error("upstream timeout")));
    upstream.on("error", (err) => {
      resolve({ error: err });
    });
    upstream.end();
  }).finally(() => {
    inflight.delete(key);
  });

  inflight.set(key, promise);
  return promise;
}

function writeEntry(req, res, entry, cacheState, ageMs) {
  const headers = { ...entry.headers };
  delete headers["transfer-encoding"];
  delete headers.connection;
  delete headers["keep-alive"];

  const acceptsGzip = /\bgzip\b/.test(String(req.headers["accept-encoding"] || ""));
  let body = entry.body;
  if (headers["content-encoding"] === "gzip" && !acceptsGzip) {
    try {
      body = gunzipSync(entry.body);
      delete headers["content-encoding"];
    } catch {
      // 解不开就原样给，宁可浏览器报错也不要 500
    }
  }
  if (body != null) headers["content-length"] = String(body.length);

  headers["cache-control"] = "public, max-age=60, stale-while-revalidate=600";
  headers["x-hikeer-cache"] = cacheState;
  headers["age"] = String(Math.max(0, Math.floor(ageMs / 1000)));

  res.writeHead(entry.status, headers);
  res.end(req.method === "HEAD" ? undefined : body);
}

/**
 * 命中率计数。没有它就只能靠猜"缓存到底有没有用" —— 线上排查时
 * 一个 `curl /__cache/stats` 就能看出是不是爬虫把冷启动打满了。
 */
const stats = { hit: 0, stale: 0, miss: 0, bypass: 0, since: Date.now() };

async function handleCached(req, res) {
  const key = cacheKey(req);
  const entry = cache.get(key);
  const age = entry ? Date.now() - entry.storedAt : Infinity;

  // 新鲜：直接吐
  if (entry && age <= TTL_MS) {
    stats.hit += 1;
    writeEntry(req, res, entry, "hit", age);
    return;
  }

  // 过期但还在 stale 窗口：先吐旧的，后台重算
  if (entry && age <= TTL_MS + STALE_MS) {
    stats.stale += 1;
    writeEntry(req, res, entry, "stale", age);
    fetchUpstream(req).catch(() => {});
    return;
  }

  // 未命中：同步回源（单飞）
  const fresh = await fetchUpstream(req);
  if (fresh.error) {
    res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
    res.end(`upstream error: ${fresh.error.message}`);
    return;
  }
  stats.miss += 1;
  writeEntry(req, res, fresh, "miss", 0);
}

/** 不改缓存的直通（RSC、API、静态资源） */
function proxyDirect(req, res) {
  const upstream = http.request(
    {
      host: "127.0.0.1",
      port: UPSTREAM_PORT,
      method: req.method,
      path: req.url,
      headers: { ...req.headers, host: `localhost:${UPSTREAM_PORT}` },
      timeout: UPSTREAM_TIMEOUT_MS,
    },
    (up) => {
      res.writeHead(up.statusCode || 502, up.headers);
      up.pipe(res);
    },
  );
  upstream.on("timeout", () => upstream.destroy(new Error("upstream timeout")));
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
    res.end("upstream error");
  });
  req.pipe(upstream);
}

const app = next({
  dev: false,
  dir: process.cwd(),
  hostname: "::",
  port: UPSTREAM_PORT,
});

await app.prepare();
const handleNext = app.getRequestHandler();

const upstreamServer = http.createServer((req, res) => handleNext(req, res));
upstreamServer.listen(UPSTREAM_PORT, "::");

const publicServer = http.createServer((req, res) => {
  // 运维用：缓存命中率 / 条目数 / 占用，方便判断"慢"是缓存没命中还是回源真的慢
  if (req.url === "/__cache/stats") {
    const total = stats.hit + stats.stale + stats.miss;
    const body = JSON.stringify(
      {
        ...stats,
        uptimeSec: Math.round((Date.now() - stats.since) / 1000),
        hitRate: total ? Number(((stats.hit + stats.stale) / total).toFixed(4)) : null,
        entries: cache.size,
        bytes: cacheBytes,
      },
      null,
      2,
    );
    res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    res.end(body);
    return;
  }

  if (isCacheable(req)) {
    handleCached(req, res).catch((err) => {
      if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      res.end(`cache layer error: ${err?.message ?? err}`);
    });
    return;
  }
  stats.bypass += 1;
  proxyDirect(req, res);
});
publicServer.listen(PORT, "::");

/**
 * 启动预热：把最常被访问的几个视图先渲染出来。
 * 服务器重启后的第一批访问者（多半是爬虫）就不会撞上冷启动的 1s 渲染。
 */
function warm(paths) {
  for (const pathname of paths) {
    const pseudo = {
      method: "GET",
      url: pathname,
      headers: { "accept-encoding": "gzip", cookie: "" },
    };
    setTimeout(() => {
      fetchUpstream(pseudo).catch(() => {});
    }, 300);
  }
}

setTimeout(() => warm(["/", "/?browse=1", "/en", "/en?browse=1"]), 1_500);

console.log(
  `[hikeer] serving on :${PORT} (cache ttl=${TTL_MS}ms stale=${STALE_MS}ms budget=${Math.round(
    BUDGET / 1024 / 1024,
  )}MB), next upstream on :${UPSTREAM_PORT}`,
);

function shutdown(signal) {
  console.log(`[hikeer] ${signal}, shutting down`);
  publicServer.close();
  upstreamServer.close();
  app.close().finally(() => process.exit(0));
  setTimeout(() => process.exit(0), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
