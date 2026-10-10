import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { faker } from "@faker-js/faker/locale/ja";
import type { Client } from "pg";

import { generatePassword, hashPassword } from "@/domain/crypto/password";
import {
  formatTenantCode,
  generateTenantCode,
  hashTenantCode,
} from "@/domain/tenant-code";

import { DEMO_BOOK_NAME, demoPages } from "./demo-manual";

// 開発用の日本語のダミーデータ（データモデル設計書 §5、要求定義書 §6 実装上の注意: faker は ja、
// 消すのは子テーブルから、入れるのは親テーブルから）。デモの物件は 3 件まで（インフラ・実行環境設計書 §0）

const PROPERTY_COUNT = 3;
const TENANTS_PER_PROPERTY = 3;
// 毎回同じ名前になるよう乱数の種を固定する（テナントコードは暗号論的乱数で毎回変わる）
const FAKER_SEED = 20261010;
// デモのページ画像は scripts/make-demo-page-images.ts が作った 1200×1600 の WebP（D-4）
const IMAGE_WIDTH = 1200;
const IMAGE_HEIGHT = 1600;

export type IssuedCode = {
  propertyName: string;
  tenantName: string;
  code: string;
};

export type IssuedStaff = {
  email: string;
  name: string;
  roles: string;
  password: string;
};

// デモの職員は権限 3 通り（R-12-3）。認証アプリは未登録で、初回ログインで登録する（R-12-5）
const DEMO_STAFF = [
  {
    email: "inquiry@example.com",
    name: "問い合わせ 担当",
    inquiry: true,
    maintainer: false,
    roles: "問い合わせ担当",
  },
  {
    email: "maintainer@example.com",
    name: "保守 担当",
    inquiry: false,
    maintainer: true,
    roles: "マニュアル保守担当",
  },
  {
    email: "both@example.com",
    name: "両方 担当",
    inquiry: true,
    maintainer: true,
    roles: "問い合わせ担当・マニュアル保守担当",
  },
];

