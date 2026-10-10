import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { Client } from "pg";

import { createFakeMail } from "@/domain/mail/fake";
import { createHandoff } from "@/domain/services/handoff";
import { enterWithTenantCode } from "@/domain/services/tenant-entry";
import { hashTenantCode } from "@/domain/tenant-code";

import { createStaff } from "../../scripts/lib/staff";

import { connectTestDatabase, resetDatabase } from "./setup";

// F-05 / API-07 / T-13 / S-15。Resend は偽物、時計と環境変数は引数で渡す（検証設計書 前提環境）。
// TC-20 #2〜#4（API-13〜API-15 で読む）は、それぞれの操作を作るタスク 23・24 で確かめる
let client: Client;
const key = process.env.TENANT_CODE_HMAC_KEY ?? "";
const env = {
  MAIL_FROM: "onboarding@resend.dev",
  APP_BASE_URL: "https://portal.example.jp",
};
const now = new Date("2026-10-09T13:14:00Z"); // 日本時間 2026-10-09 22:14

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

const form = {
  name: "山本 彩",
  dept: "総務部",
  tel: "090-1234-5678",
  email: "yamamoto@aoba.example.jp",
  callback: "tel",
};

type Tenant = { token: string; tenantId: string; propertyId: string };

async function tenant(
  propertyName = "日本橋 三和ビル",
  tenantName = "株式会社アオバ設計",
  code = "K7QM2XPA9DLE",
): Promise<Tenant> {
  const p = await client.query<{ id: string }>(
    `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel)
     values ($1, '防災', '03-1234-5678', '管理', '03-1234-5679') returning id`,
    [propertyName],
  );
  const t = await client.query<{ id: string }>(
    "insert into tenants (property_id, name, code_hmac) values ($1, $2, $3) returning id",
    [p.rows[0].id, tenantName, hashTenantCode(code, key)],
  );
  const entered = await enterWithTenantCode(
    { code, ip: "203.0.113.100" },
    { now: new Date() },
  );
  if (!entered.ok) throw new Error("入場できませんでした");
  return {
    token: entered.data.token,
    tenantId: t.rows[0].id,
    propertyId: p.rows[0].id,
  };
}

// やりとりに質問を入れる。answered は回答つき、unresolved は「解決しなかった」つき
async function conversation(
  t: Tenant,
  questions: ("answered" | "unresolved" | "no_evidence" | "refused")[],
): Promise<{ id: string; questionIds: string[] }> {
  const c = await client.query<{ id: string }>(
    "insert into conversations (kind, property_id, tenant_id) values ('tenant', $1, $2) returning id",
    [t.propertyId, t.tenantId],
  );
  const questionIds: string[] = [];
  for (const [i, kind] of questions.entries()) {
    const result = kind === "unresolved" ? "answered" : kind;
    const q = await client.query<{ id: string }>(
      `insert into questions (conversation_id, seq, body, result, answer, unresolved_at, elapsed_ms)
       values ($1, $2, $3, $4, $5, $6, 10) returning id`,
      [
        c.rows[0].id,
        i + 1,
        i === 0
          ? "分電盤のブレーカーが落ちた。どう戻せばいい？"
          : `質問${i + 1}`,
        result,
        result === "answered" ? "回答" : null,
        kind === "unresolved" ? now : null,
      ],
    );
    questionIds.push(q.rows[0].id);
  }
  return { id: c.rows[0].id, questionIds };
}

async function inquiryStaff(): Promise<void> {
  const people = [
    { email: "sato@sanwa-bm.example.jp", inquiry: true, maintainer: false },
    { email: "suzuki@sanwa-bm.example.jp", inquiry: true, maintainer: true },
    { email: "off@sanwa-bm.example.jp", inquiry: true, maintainer: false },
    { email: "maint@sanwa-bm.example.jp", inquiry: false, maintainer: true },
  ];
  for (const p of people) {
    await createStaff(client, {
      email: p.email,
      name: "職員",
      inquiry: p.inquiry,
      maintainer: p.maintainer,
    });
  }
  await client.query(
    "update users set status = 'inactive' where email = 'off@sanwa-bm.example.jp'",
  );
}

