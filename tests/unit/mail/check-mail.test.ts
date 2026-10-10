// @vitest-environment node
import { describe, expect, it } from "vitest";

import { runCheckMail } from "../../../scripts/lib/check-mail";

describe("scripts/check-mail.ts", () => {
  it.each([
    [{ MAIL_FROM: "a@b.co", MAIL_REDIRECT_TO: "c@d.co" }, "RESEND_API_KEY"],
    [{ RESEND_API_KEY: "re_x", MAIL_REDIRECT_TO: "c@d.co" }, "MAIL_FROM"],
    [{ RESEND_API_KEY: "re_x", MAIL_FROM: "a@b.co" }, "MAIL_REDIRECT_TO"],
  ])("%j のときは送らずに、足りない %s を示して止まる", async (env, name) => {
    const logs: string[] = [];
    let called = false;

    const code = await runCheckMail({
      env,
      createTransport: () => {
        called = true;
        throw new Error("呼ばれてはいけない");
      },
      log: (line) => logs.push(line),
    });

    expect(code).toBe(1);
    expect(called).toBe(false);
    expect(logs.join("\n")).toContain(name);
  });
});
