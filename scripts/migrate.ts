import { Client } from "pg";

import { envFileArg, readDbUrl } from "./lib/env-file";
import { applyMigrations } from "./lib/migrations";

// npm run db:migrate [-- --env <ファイル>]。既定は .env.local（検証用）。本番は本番用のファイルを渡す
// （インフラ・実行環境設計書 §5 マイグレーション適用。.env.local は Next.js の実行時にしか読まれないので明示的に読む）
const { envFile } = envFileArg(process.argv.slice(2));

async function main(): Promise<void> {
  const connectionString = readDbUrl(envFile);
  console.log(`接続先: ${envFile} の SUPABASE_DB_URL`);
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
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
