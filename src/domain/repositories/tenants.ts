import { z } from "zod";

import { db } from "./db";

export type Tenant = {
  id: string;
  propertyId: string;
  name: string;
  codeVersion: number;
  status: "active" | "inactive";
};

type TenantRow = {
  id: string;
  property_id: string;
  name: string;
  code_version: number;
  status: "active" | "inactive";
};

// API-01。入力されたコードの HMAC で T-02 を 1 件読む（uq_tenants_code_hmac）。無ければ null
export async function findTenantByCodeHmac(
  codeHmac: string,
): Promise<Tenant | null> {
  const { data, error } = await db()
    .from("tenants")
    .select("id, property_id, name, code_version, status")
    .eq("code_hmac", codeHmac)
    .maybeSingle<TenantRow>();
  if (error) {
    throw new Error(`tenants を読めませんでした: ${error.message}`);
  }
  return data
    ? {
        id: data.id,
        propertyId: data.property_id,
        name: data.name,
        codeVersion: data.code_version,
        status: data.status,
      }
    : null;
}

// API-02 の手順 4。T-05 の tenant_id で T-02 を読む
export async function findTenantById(id: string): Promise<Tenant | null> {
  const { data, error } = await db()
    .from("tenants")
    .select("id, property_id, name, code_version, status")
    .eq("id", id)
    .maybeSingle<TenantRow>();
  if (error) {
    throw new Error(`tenants を読めませんでした: ${error.message}`);
  }
  return data
    ? {
        id: data.id,
        propertyId: data.property_id,
        name: data.name,
        codeVersion: data.code_version,
        status: data.status,
      }
    : null;
}

// Postgres の一意制約の違反（code_hmac の重複を見分ける）
const UNIQUE_VIOLATION = "23505";

export type TenantListRow = {
  id: string;
  name: string;
  status: "active" | "inactive";
  codeIssuedAt: Date;
  propertyName: string;
  propertyStatus: "active" | "inactive";
};

const listRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.enum(["active", "inactive"]),
  code_issued_at: z.string(),
  properties: z.object({
    name: z.string(),
    status: z.enum(["active", "inactive"]),
  }),
});

// API-17 の手順 2。T-02 を（物件で絞り）T-01 と結んで全件
export async function listTenantRows(input: {
  propertyId?: string;
}): Promise<TenantListRow[]> {
  let query = db()
    .from("tenants")
    .select("id, name, status, code_issued_at, properties(name, status)");
  if (input.propertyId) query = query.eq("property_id", input.propertyId);
  const { data, error } = await query;
  if (error) {
    throw new Error(`tenants を読めませんでした: ${error.message}`);
  }
  return z
    .array(listRowSchema)
    .parse(data)
    .map((row) => ({
      id: row.id,
      name: row.name,
      status: row.status,
      codeIssuedAt: new Date(row.code_issued_at),
      propertyName: row.properties.name,
      propertyStatus: row.properties.status,
    }));
}

// API-18 の手順 4。code_hmac が重複したら null（呼び出し元がコードを作り直す）
export async function insertTenant(input: {
  propertyId: string;
  name: string;
  codeHmac: string;
  now: Date;
}): Promise<string | null> {
  const { data, error } = await db()
    .from("tenants")
    .insert({
      property_id: input.propertyId,
      name: input.name,
      code_hmac: input.codeHmac,
      code_issued_at: input.now.toISOString(),
    })
    .select("id")
    .single<{ id: string }>();
  if (error?.code === UNIQUE_VIOLATION) return null;
  if (error) {
    throw new Error(`tenants に書けませんでした: ${error.message}`);
  }
  return data.id;
}

// API-19 の手順 3。新しいコードの HMAC にし、code_version を 1 つ上げ、有効に戻す。
// 読んだ版のままのときだけ更新する（同時の再発行で版を飛ばさない）。code_hmac が重複したら null、版が変わっていたら false
export async function reissueTenantCodeInDb(input: {
  id: string;
  codeVersion: number;
  codeHmac: string;
  now: Date;
}): Promise<boolean | null> {
  const { data, error } = await db()
    .from("tenants")
    .update({
      code_hmac: input.codeHmac,
      code_version: input.codeVersion + 1,
      code_issued_at: input.now.toISOString(),
      status: "active",
      deactivated_at: null,
      updated_at: input.now.toISOString(),
    })
    .eq("id", input.id)
    .eq("code_version", input.codeVersion)
    .select("id");
  if (error?.code === UNIQUE_VIOLATION) return null;
  if (error) {
    throw new Error(`tenants を更新できませんでした: ${error.message}`);
  }
  return (data ?? []).length === 1;
}

// API-20 の手順 3。有効なときだけ無効にする（すでに無効なら何もしない）
export async function deactivateTenantInDb(
  id: string,
  now: Date,
): Promise<void> {
  const { error } = await db()
    .from("tenants")
    .update({
      status: "inactive",
      deactivated_at: now.toISOString(),
      updated_at: now.toISOString(),
    })
    .eq("id", id)
    .eq("status", "active");
  if (error) {
    throw new Error(`tenants を更新できませんでした: ${error.message}`);
  }
}
