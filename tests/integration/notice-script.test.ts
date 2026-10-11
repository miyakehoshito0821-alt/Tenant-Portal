import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Client } from "pg";

import { getActiveNotices } from "@/domain/services/notices";

import { runNotice } from "../../scripts/lib/notice";

import { connectTestDatabase, resetDatabase } from "./setup";

// TC-99 計画停止の告知の登録（API・IPO 契約書の運用者のスクリプト scripts/notice.ts、N-02、T-14）。
// 時計を固定し、npm run notice -- <操作> と同じ引数で、検証用 DB に対して流す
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

// 日本時間の "YYYY-MM-DD HH:MM" → Date
const jst = (text: string) => new Date(`${text.replace(" ", "T")}:00+09:00`);

async function run(
  argv: string[],
  now: string,
): Promise<{ code: number; out: string }> {
  const lines: string[] = [];
  const code = await runNotice(argv, {
    now: jst(now),
    print: (line) => lines.push(line),
    connect: async () => client,
  });
  return { code, out: lines.join("\n") };
}

type Row = {
  id: string;
  message: string;
  show_from: Date;
  show_until: Date;
};

async function rows(): Promise<Row[]> {
  const { rows } = await client.query<Row>(
    "select id, message, show_from, show_until from notices order by show_from",
  );
  return rows;
}

async function add(start: string, end: string, now = "2026-10-10 10:00") {
  return run(["add", "--start", start, "--end", end], now);
}

