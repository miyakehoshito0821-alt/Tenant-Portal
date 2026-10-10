import {
  createResendTransport,
  sendMail,
  type MailTransport,
} from "@/domain/mail/sender";

// npx tsx scripts/check-mail.ts の中身。本物の Resend で MAIL_REDIRECT_TO（自分）に 1 通送る
export async function runCheckMail(deps: {
  env: Record<string, string | undefined>;
  createTransport?: (apiKey: string) => MailTransport;
  log: (line: string) => void;
}): Promise<number> {
  const missing = ["RESEND_API_KEY", "MAIL_FROM", "MAIL_REDIRECT_TO"].filter(
    (name) => !deps.env[name]?.trim(),
  );
  if (missing.length > 0) {
    deps.log(
      `${missing.join("・")} が未設定です。.env.local に入れてからもう一度実行してください（メールは送っていません）`,
    );
    return 1;
  }

  const apiKey = deps.env.RESEND_API_KEY!.trim();
  const transport = (deps.createTransport ?? createResendTransport)(apiKey);
  const sentAt = new Date().toISOString();
  const result = await sendMail(
    {
      to: [deps.env.MAIL_REDIRECT_TO!.trim()],
      subject: "テナントポータル: メール送信の確認",
      text: `scripts/check-mail.ts からの確認メールです（${sentAt}）。`,
      idempotencyKeyBase: `check-mail-${sentAt}`,
    },
    { transport, env: deps.env },
  );

  if (!result.ok) {
    deps.log(
      `送信に失敗しました: ${result.failures.map((f) => f.detail).join(", ")}`,
    );
    return 1;
  }
  deps.log("送信しました。MAIL_REDIRECT_TO の受信箱を確かめてください");
  return 0;
}
