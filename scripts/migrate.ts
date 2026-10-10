import { config } from "dotenv";
import { Client } from "pg";

import { applyMigrations } from "./lib/migrations";

// npm run db:migrate。.env.local は Next.js の実行時にしか読まれないので明示的に読む（要求定義書 §6 実装上の注意）
config({ path: ".env.local", quiet: true });

async function main(): Promise<void> {
  const connectionString = process.env.SUPABASE_DB_URL;
  if (!connectionString) {
    throw new Error("SUPABASE_DB_URL が未設定です");
  }
  const client = new Client({
    connectionString,
    // Supabase の sslmode=require 相当（暗号化する、証明書は検証しない）
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  try {
    const done = await applyMigrations(client, "db/migrations");
    console.log(
      done.length === 0
        ? "適用するマイグレーションはありません"
        : `適用しました: ${done.join(", ")}`,
    );
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
