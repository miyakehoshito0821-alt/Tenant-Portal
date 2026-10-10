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
import { generate, generateSecret } from "otplib";
import type { Client } from "pg";

import { GET } from "@/app/api/unanswered-questions.csv/route";
import { encryptTotpSecret, parseTotpKey } from "@/domain/crypto/totp-secret";
import {
  loginWithPassword,
  verifyOneTimeCode,
} from "@/domain/services/staff-auth";
import { listUnansweredQuestions } from "@/domain/services/unanswered";

import { createStaff } from "../../scripts/lib/staff";

import { connectTestDatabase, resetDatabase } from "./setup";

// TC-30 CSV で書き出す（API-16）
let client: Client;
const totpKey = parseTotpKey(process.env.TOTP_ENCRYPTION_KEY);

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
    inquiry: true,
    maintainer: false,
  });
  const secret = generateSecret();
  await client.query("update users set totp_secret_enc = $2 where email = $1", [
    email,
    encryptTotpSecret(secret, totpKey),
  ]);
  const now = new Date();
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

async function propertyConversation(
  name: string,
): Promise<{ propertyId: string; conversationId: string; tenantId: string }> {
  const p = await client.query<{ id: string }>(
    `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel)
     values ($1, '防災', '03-1234-5678', '管理', '03-1234-5679') returning id`,
    [name],
  );
  const t = await client.query<{ id: string }>(
    "insert into tenants (property_id, name, code_hmac) values ($1, '株式会社アオバ設計', md5(random()::text)) returning id",
    [p.rows[0].id],
  );
  const c = await client.query<{ id: string }>(
    "insert into conversations (kind, property_id, tenant_id) values ('tenant', $1, $2) returning id",
    [p.rows[0].id, t.rows[0].id],
  );
  return {
    propertyId: p.rows[0].id,
    conversationId: c.rows[0].id,
    tenantId: t.rows[0].id,
  };
}

async function get(query: string, token?: string): Promise<Response> {
  return GET(
    new NextRequest(`http://localhost/api/unanswered-questions.csv${query}`, {
      headers: token ? { cookie: `tp_staff=${token}` } : {},
    }),
  );
}

async function csvText(res: Response): Promise<{ bom: boolean; text: string }> {
  const bytes = new Uint8Array(await res.arrayBuffer());
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  return { bom, text: new TextDecoder().decode(bytes.slice(bom ? 3 : 0)) };
}

const today = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Tokyo",
}).format(new Date());

describe("TC-30 CSV で書き出す", () => {
  it("TC-30 #1 該当 250 件（物件 A）。BOM・見出し行・250 行（上限なし）・API-15 と同じ順・CRLF・連絡先の列なし・ファイル名", async () => {
    const token = await signIn();
    const a = await propertyConversation("物件A");
    const b = await propertyConversation("物件B");
    await client.query(
      `insert into questions (conversation_id, seq, body, result, elapsed_ms, created_at)
       select $1, i, '質問' || i, 'no_evidence', 10, now() - (i || ' minutes')::interval
       from generate_series(1, 250) as i`,
      [a.conversationId],
    );
    await client.query(
      "insert into questions (conversation_id, seq, body, result, elapsed_ms) values ($1, 1, '物件Bの質問', 'no_evidence', 10)",
      [b.conversationId],
    );

    const res = await get(`?property=${a.propertyId}`, token);

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("Content-Disposition")).toBe(
      `attachment; filename="unanswered_${today}.csv"`,
    );
    const { bom, text } = await csvText(res);
    expect(bom).toBe(true);
    expect(text.endsWith("\r\n")).toBe(true);
    const lines = text.slice(0, -2).split("\r\n");
    expect(lines[0]).toBe(
      '"日時","物件","テナント","質問","回答","根拠","種類"',
    );
    expect(lines).toHaveLength(251);
    expect(lines[1]).toMatch(
      /^"\d{4}-\d{2}-\d{2} \d{2}:\d{2}","物件A","株式会社アオバ設計","質問1","（回答なし）","","根拠なし"$/,
    );
    expect(lines[250]).toContain('"質問250"');
    expect(text).not.toContain("物件Bの質問");
    // API-15 の先頭 200 件と同じ順
    const list = await listUnansweredQuestions(
      token,
      { property: a.propertyId },
      { now: new Date() },
    );
    const listed = list.ok ? list.data.items.map((i) => `"${i.question}"`) : [];
    expect(lines.slice(1, 201).map((l) => l.split(",")[3])).toEqual(listed);
  });

  it('TC-30 #2 質問の文に「"」と改行を含む値は「"」で囲み、中の「"」を 2 つにする', async () => {
    const token = await signIn();
    const a = await propertyConversation("物件A");
    await client.query(
      "insert into questions (conversation_id, seq, body, result, elapsed_ms) values ($1, 1, $2, 'no_evidence', 10)",
      [a.conversationId, '「"非常口"」は\nどこ？'],
    );

    const { text } = await csvText(await get("", token));

    expect(text).toContain('"「""非常口""」は\nどこ？"');
  });

  it("TC-30 #3 種類が no_evidence と handed_off なら「根拠なし・引き継がれた」。回答と根拠の列", async () => {
    const token = await signIn();
    const a = await propertyConversation("物件A");
    const h = await client.query<{ id: string }>(
      `insert into handoffs (conversation_id, tenant_id, property_id, callback, contact_name, contact_tel, contact_email)
       values ($1, $2, $3, 'tel', '山本 彩', '090-1234-5678', 'yamamoto@aoba.example.jp') returning id`,
      [a.conversationId, a.tenantId, a.propertyId],
    );
    await client.query(
      "insert into questions (conversation_id, seq, body, result, elapsed_ms, handoff_id) values ($1, 1, 'プールは？', 'no_evidence', 10, $2)",
      [a.conversationId, h.rows[0].id],
    );
    await client.query(
      `insert into questions (conversation_id, seq, body, result, answer, unresolved_at, sources, elapsed_ms, created_at)
       values ($1, 2, '空調は？', 'answered', '平日 20 時まで。', now(), $2::jsonb, 10, now() + interval '1 minute')`,
      [
        a.conversationId,
        '[{"book_id":"b","book_name":"設備利用ガイド","version_id":"v","page":12}]',
      ],
    );

    const { text } = await csvText(await get("", token));
    const lines = text.slice(0, -2).split("\r\n");

    expect(lines[1]).toMatch(
      /"空調は？","平日 20 時まで。","設備利用ガイド p\.12","解決しなかった"$/,
    );
    expect(lines[2]).toMatch(
      /"プールは？","（回答なし）","","根拠なし・引き継がれた"$/,
    );
    for (const secret of ["山本", "090-1234-5678", "yamamoto"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("期間が逆なら見出し行だけ", async () => {
    const token = await signIn();
    const a = await propertyConversation("物件A");
    await client.query(
      "insert into questions (conversation_id, seq, body, result, elapsed_ms) values ($1, 1, '質問', 'no_evidence', 10)",
      [a.conversationId],
    );

    const { text } = await csvText(
      await get("?from=2026-10-10&to=2026-10-01", token),
    );

    expect(text).toBe(
      '"日時","物件","テナント","質問","回答","根拠","種類"\r\n',
    );
  });

  it("TC-30 #4 ログインしていなければ 401 E-UNAUTHENTICATED", async () => {
    const res = await get("");

    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("E-UNAUTHENTICATED");
  });
});
