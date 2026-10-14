import { generateSecret, generateURI } from "otplib";
import { toString as toQrString } from "qrcode";

import {
  verifyTotp as verifyTotpCode,
  type VerifyTotp,
} from "@/domain/crypto/totp";
import {
  decryptTotpSecret,
  encryptTotpSecret,
  parseTotpKey,
} from "@/domain/crypto/totp-secret";
import { MESSAGES, type ActionResult } from "@/domain/errors";
import {
  confirmTotpEnrollmentInDb,
  ensurePendingTotpSecret,
} from "@/domain/repositories/staff-sessions";
import {
  findUserById,
  findUserEmail,
  recordLoginFailure,
} from "@/domain/repositories/users";
import { newRequestId } from "@/domain/request-id";

import { recordError } from "./error-events";
import {
  findPendingSession,
  lockedAfterVerify,
  rateLimited,
} from "./staff-auth";

// 初回ログインの認証アプリの登録（R-12-5、API-10・API-11）

const ISSUER = "テナントポータル"; // API-10 の手順 3
const KEY_GROUP = 4; // 手入力用のキーは 4 文字ずつ空白で区切る（S-14.E-06）

// 時計・照合の関数・鍵はテストで差し替える（検証設計書 前提環境）
type Deps = { now: Date; verifyTotp?: VerifyTotp; totpKey?: Buffer };

function totpKey(deps: Deps): Buffer {
  return deps.totpKey ?? parseTotpKey(process.env.TOTP_ENCRYPTION_KEY);
}

export type TotpEnrollment =
  | { status: "redirect"; to: "S-05" | "S-06" }
  | { status: "ready"; qrSvg: string; manualKey: string };

// API-10 認証アプリの登録情報（S-14 の Server Component）。表示中の鍵があればそれを返し直す
export async function getTotpEnrollment(
  token: string | undefined,
  deps: Deps,
): Promise<ActionResult<TotpEnrollment>> {
  try {
    // 手順 1
    const session = await findPendingSession(token, "API-10", deps.now);
    const user = session ? await findUserById(session.userId) : null;
    if (!session || !user || user.status !== "active") {
      return { ok: true, data: { status: "redirect", to: "S-05" } };
    }
    if (user.totpSecretEnc) {
      return { ok: true, data: { status: "redirect", to: "S-06" } };
    }

    // 手順 2。鍵はまだ無いときだけ書き、今の鍵を受け取る（同時に開いても先に書かれた鍵を使う）
    const key = totpKey(deps);
    const stored =
      session.pendingTotpSecretEnc ??
      (await ensurePendingTotpSecret(
        session.id,
        encryptTotpSecret(generateSecret(), key),
      ));
    if (!stored) throw new Error("表示中の鍵を書けませんでした");
    const secret = decryptTotpSecret(stored, key);

    // 手順 3
    const email = await findUserEmail(user.id);
    if (!email) throw new Error("職員のメールアドレスを読めませんでした");
    const uri = generateURI({ issuer: ISSUER, label: email, secret });
    const qrSvg = await toQrString(uri, { type: "svg", margin: 0 });
    return {
      ok: true,
      data: {
        status: "ready",
        qrSvg,
        manualKey:
          secret.match(new RegExp(`.{1,${KEY_GROUP}}`, "g"))?.join(" ") ??
          secret,
      },
    };
  } catch (error) {
    await recordError({
      requestId: newRequestId(),
      operation: "API-10",
      code: "E-INTERNAL",
      error,
    });
    return {
      ok: false,
      error: { code: "E-INTERNAL", message: MESSAGES["S-14.E-11"] },
    };
  }
}

// API-11 認証アプリの登録の確定。成功したら次の画面（権限で S-07 / S-11）を返す
export async function confirmTotpEnrollment(
  input: { token: string | undefined; code: string },
  deps: Deps,
): Promise<ActionResult<{ next: "S-07" | "S-11" }>> {
  const unauthenticated: ActionResult<never> = {
    ok: false,
    error: { code: "E-UNAUTHENTICATED", message: MESSAGES["S-05.E-08"] },
  };
  try {
    // 手順 1
    const session = await findPendingSession(input.token, "API-11", deps.now);
    if (!session?.pendingTotpSecretEnc) return unauthenticated;
    const user = await findUserById(session.userId);
    if (!user || user.status !== "active") return unauthenticated;

    // 手順 2
    if (user.loginLockedUntil && user.loginLockedUntil > deps.now) {
      return rateLimited(user.loginLockedUntil);
    }

    // 手順 3
    const secret = decryptTotpSecret(
      session.pendingTotpSecretEnc,
      totpKey(deps),
    );
    const verify = deps.verifyTotp ?? verifyTotpCode;
    if (!(await verify(secret, input.code, deps.now))) {
      const lockedUntil = await recordLoginFailure(user.id, deps.now);
      return lockedUntil
        ? rateLimited(lockedUntil)
        : {
            ok: false,
            error: { code: "E-CREDENTIALS", message: MESSAGES["S-14.E-08"] },
          };
    }
    const lockedMeanwhile = await lockedAfterVerify(user.id, deps.now);
    if (lockedMeanwhile) return rateLimited(lockedMeanwhile);

    // 手順 4・5
    if (!(await confirmTotpEnrollmentInDb(session.id, deps.now))) {
      return unauthenticated;
    }
    return { ok: true, data: { next: user.isInquiry ? "S-07" : "S-11" } };
  } catch (error) {
    await recordError({
      requestId: newRequestId(),
      operation: "API-11",
      code: "E-INTERNAL",
      error,
    });
    return {
      ok: false,
      error: { code: "E-INTERNAL", message: MESSAGES["S-14.E-10"] },
    };
  }
}
