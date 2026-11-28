// i18n-allow-bilingual：档位理由按语言并排写在 REASON_I18N 里（库层不是 copy() 结构）。

/**
 * 可见性策略：照片与报告能公开到什么程度
 * ====================================
 *
 * 这是本功能**唯一一处自动做安全判断**的地方，所以它必须极度保守。
 *
 * 背景（docs/PRD-community.md §5）：15 条路线里 3 条「禁止进入」、
 * 9 条「行政管控」。手机照片默认带 EXIF GPS ——
 * 给一条禁入线做公开照片墙，等于给发布者留一份**带时间带坐标的公开证据**。
 *
 * 所以策略只有一条规则：
 *
 *   permit.status → 内容档位 → 该档位允许的**最公开**级别
 *
 * 用户可以改得更私密，**不能越过上限**。
 *
 * ── 为什么 null（未核实）落在最严的一档 ──
 *
 * 这是本项目最高纪律的直接应用：「未知就写 null，绝不猜」
 * 和「'未核实'与'没问题'是两件事」。
 * 我们不知道这条线能不能进，就不该替用户决定"发出去没关系"。
 * 拿不准时默认最保守 —— 这正是情报层「宁可低报，不高报」的镜像。
 */

import type { PermitStatus } from "@/lib/schema";
import type { Locale } from "@/i18n/config";
import { VISIBILITY_RANK, type Visibility } from "./schema";

export type ContentTier = "open" | "managed" | "restricted";

export interface TierPolicy {
  tier: ContentTier;
  /** 报告默认可见性 */
  reportDefault: Visibility;
  /** 报告**允许**的最公开级别 —— 用户不能越过它 */
  reportCeiling: Visibility;
  /** 照片默认可见性（比报告更严，因为照片带坐标） */
  photoDefault: Visibility;
  photoCeiling: Visibility;
  /** 给用户看的一句话解释，说明为什么是这个默认值 */
  reason: string;
}

const POLICIES: Record<ContentTier, Omit<TierPolicy, "tier" | "reason">> = {
  open: {
    reportDefault: "public",
    reportCeiling: "public",
    photoDefault: "public",
    photoCeiling: "public",
  },
  managed: {
    reportDefault: "public",
    reportCeiling: "public",
    // 报告可以公开，但照片压一档：行政管控意味着规则随时可能收紧，
    // 一张公开的营地照比一句"我进去了"透露的信息多得多。
    photoDefault: "circle",
    photoCeiling: "circle",
  },
  restricted: {
    reportDefault: "circle",
    reportCeiling: "circle",
    photoDefault: "private",
    photoCeiling: "private",
  },
};

/** 给用户看的那句解释。档位是事实，这句话负责说明"为什么默认是这个"。 */
const REASON_I18N: Record<ContentTier, Record<Locale, string>> = {
  open: {
    zh: "这条线正常开放，实测默认公开（照片仍会剥离位置信息）",
    en: "This route is open; field reports default to public (photos still have location data stripped)",
  },
  managed: {
    zh: "这条线需要手续或报备，照片默认只给同好可见",
    en: "This route needs permits or filing, so photos default to members-only",
  },
  restricted: {
    zh: "这条线当前不可进入 —— 内容默认不公开，避免留下带坐标的公开记录",
    en: "This route is currently closed to entry — content defaults to non-public so no public record with coordinates is left behind",
  },
};

/**
 * 路线准入状态 → 内容档位。
 *
 * ⚠ `null` **必须**落在 restricted。若有人把这里改成 open，
 * 就等于把"我们不知道"当成了"没问题"—— 正是 README 里点名的那类错误。
 */
export function tierFor(permitStatus: PermitStatus | null): ContentTier {
  switch (permitStatus) {
    case "open":
    case "seasonal_closed":
      return "open";
    case "managed":
      return "managed";
    case "temp_closed":
    case "forbidden":
      return "restricted";
    default:
      // null / undefined —— 未核实，一律最严
      return "restricted";
  }
}

export function policyFor(permitStatus: PermitStatus | null, locale: Locale = "zh"): TierPolicy {
  const tier = tierFor(permitStatus);
  return { tier, ...POLICIES[tier], reason: REASON_I18N[tier][locale] };
}

/** 把用户选的可见性压到上限之内。越权时降级，不报错也不放行。 */
export function clampVisibility(wanted: Visibility, ceiling: Visibility): Visibility {
  return VISIBILITY_RANK[wanted] < VISIBILITY_RANK[ceiling] ? ceiling : wanted;
}

export function isWithinCeiling(wanted: Visibility, ceiling: Visibility): boolean {
  return VISIBILITY_RANK[wanted] >= VISIBILITY_RANK[ceiling];
}

/**
 * 照片的实际可见性。
 *
 * 取「报告可见性」与「路线档位允许的照片上限」中**更严**的那个。
 *
 * ⚠ 这条规则一度在 `db.ts` 里另有一份实现（按"报告公开 → 照片降一档"推导），
 * 与这里的档位表给出的结果**并不一致**：那份实现丢掉了路线准入状态这个
 * 真正的风险来源。这正是 docs/PRD.md §9 ② 那个坑 —— 同一份事实抄两遍，
 * 早晚会不一致。现在只剩这一处实现。
 */
export function effectivePhotoVisibility(
  reportVisibility: Visibility,
  permitStatus: PermitStatus | null,
): Visibility {
  const ceiling = policyFor(permitStatus).photoCeiling;
  return VISIBILITY_RANK[reportVisibility] > VISIBILITY_RANK[ceiling]
    ? reportVisibility
    : ceiling;
}

/**
 * 这个可见性对当前访客是否可读。
 *
 * `viewerId` 为 null 表示未登录（没有作者 cookie）。
 * `authorId` 是内容作者，作者永远能看自己的东西 —— 包括自己
 * 那条被默认设为"仅自己可见"的禁入线照片。
 */
export function canView(
  visibility: Visibility,
  owner: { authorId: string },
  viewerId: string | null,
  status: "visible" | "hidden" | "removed",
): boolean {
  if (status === "removed") return false;
  if (owner.authorId === viewerId) return true;
  if (status === "hidden") return false; // 隐藏的内容只有作者能看
  switch (visibility) {
    case "public":
      return true;
    case "circle":
      // 有身份就可见。v1 的"同好"= 持有邀请码的人，见 identity.ts
      return viewerId !== null;
    case "private":
      return false;
  }
}
