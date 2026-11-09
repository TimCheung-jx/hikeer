/**
 * 交流层存储
 * ==========
 *
 * ⚠ **和情报层是两个库、两种真相模型。**
 *
 *   data/hikeer.db      情报索引   —— 删掉重建，永远回到同一状态（docs/PRD.md §3.2 ①）
 *   data/community.db   实测业务数据 —— **删了就真没了**，必须备份
 *   data/uploads/       照片原文件 —— 同样删不得
 *
 * 为什么必须分开，而不是往 hikeer.db 里加两张表：
 *
 *   「删掉 data/hikeer.db 再 pnpm ingest 一次，应该永远回到同一状态」
 *   是这个项目写进 README 的验收标准。用户写的经历和照片一旦混进那个库，
 *   这条纪律就作废了 —— **下一次有人按文档删库重建，UGC 会一起消失。**
 *
 * 所以这里刻意重复了一次连接逻辑，换取两条数据生命周期的彻底隔离。
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { daysBetween } from "@/lib/availability";
import type { CrowdLevel } from "@/lib/schema";
import {
  ContentStatusSchema,
  EntryOutcomeSchema,
  PhotoMimeSchema,
  VisibilitySchema,
  type Comment,
  type CommentInput,
  type Photo,
  type Report,
  type ReportInput,
  type ReportView,
} from "./schema";

export const COMMUNITY_DB_PATH =
  process.env.HIKEER_COMMUNITY_DB ?? path.join(process.cwd(), "data", "community.db");

export const UPLOADS_DIR =
  process.env.HIKEER_UPLOADS ?? path.join(process.cwd(), "data", "uploads");

export const DDL = `
CREATE TABLE IF NOT EXISTS reports (
  id                     TEXT PRIMARY KEY,
  route_id               TEXT NOT NULL,
  author_id              TEXT NOT NULL,
  author_name            TEXT NOT NULL,
  start_date             TEXT NOT NULL,
  end_date               TEXT NOT NULL,
  distance_actual_km     REAL,
  max_altitude_actual_m  INTEGER,
  crowd_observed         TEXT,
  entry_outcome          TEXT NOT NULL,
  body                   TEXT NOT NULL DEFAULT '',
  visibility             TEXT NOT NULL,
  status                 TEXT NOT NULL,
  moderation_hits        TEXT NOT NULL DEFAULT '[]',
  created_at             TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reports_route  ON reports(route_id);
CREATE INDEX IF NOT EXISTS idx_reports_author ON reports(author_id, created_at);

CREATE TABLE IF NOT EXISTS photos (
  id                TEXT PRIMARY KEY,
  report_id         TEXT NOT NULL,
  sha256            TEXT NOT NULL,
  mime              TEXT NOT NULL,
  bytes             INTEGER NOT NULL,
  file              TEXT NOT NULL,
  sort              INTEGER NOT NULL DEFAULT 0,
  -- 剥掉了哪些容器段（APP1 / eXIf / EXIF …）。空字符串 = 本来就没有元数据。
  -- 存下来是为了将来能回答"这张图当初有没有带 GPS"。
  stripped_segments TEXT NOT NULL DEFAULT '',
  created_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_photos_report ON photos(report_id, sort);

CREATE TABLE IF NOT EXISTS comments (
  id          TEXT PRIMARY KEY,
  report_id   TEXT NOT NULL,
  author_id   TEXT NOT NULL,
  author_name TEXT NOT NULL,
  body        TEXT NOT NULL,
  status      TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_comments_report ON comments(report_id, created_at);
`;

/* ────────────────────────  连接  ──────────────────────── */

/**
 * 可写连接，进程内单例。
 *
 * 挂在 globalThis 上是为了开发期的 HMR：模块被重新求值时若不复用，
 * 每改一次代码就多一个连接，SQLite 的写锁会开始互相等。
 */
const CONN_KEY = Symbol.for("hikeer.community.db");

