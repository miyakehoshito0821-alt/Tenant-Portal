import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "pg";

import { applyMigrations } from "../../scripts/lib/migrations";

import { connectTestDatabase } from "./setup";

let client: Client;

beforeAll(async () => {
  client = await connectTestDatabase();
});

afterAll(async () => {
  await client.end();
});

describe("マイグレーションの仕組み（データモデル設計書 §7）", () => {
  it("適用済みのファイルは流さず、2 回目は何もしない", async () => {
    await applyMigrations(client, "db/migrations");
    const second = await applyMigrations(client, "db/migrations");

    expect(second).toEqual([]);
    const { rows } = await client.query<{ name: string }>(
      "select name from schema_migrations order by name",
    );
    expect(rows.map((r) => r.name)).toContain("001_init.sql");
  });

  it("001_ で pgroonga と pgcrypto が有効になり、notices の RLS が有効", async () => {
    const ext = await client.query<{ extname: string }>(
      "select extname from pg_extension where extname in ('pgroonga', 'pgcrypto') order by extname",
    );
    expect(ext.rows.map((r) => r.extname)).toEqual(["pgcrypto", "pgroonga"]);

    const rls = await client.query<{
      relname: string;
      relrowsecurity: boolean;
    }>(
      "select relname, relrowsecurity from pg_class where relname in ('notices', 'schema_migrations') and relnamespace = 'public'::regnamespace order by relname",
    );
    expect(rls.rows).toEqual([
      { relname: "notices", relrowsecurity: true },
      { relname: "schema_migrations", relrowsecurity: true },
    ]);
  });
});
