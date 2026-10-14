import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { generate, generateSecret } from "otplib";
import type { Client } from "pg";

import { verifyPassword } from "@/domain/crypto/password";
import {
  decryptTotpSecret,
  encryptTotpSecret,
  parseTotpKey,
} from "@/domain/crypto/totp-secret";
import {
  STAFF_COOKIE,
  getCurrentStaff,
  loginWithPassword,
  logout,
  verifyOneTimeCode,
} from "@/domain/services/staff-auth";
import {
  confirmTotpEnrollment,
  getTotpEnrollment,
} from "@/domain/services/totp-enrollment";

import { createStaff, resetStaffPassword } from "../../scripts/lib/staff";

import { connectTestDatabase, resetDatabase } from "./setup";

// F-12 / API-08・API-09・API-12・API-30 / T-03・T-04。時計は引数で渡し、ワンタイムコードは
// 固定した時刻の本物の TOTP（otplib）で作る（検証設計書 前提環境）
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

const at = (hhmmss: string) => new Date(`2026-10-10T${hhmmss}+09:00`);

type Staff = { email: string; password: string; secret: string };

// 認証アプリ登録済みの職員を作る（secret は暗号化して T-03 に入れる）
async function staff(
  roles: { inquiry: boolean; maintainer: boolean } = {
    inquiry: true,
    maintainer: false,
  },
  email = "sato@example.com",
): Promise<Staff> {
  const { password } = await createStaff(client, {
    email,
    name: "佐藤",
    ...roles,
  });
  const secret = generateSecret();
  await client.query(
    "update users set totp_secret_enc = $2 where lower(email) = lower($1)",
    [email, encryptTotpSecret(secret, key)],
  );
  return { email, password, secret };
}

function code(secret: string, now: Date): Promise<string> {
  return generate({ secret, epoch: Math.floor(now.getTime() / 1000) });
}

async function user(email = "sato@example.com") {
  const { rows } = await client.query<{
    login_fail_count: number;
    login_locked_until: Date | null;
  }>(
    "select login_fail_count, login_locked_until from users where lower(email) = lower($1)",
    [email],
  );
  return rows[0];
}

async function sessions() {
  const { rows } = await client.query<{
    stage: string;
    authenticated_at: Date | null;
    last_active_at: Date;
  }>("select stage, authenticated_at, last_active_at from staff_sessions");
  return rows;
}

// API-08 と API-09 を通してログインを終え、Cookie の値を返す
async function signIn(s: Staff, now: Date): Promise<string> {
  const login = await loginWithPassword(
    { email: s.email, password: s.password },
    { now },
  );
  if (!login.ok)
    throw new Error(`ログインできませんでした: ${login.error.code}`);
  const verified = await verifyOneTimeCode(
    { token: login.data.token, code: await code(s.secret, now) },
    { now },
  );
  if (!verified.ok) {
    throw new Error(`コードを確かめられませんでした: ${verified.error.code}`);
  }
  return login.data.token;
}

