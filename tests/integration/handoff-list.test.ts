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
import { createFakeMail } from "@/domain/mail/fake";
import { createHandoff } from "@/domain/services/handoff";
import { getHandoff, listHandoffs } from "@/domain/services/handoff-list";
import {
  loginWithPassword,
  verifyOneTimeCode,
} from "@/domain/services/staff-auth";
import { enterWithTenantCode } from "@/domain/services/tenant-entry";
import { hashTenantCode } from "@/domain/tenant-code";

import { createStaff } from "../../scripts/lib/staff";

import { connectTestDatabase, resetDatabase } from "./setup";

// F-06 / API-13・API-14 / T-13。時計は引数で渡す（検証設計書 前提環境）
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

// 職員を作ってログインを終え、Cookie tp_staff の値を返す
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

// 物件にテナントとやりとりを作り、質問を入れて引き継ぐ（SQL で直接）。引き継ぎ ID を返す
async function handoffAt(
  propertyId: string,
  at: string,
  firstQuestion = "分電盤のブレーカーが落ちた",
  tenantName = "株式会社アオバ設計",
): Promise<string> {
  const t = await client.query<{ id: string }>(
    "insert into tenants (property_id, name, code_hmac) values ($1, $2, md5(random()::text)) returning id",
    [propertyId, tenantName],
  );
  const c = await client.query<{ id: string }>(
    "insert into conversations (kind, property_id, tenant_id) values ('tenant', $1, $2) returning id",
    [propertyId, t.rows[0].id],
  );
  await client.query(
    `insert into questions (conversation_id, seq, body, result, elapsed_ms, created_at)
     values ($1, 1, $2, 'no_evidence', 10, $3)`,
    [c.rows[0].id, firstQuestion, at],
  );
  const h = await client.query<{ id: string }>(
    `insert into handoffs (conversation_id, tenant_id, property_id, callback, contact_name, contact_tel, created_at)
     values ($1, $2, $3, 'tel', '山本', '03-1234-5678', $4) returning id`,
    [c.rows[0].id, t.rows[0].id, propertyId, at],
  );
  return h.rows[0].id;
}

describe("TC-24 引き継ぎの一覧", () => {
  it("TC-24 #1 引き継ぎ 3 件を新しい順に。各行に日時・物件名・テナント名・最初の質問。capped = false", async () => {
    const token = await signIn();
    const p = await property("日本橋 三和ビル");
    const a = await handoffAt(p, "2026-10-08T01:00:00Z", "Q-A", "テナントA");
    const b = await handoffAt(p, "2026-10-10T01:00:00Z", "Q-B", "テナントB");
    const c = await handoffAt(p, "2026-10-09T01:00:00Z", "Q-C", "テナントC");

    const result = await listHandoffs(token, {}, { now });

    expect(result).toEqual({
      ok: true,
      data: {
        items: [
          {
            id: b,
            createdAt: new Date("2026-10-10T01:00:00Z"),
            propertyName: "日本橋 三和ビル",
            tenantName: "テナントB",
            firstQuestion: "Q-B",
          },
          {
            id: c,
            createdAt: new Date("2026-10-09T01:00:00Z"),
            propertyName: "日本橋 三和ビル",
            tenantName: "テナントC",
            firstQuestion: "Q-C",
          },
          {
            id: a,
            createdAt: new Date("2026-10-08T01:00:00Z"),
            propertyName: "日本橋 三和ビル",
            tenantName: "テナントA",
            firstQuestion: "Q-A",
          },
        ],
        capped: false,
        rangeError: false,
      },
    });
  });

  it("TC-24 #2 引き継ぎ 201 件なら新しい 200 件と capped = true", async () => {
    const token = await signIn();
    const p = await property("物件A");
    // 201 件を SQL でまとめて作る（i 分前に引き継いだ）
    await client.query(
      `with t as (
         insert into tenants (property_id, name, code_hmac)
         values ($1, 'テナント', 'h-bulk') returning id
       ), c as (
         insert into conversations (kind, property_id, tenant_id)
         select 'tenant', $1, t.id from t, generate_series(1, 201)
         returning id
       ), n as (
         select id, row_number() over () as i from c
       ), q as (
         insert into questions (conversation_id, seq, body, result, elapsed_ms)
         select id, 1, '質問' || i, 'no_evidence', 10 from n
       )
       insert into handoffs (conversation_id, tenant_id, property_id, callback, contact_name, contact_tel, created_at)
       select n.id, t.id, $1, 'tel', '山本', '03-1234-5678', $2::timestamptz - (n.i || ' minutes')::interval
       from n, t`,
      [p, now.toISOString()],
    );

    const result = await listHandoffs(token, {}, { now });

    expect(result.ok && result.data.items).toHaveLength(200);
    expect(result.ok && result.data.capped).toBe(true);
    expect(result.ok && result.data.items[0].firstQuestion).toBe("質問1");
  });

  it("TC-24 #3 from = 2026-10-10、to = 2026-10-01 は 0 件で rangeError = true", async () => {
    const token = await signIn();
    const p = await property("物件A");
    await handoffAt(p, "2026-10-05T01:00:00Z");

    const result = await listHandoffs(
      token,
      { from: "2026-10-10", to: "2026-10-01" },
      { now },
    );

    expect(result).toEqual({
      ok: true,
      data: { items: [], capped: false, rangeError: true },
    });
  });
});

