/**
 * 数据自动保鲜测试
 * ================
 *
 * 这块逻辑错了**不会报错**，只会让页面安静地显示旧数据 ——
 * 正是这个功能要消灭的那种失败。所以两条最关键的断言必须写得能区分真假：
 *
 *   ① 只改源文件（不跑命令）→ 页面数据必须变
 *   ② 源文件写坏 → **库不能被改坏**，旧数据必须还能读，且必须报错
 *
 * 第二条是重点。一个"会自动重建索引"的功能，如果坏数据能把它写坏，
 * 那就比不做自动重建更危险 —— 它会把一次手误变成整站数据损坏。
 *
 * 用临时目录 + 临时库，绝不碰 data/routes 与 data/hikeer.db。
 *
 * 用法：pnpm test
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

/* ── 必须先设环境变量再 import：路径都是模块加载期求值的 ── */
const TMP = path.join(process.cwd(), ".cache", "test-freshness");
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(path.join(TMP, "routes"), { recursive: true });

process.env.HIKEER_DB = path.join(TMP, "hikeer.db");
process.env.HIKEER_ROUTES_DIR = path.join(TMP, "routes");

const ROUTES = path.join(TMP, "routes");

const {
  ingestAll,
  sourceSnapshot,
  readIndexSnapshot,
  checkStaleness,
  readAndValidate,
} = await import("../src/lib/ingest-core");
const { ensureFresh, ingestStatus, __resetFreshnessForTest } = await import(
  "../src/lib/freshness"
);
const { getAllRoutes, getRouteById } = await import("../src/lib/db");

/* ────────────────────────  夹具  ──────────────────────── */

function minimalRoute(id: string, name: string) {
  return {
    id,
    name,
    aliases: [],
    location: {
      regionGroup: "西藏",
      province: "西藏",
      area: "测试",
      startPoint: null,
      endPoint: null,
    },
    trail: { type: "环线", summary: "测试用" },
    intensity: {
      distanceKm: 50,
      totalAscentM: 2000,
      totalDescentM: 2000,
      daysMin: 3,
      daysMax: 3,
      maxAltitudeM: 5000,
      difficulty: 4,
      difficultyRationale: null,
      acclimatizationDays: null,
    },
    altitudeProfile: [],
    season: { bestMonths: [], okMonths: [], closedMonths: [], note: null },
    permit: {
      required: null,
      types: [],
      how: null,
      guideRequired: null,
      horseRequired: null,
      status: "open",
      statusNote: null,
      statusSourceUrl: null,
      note: null,
    },
    access: {
      nearestCity: null,
      nearestAirport: null,
      driveHoursFromCity: null,
      selfDriveOk: null,
      charterNeeded: null,
      note: null,
    },
    logistics: {
      camps: [],
      resupplyPoints: null,
      waterSources: null,
      lightPackPossible: null,
    },
    safety: {
      escapeRoutes: [],
      nearestHospital: null,
      rescueNote: null,
      satelliteRequired: null,
      signalCoverage: null,
    },
    experience: {
      highlights: [],
      photographySpots: [],
      gearEssential: [],
      suitableFor: [],
    },
    provenance: {
      sources: [
        {
          title: "测试来源",
          url: "https://example.com/a",
          site: "example.com",
          type: "官方公告",
          publishedAt: null,
          fetchedAt: "2026-10-05",
        },
      ],
      reviewSummary: null,
      crowdLevel: null,
      crowdNote: null,
      lastVerifiedAt: "2026-10-05",
      confidence: "medium",
      fieldConfidence: {},
      needsReview: false,
    },
    windows: [],
    /*
      这里必须给一个非 none 的几何：
      2026-10-27 起「没有轨迹/地图的路线不收录」是校验层硬规则，
      fixture 若还是 quality:"none" 就会被拒。测试关心的是保鲜逻辑，不是几何。
    */
    geometry: {
      quality: "osm_waypoints",
      track: [
        [30.0, 100.0],
        [30.05, 100.05],
      ],
      waypoints: [],
      elevation: [],
      attribution: "test fixture",
      osmIds: [],
      sources: [],
      note: null,
      terrain: null,
    },
  };
}

function writeRoute(id: string, name: string) {
  fs.writeFileSync(
    path.join(ROUTES, `${id}.json`),
    `${JSON.stringify(minimalRoute(id, name), null, 2)}\n`,
    "utf8",
  );
}

/** 把文件 mtime 往后推，模拟"改过了"。不依赖真实时钟精度。 */
function bumpMtime(id: string) {
  const file = path.join(ROUTES, `${id}.json`);
  const future = new Date(Date.now() + 60_000);
  fs.utimesSync(file, future, future);
}

/* ────────────────────────  用例  ──────────────────────── */

describe("摄取核心：源数据快照", () => {
  it("统计文件数与最新修改时间", () => {
    writeRoute("alpha-route", "Alpha 路线");
    const snap = sourceSnapshot();
    assert.equal(snap.fileCount, 1);
    assert.ok(snap.maxMtimeMs > 0, "应有 mtime");
  });

  it("文件数变化也要被察觉（只看 mtime 会漏掉删除）", () => {
    writeRoute("beta-route", "Beta 路线");
    const snap = sourceSnapshot();
    assert.equal(snap.fileCount, 2);
    fs.rmSync(path.join(ROUTES, "beta-route.json"));
    assert.equal(sourceSnapshot().fileCount, 1);
  });
});

