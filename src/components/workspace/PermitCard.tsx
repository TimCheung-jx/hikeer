import { PermitRequirements } from "@/components/PermitRequirements";
import { Tag, TagRow } from "@/components/Tag";
import { SectionHead } from "@/components/workspace/SectionHead";
import { OPEN_ENDED_TRUST_DAYS, daysSinceVerification } from "@/lib/availability";
import { UNKNOWN, permitSummary, shortDate } from "@/lib/display";
import { copy, pickCopy } from "@/i18n/copy";
import type { Locale } from "@/i18n/config";
import {
  guideLabel,
  permitStatusLabel,
  permitStatusSeverity,
  type Route,
} from "@/lib/schema";

/**
 * 要办什么手续
 * ============
 *
 * 规范 §3.4 要求「键值网格 + 徽标 + 可折叠细节」，取代叙述性文字墙。
 *
 * 旧版的问题是**信息密度被摊平了**：状态徽标、依据来源、六格键值、
 * 逐项要求、三个折叠全在同一张卡里，从"要办吗"到"多少钱"要读四行才知道。
 * 现在把"要办吗 / 多少钱 / 在哪办"提成三个并排的统计格 ——
 * 这是出发前真正会问的三个问题，顺序也按这个来。
 *
 * 逐项要求与材料仍然复用已有的 `PermitRequirements`（一项要求一行 + 徽标 +
 * 折叠的结构是跟数据一起长出来的，重写只会丢细节），只是折进 details。
 */

const COPY = copy({
  zh: {
    sectionTitle: "准入与许可",
    lastVerified: "最近核实 {n} 天前",
    statRequired: "要办吗",
    statCost: "多少钱",
    statWhere: "在哪办",
    itemsSuffix: " 项",
    requiredWord: "要",
    notNeeded: "不需要",
    hintNoBasis: "没有找到明确口径",
    hintNeedsPermit: "需要许可",
    hintNoPermit: "无需许可即可进入",
    freeLabel: "免费",
    hintFree: "官方标注免费",
    hintOfficial: "以入口/官方公告为准",
    hintAdvance: "必须提前办理",
    hintOnSite: "现场办理",
    statTitle: "{value}｜{hint}",
    expiredSuffix: "（核实已过期）",
    howFallback: "官方公告里写明的事项，出发前再核一次",
    requirementsFold: "逐项要求与材料（{n} 项）",
    companionGuide: "向导",
    companionHorse: "马帮",
    companionLight: "轻装",
    horseRequired: "必须",
    horseOptional: "可自行背负",
    lightYes: "可以（马帮/客栈）",
    lightNo: "需全程重装",
    foldHow: "公告原文摘录（含价格、罚则等未结构化的内容）",
    foldStatus: "为什么是这个状态 · 依据与时间线",
    foldNote: "补充说明",
    basisUnlinkedA:
      "状态依据未关联到单一条来源 —— 这个判断由多条公告综合得出，或依据本身只是转述。",
    basisUnlinkedB: "完整依据见下方「为什么是这个状态」。",
    basisLabel: "依据：",
    published: "· 发布于 {date}",
    publishedAge: "（{n} 天前）",
    publishedUnknown: "· 发布时间未标注",
  },
  en: {
    sectionTitle: "Access & permits",
    lastVerified: "Last verified {n} days ago",
    statRequired: "Permit needed?",
    statCost: "Cost",
    statWhere: "Where to apply",
    itemsSuffix: " items",
    requiredWord: "Required",
    notNeeded: "Not required",
    hintNoBasis: "No clear basis found",
    hintNeedsPermit: "Permit required",
    hintNoPermit: "No permit needed to enter",
    freeLabel: "Free",
    hintFree: "Listed as free by the source",
    hintOfficial: "Check the entrance or official notice",
    hintAdvance: "Must be arranged in advance",
    hintOnSite: "Apply on site",
    statTitle: "{value} — {hint}",
    expiredSuffix: " (verification expired)",
    howFallback: "Listed in the official notice — check again before you go",
    requirementsFold: "Requirements & documents ({n})",
    companionGuide: "Guide",
    companionHorse: "Pack animals",
    companionLight: "Light pack",
    horseRequired: "Required",
    horseOptional: "You can carry your own",
    lightYes: "Yes (pack animals/lodges)",
    lightNo: "Full pack throughout",
    foldHow: "Notice excerpt (prices, penalties and other unstructured details)",
    foldStatus: "Why this status · basis and timeline",
    foldNote: "Additional notes",
    basisUnlinkedA:
      "The status isn't tied to a single source — this call is drawn from several notices together, or the basis is itself second-hand.",
    basisUnlinkedB: "See 'Why this status' below for the full basis.",
    basisLabel: "Basis: ",
    published: "· published {date}",
    publishedAge: "({n} days ago)",
    publishedUnknown: "· publication date not stated",
  },
});

