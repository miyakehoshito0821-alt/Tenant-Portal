import type { Metadata } from "next";
import { BIZ_UDPGothic } from "next/font/google";
import { connection } from "next/server";
import { Suspense } from "react";

import { NoticeBanner } from "@/components/NoticeBanner";
import { getActiveNotices } from "@/domain/services/notices";

import "./globals.css";

// 本文の書体（画面設計書 §3）。@theme の --font-sans はモックのまま写し、
// next/font の生成した書体名は body の className で当てる（クラスが body の要素セレクタより強い）
const bizUdpGothic = BIZ_UDPGothic({
  weight: ["400", "700"],
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "テナントポータル",
};

// C.E-01。告知は毎回のリクエストで DB から読む（時刻を使うので connection() のあと）
async function ActiveNotices() {
  await connection();
  const messages = await getActiveNotices(new Date());
  return <NoticeBanner messages={messages} />;
}

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ja">
      <body className={bizUdpGothic.className}>
        <Suspense fallback={null}>
          <ActiveNotices />
        </Suspense>
        {children}
      </body>
    </html>
  );
}
