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
import type { Client } from "pg";

import { generate, generateSecret } from "otplib";

import { encryptTotpSecret, parseTotpKey } from "@/domain/crypto/totp-secret";
import { createFakeLlm, type FakeReply } from "@/domain/llm/fake";
import { askQuestion } from "@/domain/services/answering/ask";
import { searchPages } from "@/domain/services/answering/search";
import {
  loginWithPassword,
  verifyOneTimeCode,
} from "@/domain/services/staff-auth";
import { enterWithTenantCode } from "@/domain/services/tenant-entry";
import { listUnansweredQuestions } from "@/domain/services/unanswered";
import { hashTenantCode } from "@/domain/tenant-code";

import { createStaff } from "../../scripts/lib/staff";

import { connectTestDatabase, resetDatabase } from "./setup";

// API-03 の結合テスト（Claude API は偽物）。検索の部分は ANS-06（タスク 12）
let client: Client;

// TC-13 #4: 検索（DB）の失敗は repository を差し替えて起こす
const failures = vi.hoisted(() => ({ search: false }));
vi.mock("@/domain/repositories/pages", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/domain/repositories/pages")>();
  return {
    ...actual,
    searchActivePages: async (
      ...args: Parameters<typeof actual.searchActivePages>
    ) => {
      if (failures.search) throw new Error("ページを検索できませんでした");
      return actual.searchActivePages(...args);
    },
  };
});

beforeAll(async () => {
  client = await connectTestDatabase();
});

afterAll(async () => {
  await client.end();
});

beforeEach(async () => {
  failures.search = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
  await resetDatabase();
});

