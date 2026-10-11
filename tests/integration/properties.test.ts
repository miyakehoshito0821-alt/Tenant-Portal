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
import type Anthropic from "@anthropic-ai/sdk";
import type { Client } from "pg";

import { encryptTotpSecret, parseTotpKey } from "@/domain/crypto/totp-secret";
import { createFakeLlm } from "@/domain/llm/fake";
import { askQuestion } from "@/domain/services/answering/ask";
import { listHandoffs } from "@/domain/services/handoff-list";
import {
  createProperty,
  deactivateProperty,
  getProperty,
  listProperties,
  updateProperty,
} from "@/domain/services/properties";
import { getPropertyOptions } from "@/domain/services/property-options";
import {
  loginWithPassword,
  verifyOneTimeCode,
} from "@/domain/services/staff-auth";
import { enterWithTenantCode } from "@/domain/services/tenant-entry";
import { listUnansweredQuestions } from "@/domain/services/unanswered";
import { hashTenantCode } from "@/domain/tenant-code";

import { createStaff } from "../../scripts/lib/staff";

import { connectTestDatabase, resetDatabase } from "./setup";

// F-09 / API-21〜API-25 / T-01。時計は引数で渡す（検証設計書 前提環境）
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
    inquiry: false,
    maintainer: true,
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

const input = {
  name: "日本橋 三和ビル",
  emergencyName: "防災センター（24 時間）",
  emergencyTel: "03-3241-5510",
  officeName: "管理課",
  officeTel: "03-3241-5500",
};

async function propertyCount(): Promise<number> {
  const { rows } = await client.query<{ n: string }>(
    "select count(*) as n from properties",
  );
  return Number(rows[0].n);
}

async function tenant(
  propertyId: string,
  name: string,
  code: string,
  status = "active",
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `insert into tenants (property_id, name, code_hmac, status, deactivated_at)
     values ($1, $2, $3, $4, $5) returning id`,
    [
      propertyId,
      name,
      hashTenantCode(code, hmacKey),
      status,
      status === "inactive" ? now : null,
    ],
  );
  return rows[0].id;
}

describe("API-22 物件の登録", () => {
  it("登録すると T-01 に有効な物件が 1 行でき、その ID を返す", async () => {
    const token = await signIn();

    const result = await createProperty(token, input, { now });

    expect(result.ok).toBe(true);
    const { rows } = await client.query(
      "select id, name, emergency_name, emergency_tel, office_name, office_tel, status from properties",
    );
    expect(rows).toEqual([
      {
        id: result.ok ? result.data.propertyId : "",
        name: "日本橋 三和ビル",
        emergency_name: "防災センター（24 時間）",
        emergency_tel: "03-3241-5510",
        office_name: "管理課",
        office_tel: "03-3241-5500",
        status: "active",
      },
    ]);
  });

  it("TC-38 #1〜#4 入力の規則に反すると E-VALIDATION と fields、T-01 は増えない", async () => {
    const token = await signIn();

    const results = [
      await createProperty(token, { ...input, name: "" }, { now }),
      await createProperty(token, { ...input, emergencyName: "" }, { now }),
      await createProperty(token, { ...input, emergencyTel: "" }, { now }),
      await createProperty(token, { ...input, officeName: "" }, { now }),
      await createProperty(token, { ...input, officeTel: "" }, { now }),
      await createProperty(
        token,
        { ...input, name: "あ".repeat(101) },
        { now },
      ),
      await createProperty(token, { ...input, emergencyTel: "03-12" }, { now }),
    ];

    expect(results.map((r) => (r.ok ? null : r.error.fields))).toEqual([
      { name: "物件名を入力してください" },
      { emergencyName: "緊急連絡先の名称を入力してください" },
      { emergencyTel: "緊急連絡先の電話番号を入力してください" },
      { officeName: "管理会社の連絡先の名称を入力してください" },
      { officeTel: "管理会社の電話番号を入力してください" },
      { name: "物件名は 100 文字以内で入力してください" },
      {
        emergencyTel:
          "電話番号は数字とハイフンで入力してください（例: 03-1234-5678）",
      },
    ]);
    expect(results.every((r) => !r.ok && r.error.code === "E-VALIDATION")).toBe(
      true,
    );
    expect(await propertyCount()).toBe(0);
  });
});

