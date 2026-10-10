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

import { createFakeMail } from "@/domain/mail/fake";
import { createHandoff } from "@/domain/services/handoff";
import { enterWithTenantCode } from "@/domain/services/tenant-entry";
import { hashTenantCode } from "@/domain/tenant-code";

import { connectTestDatabase, resetDatabase } from "./setup";

// TC-66 エラーの記録（ADR-010、T-15）。DB の失敗は repository を差し替えて起こす。
// 差し替えた失敗は、Postgres の失敗の行の中身（連絡先と質問の文）を detail に持つ
const failures = vi.hoisted(() => ({ handoffs: false, errorEvents: false }));

vi.mock("@/domain/repositories/handoffs", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/domain/repositories/handoffs")>();
  return {
    ...actual,
    createHandoffInDb: async (
      ...args: Parameters<typeof actual.createHandoffInDb>
    ) => {
      if (failures.handoffs) {
        const error = new Error(
          "handoffs に書けませんでした: new row violates check constraint",
        );
        Object.assign(error, {
          detail:
            "Failing row contains (山本 彩, 090-1234-5678, yamamoto@aoba.example.jp, 分電盤のブレーカーが落ちた)",
        });
        throw error;
      }
      return actual.createHandoffInDb(...args);
    },
  };
});

vi.mock("@/domain/repositories/error-events", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/domain/repositories/error-events")>();
  return {
    ...actual,
    insertErrorEvent: async (
      ...args: Parameters<typeof actual.insertErrorEvent>
    ) => {
      if (failures.errorEvents) throw new Error("error_events に書けません");
      return actual.insertErrorEvent(...args);
    },
  };
});

let client: Client;
const secrets = [
  "山本",
  "総務部",
  "090-1234-5678",
  "yamamoto@aoba.example.jp",
  "分電盤",
];
const form = {
  name: "山本 彩",
  dept: "総務部",
  tel: "090-1234-5678",
  email: "yamamoto@aoba.example.jp",
  callback: "tel",
};

beforeAll(async () => {
  client = await connectTestDatabase();
});

afterAll(async () => {
  await client.end();
});

beforeEach(async () => {
  failures.handoffs = false;
  failures.errorEvents = false;
  await resetDatabase();
});

async function tenantConversation(): Promise<{
  token: string;
  conversationId: string;
}> {
  const p = await client.query<{ id: string }>(
    `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel)
     values ('物件A', '防災', '03-1234-5678', '管理', '03-1234-5679') returning id`,
  );
  const t = await client.query<{ id: string }>(
    "insert into tenants (property_id, name, code_hmac) values ($1, 'テナント', $2) returning id",
    [
      p.rows[0].id,
      hashTenantCode("K7QM2XPA9DLE", process.env.TENANT_CODE_HMAC_KEY ?? ""),
    ],
  );
  const c = await client.query<{ id: string }>(
    "insert into conversations (kind, property_id, tenant_id) values ('tenant', $1, $2) returning id",
    [p.rows[0].id, t.rows[0].id],
  );
  await client.query(
    "insert into questions (conversation_id, seq, body, result, elapsed_ms) values ($1, 1, '分電盤のブレーカーが落ちた', 'no_evidence', 10)",
    [c.rows[0].id],
  );
  const entered = await enterWithTenantCode(
    { code: "K7QM2XPA9DLE", ip: "203.0.113.110" },
    { now: new Date() },
  );
  if (!entered.ok) throw new Error("入場できませんでした");
  return { token: entered.data.token, conversationId: c.rows[0].id };
}

describe("TC-66 エラーの記録", () => {
  it("TC-66 #1 API-07 で DB が失敗すると E-INTERNAL。T-15 に 1 行（operation = API-07、request_id あり）で、ログと記録に氏名・部署・電話・メール・質問の文を含まない", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { token, conversationId } = await tenantConversation();
    failures.handoffs = true;

    const result = await createHandoff(
      { token, conversationId, form },
      {
        now: new Date(),
        mail: createFakeMail(),
        env: { MAIL_FROM: "x@example.com", APP_BASE_URL: "https://x.jp" },
      },
    );

    expect(result).toEqual({
      ok: false,
      error: {
        code: "E-INTERNAL",
        message:
          "送信できませんでした。入力した内容はそのままです。通信状況を確かめて、もう一度送ってください。",
      },
    });
    const { rows } = await client.query<{
      operation: string;
      code: string;
      request_id: string;
      message: string;
    }>("select operation, code, request_id, message from error_events");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ operation: "API-07", code: "E-INTERNAL" });
    expect(rows[0].request_id).toMatch(/^[0-9a-f-]{36}$/);
    const logged = log.mock.calls.flat().join("\n");
    for (const secret of secrets) {
      expect(rows[0].message).not.toContain(secret);
      expect(logged).not.toContain(secret);
    }
  });

  it("TC-66 #2 T-15 への書き込みも失敗するときも、応答は E-INTERNAL のまま", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { token, conversationId } = await tenantConversation();
    failures.handoffs = true;
    failures.errorEvents = true;

    const result = await createHandoff(
      { token, conversationId, form },
      {
        now: new Date(),
        mail: createFakeMail(),
        env: { MAIL_FROM: "x@example.com", APP_BASE_URL: "https://x.jp" },
      },
    );

    expect(result.ok || result.error.code).toBe("E-INTERNAL");
    const { rows } = await client.query("select 1 from error_events");
    expect(rows).toHaveLength(0);
  });
});
