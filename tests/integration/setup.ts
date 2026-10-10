import { config } from "dotenv";
import { Client } from "pg";

import { assertTestDatabase } from "../../scripts/lib/db-guard";

export { assertTestDatabase };

// 結合テストは .env.local の検証用プロジェクトにつなぐ。Next.js の外なので明示的に読む（要求定義書 §6 実装上の注意）
config({ path: ".env.local", quiet: true });

type Env = Record<string, string | undefined>;

// Vitest の globalSetup。どのテストファイルより先に 1 回だけ確かめ、だめなら全体を止める
export default function globalSetup(): void {
  assertTestDatabase();
}

export async function connectTestDatabase(
  env: Env = process.env,
): Promise<Client> {
  assertTestDatabase(env);
  const client = new Client({
    connectionString: env.SUPABASE_DB_URL,
    // Supabase の sslmode=require 相当（暗号化する、証明書は検証しない）
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  return client;
}

// public の全テーブル（マイグレーションの記録を除く）を空にする。CASCADE で子テーブルから消える。
// テストのあとは `npm run db:seed` で開発用のダミーデータを入れ直す（シーダーはタスク 7 で作る）
export async function resetDatabase(env: Env = process.env): Promise<void> {
  const client = await connectTestDatabase(env);
  try {
    const { rows } = await client.query<{ tablename: string }>(
      "select tablename from pg_tables where schemaname = 'public' and tablename <> 'schema_migrations'",
    );
    if (rows.length === 0) return;
    const tables = rows.map((r) => `public."${r.tablename}"`).join(", ");
    await client.query(`truncate table ${tables} cascade`);
  } finally {
    await client.end();
  }
}
