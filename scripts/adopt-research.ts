/**
 * 把「已是本项目 schema 形状」的调研产出收编成知识层。
 *
 * 与 research-to-knowledge.ts 的区别
 * ==================================
 *   research-to-knowledge.ts  处理**研究口径**（permits/currentStatus/season.climate…），
 *                             要人肉填 EDITORIAL 才能成型。
 *   本脚本                     处理**已经是 schema 口径**的产出（调研 subagent 直接按
 *                             RouteSchema 写的），只需修掉几处类型不一致。
 *
 * 为什么还要修：调研者会自然地写「materials 是一段话」「resupplyPoints 是个数组」
 * 这种人话形状，而 schema 要 `string[]` / `string`。这些都是机械差异，
 * 不该让调研者为了迁就 schema 反复返工，也不该让人手工誊抄。
 *
 * 不做的事：**不补判断类字段**。缺 difficulty / gear / highlights 就让它空着，
 * 由人决定填什么。机器能担保的只有「类型对」。
 *
 * 用法：
 *   pnpm tsx scripts/adopt-research.ts research-nz.json
 *   pnpm tsx scripts/adopt-research.ts data/research/four-hikes-2026-11-21.json --only torres-del-paine-w
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "research", "knowledge");

/** 地区归属。调研者写的是国家，schema 要的是站内地区分组。 */
const REGION_BY_ID: Record<string, string> = {
  "kumano-kodo-nakahechi": "日本",
  "gr20-corsica": "欧洲",
  "routeburn-track": "大洋洲",
  "kepler-track": "大洋洲",
  "tongariro-northern-circuit": "大洋洲",
  "milford-track": "大洋洲",
  "overland-track": "大洋洲",
  "inca-trail": "南美",
  "torres-del-paine-w": "南美",
  "john-muir-trail": "北美",
  "wonderland-trail": "北美",
};

/**
 * 准入状态映射（研究口径 → 站内枚举）。
 *
 * 调研者拿到的规格里写的是「判定档位」open|advisory|restricted|blocked，
 * 而 `permit.status` 是另一套业务枚举。两套东西不能混用：
 *   advisory   = 有提醒但路是开的  → open（提醒写进 statusNote / windows）
 *   restricted = 需特别许可/受限准入 → managed
 *   blocked    = 不让进             → forbidden
 */
function mapStatus(v: unknown): string | null {
  switch (v) {
    case "open":
    case "advisory":
      return "open";
    case "restricted":
    case "managed":
      return "managed";
    case "blocked":
    case "forbidden":
      return "forbidden";
    case "seasonal_closed":
    case "temp_closed":
      return v;
    default:
      return null;
  }
}

