import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { NextRequest } from "next/server";
import type { Client } from "pg";

import { GET } from "@/app/api/page-images/[versionId]/[page]/route";
import { generate, generateSecret } from "otplib";

import { encryptTotpSecret, parseTotpKey } from "@/domain/crypto/totp-secret";
import {
  loginWithPassword,
  verifyOneTimeCode,
} from "@/domain/services/staff-auth";
import { enterWithTenantCode } from "@/domain/services/tenant-entry";
import { hashTenantCode } from "@/domain/tenant-code";

import { createStaff } from "../../scripts/lib/staff";

import { connectTestDatabase, resetDatabase } from "./setup";

// TC-08 根拠のページ画像を開ける（API-05）
let client: Client;
const key = process.env.TENANT_CODE_HMAC_KEY ?? "";
const webp = Buffer.from(
  "RIFF\x10\x00\x00\x00WEBPVP8 test-image-bytes",
  "latin1",
);

beforeAll(async () => {
  client = await connectTestDatabase();
});

afterAll(async () => {
  await client.end();
});

beforeEach(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await resetDatabase();
});

async function propertyWithPage(
  name: string,
): Promise<{ propertyId: string; versionId: string }> {
  const p = await client.query<{ id: string }>(
    `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel)
     values ($1, '防災', '03-1234-5678', '管理', '03-1234-5679') returning id`,
    [name],
  );
  const b = await client.query<{ id: string }>(
    "insert into books (property_id, name, status) values ($1, '設備利用ガイド', 'ready') returning id",
    [p.rows[0].id],
  );
  const v = await client.query<{ id: string }>(
    `insert into book_versions (book_id, status, file_name, file_size, page_count, finished_at)
     values ($1, 'active', 'a.pdf', 1000, 12, now()) returning id`,
    [b.rows[0].id],
  );
  await client.query("update books set active_version_id = $2 where id = $1", [
    b.rows[0].id,
    v.rows[0].id,
  ]);
  const pg = await client.query<{ id: string }>(
    "insert into pages (version_id, page_number, body) values ($1, 12, '本文') returning id",
    [v.rows[0].id],
  );
  await client.query(
    "insert into page_images (page_id, webp, width, height) values ($1, $2, 1200, 1600)",
    [pg.rows[0].id, webp],
  );
  return { propertyId: p.rows[0].id, versionId: v.rows[0].id };
}

async function enter(propertyId: string, code: string): Promise<string> {
  await client.query(
    "insert into tenants (property_id, name, code_hmac) values ($1, 'テナント', $2)",
    [propertyId, hashTenantCode(code, key)],
  );
  const entered = await enterWithTenantCode(
    { code, ip: "203.0.113.70" },
    { now: new Date() },
  );
  if (!entered.ok) throw new Error("入場できませんでした");
  return entered.data.token;
}

// 問い合わせ担当でログインを終え、Cookie tp_staff の値を返す
async function signInInquiry(): Promise<string> {
  const { password } = await createStaff(client, {
    email: "sato@example.com",
    name: "佐藤",
    inquiry: true,
    maintainer: false,
  });
  const secret = generateSecret();
  await client.query("update users set totp_secret_enc = $1", [
    encryptTotpSecret(secret, parseTotpKey(process.env.TOTP_ENCRYPTION_KEY)),
  ]);
  const now = new Date();
  const login = await loginWithPassword(
    { email: "sato@example.com", password },
    { now },
  );
  if (!login.ok) throw new Error("ログインできませんでした");
  const verified = await verifyOneTimeCode(
    {
      token: login.data.token,
      code: await generate({
        secret,
        epoch: Math.floor(now.getTime() / 1000),
      }),
    },
    { now },
  );
  if (!verified.ok) throw new Error("ログインを終えられませんでした");
  return login.data.token;
}

async function get(
  versionId: string,
  page: string,
  token?: string,
  cookieName = "tp_tenant",
): Promise<Response> {
  const request = new NextRequest(
    `http://localhost/api/page-images/${versionId}/${page}`,
    { headers: token ? { cookie: `${cookieName}=${token}` } : {} },
  );
  return GET(request, { params: Promise.resolve({ versionId, page }) });
}

