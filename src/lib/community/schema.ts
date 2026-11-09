/**
 * 交流层数据契约（实测报告 / 照片 / 评论）
 * ====================================
 *
 * ⚠ 这一层**不是情报层**。见 docs/PRD-community.md §2。
 *
 *   data/routes/*.json   ← 情报层：人工复核、可回溯、未知写 null
 *   data/community.db    ← 实测层：运行时业务数据、天然不可信、可删可隐藏
 *
 * 两条铁律：
 *   ① 实测**永不自动**写进情报层。只有人工复核后，才以 sources[] 里
 *      一条 type:"fieldReport" 的身份进去（§9 M6-d）。
 *   ② 这里的字段一个都不能冒充 `provenance.confidence`。界面上两者
 *      必须长得不一样 —— 否则 §2 那道闸门在视觉上就白做了。
 */

import { z } from "zod";

import { isValidISODate } from "@/lib/availability";
import { CROWD_LEVELS } from "@/lib/schema";

/* ────────────────────────  枚举  ──────────────────────── */

/**
 * 本次**实际怎么进去的**。
 *
 * 注意它记录的是「发生了什么」，不是「允许不允许」——
 * 准入合不合法由情报层的 `permit.status` 回答，这里只负责事实。
 * 两者的冲突本身才是情报（docs/PRD.md §11 那个「官方文本 vs 执法实况」的口径问题）。
 */
export const ENTRY_OUTCOMES = [
  "ticketed", // 买票正常进入
  "permitted", // 办了手续 / 报备后进入
  "guided", // 跟持证向导或团队进入
  "slipped", // 未办手续进入
  "turned_back", // 被劝返 / 没能进入
  "aborted", // 进山后中止
] as const;
export const EntryOutcomeSchema = z.enum(ENTRY_OUTCOMES);
export type EntryOutcome = z.infer<typeof EntryOutcomeSchema>;

export const ENTRY_OUTCOME_LABEL: Record<EntryOutcome, string> = {
  ticketed: "买票正常进入",
  permitted: "办手续后进入",
  guided: "跟团队/向导进入",
  slipped: "未办手续进入",
  turned_back: "被劝返，没能进入",
  aborted: "进山后中止",
};

/** 只有这几种算「真的走完了」，才参与里程/天数对账。 */
export const COMPLETED_OUTCOMES: readonly EntryOutcome[] = [
  "ticketed",
  "permitted",
  "guided",
  "slipped",
];

export const VISIBILITIES = ["public", "circle", "private"] as const;
export const VisibilitySchema = z.enum(VISIBILITIES);
export type Visibility = z.infer<typeof VisibilitySchema>;

export const VISIBILITY_LABEL: Record<Visibility, string> = {
  public: "公开",
  circle: "仅同好可见",
  private: "仅自己可见",
};

/** 越小越公开。用于「用户只能改得更私密，不能越过路线上限」的判定。 */
export const VISIBILITY_RANK: Record<Visibility, number> = {
  public: 0,
  circle: 1,
  private: 2,
};

export const CONTENT_STATUSES = ["visible", "hidden", "removed"] as const;
export const ContentStatusSchema = z.enum(CONTENT_STATUSES);
export type ContentStatus = z.infer<typeof ContentStatusSchema>;

/** 只允许这三种。HEIC 不做解析 → 直接拒收，见 photos.ts 的说明。 */
export const PHOTO_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;
export const PhotoMimeSchema = z.enum(PHOTO_MIMES);
export type PhotoMime = z.infer<typeof PhotoMimeSchema>;

export const PHOTO_EXT: Record<PhotoMime, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/* ────────────────────────  限额  ──────────────────────── */

export const LIMITS = {
  /** 单张 8MB。超了服务端拒收，不在前端截断 —— 前端截断会让人以为传上去了。 */
  photoBytes: 8 * 1024 * 1024,
  /** 单条报告最多 9 张。 */
  photosPerReport: 9,
  bodyChars: 4000,
  commentChars: 500,
  nicknameChars: 24,
  /** 一天之内同一个作者最多发几条（防灌水）。 */
  reportsPerDay: 5,
} as const;

/* ────────────────────────  基础件  ──────────────────────── */

/**
 * ISO 日期校验**复用 availability.ts 的实现**，不另写一份正则。
 *
 * 这个项目已经在这件事上栽过一次：「同一份事实抄两遍，早晚会不一致」
 * （docs/PRD.md §9 ②，入库列清单在 ingest 与 test 里各有一份，
 * 结果一列全库 NULL 而 40 项测试全绿）。
 */
