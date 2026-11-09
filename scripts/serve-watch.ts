/**
 * 带自动重建的服务器
 * ==================
 *
 * `pnpm serve` 的加强版：**源码改了自动重建并重启**，不需要手动 build。
 *
 * ── 三条设计约束 ──
 *
 * ① **构建失败绝不能把站点搞挂。**
 *    做法：先构建到 `.next-staging`，成功了才停旧进程、替换 `.next`、重新启动。
 *    失败就丢掉 staging，旧服务器**一直没停过**，站点继续正常服务，
 *    终端里打出错误，等你修好再触发一次。
 *
 * ② **构建期间不能碰正在用的 `.next`。**
 *    `next build` 直接写 `.next` 会把运行中的服务搞坏（它正读着那些文件）。
 *    所以走 `NEXT_DIST_DIR` 这个已有的开关（next.config.ts 里本来就有，
 *    当初是为了让 e2e 用独立构建目录，见那里的注释）。
 *
 * ③ **数据不归这里管。**
 *    `data/routes/*.json` 的变更由运行时的自动保鲜处理（见 src/lib/freshness.ts），
 *    这里**刻意不监听 data/**，否则改一次数据就重启一次服务，白白抖一下。
 *
 * ── 为什么自己走目录树而不是 fs.watch({recursive}) ──
 *
 * recursive 在 macOS / Windows 上可用，**Linux 上不支持**。
 * 这个脚本以后可能直接搬到服务器上，所以用手动遍历目录 + 逐个监听，
 * 行为在三平台上一致。
 *
 * 用法：pnpm serve:watch        （PORT 环境变量可覆盖端口）
 */

import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const NEXT_BIN = require.resolve("next/dist/bin/next");

const PROJECT = process.cwd();
const PORT = Number(process.env.PORT ?? 4321);
const STAGING = ".next-staging";
const FINAL = ".next";

/** 监听这些目录 / 文件 */
const WATCH_DIRS = ["src"];
/*
  ⚠ 刻意**不监听 tsconfig.json**。
  `next build` 会往它的 include 里追加 distDir 下的 types 路径，
  而本脚本的 distDir 是 `.next-staging` —— 于是每次构建都会改写 tsconfig，
  监听到自己改的文件 → 再构建一次 → 无限循环。
  改为：构建后把它还原（见 runBuild），并且不监听它。
  tsconfig 的改动极少影响运行时产物，下次任意源码变更时自然会带上。
*/
const WATCH_FILES = ["next.config.ts", "package.json", "postcss.config.mjs"];

/*
  被 next build 改写的配置文件在构建后还原。
  Next 会往 tsconfig.include 里塞 distDir 下的 types 路径；
  用 staging 目录构建就会把 `.next-staging/...` 写进这个受版本控制的文件。
  不还原的话，`git status` 会莫名其妙多出一处改动。
*/
const TSCONFIG = "tsconfig.json";

/** 重建防抖：编辑器保存常常连发多个事件 */
const DEBOUNCE_MS = 1_200;

const log = (msg: string) => console.log(`[watch] ${msg}`);

let server: ChildProcess | null = null;
/** 主动停服务换版本时置 true，避免退出日志被误读成"服务崩了" */
let intentionalStop = false;
let building = false;
let pending = false;
let debounceTimer: NodeJS.Timeout | null = null;
let shuttingDown = false;

/* ────────────────────────  构建  ──────────────────────── */

function readTsconfig(): string | null {
  try {
    return fs.readFileSync(path.join(PROJECT, TSCONFIG), "utf8");
  } catch {
    return null;
  }
}

function restoreTsconfig(snapshot: string | null): void {
  if (snapshot === null) return;
  const now = readTsconfig();
  if (now === snapshot) return;
  fs.writeFileSync(path.join(PROJECT, TSCONFIG), snapshot, "utf8");
  log("已还原被 next build 改写的 tsconfig.json");
}

function runBuild(): Promise<{ ok: boolean; ms: number }> {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const tsconfigBefore = readTsconfig();
    const child = spawn(process.execPath, [NEXT_BIN, "build"], {
      cwd: PROJECT,
      stdio: "inherit",
      env: { ...process.env, NEXT_DIST_DIR: STAGING },
    });
    const finish = (ok: boolean) => {
      // 无论成功失败都要还原：失败时 Next 也可能已经改了它
      restoreTsconfig(tsconfigBefore);
      resolve({ ok, ms: Date.now() - t0 });
    };
    child.on("exit", (code) => finish(code === 0));
    child.on("error", () => finish(false));
  });
}