describe("API-24 物件情報の変更", () => {
  it("5 項目と updated_at を更新する", async () => {
    const token = await signIn();
    const created = await createProperty(token, input, { now });
    if (!created.ok) throw new Error("登録できませんでした");
    const later = new Date(now.getTime() + 60_000);

    const result = await updateProperty(
      token,
      created.data.propertyId,
      { ...input, name: "日本橋 三和ビル 新館" },
      { now: later },
    );

    expect(result).toEqual({
      ok: true,
      data: { propertyId: created.data.propertyId },
    });
    const { rows } = await client.query<{ name: string; updated_at: Date }>(
      "select name, updated_at from properties",
    );
    expect(rows).toEqual([{ name: "日本橋 三和ビル 新館", updated_at: later }]);
  });

  it("TC-38 #5 API-22 と同じ入力の規則とメッセージ。T-01 は変わらない", async () => {
    const token = await signIn();
    const created = await createProperty(token, input, { now });
    if (!created.ok) throw new Error("登録できませんでした");

    const result = await updateProperty(
      token,
      created.data.propertyId,
      { ...input, name: "", emergencyTel: "03-12" },
      { now },
    );

    expect(result.ok || result.error).toEqual({
      code: "E-VALIDATION",
      message: "物件名を入力してください",
      fields: {
        name: "物件名を入力してください",
        emergencyTel:
          "電話番号は数字とハイフンで入力してください（例: 03-1234-5678）",
      },
    });
    const { rows } = await client.query("select name from properties");
    expect(rows).toEqual([{ name: "日本橋 三和ビル" }]);
  });

  it("TC-39 #1 API-24 で変えた緊急連絡先が、そのテナントの断りに出る", async () => {
    const token = await signIn();
    const created = await createProperty(token, input, { now });
    if (!created.ok) throw new Error("登録できませんでした");
    await updateProperty(
      token,
      created.data.propertyId,
      { ...input, emergencyName: "中央管理室", emergencyTel: "03-5321-7700" },
      { now },
    );
    await tenant(created.data.propertyId, "テナント", "K7QM2XPA9DLE");
    const entered = await enterWithTenantCode(
      { code: "K7QM2XPA9DLE", ip: "203.0.113.140" },
      { now },
    );
    if (!entered.ok) throw new Error("入場できませんでした");
    const llm = createFakeLlm(
      (body: Anthropic.MessageCreateParamsNonStreaming) => {
        if (body.output_config?.effort === "low") {
          return { json: { safety: "restricted", keywords: [] } };
        }
        throw new Error("回答の偽物は呼ばれてはいけない");
      },
    );

    const result = await askQuestion(
      {
        token: entered.data.token,
        question: "分電盤のブレーカーが落ちた。どう戻せばいい？",
      },
      { now, llm },
    );

    expect(result.ok && result.data.question.refusal?.emergency).toEqual({
      name: "中央管理室",
      tel: "03-5321-7700",
    });
  });

  it("存在しない物件は E-NOT-FOUND、無効な物件は E-CONFLICT（S-12.E-31 の文言）", async () => {
    const token = await signIn();
    const created = await createProperty(token, input, { now });
    if (!created.ok) throw new Error("登録できませんでした");
    await deactivateProperty(token, created.data.propertyId, { now });

    const missing = await updateProperty(
      token,
      "00000000-0000-4000-8000-000000000000",
      input,
      { now },
    );
    const inactive = await updateProperty(
      token,
      created.data.propertyId,
      input,
      { now },
    );

    expect(missing.ok || missing.error.code).toBe("E-NOT-FOUND");
    expect(inactive).toEqual({
      ok: false,
      error: {
        code: "E-CONFLICT",
        message: "保存できませんでした。もう一度お試しください。",
      },
    });
  });
});

describe("TC-40 物件を無効にするとテナントが入れなくなる", () => {
  it("TC-40 #1 無効にすると T-01.status = inactive。テナント X・Y のコードで入場できず、T-02 の status は active のまま。もう一度でも成功", async () => {
    const token = await signIn();
    const created = await createProperty(token, input, { now });
    if (!created.ok) throw new Error("登録できませんでした");
    const a = created.data.propertyId;
    await tenant(a, "X", "XXXXXXXXXXXX");
    await tenant(a, "Y", "YYYYYYYYYYYY");

    const result = await deactivateProperty(token, a, { now });
    const again = await deactivateProperty(token, a, {
      now: new Date(now.getTime() + 60_000),
    });

    expect(result).toEqual({ ok: true, data: { propertyId: a } });
    expect(again.ok).toBe(true);
    const p = await client.query(
      "select status, deactivated_at from properties",
    );
    expect(p.rows).toEqual([{ status: "inactive", deactivated_at: now }]);
    for (const code of ["XXXXXXXXXXXX", "YYYYYYYYYYYY"]) {
      const entered = await enterWithTenantCode(
        { code, ip: "203.0.113.141" },
        { now },
      );
      expect(entered.ok || entered.error.code).toBe("E-CODE-INVALID");
    }
    const t = await client.query("select status from tenants");
    expect(t.rows).toEqual([{ status: "active" }, { status: "active" }]);
  });

  it("TC-40 #2 無効な物件の API-24 は E-CONFLICT（API-26〜API-28 はタスク 27 で足す）", async () => {
    const token = await signIn();
    const created = await createProperty(token, input, { now });
    if (!created.ok) throw new Error("登録できませんでした");
    await deactivateProperty(token, created.data.propertyId, { now });

    const result = await updateProperty(token, created.data.propertyId, input, {
      now,
    });

    expect(result.ok || result.error.code).toBe("E-CONFLICT");
  });
});

