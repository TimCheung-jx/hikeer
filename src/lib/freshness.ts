/**
 * 数据自动保鲜
 * ============
 *
 * 解决的问题（实测确认过的那一条）：
 *
 *   `data/routes/*.json` 改了但没跑 `pnpm ingest` → 网站一直是旧数据，
 *   **而且页脚还老实写着「数据更新于 X」**，看起来一切正常。
 *
 * 这是最糟的一类过期：不是报错，而是让人以为自己看到的是新的。
 *
 * ── 做法 ──
 *
 * 每次页面打开时（带防抖）比对源数据快照与索引里记录的快照；
 * 源数据更新了就**自动重建索引**，用户不需要记得任何命令。
 *
 * ── 三条纪律 ──
 *
 *  1. **绝不因为刷新失败而毁掉旧数据。** 摄取本身是"校验先行 + 单事务"，
 *     源数据是坏的时它一个字都不写库；这里再兜一层 —— 任何异常都吞掉，
 *     继续用上一次成功的索引，但**必须把错误显示在页面上**。
 *
 *  2. **同一时刻只跑一次。** 并发请求同时发现"过期"会同时触发重建，
 *     由 `running` 标志挡住。
 *
 *  3. **失败要有退避。** 源数据写坏时每个请求都重试一次会刷屏、也浪费，
 *     失败后退避 10 秒。
 *
 * ── 为什么放在 layout 而不是每个页面 ──
 *
 * 放在 layout 能覆盖所有入口（包括以后新增的页面），不需要每个新页面
 * 记得加一行调用 —— "需要记得"的设计迟早会漏。
 */

import { checkStaleness, ingestAll, readIndexSnapshot } from "./ingest-core";
import { getMeta } from "./db";

/** 检查间隔：太短会每个请求都 stat 一遍文件，太长会让人感觉"刚改完没生效" */
const DEBOUNCE_MS = 2_000;
/** 失败退避 */
const ERROR_BACKOFF_MS = 10_000;

export interface IngestStatus {
  /** 当前索引是否落后于源数据 */
  stale: boolean;
  /** 最近一次自动重建失败的原因；null = 正常 */
  error: string | null;
  /** 最近一次自动重建成功的时间（ISO） */
  refreshedAt: string | null;
  /** 给人看的一句话 */
  reason: string;
  /** 源数据文件数与最新修改时间 */
  sourceFiles: number;
  sourceUpdatedAt: string | null;
  /** 索引构建时间与路线数（来自 meta） */
  indexedAt: string | null;
  indexedRoutes: number | null;
}

const EMPTY: IngestStatus = {
  stale: false,
  error: null,
  refreshedAt: null,
  reason: "尚未检查",
  sourceFiles: 0,
  sourceUpdatedAt: null,
  indexedAt: null,
  indexedRoutes: null,
};

let state: IngestStatus = EMPTY;
let lastCheckAt = 0;
let running = false;

/** 构建期不写库：`_not-found` 之类会被预渲染，那时没有请求上下文 */
function inBuildPhase(): boolean {
  return process.env.NEXT_PHASE === "phase-production-build";
}

/**
 * 确保索引跟得上源数据。**永不抛异常。**
 *
 * 同步执行：fs.stat 与 node:sqlite 都是同步 API，而且这里数据量很小
 * （15 个文件 / 一次全量写约 10ms）。异步化只会引入竞态，换不来什么。
 */
export function ensureFresh(): void {
  if (inBuildPhase()) return;
  if (running) return;

  const now = Date.now();
  const gate = state.error ? ERROR_BACKOFF_MS : DEBOUNCE_MS;
  if (now - lastCheckAt < gate) return;
  lastCheckAt = now;

  try {
    const check = checkStaleness();

    // 先把"观察到的状态"更新上去，哪怕不需要重建
    state = {
      ...state,
      stale: check.stale,
      reason: check.reason,
      sourceFiles: check.source.fileCount,
      sourceUpdatedAt:
        check.source.maxMtimeMs > 0 ? new Date(check.source.maxMtimeMs).toISOString() : null,
      indexedAt: getMeta("ingested_at"),
      indexedRoutes: (() => {
        const n = getMeta("route_count");
        return n === null ? null : Number(n);
      })(),
    };

    if (!check.stale) {
      // 恢复正常后清掉旧的错误提示
      if (state.error) state = { ...state, error: null };
      return;
    }

    running = true;
    const out = ingestAll();
    if (out.ok) {
      state = {
        ...state,
        stale: false,
        error: null,
        reason: `已自动刷新 ${out.written} 条路线（${out.durationMs}ms）`,
        refreshedAt: new Date().toISOString(),
        indexedAt: getMeta("ingested_at"),
        indexedRoutes: out.written,
      };
    } else {
      // 源数据是坏的 —— 库没被改过，继续用上一份好数据，但把错误亮出来
      state = {
        ...state,
        stale: true,
        error: out.fatal
          ? out.fatal
          : out.errors.length > 0
            ? out.errors.join("\n\n")
            : "未知错误",
        reason: "源数据有问题，索引未能重建",
      };
    }
  } catch (e) {
    // 连"检查"本身都炸了（比如磁盘掉了）—— 绝不能让页面跟着挂
    state = { ...state, error: (e as Error).message, reason: "检查数据新鲜度时出错" };
  } finally {
    running = false;
  }
}

/** 读当前状态。页面渲染时用来决定要不要显示警告条。 */
export function ingestStatus(): IngestStatus {
  return state;
}

/** 供测试用：重置内部状态 */
export function __resetFreshnessForTest(): void {
  state = EMPTY;
  lastCheckAt = 0;
  running = false;
}

export { DEBOUNCE_MS, ERROR_BACKOFF_MS };