async function handoffRows() {
  const { rows } = await client.query(
    `select id, conversation_id, tenant_id, property_id, callback, contact_name, contact_dept,
            contact_tel, contact_email, created_at from handoffs`,
  );
  return rows;
}

describe("TC-20 引き継ぎを記録し、対象の質問に「引き継がれた」を付ける", () => {
  it("TC-20 #1 Q1 answered・Q2 解決しなかった・Q3 no_evidence・Q4 refused を引き継ぐと、T-13 に 1 行、Q2〜Q4 に handoff_id、Q1 は NULL", async () => {
    const t = await tenant();
    const c = await conversation(t, [
      "answered",
      "unresolved",
      "no_evidence",
      "refused",
    ]);
    const mail = createFakeMail();

    const result = await createHandoff(
      { token: t.token, conversationId: c.id, form },
      { now, mail, env },
    );

    expect(result).toEqual({
      ok: true,
      data: {
        handoffId: expect.any(String),
        callback: "tel",
        contact: "090-1234-5678",
      },
    });
    const handoffId = result.ok ? result.data.handoffId : "";
    expect(await handoffRows()).toEqual([
      {
        id: handoffId,
        conversation_id: c.id,
        tenant_id: t.tenantId,
        property_id: t.propertyId,
        callback: "tel",
        contact_name: "山本 彩",
        contact_dept: "総務部",
        contact_tel: "090-1234-5678",
        contact_email: "yamamoto@aoba.example.jp",
        created_at: now,
      },
    ]);
    const { rows } = await client.query<{ seq: number; handoff_id: string }>(
      "select seq, handoff_id from questions order by seq",
    );
    expect(rows.map((r) => r.handoff_id)).toEqual([
      null,
      handoffId,
      handoffId,
      handoffId,
    ]);
  });

  it("折り返しがメールなら contact はメールアドレス", async () => {
    const t = await tenant();
    const c = await conversation(t, ["no_evidence"]);

    const result = await createHandoff(
      {
        token: t.token,
        conversationId: c.id,
        form: { ...form, callback: "mail" },
      },
      { now, mail: createFakeMail(), env },
    );

    expect(result.ok && result.data).toEqual({
      handoffId: expect.any(String),
      callback: "mail",
      contact: "yamamoto@aoba.example.jp",
    });
  });
});

