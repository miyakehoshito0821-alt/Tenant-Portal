import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { NextRequest } from "next/server";
import type { Client } from "pg";

import { GET } from "@/app/api/jobs/cleanup/route";
import { createFakeMail } from "@/domain/mail/fake";
import { runCleanup } from "@/domain/services/cleanup";

import { createStaff } from "../../scripts/lib/staff";

import { connectTestDatabase, resetDatabase } from "./setup";

// TC-65 定期処理 JOB-01（API・IPO 契約 §4）。時計は引数で固定し、Resend は偽物
let client: Client;
// 日本時間 2026-10-12 04:00（Cron の時刻）。前日は日本時間 2026-10-11
const now = new Date("2026-10-11T19:00:00Z");
const env = {
  MAIL_FROM: "portal@example.com",
  ALERT_MAIL_TO: "dev@example.com",
};
// 手順 3 の削除を失敗させる（TC-65 #11）
const failures = vi.hoisted(() => ({ codeAttempts: false }));

vi.mock("@/domain/repositories/cleanup", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/domain/repositories/cleanup")>();
  return {
    ...original,
    deleteStaleCodeAttempts: async (before: Date) => {
      if (failures.codeAttempts)
        throw new Error("code_attempts を消せませんでした");
      return original.deleteStaleCodeAttempts(before);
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
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  failures.codeAttempts = false;
  await resetDatabase();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const ago = (ms: number) => new Date(now.getTime() - ms);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

async function property(): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `insert into properties (name, emergency_name, emergency_tel, office_name, office_tel)
     values ('物件A', '防災', '03-1234-5678', '管理', '03-1234-5679') returning id`,
  );
  return rows[0].id;
}

async function tenant(propertyId: string, name = "テナント"): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    "insert into tenants (property_id, name, code_hmac) values ($1, $2, md5(random()::text)) returning id",
    [propertyId, name],
  );
  return rows[0].id;
}

async function staffId(): Promise<string> {
  const email = `staff-${Math.random().toString(36).slice(2)}@example.com`;
  await createStaff(client, {
    email,
    name: "職員",
    inquiry: true,
    maintainer: false,
  });
  const { rows } = await client.query<{ id: string }>(
    "select id from users where email = $1",
    [email],
  );
  return rows[0].id;
}

async function processingVersion(uploadedAt: Date): Promise<string> {
  const p = await property();
  const b = await client.query<{ id: string }>(
    "insert into books (property_id, name, status) values ($1, $2, 'processing') returning id",
    [p, `冊-${Math.random()}`],
  );
  const v = await client.query<{ id: string }>(
    `insert into book_versions (book_id, file_name, file_size, page_count, uploaded_at)
     values ($1, 'a.pdf', 1000, 1, $2) returning id`,
    [b.rows[0].id, uploadedAt],
  );
  return v.rows[0].id;
}

async function staffSession(
  userId: string,
  values: {
    stage: "active" | "pending_mfa";
    createdAt: Date;
    lastActiveAt?: Date;
    authenticatedAt?: Date;
  },
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `insert into staff_sessions (token_hash, user_id, stage, created_at, authenticated_at, last_active_at)
     values (md5(random()::text), $1, $2, $3, $4, $5) returning id`,
    [
      userId,
      values.stage,
      values.createdAt,
      values.stage === "active"
        ? (values.authenticatedAt ?? values.createdAt)
        : null,
      values.lastActiveAt ?? values.createdAt,
    ],
  );
  return rows[0].id;
}

async function tenantSession(tenantId: string, expiresAt: Date) {
  const createdAt = new Date(expiresAt.getTime() - 90 * DAY);
  const { rows } = await client.query<{ id: string }>(
    `insert into tenant_sessions (token_hash, tenant_id, code_version, created_at, expires_at)
     values (md5(random()::text), $1, 1, $2, $3) returning id`,
    [tenantId, createdAt, expiresAt],
  );
  return rows[0].id;
}

async function conversation(
  propertyId: string,
  tenantId: string,
  lastQuestionAt: Date,
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `insert into conversations (kind, property_id, tenant_id, created_at, last_question_at)
     values ('tenant', $1, $2, $3, $3) returning id`,
    [propertyId, tenantId, lastQuestionAt],
  );
  return rows[0].id;
}

async function handoff(
  conversationId: string,
  tenantId: string,
  propertyId: string,
  createdAt: Date,
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `insert into handoffs (conversation_id, tenant_id, property_id, callback, contact_name, contact_dept, contact_tel, contact_email, created_at)
     values ($1, $2, $3, 'tel', '山本 彩', '総務部', '090-1234-5678', 'yamamoto@example.jp', $4) returning id`,
    [conversationId, tenantId, propertyId, createdAt],
  );
  return rows[0].id;
}

