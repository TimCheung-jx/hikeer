"use client";

/**
 * 机器翻译提示（仅英文页）
 * ========================
 *
 * 英文版内容（尤其是 104 条路线的正文）是机器翻译 + 人工审校规范产出的。
 * 承认这一点比假装没有更可信，也给了读者一个**回到原文**的出口：
 * 右侧链接直接跳到同一页面的中文版。
 *
 * 为什么不放在页脚：这是关于"你正在读的内容"的说明，属于正文的一部分，
 * 藏在页脚等于没有。
 */

import { usePathname } from "next/navigation";

import { splitLocale, withLocale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";

const COPY = copy({
  zh: {
    body: "英文版由机器翻译，中文原文为准。",
    link: "查看中文版",
  },
  en: {
    body: "This English edition is machine-translated. The Chinese original prevails.",
    link: "Read the Chinese original",
  },
});

export function MachineNotice() {
  const pathname = usePathname() ?? "/";
  const t = pickCopy("en", COPY);
  const zhHref = withLocale("zh", splitLocale(pathname).path);

  return (
    <div className="border-b border-line/60 bg-card/60">
      <div className="mx-auto flex max-w-[1320px] flex-wrap items-baseline gap-x-2 gap-y-1 px-5 py-1.5 text-ann text-ink-faint sm:px-8">
        <span>{t("body")}</span>
        <a href={zhHref} className="font-medium text-brand transition hover:underline">
          {t("link")}
        </a>
      </div>
    </div>
  );
}
