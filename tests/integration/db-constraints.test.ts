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

describe("TC-67 データベースの制約: T-07 books / T-08 book_versions / T-09 pages / T-10 page_images", () => {
  async function propertyId(): Promise<string> {
    const { rows } = await client.query<{ id: string }>(
      `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel)
       values ('デモ', '防災', '03-1234-5678', '管理', '03-1234-5679') returning id`,
    );
    return rows[0].id;
  }

  async function bookId(pid: string, name = "設備利用ガイド"): Promise<string> {
    const { rows } = await client.query<{ id: string }>(
      "insert into books (property_id, name) values ($1, $2) returning id",
      [pid, name],
    );
    return rows[0].id;
  }

  async function versionId(
    bid: string,
    overrides: Record<string, unknown> = {},
  ): Promise<string> {
    const row = {
      book_id: bid,
      file_name: "guide.pdf",
      file_size: 1000,
      page_count: 4,
      ...overrides,
    };
    const cols = Object.keys(row);
    const { rows } = await client.query<{ id: string }>(
      `insert into book_versions (${cols.join(", ")}) values (${cols
        .map((_, i) => `$${i + 1}`)
        .join(", ")}) returning id`,
      Object.values(row),
    );
    return rows[0].id;
  }

  async function pageId(
    vid: string,
    overrides: Record<string, unknown> = {},
  ): Promise<string> {
    const row = { version_id: vid, page_number: 1, body: "本文", ...overrides };
    const cols = Object.keys(row);
    const { rows } = await client.query<{ id: string }>(
      `insert into pages (${cols.join(", ")}) values (${cols
        .map((_, i) => `$${i + 1}`)
        .join(", ")}) returning id`,
      Object.values(row),
    );
    return rows[0].id;
  }

  it("TC-67 T-07 同じ物件に同じ冊名は入らない（R-10-1）、別の物件なら入る", async () => {
    const a = await propertyId();
    const b = await propertyId();
    await bookId(a);
    await expect(bookId(a)).rejects.toThrow(/uq_books_property_name/);
    await expect(bookId(b)).resolves.toBeTypeOf("string");
  });

  it.each([
    [
      "status が一覧に無い",
      "insert into books (property_id, name, status) values ($1, '冊', 'done')",
    ],
    ["name が空", "insert into books (property_id, name) values ($1, '')"],
  ])("TC-67 T-07 %s なら入らない", async (_, sql) => {
    const pid = await propertyId();
    await expect(client.query(sql, [pid])).rejects.toThrow(/check constraint/);
  });

  it.each([
    ["status が一覧に無い", { status: "ready" }],
    [
      "processing なのに finished_at がある",
      { finished_at: "2026-10-10T00:00:00Z" },
    ],
    ["active なのに finished_at が無い", { status: "active" }],
    ["file_size が 0", { file_size: 0 }],
    ["file_size が 50MB を超える", { file_size: 52428801 }],
    ["page_count が 0", { page_count: 0 }],
    ["page_count が 151", { page_count: 151 }],
    ["file_name が空", { file_name: "" }],
  ])("TC-67 T-08 %s なら入らない", async (_, overrides) => {
    const bid = await bookId(await propertyId());
    await expect(versionId(bid, overrides)).rejects.toThrow(/check constraint/);
  });

  it("TC-67 T-08 file_size 50MB・page_count 150・active と finished_at の組は入る（境界）", async () => {
    const bid = await bookId(await propertyId());
    await expect(
      versionId(bid, {
        file_size: 52428800,
        page_count: 150,
        status: "active",
        finished_at: "2026-10-10T00:00:00Z",
      }),
    ).resolves.toBeTypeOf("string");
  });

  it("TC-67 T-09 同じ版に同じページ番号は入らない、page_number 0 と queries 21 個は入らない", async () => {
    const vid = await versionId(await bookId(await propertyId()));
    await pageId(vid);
    await expect(pageId(vid)).rejects.toThrow(/uq_pages_version_page/);
    await expect(pageId(vid, { page_number: 0 })).rejects.toThrow(
      /check constraint/,
    );
    await expect(
      pageId(vid, { page_number: 2, queries: Array(21).fill("語") }),
    ).rejects.toThrow(/check constraint/);
    await expect(
      pageId(vid, { page_number: 3, queries: Array(20).fill("語") }),
    ).resolves.toBeTypeOf("string");
  });

  it("TC-67 T-10 width が 1200 でなければ入らない、height 0 も入らない", async () => {
    const pid = await pageId(await versionId(await bookId(await propertyId())));
    const insert = (width: number, height: number) =>
      client.query(
        "insert into page_images (page_id, webp, width, height) values ($1, $2, $3, $4)",
        [pid, Buffer.from([1]), width, height],
      );
    await expect(insert(1199, 1600)).rejects.toThrow(/check constraint/);
    await expect(insert(1200, 0)).rejects.toThrow(/check constraint/);
    await expect(insert(1200, 1600)).resolves.toBeTruthy();
  });

  it("TC-67 外部キー: 冊を消すと版・ページ・画像が消える（CASCADE）", async () => {
    const bid = await bookId(await propertyId());
    const vid = await versionId(bid);
    const pid = await pageId(vid);
    await client.query(
      "insert into page_images (page_id, webp, width, height) values ($1, $2, 1200, 1600)",
      [pid, Buffer.from([1])],
    );

    await client.query("delete from books where id = $1", [bid]);

    for (const table of ["book_versions", "pages", "page_images"]) {
      const { rows } = await client.query(`select 1 from ${table}`);
      expect(rows, table).toHaveLength(0);
    }
  });

  it("TC-67 外部キー: 反映済みの版を消すと冊の active_version_id が空になる（SET NULL）", async () => {
    const bid = await bookId(await propertyId());
    const vid = await versionId(bid, {
      status: "active",
      finished_at: "2026-10-10T00:00:00Z",
    });
    await client.query(
      "update books set active_version_id = $2, status = 'ready' where id = $1",
      [bid, vid],
    );

    await client.query("delete from book_versions where id = $1", [vid]);

    const { rows } = await client.query<{ active_version_id: string | null }>(
      "select active_version_id from books where id = $1",
      [bid],
    );
    expect(rows[0].active_version_id).toBeNull();
  });

  it("TC-67 外部キー: 冊のある物件を消そうとすると RESTRICT で失敗する", async () => {
    const pid = await propertyId();
    await bookId(pid);
    await expect(
      client.query("delete from properties where id = $1", [pid]),
    ).rejects.toThrow(/foreign key/);
  });
});