describe("TC-08 根拠のページ画像を開ける（API-05）", () => {
  it("TC-08 #1 物件 A のテナントは A の版の p.12 を開ける（200、image/webp、本文 = T-10.webp、private, max-age=3600）", async () => {
    const { propertyId, versionId } = await propertyWithPage("物件A");
    const token = await enter(propertyId, "K7QM2XPA9DLE");

    const res = await get(versionId, "12", token);

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/webp");
    expect(res.headers.get("Cache-Control")).toBe("private, max-age=3600");
    expect(Buffer.from(await res.arrayBuffer()).equals(webp)).toBe(true);
  });

  it("TC-08 #2 問い合わせ担当でログインしていれば、どの物件の版でも 200", async () => {
    const { versionId } = await propertyWithPage("物件A");
    const token = await signInInquiry();

    const res = await get(versionId, "12", token, "tp_staff");

    expect(res.status).toBe(200);
    expect(Buffer.from(await res.arrayBuffer()).equals(webp)).toBe(true);
  });

  it("ワンタイムコード待ち（pending_mfa）の職員は 401 E-UNAUTHENTICATED", async () => {
    const { versionId } = await propertyWithPage("物件A");
    const { password } = await createStaff(client, {
      email: "sato@example.com",
      name: "佐藤",
      inquiry: true,
      maintainer: false,
    });
    const login = await loginWithPassword(
      { email: "sato@example.com", password },
      { now: new Date() },
    );
    if (!login.ok) throw new Error("ログインできませんでした");

    const res = await get(versionId, "12", login.data.token, "tp_staff");

    expect(res.status).toBe(401);
  });

  it("TC-08 #3 物件 B のテナントは 403 E-FORBIDDEN", async () => {
    const a = await propertyWithPage("物件A");
    const b = await propertyWithPage("物件B");
    const token = await enter(b.propertyId, "BBBBBBBBBBBB");

    const res = await get(a.versionId, "12", token);

    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("E-FORBIDDEN");
  });

  it("TC-08 #4 入場もログインもしていなければ 401 E-UNAUTHENTICATED", async () => {
    const { versionId } = await propertyWithPage("物件A");

    const res = await get(versionId, "12");

    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("E-UNAUTHENTICATED");
  });

  it("TC-08 #5 版を差し替えで消した後は 404 E-VERSION-DELETED と S-03.E-07 の文言", async () => {
    const { propertyId, versionId } = await propertyWithPage("物件A");
    const token = await enter(propertyId, "K7QM2XPA9DLE");
    await client.query("delete from book_versions where id = $1", [versionId]);

    const res = await get(versionId, "12", token);

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: {
        code: "E-VERSION-DELETED",
        message:
          "このページは、マニュアルの差し替えか削除により、表示できなくなりました。いまのマニュアルは「物件とマニュアル」で確かめてください。",
      },
    });
  });

  it("TC-08 #6 版に p.99 が無ければ 404 E-NOT-FOUND（S-03.E-06）", async () => {
    const { propertyId, versionId } = await propertyWithPage("物件A");
    const token = await enter(propertyId, "K7QM2XPA9DLE");

    const res = await get(versionId, "99", token);

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: {
        code: "E-NOT-FOUND",
        message:
          "ページの画像を表示できませんでした。「やりとりに戻る」を押してから、もう一度開いてください。",
      },
    });
  });

  it("ID やページ番号の形が違えば 404 E-NOT-FOUND（存在を教えない）", async () => {
    const { propertyId } = await propertyWithPage("物件A");
    const token = await enter(propertyId, "K7QM2XPA9DLE");

    expect((await get("not-a-uuid", "12", token)).status).toBe(404);
    const { versionId } = await propertyWithPage("物件C");
    expect((await get(versionId, "0", token)).status).toBe(404);
    expect((await get(versionId, "abc", token)).status).toBe(404);
  });
});
