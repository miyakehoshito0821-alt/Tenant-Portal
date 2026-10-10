import { Resend } from "resend";
import { z } from "zod";

// メールの送信口（ADR-009、API-07 の手順 7・8）。サーバー側だけで使う

export type OutgoingMail = {
  from: string;
  to: string;
  subject: string;
  text: string;
  idempotencyKey: string;
};

export type MailSendResult = { ok: true } | { ok: false; detail: string };

// 送信先。本物は Resend、テストは fake.ts の偽物（同じ形）
export type MailTransport = {
  send(
    mail: OutgoingMail,
    options: { signal: AbortSignal },
  ): Promise<MailSendResult>;
};

export type MailMessage = {
  to: string[];
  subject: string;
  text: string;
  // Idempotency-Key の前半（例: 引き継ぎ ID）。後ろに宛先を付ける（API-07 の手順 8）
  idempotencyKeyBase: string;
};

export type MailResult =
  { ok: true } | { ok: false; failures: { to: string; detail: string }[] };

type Env = Record<string, string | undefined>;

// 1 通 10 秒（API・IPO 契約 §5）
const TIMEOUT_MS = 10_000;
const DEMO_PREFIX = "【デモ】";

export async function sendMail(
  message: MailMessage,
  deps: { transport?: MailTransport; env?: Env } = {},
): Promise<MailResult> {
  const env = deps.env ?? process.env;
  const from = env.MAIL_FROM?.trim();
  if (!from) {
    return {
      ok: false,
      failures: message.to.map((to) => ({
        to,
        detail: "MAIL_FROM が未設定です",
      })),
    };
  }

  // 独自ドメインなしの Resend はアカウントの持ち主にしか送れないので、
  // MAIL_REDIRECT_TO があれば全員の代わりにそこへ 1 通だけ送る（インフラ・実行環境設計書 §0）
  const redirectTo = env.MAIL_REDIRECT_TO?.trim();
  const recipients = redirectTo
    ? message.to.length > 0
      ? [redirectTo]
      : []
    : message.to;
  const subject = redirectTo
    ? `${DEMO_PREFIX}${message.subject}`
    : message.subject;
  if (recipients.length === 0) return { ok: true };

  const transport = deps.transport ?? defaultTransport(env);
  const failures: { to: string; detail: string }[] = [];
  for (const to of recipients) {
    let result: MailSendResult;
    try {
      result = await transport.send(
        {
          from,
          to,
          subject,
          text: message.text,
          idempotencyKey: `${message.idempotencyKeyBase}:${to}`,
        },
        { signal: AbortSignal.timeout(TIMEOUT_MS) },
      );
    } catch (error) {
      result = {
        ok: false,
        detail: error instanceof Error ? error.name : "Unknown",
      };
    }
    if (!result.ok) failures.push({ to, detail: result.detail });
  }
  return failures.length === 0 ? { ok: true } : { ok: false, failures };
}

const envSchema = z.object({ RESEND_API_KEY: z.string().trim().min(1) });

let transport: MailTransport | undefined;

function defaultTransport(env: Env): MailTransport {
  if (!transport) {
    const parsed = envSchema.safeParse(env);
    if (!parsed.success) {
      throw new Error("RESEND_API_KEY が未設定です");
    }
    transport = createResendTransport(parsed.data.RESEND_API_KEY);
  }
  return transport;
}

export function createResendTransport(apiKey: string): MailTransport {
  const resend = new Resend(apiKey);
  return {
    async send(mail, { signal }) {
      const { error } = await resend.emails.send(
        {
          from: mail.from,
          to: mail.to,
          subject: mail.subject,
          text: mail.text,
        },
        { idempotencyKey: mail.idempotencyKey, signal },
      );
      // 本文や宛先はログと T-15 に出さないので、種類と状態コードだけ返す
      return error
        ? { ok: false, detail: `${error.name} ${error.statusCode ?? "-"}` }
        : { ok: true };
    },
  };
}
