import { z } from "zod";

import { db } from "./db";

// T-13 handoffs

export type HandoffSummary = {
  id: string;
  callback: "tel" | "mail";
  contactTel: string | null;
  contactEmail: string | null;
};

const summarySchema = z.object({
  id: z.string(),
  callback: z.enum(["tel", "mail"]),
  contact_tel: z.string().nullable(),
  contact_email: z.string().nullable(),
});

function toSummary(row: z.infer<typeof summarySchema>): HandoffSummary {
  return {
    id: row.id,
    callback: row.callback,
    contactTel: row.contact_tel,
    contactEmail: row.contact_email,
  };
}

// API-07 の手順 4。このやりとりの引き継ぎ（1 つのやりとりに 1 回だけ）
export async function findHandoffByConversation(
  conversationId: string,
): Promise<HandoffSummary | null> {
  const { data, error } = await db()
    .from("handoffs")
    .select("id, callback, contact_tel, contact_email")
    .eq("conversation_id", conversationId)
    .maybeSingle();
  if (error) {
    throw new Error(`handoffs を読めませんでした: ${error.message}`);
  }
  return data ? toSummary(summarySchema.parse(data)) : null;
}

export async function findHandoffById(
  id: string,
): Promise<HandoffSummary | null> {
  const { data, error } = await db()
    .from("handoffs")
    .select("id, callback, contact_tel, contact_email")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    throw new Error(`handoffs を読めませんでした: ${error.message}`);
  }
  return data ? toSummary(summarySchema.parse(data)) : null;
}

// API-07 の手順 6。T-13 に書き、引き継ぐ質問に handoff_id を付ける（012 の create_handoff、1 トランザクション）。
// 同時に送られてすでに引き継がれていれば、その引き継ぎの ID と created = false
export async function createHandoffInDb(input: {
  conversationId: string;
  tenantId: string;
  propertyId: string;
  callback: "tel" | "mail";
  name: string;
  dept: string | null;
  tel: string | null;
  email: string | null;
  now: Date;
}): Promise<{ handoffId: string; created: boolean }> {
  const { data, error } = await db().rpc("create_handoff", {
    p_conversation_id: input.conversationId,
    p_tenant_id: input.tenantId,
    p_property_id: input.propertyId,
    p_callback: input.callback,
    p_name: input.name,
    p_dept: input.dept,
    p_tel: input.tel,
    p_email: input.email,
    p_now: input.now.toISOString(),
  });
  if (error) {
    throw new Error(`handoffs に書けませんでした: ${error.message}`);
  }
  const [row] = z
    .array(z.object({ handoff_id: z.string(), created: z.boolean() }))
    .length(1)
    .parse(data);
  return { handoffId: row.handoff_id, created: row.created };
}

export type HandoffListRow = {
  id: string;
  conversationId: string;
  createdAt: Date;
  propertyName: string;
  tenantName: string;
};

const listRowSchema = z.object({
  id: z.string(),
  conversation_id: z.string(),
  created_at: z.string(),
  properties: z.object({ name: z.string() }),
  tenants: z.object({ name: z.string() }),
});

// API-13 の手順 3。条件に合う引き継ぎを新しい順に limit 件（物件と期間。期間は [from, until)）
export async function listHandoffRows(input: {
  propertyId?: string;
  from?: Date;
  until?: Date;
  limit: number;
}): Promise<HandoffListRow[]> {
  let query = db()
    .from("handoffs")
    .select("id, conversation_id, created_at, properties(name), tenants(name)")
    .order("created_at", { ascending: false })
    .limit(input.limit);
  if (input.propertyId) query = query.eq("property_id", input.propertyId);
  if (input.from) query = query.gte("created_at", input.from.toISOString());
  if (input.until) query = query.lt("created_at", input.until.toISOString());
  const { data, error } = await query;
  if (error) {
    throw new Error(`handoffs を読めませんでした: ${error.message}`);
  }
  return z
    .array(listRowSchema)
    .parse(data)
    .map((row) => ({
      id: row.id,
      conversationId: row.conversation_id,
      createdAt: new Date(row.created_at),
      propertyName: row.properties.name,
      tenantName: row.tenants.name,
    }));
}

export type HandoffDetailRow = {
  conversationId: string;
  createdAt: Date;
  propertyName: string;
  tenantName: string;
  callback: "tel" | "mail";
  contactName: string | null;
  contactDept: string | null;
  contactTel: string | null;
  contactEmail: string | null;
  contactPurgedAt: Date | null;
};

const detailRowSchema = z.object({
  conversation_id: z.string(),
  created_at: z.string(),
  callback: z.enum(["tel", "mail"]),
  contact_name: z.string().nullable(),
  contact_dept: z.string().nullable(),
  contact_tel: z.string().nullable(),
  contact_email: z.string().nullable(),
  contact_purged_at: z.string().nullable(),
  properties: z.object({ name: z.string() }),
  tenants: z.object({ name: z.string() }),
});

// API-14 の手順 2。無ければ null
export async function findHandoffDetail(
  id: string,
): Promise<HandoffDetailRow | null> {
  const { data, error } = await db()
    .from("handoffs")
    .select(
      "conversation_id, created_at, callback, contact_name, contact_dept, contact_tel, contact_email, contact_purged_at, properties(name), tenants(name)",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) {
    throw new Error(`handoffs を読めませんでした: ${error.message}`);
  }
  if (!data) return null;
  const row = detailRowSchema.parse(data);
  return {
    conversationId: row.conversation_id,
    createdAt: new Date(row.created_at),
    propertyName: row.properties.name,
    tenantName: row.tenants.name,
    callback: row.callback,
    contactName: row.contact_name,
    contactDept: row.contact_dept,
    contactTel: row.contact_tel,
    contactEmail: row.contact_email,
    contactPurgedAt: row.contact_purged_at
      ? new Date(row.contact_purged_at)
      : null,
  };
}