/** 只是搬运调研内容，不做语义改写——但类型必须对齐 schema。 */
function toArray(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string");
  if (typeof v !== "string") return [];
  const s = v.trim();
  if (!s) return [];
  // 调研者常写「行程日期、人数；入住时核对…」，按顿号/分号/逗号断成条目
  return s
    .split(/[、；;，]\s*|\n+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function toText(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) return v.filter(Boolean).join("；") || null;
  if (typeof v === "string") return v.trim() || null;
  return String(v);
}

function numOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

type Rec = Record<string, unknown>;

function normalize(id: string, raw: Rec): Rec {
  const out: Rec = JSON.parse(JSON.stringify(raw));

  // 1. 地区分组：调研者不知道站内的 14 个地区，必须补
  const loc = (out.location ?? {}) as Rec;
  if (!loc.regionGroup) loc.regionGroup = REGION_BY_ID[id] ?? "其他";
  out.location = loc;

  // 2. 营地：hasLodge 等布尔字段可能缺，按 schema 默认补
  const logi = (out.logistics ?? {}) as Rec;
  logi.camps = ((logi.camps ?? []) as Rec[]).map((c) => ({
    day: typeof c.day === "number" ? c.day : null,
    name: String(c.name ?? "").trim() || "（未命名营地）",
    altitudeM: numOrNull(c.altitudeM),
    water: typeof c.water === "string" ? c.water : null,
    condition: typeof c.condition === "string" ? c.condition : null,
    hasLodge: typeof c.hasLodge === "boolean" ? c.hasLodge : null,
  }));
  // 3. resupplyPoints 在 schema 里是**一段话**，不是数组
  logi.resupplyPoints = toText(logi.resupplyPoints);
  logi.waterSources = toText(logi.waterSources);
  if (typeof logi.lightPackPossible !== "boolean") logi.lightPackPossible = null;
  out.logistics = logi;

  // 4. 准入要求：materials 必须 string[]
  const permit = (out.permit ?? {}) as Rec;
  permit.requirements = ((permit.requirements ?? []) as Rec[]).map((r) => ({
    name: String(r.name ?? "").trim() || "（未命名要求）",
    mandatory: typeof r.mandatory === "boolean" ? r.mandatory : null,
    free: typeof r.free === "boolean" ? r.free : null,
    cost: toText(r.cost),
    where: toText(r.where),
    leadTime: toText(r.leadTime),
    materials: toArray(r.materials),
    ageLimit: toText(r.ageLimit),
    note: toText(r.note),
    sourceUrl: toText(r.sourceUrl),
  }));
  out.permit = permit;
  permit.status = mapStatus(permit.status);

  // 5. safety 里多写的 note 不是 schema 字段，但不该丢——并进 rescueNote
  const safety = (out.safety ?? {}) as Rec;
  const sNote = toText(safety.note);
  if (sNote) {
    const rescue = toText(safety.rescueNote);
    safety.rescueNote = rescue && !rescue.includes(sNote) ? `${rescue} ${sNote}` : sNote;
  }
  delete safety.note;
  safety.escapeRoutes = toArray(safety.escapeRoutes);
  out.safety = safety;

  // 6. provenance 缺的默认值
  const prov = (out.provenance ?? {}) as Rec;
  prov.fieldConfidence = (prov.fieldConfidence ?? {}) as Rec;
  if (!prov.lastVerifiedAt) prov.lastVerifiedAt = "2026-11-21";
  if (!prov.confidence) prov.confidence = "low";
  if (typeof prov.needsReview !== "boolean") prov.needsReview = true;
  prov.sources = ((prov.sources ?? []) as Rec[]).filter((s) => typeof s.url === "string" && s.url.startsWith("http"));
  out.provenance = prov;

  // 7. 逐日行程：day 必须有序且从 1 开始
  const prof = ((out.altitudeProfile ?? []) as Rec[]).map((d, i) => ({
    day: typeof d.day === "number" ? d.day : i + 1,
    campAltM: numOrNull(d.campAltM),
    maxAltM: numOrNull(d.maxAltM),
    distanceKm: numOrNull(d.distanceKm),
    ascentM: numOrNull(d.ascentM),
    campName: typeof d.campName === "string" ? d.campName : null,
    note: typeof d.note === "string" ? d.note : null,
  }));
  out.altitudeProfile = prof;

  // 8. 只保留允许的键（geometry 一律由采集脚本负责）
  const allowed = [
    "id",
    "name",
    "aliases",
    "location",
    "trail",
    "intensity",
    "altitudeProfile",
    "season",
    "permit",
    "windows",
    "access",
    "logistics",
    "safety",
    "experience",
    "provenance",
  ];
  const clean: Rec = {};
  for (const k of allowed) if (k in out) clean[k] = out[k];
  if (!("windows" in clean)) clean.windows = [];
  return clean;
}

function main() {
  const args = process.argv.slice(2);
  const onlyIdx = args.indexOf("--only");
  const only = onlyIdx >= 0 ? args[onlyIdx + 1] : null;
  const files = args.filter((a, i) => a.endsWith(".json") && args[i - 1] !== "--only");

  if (files.length === 0) {
    console.error("用法：pnpm tsx scripts/adopt-research.ts <research.json ...> [--only <route-id>]");
    process.exit(1);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  let n = 0;
  for (const f of files) {
    const p = path.isAbsolute(f) ? f : path.join(ROOT, f);
    if (!fs.existsSync(p)) {
      console.error(`  ✗ 找不到 ${p}`);
      continue;
    }
    const data = JSON.parse(fs.readFileSync(p, "utf8")) as { routes?: Rec[] } | Rec[];
    const routes = Array.isArray(data) ? data : (data.routes ?? []);
    for (const r of routes) {
      const id = String(r.id ?? "");
      if (!id) continue;
      if (only && id !== only) continue;
      const normalized = normalize(id, r);
      const outPath = path.join(OUT_DIR, `${id}.json`);
      fs.writeFileSync(outPath, JSON.stringify(normalized, null, 2) + "\n");
      const srcs = ((normalized.provenance as Rec).sources as unknown[]).length;
      console.log(`  ✓ ${id.padEnd(30)} ${String(srcs).padStart(2)} 条来源 · ${((normalized.altitudeProfile as unknown[]) ?? []).length} 天行程`);
      n += 1;
    }
  }
  console.log(`\n收编 ${n} 条 → research/knowledge/\n`);
}

main();
