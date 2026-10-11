import { Client } from "pg";
import { z } from "zod";

import { generatePassword, hashPassword } from "@/domain/crypto/password";

import { DEFAULT_ENV_FILE, readDbUrl } from "./env-file";

// 運用者のスクリプト（R-12-6）: 職員の作成・パスワードの再設定・認証アプリの登録のやり直し。
// ポータルに画面は作らない。初期パスワードはスクリプトが作り、DB にはハッシュだけを持つ（タスク 17 で合意）。
// 再設定・やり直しはその職員のセッション（T-04）をすべて消し、次のログインを R-12-5 からにする

const emailSchema = z.email("メールアドレスの形ではありません");

export async function createStaff(
  client: Client,
  input: { email: string; name: string; inquiry: boolean; maintainer: boolean },
): Promise<{ password: string }> {
  const email = emailSchema.parse(input.email.trim());
  // ck_users_has_role（Q7）でも止まるが、運用者に分かる文で先に止める
  if (!input.inquiry && !input.maintainer) {
    throw new Error(
      "権限を 1 つ以上付けてください（--inquiry 問い合わせ担当 / --maintainer マニュアル保守担当）",
    );
  }
  const password = generatePassword();
  await client.query(
    `insert into public.users (email, name, password_hash, is_inquiry, is_maintainer)
     values ($1, $2, $3, $4, $5)`,
    [
      email,
      input.name.trim(),
      await hashPassword(password),
      input.inquiry,
      input.maintainer,
    ],
  );
  return { password };
}

export async function resetStaffPassword(
  client: Client,
  input: { email: string },
): Promise<{ password: string }> {
  const password = generatePassword();
  const passwordHash = await hashPassword(password);
  await updateAndSignOut(
    client,
    input.email,
    "update public.users set password_hash = $2, updated_at = now() where id = $1",
    [passwordHash],
  );
  return { password };
}

export async function resetStaffTotp(
  client: Client,
  input: { email: string },
): Promise<void> {
  await updateAndSignOut(
    client,
    input.email,
    "update public.users set totp_secret_enc = null, updated_at = now() where id = $1",
    [],
  );
}

// メールアドレス（大文字と小文字を区別しない）で職員を探して更新し、その職員のセッションをすべて消す。1 トランザクション
async function updateAndSignOut(
  client: Client,
  email: string,
  sql: string,
  params: unknown[],
): Promise<void> {
  await client.query("begin");
  try {
    const { rows } = await client.query<{ id: string }>(
      "select id from public.users where lower(email) = lower($1) for update",
      [email.trim()],
    );
    if (rows.length === 0) {
      throw new Error(`${email.trim()} の職員は登録されていません`);
    }
    await client.query(sql, [rows[0].id, ...params]);
    await client.query("delete from public.staff_sessions where user_id = $1", [
      rows[0].id,
    ]);
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}

// scripts/staff-*.ts の入口。.env.local を読み（すでにある環境変数は上書きしない）、SUPABASE_DB_URL につないで fn を流す。
// 本番の職員は、SUPABASE_DB_URL を本番の値にして流す（インフラ・実行環境設計書 §3）
export function runStaffScript(
  fn: (client: Client) => Promise<void>,
  envFile: string = DEFAULT_ENV_FILE,
): void {
  (async () => {
    // 既定は .env.local（検証用）。本番は --env で本番用のファイルを渡す（インフラ・実行環境設計書 §4）
    const connectionString = readDbUrl(envFile);
    console.log(`接続先: ${envFile} の SUPABASE_DB_URL`);
    const client = new Client({
      connectionString,
      // Supabase の sslmode=require 相当（暗号化する、証明書は検証しない）
      ssl: { rejectUnauthorized: false },
    });
    await client.connect();
    try {
      await fn(client);
    } finally {
      await client.end();
    }
  })().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
