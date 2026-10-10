import { createHash, randomBytes } from "node:crypto";

import { z } from "zod";

import {
  MESSAGES,
  rateLimitedMessage,
  type ActionResult,
} from "@/domain/errors";
import {
  deleteCodeAttempt,
  findCodeAttempt,
  saveCodeAttempt,
} from "@/domain/repositories/code-attempts";
import { findPropertyById } from "@/domain/repositories/properties";
import {
  findTenantSessionByTokenHash,
  insertTenantSession,
} from "@/domain/repositories/tenant-sessions";
import {
  findTenantByCodeHmac,
  findTenantById,
} from "@/domain/repositories/tenants";
import { newRequestId } from "@/domain/request-id";
import {
  hashTenantCode,
  normalizeTenantCode,
  type RandomBytes,
} from "@/domain/tenant-code";

import { recordError } from "./error-events";

// F-01 テナントの入場（API・IPO 契約書「認証」、API-01・API-02）

const SESSION_DAYS = 90; // R-01-4
const MAX_FAILURES = 10; // R-01-3
const LOCK_MINUTES = 15; // R-01-3
const MAX_CODE_LENGTH = 64; // API-01 の Input
const DAY_MS = 24 * 60 * 60 * 1000;

// Cookie tp_tenant。中身はランダムな 32 バイト（base64url）で、DB には SHA-256 だけを持つ
export const TENANT_COOKIE = {
  name: "tp_tenant",
  options: {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  },
} as const;

// 時計・乱数・鍵はテストで差し替える（検証設計書 前提環境）
type Deps = {
  now: Date;
  random?: RandomBytes;
  hmacKey?: string;
};

const hmacKeySchema = z.string().trim().min(32);

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

// API-01 テナントコードで入場。成功したら Cookie に入れるトークンを返す（Cookie とリダイレクトは Server Action）
export async function enterWithTenantCode(
  input: { code: string; ip: string },
  deps: Deps,
): Promise<ActionResult<{ token: string }>> {
  const requestId = newRequestId();
  try {
    const hmacKey = hmacKeySchema.parse(
      deps.hmacKey ?? process.env.TENANT_CODE_HMAC_KEY,
    );

    // 手順 1。受付停止中なら、正しいコードでも入れない
    const attempt = await findCodeAttempt(input.ip);
    if (attempt?.lockedUntil && attempt.lockedUntil > deps.now) {
      return rateLimited(attempt.lockedUntil);
    }

    // 手順 2〜4
    const code = normalizeTenantCode(input.code);
    const tenant =
      code.length > 0 && code.length <= MAX_CODE_LENGTH
        ? await findTenantByCodeHmac(hashTenantCode(code, hmacKey))
        : null;
    const property =
      tenant?.status === "active"
        ? await findPropertyById(tenant.propertyId)
        : null;
    if (
      !tenant ||
      tenant.status !== "active" ||
      property?.status !== "active"
    ) {
      // 停止が明けていれば 1 から数え直す（R-01-3「10 回続けて」）
      const previous = attempt && !attempt.lockedUntil ? attempt.failCount : 0;
      const failCount = previous + 1;
      const lockedUntil =
        failCount >= MAX_FAILURES
          ? new Date(deps.now.getTime() + LOCK_MINUTES * 60 * 1000)
          : null;
      await saveCodeAttempt(input.ip, {
        failCount,
        lockedUntil,
        lastFailedAt: deps.now,
      });
      return lockedUntil
        ? rateLimited(lockedUntil)
        : {
            ok: false,
            error: { code: "E-CODE-INVALID", message: MESSAGES["S-01.E-09"] },
          };
    }

    // 手順 5・6
    await deleteCodeAttempt(input.ip);
    const token = Buffer.from((deps.random ?? randomBytes)(32)).toString(
      "base64url",
    );
    await insertTenantSession({
      tokenHash: tokenHash(token),
      tenantId: tenant.id,
      codeVersion: tenant.codeVersion,
      createdAt: deps.now,
      expiresAt: new Date(deps.now.getTime() + SESSION_DAYS * DAY_MS),
    });
    return { ok: true, data: { token } };
  } catch (error) {
    await recordError({
      requestId,
      operation: "API-01",
      code: "E-INTERNAL",
      error,
    });
    return {
      ok: false,
      error: { code: "E-INTERNAL", message: MESSAGES["S-01.E-13"] },
    };
  }
}

function rateLimited(until: Date): ActionResult<never> {
  return {
    ok: false,
    error: {
      code: "E-RATE-LIMITED",
      message: rateLimitedMessage(until),
      details: { until: until.toISOString() },
    },
  };
}

export type TenantEntry =
  | { status: "none" }
  | { status: "expired" }
  | { status: "revoked" }
  | {
      status: "active";
      tenant: { id: string; name: string };
      property: { id: string; name: string };
    };

// API-02 入場状態の確認。Cookie の値（無いこともある）を受け取る
export async function getTenantEntry(
  token: string | undefined,
  deps: Pick<Deps, "now">,
): Promise<ActionResult<TenantEntry>> {
  const requestId = newRequestId();
  try {
    if (!token) return { ok: true, data: { status: "none" } };
    const session = await findTenantSessionByTokenHash(tokenHash(token));
    if (!session) return { ok: true, data: { status: "none" } };
    if (session.expiresAt <= deps.now) {
      return { ok: true, data: { status: "expired" } };
    }
    const tenant = await findTenantById(session.tenantId);
    if (
      !tenant ||
      tenant.status !== "active" ||
      tenant.codeVersion !== session.codeVersion
    ) {
      return { ok: true, data: { status: "revoked" } };
    }
    const property = await findPropertyById(tenant.propertyId);
    if (!property || property.status !== "active") {
      return { ok: true, data: { status: "revoked" } };
    }
    return {
      ok: true,
      data: {
        status: "active",
        tenant: { id: tenant.id, name: tenant.name },
        property: { id: property.id, name: property.name },
      },
    };
  } catch (error) {
    await recordError({
      requestId,
      operation: "API-02",
      code: "E-INTERNAL",
      error,
    });
    return {
      ok: false,
      error: { code: "E-INTERNAL", message: MESSAGES["S-01.E-13"] },
    };
  }
}