describe("TC-21 通知メールを送る", () => {
  it("TC-21 #1・TC-94 有効な問い合わせ担当 2 名だけに 1 通ずつ。件名と本文は S-15 のとおりで、連絡先を含まない。Idempotency-Key は宛先ごとに違う", async () => {
    await inquiryStaff();
    const t = await tenant();
    const c = await conversation(t, ["no_evidence"]);
    const mail = createFakeMail();

    const result = await createHandoff(
      { token: t.token, conversationId: c.id, form },
      { now, mail, env },
    );
    const handoffId = result.ok ? result.data.handoffId : "";

    expect(mail.sent.map((m) => m.to).sort()).toEqual([
      "sato@sanwa-bm.example.jp",
      "suzuki@sanwa-bm.example.jp",
    ]);
    for (const m of mail.sent) {
      expect(m.from).toBe("onboarding@resend.dev");
      expect(m.subject).toBe(
        "【テナントポータル】引き継ぎ: 日本橋 三和ビル／株式会社アオバ設計",
      );
      // S-15.E-05〜E-09（モック #S-15 の文字列）をテキストメールにしたもの
      expect(m.text).toBe(
        [
          "テナントポータルから、問い合わせが引き継がれました。",
          "",
          "物件: 日本橋 三和ビル",
          "テナント: 株式会社アオバ設計",
          "引き継ぎ日時: 2026-10-09 22:14",
          "最初の質問: 分電盤のブレーカーが落ちた。どう戻せばいい？",
          "折り返しの方法: 電話",
          "",
          "テナントの連絡先と、やりとりの全体は、ポータルの引き継ぎの詳細で確かめてください。夜間・休日の引き継ぎは、翌営業日の対応になるとテナントに案内しています。",
          "",
          "引き継ぎの詳細を開く",
          `https://portal.example.jp/staff/handoffs/${handoffId}`,
          "",
          "このメールは送信専用です。返信しても届きません。",
        ].join("\n"),
      );
      for (const secret of [
        "山本",
        "総務部",
        "090-1234-5678",
        "yamamoto@aoba.example.jp",
      ]) {
        expect(m.text).not.toContain(secret);
        expect(m.subject).not.toContain(secret);
      }
    }
    expect(new Set(mail.sent.map((m) => m.idempotencyKey)).size).toBe(2);
    expect(mail.sent[0].idempotencyKey.startsWith(handoffId)).toBe(true);
  });

  it("TC-94 折り返しがメールなら、本文の折り返しの方法は「メール」", async () => {
    await inquiryStaff();
    const t = await tenant();
    const c = await conversation(t, ["refused"]);
    const mail = createFakeMail();

    await createHandoff(
      {
        token: t.token,
        conversationId: c.id,
        form: { ...form, callback: "mail" },
      },
      { now, mail, env },
    );

    expect(mail.sent[0].text).toContain("\n折り返しの方法: メール\n");
  });

  it("TC-21 #2 MAIL_REDIRECT_TO があれば、宛先はそのアドレス 1 通だけで、件名の先頭に「【デモ】」", async () => {
    await inquiryStaff();
    const t = await tenant();
    const c = await conversation(t, ["no_evidence"]);
    const mail = createFakeMail();

    await createHandoff(
      { token: t.token, conversationId: c.id, form },
      { now, mail, env: { ...env, MAIL_REDIRECT_TO: "dev@example.com" } },
    );

    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0].to).toBe("dev@example.com");
    expect(mail.sent[0].subject).toBe(
      "【デモ】【テナントポータル】引き継ぎ: 日本橋 三和ビル／株式会社アオバ設計",
    );
  });

  it("TC-21 #3 Resend が失敗しても API-07 は成功し、T-13 はあり、T-15 に E-MAIL-FAILED（連絡先・宛先を含まない）", async () => {
    await inquiryStaff();
    const t = await tenant();
    const c = await conversation(t, ["no_evidence"]);
    const mail = createFakeMail(() => ({
      ok: false,
      detail: "rate_limit_exceeded 429",
    }));

    const result = await createHandoff(
      { token: t.token, conversationId: c.id, form },
      { now, mail, env },
    );

    expect(result.ok).toBe(true);
    expect(await handoffRows()).toHaveLength(1);
    const { rows } = await client.query<{
      operation: string;
      code: string;
      message: string;
    }>("select operation, code, message from error_events");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      operation: "API-07",
      code: "E-MAIL-FAILED",
    });
    for (const secret of [
      "山本",
      "090-1234-5678",
      "yamamoto",
      "sato@",
      "suzuki@",
    ]) {
      expect(rows[0].message).not.toContain(secret);
    }
  });

  it("APP_BASE_URL が無いときは送らずに E-MAIL-FAILED を残し、引き継ぎは成功", async () => {
    await inquiryStaff();
    const t = await tenant();
    const c = await conversation(t, ["no_evidence"]);
    const mail = createFakeMail();

    const result = await createHandoff(
      { token: t.token, conversationId: c.id, form },
      { now, mail, env: { MAIL_FROM: env.MAIL_FROM } },
    );

    expect(result.ok).toBe(true);
    expect(mail.sent).toHaveLength(0);
    const { rows } = await client.query<{ code: string }>(
      "select code from error_events",
    );
    expect(rows.map((r) => r.code)).toEqual(["E-MAIL-FAILED"]);
  });
});

