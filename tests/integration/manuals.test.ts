import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import { generate, generateSecret } from "otplib";
import type { Client } from "pg";

import { encryptTotpSecret, parseTotpKey } from "@/domain/crypto/totp-secret";
import { createFakeLlm } from "@/domain/llm/fake";
import { askQuestion } from "@/domain/services/answering/ask";
import {
  completeBookVersion,
  deleteBook,
  startBookAddition,
  startBookReplacement,
} from "@/domain/services/books";
import { getPageImage } from "@/domain/services/page-images";
import {
  deactivateProperty,
  getProperty,
  listProperties,
} from "@/domain/services/properties";
import {
  loginWithPassword,
  verifyOneTimeCode,
} from "@/domain/services/staff-auth";
import { enterWithTenantCode } from "@/domain/services/tenant-entry";
import { hashTenantCode } from "@/domain/tenant-code";

import { createStaff } from "../../scripts/lib/staff";

import { connectTestDatabase, resetDatabase } from "./setup";

// F-10 / API-26〜API-28・API-32・ANS-04 / T-07〜T-10。時計は引数で渡す（検証設計書 前提環境）。
// ページの受け取り（API-31）はタスク 28 で作るので、ここではページを SQL で入れて代わりにする
let client: Client;
const totpKey = parseTotpKey(process.env.TOTP_ENCRYPTION_KEY);
const hmacKey = process.env.TENANT_CODE_HMAC_KEY ?? "";
const now = new Date("2026-10-11T03:00:00Z");
const file = { fileName: "設備利用ガイド.pdf", fileSize: 1_048_576 };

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

async function signIn(): Promise<string> {
  const email = `staff-${Math.random().toString(36).slice(2)}@example.com`;
  const { password } = await createStaff(client, {
    email,
    name: "職員",
    inquiry: false,
    maintainer: true,
  });
  const secret = generateSecret();
  await client.query("update users set totp_secret_enc = $2 where email = $1", [
    email,
    encryptTotpSecret(secret, totpKey),
  ]);
  const login = await loginWithPassword({ email, password }, { now });
  if (!login.ok) throw new Error("ログインできませんでした");
  const verified = await verifyOneTimeCode(
    {
      token: login.data.token,
      code: await generate({ secret, epoch: Math.floor(now.getTime() / 1000) }),
    },
    { now },
  );
  if (!verified.ok) throw new Error("ログインを終えられませんでした");
  return login.data.token;
}