describe("TC-55 職員がログインする", () => {
  it("TC-55 #1 正しいメール（大文字混じり）とパスワードで S-06 へ。T-04 は pending_mfa。Cookie tp_staff は Max-Age なし", async () => {
    const s = await staff();

    const result = await loginWithPassword(
      { email: "Sato@Example.COM", password: s.password },
      { now: at("10:00:00") },
    );

    expect(result.ok && result.data.next).toBe("S-06");
    expect(await sessions()).toEqual([
      expect.objectContaining({ stage: "pending_mfa", authenticated_at: null }),
    ]);
    expect(STAFF_COOKIE.name).toBe("tp_staff");
    expect(STAFF_COOKIE.options).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
    });
  });

  it("TC-55 #2 #1 のあと正しいコードで S-07 へ。T-04 は active で authenticated_at あり、login_fail_count = 0", async () => {
    const s = await staff();
    const now = at("10:00:00");
    const login = await loginWithPassword(
      { email: s.email, password: s.password },
      { now },
    );
    if (!login.ok) throw new Error("ログインできませんでした");
    await client.query("update users set login_fail_count = 3");

    const result = await verifyOneTimeCode(
      { token: login.data.token, code: await code(s.secret, now) },
      { now },
    );

    expect(result).toEqual({ ok: true, data: { next: "S-07" } });
    expect(await sessions()).toEqual([
      { stage: "active", authenticated_at: now, last_active_at: now },
    ]);
    expect((await user()).login_fail_count).toBe(0);
  });

  it("TC-55 #2 前後 1 ステップ（30 秒）のコードは通り、2 ステップ前のコードは通らない", async () => {
    const s = await staff();
    const now = at("10:00:00");
    const login = await loginWithPassword(
      { email: s.email, password: s.password },
      { now },
    );
    if (!login.ok) throw new Error("ログインできませんでした");

    const old = await verifyOneTimeCode(
      { token: login.data.token, code: await code(s.secret, at("09:59:00")) },
      { now },
    );
    const previous = await verifyOneTimeCode(
      { token: login.data.token, code: await code(s.secret, at("09:59:30")) },
      { now },
    );

    expect(old.ok || old.error.code).toBe("E-CREDENTIALS");
    expect(previous.ok).toBe(true);
  });

  it("TC-55 #3 保守担当だけの職員は S-11 へ", async () => {
    const s = await staff({ inquiry: false, maintainer: true });
    const now = at("10:00:00");
    const login = await loginWithPassword(
      { email: s.email, password: s.password },
      { now },
    );
    if (!login.ok) throw new Error("ログインできませんでした");

    const result = await verifyOneTimeCode(
      { token: login.data.token, code: await code(s.secret, now) },
      { now },
    );

    expect(result).toEqual({ ok: true, data: { next: "S-11" } });
  });

  it("TC-55 #4 #2 のあと API-30 は active、staff.isInquiry = true", async () => {
    const s = await staff();
    const token = await signIn(s, at("10:00:00"));

    const result = await getCurrentStaff(token, { now: at("10:01:00") });

    expect(result.ok && result.data).toEqual({
      status: "active",
      staff: {
        id: expect.any(String),
        name: "佐藤",
        isInquiry: true,
        isMaintainer: false,
      },
    });
  });
});

