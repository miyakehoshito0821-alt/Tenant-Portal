import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Client } from "pg";

import { connectTestDatabase, resetDatabase } from "./setup";

let client: Client;

beforeAll(async () => {
  client = await connectTestDatabase();
});

afterAll(async () => {
  await client.end();
});

beforeEach(async () => {
  await resetDatabase();
});

async function countNotices(): Promise<number> {
  const { rows } = await client.query<{ n: string }>(
    "select count(*) as n from notices",
  );
  return Number(rows[0].n);
}

describe("TC-67 データベースの制約: T-14 notices", () => {
  const from = "2026-10-01T00:00:00Z";
  const until = "2026-10-02T00:00:00Z";

  it("TC-67 T-14 show_until が show_from と同じなら入らない", async () => {
    await expect(
      client.query(
        "insert into notices (message, show_from, show_until) values ($1, $2, $2)",
        ["停止します", from],
      ),
    ).rejects.toThrow(/check constraint/);
    expect(await countNotices()).toBe(0);
  });

  it("TC-67 T-14 show_until が show_from より前なら入らない", async () => {
    await expect(
      client.query(
        "insert into notices (message, show_from, show_until) values ($1, $2, $3)",
        ["停止します", until, from],
      ),
    ).rejects.toThrow(/check constraint/);
    expect(await countNotices()).toBe(0);
  });

  it("TC-67 T-14 message が空なら入らない", async () => {
    await expect(
      client.query(
        "insert into notices (message, show_from, show_until) values ($1, $2, $3)",
        ["", from, until],
      ),
    ).rejects.toThrow(/check constraint/);
    expect(await countNotices()).toBe(0);
  });

  it("TC-67 T-14 message が 201 文字なら入らない", async () => {
    await expect(
      client.query(
        "insert into notices (message, show_from, show_until) values ($1, $2, $3)",
        ["停".repeat(201), from, until],
      ),
    ).rejects.toThrow(/check constraint/);
    expect(await countNotices()).toBe(0);
  });

  it("TC-67 T-14 UPDATE で show_until を show_from より前にできない", async () => {
    await client.query(
      "insert into notices (message, show_from, show_until) values ($1, $2, $3)",
      ["停止します", from, until],
    );
    await expect(
      client.query("update notices set show_until = show_from"),
    ).rejects.toThrow(/check constraint/);
  });

  it("TC-67 T-14 message 1 文字と 200 文字、show_until > show_from は入る（境界）", async () => {
    await client.query(
      "insert into notices (message, show_from, show_until) values ($1, $2, $3), ($4, $2, $3)",
      ["停", from, until, "停".repeat(200)],
    );
    expect(await countNotices()).toBe(2);
  });
});

describe("TC-67 データベースの制約: T-15 error_events", () => {
  async function countErrorEvents(): Promise<number> {
    const { rows } = await client.query<{ n: string }>(
      "select count(*) as n from error_events",
    );
    return Number(rows[0].n);
  }

  const insert = (code: string, message: string) =>
    client.query(
      "insert into error_events (request_id, operation, code, message) values ($1, $2, $3, $4)",
      ["req-1", "API-33", code, message],
    );

  it("TC-67 T-15 code が一覧に無い値なら入らない", async () => {
    await expect(insert("E-VALIDATION", "Error: 失敗")).rejects.toThrow(
      /check constraint/,
    );
    expect(await countErrorEvents()).toBe(0);
  });

  it("TC-67 T-15 message が空なら入らない", async () => {
    await expect(insert("E-INTERNAL", "")).rejects.toThrow(/check constraint/);
    expect(await countErrorEvents()).toBe(0);
  });

  it("TC-67 T-15 message が 501 文字なら入らない", async () => {
    await expect(insert("E-INTERNAL", "あ".repeat(501))).rejects.toThrow(
      /check constraint/,
    );
    expect(await countErrorEvents()).toBe(0);
  });

  it("TC-67 T-15 4 つの code と、message 1 文字・500 文字は入る（境界）", async () => {
    await insert("E-INTERNAL", "あ");
    await insert("E-UPSTREAM", "あ".repeat(500));
    await insert("E-MAIL-FAILED", "Error: 失敗");
    await insert("E-JOB-FAILED", "Error: 失敗");
    expect(await countErrorEvents()).toBe(4);
  });
});

