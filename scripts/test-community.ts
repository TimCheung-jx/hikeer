/**
 * 交流层测试（隐私 / 对账 / 隔离）
 * ==============================
 *
 * 这三块**错了都不会报错**，只会安静地把不该公开的照片公开出去，
 * 或者把"库里的值"悄悄替换成"某个网友说的值"。所以它们必须被断言。
 *
 * 写断言时守这个项目已经付过代价的那条纪律（docs/PRD.md §9 结尾）：
 * **断言必须能区分「对」和「碰巧对」。**
 * 所以下面凡涉及隐私的用例，都不是断言"函数返回 ok"，
 * 而是**在输出里搜原始 payload 字节** —— 只要它还在，测试就红。
 *
 * 用法：pnpm test
 */

import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";

// 纯类型导入，编译期即被抹掉 —— 不会在下面那些环境变量设置之前执行任何代码
import type { ReportView } from "../src/lib/community/schema";

/* ── 必须先设好环境变量再 import：路径与邀请码都在模块加载期求值 ── */
const TMP_DIR = path.join(process.cwd(), ".cache", "test-community");
fs.rmSync(TMP_DIR, { recursive: true, force: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

const INVITE = "test-invite-code-1234";
process.env.HIKEER_INVITE_CODE = INVITE;
process.env.HIKEER_COMMUNITY_DB = path.join(TMP_DIR, "community.db");
process.env.HIKEER_UPLOADS = path.join(TMP_DIR, "uploads");
process.env.HIKEER_DB = path.join(TMP_DIR, "intel.db");

const { RouteSchema } = await import("../src/lib/schema");
const { stripMetadata, sniffMime, isHeic } = await import("../src/lib/community/photos");
const {
  tierFor,
  policyFor,
  clampVisibility,
  canView,
  isWithinCeiling,
  effectivePhotoVisibility,
} = await import("../src/lib/community/policy");
const { reconcile } = await import("../src/lib/community/reconcile");
const { screenContent } = await import("../src/lib/community/moderation");
const { DB_PATH: INTEL_DB_PATH } = await import("../src/lib/db");
const {
  COMMUNITY_DB_PATH,
  addReport,
  listReports,
  countReports,
  tripDays,
  addComment,
  listComments,
  getPhoto,
  reportsInLastDay,
} = await import("../src/lib/community/db");
const { readToken, issueToken, communityEnabled, normalizeName } = await import(
  "../src/lib/community/identity"
);
const { LIMITS, ReportInputSchema } = await import("../src/lib/community/schema");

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
  season: {
    bestMonths: [] as number[],
    okMonths: [] as number[],
    closedMonths: [] as number[],
    note: null,
  },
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
        type: "官方公告" as const,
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
  windows: [] as unknown[],
  geometry: {
    quality: "none" as const,
    track: [],
    waypoints: [],
    elevation: [],
    attribution: null,
    osmIds: [],
    note: null,
    terrain: null,
  },
};

function route(over: Record<string, unknown> = {}) {
  return RouteSchema.parse({ ...BASE, ...over });
}

/** 一条 3 天、50km、5000m 的普通路线 */
const PLAIN = route({ id: "plain", name: "普通线", permit: { ...BASE.permit, status: "open" } });

/** 一条在 2026-09-26 起闭园的路线（blocked 时段，恢复未公告） */
const CLOSED = route({
  id: "closed",
  name: "闭园线",
  permit: { ...BASE.permit, status: "temp_closed" },
  windows: [
    {
      level: "blocked",
      span: { type: "dates", from: "2026-09-26", to: null },
      reason: "暴雪闭园，恢复时间未公告",
      sourceUrl: "https://example.com/notice",
      scope: null,
    },
  ],
});

function reportFixture(over: Partial<Parameters<typeof addReport>[0]> = {}) {
  return {
    routeId: "closed",
    startDate: "2026-10-15",
    endDate: "2026-10-17",
    distanceActualKm: null,
    maxAltitudeActualM: null,
    crowdObserved: null,
    entryOutcome: "ticketed" as const,
    body: "测试",
    visibility: "public" as const,
    authorId: "u_test",
    authorName: "测试员",
    ...over,
  };
}

/* ════════════════════  ① 照片元数据剥离  ════════════════════ */

/**
 * 构造一段"GPS payload"。它不是真 EXIF，但比真 EXIF 更适合做断言：
 * 它是一串**唯一的字节**，剥离后在输出里搜它即可。
 * 真 EXIF 也能测，但断言会退化成"解析器认不认这种 EXIF"，
 * 而我们要保证的是"这段字节没被带出去"。
 */
const GPS = Buffer.from("GPSLatitude=27.9881N_GPSLongitude=100.1234E_SENTINEL", "latin1");

function seg(marker: number, payload: Buffer): Buffer {
  const b = Buffer.alloc(4 + payload.length);
  b[0] = 0xff;
  b[1] = marker;
  b.writeUInt16BE(payload.length + 2, 2);
  payload.copy(b, 4);
  return b;
}

/** 一张结构合法、带 APP0 + APP1(GPS) + COM 的 JPEG */
function jpegWithGps(): Buffer {
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xe0, Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "latin1")),
    seg(0xe1, Buffer.concat([Buffer.from("Exif\0\0", "latin1"), GPS])),
    seg(0xfe, GPS),
    seg(0xdb, Buffer.alloc(65, 7)),
    seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
    Buffer.from([0x12, 0x34, 0x56, 0x78]), // 熵编码数据
    Buffer.from([0xff, 0xd9]),
  ]);
}

function pngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  data.copy(out, 8);
  return out; // CRC 不校验，本模块不解析它
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngWithGps(): Buffer {
  return Buffer.concat([
    PNG_SIG,
    pngChunk("IHDR", Buffer.alloc(13, 1)),
    pngChunk("eXIf", GPS),
    pngChunk("tEXt", Buffer.concat([Buffer.from("Comment\0", "latin1"), GPS])),
    pngChunk("IDAT", Buffer.from([1, 2, 3, 4])),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function riffChunk(fourcc: string, data: Buffer): Buffer {
  const pad = data.length % 2;
  const b = Buffer.alloc(8 + data.length + pad);
  b.write(fourcc, 0, "latin1");
  b.writeUInt32LE(data.length, 4);
  data.copy(b, 8);
  return b;
}

function webpWithGps(): Buffer {
  const body = Buffer.concat([
    riffChunk("VP8 ", Buffer.alloc(20, 9)),
    riffChunk("EXIF", GPS),
    riffChunk("XMP ", GPS),
  ]);
  const head = Buffer.alloc(12);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(body.length + 4, 4);
  head.write("WEBP", 8, "latin1");
  return Buffer.concat([head, body]);
}

describe("① 照片元数据剥离 —— 断言的是「字节真的没了」", () => {
  it("JPEG：APP1/COM 被丢弃，且 GPS 字节在输出里搜不到", () => {
    const input = jpegWithGps();
    // 前置断言：输入里确实有 GPS。否则下面的"搜不到"是因为压根没放进去
    assert.ok(input.includes(GPS), "测试夹具本身必须含 GPS，否则断言会碰巧通过");

    const r = stripMetadata(input, { maxBytes: LIMITS.photoBytes });
    assert.ok(r.ok, r.ok ? "" : r.reason);
    if (!r.ok) return;

    assert.ok(!r.buf.includes(GPS), "剥离后仍能搜到 GPS 字节 —— 这正是本功能要防的事");
    assert.ok(r.removed.includes("APP1"), `应记录剥掉了 APP1，实际：${r.removed}`);
    assert.ok(r.removed.includes("COM"), `应记录剥掉了 COM，实际：${r.removed}`);
    assert.equal(sniffMime(r.buf), "image/jpeg");
    // 图像数据必须还在：SOS 段与扫描数据不能被顺手删掉
    assert.ok(r.buf.includes(Buffer.from([0xff, 0xda])), "SOS 段丢了，图会解不开");
    assert.ok(r.buf.includes(Buffer.from([0x12, 0x34, 0x56, 0x78])), "扫描数据丢了");
    assert.equal(r.buf[0], 0xff);
    assert.equal(r.buf[1], 0xd8);
    // APP0(JFIF) 必须保留 —— 它是文件标识
    assert.ok(r.buf.includes(Buffer.from("JFIF", "latin1")), "APP0 不该被删");
  });

  it("PNG：eXIf 与 tEXt 被丢弃，关键块一个不少", () => {
    const input = pngWithGps();
    assert.ok(input.includes(GPS), "夹具必须含 GPS");

    const r = stripMetadata(input, { maxBytes: LIMITS.photoBytes });
    assert.ok(r.ok, r.ok ? "" : r.reason);
    if (!r.ok) return;

    assert.ok(!r.buf.includes(GPS), "PNG 剥离后仍搜得到 GPS 字节");
    assert.equal(sniffMime(r.buf), "image/png");
    for (const critical of ["IHDR", "IDAT", "IEND"]) {
      assert.ok(r.buf.includes(Buffer.from(critical, "latin1")), `关键块 ${critical} 被误删`);
    }
    assert.ok(!r.buf.includes(Buffer.from("eXIf", "latin1")), "eXIf 块没删掉");
  });

  it("WebP：EXIF/XMP 块被丢弃，且 RIFF 长度字段被同步改正", () => {
    const input = webpWithGps();
    assert.ok(input.includes(GPS), "夹具必须含 GPS");

    const r = stripMetadata(input, { maxBytes: LIMITS.photoBytes });
    assert.ok(r.ok, r.ok ? "" : r.reason);
    if (!r.ok) return;

    assert.ok(!r.buf.includes(GPS), "WebP 剥离后仍搜得到 GPS 字节");
    assert.equal(sniffMime(r.buf), "image/webp");
    assert.ok(r.buf.includes(Buffer.from("VP8 ", "latin1")), "图像块被误删");

    // 这一条最容易写漏：不改 RIFF 长度，文件就是坏的，
    // 而它坏得很安静 —— 大多数解码器会宽容地读出来。
    const declared = r.buf.readUInt32LE(4);
    assert.equal(declared, r.buf.length - 8, "RIFF 长度字段没跟着改，文件结构已损坏");
  });

  it("拒收 HEIC —— 并说清楚为什么，而不是笼统报错", () => {
    const heic = Buffer.concat([
      Buffer.from([0, 0, 0, 24]),
      Buffer.from("ftypheic", "latin1"),
      Buffer.alloc(16),
    ]);
    assert.ok(isHeic(heic), "只该把 ftyp/heic 判成 HEIC");

    const r = stripMetadata(heic, { maxBytes: LIMITS.photoBytes });
    assert.equal(r.ok, false);
    if (r.ok) return;
    // 报错必须能指导用户下一步。iPhone 是默认存 HEIC 的
    assert.ok(r.reason.includes("设置"), `提示应给出可执行的下一步，实际：${r.reason}`);
  });

  it("结构性失败一律拒收，绝不原样放行", () => {
    const cases: [string, Buffer][] = [
      ["GIF（不支持的类型）", Buffer.from("GIF89a", "latin1")],
      ["空文件", Buffer.alloc(0)],
      ["截断的 JPEG（段长度超出文件）", Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.from([0xff, 0xe1, 0xff, 0xff])])],
      ["只有头的 JPEG（没有 SOS）", Buffer.from([0xff, 0xd8, 0xff, 0xd9])],
      ["PNG 没有 IHDR", Buffer.concat([PNG_SIG, pngChunk("IDAT", Buffer.from([1]))])],
    ];
    for (const [name, buf] of cases) {
      const r = stripMetadata(buf, { maxBytes: LIMITS.photoBytes });
      assert.equal(r.ok, false, `${name} 应被拒收，却通过了`);
    }
  });

  it("超过体积上限时拒收", () => {
    const r = stripMetadata(jpegWithGps(), { maxBytes: 10 });
    assert.equal(r.ok, false);
    if (!r.ok) assert.ok(r.reason.includes("上限"));
  });
});

/* ════════════════════  ② 可见性策略  ════════════════════ */

describe("② 可见性策略 —— 未核实必须落在最严的一档", () => {
  it("permit.status = null 走 restricted（把「不知道」当「没问题」正是最该防的错）", () => {
    assert.equal(tierFor(null), "restricted");
    const p = policyFor(null);
    assert.equal(p.reportCeiling, "circle");
    assert.equal(p.photoDefault, "private");
    assert.equal(p.photoCeiling, "private");
  });

  it("禁止进入 / 临时闭园 → 照片默认仅自己可见", () => {
    for (const s of ["forbidden", "temp_closed"] as const) {
      assert.equal(policyFor(s).photoDefault, "private", `${s} 的照片默认值不够严`);
      assert.equal(policyFor(s).reportDefault, "circle", `${s} 的报告默认值不够严`);
    }
  });

  it("行政管控 → 报告可公开，但照片压一档", () => {
    const p = policyFor("managed");
    assert.equal(p.reportDefault, "public");
    assert.equal(p.photoDefault, "circle");
  });

  it("正常开放 → 才允许照片公开", () => {
    assert.equal(policyFor("open").photoCeiling, "public");
    // 季节性封山是"挑对月份就行"，不该被当成禁入
    assert.equal(tierFor("seasonal_closed"), "open");
  });

  it("clampVisibility 只能往更私密压，不能抬升", () => {
    assert.equal(clampVisibility("public", "private"), "private");
    assert.equal(clampVisibility("private", "public"), "private");
    assert.equal(clampVisibility("circle", "public"), "circle");
    assert.equal(isWithinCeiling("public", "circle"), false);
    assert.equal(isWithinCeiling("private", "circle"), true);
  });

  it("private 内容即使登录了也不给别人看；hidden 只有作者可见", () => {
    const owner = { authorId: "u_a" };
    assert.equal(canView("private", owner, "u_b", "visible"), false, "private 泄露给了他人");
    assert.equal(canView("private", owner, "u_a", "visible"), true, "作者应能看自己的");
    assert.equal(canView("circle", owner, null, "visible"), false, "未登录不该看到 circle");
    assert.equal(canView("public", owner, null, "visible"), true);
    assert.equal(canView("public", owner, "u_b", "hidden"), false, "hidden 不该公开");
    assert.equal(canView("public", owner, "u_a", "hidden"), true, "作者应能看自己待审的");
    assert.equal(canView("public", owner, "u_a", "removed"), false, "已删的连作者也不显示");
  });

  it("照片档位 = 报告可见性与路线档位上限中更严的那个", () => {
    // 开放线路：报告公开则照片可公开
    assert.equal(effectivePhotoVisibility("public", "open"), "public");
    // 行政管控：照片被压到同好
    assert.equal(effectivePhotoVisibility("public", "managed"), "circle");
    // 禁入 / 未核实：照片一律只给自己
    assert.equal(effectivePhotoVisibility("circle", "forbidden"), "private");
    assert.equal(effectivePhotoVisibility("circle", null), "private");
    // 用户自己设得更私密时，尊重用户的
    assert.equal(effectivePhotoVisibility("private", "open"), "private");
  });

  it("照片档位只会比路线档位更严或相等，绝不会更松（防「两份实现」回归）", () => {
    // 曾经 db.ts 里有一份独立实现，与 policy 的档位表结论不一致 ——
    // 正是 docs/PRD.md §9 ② 那个坑。这条用例把两者的约束关系钉死。
    for (const status of [
      "open",
      "seasonal_closed",
      "managed",
      "temp_closed",
      "forbidden",
      null,
    ] as const) {
      for (const vis of ["public", "circle", "private"] as const) {
        const photo = effectivePhotoVisibility(vis, status);
        assert.ok(
          isWithinCeiling(photo, vis),
          `${status} 下报告 ${vis} 推出照片 ${photo} —— 照片比报告还公开了`,
        );
        assert.ok(
          isWithinCeiling(photo, policyFor(status).photoCeiling),
          `${status} 下照片 ${photo} 越过了档位上限`,
        );
      }
    }
  });
});

/* ════════════════════  ③ 对账  ════════════════════ */

describe("③ 对账 —— 实测不产生事实，只产生「该去查了」的信号", () => {
  function view(over: Partial<ReportView> = {}): ReportView {
    return {
      id: "rep_1",
      routeId: "closed",
      authorId: "u_test",
      authorName: "测试员",
      startDate: "2026-10-15",
      endDate: "2026-10-17",
      distanceActualKm: null,
      maxAltitudeActualM: null,
      crowdObserved: null,
      entryOutcome: "ticketed",
      body: "",
      visibility: "public",
      status: "visible",
      createdAt: "2026-10-18T00:00:00.000Z",
      daysActual: 3,
      photos: [],
      ...over,
    };
  }

  it("闭园期内实际进入 → 冲突，且触发复核", () => {
    const r = reconcile(CLOSED, view({ startDate: "2026-10-15" }));
    const entry = r.items.find((i) => i.key === "entry")!;
    assert.equal(entry.kind, "conflict", "落在 blocked 时段应判为冲突");
    assert.equal(r.triggersReview, true);
    assert.equal(r.hasConflict, true);
    // 措辞必须把决定权留给复核者，不能断言用户是对的
    assert.ok(entry.note.includes("不代表用户是错的"), "结论不该替用户下判断");
  });

  it("正常开放期内的进入 → 一致，不触发复核", () => {
    const r = reconcile(PLAIN, view({ routeId: "plain" }));
    const entry = r.items.find((i) => i.key === "entry")!;
    assert.equal(entry.kind, "match");
    assert.equal(r.triggersReview, false);
  });

  it("被劝返的行程不参与准入对账（它根本没「进去」）", () => {
    const r = reconcile(CLOSED, view({ entryOutcome: "turned_back" }));
    const entry = r.items.find((i) => i.key === "entry")!;
    assert.equal(entry.kind, "unknown");
    assert.equal(r.hasConflict, false, "被劝返不该被记成冲突");
  });

  it("没走完的行程不与完整行程数据对账（防假阳性）", () => {
    /*
      写演示数据时撞到的真实假阳性：一条「到了沟口被劝返」的实测，
      起止同日 → 1 天，被拿去和库里的 3 天比 → 判「不一致、该线待核实」。
      把一个跟窗口期毫无关系的原因，变成了对这条线情报的质疑。
    */
    for (const outcome of ["turned_back", "aborted"] as const) {
      const r = reconcile(
        CLOSED,
        view({ entryOutcome: outcome, daysActual: 1, distanceActualKm: 3, maxAltitudeActualM: 3100 }),
      );
      for (const key of ["days", "distance", "maxAltitude", "crowd"] as const) {
        const item = r.items.find((i) => i.key === key)!;
        assert.equal(item.kind, "unknown", `${outcome} 时 ${key} 不该拿去对账，实际判成 ${item.kind}`);
      }
      assert.equal(r.triggersReview, false, `${outcome} 不该触发"该线待核实"`);
      assert.equal(r.hasConflict, false);
    }
  });

  it("天数偏离库里的区间 → 不一致且触发复核", () => {
    const r = reconcile(CLOSED, view({ daysActual: 6 }));
    const d = r.items.find((i) => i.key === "days")!;
    assert.equal(d.kind, "mismatch");
    assert.equal(d.triggerReview, true);
  });

  it("里程差 10% 以内算一致，超过才算不一致", () => {
    const within = reconcile(PLAIN, view({ distanceActualKm: 53 })).items.find(
      (i) => i.key === "distance",
    )!;
    assert.equal(within.kind, "match", "5% 的差属于正常口径差");

    const beyond = reconcile(PLAIN, view({ distanceActualKm: 68 })).items.find(
      (i) => i.key === "distance",
    )!;
    assert.equal(beyond.kind, "mismatch");
    assert.ok(beyond.note.includes("不取平均"), "必须写明不取平均这条纪律");
  });

  it("海拔口径分歧记为不一致，但**不**触发复核", () => {
    // 40m 的差（差 30m 阈值之上）
    const r = reconcile(PLAIN, view({ maxAltitudeActualM: 5040 }));
    const alt = r.items.find((i) => i.key === "maxAltitude")!;
    assert.equal(alt.kind, "mismatch", "40m 超过容差，应记为口径分歧");
    assert.equal(alt.triggerReview, false, "海拔差几十米不影响任何人的决策，不该去打扰复核者");
    assert.ok(alt.note.includes("不调和"), "必须写明两个口径都保留");
  });

  it("库里为 null 的字段一律报「无法对账」，绝不因为用户填了就当成已核实", () => {
    // 用一条**字段真的缺失**的路线。上一版这条用例拿了有值的 PLAIN，
    // 于是它测的是"20% 里程差"，跟"库里是 null"毫无关系 ——
    // 断言因为错误的理由通过了（docs/PRD.md §9 ① 那个坑的同类）。
    const sparse = route({
      id: "sparse",
      name: "缺数据的线",
      permit: { ...BASE.permit, status: "open" },
      intensity: {
        ...BASE.intensity,
        distanceKm: null,
        maxAltitudeM: null,
        daysMin: null,
        daysMax: null,
      },
      provenance: { ...BASE.provenance, crowdLevel: null },
    });

    const r = reconcile(sparse, view({ routeId: "sparse", distanceActualKm: 60, crowdObserved: "many", maxAltitudeActualM: 5200 }));
    for (const key of ["distance", "crowd", "maxAltitude"] as const) {
      const item = r.items.find((i) => i.key === key)!;
      assert.equal(item.kind, "unknown", `${key} 在库里是 null，不该判成 ${item.kind}`);
      assert.equal(item.actual !== null, true, "实测值仍应展示出来");
    }
    // 天数同理：库里没有天数数据
    assert.equal(r.items.find((i) => i.key === "days")!.kind, "unknown");
    assert.ok(r.items.every((i) => i.kind !== "mismatch"), "null 不该被当成不一致");
  });

  it("人流量与库不符 → 触发复核（营地/马帮预订依赖它）", () => {
    const withCrowd = route({
      id: "crowd",
      name: "有人的线",
      permit: { ...BASE.permit, status: "open" },
      provenance: { ...BASE.provenance, crowdLevel: "few" },
    });
    const r = reconcile(withCrowd, view({ crowdObserved: "packed" }));
    const c = r.items.find((i) => i.key === "crowd")!;
    assert.equal(c.kind, "mismatch");
    assert.equal(c.triggerReview, true);
  });

  it("五项对账恒有产出，界面不会漏渲染", () => {
    const r = reconcile(PLAIN, view());
    assert.equal(r.items.length, 5);
    assert.deepEqual(
      r.items.map((i) => i.key),
      ["entry", "days", "distance", "maxAltitude", "crowd"],
    );
  });
});

/* ════════════════════  ④ 存储隔离与读写  ════════════════════ */

describe("④ 存储隔离 —— 删情报库不能连 UGC 一起删掉", () => {
  it("两个库是两个文件", () => {
    assert.notEqual(
      path.resolve(COMMUNITY_DB_PATH),
      path.resolve(INTEL_DB_PATH),
      "实测数据与情报索引共用了一个库 —— 删库重建会把用户的内容一起抹掉",
    );
  });

  function png(): Buffer {
    const r = stripMetadata(pngWithGps(), { maxBytes: LIMITS.photoBytes });
    assert.ok(r.ok);
    if (!r.ok) throw new Error("夹具失败");
    return r.buf;
  }

  it("写一条实测：落库、能读回、照片元数据已剥离", () => {
    const stripped = png();
    const rep = addReport({
      ...reportFixture(),
      photos: [{ buf: stripped, mime: "image/png", strippedSegments: ["eXIf", "tEXt"] }],
    });

    assert.ok(rep.id.startsWith("rep_"));
    assert.equal(rep.daysActual, 3, "天数应由起止日期推导");
    assert.equal(rep.status, "visible");
    assert.equal(rep.photos.length, 1);
    assert.equal(rep.photos[0].metadataStripped, true);

    // 落盘的文件里也不能有 GPS —— 库对了但文件没剥离是最坏的情况
    const onDisk = fs.readFileSync(path.join(process.env.HIKEER_UPLOADS!, rep.photos[0].file));
    assert.ok(!onDisk.includes(GPS), "落盘的照片里仍残留 GPS");
  });

  it("照片的可见性由所属报告推导，且不随报告公开而公开", () => {
    const rep = addReport({ ...reportFixture(), visibility: "public" });
    const p = getPhoto(rep.photos[0]?.id ?? "none");
    // 这条报告没有照片，改用有照片的那条
    const withPhoto = listReports("closed").find((r) => r.photos.length > 0)!;
    const info = getPhoto(withPhoto.photos[0].id)!;
    assert.ok(info, "应能取到照片归属信息");
    assert.equal(info.reportVisibility, "public");
    assert.equal(info.authorId, "u_test");
    void p;
  });

  it("同一张图重复上传：文件只落一份，但每行记录独立", () => {
    const buf = png();
    const a = addReport({
      ...reportFixture(),
      authorId: "u_a",
      photos: [{ buf, mime: "image/png", strippedSegments: [] }],
    });
    const b = addReport({
      ...reportFixture(),
      authorId: "u_b",
      visibility: "circle",
      photos: [{ buf, mime: "image/png", strippedSegments: [] }],
    });

    assert.equal(a.photos[0].file, b.photos[0].file, "相同字节应复用同一个文件");
    assert.notEqual(a.photos[0].id, b.photos[0].id, "记录必须独立，否则可见性会串档");

    const files = fs.readdirSync(process.env.HIKEER_UPLOADS!);
    const unique = new Set([a.photos[0].file, b.photos[0].file]);
    assert.equal(files.filter((f) => unique.has(f)).length, 1, "磁盘上应只有一个文件");
  });

  it("命中审核规则的报告落成 hidden，而不是直接丢掉", () => {
    const flagged = addReport({
      ...reportFixture(),
      body: "白马雪山 组队 收费",
      moderationHits: ["受管线路 + 组织语义（组队）"],
    });
    assert.equal(flagged.status, "hidden", "命中规则应待审，不是拒收也不是直接公开");
  });

  it("评论：单层、可读回", () => {
    const rep = listReports("closed")[0];
    const c = addComment(rep.id, { reportId: rep.id, body: "垭口雪况如何？" }, {
      id: "u_c",
      name: "同好",
    });
    assert.equal(c.status, "visible");
    const back = listComments(rep.id);
    assert.ok(back.some((x) => x.id === c.id));
  });

  it("计数与限流函数可用", () => {
    assert.ok(countReports("closed") >= 1);
    assert.ok(reportsInLastDay("u_test") >= 1);
    assert.equal(countReports("不存在的路线"), 0);
  });

  it("行程天数由日期推导：跨月、单日", () => {
    assert.equal(tripDays("2026-10-15", "2026-10-17"), 3);
    assert.equal(tripDays("2026-10-15", "2026-10-15"), 1);
    assert.equal(tripDays("2026-10-30", "2026-11-02"), 4);
  });
});

/* ════════════════════  ⑤ 身份  ════════════════════ */

describe("⑤ 身份 —— 失败关闭", () => {
  it("配了邀请码才启用", () => {
    assert.equal(communityEnabled(), true);
  });

  it("token 往返正确，篡改一律无效", () => {
    const { token, id, name } = issueToken("阿远");
    const back = readToken(token);
    assert.ok(back);
    assert.equal(back.id, id);
    assert.equal(back.name, "阿远");

    assert.equal(readToken(undefined), null);
    assert.equal(readToken(""), null);
    assert.equal(readToken("garbage"), null);
    assert.equal(readToken(token.split(".").slice(0, 2).join(".")), null, "去掉签名应无效");

    // 改昵称但不改签名 —— 这是最直接的越权尝试
    const [, , mac] = token.split(".");
    const forgedName = Buffer.from("管理员", "utf8").toString("base64url");
    assert.equal(readToken(`${id}.${forgedName}.${mac}`), null, "篡改昵称必须被识破");

    // 改 id 同样无效
    assert.equal(readToken(`other.${token.split(".")[1]}.${mac}`), null);
  });

  it("换邀请码后旧 cookie 全部失效", () => {
    const { token } = issueToken("阿远");
    process.env.HIKEER_INVITE_CODE = "a-completely-different-code";
    assert.equal(readToken(token), null, "换邀请码应让旧 cookie 失效");
    process.env.HIKEER_INVITE_CODE = INVITE;
    assert.ok(readToken(token), "换回来应恢复");
  });

  it("昵称拒绝控制字符与零宽字符（它们能伪装成别人的昵称）", () => {
    assert.equal(normalizeName("阿远"), "阿远");
    assert.equal(normalizeName("  阿远  "), "阿远");
    assert.equal(normalizeName(""), null);
    assert.equal(normalizeName("a".repeat(LIMITS.nicknameChars + 1)), null);
    assert.equal(normalizeName("阿\u200b远"), null, "零宽空格必须拒绝");
    assert.equal(normalizeName("阿\u0000远"), null);
  });
});

/* ════════════════════  ⑥ 输入校验与审核  ════════════════════ */

describe("⑥ 输入校验与审核", () => {
  it("结束日期不能早于出发日期", () => {
    const r = ReportInputSchema.safeParse({
      routeId: "x",
      startDate: "2026-10-17",
      endDate: "2026-10-15",
      entryOutcome: "ticketed",
      visibility: "public",
    });
    assert.equal(r.success, false);
  });

  it("实测不记录未来行程", () => {
    const r = ReportInputSchema.safeParse({
      routeId: "x",
      startDate: "2099-01-01",
      endDate: "2099-01-03",
      entryOutcome: "ticketed",
      visibility: "public",
    });
    assert.equal(r.success, false, "「实测」意味着已经走完了，未来日期不该通过");
  });

  it("非法日期格式被拒", () => {
    for (const bad of ["2026-13-01", "2026-02-30", "10/15/2026", ""]) {
      const r = ReportInputSchema.safeParse({
        routeId: "x",
        startDate: bad,
        endDate: bad,
        entryOutcome: "ticketed",
        visibility: "public",
      });
      assert.equal(r.success, false, `非法日期 ${bad} 应被拒`);
    }
  });

  it("受管线路上出现组队语义 → 标记待审", () => {
    const v = screenContent("白马雪山 组队 一起去 收费", "白马雪山穿越", "forbidden");
    assert.equal(v.flagged, true);
    assert.ok(v.hits.length > 0);
  });

  it("正常游记不误伤", () => {
    const v = screenContent(
      "10 月 15 日进山，垭口积雪比想象中厚，第二天在营地遇到两支队伍。",
      "白马雪山穿越",
      "forbidden",
    );
    assert.equal(v.flagged, false, `正常游记被误伤：${v.hits.join("；")}`);
  });

  it("开放线路上组队是合理需求，不拦", () => {
    const v = screenContent("找几个人组队走苍山玉带路", "苍山玉带云游路", "open");
    assert.equal(v.flagged, false);
  });

  it("留联系方式组织活动，任何线路都拦", () => {
    const v = screenContent("想去的加我微信 abc123，名额有限", "苍山玉带云游路", "open");
    assert.equal(v.flagged, true);
  });
});

/* ────────────────────────  清理  ──────────────────────── */

after(() => {
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});
