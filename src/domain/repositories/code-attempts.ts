import { db } from "./db";

export type CodeAttempt = {
  failCount: number;
  lockedUntil: Date | null;
};

// T-06 を接続元で 1 件読む
export async function findCodeAttempt(ip: string): Promise<CodeAttempt | null> {
  const { data, error } = await db()
    .from("code_attempts")
    .select("fail_count, locked_until")
    .eq("ip", ip)
    .maybeSingle<{ fail_count: number; locked_until: string | null }>();
  if (error) {
    throw new Error(`code_attempts を読めませんでした: ${error.message}`);
  }
  return data
    ? {
        failCount: data.fail_count,
        lockedUntil: data.locked_until ? new Date(data.locked_until) : null,
      }
    : null;
}

// API-01 の手順 4。読んでから書く（同時に大量に送られると 10 回を少し超えうるが、コードは 32^12 通りあり実害はない）
export async function saveCodeAttempt(
  ip: string,
  attempt: CodeAttempt & { lastFailedAt: Date },
): Promise<void> {
  const { error } = await db()
    .from("code_attempts")
    .upsert({
      ip,
      fail_count: attempt.failCount,
      locked_until: attempt.lockedUntil?.toISOString() ?? null,
      last_failed_at: attempt.lastFailedAt.toISOString(),
    });
  if (error) {
    throw new Error(`code_attempts に書けませんでした: ${error.message}`);
  }
}

// API-01 の手順 5。正しく入場したら回数を 0 に戻す（行を消す）
export async function deleteCodeAttempt(ip: string): Promise<void> {
  const { error } = await db().from("code_attempts").delete().eq("ip", ip);
  if (error) {
    throw new Error(`code_attempts を消せませんでした: ${error.message}`);
  }
}
