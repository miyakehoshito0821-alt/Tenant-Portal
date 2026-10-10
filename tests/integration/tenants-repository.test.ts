import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Client } from "pg";

import { findPropertyById } from "@/domain/repositories/properties";
import { findTenantByCodeHmac } from "@/domain/repositories/tenants";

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

describe("repository: 物件とテナント（API-01 が使う読み取り）", () => {
  it("code_hmac でテナントを 1 件読み、物件を id で読む", async () => {
    const { rows } = await client.query<{ id: string }>(
      `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel)
       values ('デモ第一ビル', '防災センター', '03-1234-5678', '管理会社', '03-1234-5679') returning id`,
    );
    const propertyId = rows[0].id;
    await client.query(
      "insert into tenants (property_id, name, code_hmac) values ($1, '株式会社テスト', $2)",
      [propertyId, "b".repeat(64)],
    );

    const tenant = await findTenantByCodeHmac("b".repeat(64));
    expect(tenant).toMatchObject({
      propertyId,
      name: "株式会社テスト",
      codeVersion: 1,
      status: "active",
    });

    const property = await findPropertyById(propertyId);
    expect(property).toMatchObject({
      id: propertyId,
      name: "デモ第一ビル",
      emergencyName: "防災センター",
      emergencyTel: "03-1234-5678",
      officeName: "管理会社",
      officeTel: "03-1234-5679",
      status: "active",
    });
  });

  it("無ければ null", async () => {
    expect(await findTenantByCodeHmac("c".repeat(64))).toBeNull();
    expect(
      await findPropertyById("00000000-0000-0000-0000-000000000000"),
    ).toBeNull();
  });
});
