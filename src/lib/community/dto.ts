/**
 * 交流层 DTO
 * ==========
 *
 * 服务器组件算完、客户端组件渲染的**唯一**数据结构。
 *
 * 单独成一个模块（而不是放在 view.ts 里）是为了让客户端能安全地
 * `import type` —— view.ts 会 import next/headers 与 sqlite，
 * 那些东西不该出现在浏览器包里。
 *
 * 这些接口里**没有一个是原始库行**：能出现在这里的数据，
 * 都已经过 view.ts 的 `canView` 鉴权。
 */

import type { CrowdLevel } from "@/lib/schema";
import type { EntryOutcome, Visibility } from "./schema";

export interface PhotoDTO {
  id: string;
  mime: string;
  bytes: number;
}

export interface CommentDTO {
  id: string;
  authorName: string;
  body: string;
  createdAt: string;
  isMine: boolean;
}

export interface ReportDTO {
  id: string;
  authorName: string;
  isMine: boolean;
  startDate: string;
  endDate: string;
  /** 由起止日期推导，不是用户填的第二个字段 */
  daysActual: number;
  distanceActualKm: number | null;
  maxAltitudeActualM: number | null;
  crowdObserved: CrowdLevel | null;
  entryOutcome: EntryOutcome;
  body: string;
  visibility: Visibility;
  /** 命中审核规则、等站长放行 —— 只有作者自己看得见 */
  pendingReview: boolean;
  photos: PhotoDTO[];
  /**
   * 这张报告有照片、但**当前访客看不到**的张数。
   *
   * 必须显式传给界面：否则受管线路上的访客只看到文字、
   * 完全不知道下面本来有图 —— 那会让人以为作者没发图，
   * 而不是"发了但你得先有身份"。
   */
  photosHidden: number;
  comments: CommentDTO[];
  /** 与情报层的对账结果 */
  diffs: DiffItemDTO[];
  triggersReview: boolean;
  hasConflict: boolean;
}

export type DiffKindDTO = "match" | "mismatch" | "unknown" | "conflict";

export interface DiffItemDTO {
  key: "entry" | "days" | "distance" | "maxAltitude" | "crowd";
  label: string;
  kind: DiffKindDTO;
  actual: string | null;
  intel: string | null;
  note: string;
  triggerReview: boolean;
}

export interface CommunityDTO {
  /** 交流功能是否开启（未配 HIKEER_INVITE_CODE 则关闭） */
  enabled: boolean;
  viewer: { id: string; name: string } | null;
  tier: "open" | "managed" | "restricted";
  /** 这个档位为什么是这样，直接讲给用户听 */
  reason: string;
  reportDefault: Visibility;
  reportCeiling: Visibility;
  /** 当前访客看得到的报告 */
  reports: ReportDTO[];
  /** 当前访客看不到、但确实存在的条数 —— 显式说明，不假装没有 */
  hiddenFromViewer: number;
}
