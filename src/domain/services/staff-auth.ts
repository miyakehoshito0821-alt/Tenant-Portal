import { createHash, randomBytes } from "node:crypto";

import { verifyPassword as verifyPasswordHash } from "@/domain/crypto/password";
import {
  verifyTotp as verifyTotpCode,
  type VerifyTotp,
} from "@/domain/crypto/totp";
import { decryptTotpSecret, parseTotpKey } from "@/domain/crypto/totp-secret";
import {
  MESSAGES,
  staffLoginLockedMessage,
  type ActionResult,
} from "@/domain/errors";
import {
  activateStaffSession,
  deleteStaffSession,
  deleteStaffSessionByTokenHash,
  findStaffSessionByTokenHash,
  insertStaffSession,
  touchStaffSession,
  type StaffSession,
} from "@/domain/repositories/staff-sessions";
import {
  findUserByEmail,
  findUserById,
  recordLoginFailure,
  resetLoginFailures,
} from "@/domain/repositories/users";
import { newRequestId } from "@/domain/request-id";
import { staffStageAllows } from "@/domain/state-transitions";
import type { RandomBytes } from "@/domain/tenant-code";

import { recordError } from "./error-events";

// F-12 職員のログイン（API・IPO 契約書「認証」、API-08・API-09・API-12・API-30）

// T-04 の期限。JOB-01 の削除も同じ値を使う
export const STAFF_SESSION_MS = {
  pending: 10 * 60 * 1000, // pending_mfa の有効期間（Q5）
  idle: 30 * 60 * 1000, // 無操作（R-12-4）
  limit: 12 * 60 * 60 * 1000, // ログインからの最長（R-12-4）
} as const;
const MAX_EMAIL_LENGTH = 254; // API-08 の Input
const MAX_PASSWORD_LENGTH = 256; // API-08 の Input

// 職員が無い・無効なときも照合の時間をそろえるためのハッシュ（誰も知らないランダムなパスワードのもの）
const DUMMY_PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$dYpvfoWU+s9qq+pNl4PFCw$y+r5reMwbUOUygIRR2U9ILBWeyVwFNJvd8desJqDWOU";

// Cookie tp_staff。テナントと同じ属性で Max-Age なし（ブラウザを閉じると消える）。中身はランダムな 32 バイト（base64url）で、
// DB には SHA-256 だけを持つ
export const STAFF_COOKIE = {
  name: "tp_staff",
  options: { httpOnly: true, secure: true, sameSite: "lax", path: "/" },
} as const;

// 時計・乱数・照合の関数・鍵はテストで差し替える（検証設計書 前提環境）
type Deps = {
  now: Date;
  random?: RandomBytes;
  verifyPassword?: (passwordHash: string, password: string) => Promise<boolean>;
  verifyTotp?: VerifyTotp;
  totpKey?: Buffer;
};

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

// API-09・API-10・API-11 の手順 1。パスワードを確かめた段階（pending_mfa）で、作成から 10 分以内のセッション。
// それ以外は null（呼び出し元が E-UNAUTHENTICATED か S-05 へのリダイレクトにする）
export async function findPendingSession(
  token: string | undefined,
  operation: "API-09" | "API-10" | "API-11",
  now: Date,
): Promise<StaffSession | null> {
  const session = token
    ? await findStaffSessionByTokenHash(tokenHash(token))
    : null;
  return session &&
    staffStageAllows(session.stage, operation) &&
    now.getTime() - session.createdAt.getTime() <= STAFF_SESSION_MS.pending
    ? session
    : null;
}

// 照合が通ったあとに T-03 を読み直し、そのあいだに受付停止が書かれていれば解除時刻を返す（R-12-7）。
// 停止の確かめは照合の前にも行うが、同時に送られた試行はどれもその前の確かめを通るので、照合のあとにもう一度見る
export async function lockedAfterVerify(
  userId: string,
  now: Date,
): Promise<Date | null> {
  const latest = await findUserById(userId);
  return latest?.loginLockedUntil && latest.loginLockedUntil > now
    ? latest.loginLockedUntil
    : null;
}

export function rateLimited(until: Date): ActionResult<never> {
  return {
    ok: false,
    error: {
      code: "E-RATE-LIMITED",
      message: staffLoginLockedMessage(until),
      details: { until: until.toISOString() },
    },
  };
}

