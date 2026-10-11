import { randomBytes } from "node:crypto";

import { z } from "zod";

import { MESSAGES, type ActionResult } from "@/domain/errors";
import { findPropertyById } from "@/domain/repositories/properties";
import {
  deactivateTenantInDb,
  findTenantById,
  insertTenant,
  listTenantRows,
  reissueTenantCodeInDb,
} from "@/domain/repositories/tenants";
import { newRequestId } from "@/domain/request-id";
import { parseTenantName } from "@/domain/schemas/tenant";
import {
  formatTenantCode,
  generateTenantCode,
  hashTenantCode,
  type RandomBytes,
} from "@/domain/tenant-code";

import { recordError } from "./error-events";
import { authorizeStaff } from "./staff-auth";

// F-08 テナントの登録とコードの管理（API-17〜API-20）。問い合わせ担当だけ。
// コードは発行・再発行の応答で 1 回だけ返し、どこにも保存しない（DB には HMAC だけ。R-08-2）

const CODE_ATTEMPTS = 3; // code_hmac が重複したときの作り直し（API-18 の手順 4）

// 時計・乱数・鍵はテストで差し替える（検証設計書 前提環境）
type Deps = { now: Date; random?: RandomBytes; hmacKey?: string };

const hmacKeySchema = z.string().trim().min(32);

export type TenantListItem = {
  id: string;
  name: string;
  propertyName: string;
  // 物件が無効なら property_inactive（S-10.E-04 の状態のバッジ）
  status: "active" | "inactive" | "property_inactive";
  codeIssuedAt: Date;
};

export type IssuedCode = { tenantId: string; tenantName: string; code: string };

const saveError = (
  code: "E-NOT-FOUND" | "E-CONFLICT" | "E-INTERNAL",
): ActionResult<never> => ({
  ok: false,
  error: { code, message: MESSAGES["S-10.E-24"] },
});

// API-17 テナントの一覧（S-10、絞り込みは URL のクエリ property）。物件名・テナント名の順
export async function listTenants(
  token: string | undefined,
  filters: { property?: string },
  deps: { now: Date },
): Promise<ActionResult<TenantListItem[]>> {
  const staff = await authorizeStaff(token, "inquiry", deps);
  if (!staff.ok) return staff;
  const propertyId = z.uuid().safeParse(filters.property);
  try {
    const rows = await listTenantRows({
      propertyId: propertyId.success ? propertyId.data : undefined,
    });
    return {
      ok: true,
      data: rows
        .map((row) => ({
          id: row.id,
          name: row.name,
          propertyName: row.propertyName,
          status:
            row.propertyStatus === "inactive"
              ? ("property_inactive" as const)
              : row.status,
          codeIssuedAt: row.codeIssuedAt,
        }))
        .sort(
          (a, b) =>
            a.propertyName.localeCompare(b.propertyName, "ja") ||
            a.name.localeCompare(b.name, "ja"),
        ),
    };
  } catch (error) {
    await recordError({
      requestId: newRequestId(),
      operation: "API-17",
      code: "E-INTERNAL",
      error,
    });
    return {
      ok: false,
      error: { code: "E-INTERNAL", message: MESSAGES["S-10.E-06"] },
    };
  }
}

