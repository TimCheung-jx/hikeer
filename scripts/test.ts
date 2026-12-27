/**
 * 筛选逻辑测试
 * ============
 *
 * 为什么专测这一块：月份掩码、天数区间重叠、许可匹配这几处逻辑
 * **错了也不会报错，只会悄悄筛错**。比如把封山月当成可走月，
 * 界面看起来完全正常，但有人会因此在一月份跑去一条封山的线。
 *
 * 用独立的临时数据库，绝不碰 data/hikeer.db。
 *
 * 用法：pnpm test
 */

import { mappedDays, partialDays } from "../src/lib/daily";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { symbolToWmo } from "@/components/WeatherStrip";

/* ── 必须在 import db 之前设置，因为 DB_PATH 是模块加载期求值的 ── */
const TMP_DIR = path.join(process.cwd(), ".cache", "test");
fs.rmSync(TMP_DIR, { recursive: true, force: true });
fs.mkdirSync(TMP_DIR, { recursive: true });
process.env.HIKEER_DB = path.join(TMP_DIR, "test.db");

const { openWritable, queryRoutes, getRouteById, toRow, INSERT_ROUTE_SQL, ROUTE_COLUMNS } =
  await import("../src/lib/db");
const { RouteSchema, permitStatusSeverity, statusNeedsAttention } = await import(
  "../src/lib/schema"
);
const { parseFilter, monthsToMask, maskToMonths, formatMonths, EMPTY_FILTER, BLOCKED_STATUSES } =
  await import("../src/lib/filter");
const {
  addDays,
  dateRange,
  spanCovers,
  isValidISODate,
  availabilityFor,
  recommendedWindows,
  windowState,
  evergreenFloor,
  openStatusStale,
  daysSinceVerification,
} = await import("../src/lib/availability");

/* ────────────────────────  测试数据  ──────────────────────── */

const BASE = {
  id: "base",
  name: "基准路线",
  aliases: [],
  location: {
    regionGroup: "西藏" as const,
    province: "西藏",
    area: "测试地区",
    startPoint: null,
    endPoint: null,
  },
  trail: { type: "环线" as const, summary: "测试用" },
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
  season: { bestMonths: [] as number[], okMonths: [] as number[], closedMonths: [] as number[], note: null },
  permit: {
    required: null as boolean | null,
    types: [] as string[],
    how: null,
    guideRequired: null,
    horseRequired: null as boolean | null,
    status: null as string | null,
    statusNote: null as string | null,
    note: null,
  },
  access: {
    nearestCity: null,
    nearestAirport: null,
    driveHoursFromCity: null,
    selfDriveOk: null as boolean | null,
    charterNeeded: null as boolean | null,
    note: null,
  },
  logistics: {
    camps: [],
    resupplyPoints: null,
    waterSources: null,
    lightPackPossible: null as boolean | null,
  },
  safety: {
    escapeRoutes: [] as string[],
    nearestHospital: null,
    rescueNote: null,
    satelliteRequired: null as boolean | null,
    signalCoverage: null,
  },
  experience: {
    highlights: [] as string[],
    photographySpots: [] as string[],
    gearEssential: [] as string[],
    suitableFor: [] as string[],
  },
  provenance: {
    sources: [
      {
        title: "测试来源",
        url: "https://example.com/a",
        site: "example.com",
        type: "个人游记" as const,
        publishedAt: null,
        fetchedAt: "2026-10-05",
      },
    ],
    reviewSummary: null,
    crowdLevel: null,
    crowdNote: null,
    lastVerifiedAt: "2026-10-05",
    confidence: "medium" as const,
    fieldConfidence: {},
    needsReview: false,
  },
};

/** 浅合并 + zod 处理默认值，构造一条合法路线 */
function route(id: string, name: string, over: Record<string, unknown> = {}) {
  return RouteSchema.parse({ ...BASE, id, name, ...over });
}

const FIXTURES = [
  // 6 月最佳、1 月封山、3 天、需向导、需边防证、可轻装
  route("closed-jan", "一月封山线", {
    location: { ...BASE.location, regionGroup: "西藏", province: "西藏", area: "阿里" },
    season: { bestMonths: [6], okMonths: [5, 7], closedMonths: [1], note: null },
    permit: {
      ...BASE.permit,
      required: true,
      types: ["边防证"],
      guideRequired: "required",
      horseRequired: true,
      // 这条被刻意标成「临时闭园」，用来压测新加的准入状态字段
      status: "temp_closed",
      statusNote: "测试用：因暴雪自 2026-09-26 起临时闭园，恢复时间待定。",
    },
    logistics: { ...BASE.logistics, lightPackPossible: true },
  }),
  // 10 月最佳、6-8 天、无需向导、无许可、不能轻装
  route("autumn-long", "十月长线", {
    location: { ...BASE.location, regionGroup: "川西", province: "四川", area: "甘孜" },
    intensity: { ...BASE.intensity, daysMin: 6, daysMax: 8, maxAltitudeM: 4900, difficulty: 5 },
    season: { bestMonths: [9, 10], okMonths: [8], closedMonths: [1, 2, 3, 4, 5, 6, 7, 11, 12], note: null },
    permit: { ...BASE.permit, required: false, types: [], guideRequired: "not_needed", horseRequired: false },
    logistics: { ...BASE.logistics, lightPackPossible: false },
  }),
  // 天数未知、海拔未知、窗口期未知 —— 用来验证"不知道"不会被当成"符合"
  route("all-unknown", "信息缺失线", {
    location: { ...BASE.location, regionGroup: "云南", province: "云南", area: "迪庆" },
    intensity: {
      ...BASE.intensity,
      daysMin: null,
      daysMax: null,
      maxAltitudeM: null,
      distanceKm: null,
      difficulty: null,
    },
    season: { bestMonths: [], okMonths: [], closedMonths: [], note: null },
    provenance: { ...BASE.provenance, confidence: "low", needsReview: true },
  }),
];

before(() => {
  const db = openWritable();
  db.exec("DELETE FROM routes");
  // 复用 db.ts 里那份唯一的列清单与 INSERT 语句。
  // 这里**刻意不再自己抄一份** —— 抄一份的后果是：加 permit_status 时
  // 测试这份漏改了，测试库该列全是 NULL，而测试依然全绿。
  const stmt = db.prepare(INSERT_ROUTE_SQL);
  for (const r of FIXTURES) {
    const row = toRow(r);
    stmt.run(...(ROUTE_COLUMNS.map((k) => row[k]) as never[]));
  }
  db.close();
});

