/**
 * 装备分级
 * ========
 *
 * 用户反馈：装备是一片平铺的纯文本，看不出"哪些不带会出事、哪些只是舒服一点"。
 *
 * 分级规则说明（重要）：
 *   路线的 `gearEssential` 是**带说明的长句**（如「冰爪（垭口前后常年有冰雪路段）」），
 *   不是标签。我们按关键词把它归成两级 ——
 *
 *     安全必需  不带会有实际风险（失温 / 滑坠 / 晒伤 / 断联）
 *     建议携带  带与不带是舒适度与效率的差别
 *
 * ⚠ **这是我们的分级，不是官方要求。** 所以：
 *   ① 界面上标明这一点；
 *   ② 归不进任何关键词的一律放进"建议"，不放进"必需" ——
 *      把可带可不带的东西说成"必需"，会让人对清单失去信任。
 */

export type GearLevel = "safety" | "recommended";

export interface GearItem {
  /** 原始文本（可能带括号说明） */
  raw: string;
  /** 去掉括号后的短标签，用于勾选框 */
  label: string;
  /** 括号里的说明 */
  note: string | null;
  level: GearLevel;
}

/**
 * 安全必需的关键词。
 *
 * 覆盖四类会真正伤人的场景：
 *   失温 —— 保暖、羽绒、冲锋衣、睡袋、防潮垫
 *   滑坠 —— 冰爪、头盔、安全带、主锁、结组
 *   晒伤/雪盲 —— 墨镜、防晒、唇膏
 *   断联/失援 —— 头灯、充电宝、药品、急救、氧气、现金
 */
const SAFETY_KEYWORDS = [
  "冰爪", "头盔", "安全带", "主锁", "结组", "绳索", "冰镐",
  "保暖", "羽绒", "冲锋衣", "抓绒", "睡袋", "防潮垫", "手套", "帽子", "围脖",
  "墨镜", "雪镜", "防晒", "唇膏", "面罩",
  "头灯", "充电宝", "急救", "药品", "氧气", "现金", "应急",
  "防水徒步鞋", "高山靴", "徒步鞋", "溯溪鞋",
  "雨衣", "保温水壶",
];

export function classifyGear(items: string[]): GearItem[] {
  return items.map((raw) => {
    const m = raw.match(/^(.*?)[（(](.*?)[）)]\s*$/);
    const label = (m ? m[1] : raw).trim();
    const note = m ? m[2].trim() : null;
    const level: GearLevel = SAFETY_KEYWORDS.some((k) => raw.includes(k))
      ? "safety"
      : "recommended";
    return { raw, label, note, level };
  });
}

export const GEAR_LEVEL_META: Record<GearLevel, { title: string; hint: string }> = {
  safety: { title: "核心安全装备", hint: "不带会有实际风险" },
  recommended: { title: "辅助与消耗品", hint: "影响舒适度与效率" },
};
