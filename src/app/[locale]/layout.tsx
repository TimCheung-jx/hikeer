import type { Metadata, Viewport } from "next";
import { Instrument_Serif, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { notFound } from "next/navigation";

import { FreshnessNotice } from "@/components/FreshnessNotice";
import { ensureFresh, ingestStatus } from "@/lib/freshness";
import { palette } from "@/lib/palette";
import { LocaleProvider } from "@/i18n/client";
import { DEFAULT_LOCALE, HTML_LANG, isLocale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";

import "../globals.css";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jakarta",
  display: "swap",
});

const editorial = Instrument_Serif({
  subsets: ["latin"],
  weight: ["400"],
  style: ["normal", "italic"],
  variable: "--font-editorial",
  display: "swap",
});

const jbmono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-jbmono",
  display: "swap",
});

export const SITE_COPY = copy({
  zh: {
    title: "hikeer · 徒步路线情报",
    description:
      "把散落在游记里的徒步情报，变成可筛选、可对比、可回溯出处的结构化数据。",
  },
  en: {
    title: "hikeer · Hiking Route Intelligence",
    description:
      "Scattered trip reports turned into structured data you can filter, compare, and trace back to its source.",
  },
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const t = pickCopy(locale, SITE_COPY);

  return {
    title: t("title"),
    description: t("description"),
    manifest: `/${locale}/manifest.webmanifest`,
    other: {
      "apple-mobile-web-app-capable": "yes",
    },
    appleWebApp: {
      capable: true,
      title: "hikeer",
      statusBarStyle: "default",
    },
    formatDetection: { telephone: false, date: false, address: false },
  };
}

export const viewport: Viewport = {
  themeColor: palette.paper,
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function LocaleLayout({
  children,
  params,
}: Readonly<{
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}>) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();
  const locale = raw;

  ensureFresh();
  const freshness = ingestStatus();

  return (
    <html
      lang={HTML_LANG[locale]}
      className={`${jakarta.variable} ${editorial.variable} ${jbmono.variable}`}
    >
      <body className="bg-paper text-ink font-sans antialiased selection:bg-brand/15 selection:text-ink">
        <LocaleProvider locale={locale}>
          <FreshnessNotice status={freshness} locale={locale} />
          {children}
        </LocaleProvider>
      </body>
    </html>
  );
}
