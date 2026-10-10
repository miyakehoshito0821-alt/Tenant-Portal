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