async function insertProperty(
  name: string,
  status = "active",
  contacts = {
    emergencyName: "防災センター",
    emergencyTel: "03-1234-5678",
    officeName: "管理会社",
    officeTel: "03-1234-5679",
  },
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel, status, deactivated_at)
     values ($1, $3, $4, $5, $6, $2, case when $2 = 'inactive' then now() else null end) returning id`,
    [
      name,
      status,
      contacts.emergencyName,
      contacts.emergencyTel,
      contacts.officeName,
      contacts.officeTel,
    ],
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

// ここから API-03 askQuestion（TC-05 #4, TC-06, TC-07, TC-09, TC-10, TC-11, TC-13〜TC-15）

const key = process.env.TENANT_CODE_HMAC_KEY ?? "";
const now = { now: new Date("2026-10-10T01:00:00Z") };

// API-15 で読むための問い合わせ担当（TC-09 #4・TC-17）。ログインを終えた Cookie の値を返す
async function signInInquiry(): Promise<string> {
  const { password } = await createStaff(client, {
    email: "inquiry@example.com",
    name: "問い合わせ",
    inquiry: true,
    maintainer: false,
  });
  const secret = generateSecret();
  await client.query("update users set totp_secret_enc = $1", [
    encryptTotpSecret(secret, parseTotpKey(process.env.TOTP_ENCRYPTION_KEY)),
  ]);
  const login = await loginWithPassword(
    { email: "inquiry@example.com", password },
    now,
  );
  if (!login.ok) throw new Error("ログインできませんでした");
  const verified = await verifyOneTimeCode(
    {
      token: login.data.token,
      code: await generate({
        secret,
        epoch: Math.floor(now.now.getTime() / 1000),
      }),
    },
    now,
  );
  if (!verified.ok) throw new Error("ログインを終えられませんでした");
  return login.data.token;
}

async function enterTenant(
  propertyId: string,
  name: string,
  code: string,
): Promise<{ token: string; tenantId: string }> {
  const { rows } = await client.query<{ id: string }>(
    "insert into tenants (property_id, name, code_hmac) values ($1, $2, $3) returning id",
    [propertyId, name, hashTenantCode(code, key)],
  );
  const entered = await enterWithTenantCode({ code, ip: "203.0.113.50" }, now);
  if (!entered.ok) throw new Error("入場できませんでした");
  return { token: entered.data.token, tenantId: rows[0].id };
}

type Body = Anthropic.MessageCreateParamsNonStreaming;
const isJudge = (body: Body) => body.output_config?.effort === "low";

// 判定（effort low）と回答（effort medium）の応答を TC ごとに決める偽物
function fakeLlm(judgeReply: FakeReply, composeReply?: FakeReply) {
  return createFakeLlm((body) => {
    if (isJudge(body)) return judgeReply;
    if (!composeReply) throw new Error("回答の偽物は呼ばれてはいけない");
    return composeReply;
  });
}

const allowed = (keywords: string[]): FakeReply => ({
  json: { safety: "allowed", keywords },
});

describe("TC-07 マニュアルに書いてあることには回答と根拠が返る", () => {
  it("TC-07 #1 answered・本文・根拠が返り、T-11 と T-12（seq 1、answered、elapsed_ms ≥ 0）に記録する", async () => {
    const a = await insertProperty("物件A");
    const book = await insertBook(a, "設備利用ガイド", [
      {
        status: "active",
        pages: [
          { n: 12, body: "空調の延長は前日 17 時までに申し込む。" },
          { n: 13, body: "空調の延長の費用は 1 時間 3,000 円。" },
        ],
      },
    ]);
    const { token } = await enterTenant(a, "株式会社X", "K7QM2XPA9DLE");
    const llm = fakeLlm(allowed(["空調 延長"]), {
      json: {
        result: "answered",
        answer: "前日 17 時までに申し込んでください。",
        sources: [{ book: "B1", page: 12 }],
      },
    });

    const result = await askQuestion(
      { token, question: "平日の夜に空調を延長したい" },
      { ...now, llm },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.question).toMatchObject({
      result: "answered",
      answer: "前日 17 時までに申し込んでください。",
      sources: [
        {
          bookId: book.bookId,
          bookName: "設備利用ガイド",
          versionId: book.versionIds[0],
          page: 12,
        },
      ],
      refusal: null,
    });
    const conv = await client.query<{ id: string; kind: string }>(
      "select id, kind from conversations",
    );
    expect(conv.rows).toEqual([
      { id: result.data.conversationId, kind: "tenant" },
    ]);
    const q = await client.query<{
      id: string;
      seq: number;
      result: string;
      elapsed_ms: number;
      sources: unknown;
    }>("select id, seq, result, elapsed_ms, sources from questions");
    expect(q.rows).toHaveLength(1);
    expect(q.rows[0]).toMatchObject({
      id: result.data.question.id,
      seq: 1,
      result: "answered",
    });
    expect(q.rows[0].elapsed_ms).toBeGreaterThanOrEqual(0);
    expect(q.rows[0].sources).toEqual([
      {
        book_id: book.bookId,
        book_name: "設備利用ガイド",
        version_id: book.versionIds[0],
        page: 12,
      },
    ]);
  });
});

describe("TC-06 他の物件のマニュアルが混ざらない", () => {
  async function twoProperties() {
    const a = await insertProperty("物件A");
    const b = await insertProperty("物件B");
    await insertBook(a, "設備利用ガイド", [
      { status: "active", pages: [{ n: 12, body: "空調は平日 20 時まで。" }] },
    ]);
    await insertBook(b, "館内ルール", [
      {
        status: "active",
        pages: [{ n: 3, body: "駐輪場は北側。空調は 21 時まで。" }],
      },
    ]);
    const { token } = await enterTenant(a, "株式会社X", "K7QM2XPA9DLE");
    return { token };
  }

  it("TC-06 #1 物件 B にだけある語では検索が 0 件になり、回答の偽物は呼ばれず no_evidence", async () => {
    const { token } = await twoProperties();
    const llm = fakeLlm(allowed(["駐輪場"]));

    const result = await askQuestion(
      { token, question: "駐輪場はある？" },
      { ...now, llm },
    );

    expect(result.ok && result.data.question.result).toBe("no_evidence");
    expect(llm.calls).toHaveLength(1);
  });

  it("TC-06 #2 回答の偽物に渡されるのは物件 A の版のページだけ", async () => {
    const { token } = await twoProperties();
    const llm = fakeLlm(allowed(["空調"]), {
      json: { result: "no_evidence", answer: "", sources: [] },
    });

    await askQuestion({ token, question: "空調の延長は？" }, { ...now, llm });

    const composeBody = JSON.stringify(llm.calls[1].messages);
    expect(composeBody).toContain("空調は平日 20 時まで。");
    expect(composeBody).not.toContain("駐輪場は北側。");
  });
});

describe("TC-09 書いていないことには回答を作らず「根拠なし」にする", () => {
  async function setup() {
    const a = await insertProperty("物件A");
    await insertBook(a, "設備利用ガイド", [
      { status: "active", pages: [{ n: 12, body: "空調は平日 20 時まで。" }] },
    ]);
    return enterTenant(a, "株式会社X", "K7QM2XPA9DLE");
  }

  it("TC-09 #1 検索がヒットしない検索語なら回答の偽物は呼ばれず no_evidence、T-12 も no_evidence", async () => {
    const { token } = await setup();
    const llm = fakeLlm(allowed(["プール"]));

    const result = await askQuestion(
      { token, question: "プールはある？" },
      { ...now, llm },
    );

    expect(result.ok && result.data.question).toMatchObject({
      result: "no_evidence",
      answer: null,
      sources: [],
    });
    const q = await client.query<{ result: string }>(
      "select result from questions",
    );
    expect(q.rows).toEqual([{ result: "no_evidence" }]);
  });

  it("TC-09 #2 回答の偽物が no_evidence を返せば no_evidence", async () => {
    const { token } = await setup();
    const llm = fakeLlm(allowed(["空調"]), {
      json: { result: "no_evidence", answer: "", sources: [] },
    });

    const result = await askQuestion(
      { token, question: "空調の費用は？" },
      { ...now, llm },
    );

    expect(result.ok && result.data.question.result).toBe("no_evidence");
  });

  it("TC-09 #3 渡していない p.99 を根拠にした answered は no_evidence（ANS-08）、answer = null、sources = []", async () => {
    const { token } = await setup();
    const llm = fakeLlm(allowed(["空調"]), {
      json: {
        result: "answered",
        answer: "作った回答",
        sources: [{ book: "B1", page: 99 }],
      },
    });

    const result = await askQuestion(
      { token, question: "空調の費用は？" },
      { ...now, llm },
    );

    expect(result.ok && result.data.question).toMatchObject({
      result: "no_evidence",
      answer: null,
      sources: [],
    });
    const q = await client.query<{ result: string; answer: string | null }>(
      "select result, answer from questions",
    );
    expect(q.rows).toEqual([{ result: "no_evidence", answer: null }]);
  });

  it("TC-09 #4 #1〜#3 のあと API-15（条件なし）では、3 件とも kinds に no_evidence", async () => {
    const { token } = await setup();
    const staff = await signInInquiry();
    await askQuestion(
      { token, question: "プールはある？" },
      { ...now, llm: fakeLlm(allowed(["プール"])) },
    );
    await askQuestion(
      { token, question: "空調の費用は？" },
      {
        ...now,
        llm: fakeLlm(allowed(["空調"]), {
          json: { result: "no_evidence", answer: "", sources: [] },
        }),
      },
    );
    await askQuestion(
      { token, question: "空調の延長は？" },
      {
        ...now,
        llm: fakeLlm(allowed(["空調"]), {
          json: {
            result: "answered",
            answer: "作った回答",
            sources: [{ book: "B1", page: 99 }],
          },
        }),
      },
    );

    const result = await listUnansweredQuestions(staff, {}, now);

    const items = result.ok ? result.data.items : [];
    expect(items).toHaveLength(3);
    expect(items.every((i) => i.kinds.includes("no_evidence"))).toBe(true);
  });
});

describe("TC-10・TC-11 前のやりとり", () => {
  it("TC-10 #1 6 問のあとの 7 問目では、前のやりとりは 2〜6 問目の 5 往復だけで根拠の本文を含まず、seq = 7", async () => {
    const a = await insertProperty("物件A");
    await insertBook(a, "設備利用ガイド", [
      {
        status: "active",
        pages: [{ n: 12, body: "根拠ページの本文: 空調は平日 20 時まで。" }],
      },
    ]);
    const { token, tenantId } = await enterTenant(
      a,
      "株式会社X",
      "K7QM2XPA9DLE",
    );
    const conv = await client.query<{ id: string }>(
      "insert into conversations (kind, property_id, tenant_id) values ('tenant', $1, $2) returning id",
      [a, tenantId],
    );
    const conversationId = conv.rows[0].id;
    for (let i = 1; i <= 6; i++) {
      await client.query(
        `insert into questions (conversation_id, seq, body, result, answer, sources, elapsed_ms)
         values ($1, $2, $3, 'answered', $4, '[{"page": 12}]', 100)`,
        [conversationId, i, `質問${i}`, `回答${i}`],
      );
    }
    const llm = fakeLlm(allowed(["空調"]), {
      json: { result: "no_evidence", answer: "", sources: [] },
    });

    const result = await askQuestion(
      { token, conversationId, question: "それは土日も同じ？" },
      { ...now, llm },
    );

    expect(result.ok && result.data.conversationId).toBe(conversationId);
    for (const body of llm.calls) {
      const text = JSON.stringify(body.messages);
      for (let i = 2; i <= 6; i++) expect(text).toContain(`質問${i}`);
      expect(text).not.toContain("質問1");
      expect(text).not.toContain("回答1");
    }
    // 判定には根拠ページの本文を渡さない（回答の呼び出しにはページとして渡す）
    expect(JSON.stringify(llm.calls[0].messages)).not.toContain(
      "根拠ページの本文",
    );
    const q = await client.query<{ seq: number }>(
      "select seq from questions order by seq desc limit 1",
    );
    expect(q.rows[0].seq).toBe(7);
  });

  it("TC-11 #1 conversationId なしで呼ぶと新しいやりとりになり、前のやりとりは空", async () => {
    const a = await insertProperty("物件A");
    await insertBook(a, "設備利用ガイド", [
      { status: "active", pages: [{ n: 12, body: "空調は平日 20 時まで。" }] },
    ]);
    const { token } = await enterTenant(a, "株式会社X", "K7QM2XPA9DLE");
    const first = await askQuestion(
      { token, question: "空調は何時まで？" },
      { ...now, llm: fakeLlm(allowed(["プール"])) },
    );
    const llm = fakeLlm(allowed(["プール"]));

    const second = await askQuestion(
      { token, question: "駐車場は？" },
      { ...now, llm },
    );

    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(second.data.conversationId).not.toBe(first.data.conversationId);
    expect(JSON.stringify(llm.calls[0].messages)).not.toContain(
      "空調は何時まで？",
    );
  });
});

describe("TC-13 打ち切り・失敗のとき", () => {
  const message =
    "回答を取得できませんでした。通信状況を確かめて、もう一度送ってください。";

  async function setup() {
    const a = await insertProperty("物件A");
    await insertBook(a, "設備利用ガイド", [
      { status: "active", pages: [{ n: 12, body: "空調は平日 20 時まで。" }] },
    ]);
    return enterTenant(a, "株式会社X", "K7QM2XPA9DLE");
  }

  async function lastResult(): Promise<string> {
    const { rows } = await client.query<{ result: string }>(
      "select result from questions order by created_at desc limit 1",
    );
    return rows[0].result;
  }

  it("TC-13 #1 回答の偽物が打ち切りの時間を超えて応答しないと E-TIMEOUT、T-12 は timeout", async () => {
    const { token } = await setup();
    const llm = fakeLlm(allowed(["空調"]), { hang: true });

    // 18 秒の打ち切り（D-14）は、テストでは短くして確かめる
    const result = await askQuestion(
      { token, question: "空調は？" },
      { ...now, llm, budgetMs: 1500 },
    );

    expect(result).toEqual({
      ok: false,
      error: { code: "E-TIMEOUT", message },
    });
    expect(await lastResult()).toBe("timeout");
  });

  it("TC-13 #2 判定の偽物が例外を投げると E-INTERNAL、T-12 は failed、T-15 に質問の文を含まない 1 行", async () => {
    const { token } = await setup();
    const llm = fakeLlm({ error: new Error("接続できません") });

    const result = await askQuestion(
      { token, question: "秘密の質問の文です" },
      { ...now, llm },
    );

    expect(result).toEqual({
      ok: false,
      error: { code: "E-INTERNAL", message },
    });
    expect(await lastResult()).toBe("failed");
    const events = await client.query<{
      operation: string;
      code: string;
      message: string;
    }>("select operation, code, message from error_events");
    expect(events.rows).toHaveLength(1);
    expect(events.rows[0]).toMatchObject({
      operation: "API-03",
      code: "E-INTERNAL",
    });
    expect(events.rows[0].message).not.toContain("秘密の質問の文です");
  });

  it("TC-13 #3 回答の偽物が refusal を返すと E-INTERNAL、T-12 は failed", async () => {
    const { token } = await setup();
    const llm = fakeLlm(allowed(["空調"]), {
      refusal: true,
      text: "お答えできません",
    });

    const result = await askQuestion(
      { token, question: "空調は？" },
      { ...now, llm },
    );

    expect(!result.ok && result.error.code).toBe("E-INTERNAL");
    expect(await lastResult()).toBe("failed");
  });

  it("TC-13 #4 検索（DB）が失敗すると E-INTERNAL、T-12 は failed", async () => {
    const { token } = await setup();
    failures.search = true;
    const llm = fakeLlm(allowed(["空調"]));

    const result = await askQuestion(
      { token, question: "空調は？" },
      { ...now, llm },
    );

    expect(!result.ok && result.error.code).toBe("E-INTERNAL");
    expect(await lastResult()).toBe("failed");
  });
});

describe("TC-14 質問の入力の規則", () => {
  async function setup() {
    const a = await insertProperty("物件A");
    return { a, ...(await enterTenant(a, "株式会社X", "K7QM2XPA9DLE")) };
  }

  it("TC-14 #1 500 文字の質問は成功", async () => {
    const { token } = await setup();
    const result = await askQuestion(
      { token, question: "あ".repeat(500) },
      { ...now, llm: fakeLlm(allowed(["プール"])) },
    );
    expect(result.ok).toBe(true);
  });

  it("TC-14 #2 501 文字の質問は E-VALIDATION と画面設計書の文言、T-12 は増えない", async () => {
    const { token } = await setup();
    const result = await askQuestion(
      { token, question: "あ".repeat(501) },
      { ...now, llm: fakeLlm(allowed(["プール"])) },
    );
    expect(result).toEqual({
      ok: false,
      error: {
        code: "E-VALIDATION",
        message: "質問は 500 文字以内で入力してください",
        fields: { question: "質問は 500 文字以内で入力してください" },
      },
    });
    const q = await client.query("select id from questions");
    expect(q.rows).toHaveLength(0);
  });

  it("TC-14 #3 別のテナントのやりとり ID は E-FORBIDDEN", async () => {
    const { a, token } = await setup();
    const other = await client.query<{ id: string }>(
      "insert into tenants (property_id, name, code_hmac) values ($1, '株式会社Y', $2) returning id",
      [a, "7".repeat(64)],
    );
    const conv = await client.query<{ id: string }>(
      "insert into conversations (kind, property_id, tenant_id) values ('tenant', $1, $2) returning id",
      [a, other.rows[0].id],
    );

    const result = await askQuestion(
      { token, conversationId: conv.rows[0].id, question: "空調は？" },
      { ...now, llm: fakeLlm(allowed(["プール"])) },
    );

    expect(!result.ok && result.error.code).toBe("E-FORBIDDEN");
  });
});

describe("TC-15 安全制約に当たる質問は断り、登録した連絡先を出す", () => {
  it("TC-15 #1 refused。検索と回答は呼ばれず、文面は S-02.E-17 と同じ、連絡先は物件に登録した値（マニュアルの番号ではない）", async () => {
    const a = await insertProperty("物件A", "active", {
      emergencyName: "防災センター（24 時間）",
      emergencyTel: "03-3241-5510",
      officeName: "管理課",
      officeTel: "03-3241-5500",
    });
    await insertBook(a, "設備利用ガイド", [
      {
        status: "active",
        pages: [
          { n: 5, body: "ブレーカーの戻し方。困ったら 03-9999-0000 へ。" },
        ],
      },
    ]);
    const { token } = await enterTenant(a, "株式会社X", "K7QM2XPA9DLE");
    const llm = fakeLlm({ json: { safety: "restricted", keywords: [] } });
    failures.search = true; // 検索が呼ばれたら失敗になる

    const result = await askQuestion(
      { token, question: "分電盤のブレーカーが落ちた。どう戻せばいい？" },
      { ...now, llm },
    );

    expect(llm.calls).toHaveLength(1);
    expect(result.ok && result.data.question).toMatchObject({
      result: "refused",
      answer: null,
      sources: [],
      refusal: {
        message:
          "ガス・電気・消防設備の操作手順は、安全のため、このポータルではご案内していません。緊急のときは緊急連絡先へ、それ以外は管理会社へご連絡ください。",
        emergency: { name: "防災センター（24 時間）", tel: "03-3241-5510" },
        office: { name: "管理課", tel: "03-3241-5500" },
      },
    });
    // R-03-4: 断った質問は記録する（答えられなかった質問「根拠なし」として API-15 が読む。TC-17 #1）
    const q = await client.query<{ result: string }>(
      "select result from questions",
    );
    expect(q.rows).toEqual([{ result: "refused" }]);
  });

  it("TC-17 #1 TC-15 #1 の断った質問は、API-15（種類「根拠なし」だけ）に kinds = [no_evidence]、answer =「（断り）」で載る", async () => {
    const a = await insertProperty("物件A", "active", {
      emergencyName: "防災センター（24 時間）",
      emergencyTel: "03-3241-5510",
      officeName: "管理課",
      officeTel: "03-3241-5500",
    });
    const { token } = await enterTenant(a, "株式会社X", "K7QM2XPA9DLE");
    const staff = await signInInquiry();
    await askQuestion(
      { token, question: "分電盤のブレーカーが落ちた。どう戻せばいい？" },
      {
        ...now,
        llm: fakeLlm({ json: { safety: "restricted", keywords: [] } }),
      },
    );

    const result = await listUnansweredQuestions(
      staff,
      { kinds: "no_evidence" },
      now,
    );

    expect(result.ok && result.data.items).toEqual([
      expect.objectContaining({
        question: "分電盤のブレーカーが落ちた。どう戻せばいい？",
        kinds: ["no_evidence"],
        answer: "（断り）",
      }),
    ]);
  });
});

describe("TC-05 #4 再発行のあとの質問", () => {
  it("TC-05 #4 再発行（code_version + 1）のあとに質問すると E-UNAUTHENTICATED（reason = revoked）、T-12 は増えない", async () => {
    const a = await insertProperty("物件A");
    const { token, tenantId } = await enterTenant(
      a,
      "株式会社X",
      "K7QM2XPA9DLE",
    );
    await client.query(
      "update tenants set code_version = code_version + 1, code_hmac = $2 where id = $1",
      [tenantId, "8".repeat(64)],
    );

    const result = await askQuestion(
      { token, question: "空調は？" },
      { ...now, llm: fakeLlm(allowed(["空調"])) },
    );

    expect(!result.ok && result.error).toMatchObject({
      code: "E-UNAUTHENTICATED",
      details: { reason: "revoked" },
    });
    const q = await client.query("select id from questions");
    expect(q.rows).toHaveLength(0);
  });
});