export async function seed(
  client: Client,
  deps: { hmacKey: string },
): Promise<{ codes: IssuedCode[]; staff: IssuedStaff[] }> {
  faker.seed(FAKER_SEED);

  // 物件とテナントを別々に用意してから、それぞれ 1 つの INSERT で入れる（DB との往復を減らす）
  const properties = Array.from({ length: PROPERTY_COUNT }, (_, p) => ({
    name: `${faker.location.city()}${["第一", "第二", "第三"][p]}ビル`,
    emergencyTel: `03-${faker.string.numeric(4)}-${faker.string.numeric(4)}`,
    officeTel: `03-${faker.string.numeric(4)}-${faker.string.numeric(4)}`,
  }));
  const tenants = properties.flatMap((property) =>
    Array.from({ length: TENANTS_PER_PROPERTY }, () => ({
      propertyName: property.name,
      tenantName: faker.company.name(),
      code: generateTenantCode(),
    })),
  );

  // 物件ごとに反映済みの冊を 1 冊（取り込みができるまで回答の経路を動かすため）。ID はここで振る
  const books = properties.map((property, p) => {
    const versionId = randomUUID();
    return {
      propertyName: property.name,
      bookId: randomUUID(),
      versionId,
      pages: demoPages(p).map((page) => ({
        ...page,
        pageId: randomUUID(),
        versionId,
        webp: readFileSync(
          `db/seed/demo-pages/p${p + 1}-${page.pageNumber}.webp`,
        ),
      })),
    };
  });
  const pages = books.flatMap((b) => b.pages);
  // パスワードは毎回作り直し、DB にはハッシュだけを入れる（テナントコードと同じく、ここで 1 度だけ見せる）
  const staff = await Promise.all(
    DEMO_STAFF.map(async (s) => {
      const password = generatePassword();
      return { ...s, password, passwordHash: await hashPassword(password) };
    }),
  );

  await client.query("begin");
  try {
    // 子テーブルから消す。やりとりはテナント・職員・物件を RESTRICT で指すので先に消す（質問は CASCADE で消える）。
    // 職員を消すとログイン状態（T-04）も、冊を消すと版・ページ・画像も CASCADE で消える
    await client.query("delete from public.conversations");
    await client.query("delete from public.users");
    await client.query("delete from public.tenants");
    await client.query("delete from public.books");
    await client.query("delete from public.properties");

    const { rows } = await client.query<{ id: string; name: string }>(
      `insert into public.properties (name, emergency_name, emergency_tel, office_name, office_tel)
       select name, '防災センター（24 時間）', emergency_tel, '管理会社 テナント窓口（平日 9:00〜18:00）', office_tel
       from unnest($1::text[], $2::text[], $3::text[]) as t(name, emergency_tel, office_tel)
       returning id, name`,
      [
        properties.map((p) => p.name),
        properties.map((p) => p.emergencyTel),
        properties.map((p) => p.officeTel),
      ],
    );
    const propertyIds = new Map(rows.map((r) => [r.name, r.id]));

    await client.query(
      `insert into public.tenants (property_id, name, code_hmac)
       select * from unnest($1::uuid[], $2::text[], $3::text[])`,
      [
        tenants.map((t) => propertyIds.get(t.propertyName)),
        tenants.map((t) => t.tenantName),
        tenants.map((t) => hashTenantCode(t.code, deps.hmacKey)),
      ],
    );

    await client.query(
      `insert into public.books (id, property_id, name, status)
       select id, property_id, $3, 'ready' from unnest($1::uuid[], $2::uuid[]) as t(id, property_id)`,
      [
        books.map((b) => b.bookId),
        books.map((b) => propertyIds.get(b.propertyName)),
        DEMO_BOOK_NAME,
      ],
    );
    await client.query(
      `insert into public.book_versions (id, book_id, status, file_name, file_size, page_count, finished_at)
       select id, book_id, 'active', $3, $4, $5, now() from unnest($1::uuid[], $2::uuid[]) as t(id, book_id)`,
      [
        books.map((b) => b.versionId),
        books.map((b) => b.bookId),
        `${DEMO_BOOK_NAME}.pdf`,
        1048576,
        4,
      ],
    );
    // 冊と版は互いを指すので、版を入れてから反映済みの版を指す
    await client.query(
      `update public.books b set active_version_id = v.id
       from public.book_versions v where v.book_id = b.id`,
    );
    await client.query(
      `insert into public.pages (id, version_id, page_number, body, queries)
       select id, version_id, page_number, body, array(select jsonb_array_elements_text(queries))
       from jsonb_to_recordset($1::jsonb)
         as t(id uuid, version_id uuid, page_number int, body text, queries jsonb)`,
      [
        JSON.stringify(
          pages.map((pg) => ({
            id: pg.pageId,
            version_id: pg.versionId,
            page_number: pg.pageNumber,
            body: pg.body,
            queries: pg.queries,
          })),
        ),
      ],
    );
    await client.query(
      `insert into public.page_images (page_id, webp, width, height)
       select page_id, webp, $3, $4 from unnest($1::uuid[], $2::bytea[]) as t(page_id, webp)`,
      [
        pages.map((pg) => pg.pageId),
        pages.map((pg) => pg.webp),
        IMAGE_WIDTH,
        IMAGE_HEIGHT,
      ],
    );
    await client.query(
      `insert into public.users (email, name, password_hash, is_inquiry, is_maintainer)
       select * from unnest($1::text[], $2::text[], $3::text[], $4::boolean[], $5::boolean[])`,
      [
        staff.map((s) => s.email),
        staff.map((s) => s.name),
        staff.map((s) => s.passwordHash),
        staff.map((s) => s.inquiry),
        staff.map((s) => s.maintainer),
      ],
    );
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  }

  return {
    codes: tenants.map((t) => ({
      propertyName: t.propertyName,
      tenantName: t.tenantName,
      code: formatTenantCode(t.code),
    })),
    staff: staff.map((s) => ({
      email: s.email,
      name: s.name,
      roles: s.roles,
      password: s.password,
    })),
  };
}