describe("TC-67 データベースの制約: T-11 conversations / T-12 questions", () => {
  async function tenantConversation(): Promise<{
    conversationId: string;
    propertyId: string;
    tenantId: string;
  }> {
    const p = await client.query<{ id: string }>(
      `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel)
       values ('デモ', '防災', '03-1234-5678', '管理', '03-1234-5679') returning id`,
    );
    const t = await client.query<{ id: string }>(
      "insert into tenants (property_id, name, code_hmac) values ($1, 'テナント', $2) returning id",
      [p.rows[0].id, "9".repeat(64)],
    );
    const c = await client.query<{ id: string }>(
      "insert into conversations (kind, property_id, tenant_id) values ('tenant', $1, $2) returning id",
      [p.rows[0].id, t.rows[0].id],
    );
    return {
      conversationId: c.rows[0].id,
      propertyId: p.rows[0].id,
      tenantId: t.rows[0].id,
    };
  }

  it.each([
    [
      "tenant なのに tenant_id が無い",
      "insert into conversations (kind, property_id) values ('tenant', $1)",
    ],
    [
      "tenant なのに user_id もある",
      "insert into conversations (kind, property_id, tenant_id, user_id) values ('tenant', $1, $2, gen_random_uuid())",
    ],
    [
      "trial なのに user_id が無い",
      "insert into conversations (kind, property_id, tenant_id) values ('trial', $1, $2)",
    ],
    [
      "kind が一覧に無い",
      "insert into conversations (kind, property_id, tenant_id) values ('staff', $1, $2)",
    ],
  ])("TC-67 T-11 %s なら入らない（ck_conversations_actor）", async (_, sql) => {
    const { propertyId, tenantId } = await tenantConversation();
    const params = sql.includes("$2") ? [propertyId, tenantId] : [propertyId];
    await expect(client.query(sql, params)).rejects.toThrow(/check constraint/);
  });

  async function insertQuestion(
    conversationId: string,
    overrides: Record<string, unknown> = {},
  ): Promise<void> {
    const row = {
      conversation_id: conversationId,
      seq: 1,
      body: "質問",
      result: "no_evidence",
      elapsed_ms: 10,
      ...overrides,
    };
    const cols = Object.keys(row);
    await client.query(
      `insert into questions (${cols.join(", ")}) values (${cols
        .map((_, i) => `$${i + 1}`)
        .join(", ")})`,
      Object.values(row),
    );
  }

  it.each([
    ["body が空", { body: "" }],
    ["body が 501 文字", { body: "あ".repeat(501) }],
    ["result が一覧に無い", { result: "unknown" }],
    ["answered なのに answer が無い", { result: "answered" }],
    ["no_evidence なのに answer がある", { answer: "回答" }],
    [
      "unresolved_at が answered 以外に付く",
      { unresolved_at: "2026-10-10T00:00:00Z" },
    ],
    [
      "handoff_id が answered（解決しなかったでない）に付く",
      {
        result: "answered",
        answer: "回答",
        handoff_id: "00000000-0000-0000-0000-000000000001",
      },
    ],
    ["seq が 0", { seq: 0 }],
    ["elapsed_ms が負", { elapsed_ms: -1 }],
    ["sources が配列でない", { sources: JSON.stringify({ page: 1 }) }],
  ])("TC-67 T-12 %s なら入らない", async (_, overrides) => {
    const { conversationId } = await tenantConversation();
    await expect(insertQuestion(conversationId, overrides)).rejects.toThrow(
      /check constraint/,
    );
  });

  it("TC-67 T-12 同じやりとりに同じ seq は入らない。body 500 文字、解決しなかった回答への handoff_id は入る（境界）", async () => {
    const { conversationId, propertyId, tenantId } = await tenantConversation();
    // handoff_id は T-13 を指す（012 で外部キーを足した）ので、本物の引き継ぎを作って使う
    const handoff = await client.query<{ id: string }>(
      `insert into handoffs (conversation_id, tenant_id, property_id, callback, contact_name, contact_tel)
       values ($1, $2, $3, 'tel', '山本', '03-1234-5678') returning id`,
      [conversationId, tenantId, propertyId],
    );
    await insertQuestion(conversationId, { body: "あ".repeat(500) });
    await expect(insertQuestion(conversationId)).rejects.toThrow(
      /uq_questions_conversation_seq/,
    );
    await insertQuestion(conversationId, {
      seq: 2,
      result: "answered",
      answer: "回答",
      unresolved_at: "2026-10-10T00:00:00Z",
      handoff_id: handoff.rows[0].id,
    });
  });

  it("TC-67 外部キー: やりとりを消すと質問も消える（CASCADE）", async () => {
    const { conversationId } = await tenantConversation();
    await insertQuestion(conversationId);
    await client.query("delete from conversations where id = $1", [
      conversationId,
    ]);
    const { rows } = await client.query("select 1 from questions");
    expect(rows).toHaveLength(0);
  });
});

