import type { Locale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";
import type { PermitRequirement } from "@/lib/schema";

const COPY = copy({
  zh: {
    footer:
      "以上为公告中已写明的事项。标「未核实」的字段表示原文没有交代 —— 那通常意味着流程本身不透明，出发前务必自行向主管部门确认。",
    where: "办理地点",
    leadTime: "耗时",
    cost: "费用",
    limit: "限制",
    materials: "所需材料",
    note: "补充说明 ▾",
    mandatory: "必须",
    notMandatory: "非强制",
    mandatoryUnknown: "强制与否未核实",
    free: "免费",
    notice: "公告 ↗",
    noticeTitle: "查看官方公告原文",
  },
  en: {
    footer:
      "The items above are what the official notice states explicitly. Fields marked “unverified” were not covered by the text — which usually means the process itself is opaque. Always confirm with the relevant authority before you set out.",
    where: "Where to apply",
    leadTime: "Processing time",
    cost: "Cost",
    limit: "Restrictions",
    materials: "Documents required",
    note: "Notes ▾",
    mandatory: "Required",
    notMandatory: "Not mandatory",
    mandatoryUnknown: "Mandatory status unverified",
    free: "Free",
    notice: "Notice ↗",
    noticeTitle: "View the original official notice",
  },
});

/**
 * 准入要求卡片
 * ============
 *
 * 用户反馈原话：左边的「准入与许可」是一面**文字墙**，读起来很累，
 * 在手机上或者户外根本扫不动。
 *
 * 改法：一项要求一张卡，卡上只放能在 3 秒内读完的字段 ——
 * 去哪办、多少钱、要多久、要带什么、谁不能办。
 * 叙述性内容收进"补充说明"折叠里，需要时再展开。
 *
 * 视觉标签是刻意的：
 *   `必须` 用红 —— 不办就进不去
 *   `免费` 用绿 —— 省钱这件事值得一眼看到
 * 因为"要不要花钱、要不要跑一趟"是决定行程可行性的两个首要问题。
 */

export function PermitRequirements({
  items,
  locale,
}: {
  items: PermitRequirement[];
  /** 语言：卡片里的标签与徽标文案都要按语言取 */
  locale: Locale;
}) {
  if (items.length === 0) return null;
  const t = pickCopy(locale, COPY);

  return (
    <div className="space-y-2.5">
      {items.map((r, i) => (
        <RequirementCard key={`${r.name}-${i}`} req={r} locale={locale} />
      ))}
      <p className="text-ann leading-relaxed text-ink-faint">{t("footer")}</p>
    </div>
  );
}

function RequirementCard({ req, locale }: { req: PermitRequirement; locale: Locale }) {
  const t = pickCopy(locale, COPY);

  // 只显示确实有值的字段。空字段留一个占位行比不显示更糟 ——
  // 一屏的"未核实"会让人以为整个流程都查不到。
  const fields: { label: string; value: string }[] = [];
  if (req.where) fields.push({ label: t("where"), value: req.where });
  if (req.leadTime) fields.push({ label: t("leadTime"), value: req.leadTime });
  if (req.cost) fields.push({ label: t("cost"), value: req.cost });
  if (req.ageLimit) fields.push({ label: t("limit"), value: req.ageLimit });

  return (
    <div className="overflow-hidden rounded-lg border border-line bg-card">
      {/* 标题行：名称 + 标签 + 来源 */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line-soft px-3 py-2">
        <span className="text-body font-semibold text-ink">{req.name}</span>

        {req.mandatory === true && (
          <span className="rounded-md bg-danger-soft px-1.5 py-0.5 text-ann font-semibold text-danger-ink">
            {t("mandatory")}
          </span>
        )}
        {/*
          mandatory=false 有两种含义：'可选/建议' 与 '根本不需要办'
          （例如「边防证（不需要）」）。渲染成「建议」在后一种情况下正好说反了。
          「非强制」对两者都成立，所以用它。
        */}
        {req.mandatory === false && (
          <span className="rounded-md bg-line-soft px-1.5 py-0.5 text-ann font-medium text-ink-faint">
            {t("notMandatory")}
          </span>
        )}
        {req.mandatory === null && (
          <span className="rounded-md border border-dashed border-line px-1.5 py-0.5 text-ann text-ink-faint">
            {t("mandatoryUnknown")}
          </span>
        )}

        {req.free === true && (
          <span className="rounded-md bg-ok-soft px-1.5 py-0.5 text-ann font-semibold text-ok-ink">
            {t("free")}
          </span>
        )}

        {req.sourceUrl && (
          <a
            href={req.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-auto shrink-0 text-ann text-ink-faint transition hover:text-brand"
            title={t("noticeTitle")}
          >
            {t("notice")}
          </a>
        )}
      </div>

      {/* 键值区 */}
      {fields.length > 0 && (
        <dl className="grid gap-x-4 gap-y-1.5 px-3 py-2.5 sm:grid-cols-2">
          {fields.map((f) => (
            <div key={f.label} className="flex gap-2 text-aux">
              <dt className="w-[3.5em] shrink-0 text-ink-faint">{f.label}</dt>
              <dd className="min-w-0 flex-1 leading-snug text-ink-soft">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {/* 材料：单独一行标签，材料通常是清单形态 */}
      {req.materials.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 px-3 pb-2.5">
          <span className="text-ann text-ink-faint">{t("materials")}</span>
          {req.materials.map((m) => (
            <span
              key={m}
              className="rounded-md bg-paper px-1.5 py-0.5 text-aux text-ink-soft"
            >
              {m}
            </span>
          ))}
        </div>
      )}

      {/* 补充说明：折叠，不占视野 */}
      {req.note && (
        <details className="border-t border-line-soft">
          <summary className="cursor-pointer list-none px-3 py-1.5 text-ann text-ink-faint transition hover:text-ink-soft [&::-webkit-details-marker]:hidden">
            {t("note")}
          </summary>
          <p className="px-3 pb-2.5 text-aux leading-relaxed text-ink-soft">{req.note}</p>
        </details>
      )}
    </div>
  );
}
