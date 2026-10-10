import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { Client } from "pg";

import { enterWithTenantCode } from "@/domain/services/tenant-entry";
import { markUnresolved } from "@/domain/services/unresolved";
import { hashTenantCode } from "@/domain/tenant-code";

import { connectTestDatabase, resetDatabase } from "./setup";

// TC-18 「解決しなかった」を示す（API-06）。#1 の「API-15 で kinds に unresolved」は API-15（タスク 24）で確かめる。
// #5・#6 は tests/unit/screens/s02-cards.test.tsx
let client: Client;
const key = process.env.TENANT_CODE_HMAC_KEY ?? "";

beforeAll(async () => {
  client = await connectTestDatabase();
});

afterAll(async () => {
  await client.end();
});

beforeEach(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await resetDatabase();
});

// 物件とテナントを作って入場し、そのテナントのやりとりに質問を 1 件入れる
async function tenantWithQuestion(
  code: string,
  result: "answered" | "no_evidence",
): Promise<{ token: string; questionId: string }> {
  const p = await client.query<{ id: string }>(
    `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel)
     values ($1, '防災', '03-1234-5678', '管理', '03-1234-5679') returning id`,
    [`物件${code}`],
  );
  const t = await client.query<{ id: string }>(
    "insert into tenants (property_id, name, code_hmac) values ($1, 'テナント', $2) returning id",
    [p.rows[0].id, hashTenantCode(code, key)],
  );
  const c = await client.query<{ id: string }>(
    "insert into conversations (kind, property_id, tenant_id) values ('tenant', $1, $2) returning id",
    [p.rows[0].id, t.rows[0].id],
  );
  const q = await client.query<{ id: string }>(
    `insert into questions (conversation_id, seq, body, result, answer, elapsed_ms)
     values ($1, 1, '空調を延長したい', $2, $3, 100) returning id`,
    [
      c.rows[0].id,
      result,
      result === "answered" ? "前日 17 時までに申し込んでください。" : null,
    ],
  );
  const entered = await enterWithTenantCode(
    { code, ip: "203.0.113.80" },
    { now: new Date() },
  );
  if (!entered.ok) throw new Error("入場できませんでした");
  return { token: entered.data.token, questionId: q.rows[0].id };
}

async function unresolvedAt(questionId: string): Promise<Date | null> {
  const { rows } = await client.query<{ unresolved_at: Date | null }>(
    "select unresolved_at from questions where id = $1",
    [questionId],
  );
  return rows[0].unresolved_at;
}

describe("TC-18 「解決しなかった」を示す（API-06）", () => {
  it("TC-18 #1 入場中のテナントの answered の質問に印を付けると成功し、unresolved_at が入る", async () => {
    const { token, questionId } = await tenantWithQuestion(
      "K7QM2XPA9DLE",
      "answered",
    );
    const now = new Date("2026-10-10T12:00:00Z");

    const result = await markUnresolved({ token, questionId }, { now });

    expect(result).toEqual({ ok: true, data: { questionId } });
    expect(await unresolvedAt(questionId)).toEqual(now);
  });

  it("TC-18 #2 もう一度押しても成功し、unresolved_at は変わらない", async () => {
    const { token, questionId } = await tenantWithQuestion(
      "K7QM2XPA9DLE",
      "answered",
    );
    const first = new Date("2026-10-10T12:00:00Z");
    await markUnresolved({ token, questionId }, { now: first });

    const result = await markUnresolved(
      { token, questionId },
      { now: new Date("2026-10-10T12:05:00Z") },
    );

    expect(result).toEqual({ ok: true, data: { questionId } });
    expect(await unresolvedAt(questionId)).toEqual(first);
  });

  it("TC-18 #3 no_evidence の質問は E-CONFLICT（S-02.E-23 の文言）", async () => {
    const { token, questionId } = await tenantWithQuestion(
      "K7QM2XPA9DLE",
      "no_evidence",
    );

    const result = await markUnresolved(
      { token, questionId },
      { now: new Date() },
    );

    expect(result).toEqual({
      ok: false,
      error: {
        code: "E-CONFLICT",
        message: "記録できませんでした。もう一度押してください。",
      },
    });
    expect(await unresolvedAt(questionId)).toBeNull();
  });

  it("TC-18 #4 他のテナントの質問は E-FORBIDDEN", async () => {
    const a = await tenantWithQuestion("AAAAAAAAAAAA", "answered");
    const b = await tenantWithQuestion("BBBBBBBBBBBB", "answered");

    const result = await markUnresolved(
      { token: b.token, questionId: a.questionId },
      { now: new Date() },
    );

    expect(result.ok || result.error.code).toBe("E-FORBIDDEN");
    expect(await unresolvedAt(a.questionId)).toBeNull();
  });

  it("入場していなければ E-UNAUTHENTICATED", async () => {
    const { questionId } = await tenantWithQuestion("K7QM2XPA9DLE", "answered");

    const result = await markUnresolved(
      { token: undefined, questionId },
      { now: new Date() },
    );

    expect(result.ok || result.error.code).toBe("E-UNAUTHENTICATED");
  });

  it("質問が無い、または ID が UUID の形でなければ E-NOT-FOUND", async () => {
    const { token } = await tenantWithQuestion("K7QM2XPA9DLE", "answered");

    const missing = await markUnresolved(
      { token, questionId: "00000000-0000-4000-8000-000000000000" },
      { now: new Date() },
    );
    const malformed = await markUnresolved(
      { token, questionId: "not-a-uuid" },
      { now: new Date() },
    );

    expect(missing.ok || missing.error.code).toBe("E-NOT-FOUND");
    expect(malformed.ok || malformed.error.code).toBe("E-NOT-FOUND");
  });
});
