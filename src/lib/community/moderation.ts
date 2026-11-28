// i18n-allow-bilingual：本文件里的中文是**匹配规则与命中标签的数据**（招人/组队/受管线路名…），不是界面文案，翻译会让规则失效。
/**
 * 发帖前的最小审核
 * =================
 *
 * docs/PRD-community.md §7 说得很直接：**不做这三件就不要开放发帖。**
 *
 * 这里要拦的**不是脏话**，而是这个产品独有的风险：
 *
 *   「组织非法穿越的招人帖」
 *
 * 七藏沟官方明令「一切徒步登山露营活动均不能开展」，并**同时禁止村民充当向导**；
 * 白马雪山全面禁入。这类线路上的组队/带队/包进帖留在站上，站方是要承担责任的。
 *
 * ── 为什么是"拦截 → 待审"而不是"拦截 → 拒绝" ──
 *
 * 规则一定有误伤（"我们三个人一起去的"里就有"一起"）。
 * 直接拒绝会让用户莫名其妙，而**送人工看一眼**的成本在这个量级
 * （15 条路线、小圈子）几乎为零。所以命中就进 `hidden`，
 * 只有作者自己看得见，等站长放行。
 *
 * ── 规则为什么按"组合"而不是"单词" ──
 *
 * 「组队」在正常游记里是高频词（"感谢队友""组队去的"）。
 * 单独命中就拦会淹掉整条时间线。所以要求
 * **招揽词 + 受管线路名**同时出现，或招揽词 + 明确的组织语义。
 */

/** 招揽 / 组织语义 */
const SOLICIT = [
  "招人",
  "组队",
  "召集",
  "拼团",
  "带队",
  "带路",
  "收人",
  "报名费",
  "包进",
  "免报备",
  "不用报备",
  "绕过检查",
  "逃票",
  "闯",
  "拉群",
  "加我微信",
  "私信我",
];

/** 收费/商业组织语义 —— 与受管线路组合时风险最高 */
const COMMERCIAL = ["收费", "团费", "价格私聊", "名额有限", "定金", "尾款"];

export interface ModerationVerdict {
  /** 命中就进 hidden，等人工放行 */
  flagged: boolean;
  /** 命中的规则，写进日志便于回看误伤 */
  hits: string[];
}

/**
 * @param body      报告正文或评论正文
 * @param routeName 报告所属路线的名字
 * @param permitStatus 该路线的准入状态 —— 只有受管/禁止的线路才值得启用组合规则
 */
export function screenContent(
  body: string,
  routeName: string,
  permitStatus: string | null,
): ModerationVerdict {
  const hits: string[] = [];
  const text = body.toLowerCase();

  const hasSolicit = SOLICIT.filter((w) => text.includes(w));
  const hasCommercial = COMMERCIAL.filter((w) => text.includes(w));

  // 只在受管 / 禁入的线路上启用 —— 正常开放的线招人组队是合理需求
  const restricted = permitStatus === "forbidden" || permitStatus === "temp_closed" ||
    permitStatus === "managed";

  if (restricted) {
    if (hasSolicit.length > 0) {
      hits.push(`受管线路 + 组织语义（${hasSolicit.join("、")}）`);
    }
    if (hasCommercial.length > 0 && (hasSolicit.length > 0 || text.includes("向导"))) {
      hits.push(`受管线路 + 收费组织（${hasCommercial.join("、")}）`);
    }
  }

  // 与线路名同时出现的联系方式 —— 无论哪条线都拦
  const contact = /(加|联系)\s*(我|微信|vx|v信|qq)|1[3-9]\d{9}/i.test(body);
  if (contact && (hasSolicit.length > 0 || text.includes(routeName.toLowerCase()))) {
    hits.push("疑似留下联系方式组织活动");
  }

  return { flagged: hits.length > 0, hits };
}
