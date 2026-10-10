import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Client } from "pg";

import { hashTenantCode } from "@/domain/tenant-code";

import { seed } from "../../scripts/lib/seed";

import { connectTestDatabase, resetDatabase } from "./setup";

let client: Client;
const key = "k".repeat(48);

beforeAll(async () => {
  client = await connectTestDatabase();
});

afterAll(async () => {
  await client.end();
});

beforeEach(async () => {
  await resetDatabase();
});

describe("シーダー（npm run db:seed、データモデル設計書 §5）", () => {
  it("デモの物件 3 件とテナントを入れ、発行したコードを返す（DB には HMAC だけ）", async () => {
    const issued = await seed(client, { hmacKey: key });

    const properties = await client.query("select id from properties");
    expect(properties.rows).toHaveLength(3);
    const tenants = await client.query<{ name: string; code_hmac: string }>(
      "select name, code_hmac from tenants order by name",
    );
    expect(tenants.rows.length).toBe(issued.length);
    expect(issued.length).toBeGreaterThanOrEqual(3);
    for (const t of issued) {
      expect(t.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      const row = tenants.rows.find((r) => r.name === t.tenantName);
      expect(row?.code_hmac).toBe(hashTenantCode(t.code, key));
      expect(row?.code_hmac).not.toContain(t.code.replaceAll("-", ""));
    }
  });

  it("2 回流しても失敗せず、入れ直したぶんだけが残る（子から消して親から入れる）", async () => {
    await seed(client, { hmacKey: key });
    await seed(client, { hmacKey: key });

    const properties = await client.query("select id from properties");
    expect(properties.rows).toHaveLength(3);
  });
});
