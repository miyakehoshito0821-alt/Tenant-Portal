import { z } from "zod";

import { db } from "./db";

// T-03 users

export type StaffUser = {
  id: string;
  name: string;
  passwordHash: string;
  totpSecretEnc: string | null;
  isInquiry: boolean;
  isMaintainer: boolean;
  status: "active" | "inactive";
  loginLockedUntil: Date | null;
};

const userRowsSchema = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    password_hash: z.string(),
    totp_secret_enc: z.string().nullable(),
    is_inquiry: z.boolean(),
    is_maintainer: z.boolean(),
    status: z.enum(["active", "inactive"]),
    login_locked_until: z.string().nullable(),
  }),
);

function toUser(row: z.infer<typeof userRowsSchema>[number]): StaffUser {
  return {
    id: row.id,
    name: row.name,
    passwordHash: row.password_hash,
    totpSecretEnc: row.totp_secret_enc,
    isInquiry: row.is_inquiry,
    isMaintainer: row.is_maintainer,
    status: row.status,
    loginLockedUntil: row.login_locked_until
      ? new Date(row.login_locked_until)
      : null,
  };
}

// API-08 の手順 1。大文字と小文字を区別せずに探す（009 の find_user_by_email）
export async function findUserByEmail(
  email: string,
): Promise<StaffUser | null> {
  const { data, error } = await db().rpc("find_user_by_email", {
    p_email: email,
  });
  if (error) {
    throw new Error(`users を読めませんでした: ${error.message}`);
  }
  const rows = userRowsSchema.parse(data);
  return rows[0] ? toUser(rows[0]) : null;
}

export async function findUserById(id: string): Promise<StaffUser | null> {
  const { data, error } = await db()
    .from("users")
    .select(
      "id, name, password_hash, totp_secret_enc, is_inquiry, is_maintainer, status, login_locked_until",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) {
    throw new Error(`users を読めませんでした: ${error.message}`);
  }
  return data ? toUser(userRowsSchema.element.parse(data)) : null;
}

// API-08・API-09 の誤り（R-12-7）。5 回目なら受付停止の解除時刻を返す（009 の record_login_failure）
export async function recordLoginFailure(
  userId: string,
  now: Date,
): Promise<Date | null> {
  const { data, error } = await db().rpc("record_login_failure", {
    p_user_id: userId,
    p_now: now.toISOString(),
  });
  if (error) {
    throw new Error(`users を更新できませんでした: ${error.message}`);
  }
  const until = z.string().nullable().parse(data);
  return until ? new Date(until) : null;
}

// API-09 の手順 4。ログインを終えたら誤りの回数を 0 に戻す
export async function resetLoginFailures(
  userId: string,
  now: Date,
): Promise<void> {
  const { error } = await db()
    .from("users")
    .update({ login_fail_count: 0, updated_at: now.toISOString() })
    .eq("id", userId);
  if (error) {
    throw new Error(`users を更新できませんでした: ${error.message}`);
  }
}

// API-10 の手順 3。otpauth URI のアカウント名に使う
export async function findUserEmail(id: string): Promise<string | null> {
  const { data, error } = await db()
    .from("users")
    .select("email")
    .eq("id", id)
    .maybeSingle<{ email: string }>();
  if (error) {
    throw new Error(`users を読めませんでした: ${error.message}`);
  }
  return data?.email ?? null;
}

// API-07 の手順 7。通知の宛先（有効な問い合わせ担当の全員、R-05-7）
export async function listActiveInquiryEmails(): Promise<string[]> {
  const { data, error } = await db()
    .from("users")
    .select("email")
    .eq("status", "active")
    .eq("is_inquiry", true);
  if (error) {
    throw new Error(`users を読めませんでした: ${error.message}`);
  }
  return z
    .array(z.object({ email: z.string() }))
    .parse(data)
    .map((row) => row.email);
}
