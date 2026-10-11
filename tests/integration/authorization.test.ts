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
import { NextRequest } from "next/server";
import { generate, generateSecret } from "otplib";
import type { Client } from "pg";

import { POST as postPage } from "@/app/api/book-versions/[versionId]/pages/[page]/route";
import { GET as getUnansweredCsv } from "@/app/api/unanswered-questions.csv/route";
import { decideStaffAccess } from "@/app/staff/access";
import { createFakeLlm } from "@/domain/llm/fake";
import { askTrialQuestion } from "@/domain/services/answering/ask";
import { getHandoff, listHandoffs } from "@/domain/services/handoff-list";
import {
  completeBookVersion,
  deleteBook,
  startBookAddition,
  startBookReplacement,
} from "@/domain/services/books";
import {
  createProperty,
  deactivateProperty,
  listProperties,
  updateProperty,
} from "@/domain/services/properties";
import { getPropertyOptions } from "@/domain/services/property-options";
import {
  createTenant,
  deactivateTenant,
  listTenants,
  reissueTenantCode,
} from "@/domain/services/tenants";
import { listUnansweredQuestions } from "@/domain/services/unanswered";
import { encryptTotpSecret, parseTotpKey } from "@/domain/crypto/totp-secret";
import {
  getCurrentStaff,
  loginWithPassword,
  verifyOneTimeCode,
} from "@/domain/services/staff-auth";
import { enterWithTenantCode } from "@/domain/services/tenant-entry";
import { hashTenantCode } from "@/domain/tenant-code";

import { createStaff } from "../../scripts/lib/staff";

import { connectTestDatabase, resetDatabase } from "./setup";

// TC-57 権限を持たない機能は使えない。この時点で在る職員画面（S-07・S-11 の置き場所）の行。
// API-13〜API-32 と API-04 の行は、それぞれの画面・操作を作るタスク 23〜26 で足す
let client: Client;
const key = parseTotpKey(process.env.TOTP_ENCRYPTION_KEY);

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

