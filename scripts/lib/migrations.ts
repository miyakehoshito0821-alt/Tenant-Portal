import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import type { Client } from "pg";

// db/migrations/ の連番 SQL を名前順に流し、流したものを schema_migrations に記録する（データモデル設計書 §7）。
// 1 ファイル = 1 トランザクション。途中で失敗したファイルは記録されず、次の実行でやり直す
export async function applyMigrations(
  client: Client,
  dir: string,
): Promise<string[]> {
  // supabase-js（PostgREST）から見えないよう、記録の表も RLS を有効にしてポリシーを作らない
  await client.query(`
    create table if not exists public.schema_migrations (
      name text primary key,
      applied_at timestamptz not null default now()
    );
    alter table public.schema_migrations enable row level security;
  `);

  const { rows } = await client.query<{ name: string }>(
    "select name from public.schema_migrations",
  );
  const applied = new Set(rows.map((r) => r.name));

  const files = (await readdir(dir))
    .filter((f) => /^\d{3}_.+\.sql$/.test(f))
    .sort();

  const done: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = await readFile(path.join(dir, file), "utf8");
    await client.query("begin");
    try {
      await client.query(sql);
      await client.query(
        "insert into public.schema_migrations (name) values ($1)",
        [file],
      );
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      throw new Error(`${file} の適用に失敗しました`, { cause: error });
    }
    done.push(file);
  }
  return done;
}