const ISODate = z
  .string()
  .refine(isValidISODate, { message: "日期必须是合法的 YYYY-MM-DD" });

/**
 * 昵称。刻意不叫「用户名」—— 它不是账号，只是一枚署名。
 * 控制字符与零宽字符一律拒绝：它们能被用来伪装成别人的昵称。
 */
const Nickname = z
  .string()
  .trim()
  .min(1, "请填一个昵称")
  .max(LIMITS.nicknameChars, `昵称最多 ${LIMITS.nicknameChars} 个字`)
  // eslint-disable-next-line no-control-regex
  .refine((s) => !/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029\ufeff]/.test(s), {
    message: "昵称里不能有控制字符或零宽字符",
  });

/* ────────────────────────  实测报告  ──────────────────────── */

/**
 * 一条实测 = **一次真实出行**。
 *
 * `daysActual` 刻意**不作为字段存储** —— 它由 startDate..endDate 推导。
 * 存两份必然会不一致（同一条教训，见上）。
 */
export const ReportInputSchema = z
  .object({
    routeId: z.string().min(1),
    startDate: ISODate,
    endDate: ISODate,

    /** 这三个允许为 null —— 记不清就别填，界面显示「未填」而不是 0。 */
    distanceActualKm: z.number().positive().max(1000).nullable().default(null),
    maxAltitudeActualM: z.number().int().positive().max(9000).nullable().default(null),
    crowdObserved: z.enum(CROWD_LEVELS).nullable().default(null),

    entryOutcome: EntryOutcomeSchema,
    body: z.string().trim().max(LIMITS.bodyChars).default(""),
    visibility: VisibilitySchema,
  })
  .refine((r) => r.endDate >= r.startDate, {
    message: "结束日期不能早于出发日期",
    path: ["endDate"],
  })
  .refine((r) => r.endDate <= new Date().toISOString().slice(0, 10), {
    message: "实测只记录已经走完的行程 —— 结束日期不能在将来",
    path: ["endDate"],
  });

export type ReportInput = z.infer<typeof ReportInputSchema>;

export const ReportSchema = z.object({
  id: z.string().min(1),
  routeId: z.string().min(1),
  authorId: z.string().min(1),
  /** 署名快照。作者将来改昵称，旧报告仍保留当时的署名。 */
  authorName: Nickname,
  startDate: ISODate,
  endDate: ISODate,
  distanceActualKm: z.number().nullable(),
  maxAltitudeActualM: z.number().int().nullable(),
  crowdObserved: z.enum(CROWD_LEVELS).nullable(),
  entryOutcome: EntryOutcomeSchema,
  body: z.string(),
  visibility: VisibilitySchema,
  status: ContentStatusSchema,
  createdAt: z.string(),
});

export type Report = z.infer<typeof ReportSchema>;

/** 报告 + 派生字段。`daysActual` 在这里算出来，不落库。 */
export interface ReportView extends Report {
  daysActual: number;
  photos: Photo[];
}

/* ────────────────────────  照片  ──────────────────────── */

export const PhotoSchema = z.object({
  id: z.string().min(1),
  /** 内容哈希。同一张图重复上传只落一份。 */
  sha256: z.string().length(64),
  mime: PhotoMimeSchema,
  bytes: z.number().int().positive(),
  /** 存储文件名（相对 data/uploads）。由 sha256 + 扩展名决定。 */
  file: z.string().min(1),
  /**
   * 上传时必须为 true —— 拒收任何未能成功剥离元数据的图。
   * 这个字段是**断言**，不是记录：photos.ts 里只有剥离成功才会落库。
   */
  metadataStripped: z.literal(true),
  visibility: VisibilitySchema,
  createdAt: z.string(),
});

export type Photo = z.infer<typeof PhotoSchema>;

/* ────────────────────────  评论  ──────────────────────── */

export const CommentInputSchema = z.object({
  reportId: z.string().min(1),
  body: z.string().trim().min(1, "写点什么").max(LIMITS.commentChars),
});

export const CommentSchema = z.object({
  id: z.string().min(1),
  reportId: z.string().min(1),
  authorId: z.string().min(1),
  authorName: Nickname,
  body: z.string(),
  status: ContentStatusSchema,
  createdAt: z.string(),
});

export type Comment = z.infer<typeof CommentSchema>;
export type CommentInput = z.infer<typeof CommentInputSchema>;
