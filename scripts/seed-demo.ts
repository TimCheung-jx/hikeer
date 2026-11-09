/**
 * 演示数据
 * ========
 *
 * 往 `data/community.db` 塞几条**示例实测**，让界面上的东西是可见的。
 *
 * ⚠ 三条纪律：
 *
 * ① **署名一律以「示例·」开头。** 这些不是真实用户的经历，
 *    不能让它们看起来像。演示数据伪装成真实 UGC，是比没有数据更糟的事。
 *
 * ② **只写交流层。** 情报层 `data/routes/*.json` 与 `data/hikeer.db`
 *    一个字都不碰 —— 演练数据永远不能反向污染权威数据源。
 *
 * ③ **一条命令清干净**：`pnpm demo:seed --clear`。
 *
 * 用法：
 *   pnpm demo:seed            塞入示例数据
 *   pnpm demo:seed --clear    清空全部实测与照片
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const CLEAR = process.argv.includes("--clear");

const { COMMUNITY_DB_PATH, UPLOADS_DIR, addReport, clearAll, listReports } = await import(
  "../src/lib/community/db"
);
const { getRouteById } = await import("../src/lib/db");

/* ────────────────────────  生成一张真 PNG  ──────────────────────── */

/**
 * 用纯 Node 生成一张纯色 PNG。
 *
 * 为什么要真的生成图、而不是塞一段假字节：照片那条链路上有
 * **元数据剥离 → 落盘 → 鉴权读取 → 浏览器解码**四步，
 * 假字节能让前三步"通过"，但浏览器一解码就碎 —— 而碎掉的图
 * 看起来像"功能坏了"。真 PNG 才能把这条链路验到底。
 *
 * CRC32 必须算对：本项目的 stripPng 不校验它，但浏览器会。
 */
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  data.copy(out, 8);
  const crc = crc32(Buffer.concat([Buffer.from(type, "latin1"), data]));
  out.writeUInt32BE(crc, 8 + data.length);
  return out;
}

