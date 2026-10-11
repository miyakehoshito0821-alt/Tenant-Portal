import { createHash, timingSafeEqual } from "node:crypto";

import type { NextRequest } from "next/server";

import { runCleanup } from "@/domain/services/cleanup";

// JOB-01 の入口。Vercel Cron が 1 日 1 回 GET で呼び、CRON_SECRET を Authorization: Bearer で送る。
// 一致しなければ 401（インフラ・実行環境設計書 §5 Cron の保護。
// https://vercel.com/docs/cron-jobs/manage-cron-jobs#securing-cron-jobs ）
export async function GET(request: NextRequest): Promise<Response> {
  if (!authorized(request.headers.get("authorization"))) {
    return new Response("Unauthorized", {
      status: 401,
      headers: { "Cache-Control": "no-store" },
    });
  }
  const result = await runCleanup({ now: new Date() });
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}

function authorized(header: string | null): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || !header) return false;
  // 長さに関係なく同じ時間で比べるため、両方をハッシュにしてから比べる
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}