after(() => {
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

const q = (patch: Partial<typeof EMPTY_FILTER> = {}) =>
  queryRoutes({ ...EMPTY_FILTER, ...patch }).map((r) => r.id).sort();

/* ────────────────────────  掩码工具  ──────────────────────── */

describe("月份掩码", () => {
  it("往返转换保持一致", () => {
    for (let m = 1; m <= 12; m++) {
      assert.deepEqual(maskToMonths(monthsToMask([m])), [m]);
    }
    assert.deepEqual(maskToMonths(monthsToMask([1, 6, 12])), [1, 6, 12]);
  });

  it("月份位不串位", () => {
    assert.equal(monthsToMask([1]), 1);
    assert.equal(monthsToMask([12]), 2048);
    assert.equal(monthsToMask([1, 2]), 3);
  });

  it("连续月份压成区间", () => {
    assert.equal(formatMonths([6, 7, 8, 9, 10]), "6-10月");
    assert.equal(formatMonths([1, 3, 5]), "1,3,5月");
    assert.equal(formatMonths([1, 2, 5, 6]), "1-2,5-6月");
  });
});

/* ────────────────────────  筛选行为  ──────────────────────── */

describe("窗口期筛选", () => {
  it("命中最佳月", () => {
    assert.deepEqual(q({ months: [9] }), ["autumn-long"]);
  });

  it("命中可走月", () => {
    assert.deepEqual(q({ months: [5] }), ["closed-jan"]);
  });

  it("封山月必须排除 —— 这是本产品最不能出错的一条", () => {
    assert.deepEqual(q({ months: [1] }), []);
  });

  it("窗口期未知的路线不匹配任何月份筛选", () => {
    assert.equal(q({ months: [6] }).includes("all-unknown"), false);
  });

  it("多月份之间是「或」", () => {
    assert.deepEqual(q({ months: [5, 9] }), ["autumn-long", "closed-jan"]);
  });
});

describe("天数筛选", () => {
  it("区间重叠即命中", () => {
    assert.deepEqual(q({ days: ["mid"] }), ["autumn-long"]);
  });

  it("3 天路线落在「3天以内」", () => {
    assert.deepEqual(q({ days: ["short"] }), ["closed-jan"]);
  });

  it("天数未知的路线不匹配任何天数筛选 —— 「不知道」不等于「符合」", () => {
    assert.equal(q({ days: ["short"] }).includes("all-unknown"), false);
    assert.equal(q({ days: ["mid"] }).includes("all-unknown"), false);
    assert.equal(q({ days: ["long"] }).includes("all-unknown"), false);
  });

  it("多个分段之间是「或」", () => {
    assert.deepEqual(q({ days: ["short", "mid"] }), ["autumn-long", "closed-jan"]);
  });
});

describe("海拔筛选", () => {
  it("4000+ 排除海拔未知的路线", () => {
    assert.deepEqual(q({ minAltitude: 4000 }), ["autumn-long", "closed-jan"]);
  });

  it("5000+ 只留最高海拔 >= 5000 的", () => {
    assert.deepEqual(q({ minAltitude: 5000 }), ["closed-jan"]);
  });
});

describe("门槛筛选", () => {
  it("需向导", () => {
    assert.deepEqual(q({ needs: ["guide"] }), ["closed-jan"]);
  });

  it("需边防证", () => {
    assert.deepEqual(q({ needs: ["permit"] }), ["closed-jan"]);
  });

  it("可轻装", () => {
    assert.deepEqual(q({ needs: ["lightpack"] }), ["closed-jan"]);
  });

  it("多个门槛之间是「与」", () => {
    assert.deepEqual(q({ needs: ["guide", "permit"] }), ["closed-jan"]);
    assert.deepEqual(q({ needs: ["guide", "lightpack"] }), ["closed-jan"]);
  });
});

describe("组合与自由文本", () => {
  it("地区名精确搜索复用地区筛选，保留其他筛选", () => {
    for (const [text, region] of [[" 华南 ", "华南"], ["Europe", "欧洲"], ["south china", "华南"], ["川西", "川西"]]) {
      assert.deepEqual(parseFilter({ q: text, region: "西藏", days: ["short", "mid"] }),
        parseFilter({ region, days: ["short", "mid"] }));
    }
    assert.equal(parseFilter({ q: "欧洲步道" }).q, "欧洲步道");
  });

  it("地区 + 难度", () => {
    assert.deepEqual(q({ regions: ["川西"], difficulties: [5] }), ["autumn-long"]);
  });

  it("搜索匹配名称与地区", () => {
    assert.deepEqual(q({ q: "十月" }), ["autumn-long"]);
    assert.deepEqual(q({ q: "甘孜" }), ["autumn-long"]);
  });

  it("搜不到就是空", () => {
    assert.deepEqual(q({ q: "不存在的路线名" }), []);
  });

  it("只看已核实会排除 needsReview 的条目", () => {
    assert.deepEqual(q({ verifiedOnly: true }), ["autumn-long", "closed-jan"]);
  });

  it("空筛选返回全部", () => {
    assert.deepEqual(q(), ["all-unknown", "autumn-long", "closed-jan"]);
  });
});

/* ────────────────────────  准入状态  ──────────────────────── */

describe("准入状态", () => {
  it("五种状态都能通过 schema 校验", () => {
    for (const s of ["open", "seasonal_closed", "temp_closed", "managed", "forbidden"]) {
      // id 必须是 kebab-case，所以把枚举里的下划线换掉
      const r = route(`st-${s.replaceAll("_", "-")}`, "状态测试", {
        permit: { ...BASE.permit, status: s },
      });
      assert.equal(r.permit.status, s);
    }
  });

  it("非法状态被 schema 拒绝", () => {
    assert.throws(() =>
      route("bad", "坏状态", { permit: { ...BASE.permit, status: "maybe_open" } }),
    );
  });

  it("seasonal_closed 只是 warn，临时闭园/管控/禁入才是 danger", () => {
    // 这条区分很重要：把"挑对月份就能去"和"现在就是去不了"用同一种红色表示，
    // 会让季节性线路被无谓地劝退。
    assert.equal(permitStatusSeverity("seasonal_closed"), "warn");
    assert.equal(permitStatusSeverity("temp_closed"), "danger");
    assert.equal(permitStatusSeverity("managed"), "danger");
    assert.equal(permitStatusSeverity("forbidden"), "danger");
    assert.equal(permitStatusSeverity("open"), "ok");
    // null 单独一档：它既不是安全也不是危险，而是"我们不知道"
    assert.equal(permitStatusSeverity(null), "unknown");
  });

  it("只有正常开放不需要占用一级视觉位置", () => {
    assert.equal(statusNeedsAttention("open"), false);
    assert.equal(statusNeedsAttention(null), true);
    assert.equal(statusNeedsAttention("temp_closed"), true);
    assert.equal(statusNeedsAttention("seasonal_closed"), true);
  });

  it("新状态字段会被写进库并可读回（防止展平时漏列）", () => {
    // closed-jan 这条 fixture 在下面被标成临时闭园，用来验证展平 → 落库 → 读回整条链路
    const back = getRouteById("closed-jan");
    assert.equal(back?.permit.status, "temp_closed");
    assert.ok(back?.permit.statusNote && back.permit.statusNote.length > 0);
  });
});

/* ────────────────────────  排除去不了的  ──────────────────────── */

describe("排除去不了的", () => {
  it("「去不了」只包含临时闭园/管控/禁入", () => {
    // seasonal_closed 是"挑对月份就能去"，不该被永久过滤掉
    assert.deepEqual([...BLOCKED_STATUSES], ["temp_closed", "managed", "forbidden"]);
    assert.equal((BLOCKED_STATUSES as readonly string[]).includes("seasonal_closed"), false);
  });

  it("勾上之后排除临时闭园的路线", () => {
    assert.deepEqual(q({ excludeBlocked: true }), ["all-unknown", "autumn-long"]);
  });

  it("未核实的路线绝不能被一起排除 —— 那是用沉默暗示「它没问题」", () => {
    /*
     * 这是 SQL 三值逻辑的回归测试。
     *
     * `permit_status NOT IN ('temp_closed', ...)` 在 permit_status 为 NULL 时
     * 结果是 NULL 而不是 TRUE，那一行会被 WHERE 悄悄丢掉。
     * fixture 里 autumn-long 和 all-unknown 的 status 都是 null，
     * 它们必须留下来。
     */
    const ids = q({ excludeBlocked: true });
    assert.ok(ids.includes("autumn-long"), "status 为 null 的路线被错误排除了");
    assert.ok(ids.includes("all-unknown"), "status 为 null 的路线被错误排除了");
    assert.ok(!ids.includes("closed-jan"), "临时闭园的路线没有被排除");
  });

  it("全链路：?enterable=1 真的会过滤（不绕过解析层）", () => {
    assert.deepEqual(
      queryRoutes(parseFilter({ enterable: "1" })).map((r) => r.id).sort(),
      ["all-unknown", "autumn-long"],
    );
    assert.equal(parseFilter({ enterable: "1" }).excludeBlocked, true);
    assert.equal(parseFilter({}).excludeBlocked, false);
  });
});

/* ────────────────────────  可用性判定引擎  ──────────────────────── */

/** 构造一条只用于引擎测试的路线（不写库，所以不影响其他用例） */
const availRoute = (
  id: string,
  status: string | null,
  windows: unknown[] = [],
  how: string | null = null,
) => route(id, "可用性测试线", { permit: { ...BASE.permit, status, how }, windows });

const annual = (fromMonth: number, fromDay: number, toMonth: number, toDay: number, level = "blocked") => ({
  level,
  span: { type: "annual", fromMonth, fromDay, toMonth, toDay },
  reason: "测试用年度时段",
  sourceUrl: null,
  scope: null,
});

const dates = (from: string, to: string | null, level = "blocked") => ({
  level,
  span: { type: "dates", from, to },
  reason: "测试用一次性时段",
  sourceUrl: null,
  scope: null,
});

describe("日期运算", () => {
  it("加减天数能跨月跨年", () => {
    assert.equal(addDays("2026-10-30", 3), "2026-11-02");
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(addDays("2026-01-01", -1), "2025-12-31");
  });

  it("闰年 2 月 29 日算得对", () => {
    // 2028 是闰年
    assert.equal(addDays("2028-02-28", 1), "2028-02-29");
    assert.equal(addDays("2028-02-29", 1), "2028-03-01");
    // 2026 不是闰年
    assert.equal(addDays("2026-02-28", 1), "2026-03-01");
  });

  it("dateRange 是闭区间", () => {
    assert.deepEqual(dateRange("2026-10-01", "2026-10-03"), [
      "2026-10-01",
      "2026-10-02",
      "2026-10-03",
    ]);
    assert.deepEqual(dateRange("2026-10-01", "2026-10-01"), ["2026-10-01"]);
  });

  it("dateRange 有上限保护，不会被巨大区间拖死", () => {
    const r = dateRange("2026-01-01", "2099-01-01");
    assert.equal(r.length, 400);
  });

  it("isValidISODate 拒绝不存在的日期", () => {
    assert.equal(isValidISODate("2026-10-05"), true);
    assert.equal(isValidISODate("2026-02-30"), false);
    assert.equal(isValidISODate("2026-13-01"), false);
    assert.equal(isValidISODate("2026/10/05"), false);
  });
});

describe("时段覆盖", () => {
  it("annual 普通区间", () => {
    const s = { type: "annual" as const, fromMonth: 3, fromDay: 1, toMonth: 5, toDay: 31 };
    assert.equal(spanCovers(s, "2026-04-15"), true);
    assert.equal(spanCovers(s, "2026-03-01"), true);
    assert.equal(spanCovers(s, "2026-05-31"), true);
    assert.equal(spanCovers(s, "2026-06-01"), false);
    assert.equal(spanCovers(s, "2026-02-28"), false);
  });

  it("annual 跨年区间（11-01 ~ 次年 05-31）", () => {
    // 这是防火期最常见的形态：起 > 止，表示跨年
    const s = { type: "annual" as const, fromMonth: 11, fromDay: 1, toMonth: 5, toDay: 31 };
    assert.equal(spanCovers(s, "2026-11-01"), true);
    assert.equal(spanCovers(s, "2026-12-25"), true);
    assert.equal(spanCovers(s, "2026-01-15"), true); // 落在「次年」那一半
    assert.equal(spanCovers(s, "2026-05-31"), true);
    assert.equal(spanCovers(s, "2026-06-01"), false);
    assert.equal(spanCovers(s, "2026-10-31"), false);
  });

  it("dates 闭区间", () => {
    const s = { type: "dates" as const, from: "2026-09-26", to: "2026-10-10" };
    assert.equal(spanCovers(s, "2026-09-26"), true);
    assert.equal(spanCovers(s, "2026-10-10"), true);
    assert.equal(spanCovers(s, "2026-09-25"), false);
    assert.equal(spanCovers(s, "2026-10-11"), false);
  });

  it("dates 的 to=null 是「恢复时间未公告」，覆盖其后的所有日期", () => {
    // 冈仁波齐 2026-09-26 闭园至今未恢复，这正是这个语义
    const s = { type: "dates" as const, from: "2026-09-26", to: null };
    assert.equal(spanCovers(s, "2026-09-25"), false);
    assert.equal(spanCovers(s, "2026-09-26"), true);
    assert.equal(spanCovers(s, "2027-06-01"), true);
  });
});

describe("可用性判定", () => {
  it("正常开放且无时段冲突 → 可以进", () => {
    const r = availRoute("av-open", "open");
    assert.equal(availabilityFor(r, "2026-10-20", 3).verdict, "open");
  });

  it("行政管控即使没有时段命中也是「需手续」，不是「可以进」", () => {
    // 这条很关键：没有时段冲突 ≠ 没有门槛
    const r = availRoute("av-managed", "managed", [], "需向保护区管理局报备");
    const a = availabilityFor(r, "2026-10-20", 3);
    assert.equal(a.verdict, "restricted");
    assert.ok(a.reasons.some((x) => x.includes("报备")), "应把手序说明带进理由");
  });

  it("禁止进入 → 不可进", () => {
    assert.equal(availabilityFor(availRoute("av-forbidden", "forbidden"), "2026-10-20", 3).verdict, "blocked");
  });

  it("状态未核实 → 无法判断，而不是「没问题」", () => {
    const a = availabilityFor(availRoute("av-null", null), "2026-10-20", 3);
    assert.equal(a.verdict, "unknown");
    assert.ok(a.reasons.some((x) => x.includes("不等于")));
  });

  it("临时闭园必须靠时段回答具体日期，不能拿「现在闭园」回答七月的提问", () => {
    // 这是整个引擎最重要的一条设计：permit.status 是「当下状态」，不是「性质」
    const r = availRoute("av-temp", "temp_closed", [dates("2026-09-26", null)]);
    assert.equal(availabilityFor(r, "2026-10-05", 3).verdict, "blocked", "闭园期内应不可进");
    assert.equal(availabilityFor(r, "2025-07-01", 3).verdict, "open", "闭园开始之前应判为可进");
  });

  it("临时闭园但完全没有时段数据 → 无法判断（既不是 open 也不是 blocked）", () => {
    const a = availabilityFor(availRoute("av-temp-nodata", "temp_closed"), "2026-10-20", 3);
    assert.equal(a.verdict, "unknown");
    assert.ok(a.unknownReason?.includes("没有可结构化的时段数据"));
  });

  it("季节性封山在非封山季应判为可进", () => {
    const r = availRoute("av-seasonal", "seasonal_closed", [annual(11, 1, 5, 31)]);
    assert.equal(availabilityFor(r, "2026-07-15", 3).verdict, "open");
    assert.equal(availabilityFor(r, "2027-01-15", 3).verdict, "blocked");
  });

  it("行程区间取最严的一天 —— 5 天里有一天踩线，整个行程就不可行", () => {
    const r = availRoute("av-worst", "open", [dates("2026-10-22", "2026-10-23", "blocked")]);
    assert.equal(availabilityFor(r, "2026-10-20", 5).verdict, "blocked");
    assert.equal(availabilityFor(r, "2026-10-19", 3).verdict, "open", "区间不重叠时不应误伤");
  });

  it("禁行日不能被同一行程里的未知日盖住（真实反例：长穿毕 2027-02-25）", () => {
    /*
      真实反例：长坪沟—毕棚沟 2027-02-25 出发走 5 天，前 4 天逐日「不可进入」、
      最后 1 天「未知」。旧代码取 LEVEL 最大值（unknown=4 > blocked=3），
      整段被输出成「无法判断」—— 等于把库里的禁令藏起来。
    */
    const raw = fs.readFileSync(
      path.join(process.cwd(), "data/routes/changpinggou-bipenggou-traverse.json"),
      "utf8",
    );
    const r = RouteSchema.parse(JSON.parse(raw));
    const a = availabilityFor(r, "2027-02-25", 5);
    assert.equal(a.perDay.filter((d) => d.verdict === "blocked").length, 4);
    assert.equal(a.perDay.at(-1)?.verdict, "unknown");
    assert.equal(a.verdict, "blocked", "已知禁行应压过未知");
    assert.ok(
      a.reasons.some((x) => x.includes("未知")),
      "未知的那几天仍要如实说明，不能假装都核实过",
    );
  });

  it("基础准入未知时，已生效的禁令仍决定当天和整个行程", () => {
    const r = availRoute("av-null-closed", null, [dates("2026-10-21", "2026-10-21")]);
    const a = availabilityFor(r, "2026-10-20", 2);
    assert.deepEqual(a.perDay.map((d) => d.verdict), ["unknown", "blocked"]);
    assert.equal(a.perDay[1].unknownReason, null);
    assert.equal(a.verdict, "blocked");
    assert.match(a.reasons[0], /10 月 21 日/);
  });

  it("暂停的行程只提示核实，已知禁行日优先，不能推荐替代日期", () => {
    const r = availRoute("av-suspended", "managed", [dates("2026-10-23", "2026-10-23")]);
    r.permit.itinerarySuspended = true;
    const a = availabilityFor(r, "2026-10-20", 3);
    assert.equal(a.verdict, "unknown");
    assert.equal(a.reasons[0], r.trail.summary);
    assert.equal(availabilityFor(r, "2026-10-20", 4).verdict, "blocked");
    assert.deepEqual(recommendedWindows(r, "2026-10-20", 3, "zh", 1, 10), []);
    r.permit.status = "forbidden";
    assert.equal(availabilityFor(r, "2026-10-20", 1).verdict, "blocked");
  });

  it("西高地之路跨核实期限，不能凭首日判定 5 天可进，也不能推荐该窗口", () => {
    const raw = fs.readFileSync(path.join(process.cwd(), "data/routes/west-highland-way.json"), "utf8");
    const r = RouteSchema.parse(JSON.parse(raw));
    const a = availabilityFor(r, "2027-02-19", 5);
    assert.deepEqual(a.perDay.map((d) => d.verdict), ["open", "unknown", "unknown", "unknown", "unknown"]);
    assert.equal(a.verdict, "unknown");
    assert.match(a.headline, /5 天中有 4 天待核实/);
    assert.match(a.reasons[0], /2 月 20 日/);
    assert.doesNotMatch(a.reasons.join(""), /按正常流程进入/);
    const en = availabilityFor(r, "2027-02-19", 5, "en");
    assert.match(en.headline, /4 of 5 days/);
    assert.match(en.reasons[0], /Feb 20/);
    assert.deepEqual(recommendedWindows(r, "2027-02-19", 5, "zh", 1, 5), []);
  });

  it("部分日期未知时，保留已知风险、许可要求和办理方式", () => {
    const r = availRoute("av-mixed", "open", [
      { ...dates("2027-01-05", "2027-01-05", "advisory"), reason: "落石风险" },
      { ...dates("2027-01-06", "2027-01-06", "restricted"), reason: "营地许可" },
    ], "向管理处申请");
    const a = availabilityFor(r, "2027-01-04", 3);
    assert.equal(a.verdict, "unknown");
    assert.match(a.headline, /3 天中有 1 天待核实/);
    for (const reason of ["落石风险", "营地许可", "向管理处申请"]) {
      assert.ok(a.reasons.some((line) => line.includes(reason)), reason);
    }
  });

  it("整段都没有已知状态时判「无法判断」", () => {
    const r = availRoute("av-all-unknown", null);
    assert.equal(availabilityFor(r, "2026-10-20", 3).verdict, "unknown");
  });

  it("会说明被覆盖了几天、从哪天起", () => {
    const r = availRoute("av-count", "open", [dates("2026-10-22", "2026-10-23", "blocked")]);
    const a = availabilityFor(r, "2026-10-20", 5);
    assert.equal(a.hits.length, 1);
    assert.equal(a.hits[0].coveredDays, 2);
    assert.equal(a.hits[0].coveredFrom, "2026-10-22");
    assert.equal(a.hits[0].coveredTo, "2026-10-23");
  });

  it("advisory 是「可进但有风险」，不能被当成 blocked", () => {
    const r = availRoute("av-advisory", "open", [annual(7, 1, 8, 31, "advisory")]);
    assert.equal(availabilityFor(r, "2026-07-15", 3).verdict, "advisory");
  });

  it("restricted 时段 + open 状态 → 需手续", () => {
    const r = availRoute("av-restricted", "open", [annual(10, 1, 12, 31, "restricted")]);
    assert.equal(availabilityFor(r, "2026-11-10", 3).verdict, "restricted");
    assert.equal(availabilityFor(r, "2026-07-10", 3).verdict, "open");
  });

  it("多个约束同时命中时取最严的", () => {
    const r = availRoute("av-multi", "open", [
      annual(10, 1, 12, 31, "advisory"),
      annual(10, 1, 12, 31, "blocked"),
    ]);
    const a = availabilityFor(r, "2026-11-10", 3);
    assert.equal(a.verdict, "blocked");
    assert.equal(a.hits.length, 2, "两个约束都要报出来，不能只报最严的那个");
  });

  it("天数被夹在 1..160，防止误传把页面拖死", () => {
    const r = availRoute("av-clamp", "open");
    assert.equal(availabilityFor(r, "2026-10-20", 0).days, 1);
    assert.equal(availabilityFor(r, "2026-10-20", 9999).days, 160);
  });

  it("长线覆盖末日限制，不能止于第 60 天", () => {
    const r = availRoute("av-long", "open", [dates("2027-01-01", "2027-01-01", "blocked")]);
    assert.equal(availabilityFor(r, "2026-10-20", 60).verdict, "open");
    assert.equal(availabilityFor(r, "2026-10-20", 74).verdict, "blocked");
  });

  it("没有时段数据时会明确提示「可进」并不等于已验证", () => {
    const a = availabilityFor(availRoute("av-nodata", "open"), "2026-10-20", 3);
    assert.ok(
      a.reasons.some((x) => x.includes("不代表已验证")),
      "缺少时段数据必须显式提示，不能让「可进」读起来像已验证",
    );
  });
});

describe("常设门槛底线", () => {
  it("需要许可/证件/强制向导的线，任何一天都至少是「需手续」", () => {
    // 不加这条会有一个隐蔽的错：某条线在非封山季没有时段冲突，
    // 就被报成"可以进入" —— 但它要边防证，不可能买票就进。
    const r = route("av-floor", "底线测试", {
      permit: { ...BASE.permit, status: "open", required: true, types: ["边防证"] },
      windows: [],
    });
    assert.equal(evergreenFloor(r), 2);
    assert.equal(availabilityFor(r, "2026-10-20", 3).verdict, "restricted");
  });

  it("强制向导也算门槛", () => {
    const r = route("av-floor-guide", "底线测试", {
      permit: { ...BASE.permit, status: "open", guideRequired: "required" },
      windows: [],
    });
    assert.equal(availabilityFor(r, "2026-10-20", 3).verdict, "restricted");
  });

  it("毫无门槛的线才可能判为「可以进入」", () => {
    const r = route("av-nogate", "无门槛", {
      permit: { ...BASE.permit, status: "open", required: false, types: [], guideRequired: "not_needed" },
      windows: [],
    });
    assert.equal(availabilityFor(r, "2026-10-20", 3).verdict, "open");
  });

  it("季节性封山 + 常设门槛：非封山季应是「需手续」而不是「可以进」", () => {
    const r = route("av-seasonal-gate", "底线测试", {
      permit: { ...BASE.permit, status: "seasonal_closed", required: true, types: ["进山证"] },
      windows: [annual(11, 1, 5, 31)],
    });
    assert.equal(availabilityFor(r, "2026-07-15", 3).verdict, "restricted");
    assert.equal(availabilityFor(r, "2027-01-15", 3).verdict, "blocked");
  });
});

describe("开口时段的保鲜期", () => {
  /*
   * 「恢复时间未公告」的临时闭园如果永久生效，会得出很荒谬的结论：
   * 一次暴雪闭园让这条线 2027、2028 年全部"不可进入"。
   * 一次"临时"事件不可能持续两年 —— 那不是谨慎，是错误。
   *
   * 规则：核实日之后 90 天内仍按约束生效；超出则降级为「无法判断」。
   * 降级成 unknown 而不是"当作已解除"，因为两者都是编的。
   */
  const closed = () => availRoute("av-open-ended", "temp_closed", [dates("2026-09-26", null)]);
  // fixture 的 lastVerifiedAt = 2026-10-05

  it("核实日之后 90 天内：约束仍然生效", () => {
    assert.equal(windowState(closed(), closed().windows[0], "2026-10-06"), "applies");
    assert.equal(windowState(closed(), closed().windows[0], "2026-12-31"), "applies");
  });

  it("超过 90 天：降级为 stale，结论变成「无法判断」", () => {
    const r = closed();
    assert.equal(windowState(r, r.windows[0], "2027-06-15"), "stale");
    const a = availabilityFor(r, "2027-06-15", 3);
    assert.equal(a.verdict, "unknown", "过期的开口时段不能被继续当作 blocked");
    assert.ok(a.unknownReason?.includes("253 天"), "应说清核实日距出发日多久");
  });

  it("过期后既不能说「不可进」，也不能说「可以进」", () => {
    const a = availabilityFor(closed(), "2027-06-15", 3);
    assert.notEqual(a.verdict, "blocked");
    assert.notEqual(a.verdict, "open");
    assert.ok(a.reasons.some((x) => x.includes("不等于")));
  });

  it("有明确结束日的时段不会过期", () => {
    // 只有 to === null 的开口时段才有保鲜期问题
    const r = availRoute("av-bounded", "open", [dates("2026-09-26", "2026-10-31")]);
    assert.equal(windowState(r, r.windows[0], "2027-06-15"), "none");
    /*
      这里刻意把出发日放在核实日后 90 天**以内**。
      本用例要测的是"有时段不会过期"；而「开放状态本身」另有一条保鲜期
      （见下一组用例）。把两件事压在一个断言里，改一条规则就会误伤另一条。
    */
    assert.equal(availabilityFor(r, "2026-12-20", 3).verdict, "open");
  });

  it("保鲜期从「核实日」算起，不是从「时段起始日」算起", () => {
    // 一条两年前开始、但上周刚核实过仍关闭的约束，应该仍然生效
    const r = route("av-old-but-fresh", "保鲜期测试", {
      permit: { ...BASE.permit, status: "temp_closed" },
      windows: [dates("2024-01-01", null)],
      provenance: { ...BASE.provenance, lastVerifiedAt: "2026-10-01" },
    });
    assert.equal(windowState(r, r.windows[0], "2026-11-01"), "applies");
  });

  it("法律层面的禁入不会被一条过期的通告削弱成「无法判断」", () => {
    /*
     * 白马雪山是真实反例：status = forbidden（法律禁入，与日期无关），
     * 同时窗里有一条"老路冬季封闭"的开口时段。
     * 后者过期后如果把整条线降级成 unknown，
     * 就等于把"法律禁止进入"说成"我们不知道"——那是错的。
     *
     * 规则：过期时段只能在它的等级**严格高于**确定等级时才推翻结论。
     * 这里 3 > 3 不成立（blocked 对 blocked），所以仍是 blocked。
     */
    const r = route("av-forbidden-stale", "禁入测试", {
      permit: { ...BASE.permit, status: "forbidden" },
      windows: [dates("2026-02-12", null)],
    });
    assert.equal(availabilityFor(r, "2026-12-15", 3).verdict, "blocked");
    assert.equal(
      availabilityFor(r, "2027-02-20", 3).verdict,
      "blocked",
      "forbidden 是法律状态，不该因为一条临时通告过期而降级",
    );
  });

  it("过期的高等级时段仍能推翻一个较低的确定等级", () => {
    /*
     * 贡嘎是真实反例：防火期 restricted 命中，而 2025-11-20 的封闭令
     * 已过 90 天保鲜期。被封禁的可能性(blocked) 高于确定等级(restricted)
     * → 必须报「无法判断」，不能报「可进·需手续」。
     */
    const r = route("av-stale-overrides", "过期测试", {
      permit: { ...BASE.permit, status: "managed" },
      windows: [annual(1, 1, 6, 30, "restricted"), dates("2025-11-20", null, "blocked")],
    });
    // 保鲜期内：封闭令直接生效
    assert.equal(availabilityFor(r, "2026-11-01", 3).verdict, "blocked");
    // 保鲜期外：封闭令变成不确定，而它比防火期的 restricted 更严 → unknown
    assert.equal(availabilityFor(r, "2027-02-01", 3).verdict, "unknown");
  });

  it("过期的低等级时段不会推翻更高的确定等级", () => {
    // 过期的是 advisory（1），确定等级是 restricted（2）→ 1 > 2 不成立，不降级
    const r = route("av-stale-low", "过期测试", {
      permit: { ...BASE.permit, status: "managed" },
      windows: [dates("2025-11-20", null, "advisory")],
    });
    assert.equal(availabilityFor(r, "2027-02-01", 3).verdict, "restricted");
  });
});

describe("「正常开放」本身的保鲜期", () => {
  /*
   * ── 这一组修的是什么 ──
   *
   * 90 天保鲜期原先只作用于 `windows` 里没有结束日期的时段，
   * 而 `permit.status` 不带日期，于是 `open` 成了**永不过期**的结论：
   * 一条 2026 年核实为"正常开放"的线，到 2029 年仍然报「✓ 可以进入」。
   *
   * 15 条里只有两个"绿灯"（苍山玉带、四姑娘山大峰），
   * 恰好就是唯一两个会永不过期的 —— 而它们过期后错的方向正是危险的：
   * 说"能去"，用户订了机票才发现封山。
   *
   * 判据不是"状态旧不旧"，而是**旧了会往哪边错**。
   */

  const openRoute = (verified: string) =>
    route("av-open-stale", "开放保鲜测试", {
      permit: { ...BASE.permit, status: "open" },
      provenance: { ...BASE.provenance, lastVerifiedAt: verified },
    });

  it("核实日后 90 天内仍然报「可以进」", () => {
    const r = openRoute("2026-10-05");
    assert.equal(availabilityFor(r, "2026-10-20", 3).verdict, "open");
    assert.equal(availabilityFor(r, "2026-12-31", 3).verdict, "open", "第 87 天，仍在保鲜期内");
  });

  it("超过 90 天必须降级为「无法判断」，而不是继续说「可以进」", () => {
    const r = openRoute("2026-10-05");
    const a = availabilityFor(r, "2027-06-15", 3);
    assert.equal(a.verdict, "unknown", "开放状态过期后不能继续断言可以进");
    assert.ok(a.unknownReason?.includes("253 天"), `理由应说清距核实日多久，实际：${a.unknownReason}`);
    assert.ok(a.unknownReason?.includes("正常开放"), "理由应说明过期的是「正常开放」这个结论");
  });

  it("过期既不能说「可以进」，也不能反过来编一个「不可进」", () => {
    const a = availabilityFor(openRoute("2026-10-05"), "2027-06-15", 3);
    assert.notEqual(a.verdict, "open");
    assert.notEqual(a.verdict, "blocked");
    assert.equal(a.verdict, "unknown");
  });

  it("重新核实一次就恢复：保鲜期跟着核实日走", () => {
    const fresh = openRoute("2027-05-01");
    assert.equal(availabilityFor(fresh, "2027-06-15", 3).verdict, "open");
  });

  it("只让 open 过期：managed / forbidden 过期后仍给保守结论", () => {
    /*
      这条是方向性断言。如果哪天有人"顺手把保鲜期推广到所有状态"，
      forbidden 会从「法律禁止进入」被降级成「我们不知道」——
      那正是"法律层面的禁入不会被过期通告削弱"那条规则要防的事。
    */
    const mk = (status: string) =>
      route("av-stale-status", "状态过期测试", {
        permit: { ...BASE.permit, status },
        provenance: { ...BASE.provenance, lastVerifiedAt: "2026-10-05" },
      });

    assert.equal(availabilityFor(mk("forbidden"), "2027-06-15", 3).verdict, "blocked");
    assert.equal(availabilityFor(mk("managed"), "2027-06-15", 3).verdict, "restricted");
  });

  it("更严重的结论优先：open + 年度封山时段命中时，仍是「不可进」", () => {
    // 模拟具有固定年度禁入期的路线，独立于单季公告。
    const r = route("av-open-with-closure", "开放但封山", {
      permit: { ...BASE.permit, status: "open" },
      windows: [annual(11, 1, 4, 30, "blocked")],
    });
    assert.equal(
      availabilityFor(r, "2027-12-15", 3).verdict,
      "blocked",
      "新年份的封山期与核实日无关，不该被「开放状态过期」冲淡成 unknown",
    );
  });

  it("常设门槛优先：open + 需边防证时，过期后也不该掉成「未知」或「可以进」", () => {
    // 需手续的线本来就不是"买票就进"，保鲜期轮不到它
    const r = route("av-open-but-permit", "开放但需证件", {
      permit: { ...BASE.permit, status: "open", types: ["边防证"] },
      provenance: { ...BASE.provenance, lastVerifiedAt: "2026-10-05" },
    });
    assert.equal(availabilityFor(r, "2027-06-15", 3).verdict, "restricted");
  });

  it("过去日期的提问不受影响（保鲜期只看未来）", () => {
    const r = openRoute("2026-10-05");
    assert.equal(availabilityFor(r, "2025-07-01", 3).verdict, "open");
  });

  it("核实天数只在一处计算（卡片 / 来源区 / 准入徽标共用）", () => {
    const now = new Date("2026-10-19T00:00:00Z").getTime();
    assert.equal(daysSinceVerification("2026-10-05", now), 14);
    assert.equal(daysSinceVerification("2026-10-19", now), 0);
    assert.equal(daysSinceVerification("2026-07-21", now), 90);
    // 非法日期返回 0 而不是 NaN —— NaN 会让所有比较静默变成 false，
    // 于是"过期了"永远判不出来，这正是最难发现的那种错。
    assert.equal(daysSinceVerification("not-a-date", now), 0);
  });

  it("openStatusStale 只对 open 成立，且与判定引擎同阈值", () => {
    const mk = (status: string, verified: string) =>
      route("av-oss", "保鲜期判据", {
        permit: { ...BASE.permit, status },
        provenance: { ...BASE.provenance, lastVerifiedAt: verified },
      });

    // 第 90 天仍在保鲜期内，第 91 天过期（边界必须说清楚）
    assert.equal(openStatusStale(mk("open", "2026-10-05"), "2027-01-03"), false);
    assert.equal(openStatusStale(mk("open", "2026-10-05"), "2027-01-04"), true);
    // 其它状态一律不适用这条规则
    for (const st of ["managed", "forbidden", "temp_closed", "seasonal_closed", null]) {
      assert.equal(openStatusStale(mk(st as string, "2020-01-01"), "2029-01-01"), false, `${st} 不该走 open 保鲜期`);
    }
  });
});

/* ════════════════════  准入状态的依据链（v1.4 P1）  ════════════════════ */

describe("permit.statusSourceUrl：状态依据必须可核查", () => {
  /*
   * 为什么要约束到这个程度：
   *
   * 这个字段一旦指向 sources 里不存在的 URL，界面上就会渲染出一个
   * **点不开或不相关的核查入口** —— 看起来"有出处"，实际是假的。
   * 假的可核查入口比明确标注"未关联依据"危险得多，因为读者不会再怀疑它。
   *
   * 所以校验放在 schema 层：写数据时就炸，而不是等界面上出现一个死链。
   */

  const withBasis = (url: string | null) =>
    route("av-basis", "依据测试", {
      permit: { ...BASE.permit, status: "forbidden", statusSourceUrl: url },
    });

  it("指向 sources 里存在的 URL → 通过", () => {
    // BASE.provenance.sources[0].url = https://example.com/a
    assert.ok(withBasis("https://example.com/a"));
  });

  it("null 是合法值（说不清是哪一条就留空，不猜）", () => {
    assert.ok(withBasis(null));
    // 不给这个字段时默认 null，历史数据不需要一次性补齐
    assert.equal(route("av-basis2", "依据测试").permit.statusSourceUrl, null);
  });

  it("指向 sources 里不存在的 URL → 校验失败，并指出字段路径", () => {
    assert.throws(
      () => withBasis("https://example.com/not-in-sources"),
      (err: unknown) => {
        const msg = String(err);
        return msg.includes("不在 provenance.sources") || msg.includes("statusSourceUrl");
      },
    );
  });

  it("空字符串 / 非 URL → 拒绝", () => {
    assert.throws(() => withBasis(""));
    assert.throws(() => withBasis("not-a-url"));
  });

  it("真实数据：已关联的那些 URL 确实都在各自 sources 里", async () => {
    const fs = await import("node:fs");
    const pathMod = await import("node:path");
    const dir = pathMod.join(process.cwd(), "data", "routes");
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json"));

    let linked = 0;
    for (const f of files) {
      const raw = JSON.parse(fs.readFileSync(pathMod.join(dir, f), "utf8"));
      const url = raw.permit.statusSourceUrl;
      if (url) {
        linked++;
        const hit = raw.provenance.sources.some((s: { url: string }) => s.url === url);
        assert.ok(hit, `${raw.name} 的 statusSourceUrl 指向了不在 sources 里的链接`);
      } else {
        // 留空必须是**有理由的**：状态本身存在却不关联，要能在 statusNote 里看出原因
        assert.ok(raw.permit.status !== null, `${raw.name} 状态为空时不该有依据`);
      }
    }
    /*
      覆盖率断言：回填后不应退化。全空也能让校验"通过"，所以要盯住这个数。

      这里用**比例**而不是绝对条数：库里路线会因收录政策增删，
      写死 ">= 13" 会让一次正当的删线把测试打挂（2026-10-28 删 6 条就是这样）。
      比例同样能抓住"有人把 statusSourceUrl 全清空"这种退化。
    */
    const ratio = linked / files.length;
    assert.ok(
      ratio >= 0.85,
      `状态依据覆盖率不应退化，当前 ${linked}/${files.length}（${Math.round(ratio * 100)}%）`,
    );
  });
});

/* ────────────────────────  URL 参数解析  ──────────────────────── */

describe("URL 参数解析", () => {
  it("忽略非法枚举值而不是崩溃", () => {
    const f = parseFilter({ region: "火星", days: "forever", need: "hack", alt: "99999" });
    assert.deepEqual(f.regions, []);
    assert.deepEqual(f.days, []);
    assert.deepEqual(f.needs, []);
    assert.equal(f.minAltitude, undefined);
  });

  it("忽略越界月份", () => {
    assert.deepEqual(parseFilter({ month: ["0", "13", "5", "abc"] }).months, [5]);
  });

  it("支持单值与多值两种写法", () => {
    assert.deepEqual(parseFilter({ region: "西藏" }).regions, ["西藏"]);
    assert.deepEqual(parseFilter({ region: ["西藏", "川西"] }).regions, ["西藏", "川西"]);
  });

  it("多值里混入非法值只丢弃那一个，不影响其他的", () => {
    assert.deepEqual(parseFilter({ region: ["西藏", "四川", "云南"] }).regions, ["西藏", "云南"]);
  });

  it("空字符串的 q 视为未填", () => {
    assert.equal(parseFilter({ q: "   " }).q, undefined);
  });

  /*
   * 下面这组是回归测试。
   *
   * 背景：parseFilter 里算出了 minAltitude，却**忘了放进返回对象**，
   * 导致「海拔 5000+」这个 chip 在界面上完全失效——点了没反应，
   * 而且不报任何错。
   *
   * 为什么原来的测试没抓住：① 筛选测试直接构造 RouteFilter 对象，
   * 绕过了解析层；② 解析测试只断言非法值时 minAltitude 是 undefined，
   * 而它**永远**是 undefined，所以断言因为错误的理由通过了。
   *
   * 教训：测试通过不等于逻辑正确。断言必须能区分「对」和「碰巧对」。
   */
  it("海拔参数必须真的被解析出来（曾经漏掉过）", () => {
    assert.equal(parseFilter({ alt: "4000" }).minAltitude, 4000);
    assert.equal(parseFilter({ alt: "5000" }).minAltitude, 5000);
  });

  it("缺失或非法的海拔参数不产生 minAltitude", () => {
    assert.equal(parseFilter({}).minAltitude, undefined);
    assert.equal(parseFilter({ alt: "99999" }).minAltitude, undefined);
    assert.equal(parseFilter({ alt: "abc" }).minAltitude, undefined);
  });

  it("全链路：URL 参数 → SQL → 结果（不绕过解析层）", () => {
    // 海拔 5000+ 只应命中最高海拔 5000 的那条；4900 的与未知的都要被排除
    assert.deepEqual(
      queryRoutes(parseFilter({ alt: "5000" })).map((r) => r.id).sort(),
      ["closed-jan"],
    );
    assert.deepEqual(
      queryRoutes(parseFilter({ alt: "4000" })).map((r) => r.id).sort(),
      ["autumn-long", "closed-jan"],
    );
    // 顺带覆盖其他 chip 的全链路，防止同类"解析层丢字段"的问题再次发生
    assert.deepEqual(queryRoutes(parseFilter({ days: "mid" })).map((r) => r.id).sort(), ["autumn-long"]);
    assert.deepEqual(queryRoutes(parseFilter({ need: "guide" })).map((r) => r.id).sort(), ["closed-jan"]);
    assert.deepEqual(queryRoutes(parseFilter({ region: "西藏" })).map((r) => r.id).sort(), ["closed-jan"]);
  });
});

/* ────────────────────────  天气源适配（MET Norway）  ──────────────────────── */

/**
 * 备选天气源的解析逻辑。
 *
 * 这段是**纯函数**，所以可以直接测 —— 而它恰恰是最容易静默出错的地方：
 * 符号映射错了，界面上显示"晴"而实际该显示"大雪"，页面不会报任何错。
 *
 * 之所以不去测完整的 fetch：那是网络调用，放进单元测试只会让 `pnpm test`
 * 变得又慢又飘。端到端的部分留给 e2e。
 */
describe("天气源适配：MET Norway symbol_code → WMO", () => {
  it("常见天气码映射正确", () => {
    assert.equal(symbolToWmo("clearsky_day"), 0);
    assert.equal(symbolToWmo("clearsky_night"), 0);
    assert.equal(symbolToWmo("fair_day"), 1);
    assert.equal(symbolToWmo("partlycloudy_night"), 2);
    assert.equal(symbolToWmo("cloudy"), 3);
    assert.equal(symbolToWmo("fog"), 45);
  });

  it("降水类要区分雨、雪、雨夹雪和雷暴", () => {
    assert.equal(symbolToWmo("lightrain"), 61);
    assert.equal(symbolToWmo("rain"), 63);
    assert.equal(symbolToWmo("heavyrain"), 65);
    assert.equal(symbolToWmo("sleet"), 66);
    assert.equal(symbolToWmo("lightsnow"), 71);
    assert.equal(symbolToWmo("snow"), 73);
    assert.equal(symbolToWmo("heavysnow"), 75);
    assert.equal(symbolToWmo("rainshowers_day"), 81);
    assert.equal(symbolToWmo("lightsnowshowers_day"), 85);
    assert.equal(symbolToWmo("rainandthunder"), 95);
  });

  it("_day / _night / _polartwilight 后缀不影响结果", () => {
    assert.equal(symbolToWmo("snowshowers_day"), symbolToWmo("snowshowers_night"));
    assert.equal(symbolToWmo("partlycloudy_polartwilight"), 2);
  });

  it("认不出的符号退回「阴」，而不是编一个具体天气", () => {
    // 宁可显示"阴"这种模糊但不会错的，也不要猜成"晴"
    assert.equal(symbolToWmo("some_future_symbol_2027"), 3);
  });
});

describe("逐日资料与轨迹", () => {
  const route = availRoute("daily", "open");
  const day = { day: 1, distanceKm: 12, ascentM: null, maxAltM: null, campAltM: null, campName: null, note: null };
  const trip = { intensity: { ...route.intensity, daysMin: 2 }, altitudeProfile: [day, { ...day, day: 2 }] };

  it("仅连续且完整的主线记录参与定位", () => {
    assert.equal(mappedDays(trip).length, 2);
    assert.equal(mappedDays({ ...trip, exampleItinerary: true }).length, 0);
    assert.equal(mappedDays({ ...trip, altitudeProfile: [{ ...day, day: 11 }] }).length, 0);
    assert.ok(partialDays({ ...trip, altitudeProfile: [day, { ...day, day: 3 }] }));
    assert.equal(mappedDays({ ...trip, altitudeProfile: [day, { ...day, day: 2, distanceKm: null }, { ...day, day: 3 }] }).length, 0);
  });
});