export function PermitCard({ route, locale }: { route: Route; locale: Locale }) {
  const t = pickCopy(locale, COPY);
  const { permit, logistics } = route;
  const sev = permitStatusSeverity(permit.status);
  const summary = permitSummary(route, locale);
  const statusLabel = permit.status ? permitStatusLabel(permit.status, locale) : UNKNOWN;

  /*
    「正常开放」过期后不能继续挂绿勾。

    这一条是界面一致性，不是新逻辑：判定引擎已经把开放状态做了 90 天保鲜期，
    顶部判定卡会报「无法判断」，而这里若还显示一个绿色 ✓ 正常开放，
    页面自己就自相矛盾了 —— 用户会挑那个绿的相信。
  */
  const verifiedAge = daysSinceVerification(route.provenance.lastVerifiedAt);
  const openExpired = permit.status === "open" && verifiedAge > OPEN_ENDED_TRUST_DAYS;

  const tone = openExpired
    ? "unknown"
    : sev === "danger"
      ? "danger"
      : sev === "warn"
        ? "warn"
        : sev === "ok"
          ? "ok"
          : "unknown";

  const icon = openExpired ? "?" : sev === "danger" ? "⛔" : sev === "warn" ? "▣" : "✓";

  const first = permit.requirements[0];
  /* 「多少钱」优先取真正收费的那一项：一条线路可能既有免费禁令、又有收费门票，
     直接看第一项会把「免费」当成结论。 */
  const costItem = permit.requirements.find((r) => r.cost) ?? first;
  const allFree = permit.requirements.length > 0 && permit.requirements.every((r) => r.free === true);
  const mustCount = permit.requirements.filter((r) => r.mandatory === true).length;
  const requiredCount =
    permit.requirements.length > 0
      ? `${mustCount || permit.requirements.length}`
      : t("requiredWord");

  /* 三个统计格：空值一律显示「未核实」，不猜、不填默认值 */
  const stats = [
    {
      k: t("statRequired"),
      v:
        permit.required === null
          ? UNKNOWN
          : permit.required
            ? `${requiredCount}${t("itemsSuffix")}`
            : t("notNeeded"),
      hint:
        permit.required === null
          ? t("hintNoBasis")
          : permit.required
            ? (first?.name ?? t("hintNeedsPermit"))
            : t("hintNoPermit"),
    },
    {
      k: t("statCost"),
      v: costItem?.cost ?? (allFree ? t("freeLabel") : UNKNOWN),
      hint: costItem?.free === true ? t("hintFree") : t("hintOfficial"),
    },
    {
      k: t("statWhere"),
      v: first?.where ?? UNKNOWN,
      hint: first?.leadTime ?? t(first?.mandatory === true ? "hintAdvance" : "hintOnSite"),
    },
  ];

  return (
    <section
      id="sec-permit"
      className="scroll-mt-12 rounded-lg border border-line bg-card p-3.5 shadow-card"
    >
      <SectionHead
        icon="permit"
        title={t("sectionTitle")}
        meta={t("lastVerified", { n: verifiedAge })}
      />

      <TagRow>
        <Tag tone={tone as "danger"} icon={icon}>
          {statusLabel}
          {openExpired && <span className="ml-1">{t("expiredSuffix")}</span>}
        </Tag>
        {/* summary 在「开放」这一态下正文就是同一个词，再渲染一遍会变成
            「✓ 正常开放 正常开放」 */}
        {summary.text === statusLabel || openExpired ? null : <Tag tone="muted">{summary.text}</Tag>}
      </TagRow>

      <StatusBasis route={route} locale={locale} />

      <div className="grid grid-cols-3 gap-1.5">
        {stats.map((s) => (
          <div key={s.k} className="min-w-0 rounded-md border border-line-soft px-2.5 py-1.5">
            <div className="text-ann text-ink-faint">{s.k}</div>
            <div
              className={`mt-0.5 truncate text-body font-semibold ${
                s.v === UNKNOWN ? "italic text-ink-faint/80" : "text-ink"
              }`}
              title={
                s.v === UNKNOWN ? undefined : t("statTitle", { value: s.v, hint: s.hint })
              }
            >
              {s.v}
            </div>
          </div>
        ))}
      </div>

      {/*
        一条视线级的「已经满足」提示：现场买票这类线，用户真正要确认的是
        "我到了门口还差什么"。完整要求放进 details，避免又变成文字墙。
      */}
      {first && (
        <div className="mt-2 flex items-start gap-1.5 rounded-md bg-ok-soft px-2.5 py-1.5">
          <span className="mt-px text-ann text-ok-ink" aria-hidden>
            ✓
          </span>
          <div className="min-w-0">
            <div className="text-body font-medium text-ok-ink">{first.name}</div>
            <div className="text-ann text-ok-ink/80">{permit.how ?? t("howFallback")}</div>
          </div>
        </div>
      )}

      {!first && permit.how && (
        <p className="mt-2 text-body leading-snug text-ink-soft">{permit.how}</p>
      )}

      {permit.requirements.length > 0 && (
        <details className="mt-2 border-t border-line-soft pt-1.5">
          <summary className="cursor-pointer list-none text-ann font-medium text-ink-faint transition hover:text-ink-soft [&::-webkit-details-marker]:hidden">
            {t("requirementsFold", { n: permit.requirements.length })}
            <span aria-hidden> ▾</span>
          </summary>
          <div className="mt-2">
            <PermitRequirements items={permit.requirements} locale={locale} />
          </div>
        </details>
      )}

      {/* 配套要素：一行说完，不再占六格 */}
      <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-line-soft pt-2 text-ann text-ink-faint">
        <span>
          {t("companionGuide")}{" "}
          <b className="font-medium text-ink-soft">
            {permit.guideRequired ? guideLabel(permit.guideRequired, locale) : UNKNOWN}
          </b>
        </span>
        <span>
          {t("companionHorse")}{" "}
          <b className="font-medium text-ink-soft">
            {permit.horseRequired === null
              ? UNKNOWN
              : permit.horseRequired
                ? t("horseRequired")
                : t("horseOptional")}
          </b>
        </span>
        <span>
          {t("companionLight")}{" "}
          <b className="font-medium text-ink-soft">
            {logistics.lightPackPossible === null
              ? UNKNOWN
              : logistics.lightPackPossible
                ? t("lightYes")
                : t("lightNo")}
          </b>
        </span>
      </div>

      {/* 长文本一律折叠 —— 这是"文字墙"问题的根治办法 */}
      {(permit.how || permit.statusNote || permit.note) && (
        <div className="mt-2 space-y-1.5 border-t border-line-soft pt-2">
          {permit.how && <Fold summary={t("foldHow")}>{permit.how}</Fold>}
          {permit.statusNote && <Fold summary={t("foldStatus")}>{permit.statusNote}</Fold>}
          {permit.note && <Fold summary={t("foldNote")}>{permit.note}</Fold>}
        </div>
      )}
    </section>
  );
}

