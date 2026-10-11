import { z } from "zod";

import { db } from "./db";

export type Property = {
  id: string;
  name: string;
  emergencyName: string;
  emergencyTel: string;
  officeName: string;
  officeTel: string;
  status: "active" | "inactive";
};

type PropertyRow = {
  id: string;
  name: string;
  emergency_name: string;
  emergency_tel: string;
  office_name: string;
  office_tel: string;
  status: "active" | "inactive";
};

// T-01 を id で 1 件読む。無ければ null
export async function findPropertyById(id: string): Promise<Property | null> {
  const { data, error } = await db()
    .from("properties")
    .select(
      "id, name, emergency_name, emergency_tel, office_name, office_tel, status",
    )
    .eq("id", id)
    .maybeSingle<PropertyRow>();
  if (error) {
    throw new Error(`properties を読めませんでした: ${error.message}`);
  }
  return data
    ? {
        id: data.id,
        name: data.name,
        emergencyName: data.emergency_name,
        emergencyTel: data.emergency_tel,
        officeName: data.office_name,
        officeTel: data.office_tel,
        status: data.status,
      }
    : null;
}

export type PropertyOption = {
  id: string;
  name: string;
  status: "active" | "inactive";
};

// API-21 の選択肢の部分。T-01 を名前順に（S-07・S-09・S-10・S-13 の物件の選択肢）
export async function listPropertyOptions(): Promise<PropertyOption[]> {
  const { data, error } = await db()
    .from("properties")
    .select("id, name, status")
    .order("name", { ascending: true });
  if (error) {
    throw new Error(`properties を読めませんでした: ${error.message}`);
  }
  return z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        status: z.enum(["active", "inactive"]),
      }),
    )
    .parse(data);
}

export type PropertySummary = {
  id: string;
  name: string;
  status: "active" | "inactive";
  activeTenantCount: number;
  bookCount: number;
  failedCount: number;
  processingCount: number;
};

const summaryRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.enum(["active", "inactive"]),
  tenants: z.array(z.object({ status: z.enum(["active", "inactive"]) })),
  books: z.array(
    z.object({ status: z.enum(["processing", "ready", "failed"]) }),
  ),
});

// API-21 の手順 3。T-01 を名前順に、有効なテナント数・冊数・反映状態の集計を添えて読む
export async function listPropertySummaries(): Promise<PropertySummary[]> {
  const { data, error } = await db()
    .from("properties")
    .select("id, name, status, tenants(status), books(status)")
    .order("name", { ascending: true });
  if (error) {
    throw new Error(`properties を読めませんでした: ${error.message}`);
  }
  return z
    .array(summaryRowSchema)
    .parse(data)
    .map((row) => ({
      id: row.id,
      name: row.name,
      status: row.status,
      activeTenantCount: row.tenants.filter((t) => t.status === "active")
        .length,
      bookCount: row.books.length,
      failedCount: row.books.filter((b) => b.status === "failed").length,
      processingCount: row.books.filter((b) => b.status === "processing")
        .length,
    }));
}

// API-23 の手順 3。物件の有効なテナント数
export async function countActiveTenants(propertyId: string): Promise<number> {
  const { count, error } = await db()
    .from("tenants")
    .select("id", { count: "exact", head: true })
    .eq("property_id", propertyId)
    .eq("status", "active");
  if (error) {
    throw new Error(`tenants を読めませんでした: ${error.message}`);
  }
  return count ?? 0;
}

type ContactColumns = {
  name: string;
  emergencyName: string;
  emergencyTel: string;
  officeName: string;
  officeTel: string;
};

function toColumns(input: ContactColumns) {
  return {
    name: input.name,
    emergency_name: input.emergencyName,
    emergency_tel: input.emergencyTel,
    office_name: input.officeName,
    office_tel: input.officeTel,
  };
}

// API-22 の手順 3。有効な物件として書き、ID を返す
export async function insertProperty(
  input: ContactColumns,
  now: Date,
): Promise<string> {
  const at = now.toISOString();
  const { data, error } = await db()
    .from("properties")
    .insert({ ...toColumns(input), created_at: at, updated_at: at })
    .select("id")
    .single<{ id: string }>();
  if (error) {
    throw new Error(`properties に書けませんでした: ${error.message}`);
  }
  return data.id;
}

// API-24 の手順 4。有効な物件のときだけ更新する
export async function updatePropertyInDb(
  id: string,
  input: ContactColumns,
  now: Date,
): Promise<void> {
  const { error } = await db()
    .from("properties")
    .update({ ...toColumns(input), updated_at: now.toISOString() })
    .eq("id", id)
    .eq("status", "active");
  if (error) {
    throw new Error(`properties を更新できませんでした: ${error.message}`);
  }
}

// API-25 の手順 3。有効なときだけ無効にする（すでに無効なら何もしない）
export async function deactivatePropertyInDb(
  id: string,
  now: Date,
): Promise<void> {
  const at = now.toISOString();
  const { error } = await db()
    .from("properties")
    .update({ status: "inactive", deactivated_at: at, updated_at: at })
    .eq("id", id)
    .eq("status", "active");
  if (error) {
    throw new Error(`properties を更新できませんでした: ${error.message}`);
  }
}