// API-08 職員ログイン（パスワード）。成功したら Cookie に入れるトークンと次の画面を返す（Cookie とリダイレクトは Server Action）
export async function loginWithPassword(
  input: { email: string; password: string },
  deps: Deps,
): Promise<ActionResult<{ token: string; next: "S-06" | "S-14" }>> {
  const requestId = newRequestId();
  const verifyPassword = deps.verifyPassword ?? verifyPasswordHash;
  const credentials: ActionResult<never> = {
    ok: false,
    error: { code: "E-CREDENTIALS", message: MESSAGES["S-05.E-08"] },
  };
  try {
    // 手順 1。長すぎる入力は探さずに、職員が無いときと同じに扱う
    const user =
      input.email.length <= MAX_EMAIL_LENGTH &&
      input.password.length <= MAX_PASSWORD_LENGTH
        ? await findUserByEmail(input.email.trim())
        : null;
    if (!user || user.status !== "active") {
      await verifyPassword(DUMMY_PASSWORD_HASH, input.password);
      return credentials;
    }

    // 手順 2
    if (user.loginLockedUntil && user.loginLockedUntil > deps.now) {
      return rateLimited(user.loginLockedUntil);
    }

    // 手順 3
    if (!(await verifyPassword(user.passwordHash, input.password))) {
      const lockedUntil = await recordLoginFailure(user.id, deps.now);
      return lockedUntil ? rateLimited(lockedUntil) : credentials;
    }
    const lockedMeanwhile = await lockedAfterVerify(user.id, deps.now);
    if (lockedMeanwhile) return rateLimited(lockedMeanwhile);

    // 手順 4・5
    const token = Buffer.from((deps.random ?? randomBytes)(32)).toString(
      "base64url",
    );
    await insertStaffSession({
      tokenHash: tokenHash(token),
      userId: user.id,
      now: deps.now,
    });
    return {
      ok: true,
      data: { token, next: user.totpSecretEnc ? "S-06" : "S-14" },
    };
  } catch (error) {
    await recordError({
      requestId,
      operation: "API-08",
      code: "E-INTERNAL",
      error,
    });
    return {
      ok: false,
      error: { code: "E-INTERNAL", message: MESSAGES["S-05.E-11"] },
    };
  }
}

// API-09 ワンタイムコードの確認。成功したら次の画面（権限で S-07 / S-11）を返す
export async function verifyOneTimeCode(
  input: { token: string | undefined; code: string },
  deps: Deps,
): Promise<ActionResult<{ next: "S-07" | "S-11" }>> {
  const requestId = newRequestId();
  try {
    // 手順 1
    const session = await findPendingSession(input.token, "API-09", deps.now);
    if (!session) {
      return {
        ok: false,
        error: { code: "E-UNAUTHENTICATED", message: MESSAGES["S-05.E-08"] },
      };
    }

    // 手順 2
    const user = await findUserById(session.userId);
    if (!user || user.status !== "active" || !user.totpSecretEnc) {
      return {
        ok: false,
        error: { code: "E-UNAUTHENTICATED", message: MESSAGES["S-05.E-08"] },
      };
    }
    if (user.loginLockedUntil && user.loginLockedUntil > deps.now) {
      return rateLimited(user.loginLockedUntil);
    }

    // 手順 3
    const secret = decryptTotpSecret(
      user.totpSecretEnc,
      deps.totpKey ?? parseTotpKey(process.env.TOTP_ENCRYPTION_KEY),
    );
    if (
      !(await (deps.verifyTotp ?? verifyTotpCode)(secret, input.code, deps.now))
    ) {
      const lockedUntil = await recordLoginFailure(user.id, deps.now);
      return lockedUntil
        ? rateLimited(lockedUntil)
        : {
            ok: false,
            error: { code: "E-CREDENTIALS", message: MESSAGES["S-06.E-05"] },
          };
    }
    const lockedMeanwhile = await lockedAfterVerify(user.id, deps.now);
    if (lockedMeanwhile) return rateLimited(lockedMeanwhile);

    // 手順 4・5
    await activateStaffSession(session.id, deps.now);
    await resetLoginFailures(user.id, deps.now);
    return { ok: true, data: { next: user.isInquiry ? "S-07" : "S-11" } };
  } catch (error) {
    await recordError({
      requestId,
      operation: "API-09",
      code: "E-INTERNAL",
      error,
    });
    return {
      ok: false,
      error: { code: "E-INTERNAL", message: MESSAGES["S-06.E-08"] },
    };
  }
}

