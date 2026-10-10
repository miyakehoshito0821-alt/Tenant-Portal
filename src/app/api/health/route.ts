import { checkHealth } from "@/domain/services/health";

// API-33 死活監視。UptimeRobot が 5 分ごとに呼び、Supabase Free の一時停止も防ぐ（インフラ・実行環境設計書 §6）。
// DB への問い合わせがあるのでビルド時には静的化されず、毎回のリクエストで動く
export async function GET(): Promise<Response> {
  await checkHealth();
  return Response.json(
    { status: "ok" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