describe("TC-99 計画停止の告知の登録", () => {
  it("TC-99 #1 add で 1 行入る。show_from は開始の 7 日前、show_until は終了、告知文は自動で作る。表示の期間のあいだ API-29 が返す", async () => {
    const result = await add("2026-10-18 02:00", "2026-10-18 04:00");

    expect(result.code).toBe(0);
    const message =
      "10月18日（日）2:00〜4:00 は、メンテナンスのため利用できません。";
    expect(
      (await rows()).map((r) => [r.message, r.show_from, r.show_until]),
    ).toEqual([[message, jst("2026-10-11 02:00"), jst("2026-10-18 04:00")]]);
    expect(result.out).toContain(message);
    expect(await getActiveNotices(jst("2026-10-11 01:59"))).toEqual([]);
    expect(await getActiveNotices(jst("2026-10-11 02:00"))).toEqual([message]);
    expect(await getActiveNotices(jst("2026-10-18 04:00"))).toEqual([]);
  });

  it("TC-99 #2 --message は 200 字なら入り、201 字なら止まる", async () => {
    const ok = await run(
      [
        "add",
        "--start",
        "2026-10-18 02:00",
        "--end",
        "2026-10-18 03:00",
        "--message",
        "あ".repeat(200),
      ],
      "2026-10-10 10:00",
    );
    const tooLong = await run(
      [
        "add",
        "--start",
        "2026-11-15 02:00",
        "--end",
        "2026-11-15 03:00",
        "--message",
        "あ".repeat(201),
      ],
      "2026-10-10 10:00",
    );

    expect(ok.code).toBe(0);
    expect(tooLong.code).toBe(1);
    expect((await rows()).map((r) => r.message)).toEqual(["あ".repeat(200)]);
  });

  it("TC-99 #3 2:00〜5:00 に収まらない・日をまたぐ・2 時間を超える・終了が開始以前は止まる。ちょうど 2 時間（3:00〜5:00）は入る", async () => {
    const results = [
      await add("2026-10-18 01:59", "2026-10-18 03:00"),
      await add("2026-10-18 03:30", "2026-10-18 05:01"),
      await add("2026-10-18 04:00", "2026-10-19 02:00"),
      await add("2026-10-18 02:00", "2026-10-18 04:01"),
      await add("2026-10-18 03:00", "2026-10-18 03:00"),
      await add("2026-10-18 03:00", "2026-10-18 02:00"),
    ];
    expect(results.map((r) => r.code)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(await rows()).toEqual([]);

    const exact = await add("2026-10-18 03:00", "2026-10-18 05:00");

    expect(exact.code).toBe(0);
    expect(await rows()).toHaveLength(1);
  });

  it("TC-99 #4 開始まで 7 日に 1 分足りなければ止まり、ちょうど 7 日なら入る", async () => {
    const short = await add(
      "2026-10-18 02:00",
      "2026-10-18 03:00",
      "2026-10-11 02:01",
    );
    const exact = await add(
      "2026-10-18 02:00",
      "2026-10-18 03:00",
      "2026-10-11 02:00",
    );

    expect(short.code).toBe(1);
    expect(short.out).toContain("7 日");
    expect(exact.code).toBe(0);
  });

  it("TC-99 #5 同じ月にほかの停止があれば止まる（月 1 回まで）。別の月は入る", async () => {
    await add("2026-10-18 02:00", "2026-10-18 03:00");

    const sameMonth = await add("2026-10-25 02:00", "2026-10-25 03:00");
    const nextMonth = await add("2026-11-15 02:00", "2026-11-15 03:00");

    expect(sameMonth.code).toBe(1);
    expect(nextMonth.code).toBe(0);
    expect(await rows()).toHaveLength(2);
  });

  it("TC-99 #6 list は表示中とこれからの告知を show_from の早い順に、ID・停止の期間・表示の期間・告知文で出す。終わった告知は出さない", async () => {
    await add("2026-10-18 02:00", "2026-10-18 03:00", "2026-10-01 10:00");
    await add("2026-11-15 02:00", "2026-11-15 04:00", "2026-10-01 10:00");
    await add("2026-09-30 02:00", "2026-09-30 03:00", "2026-09-01 10:00");
    const [, a, b] = await rows();

    const listed = await run(["list"], "2026-10-12 10:00");

    expect(listed.code).toBe(0);
    expect(listed.out).toBe(
      [
        `${a.id}  停止 2026-10-18 02:00〜03:00  表示 2026-10-11 02:00〜2026-10-18 03:00  10月18日（日）2:00〜3:00 は、メンテナンスのため利用できません。`,
        `${b.id}  停止 2026-11-15 02:00〜04:00  表示 2026-11-08 02:00〜2026-11-15 04:00  11月15日（日）2:00〜4:00 は、メンテナンスのため利用できません。`,
      ].join("\n"),
    );
  });

  it("TC-99 #7 cancel は行を残して表示を止める（show_until = 今、これからの告知は show_from = 今の 1 秒前）。取り消した月には、また登録できる", async () => {
    await add("2026-10-18 02:00", "2026-10-18 03:00", "2026-10-01 10:00");
    await add("2026-11-15 02:00", "2026-11-15 03:00", "2026-10-01 10:00");
    const [a, b] = await rows();
    const now = "2026-10-12 10:00";

    const cancelA = await run(["cancel", a.id], now);
    const cancelB = await run(["cancel", b.id], now);

    expect([cancelA.code, cancelB.code]).toEqual([0, 0]);
    const after = await rows();
    expect(after).toHaveLength(2);
    const byId = new Map(after.map((r) => [r.id, r]));
    expect(byId.get(a.id)?.show_until).toEqual(jst(now));
    expect(byId.get(a.id)?.show_from).toEqual(a.show_from);
    expect(byId.get(b.id)?.show_until).toEqual(jst(now));
    expect(byId.get(b.id)?.show_from).toEqual(
      new Date(jst(now).getTime() - 1000),
    );
    expect(await getActiveNotices(jst(now))).toEqual([]);
    const again = await add("2026-10-25 02:00", "2026-10-25 03:00", now);
    expect(again.code).toBe(0);
  });

  it("TC-99 #8 終わった告知・取り消し済み・無い ID・UUID の形でない ID の cancel は止まり、T-14 は変わらない", async () => {
    await add("2026-10-18 02:00", "2026-10-18 03:00", "2026-10-01 10:00");
    const [a] = await rows();
    const before = await rows();

    const results = [
      await run(["cancel", a.id], "2026-10-19 10:00"),
      await run(
        ["cancel", "00000000-0000-4000-8000-000000000000"],
        "2026-10-12 10:00",
      ),
      await run(["cancel", "abc"], "2026-10-12 10:00"),
      await run(["cancel"], "2026-10-12 10:00"),
    ];

    expect(results.map((r) => r.code)).toEqual([1, 1, 1, 1]);
    expect(await rows()).toEqual(before);
  });

  it("TC-99 #9 SUPABASE_DB_URL の無い --env・日時の形が違う・--start が無い・知らない操作は理由を出して 1 で止まり、T-14 は変わらない", async () => {
    const dir = mkdtempSync(join(tmpdir(), "notice-"));
    const empty = join(dir, "empty.env");
    writeFileSync(empty, "OTHER=1\n");
    const lines: string[] = [];

    const noUrl = await runNotice(["list", "--env", empty], {
      now: jst("2026-10-10 10:00"),
      print: (line) => lines.push(line),
    });
    const results = [
      await run(
        ["add", "--start", "2026/10/18 02:00", "--end", "2026-10-18 03:00"],
        "2026-10-10 10:00",
      ),
      await run(
        ["add", "--start", "2026-10-32 02:00", "--end", "2026-10-32 03:00"],
        "2026-10-10 10:00",
      ),
      await run(["add", "--end", "2026-10-18 03:00"], "2026-10-10 10:00"),
      await run(["remove"], "2026-10-10 10:00"),
      await run([], "2026-10-10 10:00"),
    ];

    expect(noUrl).toBe(1);
    expect(lines.join("\n")).toContain("SUPABASE_DB_URL");
    expect(results.map((r) => r.code)).toEqual([1, 1, 1, 1, 1]);
    expect(results.every((r) => r.out.length > 0)).toBe(true);
    expect(await rows()).toEqual([]);
  });
});