function Fold({ summary, children }: { summary: string; children: React.ReactNode }) {
  return (
    <details>
      <summary className="cursor-pointer list-none text-ann font-medium text-ink-faint transition hover:text-ink-soft [&::-webkit-details-marker]:hidden">
        {summary} <span aria-hidden>▾</span>
      </summary>
      <p className="mt-1.5 whitespace-pre-line rounded-md bg-paper px-2.5 py-2 text-aux text-ink-soft">
        {children}
      </p>
    </details>
  );
}

/**
 * 准入状态的依据链
 * ================
 *
 * v1.4 新增 `permit.statusSourceUrl` 之前，"为什么是这个状态"只存在于
 * `statusNote` 那一段自由文本里 —— 读者读得到，但点不回去，程序也读不到。
 * 现在状态本身带上了一条可点击、可核实的出处。
 *
 * ── 为什么必须允许"未关联" ──
 *
 * 15 条里 2 条故意没有关联（贡嘎是"综合判断"，哈巴的报备要求"未见公告原文"）。
 * 如果为了整齐而给它俩硬指一条，那个链接就是**假的可核查入口** ——
 * 看起来有出处、点开却是别的公告。所以未关联时如实显示。
 */
function StatusBasis({ route, locale }: { route: Route; locale: Locale }) {
  const t = pickCopy(locale, COPY);
  const { permit } = route;
  const url = permit.statusSourceUrl;
  const src = url ? route.provenance.sources.find((s) => s.url === url) : undefined;

  if (!permit.status) return null;

  if (!src) {
    return (
      <p className="mt-2 text-ann leading-relaxed text-ink-faint">
        <span className="mr-1" aria-hidden>
          ○
        </span>
        {t("basisUnlinkedA")}
        <span className="text-ink-soft">{t("basisUnlinkedB")}</span>
      </p>
    );
  }

  const age = src.publishedAt ? daysSinceVerification(src.publishedAt) : null;

  return (
    <p className="mt-2 flex flex-wrap items-baseline gap-x-1 text-ann text-ink-faint">
      <span aria-hidden>◆</span>
      <span>{t("basisLabel")}</span>
      <a
        href={src.url}
        target="_blank"
        rel="noopener noreferrer"
        className="max-w-full truncate font-medium text-brand hover:underline"
        title={src.title}
      >
        {src.title}
      </a>
      {src.publishedAt ? (
        <span className="whitespace-nowrap">
          {t("published", { date: shortDate(src.publishedAt) })}
          {age !== null && age >= 0 && (
            <span className="text-ink-faint/80">{t("publishedAge", { n: age })}</span>
          )}
        </span>
      ) : (
        <span className="whitespace-nowrap">{t("publishedUnknown")}</span>
      )}
    </p>
  );
}
