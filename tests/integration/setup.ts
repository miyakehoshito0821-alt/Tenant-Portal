import { config } from "dotenv";
import { Client } from "pg";

// 結合テストは .env.local の検証用プロジェクトにつなぐ。Next.js の外なので明示的に読む（要求定義書 §6 実装上の注意）
config({ path: ".env.local", quiet: true });

type Env = Record<string, string | undefined>;

// 接続先が検証用のプロジェクトでなければ、TRUNCATE する前に止める（検証設計書 前提環境、インフラ・実行環境設計書 §4）。
// ref は URL のホストかユーザー名の位置で確かめる。部分一致だとパスワードに含まれる ref でも通ってしまう
export function assertTestDatabase(env: Env = process.env): void {
  const ref = env.TEST_SUPABASE_PROJECT_REF?.trim();
  if (!ref) {
    throw new Error(
      "TEST_SUPABASE_PROJECT_REF が未設定です。検証用の Supabase プロジェクトの ref を .env.local に入れてください。結合テストを中止します",
    );
  }

  const dbUrl = parseUrl(env.SUPABASE_DB_URL);
  const pointsToRef =
    dbUrl !== null &&
    (decodeURIComponent(dbUrl.username) === `postgres.${ref}` ||
      dbUrl.hostname === `db.${ref}.supabase.co`);
  if (!pointsToRef) {
    throw new Error(
      "SUPABASE_DB_URL が TEST_SUPABASE_PROJECT_REF のプロジェクトを指していません。結合テストを中止します",
    );
  }

  // テスト中のアプリのコードは supabase-js でこちらにつなぐので、同じプロジェクトであることも確かめる
  const apiUrl = parseUrl(env.NEXT_PUBLIC_SUPABASE_URL);
  if (apiUrl === null || apiUrl.hostname !== `${ref}.supabase.co`) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL が TEST_SUPABASE_PROJECT_REF のプロジェクトを指していません。結合テストを中止します",
    );
  }
}

function parseUrl(value: string | undefined): URL | null {
  if (!value) return null;
  try {
    return new URL(value.trim());
  } catch {
    return null;
  }
}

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