describe("TC-56 ワンタイムコードが違う・無いとログインできない", () => {
  it("TC-56 #1 違うコード / 空 / 数字 6 桁でないものは E-CREDENTIALS と S-06.E-05 の文言。stage は pending_mfa のまま", async () => {
    const s = await staff();
    const now = at("10:00:00");
    const login = await loginWithPassword(
      { email: s.email, password: s.password },
      { now },
    );
    if (!login.ok) throw new Error("ログインできませんでした");
    const right = await code(s.secret, now);
    const wrong = right === "000000" ? "111111" : "000000";

    for (const c of [wrong, "", "12345a", "1234567"]) {
      const result = await verifyOneTimeCode(
        { token: login.data.token, code: c },
        { now },
      );
      expect(result).toEqual({
        ok: false,
        error: {
          code: "E-CREDENTIALS",
          message:
            "ワンタイムコードが正しくありません。認証アプリの最新のコードを入力してください",
        },
      });
    }
    expect((await sessions())[0].stage).toBe("pending_mfa");
  });

  it("TC-56 #2 作成から 10 分 1 秒の pending_mfa は、正しいコードでも E-UNAUTHENTICATED", async () => {
    const s = await staff();
    const login = await loginWithPassword(
      { email: s.email, password: s.password },
      { now: at("10:00:00") },
    );
    if (!login.ok) throw new Error("ログインできませんでした");
    const later = at("10:10:01");

    const result = await verifyOneTimeCode(
      { token: login.data.token, code: await code(s.secret, later) },
      { now: later },
    );

    expect(result.ok || result.error.code).toBe("E-UNAUTHENTICATED");
  });

  it("TC-56 #3 pending_mfa のセッションでは API-30 は none", async () => {
    const s = await staff();
    const login = await loginWithPassword(
      { email: s.email, password: s.password },
      { now: at("10:00:00") },
    );
    if (!login.ok) throw new Error("ログインできませんでした");

    const result = await getCurrentStaff(login.data.token, {
      now: at("10:01:00"),
    });

    expect(result).toEqual({ ok: true, data: { status: "none" } });
  });

  it("TC-56 #4 違うパスワード / 存在しないメール / 無効な職員は、どれも E-CREDENTIALS と S-05.E-08 の文言。存在しないメールでも照合を 1 回行う", async () => {
    const s = await staff();
    await createStaff(client, {
      email: "off@example.com",
      name: "無効",
      inquiry: true,
      maintainer: false,
    });
    await client.query(
      "update users set status = 'inactive' where email = 'off@example.com'",
    );
    const expected = {
      ok: false,
      error: {
        code: "E-CREDENTIALS",
        message: "メールアドレスまたはパスワードが正しくありません",
      },
    };

    const verify = vi.fn(verifyPassword);
    const deps = { now: at("10:00:00"), verifyPassword: verify };
    expect(
      await loginWithPassword({ email: s.email, password: "WRONG-PASS" }, deps),
    ).toEqual(expected);
    expect(
      await loginWithPassword(
        { email: "nobody@example.com", password: s.password },
        deps,
      ),
    ).toEqual(expected);
    expect(
      await loginWithPassword(
        { email: "off@example.com", password: s.password },
        deps,
      ),
    ).toEqual(expected);
    expect(await loginWithPassword({ email: "", password: "" }, deps)).toEqual(
      expected,
    );

    expect(verify).toHaveBeenCalledTimes(4);
    expect(await sessions()).toHaveLength(0);
  });

  it("TC-79 #1 運用者のスクリプトで作った職員（認証アプリ未登録）は、初回ログインで S-14 へ", async () => {
    const { password } = await createStaff(client, {
      email: "new@example.com",
      name: "新人",
      inquiry: true,
      maintainer: false,
    });

    const result = await loginWithPassword(
      { email: "new@example.com", password },
      { now: at("10:00:00") },
    );

    expect(result.ok && result.data.next).toBe("S-14");
  });

  it("TC-79 #2 パスワードの再設定のあとは、新しいパスワードでログインでき、古いパスワードは E-CREDENTIALS", async () => {
    const s = await staff();
    const { password } = await resetStaffPassword(client, { email: s.email });

    const old = await loginWithPassword(
      { email: s.email, password: s.password },
      { now: at("10:00:00") },
    );
    const fresh = await loginWithPassword(
      { email: s.email, password },
      { now: at("10:00:00") },
    );

    expect(old.ok || old.error.code).toBe("E-CREDENTIALS");
    expect(fresh.ok && fresh.data.next).toBe("S-06");
  });
});

describe("TC-58 30 分操作しないとログアウトする", () => {
  it("TC-58 #1・#2 最後の操作から 30 分以内なら active で、last_active_at を今にする", async () => {
    const s = await staff();
    const token = await signIn(s, at("10:00:00"));

    const first = await getCurrentStaff(token, { now: at("10:29:59") });
    expect(first.ok && first.data.status).toBe("active");
    expect((await sessions())[0].last_active_at).toEqual(at("10:29:59"));

    const second = await getCurrentStaff(token, { now: at("10:59:59") });
    expect(second.ok && second.data.status).toBe("active");
  });

  it("TC-58 #3 最後の操作 10:00 から 10:30:01 は expired_idle で、T-04 が消える", async () => {
    const s = await staff();
    const token = await signIn(s, at("10:00:00"));

    const result = await getCurrentStaff(token, { now: at("10:30:01") });

    expect(result).toEqual({ ok: true, data: { status: "expired_idle" } });
    expect(await sessions()).toHaveLength(0);
  });
});

