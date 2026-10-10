import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

// repository が使う Supabase クライアント。Supabase クライアントはここと repositories/ の外で使わない（SPEC.md Boundaries）。
// RLS はポリシーなしなので、サーバー専用の SUPABASE_SECRET_KEY でだけ読み書きできる（データモデル設計書 アクセスの経路）
const envSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  SUPABASE_SECRET_KEY: z.string().trim().min(1),
});

let client: SupabaseClient | undefined;

export function db(): SupabaseClient {
  if (!client) {
    const parsed = envSchema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error(
        "Supabase の接続設定（NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SECRET_KEY）がありません",
      );
    }
    // Supabase Auth は使わない（要求定義書 §6 認証）ので、セッションの保存と更新を切る
    client = createClient(
      parsed.data.NEXT_PUBLIC_SUPABASE_URL,
      parsed.data.SUPABASE_SECRET_KEY,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      },
    );
  }
  return client;
}
