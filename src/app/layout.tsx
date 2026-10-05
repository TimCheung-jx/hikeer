import type { Metadata, Viewport } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "hikeer · 高原徒步路线情报",
  description:
    "把散落在游记里的高原徒步情报，变成可筛选、可对比、可回溯出处的结构化数据。",
};

export const viewport: Viewport = {
  themeColor: "#f8fafc",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body className="bg-paper text-ink font-sans antialiased">{children}</body>
    </html>
  );
}
