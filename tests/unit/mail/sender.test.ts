// @vitest-environment node
import { describe, expect, it } from "vitest";

import { createFakeMail } from "@/domain/mail/fake";
import { sendMail } from "@/domain/mail/sender";

// API-07 の手順 7・8、インフラ・実行環境設計書 §0（R-05-7 の行）。本物の Resend は呼ばない
const mail = {
  to: ["inquiry1@example.com", "inquiry2@example.com"],
  subject: "引き継ぎが届きました",
  text: "本文",
  idempotencyKeyBase: "handoff-1",
};

describe("sendMail: Resend の送信口", () => {
  it("MAIL_REDIRECT_TO が空なら、渡された宛先に 1 人 1 通、件名はそのまま、送信元は MAIL_FROM", async () => {
    const fake = createFakeMail();

    const result = await sendMail(mail, {
      transport: fake,
      env: { MAIL_FROM: "onboarding@resend.dev", MAIL_REDIRECT_TO: "" },
    });

    expect(result).toEqual({ ok: true });
    expect(fake.sent).toEqual([
      {
        from: "onboarding@resend.dev",
        to: "inquiry1@example.com",
        subject: "引き継ぎが届きました",
        text: "本文",
        idempotencyKey: "handoff-1:inquiry1@example.com",
      },
      {
        from: "onboarding@resend.dev",
        to: "inquiry2@example.com",
        subject: "引き継ぎが届きました",
        text: "本文",
        idempotencyKey: "handoff-1:inquiry2@example.com",
      },
    ]);
  });

  it("MAIL_REDIRECT_TO があれば、全員の代わりにそのアドレス 1 つへ 1 通、件名の先頭に「【デモ】」", async () => {
    const fake = createFakeMail();

    const result = await sendMail(mail, {
      transport: fake,
      env: {
        MAIL_FROM: "onboarding@resend.dev",
        MAIL_REDIRECT_TO: "developer@example.com",
      },
    });

    expect(result).toEqual({ ok: true });
    expect(fake.sent).toEqual([
      {
        from: "onboarding@resend.dev",
        to: "developer@example.com",
        subject: "【デモ】引き継ぎが届きました",
        text: "本文",
        idempotencyKey: "handoff-1:developer@example.com",
      },
    ]);
  });

  it("送信が失敗したら、失敗した宛先と理由を失敗として返す（残りの宛先には送る）", async () => {
    const fake = createFakeMail((m) =>
      m.to === "inquiry1@example.com"
        ? { ok: false, detail: "validation_error 422" }
        : { ok: true },
    );

    const result = await sendMail(mail, {
      transport: fake,
      env: { MAIL_FROM: "onboarding@resend.dev" },
    });

    expect(result).toEqual({
      ok: false,
      failures: [
        { to: "inquiry1@example.com", detail: "validation_error 422" },
      ],
    });
    expect(fake.sent.map((m) => m.to)).toEqual([
      "inquiry1@example.com",
      "inquiry2@example.com",
    ]);
  });

  it("送信口が例外を投げても、失敗として返す", async () => {
    const fake = createFakeMail(() => {
      throw new Error("接続できません");
    });

    const result = await sendMail(
      { ...mail, to: ["inquiry1@example.com"] },
      { transport: fake, env: { MAIL_FROM: "onboarding@resend.dev" } },
    );

    expect(result).toEqual({
      ok: false,
      failures: [{ to: "inquiry1@example.com", detail: "Error" }],
    });
  });

  it("MAIL_FROM が無ければ送らずに失敗として返す", async () => {
    const fake = createFakeMail();

    const result = await sendMail(mail, { transport: fake, env: {} });

    expect(result.ok).toBe(false);
    expect(fake.sent).toEqual([]);
  });

  it("宛先が 0 人なら何も送らず成功", async () => {
    const fake = createFakeMail();

    const result = await sendMail(
      { ...mail, to: [] },
      { transport: fake, env: { MAIL_FROM: "onboarding@resend.dev" } },
    );

    expect(result).toEqual({ ok: true });
    expect(fake.sent).toEqual([]);
  });
});