describe("TC-67 データベースの制約: T-03 users / T-04 staff_sessions", () => {
  const hash = "$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA";

  async function insertUser(
    email: string,
    roles: { inquiry: boolean; maintainer: boolean } = {
      inquiry: true,
      maintainer: false,
    },
  ): Promise<string> {
    const { rows } = await client.query<{ id: string }>(
      `insert into users (email, name, password_hash, is_inquiry, is_maintainer)
       values ($1, '職員', $2, $3, $4) returning id`,
      [email, hash, roles.inquiry, roles.maintainer],
    );
    return rows[0].id;
  }

  async function countUsers(): Promise<number> {
    const { rows } = await client.query<{ n: string }>(
      "select count(*) as n from users",
    );
    return Number(rows[0].n);
  }

  it("TC-67 T-03 大文字と小文字だけが違うメールアドレスは入らない（R-12-1）", async () => {
    await insertUser("sato@example.com");

    await expect(insertUser("Sato@Example.com")).rejects.toThrow(
      /uq_users_email/,
    );
    expect(await countUsers()).toBe(1);
  });

  it("TC-67 T-03 権限を 1 つも持たない職員は入らない（ck_users_has_role）", async () => {
    await expect(
      insertUser("sato@example.com", { inquiry: false, maintainer: false }),
    ).rejects.toThrow(/ck_users_has_role/);
    expect(await countUsers()).toBe(0);
  });

  it("TC-67 T-03 login_fail_count が負、status が一覧に無い値、name が空・51 文字なら入らない", async () => {
    const id = await insertUser("sato@example.com");

    await expect(
      client.query("update users set login_fail_count = -1 where id = $1", [
        id,
      ]),
    ).rejects.toThrow(/check constraint/);
    await expect(
      client.query("update users set status = 'deleted' where id = $1", [id]),
    ).rejects.toThrow(/check constraint/);
    await expect(
      client.query("update users set name = '' where id = $1", [id]),
    ).rejects.toThrow(/check constraint/);
    await expect(
      client.query("update users set name = $2 where id = $1", [
        id,
        "あ".repeat(51),
      ]),
    ).rejects.toThrow(/check constraint/);
  });

  it("TC-67 T-03 両方の権限、name 50 文字、inactive は入る（境界）。既定値は active・誤り 0 回・秘密鍵なし", async () => {
    const id = await insertUser("both@example.com", {
      inquiry: true,
      maintainer: true,
    });
    await client.query(
      "update users set name = $2, status = 'inactive' where id = $1",
      [id, "あ".repeat(50)],
    );
    const fresh = await insertUser("sato@example.com");

    const { rows } = await client.query(
      "select status, login_fail_count, login_locked_until, totp_secret_enc from users where id = $1",
      [fresh],
    );
    expect(rows[0]).toEqual({
      status: "active",
      login_fail_count: 0,
      login_locked_until: null,
      totp_secret_enc: null,
    });
  });

  it("TC-67 T-04 stage が一覧に無い値、active なのに authenticated_at が空、pending_mfa なのに authenticated_at ありは入らない", async () => {
    const userId = await insertUser("sato@example.com");

    await expect(
      client.query(
        "insert into staff_sessions (token_hash, user_id, stage) values ('a', $1, 'locked')",
        [userId],
      ),
    ).rejects.toThrow(/check constraint/);
    await expect(
      client.query(
        "insert into staff_sessions (token_hash, user_id, stage) values ('b', $1, 'active')",
        [userId],
      ),
    ).rejects.toThrow(/check constraint/);
    await expect(
      client.query(
        "insert into staff_sessions (token_hash, user_id, stage, authenticated_at) values ('c', $1, 'pending_mfa', now())",
        [userId],
      ),
    ).rejects.toThrow(/check constraint/);
  });

  it("TC-67 T-04 pending_totp_secret_enc は pending_mfa にだけ入り、token_hash は重複できない", async () => {
    const userId = await insertUser("sato@example.com");

    await expect(
      client.query(
        `insert into staff_sessions (token_hash, user_id, stage, authenticated_at, pending_totp_secret_enc)
         values ('a', $1, 'active', now(), 'enc')`,
        [userId],
      ),
    ).rejects.toThrow(/check constraint/);
    await client.query(
      "insert into staff_sessions (token_hash, user_id, pending_totp_secret_enc) values ('b', $1, 'enc')",
      [userId],
    );
    await client.query(
      "insert into staff_sessions (token_hash, user_id, stage, authenticated_at) values ('c', $1, 'active', now())",
      [userId],
    );
    await expect(
      client.query(
        "insert into staff_sessions (token_hash, user_id) values ('b', $1)",
        [userId],
      ),
    ).rejects.toThrow(/duplicate key/);

    const { rows } = await client.query<{ stage: string }>(
      "select stage from staff_sessions where token_hash = 'b'",
    );
    expect(rows[0].stage).toBe("pending_mfa");
  });

  it("TC-67 T-04 存在しない職員には入らない（外部キー）", async () => {
    await expect(
      client.query(
        "insert into staff_sessions (token_hash, user_id) values ('a', gen_random_uuid())",
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it("TC-67 外部キー: T-11.user_id は存在する職員だけ。試し質問のやりとりがある職員は消せない（RESTRICT）", async () => {
    const p = await client.query<{ id: string }>(
      `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel)
       values ('物件A', '防災', '03-1234-5678', '管理', '03-1234-5679') returning id`,
    );
    await expect(
      client.query(
        "insert into conversations (kind, property_id, user_id) values ('trial', $1, gen_random_uuid())",
        [p.rows[0].id],
      ),
    ).rejects.toThrow(/foreign key/);

    const userId = await insertUser("sato@example.com", {
      inquiry: false,
      maintainer: true,
    });
    await client.query(
      "insert into conversations (kind, property_id, user_id) values ('trial', $1, $2)",
      [p.rows[0].id, userId],
    );
    await expect(
      client.query("delete from users where id = $1", [userId]),
    ).rejects.toThrow(/foreign key/);
  });
});

describe("TC-67 データベースの制約: T-13 handoffs", () => {
  async function conversation(): Promise<{
    id: string;
    tenantId: string;
    propertyId: string;
  }> {
    const p = await client.query<{ id: string }>(
      `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel)
       values ('物件A', '防災', '03-1234-5678', '管理', '03-1234-5679') returning id`,
    );
    const t = await client.query<{ id: string }>(
      "insert into tenants (property_id, name, code_hmac) values ($1, 'テナント', md5(random()::text)) returning id",
      [p.rows[0].id],
    );
    const c = await client.query<{ id: string }>(
      "insert into conversations (kind, property_id, tenant_id) values ('tenant', $1, $2) returning id",
      [p.rows[0].id, t.rows[0].id],
    );
    return {
      id: c.rows[0].id,
      tenantId: t.rows[0].id,
      propertyId: p.rows[0].id,
    };
  }

  type Contact = {
    callback?: string;
    name?: string | null;
    dept?: string | null;
    tel?: string | null;
    email?: string | null;
    purgedAt?: string | null;
  };

  async function insertHandoff(
    c: { id: string; tenantId: string; propertyId: string },
    contact: Contact = {},
  ): Promise<string> {
    const { rows } = await client.query<{ id: string }>(
      `insert into handoffs (conversation_id, tenant_id, property_id, callback, contact_name,
                             contact_dept, contact_tel, contact_email, contact_purged_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
      [
        c.id,
        c.tenantId,
        c.propertyId,
        contact.callback ?? "tel",
        contact.name === undefined ? "山本" : contact.name,
        contact.dept ?? null,
        contact.tel === undefined ? "03-1234-5678" : contact.tel,
        contact.email ?? null,
        contact.purgedAt ?? null,
      ],
    );
    return rows[0].id;
  }

  it("TC-67 T-13 1 つのやりとりの引き継ぎは 1 回だけ（uq_handoffs_conversation）", async () => {
    const c = await conversation();
    await insertHandoff(c);

    await expect(insertHandoff(c)).rejects.toThrow(/uq_handoffs_conversation/);
  });

  it("TC-67 T-13 callback が一覧に無い値、電話が数字 9 桁・英字入り、メールが 255 文字、名前・部署が 51 文字なら入らない", async () => {
    const cases: Contact[] = [
      { callback: "fax" },
      { tel: "03-1234-567" },
      { tel: "03-1234-ABCD" },
      { callback: "mail", tel: null, email: `${"a".repeat(243)}@example.com` },
      { name: "あ".repeat(51) },
      { dept: "あ".repeat(51) },
    ];
    for (const contact of cases) {
      const c = await conversation();
      await expect(insertHandoff(c, contact)).rejects.toThrow(
        /check constraint/,
      );
    }
  });

  it("TC-67 T-13 連絡先があるあいだは、氏名・電話かメール・折り返しの方法に合う連絡先が要る（ck_handoffs_contact）", async () => {
    const cases: Contact[] = [
      { name: null },
      { tel: null, email: null },
      { callback: "tel", tel: null, email: "a@example.com" },
      { callback: "mail", tel: "03-1234-5678", email: null },
    ];
    for (const contact of cases) {
      const c = await conversation();
      await expect(insertHandoff(c, contact)).rejects.toThrow(
        /ck_handoffs_contact/,
      );
    }
  });

  it("TC-67 T-13 連絡先を消したあとは 4 列とも空（ck_handoffs_purged）", async () => {
    const c = await conversation();
    await expect(
      insertHandoff(c, { purgedAt: "2027-10-09T00:00:00Z" }),
    ).rejects.toThrow(/ck_handoffs_purged/);

    const id = await insertHandoff(c, {
      name: null,
      tel: null,
      purgedAt: "2027-10-09T00:00:00Z",
    });
    expect(id).toEqual(expect.any(String));
  });

  it("TC-67 T-13 電話 10 桁・11 桁、メールだけで折り返しはメール、部署 50 文字は入る（境界）", async () => {
    for (const contact of [
      { tel: "0312345678" },
      { tel: "090-1234-5678", dept: "あ".repeat(50) },
      { callback: "mail", tel: null, email: "yamamoto@example.com" },
    ] satisfies Contact[]) {
      const c = await conversation();
      expect(await insertHandoff(c, contact)).toEqual(expect.any(String));
    }
  });

  it("TC-67 外部キー: 引き継ぎを消すと質問の handoff_id が空になり（SET NULL）、やりとりを消すと引き継ぎも消える（CASCADE）", async () => {
    const c = await conversation();
    const id = await insertHandoff(c);
    await client.query(
      "insert into questions (conversation_id, seq, body, result, elapsed_ms, handoff_id) values ($1, 1, '質問', 'no_evidence', 10, $2)",
      [c.id, id],
    );

    await client.query("delete from handoffs where id = $1", [id]);
    const q = await client.query<{ handoff_id: string | null }>(
      "select handoff_id from questions",
    );
    expect(q.rows[0].handoff_id).toBeNull();

    const again = await insertHandoff(c);
    await client.query("delete from conversations where id = $1", [c.id]);
    const h = await client.query("select id from handoffs where id = $1", [
      again,
    ]);
    expect(h.rows).toHaveLength(0);
  });

  it("TC-67 外部キー: 存在しない引き継ぎを質問の handoff_id に入れられない", async () => {
    const c = await conversation();

    await expect(
      client.query(
        "insert into questions (conversation_id, seq, body, result, elapsed_ms, handoff_id) values ($1, 1, '質問', 'no_evidence', 10, gen_random_uuid())",
        [c.id],
      ),
    ).rejects.toThrow(/foreign key/);
  });
});
