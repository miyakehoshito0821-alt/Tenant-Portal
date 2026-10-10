import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Client } from "pg";

import { seed } from "../../scripts/lib/seed";

import { connectTestDatabase, resetDatabase } from "./setup";

// D-2・D-3: 本文と言い換え・キーワードを PGroonga で全文検索する（ANS-06 の土台）
let client: Client;

beforeAll(async () => {
  client = await connectTestDatabase();
});

afterAll(async () => {
  await client.end();
});

beforeEach(async () => {
  await resetDatabase();
  await seed(client, { hmacKey: "k".repeat(48) });
});

async function search(propertyName: string, query: string) {
  const { rows } = await client.query<{ page_number: number; body: string }>(
    `select p.page_number, p.body
     from pages p
     join books b on b.active_version_id = p.version_id
     join properties pr on pr.id = b.property_id
     where pr.name = $1 and (array[p.body] || p.queries) &@~ $2
     order by p.page_number`,
    [propertyName, query],
  );
  return rows;
}

async function propertyNames(): Promise<string[]> {
  const { rows } = await client.query<{ name: string }>(
    "select name from properties order by name",
  );
  return rows.map((r) => r.name);
}

describe("PGroonga のページ検索（検証用 DB のデモのページ）", () => {
  it("本文の語（駐輪場）でそのページが返る", async () => {
    const [name] = await propertyNames();
    const rows = await search(name, "駐輪場");
    expect(rows.map((r) => r.page_number)).toEqual([2]);
  });

  it("言い換えの語（エアコン）で、本文が「空調」のページが返る（D-2）", async () => {
    const [name] = await propertyNames();
    const rows = await search(name, "エアコン");
    expect(rows.map((r) => r.page_number)).toEqual([1]);
    expect(rows[0].body).not.toContain("エアコン");
  });

  it("OR でつないだキーワードはどちらかに当たるページを返す", async () => {
    const [name] = await propertyNames();
    const rows = await search(name, "鍵 OR 分電盤");
    expect(rows.map((r) => r.page_number)).toEqual([3, 4]);
  });

  it("物件で絞ると、他の物件のページは入らない（R-01-6）", async () => {
    const names = await propertyNames();
    const rows = await search(names[0], "空調");
    expect(rows).toHaveLength(1);
    const others = await Promise.all(
      names.slice(1).map((n) => search(n, "空調")),
    );
    expect(others.flat().map((r) => r.body)).not.toContain(rows[0].body);
  });

  it("どのページにも無い語では 0 件", async () => {
    const [name] = await propertyNames();
    expect(await search(name, "プール")).toEqual([]);
  });
});
