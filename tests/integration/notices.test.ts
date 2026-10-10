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

import { getActiveNotices } from "@/domain/services/notices";

import { connectTestDatabase, resetDatabase } from "./setup";

const failures = vi.hoisted(() => ({ notices: false }));

vi.mock("@/domain/repositories/notices", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/domain/repositories/notices")>();
  return {
    ...actual,
    findActiveNotices: async (
      ...args: Parameters<typeof actual.findActiveNotices>
    ) => {
      if (failures.notices) throw new Error("notices を読めませんでした");
      return actual.findActiveNotices(...args);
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

beforeEach(async () => {
  failures.notices = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
  await resetDatabase();
});

async function insertNotice(
  message: string,
  showFrom: string,
  showUntil: string,
): Promise<void> {
  await client.query(
    "insert into notices (message, show_from, show_until) values ($1, $2, $3)",
    [message, showFrom, showUntil],
  );
}

describe("TC-63 計画停止の告知 API-29", () => {
  const message =
    "10月18日（土）2:00〜4:00 は、メンテナンスのため利用できません。";

  // 時刻は日本時間（+09:00）で書く
  it.each([
    ["2026-10-11T01:59:00+09:00", []],
    ["2026-10-11T02:00:00+09:00", [message]],
    ["2026-10-18T03:59:00+09:00", [message]],
    ["2026-10-18T04:00:00+09:00", []],
  ])("TC-63 #1 %s に API-29 を呼ぶと %j", async (now, expected) => {
    await insertNotice(
      message,
      "2026-10-11T02:00:00+09:00",
      "2026-10-18T04:00:00+09:00",
    );

    expect(await getActiveNotices(new Date(now))).toEqual(expected);
  });

  it("TC-63 #2 期間が重なる告知 2 件は show_from の早い順に 2 件", async () => {
    await insertNotice(
      "あとから始まる告知",
      "2026-10-12T00:00:00+09:00",
      "2026-10-20T00:00:00+09:00",
    );
    await insertNotice(
      "先に始まる告知",
      "2026-10-10T00:00:00+09:00",
      "2026-10-19T00:00:00+09:00",
    );

    expect(
      await getActiveNotices(new Date("2026-10-15T00:00:00+09:00")),
    ).toEqual(["先に始まる告知", "あとから始まる告知"]);
  });

  it("TC-63 #3 DB が失敗すると [] を返し（画面は止めない）、T-15 に operation = API-29 の行が入る", async () => {
    failures.notices = true;

    expect(
      await getActiveNotices(new Date("2026-10-15T00:00:00+09:00")),
    ).toEqual([]);
    const { rows } = await client.query<{ operation: string; code: string }>(
      "select operation, code from error_events",
    );
    expect(rows).toEqual([{ operation: "API-29", code: "E-INTERNAL" }]);
  });
});