describe("TC-26 引き継ぎの絞り込み", () => {
  it("TC-26 #1 物件 A に 2 件、B に 1 件。property = A なら A の 2 件だけ", async () => {
    const token = await signIn();
    const a = await property("物件A");
    const b = await property("物件B");
    await handoffAt(a, "2026-10-08T01:00:00Z");
    await handoffAt(a, "2026-10-09T01:00:00Z");
    await handoffAt(b, "2026-10-10T01:00:00Z");

    const result = await listHandoffs(token, { property: a }, { now });

    expect(result.ok && result.data.items.map((i) => i.propertyName)).toEqual([
      "物件A",
      "物件A",
    ]);
  });

  it("TC-26 #2 日本時間 2026-10-01 23:59 と 2026-10-02 00:00。from = to = 2026-10-02 なら 00:00 の 1 件だけ", async () => {
    const token = await signIn();
    const p = await property("物件A");
    await handoffAt(p, "2026-10-01T23:59:00+09:00", "前の日");
    const inDay = await handoffAt(p, "2026-10-02T00:00:00+09:00", "その日");
    await handoffAt(p, "2026-10-03T00:00:00+09:00", "次の日");

    const result = await listHandoffs(
      token,
      { from: "2026-10-02", to: "2026-10-02" },
      { now },
    );

    expect(result.ok && result.data.items.map((i) => i.id)).toEqual([inDay]);
  });

  it("日付の形でない from・to と UUID の形でない物件は、条件なしとして扱う", async () => {
    const token = await signIn();
    const p = await property("物件A");
    await handoffAt(p, "2026-10-05T01:00:00Z");

    const result = await listHandoffs(
      token,
      { property: "x", from: "2026/10/01", to: "abc" },
      { now },
    );

    expect(result.ok && result.data.items).toHaveLength(1);
  });
});

