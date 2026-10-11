import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { generate, generateSecret } from "otplib";
import type { Client } from "pg";

import { encryptTotpSecret, parseTotpKey } from "@/domain/crypto/totp-secret";
import { createFakeLlm } from "@/domain/llm/fake";
import { createFakeMail } from "@/domain/mail/fake";
import { askTrialQuestion } from "@/domain/services/answering/ask";
import { createHandoff } from "@/domain/services/handoff";
import {
  loginWithPassword,
  verifyOneTimeCode,
} from "@/domain/services/staff-auth";
import { enterWithTenantCode } from "@/domain/services/tenant-entry";
import {
  listAllUnansweredQuestions,
  listUnansweredQuestions,
} from "@/domain/services/unanswered";
import { markUnresolved } from "@/domain/services/unresolved";
import { hashTenantCode } from "@/domain/tenant-code";

import { createStaff } from "../../scripts/lib/staff";

import { connectTestDatabase, resetDatabase } from "./setup";

// F-07 / API-15。答えられなかった質問（根拠なし・解決しなかった・引き継がれた）
let client: Client;
const totpKey = parseTotpKey(process.env.TOTP_ENCRYPTION_KEY);
const hmacKey = process.env.TENANT_CODE_HMAC_KEY ?? "";
const now = new Date("2026-10-11T03:00:00Z");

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

async function signIn(
  roles: { inquiry: boolean; maintainer: boolean } = {
    inquiry: true,
    maintainer: false,
  },
): Promise<string> {
  const email = `staff-${Math.random().toString(36).slice(2)}@example.com`;
  const { password } = await createStaff(client, {
    email,
    name: "職員",
    ...roles,
  });
  const secret = generateSecret();
  await client.query("update users set totp_secret_enc = $2 where email = $1", [
    email,
    encryptTotpSecret(secret, totpKey),
  ]);
  const login = await loginWithPassword({ email, password }, { now });
  if (!login.ok) throw new Error("ログインできませんでした");
  const verified = await verifyOneTimeCode(
    {
      token: login.data.token,
      code: await generate({ secret, epoch: Math.floor(now.getTime() / 1000) }),
    },
    { now },
  );
  if (!verified.ok) throw new Error("ログインを終えられませんでした");
  return login.data.token;
}

