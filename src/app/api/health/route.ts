import type { RouteErrorBody } from "@/domain/errors";
import { newRequestId } from "@/domain/request-id";
import { checkHealth } from "@/domain/services/health";

// API-33 死活監視。UptimeRobot が 5 分ごとに呼び、Supabase Free の一時停止も防ぐ（インフラ・実行環境設計書 §6）。
// DB への問い合わせがあるのでビルド時には静的化されず、毎回のリクエストで動く
export async function GET(): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };
  const result = await checkHealth(newRequestId());
  if (!result.ok) {
    // API-33 は DB の失敗を 500 ではなく 503 で返す（API・IPO 契約 API-33）
    const body: RouteErrorBody = {
      error: { code: result.error.code, message: result.error.message },
    };
    return Response.json(body, { status: 503, headers });
  }
  return Response.json(result.data, { headers });
}
