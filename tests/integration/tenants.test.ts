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
import {
  loginWithPassword,
  verifyOneTimeCode,
} from "@/domain/services/staff-auth";
import {
  enterWithTenantCode,
  getTenantEntry,
} from "@/domain/services/tenant-entry";
import {
  createTenant,
  deactivateTenant,
  listTenants,
  reissueTenantCode,
} from "@/domain/services/tenants";
import { TENANT_CODE_ALPHABET, hashTenantCode } from "@/domain/tenant-code";

import { createStaff } from "../../scripts/lib/staff";

import { connectTestDatabase, resetDatabase } from "./setup";

// F-08 / API-17〜API-20 / T-02。時計と乱数は引数で渡す（検証設計書 前提環境）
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

async function signIn(): Promise<string> {
  const email = `staff-${Math.random().toString(36).slice(2)}@example.com`;
  const { password } = await createStaff(client, {
    email,
    name: "職員",
    inquiry: true,
    maintainer: false,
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

async function property(name: string, status = "active"): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel, status, deactivated_at)
     values ($1, '防災', '03-1234-5678', '管理', '03-1234-5679', $2, $3) returning id`,
    [name, status, status === "inactive" ? now : null],
  );
  return rows[0].id;
}

async function tenantRows() {
  const { rows } = await client.query(
    "select id, property_id, name, code_hmac, code_version, code_issued_at, status, deactivated_at from tenants",
  );
  return rows;
}

// API-01 で入場できるか（時計は今）
async function enter(code: string) {
  return enterWithTenantCode(
    { code, ip: `203.0.113.${Math.floor(Math.random() * 200)}` },
    { now: new Date() },
  );
}

describe("TC-32 テナントを登録しコードを発行する", () => {
  it("TC-32 #1・#2 コードは XXXX-XXXX-XXXX（12 文字、決まった 32 文字の集合）。T-02 に HMAC と code_version = 1、DB にコードそのものは無い。そのコードで入場できる", async () => {
    const token = await signIn();
    const a = await property("物件A");

    const result = await createTenant(
      token,
      { propertyId: a, name: "テスト商事" },
      { now },
    );

    expect(result.ok).toBe(true);
    const data = result.ok
      ? result.data
      : { tenantId: "", tenantName: "", code: "" };
    expect(data.tenantName).toBe("テスト商事");
    expect(data.code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    const plain = data.code.replaceAll("-", "");
    expect([...plain].every((c) => TENANT_CODE_ALPHABET.includes(c))).toBe(
      true,
    );
    const rows = await tenantRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: data.tenantId,
      property_id: a,
      name: "テスト商事",
      code_hmac: hashTenantCode(plain, hmacKey),
      code_version: 1,
      code_issued_at: now,
      status: "active",
    });
    expect(JSON.stringify(rows)).not.toContain(plain);

    const entered = await enter(data.code);
    expect(entered.ok).toBe(true);
    const entry = await getTenantEntry(entered.ok ? entered.data.token : "", {
      now: new Date(),
    });
    expect(
      entry.ok && entry.data.status === "active" && entry.data.tenant.name,
    ).toBe("テスト商事");
  });

  it("TC-32 #3 1 回目のコードの HMAC が既存と重複したら、2 回目のコードで登録する", async () => {
    const token = await signIn();
    const a = await property("物件A");
    // 1 回目は全部 0（AAAA…）、2 回目は全部 1（BBBB…）の乱数
    const bytes = [new Uint8Array(12).fill(0), new Uint8Array(12).fill(1)];
    const random = vi.fn((size: number) => {
      const next = bytes.shift() ?? new Uint8Array(size).fill(2);
      return next.slice(0, size);
    });
    await client.query(
      "insert into tenants (property_id, name, code_hmac) values ($1, '先にいる', $2)",
      [a, hashTenantCode("AAAAAAAAAAAA", hmacKey)],
    );

    const result = await createTenant(
      token,
      { propertyId: a, name: "テスト商事" },
      { now, random },
    );

    expect(result.ok && result.data.code).toBe("BBBB-BBBB-BBBB");
    expect(random).toHaveBeenCalledTimes(2);
  });
});

describe("TC-33 コードを再発行する", () => {
  it("TC-33 #1 有効なテナントの再発行: 新しいコード。code_version = 2、code_issued_at = 今。新しいコードで入場でき、古いコードは E-CODE-INVALID", async () => {
    const token = await signIn();
    const a = await property("物件A");
    const created = await createTenant(
      token,
      { propertyId: a, name: "テスト商事" },
      { now },
    );
    if (!created.ok) throw new Error("登録できませんでした");
    const later = new Date(now.getTime() + 60_000);

    const result = await reissueTenantCode(token, created.data.tenantId, {
      now: later,
    });

    expect(result.ok && result.data.tenantName).toBe("テスト商事");
    const code = result.ok ? result.data.code : "";
    expect(code).not.toBe(created.data.code);
    const [row] = await tenantRows();
    expect(row).toMatchObject({ code_version: 2, code_issued_at: later });
    expect((await enter(code)).ok).toBe(true);
    const old = await enter(created.data.code);
    expect(old.ok || old.error.code).toBe("E-CODE-INVALID");
  });

  it("TC-33 #2 無効なテナントの再発行: 新しいコードで、status = active、deactivated_at = NULL", async () => {
    const token = await signIn();
    const a = await property("物件A");
    const created = await createTenant(
      token,
      { propertyId: a, name: "テスト商事" },
      { now },
    );
    if (!created.ok) throw new Error("登録できませんでした");
    await deactivateTenant(token, created.data.tenantId, { now });

    const result = await reissueTenantCode(token, created.data.tenantId, {
      now,
    });

    expect(result.ok).toBe(true);
    const [row] = await tenantRows();
    expect(row).toMatchObject({ status: "active", deactivated_at: null });
  });
});

describe("TC-34 テナントを無効にする", () => {
  it("TC-34 #1・#2 無効にすると status = inactive で、そのコードでは入場できない。もう一度無効にしても成功", async () => {
    const token = await signIn();
    const a = await property("物件A");
    const created = await createTenant(
      token,
      { propertyId: a, name: "テスト商事" },
      { now },
    );
    if (!created.ok) throw new Error("登録できませんでした");

    const first = await deactivateTenant(token, created.data.tenantId, { now });
    const [row] = await tenantRows();
    const again = await deactivateTenant(token, created.data.tenantId, {
      now: new Date(now.getTime() + 60_000),
    });

    expect(first).toEqual({
      ok: true,
      data: { tenantId: created.data.tenantId },
    });
    expect(row).toMatchObject({ status: "inactive", deactivated_at: now });
    const entered = await enter(created.data.code);
    expect(entered.ok || entered.error.code).toBe("E-CODE-INVALID");
    expect(again.ok).toBe(true);
    const [after] = await tenantRows();
    expect(after.deactivated_at).toEqual(now);
  });
});

describe("TC-35 無効な物件にはテナントを登録できない", () => {
  it("TC-35 #1 無効な物件への登録は E-CONFLICT「無効な物件にはテナントを登録できません」。T-02 は増えない", async () => {
    const token = await signIn();
    const b = await property("物件B", "inactive");

    const result = await createTenant(
      token,
      { propertyId: b, name: "テスト商事" },
      { now },
    );

    expect(result).toEqual({
      ok: false,
      error: {
        code: "E-CONFLICT",
        message: "無効な物件にはテナントを登録できません",
      },
    });
    expect(await tenantRows()).toHaveLength(0);
  });

  it("TC-35 #2 無効な物件のテナントの再発行・無効化は E-CONFLICT", async () => {
    const token = await signIn();
    const b = await property("物件B");
    const created = await createTenant(
      token,
      { propertyId: b, name: "テスト商事" },
      { now },
    );
    if (!created.ok) throw new Error("登録できませんでした");
    await client.query(
      "update properties set status = 'inactive', deactivated_at = now() where id = $1",
      [b],
    );

    const reissued = await reissueTenantCode(token, created.data.tenantId, {
      now,
    });
    const deactivated = await deactivateTenant(token, created.data.tenantId, {
      now,
    });

    expect(reissued.ok || reissued.error.code).toBe("E-CONFLICT");
    expect(deactivated.ok || deactivated.error.code).toBe("E-CONFLICT");
  });

  it("存在しない物件・テナントは E-NOT-FOUND", async () => {
    const token = await signIn();
    const missing = "00000000-0000-4000-8000-000000000000";

    const created = await createTenant(
      token,
      { propertyId: missing, name: "テスト商事" },
      { now },
    );
    const reissued = await reissueTenantCode(token, missing, { now });
    const deactivated = await deactivateTenant(token, "x", { now });

    expect(created.ok || created.error.code).toBe("E-NOT-FOUND");
    expect(reissued.ok || reissued.error.code).toBe("E-NOT-FOUND");
    expect(deactivated.ok || deactivated.error.code).toBe("E-NOT-FOUND");
  });
});

describe("TC-37 テナント名の規則（API-18）", () => {
  it("TC-37 #1・#2 空・101 文字は E-VALIDATION と fields.name。#3 100 文字は成功", async () => {
    const token = await signIn();
    const a = await property("物件A");

    const empty = await createTenant(
      token,
      { propertyId: a, name: "" },
      { now },
    );
    const long = await createTenant(
      token,
      { propertyId: a, name: "あ".repeat(101) },
      { now },
    );
    const max = await createTenant(
      token,
      { propertyId: a, name: "あ".repeat(100) },
      { now },
    );

    expect(empty).toEqual({
      ok: false,
      error: {
        code: "E-VALIDATION",
        message: "テナント名を入力してください",
        fields: { name: "テナント名を入力してください" },
      },
    });
    expect(long.ok || long.error.fields).toEqual({
      name: "テナント名は 100 文字以内で入力してください",
    });
    expect(max.ok).toBe(true);
  });
});

describe("API-17 テナントの一覧", () => {
  it("物件名・テナント名の順に全件。状態は active / inactive / property_inactive、コードの発行日。物件で絞り込める", async () => {
    const token = await signIn();
    const a = await property("物件A");
    const b = await property("物件B");
    for (const [p, name] of [
      [b, "B社"],
      [a, "い社"],
      [a, "あ社"],
    ]) {
      await createTenant(token, { propertyId: p, name }, { now });
    }
    const off = await createTenant(
      token,
      { propertyId: a, name: "う社" },
      { now },
    );
    if (off.ok) await deactivateTenant(token, off.data.tenantId, { now });
    await client.query(
      "update properties set status = 'inactive', deactivated_at = now() where id = $1",
      [b],
    );

    const all = await listTenants(token, {}, { now });
    const onlyA = await listTenants(token, { property: a }, { now });

    expect(
      all.ok && all.data.map((t) => [t.propertyName, t.name, t.status]),
    ).toEqual([
      ["物件A", "あ社", "active"],
      ["物件A", "い社", "active"],
      ["物件A", "う社", "inactive"],
      ["物件B", "B社", "property_inactive"],
    ]);
    expect(all.ok && all.data[0].codeIssuedAt).toEqual(now);
    expect(onlyA.ok && onlyA.data).toHaveLength(3);
  });
});
