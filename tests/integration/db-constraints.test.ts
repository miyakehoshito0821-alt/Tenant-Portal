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