describe("TC-23 引き継ぎの二重送信・引き継げない場合", () => {
  it("TC-23 #1 同じやりとりでもう一度送ると、1 回目の結果を返し、T-13 は 1 行のまま、メールは増えない", async () => {
    await inquiryStaff();
    const t = await tenant();
    const c = await conversation(t, ["no_evidence"]);
    const mail = createFakeMail();
    const first = await createHandoff(
      { token: t.token, conversationId: c.id, form },
      { now, mail, env },
    );

    const second = await createHandoff(
      {
        token: t.token,
        conversationId: c.id,
        form: { ...form, callback: "mail" },
      },
      { now: new Date(now.getTime() + 60_000), mail, env },
    );

    expect(second).toEqual(first);
    expect(await handoffRows()).toHaveLength(1);
    expect(mail.sent).toHaveLength(2);
  });

  it("TC-23 #2 answered の質問だけのやりとりは E-CONFLICT（S-04.E-16 の文言）", async () => {
    const t = await tenant();
    const c = await conversation(t, ["answered", "answered"]);

    const result = await createHandoff(
      { token: t.token, conversationId: c.id, form },
      { now, mail: createFakeMail(), env },
    );

    expect(result).toEqual({
      ok: false,
      error: {
        code: "E-CONFLICT",
        message:
          "送信できませんでした。入力した内容はそのままです。通信状況を確かめて、もう一度送ってください。",
      },
    });
    expect(await handoffRows()).toHaveLength(0);
  });

  it("TC-23 #3 他のテナントのやりとりは E-FORBIDDEN", async () => {
    const a = await tenant("物件A", "テナントA", "AAAAAAAAAAAA");
    const b = await tenant("物件B", "テナントB", "BBBBBBBBBBBB");
    const c = await conversation(a, ["no_evidence"]);

    const result = await createHandoff(
      { token: b.token, conversationId: c.id, form },
      { now, mail: createFakeMail(), env },
    );

    expect(result.ok || result.error.code).toBe("E-FORBIDDEN");
    expect(await handoffRows()).toHaveLength(0);
  });

  it("TC-23 #4 試し質問のやりとり（kind = trial）は E-FORBIDDEN", async () => {
    const t = await tenant();
    await createStaff(client, {
      email: "maint@sanwa-bm.example.jp",
      name: "保守",
      inquiry: false,
      maintainer: true,
    });
    const trial = await client.query<{ id: string }>(
      `insert into conversations (kind, property_id, user_id)
       select 'trial', $1, id from users limit 1 returning id`,
      [t.propertyId],
    );
    await client.query(
      "insert into questions (conversation_id, seq, body, result, elapsed_ms) values ($1, 1, '試し', 'no_evidence', 10)",
      [trial.rows[0].id],
    );

    const result = await createHandoff(
      { token: t.token, conversationId: trial.rows[0].id, form },
      { now, mail: createFakeMail(), env },
    );

    expect(result.ok || result.error.code).toBe("E-FORBIDDEN");
  });
});

describe("API-07 の入力と認証", () => {
  it("TC-19 入力の規則に反すると E-VALIDATION と fields（S-04 と同じメッセージ）。T-13 は増えない", async () => {
    const t = await tenant();
    const c = await conversation(t, ["no_evidence"]);

    const result = await createHandoff(
      {
        token: t.token,
        conversationId: c.id,
        form: { ...form, name: "", tel: "", email: "" },
      },
      { now, mail: createFakeMail(), env },
    );

    expect(result).toEqual({
      ok: false,
      error: {
        code: "E-VALIDATION",
        message: "氏名を入力してください",
        fields: {
          name: "氏名を入力してください",
          either: "電話番号かメールアドレスのどちらかを入力してください",
        },
      },
    });
    expect(await handoffRows()).toHaveLength(0);
  });

  it("入場していなければ E-UNAUTHENTICATED、やりとり ID が UUID の形でなければ E-NOT-FOUND", async () => {
    const t = await tenant();
    const c = await conversation(t, ["no_evidence"]);

    const unauthenticated = await createHandoff(
      { token: undefined, conversationId: c.id, form },
      { now, mail: createFakeMail(), env },
    );
    const malformed = await createHandoff(
      { token: t.token, conversationId: "not-a-uuid", form },
      { now, mail: createFakeMail(), env },
    );

    expect(unauthenticated.ok || unauthenticated.error.code).toBe(
      "E-UNAUTHENTICATED",
    );
    expect(malformed.ok || malformed.error.code).toBe("E-NOT-FOUND");
  });
});
