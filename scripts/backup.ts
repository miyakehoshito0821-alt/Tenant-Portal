import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { parse } from "dotenv";
import { Client } from "pg";

import {
  backupFileName,
  backupPrefix,
  backupsToRemove,
  restoreHeader,
} from "./lib/backup";

// npm run db:backup [-- --env <ファイル>]（インフラ・実行環境設計書 §6 データストア運用）。
// 指定したファイル（既定は .env.local = 検証用）の SUPABASE_DB_URL の DB から、public の表のデータを pg_dump で
// 1 ファイルに書き出し、backups/ に置く（Git に入れない）。同じ接続先のファイルは直近 3 回分を残す。
// 本番は、開発者の PC の本番用のファイル（Git 管理外）を --env で渡す。スキーマはマイグレーションで作るので含めない
const BACKUP_DIR = "backups";
const KEEP = 3;

const { values } = parseArgs({
  options: { env: { type: "string", default: ".env.local" } },
});

async function main(): Promise<void> {
  const env = parse(readFileSync(values.env!));
  const connectionString = env.SUPABASE_DB_URL?.trim();
  if (!connectionString) {
    throw new Error(`${values.env} に SUPABASE_DB_URL がありません`);
  }

  // public の表の一覧と、サーバーの版（pg_dump は自分より新しいサーバーを扱えない）
  const client = new Client({
    connectionString,
    // Supabase の sslmode=require 相当（暗号化する、証明書は検証しない）
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  let tables: string[];
  let serverMajor: number;
  try {
    tables = (
      await client.query<{ tablename: string }>(
        "select tablename from pg_tables where schemaname = 'public' order by tablename",
      )
    ).rows.map((r) => r.tablename);
    const { rows } = await client.query<{ server_version_num: string }>(
      "show server_version_num",
    );
    serverMajor = Math.floor(Number(rows[0].server_version_num) / 10000);
  } finally {
    await client.end();
  }

  const version = spawnSync("pg_dump", ["--version"], { encoding: "utf8" });
  if (version.error || version.status !== 0) {
    throw new Error(
      "pg_dump が見つかりません。PostgreSQL の公式の apt リポジトリから postgresql-client（DB と同じか新しい版）を入れてください",
    );
  }
  const clientMajor = Number(/(\d+)\./.exec(version.stdout)?.[1] ?? 0);
  if (clientMajor < serverMajor) {
    throw new Error(
      `pg_dump ${clientMajor} は DB（${serverMajor}）より古いので使えません`,
    );
  }

  // パスワードはコマンドの引数に出さず、環境変数で渡す
  const url = new URL(connectionString);
  const password = decodeURIComponent(url.password);
  url.password = "";
  url.searchParams.set("sslmode", "require");
  const dump = spawnSync(
    "pg_dump",
    [
      "--data-only",
      "--schema=public",
      "--no-owner",
      "--no-privileges",
      "--dbname",
      url.toString(),
    ],
    {
      encoding: "utf8",
      env: { ...process.env, PGPASSWORD: password },
      maxBuffer: 1024 * 1024 * 1024,
    },
  );
  if (dump.status !== 0) {
    throw new Error(`pg_dump が失敗しました: ${dump.stderr.trim()}`);
  }

  mkdirSync(BACKUP_DIR, { recursive: true });
  const file = join(BACKUP_DIR, backupFileName(connectionString, new Date()));
  writeFileSync(file, restoreHeader(tables) + dump.stdout, { mode: 0o600 });
  chmodSync(file, 0o600);
  console.log(`書き出しました: ${file}（表 ${tables.length} 個）`);

  for (const old of backupsToRemove(
    readdirSync(BACKUP_DIR),
    backupPrefix(connectionString),
    KEEP,
  )) {
    rmSync(join(BACKUP_DIR, old));
    console.log(`古いバックアップを消しました: ${old}`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