async function errorEvent(
  occurredAt: Date,
  code = "E-INTERNAL",
  operation = "API-03",
  message = "要約",
) {
  await client.query(
    "insert into error_events (request_id, operation, code, message, occurred_at) values (md5(random()::text), $1, $2, $3, $4)",
    [operation, code, message, occurredAt],
  );
}

async function ids(table: string): Promise<string[]> {
  const key = table === "code_attempts" ? "host(ip)" : "id::text";
  const { rows } = await client.query<{ id: string }>(
    `select ${key} as id from ${table} order by 1`,
  );
  return rows.map((r) => r.id);
}

function get(authorization?: string): Promise<Response> {
  return GET(
    new NextRequest("http://localhost/api/jobs/cleanup", {
      headers: authorization ? { authorization } : {},
    }),
  );
}

describe("TC-65 定期処理 JOB-01", () => {
  it("TC-65 #1 Authorization なし・違う値・CRON_SECRET が未設定なら 401 で、何も変わらない", async () => {
    vi.stubEnv("CRON_SECRET", "s3cr3t-value-0123456789");
    const stale = await processingVersion(ago(31 * MIN));

    const results = [
      await get(),
      await get("Bearer wrong-value"),
      await get("s3cr3t-value-0123456789"),
    ];
    vi.stubEnv("CRON_SECRET", "");
    results.push(await get("Bearer "));

    expect(results.map((r) => r.status)).toEqual([401, 401, 401, 401]);
    const { rows } = await client.query(
      "select status from book_versions where id = $1",
      [stale],
    );
    expect(rows[0].status).toBe("processing");
  });

  it("正しい CRON_SECRET なら 200 で手順を流す", async () => {
    vi.stubEnv("CRON_SECRET", "s3cr3t-value-0123456789");
    // 本物の送信口を通るので、要約メールは送らない
    vi.stubEnv("ALERT_MAIL_TO", "");
    const stale = await processingVersion(new Date(Date.now() - 31 * MIN));

    const res = await get("Bearer s3cr3t-value-0123456789");

    expect(res.status).toBe(200);
    expect((await res.json()).failed).toEqual([]);
    const { rows } = await client.query(
      "select status from book_versions where id = $1",
      [stale],
    );
    expect(rows[0].status).toBe("failed");
  });

  it("TC-65 #2 processing の版は uploaded_at 31 分前なら failed、29 分前は processing のまま", async () => {
    const old = await processingVersion(ago(31 * MIN));
    const fresh = await processingVersion(ago(29 * MIN));

    await runCleanup({ now, mail: createFakeMail(), env });

    const { rows } = await client.query(
      "select id, status from book_versions where id = any($1) order by uploaded_at",
      [[old, fresh]],
    );
    expect(rows).toEqual([
      { id: old, status: "failed" },
      { id: fresh, status: "processing" },
    ]);
  });

  it("TC-65 #3 期限切れの T-05・T-04 だけ消える", async () => {
    const t = await tenant(await property());
    const expired = await tenantSession(t, ago(1000));
    const alive = await tenantSession(t, new Date(now.getTime() + 1000));
    const user = await staffId();
    const idle = await staffSession(user, {
      stage: "active",
      createdAt: ago(HOUR),
      lastActiveAt: ago(31 * MIN),
    });
    const limit = await staffSession(user, {
      stage: "active",
      createdAt: ago(13 * HOUR),
      lastActiveAt: ago(MIN),
    });
    const pendingOld = await staffSession(user, {
      stage: "pending_mfa",
      createdAt: ago(11 * MIN),
    });
    const pendingNew = await staffSession(user, {
      stage: "pending_mfa",
      createdAt: ago(9 * MIN),
    });
    const active = await staffSession(user, {
      stage: "active",
      createdAt: ago(HOUR),
      lastActiveAt: ago(29 * MIN),
    });

    await runCleanup({ now, mail: createFakeMail(), env });

    expect(await ids("tenant_sessions")).toEqual([alive]);
    expect(expired).not.toBe(alive);
    expect(await ids("staff_sessions")).toEqual([pendingNew, active].sort());
    for (const gone of [idle, limit, pendingOld]) {
      expect(await ids("staff_sessions")).not.toContain(gone);
    }
  });

  it("TC-65 #4 T-06 は last_failed_at 25 時間前だけ消える", async () => {
    await client.query(
      "insert into code_attempts (ip, fail_count, last_failed_at) values ('203.0.113.1', 3, $1), ('203.0.113.2', 3, $2)",
      [ago(25 * HOUR), ago(23 * HOUR)],
    );

    await runCleanup({ now, mail: createFakeMail(), env });

    expect(await ids("code_attempts")).toEqual(["203.0.113.2"]);
  });

  it("TC-65 #5 T-13 は created_at 366 日前なら連絡先 4 列が NULL で contact_purged_at あり。364 日前は変わらない", async () => {
    const p = await property();
    const t = await tenant(p);
    const oldHandoff = await handoff(
      await conversation(p, t, ago(10 * DAY)),
      t,
      p,
      ago(366 * DAY),
    );
    const newHandoff = await handoff(
      await conversation(p, t, ago(10 * DAY)),
      t,
      p,
      ago(364 * DAY),
    );

    await runCleanup({ now, mail: createFakeMail(), env });

    const { rows } = await client.query(
      `select id, contact_name, contact_dept, contact_tel, contact_email, contact_purged_at
       from handoffs order by created_at`,
    );
    expect(rows).toEqual([
      {
        id: oldHandoff,
        contact_name: null,
        contact_dept: null,
        contact_tel: null,
        contact_email: null,
        contact_purged_at: now,
      },
      {
        id: newHandoff,
        contact_name: "山本 彩",
        contact_dept: "総務部",
        contact_tel: "090-1234-5678",
        contact_email: "yamamoto@example.jp",
        contact_purged_at: null,
      },
    ]);
  });

  it("TC-65 #6 T-11 は last_question_at 2 年＋1 日前なら T-12・T-13 ごと消える。2 年−1 日前は残る", async () => {
    const p = await property();
    const t = await tenant(p);
    const twoYears = new Date(now);
    twoYears.setUTCFullYear(twoYears.getUTCFullYear() - 2);
    const old = await conversation(p, t, new Date(twoYears.getTime() - DAY));
    const kept = await conversation(p, t, new Date(twoYears.getTime() + DAY));
    await client.query(
      "insert into questions (conversation_id, seq, body, result, elapsed_ms) values ($1, 1, '質問', 'no_evidence', 10), ($2, 1, '質問', 'no_evidence', 10)",
      [old, kept],
    );
    await handoff(old, t, p, new Date(twoYears.getTime() - DAY));

    await runCleanup({ now, mail: createFakeMail(), env });

    expect(await ids("conversations")).toEqual([kept]);
    const questions = await client.query(
      "select conversation_id from questions",
    );
    expect(questions.rows).toEqual([{ conversation_id: kept }]);
    expect(await ids("handoffs")).toEqual([]);
  });

  it("TC-65 #7 T-15 は occurred_at 91 日前だけ消える", async () => {
    await errorEvent(ago(91 * DAY));
    await errorEvent(ago(89 * DAY));

    await runCleanup({ now, mail: createFakeMail(), env });

    const { rows } = await client.query<{ occurred_at: Date }>(
      "select occurred_at from error_events",
    );
    expect(rows.map((r) => r.occurred_at)).toEqual([ago(89 * DAY)]);
  });

  it("TC-65 #8 前日（日本時間）の T-15 が 3 件なら ALERT_MAIL_TO に 1 通。種類別の件数と、最新 3 件の日時・操作・コード・要約", async () => {
    // 日本時間 2026-10-11 の 0:00 ちょうど・昼・23:59。前々日の 23:59 と当日の 0:00 は数えない
    await errorEvent(
      new Date("2026-10-10T15:00:00Z"),
      "E-INTERNAL",
      "API-03",
      "ANS-05 timeout",
    );
    await errorEvent(
      new Date("2026-10-11T03:30:00Z"),
      "E-MAIL-FAILED",
      "API-07",
      "resend 500",
    );
    await errorEvent(
      new Date("2026-10-11T14:59:00Z"),
      "E-INTERNAL",
      "API-04",
      "DB の失敗",
    );
    await errorEvent(
      new Date("2026-10-10T14:59:00Z"),
      "E-INTERNAL",
      "API-03",
      "前々日",
    );
    await errorEvent(
      new Date("2026-10-11T15:00:00Z"),
      "E-INTERNAL",
      "API-03",
      "当日",
    );
    const mail = createFakeMail();

    await runCleanup({ now, mail, env });

    expect(mail.sent).toHaveLength(1);
    const [sent] = mail.sent;
    expect(sent.to).toBe("dev@example.com");
    expect(sent.subject).toBe(
      "【テナントポータル】前日のエラー 3 件（2026-10-11）",
    );
    expect(sent.text).toBe(
      [
        "テナントポータルで、2026-10-11（日本時間）に 3 件のエラーを記録しました。",
        "",
        "種類別の件数",
        "E-INTERNAL: 2 件",
        "E-MAIL-FAILED: 1 件",
        "",
        "新しい順に 3 件",
        "2026-10-11 23:59 API-04 E-INTERNAL DB の失敗",
        "2026-10-11 12:30 API-07 E-MAIL-FAILED resend 500",
        "2026-10-11 00:00 API-03 E-INTERNAL ANS-05 timeout",
        "",
        "詳しくは Supabase の error_events と、Vercel のログで確かめてください。",
        "このメールは送信専用です。返信しても届きません。",
      ].join("\n"),
    );
  });

  it("前日の T-15 が 21 件なら、最新 20 件だけ並べる（件数は 21）", async () => {
    for (let i = 0; i < 21; i++) {
      await errorEvent(
        new Date(Date.UTC(2026, 9, 10, 16, i)),
        "E-INTERNAL",
        "API-03",
        `要約${i}`,
      );
    }
    const mail = createFakeMail();

    await runCleanup({ now, mail, env });

    const lines = mail.sent[0].text.split("\n");
    expect(lines).toContain("E-INTERNAL: 21 件");
    expect(lines).toContain("新しい順に 20 件");
    expect(lines.filter((l) => l.startsWith("2026-10-11 01:"))).toHaveLength(
      20,
    );
    expect(mail.sent[0].text).not.toContain("要約0\n");
  });

  it("TC-65 #9 前日の T-15 が 0 件ならメールを送らない。ALERT_MAIL_TO が無いときも送らない", async () => {
    const none = createFakeMail();
    await runCleanup({ now, mail: none, env });
    await errorEvent(new Date("2026-10-11T03:00:00Z"));
    const noAddress = createFakeMail();
    await runCleanup({
      now,
      mail: noAddress,
      env: { MAIL_FROM: "portal@example.com" },
    });

    expect(none.sent).toEqual([]);
    expect(noAddress.sent).toEqual([]);
  });

  it("TC-65 #10 もう一度呼んでも状態は変わらない（冪等）", async () => {
    await processingVersion(ago(31 * MIN));
    const t = await tenant(await property());
    await tenantSession(t, ago(1000));
    await client.query(
      "insert into code_attempts (ip, fail_count, last_failed_at) values ('203.0.113.1', 3, $1)",
      [ago(25 * HOUR)],
    );
    await errorEvent(ago(91 * DAY));
    await runCleanup({ now, mail: createFakeMail(), env });
    const snapshot = async () =>
      (
        await client.query(
          `select
             (select json_agg(row_to_json(v) order by v.id) from book_versions v) as versions,
             (select json_agg(row_to_json(b) order by b.id) from books b) as books,
             (select count(*) from tenant_sessions) as tenant_sessions,
             (select count(*) from staff_sessions) as staff_sessions,
             (select count(*) from code_attempts) as code_attempts,
             (select json_agg(row_to_json(h) order by h.id) from handoffs h) as handoffs,
             (select count(*) from conversations) as conversations,
             (select count(*) from error_events) as error_events`,
        )
      ).rows[0];
    const before = await snapshot();

    const result = await runCleanup({ now, mail: createFakeMail(), env });

    expect(result.failed).toEqual([]);
    expect(await snapshot()).toEqual(before);
  });

  it("TC-65 #11 手順 3 の削除で DB が失敗しても手順 4 以降は実行され、T-15 に E-JOB-FAILED", async () => {
    failures.codeAttempts = true;
    await errorEvent(ago(91 * DAY));
    await client.query(
      "insert into code_attempts (ip, fail_count, last_failed_at) values ('203.0.113.1', 3, $1)",
      [ago(25 * HOUR)],
    );

    const result = await runCleanup({ now, mail: createFakeMail(), env });

    expect(result.failed).toEqual(["code_attempts"]);
    expect(await ids("code_attempts")).toEqual(["203.0.113.1"]);
    const { rows } = await client.query<{
      operation: string;
      code: string;
      occurred_at: Date;
    }>("select operation, code, occurred_at from error_events");
    // 手順 6 で 91 日前の行が消え、手順 3 の失敗だけが残る
    expect(rows.map((r) => [r.operation, r.code])).toEqual([
      ["JOB-01", "E-JOB-FAILED"],
    ]);
  });
});