describe("TC-67 データベースの制約: T-01 properties / T-02 tenants", () => {
  const property = {
    name: "デモ第一ビル",
    emergency_name: "防災センター（24 時間）",
    emergency_tel: "03-1234-5678",
    office_name: "管理会社（平日 9:00〜18:00）",
    office_tel: "0312345679",
  };

  async function insertProperty(
    overrides: Record<string, unknown> = {},
  ): Promise<string> {
    const row = { ...property, ...overrides };
    const cols = Object.keys(row);
    const { rows } = await client.query<{ id: string }>(
      `insert into properties (${cols.join(", ")}) values (${cols
        .map((_, i) => `$${i + 1}`)
        .join(", ")}) returning id`,
      Object.values(row),
    );
    return rows[0].id;
  }

  async function insertTenant(
    propertyId: string,
    overrides: Record<string, unknown> = {},
  ): Promise<void> {
    const row = {
      property_id: propertyId,
      name: "株式会社テスト",
      code_hmac: "a".repeat(64),
      ...overrides,
    };
    const cols = Object.keys(row);
    await client.query(
      `insert into tenants (${cols.join(", ")}) values (${cols
        .map((_, i) => `$${i + 1}`)
        .join(", ")})`,
      Object.values(row),
    );
  }

  it.each([
    ["name が空", { name: "" }],
    ["name が 101 文字", { name: "あ".repeat(101) }],
    ["emergency_name が空", { emergency_name: "" }],
    ["office_name が 101 文字", { office_name: "あ".repeat(101) }],
    ["emergency_tel に数字とハイフン以外", { emergency_tel: "03-1234-567a" }],
    ["emergency_tel の数字が 9 桁", { emergency_tel: "03-123-4567" }],
    ["office_tel の数字が 12 桁", { office_tel: "090-1234-56789" }],
    ["status が一覧に無い", { status: "closed" }],
    ["inactive なのに deactivated_at が無い", { status: "inactive" }],
    [
      "active なのに deactivated_at がある",
      { deactivated_at: "2026-10-01T00:00:00Z" },
    ],
  ])("TC-67 T-01 %s なら入らない", async (_, overrides) => {
    await expect(insertProperty(overrides)).rejects.toThrow(/check constraint/);
  });

  it("TC-67 T-01 電話番号の数字 10 桁・11 桁、名前 100 文字、inactive と deactivated_at の組は入る（境界）", async () => {
    await insertProperty({
      name: "あ".repeat(100),
      emergency_tel: "0312345678",
      office_tel: "090-1234-5678",
      status: "inactive",
      deactivated_at: "2026-10-01T00:00:00Z",
    });
    const { rows } = await client.query("select id from properties");
    expect(rows).toHaveLength(1);
  });

  it("TC-67 T-02 code_hmac が重複すると入らない（R-08-2）", async () => {
    const propertyId = await insertProperty();
    await insertTenant(propertyId);
    await expect(
      insertTenant(propertyId, { name: "別の会社" }),
    ).rejects.toThrow(/uq_tenants_code_hmac/);
  });

  it.each([
    ["name が空", { name: "" }],
    ["name が 101 文字", { name: "あ".repeat(101) }],
    ["code_version が 0", { code_version: 0 }],
    ["status が一覧に無い", { status: "moved" }],
    ["inactive なのに deactivated_at が無い", { status: "inactive" }],
    [
      "active なのに deactivated_at がある",
      { deactivated_at: "2026-10-01T00:00:00Z" },
    ],
  ])("TC-67 T-02 %s なら入らない", async (_, overrides) => {
    const propertyId = await insertProperty();
    await expect(insertTenant(propertyId, overrides)).rejects.toThrow(
      /check constraint/,
    );
  });

  it("TC-67 T-02 存在しない物件には入らない（外部キー）", async () => {
    await expect(
      insertTenant("00000000-0000-0000-0000-000000000000"),
    ).rejects.toThrow(/foreign key/);
  });

  it("TC-67 外部キー: テナントのいる物件を消そうとすると RESTRICT で失敗する", async () => {
    const propertyId = await insertProperty();
    await insertTenant(propertyId);
    await expect(
      client.query("delete from properties where id = $1", [propertyId]),
    ).rejects.toThrow(/foreign key/);
  });
});

describe("TC-67 データベースの制約: T-05 tenant_sessions", () => {
  async function tenantId(): Promise<string> {
    const p = await client.query<{ id: string }>(
      `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel)
       values ('デモ', '防災', '03-1234-5678', '管理', '03-1234-5679') returning id`,
    );
    const t = await client.query<{ id: string }>(
      "insert into tenants (property_id, name, code_hmac) values ($1, 'テナント', $2) returning id",
      [p.rows[0].id, "d".repeat(64)],
    );
    return t.rows[0].id;
  }

  it("TC-67 T-05 expires_at が created_at + 90 日でなければ入らない", async () => {
    const id = await tenantId();
    await expect(
      client.query(
        `insert into tenant_sessions (token_hash, tenant_id, code_version, created_at, expires_at)
         values ($1, $2, 1, '2026-10-10T00:00:00Z', '2027-01-07T00:00:00Z')`,
        ["e".repeat(64), id],
      ),
    ).rejects.toThrow(/check constraint/);
  });

  it("TC-67 T-05 expires_at = created_at + 90 日なら入り、token_hash は重複できない", async () => {
    const id = await tenantId();
    const insert = () =>
      client.query(
        `insert into tenant_sessions (token_hash, tenant_id, code_version, created_at, expires_at)
         values ($1, $2, 1, '2026-10-10T00:00:00Z', '2027-01-08T00:00:00Z')`,
        ["e".repeat(64), id],
      );
    await insert();
    await expect(insert()).rejects.toThrow(/duplicate key/);
  });

  it("TC-67 T-06 fail_count が負なら入らない", async () => {
    await expect(
      client.query(
        "insert into code_attempts (ip, fail_count) values ('203.0.113.1', -1)",
      ),
    ).rejects.toThrow(/check constraint/);
  });
});