// API-12 ログアウト。セッションが無くても成功。DB の失敗は E-INTERNAL だが、Cookie は呼び出し元が消す
export async function logout(
  token: string | undefined,
): Promise<ActionResult<null>> {
  if (!token) return { ok: true, data: null };
  try {
    await deleteStaffSessionByTokenHash(tokenHash(token));
    return { ok: true, data: null };
  } catch (error) {
    await recordError({
      requestId: newRequestId(),
      operation: "API-12",
      code: "E-INTERNAL",
      error,
    });
    return {
      ok: false,
      error: { code: "E-INTERNAL", message: MESSAGES["S-05.E-11"] },
    };
  }
}

export type StaffEntry =
  | { status: "none" }
  | { status: "expired_idle" }
  | { status: "expired_limit" }
  | {
      status: "active";
      staff: {
        id: string;
        name: string;
        isInquiry: boolean;
        isMaintainer: boolean;
      };
    };

// API-30 ログイン中の職員。職員画面の共通レイアウトと、職員の各操作の先頭の認証に使う
export async function getCurrentStaff(
  token: string | undefined,
  deps: { now: Date },
): Promise<ActionResult<StaffEntry>> {
  const requestId = newRequestId();
  try {
    // 手順 1。pending_mfa ではほかの職員の操作を許さない（TC-68 #3）
    if (!token) return { ok: true, data: { status: "none" } };
    const session = await findStaffSessionByTokenHash(tokenHash(token));
    if (
      !session ||
      !staffStageAllows(session.stage, "API-30") ||
      !session.authenticatedAt
    ) {
      return { ok: true, data: { status: "none" } };
    }

    // 手順 2
    const now = deps.now.getTime();
    if (now - session.authenticatedAt.getTime() > STAFF_SESSION_MS.limit) {
      await deleteStaffSession(session.id);
      return { ok: true, data: { status: "expired_limit" } };
    }
    if (now - session.lastActiveAt.getTime() > STAFF_SESSION_MS.idle) {
      await deleteStaffSession(session.id);
      return { ok: true, data: { status: "expired_idle" } };
    }

    // 手順 3
    const user = await findUserById(session.userId);
    if (!user || user.status !== "active") {
      await deleteStaffSession(session.id);
      return { ok: true, data: { status: "none" } };
    }

    // 手順 4
    await touchStaffSession(session.id, deps.now);
    return {
      ok: true,
      data: {
        status: "active",
        staff: {
          id: user.id,
          name: user.name,
          isInquiry: user.isInquiry,
          isMaintainer: user.isMaintainer,
        },
      },
    };
  } catch (error) {
    await recordError({
      requestId,
      operation: "API-30",
      code: "E-INTERNAL",
      error,
    });
    return {
      ok: false,
      error: { code: "E-INTERNAL", message: MESSAGES["S-05.E-11"] },
    };
  }
}

// S-06 を開いたとき（画面設計書 S-06「権限なし: S-05 を経ずに開いた → S-05 へ」）。コード待ちで 10 分以内のセッションがあるか
export async function hasPendingLogin(
  token: string | undefined,
  deps: { now: Date },
): Promise<ActionResult<boolean>> {
  try {
    return {
      ok: true,
      data: (await findPendingSession(token, "API-09", deps.now)) !== null,
    };
  } catch (error) {
    await recordError({
      requestId: newRequestId(),
      operation: "API-09",
      code: "E-INTERNAL",
      error,
    });
    return {
      ok: false,
      error: { code: "E-INTERNAL", message: MESSAGES["S-06.E-08"] },
    };
  }
}

type ActiveStaff = Extract<StaffEntry, { status: "active" }>["staff"];

// 職員の操作の先頭の認証と権限（API・IPO 契約書「認証」の権限の表）。ログインを終えていなければ E-UNAUTHENTICATED、
// 権限が無ければ E-FORBIDDEN（画面は C.E-12）。API-30 と同じく last_active_at を今にする
export async function authorizeStaff(
  token: string | undefined,
  role: "inquiry" | "maintainer",
  deps: { now: Date },
): Promise<ActionResult<ActiveStaff>> {
  const entry = await getCurrentStaff(token, deps);
  if (!entry.ok) return entry;
  if (entry.data.status !== "active") {
    return {
      ok: false,
      error: {
        code: "E-UNAUTHENTICATED",
        message: MESSAGES["staff.unauthenticated"],
      },
    };
  }
  const { staff } = entry.data;
  if (role === "inquiry" ? !staff.isInquiry : !staff.isMaintainer) {
    return {
      ok: false,
      error: { code: "E-FORBIDDEN", message: MESSAGES[`C.E-12.${role}`] },
    };
  }
  return { ok: true, data: staff };
}