describe("TC-41 無効にした物件の履歴が見える", () => {
  it("TC-41 #1・#2 無効にしたあとも、引き継ぎ（API-13）と根拠なしの質問（API-15）が載り、API-21 では status = inactive で載る", async () => {
    const maint = await signIn();
    const inquiry = await signIn({ inquiry: true, maintainer: false });
    const created = await createProperty(maint, input, { now });
    if (!created.ok) throw new Error("登録できませんでした");
    const a = created.data.propertyId;
    const tenantId = await tenant(a, "株式会社アオバ設計", "K7QM2XPA9DLE");
    const c = await client.query<{ id: string }>(
      "insert into conversations (kind, property_id, tenant_id) values ('tenant', $1, $2) returning id",
      [a, tenantId],
    );
    await client.query(
      "insert into questions (conversation_id, seq, body, result, elapsed_ms) values ($1, 1, '根拠なしの質問', 'no_evidence', 10)",
      [c.rows[0].id],
    );
    const c2 = await client.query<{ id: string }>(
      "insert into conversations (kind, property_id, tenant_id) values ('tenant', $1, $2) returning id",
      [a, tenantId],
    );
    await client.query(
      `insert into handoffs (conversation_id, tenant_id, property_id, callback, contact_name, contact_tel)
       values ($1, $2, $3, 'tel', '山本', '03-1234-5678')`,
      [c2.rows[0].id, tenantId, a],
    );
    await deactivateProperty(maint, a, { now });

    const handoffs = await listHandoffs(inquiry, { property: a }, { now });
    const unanswered = await listUnansweredQuestions(
      inquiry,
      { property: a },
      { now },
    );
    const properties = await listProperties(maint, { now });
    const options = await getPropertyOptions(inquiry, "inquiry", { now });

    expect(handoffs.ok && handoffs.data.items).toHaveLength(1);
    expect(unanswered.ok && unanswered.data.items).toHaveLength(1);
    expect(properties.ok && properties.data[0].status).toBe("inactive");
    expect(options.ok && options.data[0].status).toBe("inactive");
  });
});

describe("API-21 物件の一覧（S-11）・API-23 物件の詳細（物件の部分）", () => {
  it("名前順に、有効なテナント数・冊数・反映状態の集計（失敗・反映中の数）を添える", async () => {
    const token = await signIn();
    const b = await createProperty(token, { ...input, name: "物件B" }, { now });
    const a = await createProperty(token, { ...input, name: "物件A" }, { now });
    if (!a.ok || !b.ok) throw new Error("登録できませんでした");
    await tenant(a.data.propertyId, "X", "XXXXXXXXXXXX");
    await tenant(a.data.propertyId, "Y", "YYYYYYYYYYYY");
    await tenant(a.data.propertyId, "Z", "ZZZZZZZZZZZZ", "inactive");
    for (const [name, status] of [
      ["冊1", "ready"],
      ["冊2", "failed"],
      ["冊3", "processing"],
      ["冊4", "processing"],
    ]) {
      await client.query(
        "insert into books (property_id, name, status) values ($1, $2, $3)",
        [a.data.propertyId, name, status],
      );
    }

    const result = await listProperties(token, { now });

    expect(result).toEqual({
      ok: true,
      data: [
        {
          id: a.data.propertyId,
          name: "物件A",
          status: "active",
          activeTenantCount: 2,
          bookCount: 4,
          failedCount: 1,
          processingCount: 2,
        },
        {
          id: b.data.propertyId,
          name: "物件B",
          status: "active",
          activeTenantCount: 0,
          bookCount: 0,
          failedCount: 0,
          processingCount: 0,
        },
      ],
    });
  });

  it("API-23 は物件の情報と有効なテナント数、冊（無ければ空）を返す。存在しない・形の違う ID は E-NOT-FOUND（S-12.E-16 の文言）", async () => {
    const token = await signIn();
    const created = await createProperty(token, input, { now });
    if (!created.ok) throw new Error("登録できませんでした");
    await tenant(created.data.propertyId, "X", "XXXXXXXXXXXX");

    const result = await getProperty(token, created.data.propertyId, { now });
    const missing = await getProperty(token, "x", { now });

    expect(result).toEqual({
      ok: true,
      data: {
        property: {
          id: created.data.propertyId,
          ...input,
          status: "active",
          activeTenantCount: 1,
        },
        books: [],
      },
    });
    expect(missing).toEqual({
      ok: false,
      error: {
        code: "E-NOT-FOUND",
        message:
          "物件を読み込めませんでした。一覧に戻って、もう一度開いてください。",
      },
    });
  });
});
