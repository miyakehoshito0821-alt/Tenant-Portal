import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { readFileSync } from "node:fs";

import type Anthropic from "@anthropic-ai/sdk";
import { NextRequest } from "next/server";
import { generate, generateSecret } from "otplib";
import type { Client } from "pg";

import { POST as postPage } from "@/app/api/book-versions/[versionId]/pages/[page]/route";
import { encryptTotpSecret, parseTotpKey } from "@/domain/crypto/totp-secret";
import { createFakeLlm, type FakeLlm } from "@/domain/llm/fake";
import { askQuestion } from "@/domain/services/answering/ask";
import {
  completeBookVersion,
  deleteBook,
  startBookAddition,
  startBookReplacement,
} from "@/domain/services/books";
import { receivePage } from "@/domain/services/ingest";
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

// F-10 / API-26〜API-28・API-31・API-32・ANS-03・ANS-04 / T-07〜T-10。時計は引数で渡す（検証設計書 前提環境）。
// Claude API は偽物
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

// at はログインの時刻（Route Handler は今の時刻でセッションを確かめるので、そのテストでは今にする）
async function signIn(at: Date = now): Promise<string> {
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
  const login = await loginWithPassword({ email, password }, { now: at });
  if (!login.ok) throw new Error("ログインできませんでした");
  const verified = await verifyOneTimeCode(
    {
      token: login.data.token,
      code: await generate({ secret, epoch: Math.floor(at.getTime() / 1000) }),
    },
    { now: at },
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

// 幅 1,200px のページ画像（シードのもの、1200×1600）
const webp = Uint8Array.from(readFileSync("db/seed/demo-pages/p1-1.webp"));

// 読み取りの偽物。呼ばれるたびに texts を順に返す（最後のものを繰り返す）
function reader(...texts: string[]): FakeLlm {
  let n = 0;
  return createFakeLlm(() => {
    const text = texts[Math.min(n++, texts.length - 1)];
    return { json: { text, queries: [`${text}の言い換え`] } };
  });
}

// API-31 で 1 ページ送る（Route Handler の手前の service。読み取りは偽物）
async function send(
  token: string,
  versionId: string,
  page: number | string,
  llm: FakeLlm,
  upload: { image?: Uint8Array | null; pdfText?: unknown } = {},
) {
  return receivePage(
    token,
    {
      versionId,
      page: String(page),
      image: upload.image === undefined ? webp : upload.image,
      pdfText: upload.pdfText ?? "PDF の文字",
    },
    { now, llm },
  );
}

// API-31 で版のページ（本文と画像）を入れる。読み取りの偽物は bodies の本文を返す
async function pages(
  token: string,
  versionId: string,
  bodies: Record<number, string>,
) {
  for (const [n, body] of Object.entries(bodies)) {
    const result = await send(
      token,
      versionId,
      n,
      createFakeLlm(() => ({ json: { text: body, queries: [] } })),
    );
    if (!result.ok)
      throw new Error(`ページを送れませんでした: ${result.error.code}`);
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
  await pages(token, started.data.versionId, bodies);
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

// テナントで質問し、回答の偽物（ANS-07）に渡された指示文を返す（回答の偽物は「根拠なし」を返す）
async function composedPrompt(
  propertyId: string,
  question: string,
  keywords: string[],
): Promise<string> {
  await client.query(
    "insert into tenants (property_id, name, code_hmac) values ($1, 'テナント', $2) on conflict do nothing",
    [propertyId, hashTenantCode("K7QM2XPA9DLE", hmacKey)],
  );
  const entered = await enterWithTenantCode(
    { code: "K7QM2XPA9DLE", ip: "203.0.113.152" },
    { now },
  );
  if (!entered.ok) throw new Error("入場できませんでした");
  let prompt = "";
  const llm = createFakeLlm(
    (body: Anthropic.MessageCreateParamsNonStreaming) => {
      if (body.output_config?.effort === "low") {
        return { json: { safety: "allowed", keywords } };
      }
      prompt = body.messages
        .flatMap((m) =>
          typeof m.content === "string"
            ? [m.content]
            : m.content.flatMap((b) => (b.type === "text" ? [b.text] : [])),
        )
        .join("\n");
      return { json: { result: "no_evidence", answer: "", sources: [] } };
    },
  );
  await askQuestion({ token: entered.data.token, question }, { now, llm });
  return prompt;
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

// 版を始める（物件 A に、pageCount ページの冊を追加）。at は signIn と同じ時刻
async function processing(token: string, pageCount: number, at: Date = now) {
  const a = await property();
  const started = await startBookAddition(
    token,
    { propertyId: a, name: "設備利用ガイド", ...file, pageCount },
    { now: at },
  );
  if (!started.ok) throw new Error("追加を始められませんでした");
  return { propertyId: a, ...started.data };
}

async function pageRows(versionId: string) {
  const { rows } = await client.query<{
    page_number: number;
    body: string;
    queries: string[];
    width: number | null;
    height: number | null;
    webp: Buffer | null;
  }>(
    `select p.page_number, p.body, p.queries, i.width, i.height, i.webp
     from pages p left join page_images i on i.page_id = p.id
     where p.version_id = $1 order by p.page_number`,
    [versionId],
  );
  return rows;
}

describe("API-31 ページの受け取りと読み取り（ANS-03）", () => {
  it("TC-43 #1〜#4 3 ページの冊を追加し、API-31 で p.1〜p.3 を送ると T-09・T-10 に 3 行。完了で反映済みになり、p.2 の語で回答に渡る", async () => {
    const token = await signIn();
    const { propertyId, bookId, versionId } = await processing(token, 3);
    const llm = reader(
      "空調の延長は前日 17 時まで",
      "駐輪場は地下 2 階",
      "ごみは月・木",
    );

    const results = [];
    for (const n of [1, 2, 3])
      results.push(await send(token, versionId, n, llm));

    expect(results).toEqual(
      [1, 2, 3].map((page) => ({ ok: true, data: { page } })),
    );
    const rows = await pageRows(versionId);
    expect(rows.map((r) => [r.page_number, r.body, r.queries])).toEqual([
      [
        1,
        "空調の延長は前日 17 時まで",
        ["空調の延長は前日 17 時までの言い換え"],
      ],
      [2, "駐輪場は地下 2 階", ["駐輪場は地下 2 階の言い換え"]],
      [3, "ごみは月・木", ["ごみは月・木の言い換え"]],
    ]);
    expect(rows.map((r) => [r.width, r.height])).toEqual([
      [1200, 1600],
      [1200, 1600],
      [1200, 1600],
    ]);
    expect(Buffer.compare(rows[0].webp!, Buffer.from(webp))).toBe(0);

    const done = await completeBookVersion(
      token,
      { versionId, outcome: "completed" },
      { now },
    );
    expect(done).toEqual({ ok: true, data: { status: "ready" } });
    expect(await book(bookId)).toEqual({
      status: "ready",
      active_version_id: versionId,
    });

    const prompt = await composedPrompt(propertyId, "駐輪場はどこ？", [
      "駐輪場",
    ]);
    expect(prompt).toContain('book_name="設備利用ガイド" page="2"');
    expect(prompt).toContain("駐輪場は地下 2 階");
  });

  it("ANS-03 はページの画像（WebP の base64）を先に、冊名・ページ番号・PDF の文字をあとに渡し、effort medium で呼ぶ", async () => {
    const token = await signIn();
    const { versionId } = await processing(token, 3);
    const llm = reader("本文");

    await send(token, versionId, 2, llm, { pdfText: "空調の延長の申し込み" });

    expect(llm.calls).toHaveLength(1);
    const [call] = llm.calls;
    expect(call.output_config?.effort).toBe("medium");
    const content = call.messages[0].content;
    if (typeof content === "string") throw new Error("ブロックの配列のはず");
    expect(content[0]).toEqual({
      type: "image",
      source: {
        type: "base64",
        media_type: "image/webp",
        data: Buffer.from(webp).toString("base64"),
      },
    });
    const text = content[1].type === "text" ? content[1].text : "";
    expect(text).toContain("設備利用ガイド");
    expect(text).toContain("2");
    expect(text).toContain("空調の延長の申し込み");
  });

  it("読み取りが 1 回失敗しても、3 回までのうちに成功すれば 200", async () => {
    const token = await signIn();
    const { versionId } = await processing(token, 1);
    let n = 0;
    const llm = createFakeLlm(() =>
      n++ === 0
        ? { refusal: true }
        : { json: { text: "本文", queries: ["言い換え"] } },
    );

    const result = await send(token, versionId, 1, llm);

    expect(result).toEqual({ ok: true, data: { page: 1 } });
    expect(llm.calls).toHaveLength(2);
    expect((await pageRows(versionId))[0].body).toBe("本文");
  });

  it("TC-46 #1・#2 読み取りの偽物が 3 回とも失敗すると 502 E-UPSTREAM。V2 は失敗でページは消え、冊は失敗で active_version_id = V1、T-15 に E-UPSTREAM。回答は V1", async () => {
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
    const llm = createFakeLlm(() => ({ error: new Error("upstream") }));

    const result = await send(token, replaced.data.versionId, 1, llm);

    expect(result.ok || result.error.code).toBe("E-UPSTREAM");
    expect(llm.calls).toHaveLength(3);
    expect((await version(replaced.data.versionId)).status).toBe("failed");
    expect(await count("pages", replaced.data.versionId)).toBe(0);
    expect(await book(v1.bookId)).toEqual({
      status: "failed",
      active_version_id: v1.versionId,
    });
    const events = await client.query<{ operation: string; code: string }>(
      "select operation, code from error_events",
    );
    expect(events.rows).toEqual([{ operation: "API-31", code: "E-UPSTREAM" }]);
    const asked = await askAs(a, "空調の延長は？", ["空調"]);
    expect(asked.versionIds).toEqual([v1.versionId]);
  });

  it("TC-51 #1 同じページをもう一度送ると上書き（T-09 の p.1 は 1 行で、本文は 2 回目）", async () => {
    const token = await signIn();
    const { versionId } = await processing(token, 3);

    await send(token, versionId, 1, reader("1 回目"));
    const again = await send(token, versionId, 1, reader("2 回目"));

    expect(again).toEqual({ ok: true, data: { page: 1 } });
    const rows = await pageRows(versionId);
    expect(rows.map((r) => [r.page_number, r.body])).toEqual([[1, "2 回目"]]);
  });

  it("TC-51 #3 反映済み・失敗の版に送ると 409 E-CONFLICT で、読み取りは呼ばない", async () => {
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
    const llm = reader("新しい本文");

    const toReady = await send(token, ready.versionId, 1, llm);
    const toFailed = await send(token, failedStart.data.versionId, 1, llm);

    expect(toReady.ok || toReady.error.code).toBe("E-CONFLICT");
    expect(toFailed.ok || toFailed.error.code).toBe("E-CONFLICT");
    expect(llm.calls).toHaveLength(0);
    expect((await pageRows(ready.versionId))[0].body).toBe("本文");
  });

  it("無効な物件の版は 409 E-CONFLICT、無い版は 404 E-NOT-FOUND", async () => {
    const token = await signIn();
    const { propertyId, versionId } = await processing(token, 1);
    await deactivateProperty(token, propertyId, { now });
    const llm = reader("本文");

    const inactive = await send(token, versionId, 1, llm);
    const missing = await send(
      token,
      "00000000-0000-4000-8000-000000000000",
      1,
      llm,
    );
    const notUuid = await send(token, "abc", 1, llm);

    expect(inactive.ok || inactive.error.code).toBe("E-CONFLICT");
    expect(missing.ok || missing.error.code).toBe("E-NOT-FOUND");
    expect(notUuid.ok || notUuid.error.code).toBe("E-NOT-FOUND");
    expect(llm.calls).toHaveLength(0);
  });

  it("TC-49 #6 PNG・幅 800px の WebP・3MB を超える画像・ページ番号 0 と 4（3 ページの版）・50,001 文字の PDF の文字は 400 E-VALIDATION で、T-09 は増えない", async () => {
    const token = await signIn();
    const { versionId } = await processing(token, 3);
    const llm = reader("本文");
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    const narrow = Uint8Array.from(webp);
    narrow.set([0x20, 0x03], 26); // VP8 の幅を 800px に書き換える
    const large = new Uint8Array(3 * 1024 * 1024 + 1);
    large.set(webp);

    const results = [
      await send(token, versionId, 1, llm, { image: png }),
      await send(token, versionId, 1, llm, { image: narrow }),
      await send(token, versionId, 1, llm, { image: large }),
      await send(token, versionId, 1, llm, { image: null }),
      await send(token, versionId, 0, llm),
      await send(token, versionId, 4, llm),
      await send(token, versionId, "1.5", llm),
      await send(token, versionId, 1, llm, { pdfText: "あ".repeat(50_001) }),
    ];

    expect(results.map((r) => r.ok || r.error.code)).toEqual(
      new Array(8).fill("E-VALIDATION"),
    );
    expect(await count("pages", versionId)).toBe(0);
    expect(llm.calls).toHaveLength(0);
  });

  it("3MB ちょうどの画像と 50,000 文字の PDF の文字は受け付ける（境界）", async () => {
    const token = await signIn();
    const { versionId } = await processing(token, 1);
    const max = new Uint8Array(3 * 1024 * 1024);
    max.set(webp);

    const result = await send(token, versionId, 1, reader("本文"), {
      image: max,
      pdfText: "あ".repeat(50_000),
    });

    expect(result).toEqual({ ok: true, data: { page: 1 } });
  });
});

describe("API-31 の Route Handler（multipart/form-data）", () => {
  function form(image: Uint8Array<ArrayBuffer>, pdfText: string): FormData {
    const data = new FormData();
    data.set("image", new File([image], "page.webp", { type: "image/webp" }));
    data.set("pdfText", pdfText);
    return data;
  }

  async function post(
    token: string,
    versionId: string,
    page: string,
    body: BodyInit,
  ): Promise<Response> {
    const request = new NextRequest(
      `http://localhost/api/book-versions/${versionId}/pages/${page}`,
      { method: "POST", headers: { cookie: `tp_staff=${token}` }, body },
    );
    return postPage(request, { params: Promise.resolve({ versionId, page }) });
  }

  it("いちばん大きい 1 ページ（3MB の画像と 50,000 文字）でも、要求の本文は 4MB（Vercel の 4.5MB の内側）に収まる", async () => {
    const max = new Uint8Array(3 * 1024 * 1024);
    max.set(webp);

    const encoded = await new Request("http://localhost", {
      method: "POST",
      body: form(max, "あ".repeat(50_000)),
    }).arrayBuffer();

    expect(encoded.byteLength).toBeLessThanOrEqual(4 * 1024 * 1024);
    expect(encoded.byteLength).toBeLessThan(4.5 * 1000 * 1000);
  });

  it("本文が 4MB を超える要求は 400 E-VALIDATION で、T-09 は増えない", async () => {
    const at = new Date();
    const token = await signIn(at);
    const { versionId } = await processing(token, 1, at);
    const big = new Uint8Array(4 * 1024 * 1024);
    big.set(webp);

    const res = await post(token, versionId, "1", form(big, ""));

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("E-VALIDATION");
    expect(await count("pages", versionId)).toBe(0);
  });

  it("画像が WebP でなければ 400 E-VALIDATION（multipart を読んで service に渡す）", async () => {
    const at = new Date();
    const token = await signIn(at);
    const { versionId } = await processing(token, 1, at);

    const res = await post(
      token,
      versionId,
      "1",
      form(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), "文字"),
    );

    expect(res.status).toBe(400);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await count("pages", versionId)).toBe(0);
  });

  it("ログインしていなければ 401 E-UNAUTHENTICATED", async () => {
    const res = await postPage(
      new NextRequest("http://localhost/api/book-versions/x/pages/1", {
        method: "POST",
        body: form(webp, ""),
      }),
      { params: Promise.resolve({ versionId: "x", page: "1" }) },
    );

    expect(res.status).toBe(401);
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
    await pages(token, replaced.data.versionId, {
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
    await pages(token, replaced.data.versionId, {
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
    await pages(token, first.data.versionId, { 1: "途中" });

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
    await pages(token, old.data.versionId, { 1: "途中" });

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
    await pages(token, replaced.data.versionId, {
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

  it("TC-46 #6 追加（前の版なし）で失敗した冊は、API-23 で books[].status = failed、hasActiveVersion = false", async () => {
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

    const result = await getProperty(token, a, { now });

    expect(result.ok && result.data.books).toEqual([
      {
        id: started.data.bookId,
        name: "設備利用ガイド",
        status: "failed",
        hasActiveVersion: false,
        fileName: "設備利用ガイド.pdf",
        pageCount: 1,
        updatedAt: now.toISOString(),
      },
    ]);
  });
});

describe("API-23 冊の一覧", () => {
  it("冊は名前順。表示に使う版は、取り込み中か失敗の版があればそれ、無ければ反映済みの版", async () => {
    const token = await signIn();
    const a = await property();
    const later = new Date(now.getTime() + 60_000);
    // 反映済みだけの冊
    const ready = await readyBook(token, a, "入居のしおり", { 1: "本文" });
    // 反映済み V1 があり、V2 を差し替え中の冊
    const busy = await readyBook(token, a, "設備利用ガイド", { 1: "本文" });
    const replaced = await startBookReplacement(
      token,
      {
        bookId: busy.bookId,
        fileName: "設備利用ガイド_v2.pdf",
        fileSize: 1000,
        pageCount: 2,
      },
      { now: later },
    );
    if (!replaced.ok) throw new Error("差し替えを始められませんでした");

    const result = await getProperty(token, a, { now: later });

    expect(result.ok && result.data.books).toEqual([
      {
        id: ready.bookId,
        name: "入居のしおり",
        status: "ready",
        hasActiveVersion: true,
        fileName: "設備利用ガイド.pdf",
        pageCount: 1,
        updatedAt: now.toISOString(),
      },
      {
        id: busy.bookId,
        name: "設備利用ガイド",
        status: "processing",
        hasActiveVersion: true,
        fileName: "設備利用ガイド_v2.pdf",
        pageCount: 2,
        updatedAt: later.toISOString(),
      },
    ]);
  });

  it("冊が無ければ books は空", async () => {
    const token = await signIn();
    const a = await property();

    const result = await getProperty(token, a, { now });

    expect(result.ok && result.data.books).toEqual([]);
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

describe("TC-51 完了の確かめ", () => {
  it("TC-51 #2 p.1・p.3 だけで完了すると E-CONFLICT と details.missingPages = [2]。版は processing のまま", async () => {
    const token = await signIn();
    const a = await property();
    const started = await startBookAddition(
      token,
      { propertyId: a, name: "設備利用ガイド", ...file, pageCount: 3 },
      { now },
    );
    if (!started.ok) throw new Error("始められませんでした");
    await pages(token, started.data.versionId, { 1: "一", 3: "三" });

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