/* ────────────────────────  服务器进程  ──────────────────────── */

function startServer(): void {
  server = spawn(
    process.execPath,
    [NEXT_BIN, "start", "-H", "0.0.0.0", "-p", String(PORT)],
    { cwd: PROJECT, stdio: "inherit" },
  );
  server.on("exit", (code, signal) => {
    server = null;
    // 换版本 / 退出时的正常终止不算异常
    if (shuttingDown || intentionalStop) return;
    // 生产服务自己挂了：不做自动重启（那会掩盖真 bug），只喊出来
    console.error(`[watch] 服务进程退出 code=${code} signal=${signal} —— 未自动重启`);
  });
  log(`服务已启动 http://127.0.0.1:${PORT}`);
}

async function stopServer(): Promise<void> {
  if (!server) return;
  const proc = server;
  server = null;
  intentionalStop = true;

  await new Promise<void>((resolve) => {
    const done = () => resolve();
    proc.once("exit", done);
    proc.kill("SIGTERM");
    // 5 秒还不退就强杀，避免换版本时卡住
    setTimeout(() => {
      if (!proc.killed) proc.kill("SIGKILL");
      resolve();
    }, 5_000);
  });
  intentionalStop = false;
}

/* ────────────────────────  重建并切换  ──────────────────────── */

async function rebuildAndRestart(reason: string): Promise<void> {
  if (building) {
    pending = true;
    return;
  }
  building = true;
  try {
    log(`源码变化（${reason}），开始构建…`);
    const out = await runBuild();

    if (!out.ok) {
      // ★ 关键：旧服务器一直在跑，一个字节都没动过
      console.error(`[watch] ✗ 构建失败（${out.ms}ms），站点继续运行上一版，未重启`);
      fs.rmSync(path.join(PROJECT, STAGING), { recursive: true, force: true });
      return;
    }
    log(`构建成功（${out.ms}ms），切换中…`);

    await stopServer();

    // 此刻没有进程在读 .next，可以安全替换
    fs.rmSync(path.join(PROJECT, FINAL), { recursive: true, force: true });
    fs.renameSync(path.join(PROJECT, STAGING), path.join(PROJECT, FINAL));

    startServer();
    log("✓ 已切换到新版本");
  } finally {
    building = false;
    if (pending && !shuttingDown) {
      pending = false;
      scheduleRebuild("重建期间又有改动");
    }
  }
}

function scheduleRebuild(reason: string): void {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void rebuildAndRestart(reason);
  }, DEBOUNCE_MS);
}

/* ────────────────────────  监听  ──────────────────────── */

/** 收集目录树（跳过构建产物与依赖） */
function collectDirs(root: string, out: string[] = []): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return out;
  }
  out.push(root);
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    collectDirs(path.join(root, e.name), out);
  }
  return out;
}

function watchAll(): void {
  const targets = [
    ...WATCH_DIRS.map((d) => path.join(PROJECT, d)).filter((d) => fs.existsSync(d)),
    ...WATCH_FILES.map((f) => path.join(PROJECT, f)).filter((f) => fs.existsSync(f)),
  ];

  for (const target of targets) {
    const stat = fs.statSync(target);
    if (!stat.isDirectory()) {
      fs.watch(target, () => scheduleRebuild(path.basename(target)));
      continue;
    }
    for (const dir of collectDirs(target)) {
      try {
        fs.watch(dir, () => scheduleRebuild(path.relative(PROJECT, dir)));
      } catch {
        // 某些目录可能刚被删掉；下一轮不依赖它
      }
    }
  }
  log(`监听中：${WATCH_DIRS.join(" / ")} + ${WATCH_FILES.length} 个配置文件`);
}

/* ────────────────────────  启动  ──────────────────────── */

async function main(): Promise<void> {
  const built = fs.existsSync(path.join(PROJECT, FINAL, "BUILD_ID"));

  if (!built) {
    log("没有构建产物，先构建一次…");
    const out = await runBuild();
    if (!out.ok) {
      console.error("[watch] ✗ 首次构建失败，无法启动");
      process.exit(1);
    }
    fs.rmSync(path.join(PROJECT, FINAL), { recursive: true, force: true });
    fs.renameSync(path.join(PROJECT, STAGING), path.join(PROJECT, FINAL));
  }

  startServer();
  watchAll();
}

function shutdown(): void {
  shuttingDown = true;
  log("收到退出信号，正在停止…");
  void stopServer().then(() => process.exit(0));
  // 兜底：进程卡住也要退
  setTimeout(() => process.exit(0), 6_000);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

void main();
