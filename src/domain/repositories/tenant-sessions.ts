import { db } from "./db";

export type TenantSession = {
  tenantId: string;
  codeVersion: number;
  expiresAt: Date;
};

// API-01 の手順 6。created_at と expires_at はどちらも渡された時計から書く（T-05 の CHECK が両方の差を見る）
export async function insertTenantSession(input: {
  tokenHash: string;
  tenantId: string;
  codeVersion: number;
  createdAt: Date;
  expiresAt: Date;
}): Promise<void> {
  const { error } = await db().from("tenant_sessions").insert({
    token_hash: input.tokenHash,
    tenant_id: input.tenantId,
    code_version: input.codeVersion,
    created_at: input.createdAt.toISOString(),
    expires_at: input.expiresAt.toISOString(),
  });
  if (error) {
    throw new Error(`tenant_sessions に書けませんでした: ${error.message}`);
  }
}

// API-02 の手順 2。Cookie の値の SHA-256 で 1 件読む
export async function findTenantSessionByTokenHash(
  tokenHash: string,
): Promise<TenantSession | null> {
  const { data, error } = await db()
    .from("tenant_sessions")
    .select("tenant_id, code_version, expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle<{
      tenant_id: string;
      code_version: number;
      expires_at: string;
    }>();
  if (error) {
    throw new Error(`tenant_sessions を読めませんでした: ${error.message}`);
  }
  return data
    ? {
        tenantId: data.tenant_id,
        codeVersion: data.code_version,
        expiresAt: new Date(data.expires_at),
      }
    : null;
}