async function property(name: string): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel)
     values ($1, '防災', '03-1234-5678', '管理', '03-1234-5679') returning id`,
    [name],
  );
  return rows[0].id;
}

async function conversation(
  propertyId: string,
  tenantName = "テナント",
): Promise<{ id: string; tenantId: string }> {
  const t = await client.query<{ id: string }>(
    "insert into tenants (property_id, name, code_hmac) values ($1, $2, md5(random()::text)) returning id",
    [propertyId, tenantName],
  );
  const c = await client.query<{ id: string }>(
    "insert into conversations (kind, property_id, tenant_id) values ('tenant', $1, $2) returning id",
    [propertyId, t.rows[0].id],
  );
  return { id: c.rows[0].id, tenantId: t.rows[0].id };
}

type Kind = "no_evidence" | "refused" | "answered" | "unresolved";

let seq = 0;
async function question(
  conversationId: string,
  kind: Kind,
  body: string,
  at: string,
  extra: { handoffId?: string; sources?: string } = {},
): Promise<string> {
  seq += 1;
  const result = kind === "unresolved" ? "answered" : kind;
  const { rows } = await client.query<{ id: string }>(
    `insert into questions (conversation_id, seq, body, result, answer, unresolved_at, handoff_id, sources, elapsed_ms, created_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, 10, $9) returning id`,
    [
      conversationId,
      seq,
      body,
      result,
      result === "answered" ? `${body}の回答` : null,
      kind === "unresolved" ? at : null,
      extra.handoffId ?? null,
      extra.sources ?? "[]",
      at,
    ],
  );
  return rows[0].id;
}

// TC-28 のデータ。Qa・Qc は物件 A、ほかは B。Qd は引き継がれた
async function tc28(): Promise<{ a: string; b: string }> {
  const a = await property("物件A");
  const b = await property("物件B");
  const ca = await conversation(a, "テナントA");
  const cb = await conversation(b, "テナントB");
  await question(ca.id, "no_evidence", "Qa", "2026-10-05T01:00:00Z");
  await question(cb.id, "refused", "Qb", "2026-10-06T01:00:00Z");
  await question(ca.id, "unresolved", "Qc", "2026-10-07T01:00:00Z", {
    sources:
      '[{"book_id":"b","book_name":"設備利用ガイド","version_id":"v","page":12},{"book_id":"b","book_name":"設備利用ガイド","version_id":"v","page":13}]',
  });
  const h = await client.query<{ id: string }>(
    `insert into handoffs (conversation_id, tenant_id, property_id, callback, contact_name, contact_tel)
     values ($1, $2, $3, 'tel', '山本', '03-1234-5678') returning id`,
    [cb.id, cb.tenantId, b],
  );
  await question(cb.id, "no_evidence", "Qd", "2026-10-08T01:00:00Z", {
    handoffId: h.rows[0].id,
  });
  await question(cb.id, "answered", "Qe", "2026-10-09T01:00:00Z");
  return { a, b };
}

describe("TC-28 答えられなかった質問の種類", () => {
  it("TC-28 #1 Qa [no_evidence]、Qb [no_evidence]、Qc [unresolved]、Qd [no_evidence, handed_off]。Qe は載らない。新しい順で、回答と根拠の文", async () => {
    const token = await signIn();
    await tc28();

    const result = await listUnansweredQuestions(token, {}, { now });

    expect(result.ok && result.data.capped).toBe(false);
    expect(result.ok && result.data.rangeError).toBe(false);
    const items = result.ok ? result.data.items : [];
    expect(
      items.map((i) => ({
        question: i.question,
        kinds: i.kinds,
        answer: i.answer,
        sources: i.sources,
        propertyName: i.propertyName,
        tenantName: i.tenantName,
        hasHandoff: i.handoffId !== null,
      })),
    ).toEqual([
      {
        question: "Qd",
        kinds: ["no_evidence", "handed_off"],
        answer: "（回答なし）",
        sources: "",
        propertyName: "物件B",
        tenantName: "テナントB",
        hasHandoff: true,
      },
      {
        question: "Qc",
        kinds: ["unresolved"],
        answer: "Qcの回答",
        sources: "設備利用ガイド p.12、設備利用ガイド p.13",
        propertyName: "物件A",
        tenantName: "テナントA",
        hasHandoff: false,
      },
      {
        question: "Qb",
        kinds: ["no_evidence"],
        answer: "（断り）",
        sources: "",
        propertyName: "物件B",
        tenantName: "テナントB",
        hasHandoff: false,
      },
      {
        question: "Qa",
        kinds: ["no_evidence"],
        answer: "（回答なし）",
        sources: "",
        propertyName: "物件A",
        tenantName: "テナントA",
        hasHandoff: false,
      },
    ]);
    expect(items[0].createdAt).toEqual(new Date("2026-10-08T01:00:00Z"));
  });

  it("試し質問のやりとり（kind = trial）の質問は載らない（R-07-4）", async () => {
    const token = await signIn();
    const a = await property("物件A");
    await createStaff(client, {
      email: "maint@example.com",
      name: "保守",
      inquiry: false,
      maintainer: true,
    });
    const trial = await client.query<{ id: string }>(
      `insert into conversations (kind, property_id, user_id)
       select 'trial', $1, id from users where email = 'maint@example.com' returning id`,
      [a],
    );
    await question(
      trial.rows[0].id,
      "no_evidence",
      "試し",
      "2026-10-05T01:00:00Z",
    );

    const result = await listUnansweredQuestions(token, {}, { now });

    expect(result.ok && result.data.items).toEqual([]);
  });
});

describe("TC-31 試し質問は答えられなかった質問に載らない", () => {
  it("TC-31 #1・#2 保守担当が API-04 で根拠なしと断りの試し質問をしても API-15・API-16 に載らない。その質問をテナントの API-06 に渡すと E-FORBIDDEN", async () => {
    const inquiry = await signIn();
    const maintainer = await signIn({ inquiry: false, maintainer: true });
    const a = await property("物件A");
    const noEvidence = await askTrialQuestion(
      { token: maintainer, propertyId: a, question: "駐車場は？" },
      {
        now,
        llm: createFakeLlm(() => ({
          json: { safety: "allowed", keywords: ["駐車場"] },
        })),
      },
    );
    const refused = await askTrialQuestion(
      { token: maintainer, propertyId: a, question: "ブレーカーは？" },
      {
        now,
        llm: createFakeLlm(() => ({
          json: { safety: "restricted", keywords: [] },
        })),
      },
    );
    if (!noEvidence.ok || !refused.ok) throw new Error("準備できませんでした");
    expect(noEvidence.data.question.result).toBe("no_evidence");
    expect(refused.data.question.result).toBe("refused");
    await client.query(
      "insert into tenants (property_id, name, code_hmac) values ($1, 'テナント', $2)",
      [a, hashTenantCode("K7QM2XPA9DLE", hmacKey)],
    );
    const entered = await enterWithTenantCode(
      { code: "K7QM2XPA9DLE", ip: "203.0.113.170" },
      { now },
    );
    if (!entered.ok) throw new Error("入場できませんでした");

    const list = await listUnansweredQuestions(inquiry, {}, { now });
    const csv = await listAllUnansweredQuestions(inquiry, {}, { now });
    const marked = await markUnresolved(
      { token: entered.data.token, questionId: noEvidence.data.question.id },
      { now },
    );

    expect(list.ok && list.data.items).toEqual([]);
    expect(csv.ok && csv.data).toEqual([]);
    expect(marked.ok || marked.error.code).toBe("E-FORBIDDEN");
  });
});

describe("TC-29 答えられなかった質問の絞り込み", () => {
  it("TC-29 #1 property = A なら Qa・Qc だけ", async () => {
    const token = await signIn();
    const { a } = await tc28();

    const result = await listUnansweredQuestions(
      token,
      { property: a },
      { now },
    );

    expect(result.ok && result.data.items.map((i) => i.question)).toEqual([
      "Qc",
      "Qa",
    ]);
  });

  it("TC-29 #2 kinds = unresolved なら Qc だけ。kinds = no_evidence,handed_off なら Qa・Qb・Qd", async () => {
    const token = await signIn();
    await tc28();

    const unresolved = await listUnansweredQuestions(
      token,
      { kinds: "unresolved" },
      { now },
    );
    const others = await listUnansweredQuestions(
      token,
      { kinds: "no_evidence,handed_off" },
      { now },
    );

    expect(
      unresolved.ok && unresolved.data.items.map((i) => i.question),
    ).toEqual(["Qc"]);
    expect(others.ok && others.data.items.map((i) => i.question)).toEqual([
      "Qd",
      "Qb",
      "Qa",
    ]);
  });

  it('TC-29 #3 kinds = ""（3 つとも外した）なら 0 件', async () => {
    const token = await signIn();
    await tc28();

    const result = await listUnansweredQuestions(token, { kinds: "" }, { now });

    expect(result).toEqual({
      ok: true,
      data: { items: [], capped: false, rangeError: false },
    });
  });

  it("TC-29 #4 該当 201 件なら新しい 200 件と capped = true", async () => {
    const token = await signIn();
    const a = await property("物件A");
    const c = await conversation(a);
    await client.query(
      `insert into questions (conversation_id, seq, body, result, elapsed_ms, created_at)
       select $1, i, '質問' || i, 'no_evidence', 10, $2::timestamptz - (i || ' minutes')::interval
       from generate_series(1, 201) as i`,
      [c.id, now.toISOString()],
    );

    const result = await listUnansweredQuestions(token, {}, { now });

    expect(result.ok && result.data.items).toHaveLength(200);
    expect(result.ok && result.data.capped).toBe(true);
    expect(result.ok && result.data.items[0].question).toBe("質問1");
  });

  it("TC-29 #5 from > to なら 0 件で rangeError = true", async () => {
    const token = await signIn();
    await tc28();

    const result = await listUnansweredQuestions(
      token,
      { from: "2026-10-10", to: "2026-10-01" },
      { now },
    );

    expect(result).toEqual({
      ok: true,
      data: { items: [], capped: false, rangeError: true },
    });
  });

  it("期間は日本時間の日付で区切る（T-12.created_at）", async () => {
    const token = await signIn();
    const a = await property("物件A");
    const c = await conversation(a);
    await question(c.id, "no_evidence", "前の日", "2026-10-01T23:59:00+09:00");
    await question(c.id, "no_evidence", "その日", "2026-10-02T00:00:00+09:00");
    await question(c.id, "no_evidence", "次の日", "2026-10-03T00:00:00+09:00");

    const result = await listUnansweredQuestions(
      token,
      { from: "2026-10-02", to: "2026-10-02" },
      { now },
    );

    expect(result.ok && result.data.items.map((i) => i.question)).toEqual([
      "その日",
    ]);
  });
});

describe("持ち越し: TC-18 #1・TC-20 #4（テナントの操作を通して印を付ける）", () => {
  async function tenant(): Promise<{ token: string; conversationId: string }> {
    const p = await property("日本橋 三和ビル");
    const t = await client.query<{ id: string }>(
      "insert into tenants (property_id, name, code_hmac) values ($1, '株式会社アオバ設計', $2) returning id",
      [p, hashTenantCode("K7QM2XPA9DLE", hmacKey)],
    );
    const entered = await enterWithTenantCode(
      { code: "K7QM2XPA9DLE", ip: "203.0.113.130" },
      { now },
    );
    if (!entered.ok) throw new Error("入場できませんでした");
    const c = await client.query<{ id: string }>(
      "insert into conversations (kind, property_id, tenant_id) values ('tenant', $1, $2) returning id",
      [p, t.rows[0].id],
    );
    return { token: entered.data.token, conversationId: c.rows[0].id };
  }

  it("TC-18 #1 API-06 で「解決しなかった」を付けた回答は、API-15 の kinds に unresolved", async () => {
    const staff = await signIn();
    const { token, conversationId } = await tenant();
    const questionId = await question(
      conversationId,
      "answered",
      "空調の延長は？",
      "2026-10-10T01:00:00Z",
    );
    const marked = await markUnresolved({ token, questionId }, { now });
    expect(marked.ok).toBe(true);

    const result = await listUnansweredQuestions(staff, {}, { now });

    expect(result.ok && result.data.items).toEqual([
      expect.objectContaining({
        question: "空調の延長は？",
        kinds: ["unresolved"],
      }),
    ]);
  });

  it("TC-20 #4 API-07 で引き継いだあと、種類「引き継がれた」に Q2〜Q4 が載り、Q1 は載らない", async () => {
    const staff = await signIn();
    const { token, conversationId } = await tenant();
    await question(conversationId, "answered", "Q1", "2026-10-10T01:00:00Z");
    await question(conversationId, "unresolved", "Q2", "2026-10-10T01:01:00Z");
    await question(conversationId, "no_evidence", "Q3", "2026-10-10T01:02:00Z");
    await question(conversationId, "refused", "Q4", "2026-10-10T01:03:00Z");
    const handoff = await createHandoff(
      {
        token,
        conversationId,
        form: {
          name: "山本 彩",
          tel: "090-1234-5678",
          callback: "tel",
        },
      },
      { now, mail: createFakeMail(), env: { MAIL_FROM: "x@example.com" } },
    );
    expect(handoff.ok).toBe(true);

    const result = await listUnansweredQuestions(
      staff,
      { kinds: "handed_off" },
      { now },
    );

    expect(result.ok && result.data.items.map((i) => i.question)).toEqual([
      "Q4",
      "Q3",
      "Q2",
    ]);
    expect(
      result.ok &&
        result.data.items.every((i) => i.kinds.includes("handed_off")),
    ).toBe(true);
  });
});
