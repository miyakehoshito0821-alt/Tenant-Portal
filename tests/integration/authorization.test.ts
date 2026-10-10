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

import { decideStaffAccess } from "@/app/staff/access";
import { encryptTotpSecret, parseTotpKey } from "@/domain/crypto/totp-secret";
import {
  getCurrentStaff,
  loginWithPassword,
  verifyOneTimeCode,
} from "@/domain/services/staff-auth";
import { enterWithTenantCode } from "@/domain/services/tenant-entry";
import { hashTenantCode } from "@/domain/tenant-code";

import { createStaff } from "../../scripts/lib/staff";

import { connectTestDatabase, resetDatabase } from "./setup";

// TC-57 権限を持たない機能は使えない。この時点で在る職員画面（S-07・S-11 の置き場所）の行。
// API-13〜API-32 と API-04 の行は、それぞれの画面・操作を作るタスク 23〜26 で足す
let client: Client;
const key = parseTotpKey(process.env.TOTP_ENCRYPTION_KEY);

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
  email: string,
  roles: { inquiry: boolean; maintainer: boolean },
): Promise<string> {
  const { password } = await createStaff(client, {
    email,
    name: "職員",
    ...roles,
  });
  const secret = generateSecret();
  await client.query("update users set totp_secret_enc = $2 where email = $1", [
    email,
    encryptTotpSecret(secret, key),
  ]);
  const now = new Date();
  const login = await loginWithPassword({ email, password }, { now });
  if (!login.ok) throw new Error("ログインできませんでした");
  const verified = await verifyOneTimeCode(
    {
      token: login.data.token,
      code: await generate({
        secret,
        epoch: Math.floor(now.getTime() / 1000),
      }),
    },
    { now },
  );
  if (!verified.ok) throw new Error("ログインを終えられませんでした");
  return login.data.token;
}

async function access(
  token: string | undefined,
  role: "inquiry" | "maintainer",
) {
  return decideStaffAccess(
    await getCurrentStaff(token, { now: new Date() }),
    role,
  );
}

describe("TC-57 権限を持たない機能は使えない", () => {
  it("TC-57 #1 問い合わせ担当だけの職員: S-07（問い合わせ担当）は表示、S-11（保守担当）は C.E-12 で最初の画面は S-07", async () => {
    const token = await signIn("inquiry@example.com", {
      inquiry: true,
      maintainer: false,
    });

    expect((await access(token, "inquiry")).kind).toBe("ok");
    expect(await access(token, "maintainer")).toEqual({
      kind: "forbidden",
      role: "maintainer",
      home: "/staff/handoffs",
    });
  });

  it("TC-57 #1 保守担当だけの職員: S-11 は表示、S-07 は C.E-12 で最初の画面は S-11", async () => {
    const token = await signIn("maintainer@example.com", {
      inquiry: false,
      maintainer: true,
    });

    expect((await access(token, "maintainer")).kind).toBe("ok");
    expect(await access(token, "inquiry")).toEqual({
      kind: "forbidden",
      role: "inquiry",
      home: "/staff/properties",
    });
  });

  it("TC-57 #1 両方の権限を持つ職員: S-07・S-11 のどちらも表示", async () => {
    const token = await signIn("both@example.com", {
      inquiry: true,
      maintainer: true,
    });

    const result = await access(token, "inquiry");
    expect(result).toEqual({
      kind: "ok",
      staff: {
        id: expect.any(String),
        name: "職員",
        isInquiry: true,
        isMaintainer: true,
      },
    });
    expect((await access(token, "maintainer")).kind).toBe("ok");
  });

  it("TC-57 #3 テナントで入場中（職員のセッションなし）は、職員画面を開くと S-05 へ", async () => {
    const p = await client.query<{ id: string }>(
      `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel)
       values ('物件A', '防災', '03-1234-5678', '管理', '03-1234-5679') returning id`,
    );
    await client.query(
      "insert into tenants (property_id, name, code_hmac) values ($1, 'テナント', $2)",
      [
        p.rows[0].id,
        hashTenantCode("K7QM2XPA9DLE", process.env.TENANT_CODE_HMAC_KEY ?? ""),
      ],
    );
    const entered = await enterWithTenantCode(
      { code: "K7QM2XPA9DLE", ip: "203.0.113.90" },
      { now: new Date() },
    );
    if (!entered.ok) throw new Error("入場できませんでした");

    // テナントの Cookie の値を職員の Cookie として送っても、職員のセッションにはならない
    expect(await access(entered.data.token, "inquiry")).toEqual({
      kind: "redirect",
      to: "/staff",
    });
    expect(await access(undefined, "maintainer")).toEqual({
      kind: "redirect",
      to: "/staff",
    });
  });
});

describe("職員画面のガード（画面設計書「権限と表示」、API-30 の画面の扱い）", () => {
  it("ワンタイムコード待ち（pending_mfa）は S-05 へ", async () => {
    const { password } = await createStaff(client, {
      email: "sato@example.com",
      name: "佐藤",
      inquiry: true,
      maintainer: false,
    });
    const login = await loginWithPassword(
      { email: "sato@example.com", password },
      { now: new Date() },
    );
    if (!login.ok) throw new Error("ログインできませんでした");

    expect(await access(login.data.token, "inquiry")).toEqual({
      kind: "redirect",
      to: "/staff",
    });
  });

  it("無操作 30 分は S-05.E-03、12 時間は S-05.E-04 を出す S-05 へ。API-30 の失敗は読み込みエラー", () => {
    expect(
      decideStaffAccess({ ok: true, data: { status: "expired_idle" } }, null),
    ).toEqual({ kind: "redirect", to: "/staff?logout=idle" });
    expect(
      decideStaffAccess({ ok: true, data: { status: "expired_limit" } }, null),
    ).toEqual({ kind: "redirect", to: "/staff?logout=limit" });
    expect(
      decideStaffAccess(
        { ok: false, error: { code: "E-INTERNAL", message: "x" } },
        "inquiry",
      ),
    ).toEqual({ kind: "error" });
  });
});