describe("TC-20 #2・#3 と TC-25 引き継ぎの詳細", () => {
  // テナントで入場し、4 問のやりとりを API-07 で引き継ぐ（TC-20 #1 の状態）
  async function handedOff(): Promise<{
    handoffId: string;
    conversationId: string;
  }> {
    const p = await property("日本橋 三和ビル");
    const t = await client.query<{ id: string }>(
      "insert into tenants (property_id, name, code_hmac) values ($1, '株式会社アオバ設計', $2) returning id",
      [p, hashTenantCode("K7QM2XPA9DLE", hmacKey)],
    );
    const entered = await enterWithTenantCode(
      { code: "K7QM2XPA9DLE", ip: "203.0.113.120" },
      { now },
    );
    if (!entered.ok) throw new Error("入場できませんでした");
    const c = await client.query<{ id: string }>(
      "insert into conversations (kind, property_id, tenant_id) values ('tenant', $1, $2) returning id",
      [p, t.rows[0].id],
    );
    const rows: [string, string, string | null, string | null, string][] = [
      [
        "Q1 空調の延長は？",
        "answered",
        "前日 17 時までに。",
        null,
        '[{"book_id":"b","book_name":"設備利用ガイド","version_id":"00000000-0000-4000-8000-000000000001","page":12}]',
      ],
      ["Q2 搬入は？", "answered", "管理室へ。", "2026-10-11T02:00:00Z", "[]"],
      ["Q3 プールは？", "no_evidence", null, null, "[]"],
      ["Q4 ガスの元栓は？", "refused", null, null, "[]"],
    ];
    for (const [
      i,
      [body, result, answer, unresolvedAt, sources],
    ] of rows.entries()) {
      await client.query(
        `insert into questions (conversation_id, seq, body, result, answer, unresolved_at, sources, elapsed_ms, created_at)
         values ($1, $2, $3, $4, $5, $6, $7::jsonb, 10, $8)`,
        [
          c.rows[0].id,
          i + 1,
          body,
          result,
          answer,
          unresolvedAt,
          sources,
          new Date(now.getTime() - (10 - i) * 60_000),
        ],
      );
    }
    const handoff = await createHandoff(
      {
        token: entered.data.token,
        conversationId: c.rows[0].id,
        form: {
          name: "山本 彩",
          dept: "",
          tel: "090-1234-5678",
          email: "yamamoto@aoba.example.jp",
          callback: "mail",
        },
      },
      { now, mail: createFakeMail(), env: { MAIL_FROM: "x@example.com" } },
    );
    if (!handoff.ok) throw new Error("引き継げませんでした");
    return {
      handoffId: handoff.data.handoffId,
      conversationId: c.rows[0].id,
    };
  }

  it("TC-20 #2 API-13 の先頭がその引き継ぎで、firstQuestion = Q1 の文", async () => {
    const token = await signIn();
    const { handoffId } = await handedOff();

    const result = await listHandoffs(token, {}, { now });

    expect(result.ok && result.data.items[0]).toMatchObject({
      id: handoffId,
      firstQuestion: "Q1 空調の延長は？",
    });
  });

  it("TC-20 #3・TC-25 #1 API-14 は Q1〜Q4（引き継ぎのあとの Q5 は含まない）。各質問の結果・本文・根拠・解決しなかった、連絡先と折り返しの方法が入力どおり", async () => {
    const token = await signIn();
    const { handoffId, conversationId } = await handedOff();
    await client.query(
      `insert into questions (conversation_id, seq, body, result, elapsed_ms, created_at)
       values ($1, 5, 'Q5 引き継ぎのあと', 'no_evidence', 10, $2)`,
      [conversationId, new Date(now.getTime() + 60_000)],
    );

    const result = await getHandoff(token, handoffId, { now });

    expect(result).toEqual({
      ok: true,
      data: {
        createdAt: now,
        propertyName: "日本橋 三和ビル",
        tenantName: "株式会社アオバ設計",
        callback: "mail",
        contact: {
          name: "山本 彩",
          dept: null,
          tel: "090-1234-5678",
          email: "yamamoto@aoba.example.jp",
        },
        contactPurged: false,
        questions: [
          {
            body: "Q1 空調の延長は？",
            result: "answered",
            answer: "前日 17 時までに。",
            sources: [
              {
                bookName: "設備利用ガイド",
                versionId: "00000000-0000-4000-8000-000000000001",
                page: 12,
              },
            ],
            unresolved: false,
          },
          {
            body: "Q2 搬入は？",
            result: "answered",
            answer: "管理室へ。",
            sources: [],
            unresolved: true,
          },
          {
            body: "Q3 プールは？",
            result: "no_evidence",
            answer: null,
            sources: [],
            unresolved: false,
          },
          {
            body: "Q4 ガスの元栓は？",
            result: "refused",
            answer: null,
            sources: [],
            unresolved: false,
          },
        ],
      },
    });
  });

  it("TC-25 #2 連絡先を消した引き継ぎは contact = null、contactPurged = true", async () => {
    const token = await signIn();
    const { handoffId } = await handedOff();
    await client.query(
      `update handoffs set contact_name = null, contact_dept = null, contact_tel = null,
              contact_email = null, contact_purged_at = now() where id = $1`,
      [handoffId],
    );

    const result = await getHandoff(token, handoffId, { now });

    expect(result.ok && result.data.contact).toBeNull();
    expect(result.ok && result.data.contactPurged).toBe(true);
  });

  it("TC-25 #3 存在しない ID・UUID の形でない ID は E-NOT-FOUND（S-08.E-15 の文言）", async () => {
    const token = await signIn();

    const missing = await getHandoff(
      token,
      "00000000-0000-4000-8000-000000000000",
      { now },
    );
    const malformed = await getHandoff(token, "x", { now });

    expect(missing).toEqual({
      ok: false,
      error: {
        code: "E-NOT-FOUND",
        message:
          "引き継ぎを読み込めませんでした。一覧に戻って、もう一度開いてください。",
      },
    });
    expect(malformed.ok || malformed.error.code).toBe("E-NOT-FOUND");
  });
});

describe("TC-60 #3 ログインを終える前は使えない", () => {
  it("認証アプリの登録を終える前（pending_mfa）の API-13 は E-UNAUTHENTICATED", async () => {
    const { password } = await createStaff(client, {
      email: "new@example.com",
      name: "新人",
      inquiry: true,
      maintainer: false,
    });
    const login = await loginWithPassword(
      { email: "new@example.com", password },
      { now },
    );
    if (!login.ok) throw new Error("ログインできませんでした");

    const result = await listHandoffs(login.data.token, {}, { now });

    expect(result.ok || result.error.code).toBe("E-UNAUTHENTICATED");
  });
});