async function property(name = "物件A"): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel)
     values ($1, '防災', '03-1234-5678', '管理', '03-1234-5679') returning id`,
    [name],
  );
  return rows[0].id;
}

// API-31 の代わりに、版のページ（本文と画像）を入れる
async function pages(versionId: string, bodies: Record<number, string>) {
  for (const [n, body] of Object.entries(bodies)) {
    const { rows } = await client.query<{ id: string }>(
      `insert into pages (version_id, page_number, body) values ($1, $2, $3)
       on conflict (version_id, page_number) do update set body = excluded.body returning id`,
      [versionId, Number(n), body],
    );
    await client.query(
      `insert into page_images (page_id, webp, width, height) values ($1, '\\x52494646', 1200, 1600)
       on conflict (page_id) do nothing`,
      [rows[0].id],
    );
  }
}

// 版のアップロードの時刻を n 分前にする（職員のセッションの時計は動かさない）
async function uploadedMinutesAgo(versionId: string, minutes: number) {
  await client.query(
    "update book_versions set uploaded_at = $2 where id = $1",
    [versionId, new Date(now.getTime() - minutes * 60_000)],
  );
}

async function book(bookId: string) {
  const { rows } = await client.query<{
    status: string;
    active_version_id: string | null;
  }>("select status, active_version_id from books where id = $1", [bookId]);
  return rows[0];
}

async function version(versionId: string) {
  const { rows } = await client.query<{
    status: string;
    finished_at: Date | null;
  }>("select status, finished_at from book_versions where id = $1", [
    versionId,
  ]);
  return rows[0];
}

async function count(table: string, versionId: string): Promise<number> {
  const query =
    table === "page_images"
      ? "select count(*) as n from page_images i join pages p on p.id = i.page_id where p.version_id = $1"
      : `select count(*) as n from ${table} where ${table === "book_versions" ? "id" : "version_id"} = $1`;
  const { rows } = await client.query<{ n: string }>(query, [versionId]);
  return Number(rows[0].n);
}

// 冊を追加して全ページを入れ、反映済みにする（V1）
async function readyBook(
  token: string,
  propertyId: string,
  name: string,
  bodies: Record<number, string>,
): Promise<{ bookId: string; versionId: string }> {
  const started = await startBookAddition(
    token,
    {
      propertyId,
      name,
      ...file,
      pageCount: Object.keys(bodies).length,
    },
    { now },
  );
  if (!started.ok)
    throw new Error(`追加を始められませんでした: ${started.error.code}`);
  await pages(started.data.versionId, bodies);
  const done = await completeBookVersion(
    token,
    { versionId: started.data.versionId, outcome: "completed" },
    { now },
  );
  if (!done.ok) throw new Error(`反映できませんでした: ${done.error.code}`);
  return started.data;
}

// テナントで入場し、回答の偽物が返す根拠の版を確かめるための質問をする
async function askAs(
  propertyId: string,
  question: string,
  keywords: string[],
): Promise<{ versionIds: string[]; composed: boolean }> {
  await client.query(
    "insert into tenants (property_id, name, code_hmac) values ($1, 'テナント', $2) on conflict do nothing",
    [propertyId, hashTenantCode("K7QM2XPA9DLE", hmacKey)],
  );
  const entered = await enterWithTenantCode(
    { code: "K7QM2XPA9DLE", ip: "203.0.113.150" },
    { now },
  );
  if (!entered.ok) throw new Error("入場できませんでした");
  let composed = false;
  const llm = createFakeLlm(
    (body: Anthropic.MessageCreateParamsNonStreaming) => {
      if (body.output_config?.effort === "low") {
        return { json: { safety: "allowed", keywords } };
      }
      composed = true;
      // 渡されたページの最初の 1 つ（B1 の p.1）を根拠にする
      return {
        json: {
          result: "answered",
          answer: "回答",
          sources: [{ book: "B1", page: 1 }],
        },
      };
    },
  );
  const result = await askQuestion(
    { token: entered.data.token, question },
    { now, llm },
  );
  if (!result.ok)
    throw new Error(`回答を得られませんでした: ${result.error.code}`);
  return {
    versionIds: result.data.question.sources.map((s) => s.versionId),
    composed,
  };
}

describe("API-26 冊の追加の開始", () => {
  it("冊（processing、active_version_id なし）と取り込み中の版を作る", async () => {
    const token = await signIn();
    const a = await property();

    const result = await startBookAddition(
      token,
      { propertyId: a, name: "設備利用ガイド", ...file, pageCount: 12 },
      { now },
    );

    expect(result.ok).toBe(true);
    const { bookId, versionId } = result.ok
      ? result.data
      : { bookId: "", versionId: "" };
    expect(await book(bookId)).toEqual({
      status: "processing",
      active_version_id: null,
    });
    const v = await client.query(
      "select book_id, status, file_name, file_size, page_count, uploaded_at, finished_at from book_versions where id = $1",
      [versionId],
    );
    expect(v.rows).toEqual([
      {
        book_id: bookId,
        status: "processing",
        file_name: "設備利用ガイド.pdf",
        file_size: 1_048_576,
        page_count: 12,
        uploaded_at: now,
        finished_at: null,
      },
    ]);
  });

  it("TC-48 #1・#2 同じ物件に同じ冊名は E-VALIDATION（name）で T-07 は増えない。物件が違えば追加できる", async () => {
    const token = await signIn();
    const a = await property("物件A");
    const b = await property("物件B");
    await startBookAddition(
      token,
      { propertyId: a, name: "設備利用ガイド", ...file, pageCount: 3 },
      { now },
    );

    const same = await startBookAddition(
      token,
      { propertyId: a, name: "設備利用ガイド", ...file, pageCount: 3 },
      { now },
    );
    const other = await startBookAddition(
      token,
      { propertyId: b, name: "設備利用ガイド", ...file, pageCount: 3 },
      { now },
    );

    expect(same).toEqual({
      ok: false,
      error: {
        code: "E-VALIDATION",
        message: "この物件には、同じ冊名のマニュアルがすでにあります",
        fields: { name: "この物件には、同じ冊名のマニュアルがすでにあります" },
      },
    });
    expect(other.ok).toBe(true);
    const { rows } = await client.query(
      "select count(*)::int as n from books where property_id = $1",
      [a],
    );
    expect(rows[0].n).toBe(1);
  });

  it("冊名・ファイルの規則に反すると E-VALIDATION（fields の name / file）", async () => {
    const token = await signIn();
    const a = await property();

    const result = await startBookAddition(
      token,
      { propertyId: a, name: "", ...file, pageCount: 151 },
      { now },
    );

    expect(result.ok || result.error.fields).toEqual({
      name: "冊名を入力してください",
      file: "PDF は 150 ページまでにしてください。冊を分けて追加してください。",
    });
  });
});

describe("TC-44・TC-45 差し替えの反映中は前の版、反映後は新しい版で答える", () => {
  it("TC-44 #1・#2 差し替えを始めて p.1 だけ入れても、冊は processing で active_version_id = V1、回答に渡るページは V1", async () => {
    const token = await signIn();
    const a = await property();
    const v1 = await readyBook(token, a, "設備利用ガイド", {
      1: "空調の延長は前日 17 時まで（旧）",
      2: "ごみの出し方",
    });

    const replaced = await startBookReplacement(
      token,
      { bookId: v1.bookId, ...file, pageCount: 2 },
      { now },
    );
    if (!replaced.ok) throw new Error("差し替えを始められませんでした");
    await pages(replaced.data.versionId, {
      1: "空調の延長は前日 12 時まで（新）",
    });

    expect(await book(v1.bookId)).toEqual({
      status: "processing",
      active_version_id: v1.versionId,
    });
    const asked = await askAs(a, "空調の延長は？", ["空調"]);
    expect(asked.versionIds).toEqual([v1.versionId]);
  });

  it("TC-45 #1〜#3 全ページのあと完了すると active_version_id = V2 で V1 の版・ページ・画像は無い。回答は V2、V1 のページ画像は E-VERSION-DELETED", async () => {
    const token = await signIn();
    const a = await property();
    const v1 = await readyBook(token, a, "設備利用ガイド", {
      1: "空調の延長は前日 17 時まで（旧）",
    });
    const replaced = await startBookReplacement(
      token,
      { bookId: v1.bookId, ...file, pageCount: 1 },
      { now },
    );
    if (!replaced.ok) throw new Error("差し替えを始められませんでした");
    await pages(replaced.data.versionId, {
      1: "空調の延長は前日 12 時まで（新）",
    });

    const result = await completeBookVersion(
      token,
      { versionId: replaced.data.versionId, outcome: "completed" },
      { now },
    );

    expect(result).toEqual({ ok: true, data: { status: "ready" } });
    expect(await book(v1.bookId)).toEqual({
      status: "ready",
      active_version_id: replaced.data.versionId,
    });
    expect(await version(replaced.data.versionId)).toEqual({
      status: "active",
      finished_at: now,
    });
    for (const table of ["book_versions", "pages", "page_images"]) {
      expect(await count(table, v1.versionId)).toBe(0);
    }
    const asked = await askAs(a, "空調の延長は？", ["空調"]);
    expect(asked.versionIds).toEqual([replaced.data.versionId]);
    const tenantToken = await enterWithTenantCode(
      { code: "K7QM2XPA9DLE", ip: "203.0.113.151" },
      { now },
    );
    const image = await getPageImage(
      {
        token: tenantToken.ok ? tenantToken.data.token : undefined,
        versionId: v1.versionId,
        page: "1",
      },
      { now },
    );
    expect(image.ok || image.error.code).toBe("E-VERSION-DELETED");
  });

  it("差し替えを始めると、前の取り込み中・失敗の版とそのページを消す", async () => {
    const token = await signIn();
    const a = await property();
    const v1 = await readyBook(token, a, "設備利用ガイド", { 1: "本文" });
    const first = await startBookReplacement(
      token,
      { bookId: v1.bookId, ...file, pageCount: 1 },
      { now },
    );
    if (!first.ok) throw new Error("差し替えを始められませんでした");
    await pages(first.data.versionId, { 1: "途中" });

    const second = await startBookReplacement(
      token,
      { bookId: v1.bookId, ...file, pageCount: 1 },
      { now },
    );

    expect(second.ok).toBe(true);
    expect(await count("book_versions", first.data.versionId)).toBe(0);
    expect(await count("pages", first.data.versionId)).toBe(0);
    expect(await count("book_versions", v1.versionId)).toBe(1);
  });
});

describe("TC-46 反映に失敗したら前の版で答え続ける", () => {
  it("TC-46 #3・#4 API-23 を開くと、uploaded_at が 30 分より前の取り込み中の版は失敗になる（31 分前は失敗、29 分前はそのまま）", async () => {
    const token = await signIn();
    const a = await property();
    const v1 = await readyBook(token, a, "設備利用ガイド", { 1: "本文" });
    const old = await startBookReplacement(
      token,
      { bookId: v1.bookId, ...file, pageCount: 1 },
      { now },
    );
    const fresh = await startBookAddition(
      token,
      { propertyId: a, name: "別の冊", ...file, pageCount: 1 },
      { now },
    );
    if (!old.ok || !fresh.ok) throw new Error("始められませんでした");
    await uploadedMinutesAgo(old.data.versionId, 31);
    await uploadedMinutesAgo(fresh.data.versionId, 29);
    await pages(old.data.versionId, { 1: "途中" });

    const result = await getProperty(token, a, { now });

    expect(result.ok).toBe(true);
    expect((await version(old.data.versionId)).status).toBe("failed");
    expect(await count("pages", old.data.versionId)).toBe(0);
    expect(await book(v1.bookId)).toEqual({
      status: "failed",
      active_version_id: v1.versionId,
    });
    expect((await version(fresh.data.versionId)).status).toBe("processing");
    expect((await book(fresh.data.bookId)).status).toBe("processing");
  });

  it("API-21 を開いたときも 30 分の打ち切りをする", async () => {
    const token = await signIn();
    const a = await property();
    const old = await startBookAddition(
      token,
      { propertyId: a, name: "設備利用ガイド", ...file, pageCount: 1 },
      { now },
    );
    if (!old.ok) throw new Error("始められませんでした");
    await uploadedMinutesAgo(old.data.versionId, 31);

    const result = await listProperties(token, { now });

    expect(result.ok && result.data[0].failedCount).toBe(1);
    expect((await version(old.data.versionId)).status).toBe("failed");
  });

  it("TC-46 #5 ブラウザ側の失敗（API-32 の failed）は { status: failed }。新しい版のページを消し、冊は失敗で active_version_id は前の版、回答も前の版", async () => {
    const token = await signIn();
    const a = await property();
    const v1 = await readyBook(token, a, "設備利用ガイド", {
      1: "空調の延長は前日 17 時まで（旧）",
    });
    const replaced = await startBookReplacement(
      token,
      { bookId: v1.bookId, ...file, pageCount: 2 },
      { now },
    );
    if (!replaced.ok) throw new Error("差し替えを始められませんでした");
    await pages(replaced.data.versionId, {
      1: "空調の延長は前日 12 時まで（新）",
    });

    const result = await completeBookVersion(
      token,
      { versionId: replaced.data.versionId, outcome: "failed" },
      { now },
    );

    expect(result).toEqual({ ok: true, data: { status: "failed" } });
    expect(await version(replaced.data.versionId)).toEqual({
      status: "failed",
      finished_at: now,
    });
    expect(await count("pages", replaced.data.versionId)).toBe(0);
    expect(await book(v1.bookId)).toEqual({
      status: "failed",
      active_version_id: v1.versionId,
    });
    const asked = await askAs(a, "空調の延長は？", ["空調"]);
    expect(asked.versionIds).toEqual([v1.versionId]);
  });

  it("追加（前の版なし）で失敗した冊は、失敗で active_version_id なし", async () => {
    const token = await signIn();
    const a = await property();
    const started = await startBookAddition(
      token,
      { propertyId: a, name: "設備利用ガイド", ...file, pageCount: 1 },
      { now },
    );
    if (!started.ok) throw new Error("始められませんでした");

    await completeBookVersion(
      token,
      { versionId: started.data.versionId, outcome: "failed" },
      { now },
    );

    expect(await book(started.data.bookId)).toEqual({
      status: "failed",
      active_version_id: null,
    });
  });
});

describe("TC-47 冊を削除したら根拠に使わない", () => {
  it("TC-47 #1〜#3 削除すると T-07〜T-10 から消え、その冊にしかない語では回答に渡らない。もう一度でも成功", async () => {
    const token = await signIn();
    const a = await property();
    const k = await readyBook(token, a, "駐輪場ガイド", {
      1: "駐輪場は地下 2 階",
    });
    await readyBook(token, a, "設備利用ガイド", { 1: "空調の延長" });

    const first = await deleteBook(token, k.bookId, { now });
    const again = await deleteBook(token, k.bookId, { now });

    expect(first).toEqual({ ok: true, data: { bookId: k.bookId } });
    expect(again).toEqual({ ok: true, data: { bookId: k.bookId } });
    const { rows } = await client.query(
      "select count(*)::int as n from books where id = $1",
      [k.bookId],
    );
    expect(rows[0].n).toBe(0);
    for (const table of ["book_versions", "pages", "page_images"]) {
      expect(await count(table, k.versionId)).toBe(0);
    }
    const asked = await askAs(a, "駐輪場はどこ？", ["駐輪場"]);
    expect(asked.composed).toBe(false);
  });
});

describe("TC-51 完了の確かめ（ページの再送は API-31 のタスク 28）", () => {
  it("TC-51 #2 p.1・p.3 だけで完了すると E-CONFLICT と details.missingPages = [2]。版は processing のまま", async () => {
    const token = await signIn();
    const a = await property();
    const started = await startBookAddition(
      token,
      { propertyId: a, name: "設備利用ガイド", ...file, pageCount: 3 },
      { now },
    );
    if (!started.ok) throw new Error("始められませんでした");
    await pages(started.data.versionId, { 1: "一", 3: "三" });

    const result = await completeBookVersion(
      token,
      { versionId: started.data.versionId, outcome: "completed" },
      { now },
    );

    expect(result.ok || result.error.code).toBe("E-CONFLICT");
    expect(result.ok || result.error.details?.missingPages).toEqual([2]);
    expect((await version(started.data.versionId)).status).toBe("processing");
  });

  it("TC-51 #3 反映済み・失敗になった版の完了は、その結果をそのまま返す", async () => {
    const token = await signIn();
    const a = await property();
    const ready = await readyBook(token, a, "設備利用ガイド", { 1: "本文" });
    const failedStart = await startBookAddition(
      token,
      { propertyId: a, name: "別の冊", ...file, pageCount: 1 },
      { now },
    );
    if (!failedStart.ok) throw new Error("始められませんでした");
    await completeBookVersion(
      token,
      { versionId: failedStart.data.versionId, outcome: "failed" },
      { now },
    );

    expect(
      await completeBookVersion(
        token,
        { versionId: ready.versionId, outcome: "completed" },
        { now },
      ),
    ).toEqual({ ok: true, data: { status: "ready" } });
    expect(
      await completeBookVersion(
        token,
        { versionId: failedStart.data.versionId, outcome: "completed" },
        { now },
      ),
    ).toEqual({ ok: true, data: { status: "failed" } });
  });

  it("存在しない版は E-NOT-FOUND", async () => {
    const token = await signIn();

    const result = await completeBookVersion(
      token,
      {
        versionId: "00000000-0000-4000-8000-000000000000",
        outcome: "completed",
      },
      { now },
    );

    expect(result.ok || result.error.code).toBe("E-NOT-FOUND");
  });
});

describe("TC-40 #2 無効な物件のマニュアルは変えられない", () => {
  it("無効な物件の API-26・API-27・API-28 は E-CONFLICT（API-26・API-27 は S-12.E-32 の文言）", async () => {
    const token = await signIn();
    const a = await property();
    const v1 = await readyBook(token, a, "設備利用ガイド", { 1: "本文" });
    await deactivateProperty(token, a, { now });

    const added = await startBookAddition(
      token,
      { propertyId: a, name: "別の冊", ...file, pageCount: 1 },
      { now },
    );
    const replaced = await startBookReplacement(
      token,
      { bookId: v1.bookId, ...file, pageCount: 1 },
      { now },
    );
    const deleted = await deleteBook(token, v1.bookId, { now });

    const conflict = {
      ok: false,
      error: {
        code: "E-CONFLICT",
        message: "無効な物件のマニュアルは変更できません",
      },
    };
    expect(added).toEqual(conflict);
    expect(replaced).toEqual(conflict);
    expect(deleted.ok || deleted.error.code).toBe("E-CONFLICT");
  });
});