describe("摄取核心：失败时一个字都不写库", () => {
  it("先写入一份好数据", () => {
    const out = ingestAll();
    assert.equal(out.ok, true, out.errors.join("\n") || out.fatal || "");
    assert.equal(out.written, 1);
    assert.equal(getAllRoutes().length, 1);
  });

  it("源文件写坏 → 返回失败，且库里的旧数据完好无损", () => {
    const before = getAllRoutes();
    assert.equal(before.length, 1);

    // 截断成非法 JSON
    const file = path.join(ROUTES, "alpha-route.json");
    const good = fs.readFileSync(file, "utf8");
    fs.writeFileSync(file, good.slice(0, good.length >> 1), "utf8");
    bumpMtime("alpha-route");

    const out = ingestAll();
    assert.equal(out.ok, false, "坏数据必须让摄取失败");
    assert.ok(out.errors.some((e) => e.includes("JSON 解析失败")), "应报出解析失败");

    // 关键断言：库没被改动
    const after = getAllRoutes();
    assert.equal(after.length, 1, "坏数据不该把库删空");
    assert.equal(after[0].name, before[0].name, "旧数据必须保持原样");

    fs.writeFileSync(file, good, "utf8");
    bumpMtime("alpha-route");
  });

  it("字段非法（不是 JSON 语法错）同样整体中止", () => {
    const file = path.join(ROUTES, "alpha-route.json");
    const good = fs.readFileSync(file, "utf8");
    const bad = JSON.parse(good);
    bad.permit.status = "这不是合法状态";
    fs.writeFileSync(file, `${JSON.stringify(bad, null, 2)}\n`, "utf8");
    bumpMtime("alpha-route");

    const out = ingestAll();
    assert.equal(out.ok, false);
    assert.equal(getAllRoutes().length, 1, "库不该被改动");

    fs.writeFileSync(file, good, "utf8");
    bumpMtime("alpha-route");
    assert.equal(ingestAll().ok, true, "修好后应能恢复写入");
  });
});

describe("保鲜：只改文件就会自动重建", () => {
  it("刚写过的索引被判为最新", () => {
    __resetFreshnessForTest();
    ingestAll();
    const check = checkStaleness();
    assert.equal(check.stale, false, check.reason);
    assert.ok(readIndexSnapshot(), "索引里应记录源数据快照");
  });

  it("改了内容但没跑命令 → 判为过期", () => {
    const check0 = checkStaleness();
    assert.equal(check0.stale, false);

    writeRoute("alpha-route", "Alpha 路线（改过）");
    bumpMtime("alpha-route");

    const check = checkStaleness();
    assert.equal(check.stale, true, "内容变了必须判为过期");
    assert.ok(check.reason.length > 0);
  });

  it("ensureFresh() 自动重建，页面数据随之更新", () => {
    __resetFreshnessForTest();
    ensureFresh();

    const status = ingestStatus();
    assert.equal(status.error, null, `不该报错：${status.error}`);
    assert.ok(status.refreshedAt, "应记录刷新时间");
    assert.equal(checkStaleness().stale, false, "重建后应不再过期");
    assert.equal(getAllRoutes()[0].name, "Alpha 路线（改过）", "库里应是新内容");
  });

  it("已是最新时不重复重建（快照比较生效）", () => {
    // 上一个用例刚刚重建过，源数据此后没有再变
    assert.equal(checkStaleness().stale, false);

    __resetFreshnessForTest();
    ensureFresh();

    const status = ingestStatus();
    assert.equal(status.refreshedAt, null, "数据没变却重建了，说明快照比较失效");
    assert.equal(status.error, null);
    assert.equal(status.stale, false);
  });
});

describe("保鲜：坏数据只挂警告，绝不毁库", () => {
  it("源文件写坏 → 报错、继续服务旧数据", () => {
    __resetFreshnessForTest();
    const file = path.join(ROUTES, "alpha-route.json");
    const good = fs.readFileSync(file, "utf8");
    fs.writeFileSync(file, "{ 这不是 JSON", "utf8");
    bumpMtime("alpha-route");

    ensureFresh();

    const status = ingestStatus();
    assert.ok(status.error, "必须报错，不能静默显示旧数据");
    assert.ok(status.stale, "应标记为过期");
    assert.ok(status.indexedAt, "应能说出当前显示的是哪一次构建的数据");

    // 库仍然完好
    const routes = getRouteById("alpha-route");
    assert.ok(routes, "旧数据必须还能读");
    assert.equal(routes!.name, "Alpha 路线（改过）", "内容应是上一次成功构建的版本");

    fs.writeFileSync(file, good, "utf8");
    bumpMtime("alpha-route");
  });

  it("修好之后下一次检查自动恢复，警告消失", () => {
    __resetFreshnessForTest();
    ensureFresh();
    const status = ingestStatus();
    assert.equal(status.error, null, `修好后不该再报错：${status.error}`);
    assert.equal(checkStaleness().stale, false);
  });
});

describe("校验入口", () => {
  it("文件名与 id 不一致要报错", () => {
    fs.writeFileSync(
      path.join(ROUTES, "mismatch.json"),
      `${JSON.stringify(minimalRoute("other-id", "错位"), null, 2)}\n`,
      "utf8",
    );
    const { errors } = readAndValidate();
    assert.ok(errors.some((e) => e.includes("文件名必须与 id 一致")), errors.join("\n"));
    fs.rmSync(path.join(ROUTES, "mismatch.json"));
  });

  it("指定的 id 不存在时给出可读报错（CLI 靠它 die）", () => {
    assert.throws(() => readAndValidate(["不存在的-id"]), /找不到这些文件/);
  });
});
