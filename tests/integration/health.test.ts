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

import { GET } from "@/app/api/health/route";

import { connectTestDatabase, resetDatabase } from "./setup";

// DB の失敗は repository を差し替えて起こす。差し替えないときは本物の関数を呼ぶ
const failures = vi.hoisted(() => ({ notices: false, errorEvents: false }));

vi.mock("@/domain/repositories/notices", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/domain/repositories/notices")>();
  return {
    ...actual,
    readOneNotice: async (signal: AbortSignal) => {
      if (failures.notices) throw new Error("notices を読めませんでした");
      return actual.readOneNotice(signal);
    },
  };
});

vi.mock("@/domain/repositories/error-events", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/domain/repositories/error-events")>();
  return {
    ...actual,
    insertErrorEvent: async (
      ...args: Parameters<typeof actual.insertErrorEvent>
    ) => {
      if (failures.errorEvents) throw new Error("error_events に書けません");
      return actual.insertErrorEvent(...args);
    },
  };
});

let client: Client;

beforeAll(async () => {
  client = await connectTestDatabase();
});

afterAll(async () => {
  await client.end();
});

describe("TC-64 死活監視 API-33", () => {
  beforeEach(async () => {
    failures.notices = false;
    failures.errorEvents = false;
    vi.spyOn(console, "error").mockImplementation(() => {});
    await resetDatabase();
  });

  it("TC-64 #1 DB が動いていれば T-14 が空でも 200 { status: ok } と Cache-Control: no-store", async () => {
    const res = await GET();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("TC-64 #2 DB への問い合わせが失敗すると 503 E-INTERNAL で、T-15 に operation = API-33 の行が入る", async () => {
    failures.notices = true;

    const res = await GET();

    expect(res.status).toBe(503);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({
      error: {
        code: "E-INTERNAL",
        message: "データベースに問い合わせられませんでした。",
      },
    });
    const { rows } = await client.query<{
      request_id: string;
      operation: string;
      code: string;
      message: string;
    }>("select request_id, operation, code, message from error_events");
    expect(rows).toHaveLength(1);
    expect(rows[0].operation).toBe("API-33");
    expect(rows[0].code).toBe("E-INTERNAL");
    expect(rows[0].request_id.length).toBeGreaterThan(0);
    expect(rows[0].message).toContain("notices を読めませんでした");
  });

  it("TC-64 #2 T-15 への書き込みも失敗するときは、応答だけ 503 E-INTERNAL で返る", async () => {
    failures.notices = true;
    failures.errorEvents = true;

    const res = await GET();

    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("E-INTERNAL");
    const { rows } = await client.query("select id from error_events");
    expect(rows).toHaveLength(0);
  });
});