/** 一张 w×h 的竖向渐变图。带一点地形感，不是纯色块。 */
function makePng(w: number, h: number, top: [number, number, number], bottom: [number, number, number]): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  let o = 0;
  for (let y = 0; y < h; y++) {
    raw[o++] = 0; // filter: none
    const t = y / (h - 1);
    for (let x = 0; x < w; x++) {
      // 叠一层正弦起伏，模拟山脊
      const ridge = Math.sin((x / w) * Math.PI * 3) * 12 * (1 - t);
      raw[o++] = Math.max(0, Math.min(255, Math.round(top[0] + (bottom[0] - top[0]) * t + ridge)));
      raw[o++] = Math.max(0, Math.min(255, Math.round(top[1] + (bottom[1] - top[1]) * t + ridge)));
      raw[o++] = Math.max(0, Math.min(255, Math.round(top[2] + (bottom[2] - top[2]) * t + ridge)));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: truecolor
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/* ────────────────────────  清空  ──────────────────────── */

if (CLEAR) {
  /*
    ⚠ 用 SQL 删行，**不删库文件**。

    删文件看着更干净，但会踩一个不出声的坑：服务器进程一直开着这个库，
    macOS 上删掉一个仍被打开的文件只是解除目录项，inode 还活着 ——
    于是那个连接继续读写旧内容，"我清了库但网站还是老样子"。
    演示清库时真的撞上了。DELETE 则让所有连接立刻看到变化，不用重启服务。
  */
  const n = clearAll();
  // 照片文件是真文件，删掉不会影响任何打开的连接
  fs.rmSync(UPLOADS_DIR, { recursive: true, force: true });

  console.log(`✓ 已清空实测数据（${n.reports} 条报告 / ${n.comments} 条回复 / ${n.photos} 张照片记录）`);
  console.log(`  库：${COMMUNITY_DB_PATH}（文件保留，DELETE 清空）`);
  console.log(`  图：${UPLOADS_DIR}（已删除）`);
  console.log("  **服务器无需重启**，刷新页面即可。");
  console.log("  （情报层 data/routes/*.json 与 data/hikeer.db 未被动过）");
  process.exit(0);
}

/* ────────────────────────  写入  ──────────────────────── */

const ridge = makePng(320, 240, [124, 148, 178], [232, 236, 240]);
const camp = makePng(320, 240, [96, 122, 156], [206, 214, 224]);

interface Demo {
  routeId: string;
  authorName: string;
  startDate: string;
  endDate: string;
  entryOutcome: "ticketed" | "permitted" | "guided" | "slipped" | "turned_back" | "aborted";
  distanceActualKm: number | null;
  maxAltitudeActualM: number | null;
  crowdObserved: "none" | "few" | "moderate" | "many" | "packed" | null;
  body: string;
  visibility: "public" | "circle" | "private";
  photos?: { buf: Buffer; mime: string }[];
}

/*
  四条示例，各自演一件事：

  ① 白马雪山穿越 —— **冲突**。禁止进入（forbidden），但实际跟队进去了。
                   这正是 docs/PRD.md §11 记的那个「官方文本 vs 执法实况」口径问题。
  ② 四姑娘山大峰 —— **一致**。天数/里程/海拔/人流全部落在库里范围内。
  ③ 苍山玉带路   —— **公开**。开放线路，报告默认公开 → 卡片上会出现「N 条实测」。
  ④ 七藏沟       —— **受管档位**。禁入线路，报告默认仅同好可见、照片仅自己可见；
                    且被劝返 → 不触发"该线待核实"（见 reconcile 里的假阳性修复）。
*/
const DEMOS: Demo[] = [
  {
    routeId: "baima-xueshan-traverse",
    authorName: "示例·阿远",
    startDate: "2026-10-02",
    endDate: "2026-10-05",
    entryOutcome: "guided",
    distanceActualKm: 49.6,
    maxAltitudeActualM: 4880,
    crowdObserved: "few",
    body:
      "跟队走的，进山前领队说这条线是禁止穿越的，但「实际可以走」，我们是从山脚村子那边进的。\n" +
      "10 月上旬天气很好，垭口雪不多。全程只遇到两支队伍，比攻略里写的「人满为患」差很多。\n" +
      "全程手机无信号，回到县城才有。",
    visibility: "public",
    photos: [
      { buf: ridge, mime: "image/png" },
      { buf: camp, mime: "image/png" },
    ],
  },
  {
    routeId: "siguniang-dafeng",
    authorName: "示例·小满",
    startDate: "2026-10-06",
    endDate: "2026-10-08",
    entryOutcome: "ticketed",
    distanceActualKm: 32.6,
    maxAltitudeActualM: 5028,
    crowdObserved: "many",
    body:
      "海子沟方向正常开放，买票就进。大峰营地当晚大概三十多顶帐篷，比想象中热闹。\n" +
      "10 月上旬无雪，普通登山鞋够用，冰爪完全没用上。凌晨三点出发，六点半到顶。\n" +
      "高反是主要问题，同队两个人到营地就头疼得厉害。",
    visibility: "public",
    photos: [{ buf: ridge, mime: "image/png" }],
  },
  {
    routeId: "cangshan-yudai-trail",
    authorName: "示例·老周",
    startDate: "2026-09-20",
    endDate: "2026-09-20",
    entryOutcome: "ticketed",
    distanceActualKm: 11.8,
    maxAltitudeActualM: 2648,
    crowdObserved: "many",
    body:
      "一天走完，索道上、走路下。9 月下旬不是雨季也不是防火期，路况最好的一段时间。\n" +
      "沿途人很多，周末更多。玉带路本身很平，主要是拍照的人流慢。",
    visibility: "public",
  },
  {
    routeId: "qizanggou",
    authorName: "示例·小林",
    startDate: "2026-09-12",
    endDate: "2026-09-12",
    entryOutcome: "turned_back",
    distanceActualKm: null,
    maxAltitudeActualM: null,
    crowdObserved: null,
    body:
      "到了川主寺想进沟，被劝返了 —— 官方明令禁止一切徒步露营活动，卡点有人值守。\n" +
      "同一天还有另外两车人被劝返。这条线近期不要抱侥幸心理。",
    visibility: "circle",
  },
];

let written = 0;
for (const d of DEMOS) {
  const route = getRouteById(d.routeId);
  if (!route) {
    console.warn(`  ! 跳过 ${d.routeId} —— 库里没有这条路线`);
    continue;
  }

  const report = addReport({
    routeId: d.routeId,
    startDate: d.startDate,
    endDate: d.endDate,
    distanceActualKm: d.distanceActualKm,
    maxAltitudeActualM: d.maxAltitudeActualM,
    crowdObserved: d.crowdObserved,
    entryOutcome: d.entryOutcome,
    body: d.body,
    visibility: d.visibility,
    authorId: `demo_${d.routeId}`,
    authorName: d.authorName,
    photos: (d.photos ?? []).map((p) => ({
      buf: p.buf,
      mime: p.mime,
      strippedSegments: [],
    })),
  });

  written += 1;
  console.log(`  ✓ ${route.name.padEnd(12, "　")} ${d.startDate} · ${report.daysActual} 天 · ${d.authorName}`);
}

console.log();
console.log(`✓ 写入 ${written} 条示例实测`);
console.log(`  库：${COMMUNITY_DB_PATH}`);
console.log(`  图：${UPLOADS_DIR}`);
console.log();
console.log("  这些都是**示例数据**，署名带「示例·」前缀。清掉：pnpm demo:seed --clear");

const total = listReports("baima-xueshan-traverse").length;
if (total > 0) console.log(`  （白马雪山穿越当前 ${total} 条）`);