describe("TC-59 ログインから 12 時間でログアウトする", () => {
  it("TC-59 #1・#2 08:00 にログインし 20 分ごとに操作すると、19:59 は active、20:01 は expired_limit で T-04 が消える", async () => {
    const s = await staff();
    const token = await signIn(s, at("08:00:00"));
    // 20 分ごとに操作を続けた状態（最後の操作 19:40）。API-30 を 35 回呼ぶ代わりに、最後の操作日時を書く
    await client.query("update staff_sessions set last_active_at = $1", [
      at("19:40:00"),
    ]);

    const before = await getCurrentStaff(token, { now: at("19:59:00") });
    const after = await getCurrentStaff(token, { now: at("20:01:00") });

    expect(before.ok && before.data.status).toBe("active");
    expect(after).toEqual({ ok: true, data: { status: "expired_limit" } });
    expect(await sessions()).toHaveLength(0);
  });
});

describe("TC-61 職員ログインの受付停止", () => {
  async function failPassword(s: Staff, now: Date) {
    return loginWithPassword({ email: s.email, password: "WRONG" }, { now });
  }

  it("TC-61 #1 パスワード 3 回とコード 1 回の誤りのあと、5 回目の誤りで E-RATE-LIMITED（until = 10:15、S-05.E-12 の文言）", async () => {
    const s = await staff();
    const now = at("10:00:00");
    await failPassword(s, now);
    await failPassword(s, now);
    await failPassword(s, now);
    const login = await loginWithPassword(
      { email: s.email, password: s.password },
      { now },
    );
    if (!login.ok) throw new Error("ログインできませんでした");
    const right = await code(s.secret, now);
    await verifyOneTimeCode(
      {
        token: login.data.token,
        code: right === "000000" ? "111111" : "000000",
      },
      { now },
    );
    expect((await user()).login_fail_count).toBe(4);

    const result = await failPassword(s, now);

    expect(result).toEqual({
      ok: false,
      error: {
        code: "E-RATE-LIMITED",
        message:
          "ログインの誤りが続いたため、15 分間はログインできません。10:15 以降にもう一度お試しください。",
        details: { until: at("10:15:00").toISOString() },
      },
    });
    expect(await user()).toEqual({
      login_fail_count: 0,
      login_locked_until: at("10:15:00"),
    });
  });

  it("TC-61 #2 10:00 に停止されたあと、10:14:59 は正しいパスワードでも E-RATE-LIMITED", async () => {
    const s = await staff();
    for (let i = 0; i < 5; i++) await failPassword(s, at("10:00:00"));

    const result = await loginWithPassword(
      { email: s.email, password: s.password },
      { now: at("10:14:59") },
    );

    expect(result.ok || result.error.code).toBe("E-RATE-LIMITED");
  });

  it("TC-61 #2 コード待ちのあいだに停止されると、正しいワンタイムコードでも E-RATE-LIMITED（S-06.E-09）", async () => {
    // 10:05 にパスワードを通してから、同じメールアドレスで 5 回誤る（停止は 10:20 まで）
    const s = await staff();
    const login = await loginWithPassword(
      { email: s.email, password: s.password },
      { now: at("10:05:00") },
    );
    if (!login.ok) throw new Error("ログインできませんでした");
    for (let i = 0; i < 5; i++) await failPassword(s, at("10:05:00"));
    const later = at("10:14:59");

    const result = await verifyOneTimeCode(
      { token: login.data.token, code: await code(s.secret, later) },
      { now: later },
    );

    expect(result.ok || result.error.code).toBe("E-RATE-LIMITED");
  });

  it("TC-61 #3 10:15:00 に正しいパスワードとコードでログインでき、login_fail_count = 0", async () => {
    const s = await staff();
    for (let i = 0; i < 5; i++) await failPassword(s, at("10:00:00"));

    await signIn(s, at("10:15:00"));

    expect((await user()).login_fail_count).toBe(0);
  });

  it("TC-61 #4 4 回誤ったあと正しくログインを終えると 0 に戻り、次の誤りは 1 回目から数える", async () => {
    const s = await staff();
    for (let i = 0; i < 4; i++) await failPassword(s, at("10:00:00"));

    await signIn(s, at("10:01:00"));
    expect((await user()).login_fail_count).toBe(0);

    const next = await failPassword(s, at("10:02:00"));
    expect(next.ok || next.error.code).toBe("E-CREDENTIALS");
    expect((await user()).login_fail_count).toBe(1);
  });

  // 同時に送られた別の試行が、照合のあいだに 5 回目の誤りを書いた状態を、照合の偽物の中で作る
  async function lockDuringVerify(s: Staff, now: Date): Promise<true> {
    for (let i = 0; i < 5; i++) await failPassword(s, now);
    return true;
  }

  it("TC-61 #5 パスワードの照合のあいだに停止されたら、照合が通っても E-RATE-LIMITED で、T-04 を作らない", async () => {
    const s = await staff();
    const now = at("10:00:00");

    const result = await loginWithPassword(
      { email: s.email, password: s.password },
      { now, verifyPassword: () => lockDuringVerify(s, now) },
    );

    expect(result.ok || result.error.code).toBe("E-RATE-LIMITED");
    expect(await sessions()).toEqual([]);
  });

  it("TC-61 #5 ワンタイムコードの照合のあいだに停止されたら、照合が通っても E-RATE-LIMITED で、セッションは pending のまま", async () => {
    const s = await staff();
    const now = at("10:00:00");
    const login = await loginWithPassword(
      { email: s.email, password: s.password },
      { now },
    );
    if (!login.ok) throw new Error("ログインできませんでした");

    const result = await verifyOneTimeCode(
      { token: login.data.token, code: "000000" },
      { now, verifyTotp: () => lockDuringVerify(s, now) },
    );

    expect(result.ok || result.error.code).toBe("E-RATE-LIMITED");
    expect((await sessions()).map((row) => row.stage)).toEqual(["pending_mfa"]);
  });
});