// 職員を作ってログインを終え、Cookie tp_staff の値を返す
async function signIn(
  email: string,
  roles: { inquiry: boolean; maintainer: boolean },
): Promise<string> {
  const { password } = await createStaff(client, {
    email,
    name: "職員",
    ...roles,
  });
  const secret = generateSecret();
  await client.query("update users set totp_secret_enc = $2 where email = $1", [
    email,
    encryptTotpSecret(secret, key),
  ]);
  const now = new Date();
  const login = await loginWithPassword({ email, password }, { now });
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

async function access(
  token: string | undefined,
  role: "inquiry" | "maintainer",
) {
  return decideStaffAccess(
    await getCurrentStaff(token, { now: new Date() }),
    role,
  );
}

describe("TC-57 権限を持たない機能は使えない", () => {
  it("TC-57 #1 問い合わせ担当だけの職員: S-07（問い合わせ担当）は表示、S-11（保守担当）は C.E-12 で最初の画面は S-07", async () => {
    const token = await signIn("inquiry@example.com", {
      inquiry: true,
      maintainer: false,
    });

    expect((await access(token, "inquiry")).kind).toBe("ok");
    expect(await access(token, "maintainer")).toEqual({
      kind: "forbidden",
      role: "maintainer",
      home: "/staff/handoffs",
    });
  });

  it("TC-57 #1 保守担当だけの職員: S-11 は表示、S-07 は C.E-12 で最初の画面は S-11", async () => {
    const token = await signIn("maintainer@example.com", {
      inquiry: false,
      maintainer: true,
    });

    expect((await access(token, "maintainer")).kind).toBe("ok");
    expect(await access(token, "inquiry")).toEqual({
      kind: "forbidden",
      role: "inquiry",
      home: "/staff/properties",
    });
  });

  it("TC-57 #1 両方の権限を持つ職員: S-07・S-11 のどちらも表示", async () => {
    const token = await signIn("both@example.com", {
      inquiry: true,
      maintainer: true,
    });

    const result = await access(token, "inquiry");
    expect(result).toEqual({
      kind: "ok",
      staff: {
        id: expect.any(String),
        name: "職員",
        isInquiry: true,
        isMaintainer: true,
      },
    });
    expect((await access(token, "maintainer")).kind).toBe("ok");
  });

  it("TC-57 #3 テナントで入場中（職員のセッションなし）は、職員画面を開くと S-05 へ", async () => {
    const p = await client.query<{ id: string }>(
      `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel)
       values ('物件A', '防災', '03-1234-5678', '管理', '03-1234-5679') returning id`,
    );
    await client.query(
      "insert into tenants (property_id, name, code_hmac) values ($1, 'テナント', $2)",
      [
        p.rows[0].id,
        hashTenantCode("K7QM2XPA9DLE", process.env.TENANT_CODE_HMAC_KEY ?? ""),
      ],
    );
    const entered = await enterWithTenantCode(
      { code: "K7QM2XPA9DLE", ip: "203.0.113.90" },
      { now: new Date() },
    );
    if (!entered.ok) throw new Error("入場できませんでした");

    // テナントの Cookie の値を職員の Cookie として送っても、職員のセッションにはならない
    expect(await access(entered.data.token, "inquiry")).toEqual({
      kind: "redirect",
      to: "/staff",
    });
    expect(await access(undefined, "maintainer")).toEqual({
      kind: "redirect",
      to: "/staff",
    });
  });
});

describe("職員画面のガード（画面設計書「権限と表示」、API-30 の画面の扱い）", () => {
  it("ワンタイムコード待ち（pending_mfa）は S-05 へ", async () => {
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

    expect(await access(login.data.token, "inquiry")).toEqual({
      kind: "redirect",
      to: "/staff",
    });
  });

  it("無操作 30 分は S-05.E-03、12 時間は S-05.E-04 を出す S-05 へ。API-30 の失敗は読み込みエラー", () => {
    expect(
      decideStaffAccess({ ok: true, data: { status: "expired_idle" } }, null),
    ).toEqual({ kind: "redirect", to: "/staff?logout=idle" });
    expect(
      decideStaffAccess({ ok: true, data: { status: "expired_limit" } }, null),
    ).toEqual({ kind: "redirect", to: "/staff?logout=limit" });
    expect(
      decideStaffAccess(
        { ok: false, error: { code: "E-INTERNAL", message: "x" } },
        "inquiry",
      ),
    ).toEqual({ kind: "error" });
  });
});

describe("TC-27 問い合わせ担当だけが一覧・CSV・テナントを使える", () => {
  it("TC-27 #1 保守担当だけの職員は API-13・API-14・API-15・API-17 が E-FORBIDDEN（C.E-12 の文言）", async () => {
    const token = await signIn("maintainer@example.com", {
      inquiry: false,
      maintainer: true,
    });
    const forbidden = {
      ok: false,
      error: {
        code: "E-FORBIDDEN",
        message:
          "この画面は「問い合わせ担当」の権限を持つ職員だけが使えます。権限が必要な場合は、システムの運用担当に依頼してください。",
      },
    };

    expect(await listHandoffs(token, {}, { now: new Date() })).toEqual(
      forbidden,
    );
    expect(
      await getHandoff(token, "00000000-0000-4000-8000-000000000000", {
        now: new Date(),
      }),
    ).toEqual(forbidden);
    expect(
      await listUnansweredQuestions(token, {}, { now: new Date() }),
    ).toEqual(forbidden);
    expect(await listTenants(token, {}, { now: new Date() })).toEqual(
      forbidden,
    );
  });

  it("TC-27 #3・TC-36 保守担当だけの職員の API-18・API-19・API-20 は E-FORBIDDEN で、T-02 は変わらない", async () => {
    const token = await signIn("maintainer@example.com", {
      inquiry: false,
      maintainer: true,
    });
    const p = await client.query<{ id: string }>(
      `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel)
       values ('物件A', '防災', '03-1234-5678', '管理', '03-1234-5679') returning id`,
    );
    const t = await client.query<{ id: string }>(
      "insert into tenants (property_id, name, code_hmac) values ($1, '既存', 'h') returning id",
      [p.rows[0].id],
    );
    const before = await client.query("select * from tenants order by id");

    const results = [
      await createTenant(
        token,
        { propertyId: p.rows[0].id, name: "テスト商事" },
        { now: new Date() },
      ),
      await reissueTenantCode(token, t.rows[0].id, { now: new Date() }),
      await deactivateTenant(token, t.rows[0].id, { now: new Date() }),
    ];

    expect(results.map((r) => r.ok || r.error.code)).toEqual([
      "E-FORBIDDEN",
      "E-FORBIDDEN",
      "E-FORBIDDEN",
    ]);
    const after = await client.query("select * from tenants order by id");
    expect(after.rows).toEqual(before.rows);
  });

  it("TC-27 #2 保守担当だけの職員の GET /api/unanswered-questions.csv は 403 E-FORBIDDEN", async () => {
    const token = await signIn("maintainer@example.com", {
      inquiry: false,
      maintainer: true,
    });

    const res = await getUnansweredCsv(
      new NextRequest("http://localhost/api/unanswered-questions.csv", {
        headers: { cookie: `tp_staff=${token}` },
      }),
    );

    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("E-FORBIDDEN");
  });
});

describe("API-21 物件の選択肢（呼び出し元の画面の権限）", () => {
  it("問い合わせ担当は S-07 の選択肢として、すべての物件を名前順に（無効な物件も）受け取る。保守担当だけの職員は E-FORBIDDEN", async () => {
    const inquiry = await signIn("inquiry@example.com", {
      inquiry: true,
      maintainer: false,
    });
    const maintainer = await signIn("maintainer@example.com", {
      inquiry: false,
      maintainer: true,
    });
    for (const [name, status] of [
      ["日本橋 三和ビル", "active"],
      ["大手町 第一ビル", "inactive"],
    ]) {
      await client.query(
        `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel, status, deactivated_at)
         values ($1, '防災', '03-1234-5678', '管理', '03-1234-5679', $2, $3)`,
        [name, status, status === "inactive" ? new Date() : null],
      );
    }

    const result = await getPropertyOptions(inquiry, "inquiry", {
      now: new Date(),
    });
    const denied = await getPropertyOptions(maintainer, "inquiry", {
      now: new Date(),
    });

    expect(result.ok && result.data.map((p) => [p.name, p.status])).toEqual([
      ["大手町 第一ビル", "inactive"],
      ["日本橋 三和ビル", "active"],
    ]);
    expect(denied.ok || denied.error.code).toBe("E-FORBIDDEN");
  });
});

describe("TC-42 問い合わせ担当だけでは物件を管理できない", () => {
  it("TC-42 #1 問い合わせ担当だけの職員の API-21（S-11）・API-22・API-24・API-25 は E-FORBIDDEN（マニュアル保守担当の C.E-12）で、T-01 は変わらない。API-26〜API-28・API-32・API-04 はタスク 27 以降で足す", async () => {
    const token = await signIn("inquiry@example.com", {
      inquiry: true,
      maintainer: false,
    });
    const p = await client.query<{ id: string }>(
      `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel)
       values ('物件A', '防災', '03-1234-5678', '管理', '03-1234-5679') returning id`,
    );
    const before = await client.query("select * from properties order by id");
    const input = {
      name: "新しい物件",
      emergencyName: "防災",
      emergencyTel: "03-1234-5678",
      officeName: "管理",
      officeTel: "03-1234-5679",
    };
    const forbidden = {
      ok: false,
      error: {
        code: "E-FORBIDDEN",
        message:
          "この画面は「マニュアル保守担当」の権限を持つ職員だけが使えます。権限が必要な場合は、システムの運用担当に依頼してください。",
      },
    };

    expect(await listProperties(token, { now: new Date() })).toEqual(forbidden);
    expect(await createProperty(token, input, { now: new Date() })).toEqual(
      forbidden,
    );
    expect(
      await updateProperty(token, p.rows[0].id, input, { now: new Date() }),
    ).toEqual(forbidden);
    expect(
      await deactivateProperty(token, p.rows[0].id, { now: new Date() }),
    ).toEqual(forbidden);
    const after = await client.query("select * from properties order by id");
    expect(after.rows).toEqual(before.rows);
  });

  it("TC-42 #2・TC-50 問い合わせ担当だけの職員の API-26・API-27・API-28・API-32 ・API-04 は E-FORBIDDEN、TC-42 #3 POST /api/book-versions/{id}/pages/1 は 403 E-FORBIDDEN で、T-07〜T-09・T-11 は変わらない", async () => {
    const token = await signIn("inquiry@example.com", {
      inquiry: true,
      maintainer: false,
    });
    const p = await client.query<{ id: string }>(
      `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel)
       values ('物件A', '防災', '03-1234-5678', '管理', '03-1234-5679') returning id`,
    );
    const b = await client.query<{ id: string }>(
      "insert into books (property_id, name, status) values ($1, '設備利用ガイド', 'processing') returning id",
      [p.rows[0].id],
    );
    const v = await client.query<{ id: string }>(
      "insert into book_versions (book_id, file_name, file_size, page_count) values ($1, 'a.pdf', 1000, 1) returning id",
      [b.rows[0].id],
    );
    const snapshot = async () =>
      (
        await client.query(
          "select b.*, v.id as version_id, v.status as version_status from books b left join book_versions v on v.book_id = b.id order by v.id",
        )
      ).rows;
    const before = await snapshot();
    const file = { fileName: "a.pdf", fileSize: 1000, pageCount: 1 };
    const now = { now: new Date() };

    const results = [
      await startBookAddition(
        token,
        { propertyId: p.rows[0].id, name: "別の冊", ...file },
        now,
      ),
      await startBookReplacement(token, { bookId: b.rows[0].id, ...file }, now),
      await deleteBook(token, b.rows[0].id, now),
      await completeBookVersion(
        token,
        { versionId: v.rows[0].id, outcome: "completed" },
        now,
      ),
      await askTrialQuestion(
        { token, propertyId: p.rows[0].id, question: "空調は？" },
        {
          ...now,
          llm: createFakeLlm(() => ({ error: new Error("呼ばない") })),
        },
      ),
    ];

    const form = new FormData();
    form.set(
      "image",
      new File([readFileSync("db/seed/demo-pages/p1-1.webp")], "page.webp", {
        type: "image/webp",
      }),
    );
    const page = await postPage(
      new NextRequest(
        `http://localhost/api/book-versions/${v.rows[0].id}/pages/1`,
        {
          method: "POST",
          headers: { cookie: `tp_staff=${token}` },
          body: form,
        },
      ),
      { params: Promise.resolve({ versionId: v.rows[0].id, page: "1" }) },
    );

    expect(results.map((r) => r.ok || r.error.code)).toEqual([
      "E-FORBIDDEN",
      "E-FORBIDDEN",
      "E-FORBIDDEN",
      "E-FORBIDDEN",
      "E-FORBIDDEN",
    ]);
    expect(page.status).toBe(403);
    expect((await page.json()).error.code).toBe("E-FORBIDDEN");
    expect(await snapshot()).toEqual(before);
    const pages = await client.query("select count(*)::int as n from pages");
    expect(pages.rows[0].n).toBe(0);
    const conversations = await client.query(
      "select count(*)::int as n from conversations",
    );
    expect(conversations.rows[0].n).toBe(0);
  });
});
