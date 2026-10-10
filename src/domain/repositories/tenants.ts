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
