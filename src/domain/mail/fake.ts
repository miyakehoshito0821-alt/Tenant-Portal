import type { MailSendResult, MailTransport, OutgoingMail } from "./sender";

// テスト用の偽物（検証設計書 前提環境: Resend は送信内容を記録する偽物）
export type FakeMail = MailTransport & { sent: OutgoingMail[] };

export function createFakeMail(
  reply: (mail: OutgoingMail) => MailSendResult = () => ({ ok: true }),
): FakeMail {
  const sent: OutgoingMail[] = [];
  return {
    sent,
    async send(mail) {
      sent.push(mail);
      return reply(mail);
    },
  };
}