type GlobalWithConn = typeof globalThis & { [CONN_KEY]?: DatabaseSync };

function conn(): DatabaseSync {
  const g = globalThis as GlobalWithConn;
  if (!g[CONN_KEY]) {
    // 两处 turbopackIgnore 的理由同 addReport 里的注释：
    // 这两个路径都含 process.env 回退，不标记就会把整个项目 trace 进产物。
    fs.mkdirSync(/* turbopackIgnore: true */ path.dirname(COMMUNITY_DB_PATH), {
      recursive: true,
    });
    fs.mkdirSync(/* turbopackIgnore: true */ UPLOADS_DIR, { recursive: true });
    const db = new DatabaseSync(COMMUNITY_DB_PATH);
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA foreign_keys = ON;");
    db.exec(DDL);
    g[CONN_KEY] = db;
  }
  return g[CONN_KEY];
}

/** 交流库是否已可用。**永远不抛** —— 库没建起来时页面应该照常渲染，只是没有实测。 */
export function communityReady(): boolean {
  try {
    conn().prepare("SELECT 1 FROM reports LIMIT 1").get();
    return true;
  } catch {
    return false;
  }
}

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(9).toString("base64url")}`;
}

/* ────────────────────────  读  ──────────────────────── */

interface ReportRow {
  id: string;
  route_id: string;
  author_id: string;
  author_name: string;
  start_date: string;
  end_date: string;
  distance_actual_km: number | null;
  max_altitude_actual_m: number | null;
  crowd_observed: string | null;
  entry_outcome: string;
  body: string;
  visibility: string;
  status: string;
  created_at: string;
}

/**
 * 行 → 领域对象时**重新过一遍 zod**，和 db.ts 的 fromDoc 同样理由：
 * 库里存着的值与当前契约不一致时，应该在这里立刻炸出来，
 * 而不是以 undefined 的形式静默漏到界面。
 */
function toReport(r: ReportRow): Report {
  return {
    id: r.id,
    routeId: r.route_id,
    authorId: r.author_id,
    authorName: r.author_name,
    startDate: r.start_date,
    endDate: r.end_date,
    distanceActualKm: r.distance_actual_km,
    maxAltitudeActualM: r.max_altitude_actual_m,
    crowdObserved: (r.crowd_observed as CrowdLevel | null) ?? null,
    entryOutcome: EntryOutcomeSchema.parse(r.entry_outcome),
    body: r.body,
    visibility: VisibilitySchema.parse(r.visibility),
    status: ContentStatusSchema.parse(r.status),
    createdAt: r.created_at,
  };
}

/**
 * 行程天数由起止日期**推导**，不落库。
 * 存两份必然会不一致 —— 这个项目已经在同类问题上栽过一次（docs/PRD.md §9 ②）。
 */
export function tripDays(startDate: string, endDate: string): number {
  return daysBetween(startDate, endDate) + 1;
}

function toPhoto(r: {
  id: string;
  sha256: string;
  mime: string;
  bytes: number;
  file: string;
  created_at: string;
}): Photo {
  return {
    id: r.id,
    sha256: r.sha256,
    mime: PhotoMimeSchema.parse(r.mime),
    bytes: r.bytes,
    file: r.file,
    // 只有走完 stripMetadata 的图才可能被写入 —— 写入路径见 addReport。
    metadataStripped: true,
    // 照片可见性**不落库**，一律由所属报告推导（见 photoVisibility）。
    // 落库就会产生第二份事实，而两份事实早晚会不一致。
    visibility: "private",
    createdAt: r.created_at,
  };
}

/**
 * 一条报告在该路线上的照片档位 —— 见 `policy.effectivePhotoVisibility`。
 *
 * 这里曾有一份**独立实现**（按"报告公开 → 照片降一档"推导），
 * 与 policy 的档位表结果不一致，因为它丢掉了路线准入状态这个风险来源。
 * 已删除，只保留 policy 里那一处。photos 表里也**不存**可见性：
 * 存了就是第二份事实，而同一张图按内容哈希去重在磁盘层复用文件，
 * 记录级一旦共享就会串档（A 在开放线发图、B 把同样字节发在禁入线）。
 */

function photosFor(reportId: string): Photo[] {
  const rows = conn()
    .prepare(
      "SELECT id, sha256, mime, bytes, file, created_at FROM photos WHERE report_id = ? ORDER BY sort, created_at",
    )
    .all(reportId) as Parameters<typeof toPhoto>[0][];
  return rows.map(toPhoto);
}

export function listReports(routeId: string): ReportView[] {
  if (!communityReady()) return [];
  const rows = conn()
    .prepare("SELECT * FROM reports WHERE route_id = ? ORDER BY start_date DESC, created_at DESC")
    .all(routeId) as unknown as ReportRow[];

  return rows.map((r) => {
    const rep = toReport(r);
    return { ...rep, daysActual: tripDays(rep.startDate, rep.endDate), photos: photosFor(rep.id) };
  });
}

/**
 * 一条路线上**任何人都能读到**的实测条数 —— 卡片上的标记用。
 *
 * 刻意收紧到 `status='visible' AND visibility='public'`：
 *   · 待审的（hidden）不该被公开广告出来
 *   · 受管/禁入线路的实测默认是 `circle`，卡片上因此**不显示数字**，
 *     登录后进工作台才看得到
 *
 * 这样卡片上的数字和未登录访客点进去看到的东西**永远一致**。
 * 若要在卡片上也显示 circle 的条数，改这一行即可 —— 但那会让
 * "这条线上有人去过"变成对所有人可见的聚合事实，是个需要拍的板。
 */
export function countReportsByRoute(): Record<string, number> {
  if (!communityReady()) return {};
  const rows = conn()
    .prepare(
      `SELECT route_id, COUNT(*) AS n FROM reports
        WHERE status = 'visible' AND visibility = 'public'
        GROUP BY route_id`,
    )
    .all() as unknown as { route_id: string; n: number }[];
  return Object.fromEntries(rows.map((r) => [r.route_id, r.n]));
}

/** 单条路线的公开实测条数，口径同 `countReportsByRoute`。 */
export function countReports(routeId: string): number {
  if (!communityReady()) return 0;
  const row = conn()
    .prepare(
      `SELECT COUNT(*) AS n FROM reports
        WHERE route_id = ? AND status = 'visible' AND visibility = 'public'`,
    )
    .get(routeId) as { n: number } | undefined;
  return row?.n ?? 0;
}

/** 全部实测条数（含待审与仅同好可见）—— 只给服务器端判断用，不直接展示。 */
export function countAllReports(routeId: string): number {
  if (!communityReady()) return 0;
  const row = conn()
    .prepare("SELECT COUNT(*) AS n FROM reports WHERE route_id = ? AND status != 'removed'")
    .get(routeId) as { n: number } | undefined;
  return row?.n ?? 0;
}

export function getReport(id: string): ReportView | null {
  if (!communityReady()) return null;
  const row = conn().prepare("SELECT * FROM reports WHERE id = ?").get(id) as
    | unknown as ReportRow
    | undefined;
  if (!row) return null;
  const rep = toReport(row);
  return { ...rep, daysActual: tripDays(rep.startDate, rep.endDate), photos: photosFor(rep.id) };
}

export function listComments(reportId: string): Comment[] {
  if (!communityReady()) return [];
  const rows = conn()
    .prepare("SELECT * FROM comments WHERE report_id = ? ORDER BY created_at")
    .all(reportId) as unknown as {
    id: string;
    report_id: string;
    author_id: string;
    author_name: string;
    body: string;
    status: string;
    created_at: string;
  }[];
  return rows.map((r) => ({
    id: r.id,
    reportId: r.report_id,
    authorId: r.author_id,
    authorName: r.author_name,
    body: r.body,
    status: ContentStatusSchema.parse(r.status),
    createdAt: r.created_at,
  }));
}

export function commentCounts(routeId: string): Record<string, number> {
  if (!communityReady()) return {};
  const rows = conn()
    .prepare(
      `SELECT c.report_id AS rid, COUNT(*) AS n
         FROM comments c JOIN reports r ON r.id = c.report_id
        WHERE r.route_id = ? AND c.status = 'visible'
        GROUP BY c.report_id`,
    )
    .all(routeId) as unknown as { rid: string; n: number }[];
  return Object.fromEntries(rows.map((r) => [r.rid, r.n]));
}

/** 照片元信息 + 归属报告的可见性，供鉴权后读取文件。 */
export function getPhoto(id: string): {
  file: string;
  mime: string;
  routeId: string;
  reportId: string;
  reportVisibility: string;
  reportStatus: string;
  authorId: string;
} | null {
  if (!communityReady()) return null;
  const row = conn()
    .prepare(
      `SELECT p.file AS file, p.mime AS mime, r.route_id AS routeId, p.report_id AS reportId,
              r.visibility AS reportVisibility, r.status AS reportStatus, r.author_id AS authorId
         FROM photos p JOIN reports r ON r.id = p.report_id
        WHERE p.id = ?`,
    )
    .get(id) as
    | {
        file: string;
        mime: string;
        routeId: string;
        reportId: string;
        reportVisibility: string;
        reportStatus: string;
        authorId: string;
      }
    | undefined;
  return row ?? null;
}

/* ────────────────────────  写  ──────────────────────── */

export interface NewPhotoInput {
  buf: Buffer;
  mime: string;
  strippedSegments: string[];
}

export interface AddReportOptions extends ReportInput {
  authorId: string;
  authorName: string;
  photos?: NewPhotoInput[];
  /** 审核命中项。非空 → 落成 hidden，等人工放行。 */
  moderationHits?: string[];
}

/**
 * 落一条实测报告（含照片）。**这是交流层唯一的写入口。**
 *
 * 注意它写的是 community.db —— 情报层 data/routes/*.json 与 hikeer.db
 * 在这里一个字都不会被碰。实测要变成情报，只能走 §9 M6-d 那道人工闸门。
 */
export function addReport(opts: AddReportOptions): ReportView {
  const db = conn();
  const now = new Date().toISOString();
  const id = newId("rep");
  const flagged = (opts.moderationHits?.length ?? 0) > 0;

  db.exec("BEGIN");
  try {
    db.prepare(
      `INSERT INTO reports (
         id, route_id, author_id, author_name, start_date, end_date,
         distance_actual_km, max_altitude_actual_m, crowd_observed,
         entry_outcome, body, visibility, status, moderation_hits, created_at
       ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      id,
      opts.routeId,
      opts.authorId,
      opts.authorName,
      opts.startDate,
      opts.endDate,
      opts.distanceActualKm,
      opts.maxAltitudeActualM,
      opts.crowdObserved,
      opts.entryOutcome,
      opts.body,
      opts.visibility,
      // 命中审核规则 → 直接 hidden。作者自己仍看得见（见 policy.canView）。
      flagged ? "hidden" : "visible",
      JSON.stringify(opts.moderationHits ?? []),
      now,
    );

    (opts.photos ?? []).forEach((p, i) => {
      const sha = crypto.createHash("sha256").update(p.buf).digest("hex");
      const mime = PhotoMimeSchema.parse(p.mime);
      const ext = mime === "image/jpeg" ? "jpg" : mime === "image/png" ? "png" : "webp";
      const file = `${sha}.${ext}`;
      /*
        turbopackIgnore 是必需的，不是可选优化。

        `UPLOADS_DIR` 含 `process.env` 回退，Turbopack 无法静态分析这个路径，
        于是判定"这个文件系统访问依赖运行时值"，转而把**整个项目**trace 进
        服务端产物（构建时报 "matches 12245 files"）。

        这与 docs/PRD.md §9 ④ 记的是同一个坑（当时是 `fs.existsSync(DB_PATH)`
        把整个项目打进产物）。那次靠"改成直接连接、失败即捕获"绕开；
        这里没有等价写法 —— 必须真的拼一个路径 —— 所以用官方提供的
        退出标记显式告诉打包器：这个 glob 是运行时值，不要展开。
      */
      const abs = path.join(/* turbopackIgnore: true */ UPLOADS_DIR, file);

      // 磁盘级去重：同样的字节只落一份文件。
      // ⚠ 但**每一行 photos 记录都是独立的** —— 记录级去重会让不同报告的
      // 可见性串档（见 photoVisibility 的注释）。
      if (!fs.existsSync(abs)) fs.writeFileSync(abs, p.buf);

      db.prepare(
        `INSERT INTO photos (id, report_id, sha256, mime, bytes, file, sort, stripped_segments, created_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
      ).run(
        newId("ph"),
        id,
        sha,
        mime,
        p.buf.length,
        file,
        i,
        p.strippedSegments.join(","),
        now,
      );
    });

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  const created = getReport(id);
  if (!created) throw new Error("写入后读回失败");
  return created;
}

export function addComment(reportId: string, input: CommentInput, author: { id: string; name: string }): Comment {
  const db = conn();
  const now = new Date().toISOString();
  const id = newId("cmt");
  db.prepare(
    `INSERT INTO comments (id, report_id, author_id, author_name, body, status, created_at)
     VALUES (?,?,?,?,?,'visible',?)`,
  ).run(id, reportId, author.id, author.name, input.body, now);

  return {
    id,
    reportId,
    authorId: author.id,
    authorName: author.name,
    body: input.body,
    status: "visible",
    createdAt: now,
  };
}

/** 作者删自己的报告。软删 —— 保留行以便审计误用，但界面不再显示。 */
export function removeReport(reportId: string, authorId: string): boolean {
  const res = conn()
    .prepare("UPDATE reports SET status = 'removed' WHERE id = ? AND author_id = ?")
    .run(reportId, authorId);
  return Number(res.changes) > 0;
}

/**
 * 清空全部实测与照片记录。**用 SQL 删行，不删库文件。**
 *
 * ── 为什么不能直接 rm 库文件 ──
 *
 * 演示清库时实际踩到的：`fs.rmSync(community.db)` 之后，
 * **正在运行的服务器依然看得到旧数据**。
 * macOS 上删掉一个仍被打开的文件，只是解除目录项 ——
 * inode 还活着，那个连接继续读写原来的内容，
 * 于是"我清了库但网站还是老样子"，而且完全不报错。
 *
 * 用 DELETE 就没这个问题：所有连接（包括常驻的服务器）都立刻看到变化，
 * 演示完不需要重启服务。
 */
export function clearAll(): { reports: number; comments: number; photos: number } {
  const db = conn();
  const counts = {
    reports: (db.prepare("SELECT COUNT(*) AS n FROM reports").get() as { n: number }).n,
    comments: (db.prepare("SELECT COUNT(*) AS n FROM comments").get() as { n: number }).n,
    photos: (db.prepare("SELECT COUNT(*) AS n FROM photos").get() as { n: number }).n,
  };
  db.exec("BEGIN");
  try {
    db.exec("DELETE FROM comments");
    db.exec("DELETE FROM photos");
    db.exec("DELETE FROM reports");
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return counts;
}

/** 一天内已发几条 —— 简易限流。 */
export function reportsInLastDay(authorId: string): number {
  if (!communityReady()) return 0;
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const row = conn()
    .prepare("SELECT COUNT(*) AS n FROM reports WHERE author_id = ? AND created_at >= ?")
    .get(authorId, since) as { n: number } | undefined;
  return row?.n ?? 0;
}
