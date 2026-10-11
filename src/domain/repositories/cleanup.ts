import { z } from "zod";

import type { RecordedErrorCode } from "@/domain/errors";

import { db } from "./db";

// JOB-01 の手順 2〜7 の読み書き（データモデル設計書 §6 保持・削除）。消した・変えた行の数を返す

function fail(table: string, message: string): never {
  throw new Error(`${table} を片づけられませんでした: ${message}`);
}

// 手順 2。T-05 は expires_at を過ぎた行
export async function deleteExpiredTenantSessions(now: Date): Promise<number> {
  const { count, error } = await db()
    .from("tenant_sessions")
    .delete({ count: "exact" })
    .lt("expires_at", now.toISOString());
  if (error) fail("tenant_sessions", error.message);
  return count ?? 0;
}

// 手順 2。T-04 は、pending_mfa なら作成から pendingBefore より前、active なら無操作か最長を過ぎた行（R-12-4、Q5）
export async function deleteExpiredStaffSessions(cutoffs: {
  pendingBefore: Date;
  idleBefore: Date;
  limitBefore: Date;
}): Promise<number> {
  const pending = await db()
    .from("staff_sessions")
    .delete({ count: "exact" })
    .eq("stage", "pending_mfa")
    .lt("created_at", cutoffs.pendingBefore.toISOString());
  if (pending.error) fail("staff_sessions", pending.error.message);
  const active = await db()
    .from("staff_sessions")
    .delete({ count: "exact" })
    .eq("stage", "active")
    .or(
      `last_active_at.lt.${cutoffs.idleBefore.toISOString()},authenticated_at.lt.${cutoffs.limitBefore.toISOString()}`,
    );
  if (active.error) fail("staff_sessions", active.error.message);
  return (pending.count ?? 0) + (active.count ?? 0);
}

// 手順 3。T-06 は最後の誤りから before より前の行
export async function deleteStaleCodeAttempts(before: Date): Promise<number> {
  const { count, error } = await db()
    .from("code_attempts")
    .delete({ count: "exact" })
    .lt("last_failed_at", before.toISOString());
  if (error) fail("code_attempts", error.message);
  return count ?? 0;
}

// 手順 4。作成が before より前で、連絡先が残る T-13 の連絡先 4 列を消す
export async function purgeHandoffContacts(
  before: Date,
  now: Date,
): Promise<number> {
  const { count, error } = await db()
    .from("handoffs")
    .update(
      {
        contact_name: null,
        contact_dept: null,
        contact_tel: null,
        contact_email: null,
        contact_purged_at: now.toISOString(),
      },
      { count: "exact" },
    )
    .lt("created_at", before.toISOString())
    .is("contact_purged_at", null);
  if (error) fail("handoffs", error.message);
  return count ?? 0;
}

// 手順 5。最後の質問が before より前の T-11（T-12・T-13 は CASCADE）
export async function deleteOldConversations(before: Date): Promise<number> {
  const { count, error } = await db()
    .from("conversations")
    .delete({ count: "exact" })
    .lt("last_question_at", before.toISOString());
  if (error) fail("conversations", error.message);
  return count ?? 0;
}

// 手順 6。T-15 は occurred_at が before より前の行
export async function deleteOldErrorEvents(before: Date): Promise<number> {
  const { count, error } = await db()
    .from("error_events")
    .delete({ count: "exact" })
    .lt("occurred_at", before.toISOString());
  if (error) fail("error_events", error.message);
  return count ?? 0;
}

const CODES: RecordedErrorCode[] = [
  "E-INTERNAL",
  "E-UPSTREAM",
  "E-MAIL-FAILED",
  "E-JOB-FAILED",
];

export type ErrorDigestRow = {
  occurredAt: Date;
  operation: string;
  code: string;
  message: string;
};

// 手順 7。[from, to) の T-15 の種類別の件数と、新しい順の limit 件
export async function summarizeErrorEvents(input: {
  from: Date;
  to: Date;
  limit: number;
}): Promise<{
  counts: { code: RecordedErrorCode; count: number }[];
  latest: ErrorDigestRow[];
}> {
  const from = input.from.toISOString();
  const to = input.to.toISOString();
  const counts = [];
  for (const code of CODES) {
    const { count, error } = await db()
      .from("error_events")
      .select("id", { count: "exact", head: true })
      .eq("code", code)
      .gte("occurred_at", from)
      .lt("occurred_at", to);
    if (error) fail("error_events", error.message);
    if (count) counts.push({ code, count });
  }
  const { data, error } = await db()
    .from("error_events")
    .select("occurred_at, operation, code, message")
    .gte("occurred_at", from)
    .lt("occurred_at", to)
    .order("occurred_at", { ascending: false })
    .limit(input.limit);
  if (error) fail("error_events", error.message);
  const latest = z
    .array(
      z.object({
        occurred_at: z.string(),
        operation: z.string(),
        code: z.string(),
        message: z.string(),
      }),
    )
    .parse(data)
    .map((row) => ({
      occurredAt: new Date(row.occurred_at),
      operation: row.operation,
      code: row.code,
      message: row.message,
    }));
  return { counts, latest };
}