describe("TC-62 ログアウト", () => {
  it("TC-62 #1 ログイン中に API-12 で T-04 が消え、その Cookie で API-30 は none", async () => {
    const s = await staff();
    const token = await signIn(s, at("10:00:00"));

    const result = await logout(token);

    expect(result).toEqual({ ok: true, data: null });
    expect(await sessions()).toHaveLength(0);
    expect(await getCurrentStaff(token, { now: at("10:01:00") })).toEqual({
      ok: true,
      data: { status: "none" },
    });
  });

  it("TC-62 #2 セッションが無くてもエラーにしない", async () => {
    expect(await logout(undefined)).toEqual({ ok: true, data: null });
    expect(await logout("unknown-token")).toEqual({ ok: true, data: null });
  });
});

describe("API-30 の補足", () => {
  it("無効にした職員のセッションは none になり、T-04 が消える", async () => {
    const s = await staff();
    const token = await signIn(s, at("10:00:00"));
    await client.query("update users set status = 'inactive'");

    const result = await getCurrentStaff(token, { now: at("10:01:00") });

    expect(result).toEqual({ ok: true, data: { status: "none" } });
    expect(await sessions()).toHaveLength(0);
  });

  it("Cookie が無ければ none", async () => {
    expect(await getCurrentStaff(undefined, { now: at("10:00:00") })).toEqual({
      ok: true,
      data: { status: "none" },
    });
  });
});

