import { config } from "dotenv";
import { Client } from "pg";

import { assertTestDatabase } from "./lib/db-guard";
import { seed } from "./lib/seed";

// npm run db:seed。.env.local は Next.js の実行時にしか読まれないので明示的に読む（要求定義書 §6 実装上の注意）
config({ path: ".env.local", quiet: true });

async function main(): Promise<void> {
  // 全行を消して入れ直すので、検証用のプロジェクトにだけ流す（データモデル設計書 §5「開発環境だけ」）
  assertTestDatabase(process.env, "シーダー");
  const hmacKey = process.env.TENANT_CODE_HMAC_KEY?.trim();
  if (!hmacKey) {
    throw new Error("TENANT_CODE_HMAC_KEY が未設定です");
  }

  const client = new Client({
    connectionString: process.env.SUPABASE_DB_URL,
    // Supabase の sslmode=require 相当（暗号化する、証明書は検証しない）
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  try {
    const { codes, staff } = await seed(client, { hmacKey });
    // DB には HMAC しか残らないので、発行したコードはここで一度だけ見せる（R-08-2）
    console.log(
      "デモのテナントコード（DB には残りません。必要なら控えてください）:",
    );
    for (const t of codes) {
      console.log(`  ${t.code}  ${t.propertyName} / ${t.tenantName}`);
    }
    // パスワードも DB にはハッシュしか残らない。認証アプリは初回ログインで登録する（R-12-5）
    console.log(
      "デモの職員（パスワードは DB には残りません。必要なら控えてください）:",
    );
    for (const s of staff) {
      console.log(`  ${s.email}  ${s.password}  ${s.roles}`);
    }
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
