import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Client } from "pg";

import { verifyPassword } from "@/domain/crypto/password";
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
    const { codes: issued } = await seed(client, { hmacKey: key });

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

  it("物件ごとに反映済みの冊を 1 冊、ページ 4 枚と幅 1,200px の WebP を入れる", async () => {
    await seed(client, { hmacKey: key });

    const books = await client.query<{ status: string; active: boolean }>(
      `select b.status, v.status = 'active' and v.finished_at is not null as active
       from books b join book_versions v on v.id = b.active_version_id`,
    );
    expect(books.rows).toHaveLength(3);
    expect(books.rows.every((r) => r.status === "ready" && r.active)).toBe(
      true,
    );
    const pages = await client.query<{
      queries: string[];
      width: number;
      head: string;
    }>(
      `select p.queries, i.width, encode(substring(i.webp from 1 for 12), 'escape') as head
       from pages p join page_images i on i.page_id = p.id`,
    );
    expect(pages.rows).toHaveLength(12);
    for (const row of pages.rows) {
      expect(row.width).toBe(1200);
      expect(row.queries.length).toBeGreaterThan(0);
      // WebP のファイルは RIFF....WEBP で始まる
      expect(row.head.startsWith("RIFF")).toBe(true);
      expect(row.head.endsWith("WEBP")).toBe(true);
    }
  });

  it("2 回流しても失敗せず、入れ直したぶんだけが残る（子から消して親から入れる）", async () => {
    await seed(client, { hmacKey: key });
    await seed(client, { hmacKey: key });

    const properties = await client.query("select id from properties");
    expect(properties.rows).toHaveLength(3);
  });

  it("デモの職員を権限 3 通り（問い合わせ担当 / マニュアル保守担当 / 両方）で入れ、作ったパスワードを返す（DB にはハッシュだけ、認証アプリは未登録）", async () => {
    const { staff } = await seed(client, { hmacKey: key });

    const { rows } = await client.query<{
      email: string;
      password_hash: string;
      totp_secret_enc: string | null;
      is_inquiry: boolean;
      is_maintainer: boolean;
    }>(
      "select email, password_hash, totp_secret_enc, is_inquiry, is_maintainer from users",
    );
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => [r.is_inquiry, r.is_maintainer]).sort()).toEqual([
      [false, true],
      [true, false],
      [true, true],
    ]);
    expect(staff).toHaveLength(3);
    for (const s of staff) {
      const row = rows.find((r) => r.email === s.email);
      expect(row?.totp_secret_enc).toBeNull();
      expect(await verifyPassword(row?.password_hash ?? "", s.password)).toBe(
        true,
      );
    }
  });

  it("画面でやりとり（テナントの質問・職員の試し質問）とログインがあったあとでも、流し直せる", async () => {
    await seed(client, { hmacKey: key });
    const tenant = await client.query<{ id: string; property_id: string }>(
      "select id, property_id from tenants limit 1",
    );
    const user = await client.query<{ id: string }>(
      "select id from users limit 1",
    );
    const { property_id: propertyId, id: tenantId } = tenant.rows[0];
    const conversation = await client.query<{ id: string }>(
      "insert into conversations (kind, property_id, tenant_id) values ('tenant', $1, $2) returning id",
      [propertyId, tenantId],
    );
    await client.query(
      "insert into questions (conversation_id, seq, body, result, elapsed_ms) values ($1, 1, '質問', 'no_evidence', 10)",
      [conversation.rows[0].id],
    );
    await client.query(
      "insert into conversations (kind, property_id, user_id) values ('trial', $1, $2)",
      [propertyId, user.rows[0].id],
    );
    await client.query(
      "insert into staff_sessions (token_hash, user_id) values ('t', $1)",
      [user.rows[0].id],
    );

    await seed(client, { hmacKey: key });

    const counts = await client.query<{ c: string; u: string; s: string }>(
      `select (select count(*) from conversations) as c, (select count(*) from users) as u,
              (select count(*) from staff_sessions) as s`,
    );
    expect(counts.rows[0]).toEqual({ c: "0", u: "3", s: "0" });
  });
});
