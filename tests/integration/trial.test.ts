import { readFileSync } from "node:fs";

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
import { createFakeMail } from "@/domain/mail/fake";
import { askQuestion, askTrialQuestion } from "@/domain/services/answering/ask";
import {
  completeBookVersion,
  startBookAddition,
  startBookReplacement,
} from "@/domain/services/books";
import { createHandoff } from "@/domain/services/handoff";
import { receivePage } from "@/domain/services/ingest";
import {
  loginWithPassword,
  verifyOneTimeCode,
} from "@/domain/services/staff-auth";
import { enterWithTenantCode } from "@/domain/services/tenant-entry";
import { hashTenantCode } from "@/domain/tenant-code";

import { createStaff } from "../../scripts/lib/staff";

import { connectTestDatabase, resetDatabase } from "./setup";

// F-11 / API-04 試し質問（R-11-1・R-11-2）。Claude API は偽物、時計は引数で渡す
let client: Client;
const totpKey = parseTotpKey(process.env.TOTP_ENCRYPTION_KEY);
const hmacKey = process.env.TENANT_CODE_HMAC_KEY ?? "";
const now = new Date("2026-10-11T03:00:00Z");
const webp = Uint8Array.from(readFileSync("db/seed/demo-pages/p1-1.webp"));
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

async function signIn(
  email = `staff-${Math.random().toString(36).slice(2)}@example.com`,
): Promise<{ token: string; userId: string }> {
  const { password } = await createStaff(client, {
    email,
    name: "職員",
    inquiry: false,
    maintainer: true,
  });
  const secret = generateSecret();
  const { rows } = await client.query<{ id: string }>(
    "update users set totp_secret_enc = $2 where email = $1 returning id",
    [email, encryptTotpSecret(secret, totpKey)],
  );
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
  return { token: login.data.token, userId: rows[0].id };
}

