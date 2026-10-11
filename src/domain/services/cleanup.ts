import { formatJstDate } from "@/domain/datetime";
import { buildErrorDigest } from "@/domain/mail/error-digest";
import { sendMail, type MailTransport } from "@/domain/mail/sender";
import {
  deleteExpiredStaffSessions,
  deleteExpiredTenantSessions,
  deleteOldConversations,
  deleteOldErrorEvents,
  deleteStaleCodeAttempts,
  purgeHandoffContacts,
  summarizeErrorEvents,
} from "@/domain/repositories/cleanup";
import { newRequestId } from "@/domain/request-id";

import { failStaleVersions } from "./books";
import { recordError } from "./error-events";

// JOB-01 定期処理（API・IPO 契約 §4、データモデル設計書 §6）。1 日 1 回、Cron が Route Handler から呼ぶ。
// 各手順は独立に実行し、失敗はログと T-15（E-JOB-FAILED）に残して次の手順へ進む。どの手順も何度流しても結果は同じ

type Env = Record<string, string | undefined>;

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
// T-04 の期限（R-12-4、Q5。staff-auth と同じ値）
const PENDING_MS = 10 * MIN;
const IDLE_MS = 30 * MIN;
const LIMIT_MS = 12 * 60 * MIN;
// 最後の誤りから 1 日（データモデル設計書 §6）
const CODE_ATTEMPT_MS = DAY;
// T-15 の保持（ADR-010）
const ERROR_EVENT_MS = 90 * DAY;
// 要約メールに並べる件数
const DIGEST_LIMIT = 20;
// 日本時間（UTC+9、夏時間なし）
const JST_OFFSET_MS = 9 * 60 * MIN;

export type CleanupResult = { failed: string[] };

export async function runCleanup(deps: {
  now: Date;
  mail?: MailTransport;
  env?: Env;
}): Promise<CleanupResult> {
  const { now } = deps;
  const env = deps.env ?? process.env;
  const requestId = newRequestId();
  const failed: string[] = [];
  const at = (ms: number) => new Date(now.getTime() - ms);

  const steps: [string, () => Promise<unknown>][] = [
    // 手順 1。止まった取り込みを失敗にする（ANS-04、N-05）
    ["book_versions", () => failStaleVersions(null, now)],
    // 手順 2
    ["tenant_sessions", () => deleteExpiredTenantSessions(now)],
    [
      "staff_sessions",
      () =>
        deleteExpiredStaffSessions({
          pendingBefore: at(PENDING_MS),
          idleBefore: at(IDLE_MS),
          limitBefore: at(LIMIT_MS),
        }),
    ],
    // 手順 3
    ["code_attempts", () => deleteStaleCodeAttempts(at(CODE_ATTEMPT_MS))],
    // 手順 4。連絡先は作成から 1 年（N-08、ADR-003）
    ["handoffs", () => purgeHandoffContacts(yearsBefore(now, 1), now)],
    // 手順 5。やりとりは最後の質問から 2 年（N-08）
    ["conversations", () => deleteOldConversations(yearsBefore(now, 2))],
    // 手順 6
    ["error_events", () => deleteOldErrorEvents(at(ERROR_EVENT_MS))],
    // 手順 7
    ["error_digest", () => sendErrorDigest(now, env, deps.mail)],
  ];

  for (const [name, run] of steps) {
    try {
      const result = await run();
      console.info(
        JSON.stringify({
          level: "info",
          requestId,
          operation: "JOB-01",
          step: name,
          result,
        }),
      );
    } catch (error) {
      failed.push(name);
      await recordError({
        requestId,
        operation: "JOB-01",
        code: "E-JOB-FAILED",
        error: new Error(
          `${name}: ${error instanceof Error ? error.message : "失敗"}`,
        ),
      });
    }
  }
  return { failed };
}

function yearsBefore(now: Date, years: number): Date {
  const date = new Date(now);
  date.setUTCFullYear(date.getUTCFullYear() - years);
  return date;
}

// 手順 7。前日（日本時間 0:00〜24:00）の T-15 が 1 件以上あれば、ALERT_MAIL_TO に要約を送る。
// 送れなければ失敗にする（翌日に前日分として送り直さない）
async function sendErrorDigest(
  now: Date,
  env: Env,
  transport?: MailTransport,
): Promise<string> {
  const to = env.ALERT_MAIL_TO?.trim();
  if (!to) return "ALERT_MAIL_TO なし";
  const jstMidnight =
    Math.floor((now.getTime() + JST_OFFSET_MS) / DAY) * DAY - JST_OFFSET_MS;
  const from = new Date(jstMidnight - DAY);
  const summary = await summarizeErrorEvents({
    from,
    to: new Date(jstMidnight),
    limit: DIGEST_LIMIT,
  });
  if (summary.latest.length === 0) return "0 件";
  const day = formatJstDate(from);
  const mail = buildErrorDigest({ day, ...summary });
  const sent = await sendMail(
    { to: [to], ...mail, idempotencyKeyBase: `error-digest:${day}` },
    { transport, env },
  );
  if (!sent.ok) {
    throw new Error(sent.failures.map((f) => f.detail).join(", "));
  }
  return "送信";
}
