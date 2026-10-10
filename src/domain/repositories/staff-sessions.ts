import { z } from "zod";

import type { StaffStage } from "@/domain/state-transitions";

import { db } from "./db";

// T-04 staff_sessions

export type StaffSession = {
  id: string;
  userId: string;
  stage: StaffStage;
  createdAt: Date;
  authenticatedAt: Date | null;
  lastActiveAt: Date;
  pendingTotpSecretEnc: string | null;
};

const sessionRowSchema = z.object({
  id: z.string(),
  user_id: z.string(),
  stage: z.enum(["pending_mfa", "active"]),
  created_at: z.string(),
  authenticated_at: z.string().nullable(),
  last_active_at: z.string(),
  pending_totp_secret_enc: z.string().nullable(),
});

// API-08 の手順 4。パスワードを確かめた段階（pending_mfa）で作る
export async function insertStaffSession(input: {
  tokenHash: string;
  userId: string;
  now: Date;
}): Promise<void> {
  const at = input.now.toISOString();
  const { error } = await db().from("staff_sessions").insert({
    token_hash: input.tokenHash,
    user_id: input.userId,
    stage: "pending_mfa",
    created_at: at,
    last_active_at: at,
  });
  if (error) {
    throw new Error(`staff_sessions に書けませんでした: ${error.message}`);
  }
}

// Cookie の値の SHA-256 で 1 件読む
export async function findStaffSessionByTokenHash(
  tokenHash: string,
): Promise<StaffSession | null> {
  const { data, error } = await db()
    .from("staff_sessions")
    .select(
      "id, user_id, stage, created_at, authenticated_at, last_active_at, pending_totp_secret_enc",
    )
    .eq("token_hash", tokenHash)
    .maybeSingle();
  if (error) {
    throw new Error(`staff_sessions を読めませんでした: ${error.message}`);
  }
  if (!data) return null;
  const row = sessionRowSchema.parse(data);
  return {
    id: row.id,
    userId: row.user_id,
    stage: row.stage,
    createdAt: new Date(row.created_at),
    authenticatedAt: row.authenticated_at
      ? new Date(row.authenticated_at)
      : null,
    lastActiveAt: new Date(row.last_active_at),
    pendingTotpSecretEnc: row.pending_totp_secret_enc,
  };
}

// API-09 の手順 4。pending_mfa → active（元には戻さない）
export async function activateStaffSession(
  id: string,
  now: Date,
): Promise<void> {
  const at = now.toISOString();
  const { error } = await db()
    .from("staff_sessions")
    .update({ stage: "active", authenticated_at: at, last_active_at: at })
    .eq("id", id)
    .eq("stage", "pending_mfa");
  if (error) {
    throw new Error(`staff_sessions を更新できませんでした: ${error.message}`);
  }
}

// API-30 の手順 4。有効な操作のたびに最後の操作日時を今にする
export async function touchStaffSession(id: string, now: Date): Promise<void> {
  const { error } = await db()
    .from("staff_sessions")
    .update({ last_active_at: now.toISOString() })
    .eq("id", id);
  if (error) {
    throw new Error(`staff_sessions を更新できませんでした: ${error.message}`);
  }
}

export async function deleteStaffSession(id: string): Promise<void> {
  const { error } = await db().from("staff_sessions").delete().eq("id", id);
  if (error) {
    throw new Error(`staff_sessions を消せませんでした: ${error.message}`);
  }
}

// API-12。Cookie の値で消す（無くても成功）
export async function deleteStaffSessionByTokenHash(
  tokenHash: string,
): Promise<void> {
  const { error } = await db()
    .from("staff_sessions")
    .delete()
    .eq("token_hash", tokenHash);
  if (error) {
    throw new Error(`staff_sessions を消せませんでした: ${error.message}`);
  }
}

// API-10 の手順 2。表示中の鍵が無ければ書き、今の鍵を返す（011 の ensure_pending_totp_secret）。
// 書いてから GET で読み直すと、Server Component の中では fetch のメモ化で書く前の結果が返るので、rpc 1 回で行う。
// コード待ちのセッションでなければ null
export async function ensurePendingTotpSecret(
  id: string,
  secretEnc: string,
): Promise<string | null> {
  const { data, error } = await db().rpc("ensure_pending_totp_secret", {
    p_session_id: id,
    p_secret_enc: secretEnc,
  });
  if (error) {
    throw new Error(`staff_sessions を更新できませんでした: ${error.message}`);
  }
  return z.string().nullable().parse(data);
}

// API-11 の手順 4。T-03 と T-04 を 1 つのトランザクションで更新する（010 の confirm_totp_enrollment）。
// コード待ちで表示中の鍵があるセッションでなければ false
export async function confirmTotpEnrollmentInDb(
  id: string,
  now: Date,
): Promise<boolean> {
  const { data, error } = await db().rpc("confirm_totp_enrollment", {
    p_session_id: id,
    p_now: now.toISOString(),
  });
  if (error) {
    throw new Error(`認証アプリの登録を確定できませんでした: ${error.message}`);
  }
  return z.boolean().parse(data);
}