async function property(name = "物件A"): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel)
     values ($1, '防災センター', '03-1234-5678', '管理課', '03-1234-5679') returning id`,
    [name],
  );
  return rows[0].id;
}

// 版を作ってページを API-31 で入れ、反映済みにする（V1 / 差し替えの V2）
async function fill(
  token: string,
  versionId: string,
  bodies: Record<number, string>,
) {
  for (const [n, body] of Object.entries(bodies)) {
    const sent = await receivePage(
      token,
      { versionId, page: n, image: webp, pdfText: "" },
      {
        now,
        llm: createFakeLlm(() => ({ json: { text: body, queries: [] } })),
      },
    );
    if (!sent.ok)
      throw new Error(`ページを送れませんでした: ${sent.error.code}`);
  }
  const done = await completeBookVersion(
    token,
    { versionId, outcome: "completed" },
    { now },
  );
  if (!done.ok) throw new Error("反映できませんでした");
}

async function readyBook(
  token: string,
  propertyId: string,
  bodies: Record<number, string>,
): Promise<{ bookId: string; versionId: string }> {
  const started = await startBookAddition(
    token,
    {
      propertyId,
      name: "設備利用ガイド",
      ...file,
      pageCount: Object.keys(bodies).length,
    },
    { now },
  );
  if (!started.ok) throw new Error("追加を始められませんでした");
  await fill(token, started.data.versionId, bodies);
  return started.data;
}

async function enterTenant(propertyId: string, ip = "203.0.113.160") {
  await client.query(
    "insert into tenants (property_id, name, code_hmac) values ($1, 'テナント', $2) on conflict do nothing",
    [propertyId, hashTenantCode("K7QM2XPA9DLE", hmacKey)],
  );
  const entered = await enterWithTenantCode(
    { code: "K7QM2XPA9DLE", ip },
    { now },
  );
  if (!entered.ok) throw new Error("入場できませんでした");
  return entered.data.token;
}

// 判定は keywords を返し、回答は渡されたページの最初の 1 つを根拠にする。回答に渡した指示文を prompts に残す
function answeringLlm(keywords: string[]) {
  const prompts: string[] = [];
  const llm = createFakeLlm(
    (body: Anthropic.MessageCreateParamsNonStreaming) => {
      if (body.output_config?.effort === "low") {
        return { json: { safety: "allowed", keywords } };
      }
      const text = body.messages
        .flatMap((m) =>
          typeof m.content === "string"
            ? [m.content]
            : m.content.flatMap((b) => (b.type === "text" ? [b.text] : [])),
        )
        .join("\n");
      prompts.push(text);
      const first = /<page book="(B\d+)"[^>]* page="(\d+)">/.exec(text);
      return {
        json: {
          result: "answered",
          answer: "回答",
          sources: first ? [{ book: first[1], page: Number(first[2]) }] : [],
        },
      };
    },
  );
  return { llm, prompts };
}

describe("TC-53 試し質問はテナントと同じ規則で答える", () => {
  it("TC-53 #1 同じ質問をテナント（API-03）と保守担当（API-04）で送ると、result・根拠・回答に渡されたページが同じ。T-11 は kind = trial、user_id = その職員", async () => {
    const staff = await signIn();
    const a = await property();
    await readyBook(staff.token, a, {
      1: "空調の延長は前日 17 時までに申し込む",
      2: "ごみの出し方",
    });
    const tenantToken = await enterTenant(a);
    const asTenant = answeringLlm(["空調"]);
    const asStaff = answeringLlm(["空調"]);

    const tenant = await askQuestion(
      { token: tenantToken, question: "空調の延長は？" },
      { now, llm: asTenant.llm },
    );
    const trial = await askTrialQuestion(
      { token: staff.token, propertyId: a, question: "空調の延長は？" },
      { now, llm: asStaff.llm },
    );

    if (!tenant.ok || !trial.ok) throw new Error("回答を得られませんでした");
    expect(trial.data.question.result).toBe(tenant.data.question.result);
    expect(trial.data.question.result).toBe("answered");
    expect(trial.data.question.sources).toEqual(tenant.data.question.sources);
    expect(asStaff.prompts).toEqual(asTenant.prompts);
    const { rows } = await client.query(
      "select kind, property_id, user_id, tenant_id from conversations where id = $1",
      [trial.data.conversationId],
    );
    expect(rows).toEqual([
      { kind: "trial", property_id: a, user_id: staff.userId, tenant_id: null },
    ]);
  });

  it("断りは物件の連絡先つき、続けて送ると同じやりとりに記録する", async () => {
    const staff = await signIn();
    const a = await property();
    const refusing = createFakeLlm(() => ({
      json: { safety: "restricted", keywords: [] },
    }));

    const first = await askTrialQuestion(
      { token: staff.token, propertyId: a, question: "ブレーカーの戻し方は？" },
      { now, llm: refusing },
    );
    if (!first.ok) throw new Error("回答を得られませんでした");
    const second = await askTrialQuestion(
      {
        token: staff.token,
        propertyId: a,
        conversationId: first.data.conversationId,
        question: "分電盤はどこ？",
      },
      { now, llm: refusing },
    );

    expect(first.data.question.result).toBe("refused");
    expect(first.data.question.refusal?.emergency).toEqual({
      name: "防災センター",
      tel: "03-1234-5678",
    });
    expect(second.ok && second.data.conversationId).toBe(
      first.data.conversationId,
    );
    const { rows } = await client.query(
      "select seq, body from questions where conversation_id = $1 order by seq",
      [first.data.conversationId],
    );
    expect(rows).toEqual([
      { seq: 1, body: "ブレーカーの戻し方は？" },
      { seq: 2, body: "分電盤はどこ？" },
    ]);
  });

  it("TC-53 #2 無効な物件・無い物件・ID の形でない物件は E-NOT-FOUND", async () => {
    const staff = await signIn();
    const b = await property("物件B");
    await client.query(
      "update properties set status = 'inactive', deactivated_at = now() where id = $1",
      [b],
    );
    const llm = answeringLlm(["空調"]).llm;

    const results = [
      await askTrialQuestion(
        { token: staff.token, propertyId: b, question: "空調は？" },
        { now, llm },
      ),
      await askTrialQuestion(
        {
          token: staff.token,
          propertyId: "00000000-0000-4000-8000-000000000000",
          question: "空調は？",
        },
        { now, llm },
      ),
      await askTrialQuestion(
        { token: staff.token, propertyId: "abc", question: "空調は？" },
        { now, llm },
      ),
    ];

    expect(results.map((r) => r.ok || r.error.code)).toEqual([
      "E-NOT-FOUND",
      "E-NOT-FOUND",
      "E-NOT-FOUND",
    ]);
    expect(llm.calls).toHaveLength(0);
  });

  it("TC-53 #3 他の職員の試し質問・テナントのやりとり・別の物件のやりとりの ID は E-FORBIDDEN", async () => {
    const mine = await signIn();
    const other = await signIn();
    const a = await property("物件A");
    const b = await property("物件B");
    const refusing = createFakeLlm(() => ({
      json: { safety: "restricted", keywords: [] },
    }));
    const theirs = await askTrialQuestion(
      { token: other.token, propertyId: a, question: "質問" },
      { now, llm: refusing },
    );
    const ownOnA = await askTrialQuestion(
      { token: mine.token, propertyId: a, question: "質問" },
      { now, llm: refusing },
    );
    const tenantToken = await enterTenant(a);
    const tenant = await askQuestion(
      { token: tenantToken, question: "質問" },
      { now, llm: refusing },
    );
    if (!theirs.ok || !ownOnA.ok || !tenant.ok)
      throw new Error("準備できませんでした");

    const ask = (propertyId: string, conversationId: string) =>
      askTrialQuestion(
        { token: mine.token, propertyId, conversationId, question: "続き" },
        { now, llm: refusing },
      );
    const results = [
      await ask(a, theirs.data.conversationId),
      await ask(a, tenant.data.conversationId),
      await ask(b, ownOnA.data.conversationId),
    ];

    expect(results.map((r) => r.ok || r.error.code)).toEqual([
      "E-FORBIDDEN",
      "E-FORBIDDEN",
      "E-FORBIDDEN",
    ]);
  });

  it("TC-53 #4 試し質問のやりとりをテナントの API-07 に渡すと E-FORBIDDEN", async () => {
    const staff = await signIn();
    const a = await property();
    const trial = await askTrialQuestion(
      { token: staff.token, propertyId: a, question: "質問" },
      {
        now,
        llm: createFakeLlm(() => ({
          json: { safety: "restricted", keywords: [] },
        })),
      },
    );
    if (!trial.ok) throw new Error("準備できませんでした");
    const tenantToken = await enterTenant(a);

    const result = await createHandoff(
      {
        token: tenantToken,
        conversationId: trial.data.conversationId,
        form: {
          name: "山本 彩",
          dept: "総務部",
          tel: "090-1234-5678",
          email: "yamamoto@aoba.example.jp",
          callback: "tel",
        },
      },
      { now, mail: createFakeMail() },
    );

    expect(result.ok || result.error.code).toBe("E-FORBIDDEN");
  });

  it("501 文字の質問は E-VALIDATION（S-13.E-16 の文言）", async () => {
    const staff = await signIn();
    const a = await property();

    const result = await askTrialQuestion(
      { token: staff.token, propertyId: a, question: "あ".repeat(501) },
      { now, llm: answeringLlm([]).llm },
    );

    expect(result.ok || result.error).toEqual({
      code: "E-VALIDATION",
      message: "質問は 500 文字以内で入力してください",
      fields: { question: "質問は 500 文字以内で入力してください" },
    });
  });
});

describe("TC-54 差し替え後の試し質問は新しい版で答える", () => {
  it("TC-54 #1 V2 が反映済みなら、回答に渡されたページの版はすべて V2", async () => {
    const staff = await signIn();
    const a = await property();
    const v1 = await readyBook(staff.token, a, {
      1: "空調の延長は前日 17 時まで（旧）",
    });
    const replaced = await startBookReplacement(
      staff.token,
      { bookId: v1.bookId, ...file, pageCount: 1 },
      { now },
    );
    if (!replaced.ok) throw new Error("差し替えを始められませんでした");
    await fill(staff.token, replaced.data.versionId, {
      1: "空調の延長は前日 12 時まで（新）",
    });
    const { llm, prompts } = answeringLlm(["空調"]);

    const result = await askTrialQuestion(
      { token: staff.token, propertyId: a, question: "空調の延長は？" },
      { now, llm },
    );

    expect(
      result.ok && result.data.question.sources.map((s) => s.versionId),
    ).toEqual([replaced.data.versionId]);
    expect(prompts.join("\n")).toContain("（新）");
    expect(prompts.join("\n")).not.toContain("（旧）");
  });
});