describe("TC-60 初回ログインで認証アプリを登録する", () => {
  // 認証アプリ未登録の職員を作り、API-08 を通した Cookie の値を返す
  async function newcomer(
    roles: { inquiry: boolean; maintainer: boolean } = {
      inquiry: true,
      maintainer: false,
    },
  ): Promise<{ token: string; password: string }> {
    const { password } = await createStaff(client, {
      email: "new@example.com",
      name: "新人",
      ...roles,
    });
    const login = await loginWithPassword(
      { email: "new@example.com", password },
      { now: at("10:00:00") },
    );
    if (!login.ok) throw new Error("ログインできませんでした");
    expect(login.data.next).toBe("S-14");
    return { token: login.data.token, password };
  }

  async function newcomerRow() {
    const { rows } = await client.query<{
      totp_secret_enc: string | null;
      login_fail_count: number;
    }>(
      "select totp_secret_enc, login_fail_count from users where email = 'new@example.com'",
    );
    return rows[0];
  }

  async function pendingSecret(): Promise<string | null> {
    const { rows } = await client.query<{
      pending_totp_secret_enc: string | null;
    }>("select pending_totp_secret_enc from staff_sessions");
    return rows[0]?.pending_totp_secret_enc ?? null;
  }

  async function ready(token: string, now = at("10:01:00")) {
    const result = await getTotpEnrollment(token, { now });
    if (!result.ok || result.data.status !== "ready") {
      throw new Error("登録の準備ができませんでした");
    }
    return result.data;
  }

  it("TC-60 #2 API-10 を 2 回呼んでも同じ manualKey（4 文字ずつ空白で区切った Base32）。QR コードは SVG。T-04 に暗号化した鍵を持ち、T-03 は空のまま", async () => {
    const { token } = await newcomer();

    const first = await ready(token);
    const second = await ready(token, at("10:02:00"));

    expect(first.manualKey).toMatch(/^[A-Z2-7]{4}( [A-Z2-7]{1,4})+$/);
    expect(second.manualKey).toBe(first.manualKey);
    expect(first.qrSvg).toMatch(/^<svg[\s\S]*<\/svg>\s*$/);
    const stored = await pendingSecret();
    expect(stored).not.toBeNull();
    expect(stored).not.toContain(first.manualKey.replaceAll(" ", ""));
    expect(decryptTotpSecret(stored ?? "", key)).toBe(
      first.manualKey.replaceAll(" ", ""),
    );
    expect((await newcomerRow()).totp_secret_enc).toBeNull();
  });

  it("API-10 を同時に 2 回呼んでも、表示中の鍵は 1 つで、2 回とも同じ manualKey", async () => {
    const { token } = await newcomer();

    const [a, b] = await Promise.all([
      getTotpEnrollment(token, { now: at("10:01:00") }),
      getTotpEnrollment(token, { now: at("10:01:00") }),
    ]);

    expect(a.ok && a.data.status).toBe("ready");
    expect(b.ok && b.data.status).toBe("ready");
    const keyOf = (r: typeof a) =>
      r.ok && r.data.status === "ready" ? r.data.manualKey : null;
    expect(keyOf(a)).toBe(keyOf(b));
    expect(decryptTotpSecret((await pendingSecret()) ?? "", key)).toBe(
      keyOf(a)?.replaceAll(" ", ""),
    );
  });

  it("TC-60 #3 登録を終える前は API-30 が none", async () => {
    const { token } = await newcomer();
    await ready(token);

    expect(await getCurrentStaff(token, { now: at("10:02:00") })).toEqual({
      ok: true,
      data: { status: "none" },
    });
  });

  it("TC-60 #4 違うコードは E-CREDENTIALS と S-14.E-08 の文言で、誤りを 1 回数える", async () => {
    const { token } = await newcomer();
    const { manualKey } = await ready(token);
    const right = await code(manualKey.replaceAll(" ", ""), at("10:02:00"));

    const result = await confirmTotpEnrollment(
      { token, code: right === "000000" ? "111111" : "000000" },
      { now: at("10:02:00") },
    );

    expect(result).toEqual({
      ok: false,
      error: {
        code: "E-CREDENTIALS",
        message:
          "コードが正しくありません。アプリに表示されている最新のコードを入力してください",
      },
    });
    expect((await newcomerRow()).login_fail_count).toBe(1);
    expect((await sessions())[0].stage).toBe("pending_mfa");
  });

  it("TC-60 #5 正しいコードで S-07 へ。T-03 に暗号化した鍵（manualKey とは違う文字列）、T-04 は active で pending の鍵は消える", async () => {
    const { token } = await newcomer();
    const { manualKey } = await ready(token);
    const secret = manualKey.replaceAll(" ", "");
    const now = at("10:02:00");
    await client.query("update users set login_fail_count = 2");

    const result = await confirmTotpEnrollment(
      { token, code: await code(secret, now) },
      { now },
    );

    expect(result).toEqual({ ok: true, data: { next: "S-07" } });
    const row = await newcomerRow();
    expect(row.login_fail_count).toBe(0);
    expect(row.totp_secret_enc).not.toBeNull();
    expect(row.totp_secret_enc).not.toContain(secret);
    expect(decryptTotpSecret(row.totp_secret_enc ?? "", key)).toBe(secret);
    expect(await sessions()).toEqual([
      { stage: "active", authenticated_at: now, last_active_at: now },
    ]);
    expect(await pendingSecret()).toBeNull();
    const current = await getCurrentStaff(token, { now: at("10:03:00") });
    expect(current.ok && current.data.status).toBe("active");
  });

  it("TC-60 #5 保守担当だけの職員は S-11 へ", async () => {
    const { token } = await newcomer({ inquiry: false, maintainer: true });
    const { manualKey } = await ready(token);
    const now = at("10:02:00");

    const result = await confirmTotpEnrollment(
      { token, code: await code(manualKey.replaceAll(" ", ""), now) },
      { now },
    );

    expect(result).toEqual({ ok: true, data: { next: "S-11" } });
  });

  it("TC-60 #6 登録を終えた職員の次のログインは S-06 へ。API-10 は S-06 へのリダイレクトを返す", async () => {
    const { token, password } = await newcomer();
    const { manualKey } = await ready(token);
    const now = at("10:02:00");
    await confirmTotpEnrollment(
      { token, code: await code(manualKey.replaceAll(" ", ""), now) },
      { now },
    );

    const next = await loginWithPassword(
      { email: "new@example.com", password },
      { now: at("11:00:00") },
    );
    if (!next.ok) throw new Error("ログインできませんでした");

    expect(next.data.next).toBe("S-06");
    expect(
      await getTotpEnrollment(next.data.token, { now: at("11:00:30") }),
    ).toEqual({ ok: true, data: { status: "redirect", to: "S-06" } });
  });

  it("仮のセッションが無い・10 分を過ぎたときは、API-10 は S-05 へのリダイレクト、API-11 は E-UNAUTHENTICATED", async () => {
    const { token } = await newcomer();
    const { manualKey } = await ready(token);
    const later = at("10:10:01");

    expect(await getTotpEnrollment(undefined, { now: later })).toEqual({
      ok: true,
      data: { status: "redirect", to: "S-05" },
    });
    expect(await getTotpEnrollment(token, { now: later })).toEqual({
      ok: true,
      data: { status: "redirect", to: "S-05" },
    });
    const result = await confirmTotpEnrollment(
      { token, code: await code(manualKey.replaceAll(" ", ""), later) },
      { now: later },
    );
    expect(result.ok || result.error.code).toBe("E-UNAUTHENTICATED");
  });

  it("API-10 を開く前（pending の鍵が無い）の API-11 は E-UNAUTHENTICATED", async () => {
    const { token } = await newcomer();

    const result = await confirmTotpEnrollment(
      { token, code: "123456" },
      { now: at("10:01:00") },
    );

    expect(result.ok || result.error.code).toBe("E-UNAUTHENTICATED");
  });

  it("受付停止中は、正しいコードでも E-RATE-LIMITED（S-14.E-12）", async () => {
    const { token } = await newcomer();
    const { manualKey } = await ready(token);
    const now = at("10:02:00");
    await client.query(
      "update users set login_locked_until = $1 where email = 'new@example.com'",
      [at("10:15:00")],
    );

    const result = await confirmTotpEnrollment(
      { token, code: await code(manualKey.replaceAll(" ", ""), now) },
      { now },
    );

    expect(result.ok || result.error.code).toBe("E-RATE-LIMITED");
  });

  it("TC-61 #5 コードの照合のあいだに停止されたら、照合が通っても E-RATE-LIMITED で、T-03 に鍵を書かない", async () => {
    const { token } = await newcomer();
    await ready(token);
    const now = at("10:02:00");

    const result = await confirmTotpEnrollment(
      { token, code: "000000" },
      {
        now,
        verifyTotp: async () => {
          await client.query(
            "update users set login_locked_until = $1 where email = 'new@example.com'",
            [at("10:17:00")],
          );
          return true;
        },
      },
    );

    expect(result.ok || result.error.code).toBe("E-RATE-LIMITED");
    expect((await newcomerRow()).totp_secret_enc).toBeNull();
  });
});