// API-18 テナントの登録
export async function createTenant(
  token: string | undefined,
  input: { propertyId: unknown; name: unknown },
  deps: Deps,
): Promise<ActionResult<IssuedCode>> {
  // 手順 1
  const staff = await authorizeStaff(token, "inquiry", deps);
  if (!staff.ok) return staff;
  // 手順 2
  const parsed = parseTenantName(input.name);
  if (!parsed.ok) {
    return {
      ok: false,
      error: {
        code: "E-VALIDATION",
        message: parsed.fields.name,
        fields: parsed.fields,
      },
    };
  }
  const propertyId = z.uuid().safeParse(input.propertyId);
  if (!propertyId.success) return saveError("E-NOT-FOUND");
  const requestId = newRequestId();
  try {
    // 手順 3
    const property = await findPropertyById(propertyId.data);
    if (!property) return saveError("E-NOT-FOUND");
    if (property.status !== "active") {
      return {
        ok: false,
        error: { code: "E-CONFLICT", message: MESSAGES["S-10.E-25"] },
      };
    }
    // 手順 4・5
    const hmacKey = hmacKeySchema.parse(
      deps.hmacKey ?? process.env.TENANT_CODE_HMAC_KEY,
    );
    for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
      const code = generateTenantCode(deps.random ?? randomBytes);
      const tenantId = await insertTenant({
        propertyId: property.id,
        name: parsed.name,
        codeHmac: hashTenantCode(code, hmacKey),
        now: deps.now,
      });
      if (tenantId) {
        return {
          ok: true,
          data: {
            tenantId,
            tenantName: parsed.name,
            code: formatTenantCode(code),
          },
        };
      }
    }
    throw new Error(`コードが ${CODE_ATTEMPTS} 回続けて重複しました`);
  } catch (error) {
    await recordError({
      requestId,
      operation: "API-18",
      code: "E-INTERNAL",
      error,
    });
    return saveError("E-INTERNAL");
  }
}

// API-19・API-20 の手順 2。テナントとその物件を読む（無ければ E-NOT-FOUND、物件が無効なら E-CONFLICT）
async function findManagedTenant(tenantId: unknown) {
  const id = z.uuid().safeParse(tenantId);
  const tenant = id.success ? await findTenantById(id.data) : null;
  if (!tenant) return saveError("E-NOT-FOUND");
  const property = await findPropertyById(tenant.propertyId);
  if (!property) return saveError("E-NOT-FOUND");
  if (property.status !== "active") return saveError("E-CONFLICT");
  return { ok: true as const, data: tenant };
}

// API-19 テナントコードの再発行（無効なテナントは有効に戻す、R-08-4）
export async function reissueTenantCode(
  token: string | undefined,
  tenantId: unknown,
  deps: Deps,
): Promise<ActionResult<IssuedCode>> {
  const staff = await authorizeStaff(token, "inquiry", deps);
  if (!staff.ok) return staff;
  const requestId = newRequestId();
  try {
    const found = await findManagedTenant(tenantId);
    if (!found.ok) return found;
    const tenant = found.data;
    const hmacKey = hmacKeySchema.parse(
      deps.hmacKey ?? process.env.TENANT_CODE_HMAC_KEY,
    );
    for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
      const code = generateTenantCode(deps.random ?? randomBytes);
      const updated = await reissueTenantCodeInDb({
        id: tenant.id,
        codeVersion: tenant.codeVersion,
        codeHmac: hashTenantCode(code, hmacKey),
        now: deps.now,
      });
      if (updated === false) {
        throw new Error("同時に再発行されたため、コードの版が変わっていました");
      }
      if (updated) {
        return {
          ok: true,
          data: {
            tenantId: tenant.id,
            tenantName: tenant.name,
            code: formatTenantCode(code),
          },
        };
      }
    }
    throw new Error(`コードが ${CODE_ATTEMPTS} 回続けて重複しました`);
  } catch (error) {
    await recordError({
      requestId,
      operation: "API-19",
      code: "E-INTERNAL",
      error,
    });
    return saveError("E-INTERNAL");
  }
}

// API-20 テナントの無効化（すでに無効なら何もせず成功）
export async function deactivateTenant(
  token: string | undefined,
  tenantId: unknown,
  deps: { now: Date },
): Promise<ActionResult<{ tenantId: string }>> {
  const staff = await authorizeStaff(token, "inquiry", deps);
  if (!staff.ok) return staff;
  const requestId = newRequestId();
  try {
    const found = await findManagedTenant(tenantId);
    if (!found.ok) return found;
    await deactivateTenantInDb(found.data.id, deps.now);
    return { ok: true, data: { tenantId: found.data.id } };
  } catch (error) {
    await recordError({
      requestId,
      operation: "API-20",
      code: "E-INTERNAL",
      error,
    });
    return saveError("E-INTERNAL");
  }
}
