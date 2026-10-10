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

import {
  TENANT_COOKIE,
  enterWithTenantCode,
  getTenantEntry,
} from "@/domain/services/tenant-entry";
import { hashTenantCode } from "@/domain/tenant-code";

import { connectTestDatabase, resetDatabase } from "./setup";

// F-01 / API-01・API-02 / T-05・T-06。時計と乱数は引数で渡す（検証設計書 前提環境）
let client: Client;
const key = process.env.TENANT_CODE_HMAC_KEY ?? "";
const ip = "203.0.113.10";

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

async function insertProperty(
  name: string,
  status = "active",
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel, status, deactivated_at)
     values ($1, '防災センター', '03-1234-5678', '管理会社', '03-1234-5679', $2,
             case when $2 = 'inactive' then now() else null end) returning id`,
    [name, status],
  );
  return rows[0].id;
}

async function insertTenant(
  propertyId: string,
  name: string,
  code: string,
  opts: { status?: string; codeVersion?: number } = {},
): Promise<string> {
  const status = opts.status ?? "active";
  const { rows } = await client.query<{ id: string }>(
    `insert into tenants (property_id, name, code_hmac, code_version, status, deactivated_at)
     values ($1, $2, $3, $4, $5, case when $5 = 'inactive' then now() else null end) returning id`,
    [
      propertyId,
      name,
      hashTenantCode(code, key),
      opts.codeVersion ?? 1,
      status,
    ],
  );
  return rows[0].id;
}

const at = (iso: string) => ({ now: new Date(iso) });

describe("TC-01 有効なテナントコードで入場する", () => {
  it("TC-01 #1 小文字・ハイフンありでも入場でき、トークンを返し、T-05 に 1 行、T-06 の行が消える", async () => {
    const propertyId = await insertProperty("デモ第一ビル");
    const tenantId = await insertTenant(
      propertyId,
      "株式会社X",
      "K7QM2XPA9DLE",
      {
        codeVersion: 2,
      },
    );
    await client.query(
      "insert into code_attempts (ip, fail_count, last_failed_at) values ($1, 3, now())",
      [ip],
    );

    const result = await enterWithTenantCode(
      { code: "k7qm-2xpa-9dle", ip },
      at("2026-10-10T01:00:00Z"),
    );

    expect(result.ok).toBe(true);
    const token = result.ok ? result.data.token : "";
    expect(token.length).toBeGreaterThanOrEqual(43);
    const sessions = await client.query<{
      tenant_id: string;
      code_version: number;
      created_at: Date;
      expires_at: Date;
      token_hash: string;
    }>(
      "select tenant_id, code_version, created_at, expires_at, token_hash from tenant_sessions",
    );
    expect(sessions.rows).toHaveLength(1);
    expect(sessions.rows[0].tenant_id).toBe(tenantId);
    expect(sessions.rows[0].code_version).toBe(2);
    expect(sessions.rows[0].expires_at.toISOString()).toBe(
      "2027-01-08T01:00:00.000Z",
    );
    // DB にはトークンそのものではなく SHA-256 だけ
    expect(sessions.rows[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(sessions.rows[0].token_hash).not.toBe(token);
    const attempts = await client.query("select ip from code_attempts");
    expect(attempts.rows).toHaveLength(0);
  });

  it("TC-01 #1 Cookie tp_tenant は HttpOnly・Secure・SameSite=Lax・Path=/・Max-Age 7776000", () => {
    expect(TENANT_COOKIE).toEqual({
      name: "tp_tenant",
      options: {
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        path: "/",
        maxAge: 7776000,
      },
    });
  });

  it("TC-01 #2 そのトークンで API-02 を呼ぶと active、テナント名と物件名が返る", async () => {
    const propertyId = await insertProperty("デモ第一ビル");
    await insertTenant(propertyId, "株式会社X", "K7QM2XPA9DLE");
    const entered = await enterWithTenantCode(
      { code: "K7QM2XPA9DLE", ip },
      at("2026-10-10T01:00:00Z"),
    );
    const token = entered.ok ? entered.data.token : "";

    const entry = await getTenantEntry(token, at("2026-10-11T01:00:00Z"));

    expect(entry).toMatchObject({
      ok: true,
      data: {
        status: "active",
        tenant: { name: "株式会社X" },
        property: { id: propertyId, name: "デモ第一ビル" },
      },
    });
  });
});

describe("TC-02 無効なテナントコードでは入場できない", () => {
  const message =
    "テナントコードが正しくありません。入居時の書類に記載のコードを確かめてください。";

  async function expectInvalid(code: string): Promise<void> {
    const result = await enterWithTenantCode(
      { code, ip },
      at("2026-10-10T01:00:00Z"),
    );
    expect(result).toEqual({
      ok: false,
      error: { code: "E-CODE-INVALID", message },
    });
    const sessions = await client.query("select id from tenant_sessions");
    expect(sessions.rows).toHaveLength(0);
    const attempts = await client.query<{ fail_count: number }>(
      "select fail_count from code_attempts where ip = $1",
      [ip],
    );
    expect(attempts.rows[0].fail_count).toBe(1);
  }

  it("TC-02 #1 どのテナントにも無いコード", async () => {
    await expectInvalid("ZZZZ-ZZZZ-ZZZZ");
  });

  it("TC-02 #2 無効化したテナントのコード", async () => {
    const propertyId = await insertProperty("デモ第一ビル");
    await insertTenant(propertyId, "株式会社Y", "YYYYYYYYYYYY", {
      status: "inactive",
    });
    await expectInvalid("YYYY-YYYY-YYYY");
  });

  it("TC-02 #3 再発行する前の古いコード（HMAC が置き換わっている）", async () => {
    const propertyId = await insertProperty("デモ第一ビル");
    await insertTenant(propertyId, "株式会社Z", "NEWCODE22222", {
      codeVersion: 2,
    });
    await expectInvalid("OLDC-ODE2-2222");
  });

  it("TC-02 #4 無効化した物件のテナントの有効なコード", async () => {
    const propertyId = await insertProperty("デモ第二ビル", "inactive");
    await insertTenant(propertyId, "株式会社W", "WWWWWWWWWWWW");
    await expectInvalid("WWWW-WWWW-WWWW");
  });

  it.each(["", "   ", " - - "])(
    "TC-02 #5 空文字・空白だけ %j",
    async (code) => {
      await expectInvalid(code);
    },
  );

  it("TC-02 64 文字を超える入力も同じく誤り", async () => {
    await expectInvalid("A".repeat(65));
  });
});

describe("TC-03 10 回続けて誤ると 15 分入場できない", () => {
  async function failNineTimes(): Promise<void> {
    for (let i = 0; i < 9; i++) {
      const r = await enterWithTenantCode(
        { code: "ZZZZZZZZZZZZ", ip },
        at("2026-10-10T01:00:00Z"),
      );
      expect(!r.ok && r.error.code).toBe("E-CODE-INVALID");
    }
  }

  it("TC-03 #1〜#4 10 回目で停止（解除 10:15）、10:14:59 は正しいコードでも不可、10:15:00 に成功、別の接続元は成功", async () => {
    const propertyId = await insertProperty("デモ第一ビル");
    await insertTenant(propertyId, "株式会社X", "K7QM2XPA9DLE");
    await failNineTimes();

    // 10:00（日本時間）= 01:00Z
    const tenth = await enterWithTenantCode(
      { code: "ZZZZZZZZZZZZ", ip },
      at("2026-10-10T01:00:00Z"),
    );
    expect(tenth).toEqual({
      ok: false,
      error: {
        code: "E-RATE-LIMITED",
        message:
          "入力の誤りが続いたため、15 分間は入力を受け付けません。10:15 以降にもう一度お試しください。",
        details: { until: "2026-10-10T01:15:00.000Z" },
      },
    });
    const locked = await client.query<{ locked_until: Date }>(
      "select locked_until from code_attempts where ip = $1",
      [ip],
    );
    expect(locked.rows[0].locked_until.toISOString()).toBe(
      "2026-10-10T01:15:00.000Z",
    );

    const before = await enterWithTenantCode(
      { code: "K7QM2XPA9DLE", ip },
      at("2026-10-10T01:14:59Z"),
    );
    expect(!before.ok && before.error.code).toBe("E-RATE-LIMITED");

    const other = await enterWithTenantCode(
      { code: "K7QM2XPA9DLE", ip: "198.51.100.7" },
      at("2026-10-10T01:05:00Z"),
    );
    expect(other.ok).toBe(true);

    const after = await enterWithTenantCode(
      { code: "K7QM2XPA9DLE", ip },
      at("2026-10-10T01:15:00Z"),
    );
    expect(after.ok).toBe(true);
    const rows = await client.query(
      "select ip from code_attempts where ip = $1",
      [ip],
    );
    expect(rows.rows).toHaveLength(0);
  });

  it("停止が明けたあとの誤りは 1 から数え直す（R-01-3「10 回続けて」）", async () => {
    await failNineTimes();
    await enterWithTenantCode(
      { code: "ZZZZZZZZZZZZ", ip },
      at("2026-10-10T01:00:00Z"),
    );

    const next = await enterWithTenantCode(
      { code: "ZZZZZZZZZZZZ", ip },
      at("2026-10-10T01:16:00Z"),
    );

    expect(!next.ok && next.error.code).toBe("E-CODE-INVALID");
    const { rows } = await client.query<{
      fail_count: number;
      locked_until: Date | null;
    }>("select fail_count, locked_until from code_attempts where ip = $1", [
      ip,
    ]);
    expect(rows[0]).toEqual({ fail_count: 1, locked_until: null });
  });
});

describe("TC-04 ブラウザが覚えたコードは 90 日で失効する", () => {
  it("TC-04 #1・#2 89 日後は active、91 日後は expired", async () => {
    const propertyId = await insertProperty("デモ第一ビル");
    await insertTenant(propertyId, "株式会社X", "K7QM2XPA9DLE");
    // 2026-01-01 10:00（日本時間）
    const entered = await enterWithTenantCode(
      { code: "K7QM2XPA9DLE", ip },
      at("2026-01-01T01:00:00Z"),
    );
    const token = entered.ok ? entered.data.token : "";

    const day89 = await getTenantEntry(token, at("2026-03-31T01:00:00Z"));
    expect(day89.ok && day89.data.status).toBe("active");
    const day91 = await getTenantEntry(token, at("2026-04-02T01:00:00Z"));
    expect(day91).toEqual({ ok: true, data: { status: "expired" } });
  });
});

describe("TC-05 再発行・無効化のあとは入力し直しになる", () => {
  async function enter(): Promise<{
    token: string;
    tenantId: string;
    propertyId: string;
  }> {
    const propertyId = await insertProperty("デモ第一ビル");
    const tenantId = await insertTenant(
      propertyId,
      "株式会社X",
      "K7QM2XPA9DLE",
    );
    const entered = await enterWithTenantCode(
      { code: "K7QM2XPA9DLE", ip },
      at("2026-10-10T01:00:00Z"),
    );
    return {
      token: entered.ok ? entered.data.token : "",
      tenantId,
      propertyId,
    };
  }

  // 再発行・無効化の操作（API-19・API-20・API-25）は後のタスクで作るので、同じ状態を DB で作る
  it("TC-05 #1 再発行（code_version + 1）のあとは revoked", async () => {
    const { token, tenantId } = await enter();
    await client.query(
      "update tenants set code_version = code_version + 1, code_hmac = $2 where id = $1",
      [tenantId, "f".repeat(64)],
    );
    expect(await getTenantEntry(token, at("2026-10-11T00:00:00Z"))).toEqual({
      ok: true,
      data: { status: "revoked" },
    });
  });

  it("TC-05 #2 テナントの無効化のあとは revoked", async () => {
    const { token, tenantId } = await enter();
    await client.query(
      "update tenants set status = 'inactive', deactivated_at = now() where id = $1",
      [tenantId],
    );
    expect(await getTenantEntry(token, at("2026-10-11T00:00:00Z"))).toEqual({
      ok: true,
      data: { status: "revoked" },
    });
  });

  it("TC-05 #3 物件の無効化のあとは revoked", async () => {
    const { token, propertyId } = await enter();
    await client.query(
      "update properties set status = 'inactive', deactivated_at = now() where id = $1",
      [propertyId],
    );
    expect(await getTenantEntry(token, at("2026-10-11T00:00:00Z"))).toEqual({
      ok: true,
      data: { status: "revoked" },
    });
  });
});

describe("API-02 Cookie が無い・知らない値", () => {
  it("Cookie が無ければ none、T-05 に無い値でも none", async () => {
    expect(await getTenantEntry(undefined, at("2026-10-10T01:00:00Z"))).toEqual(
      {
        ok: true,
        data: { status: "none" },
      },
    );
    expect(
      await getTenantEntry("unknown-token", at("2026-10-10T01:00:00Z")),
    ).toEqual({
      ok: true,
      data: { status: "none" },
    });
  });
});
