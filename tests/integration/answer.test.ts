import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Client } from "pg";

import { searchPages } from "@/domain/services/answering/search";

import { connectTestDatabase, resetDatabase } from "./setup";

// API-03 の結合テスト。このファイルの検索の部分は ANS-06（タスク 12）、API-03 の残りはタスク 13 で足す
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

// 冊を 1 冊作り、版ごとにページを入れる。active の版を冊の反映済みの版にする
async function insertBook(
  propertyId: string,
  name: string,
  versions: {
    status: "active" | "processing";
    pages: { n: number; body: string; queries?: string[] }[];
  }[],
): Promise<{ bookId: string; versionIds: string[] }> {
  const book = await client.query<{ id: string }>(
    "insert into books (property_id, name, status) values ($1, $2, 'ready') returning id",
    [propertyId, name],
  );
  const bookId = book.rows[0].id;
  const versionIds: string[] = [];
  for (const v of versions) {
    const version = await client.query<{ id: string }>(
      `insert into book_versions (book_id, status, file_name, file_size, page_count, finished_at)
       values ($1, $2, 'a.pdf', 1000, $3, case when $2 = 'active' then now() else null end) returning id`,
      [bookId, v.status, Math.max(1, v.pages.length)],
    );
    const versionId = version.rows[0].id;
    versionIds.push(versionId);
    for (const p of v.pages) {
      await client.query(
        "insert into pages (version_id, page_number, body, queries) values ($1, $2, $3, $4)",
        [versionId, p.n, p.body, p.queries ?? []],
      );
    }
    if (v.status === "active") {
      await client.query(
        "update books set active_version_id = $2 where id = $1",
        [bookId, versionId],
      );
    }
  }
  return { bookId, versionIds };
}

describe("ANS-06 根拠ページの検索（R-01-6, R-02-1, R-02-5, D-9）", () => {
  it("入居物件の反映済みの版のページだけを返し、別の物件のページは返さない", async () => {
    const a = await insertProperty("物件A");
    const b = await insertProperty("物件B");
    const bookA = await insertBook(a, "設備利用ガイド", [
      {
        status: "active",
        pages: [{ n: 12, body: "空調の延長は前日までに申し込む。" }],
      },
    ]);
    await insertBook(b, "館内ルール", [
      {
        status: "active",
        pages: [{ n: 3, body: "空調の延長は当日でもよい。駐輪場は北側。" }],
      },
    ]);

    const pages = await searchPages({
      propertyId: a,
      keywords: ["空調 延長", "駐輪場"],
    });

    expect(pages).toEqual([
      {
        bookId: bookA.bookId,
        bookName: "設備利用ガイド",
        versionId: bookA.versionIds[0],
        page: 12,
        body: "空調の延長は前日までに申し込む。",
      },
    ]);
  });

  it("差し替え中は前の版（反映済み）だけを返し、取り込み中の版は返さない（R-02-5）", async () => {
    const a = await insertProperty("物件A");
    const book = await insertBook(a, "設備利用ガイド", [
      { status: "active", pages: [{ n: 1, body: "旧版: 駐輪場は北側。" }] },
      { status: "processing", pages: [{ n: 1, body: "新版: 駐輪場は南側。" }] },
    ]);

    const pages = await searchPages({ propertyId: a, keywords: ["駐輪場"] });

    expect(pages.map((p) => [p.versionId, p.body])).toEqual([
      [book.versionIds[0], "旧版: 駐輪場は北側。"],
    ]);
  });

  it("無効な物件のページは返さない", async () => {
    const a = await insertProperty("物件A", "inactive");
    await insertBook(a, "設備利用ガイド", [
      { status: "active", pages: [{ n: 1, body: "駐輪場は北側。" }] },
    ]);

    expect(await searchPages({ propertyId: a, keywords: ["駐輪場"] })).toEqual(
      [],
    );
  });

  it("言い換え・キーワードでも当たる。上位 8 ページまで", async () => {
    const a = await insertProperty("物件A");
    await insertBook(a, "設備利用ガイド", [
      {
        status: "active",
        pages: Array.from({ length: 10 }, (_, i) => ({
          n: i + 1,
          body: `ページ${i + 1}の本文`,
          queries: ["エアコン"],
        })),
      },
    ]);

    const pages = await searchPages({ propertyId: a, keywords: ["エアコン"] });

    expect(pages).toHaveLength(8);
  });

  it("検索語に検索文の記号が入っていても失敗せず、当たらなければ 0 件。検索語が空なら 0 件", async () => {
    const a = await insertProperty("物件A");
    await insertBook(a, "設備利用ガイド", [
      { status: "active", pages: [{ n: 1, body: "駐輪場は北側。" }] },
    ]);

    expect(
      await searchPages({ propertyId: a, keywords: ['(駐輪場"', "OR -"] }),
    ).toEqual(expect.any(Array));
    expect(await searchPages({ propertyId: a, keywords: ["プール"] })).toEqual(
      [],
    );
    expect(await searchPages({ propertyId: a, keywords: [] })).toEqual([]);
  });

  it("公開キーの役割（anon）からは検索の関数を呼べない", async () => {
    await client.query("begin");
    try {
      await client.query("set local role anon");
      await expect(
        client.query(
          "select * from public.search_pages('00000000-0000-0000-0000-000000000000', array['a'], 8)",
        ),
      ).rejects.toThrow(/permission denied/);
    } finally {
      await client.query("rollback");
    }
  });
});
