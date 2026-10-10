import { z } from "zod";

import { MESSAGES, type ActionResult } from "@/domain/errors";
import {
  findPageImage,
  findVersionProperty,
} from "@/domain/repositories/pages";
import { newRequestId } from "@/domain/request-id";

import { recordError } from "./error-events";
import { getCurrentStaff } from "./staff-auth";
import { getTenantEntry } from "./tenant-entry";

// API-05 根拠ページ画像の取得。テナントは自分の物件の版だけ、職員（どの職員も is_inquiry か is_maintainer を持つ。
// ck_users_has_role）はすべての物件の版を開ける（S-08・S-13 から）

const pathSchema = z.object({
  versionId: z.uuid(),
  page: z
    .string()
    .regex(/^[1-9][0-9]{0,8}$/)
    .transform(Number),
});

export async function getPageImage(
  input: {
    token: string | undefined;
    staffToken?: string | undefined;
    versionId: string;
    page: string;
  },
  deps: { now: Date },
): Promise<ActionResult<{ webp: Buffer }>> {
  const requestId = newRequestId();
  const imageError = MESSAGES["S-03.E-06"];

  // 手順 1。テナントの入場か、職員のログイン。テナントなら物件を覚えておき、手順 3 で確かめる
  const entry = await getTenantEntry(input.token, { now: deps.now });
  if (!entry.ok) {
    return { ok: false, error: { code: "E-INTERNAL", message: imageError } };
  }
  let tenantPropertyId: string | null = null;
  if (entry.data.status === "active") {
    tenantPropertyId = entry.data.property.id;
  } else {
    const staff = await getCurrentStaff(input.staffToken, { now: deps.now });
    if (!staff.ok) {
      return { ok: false, error: { code: "E-INTERNAL", message: imageError } };
    }
    if (staff.data.status !== "active") {
      const reason = entry.data.status;
      return {
        ok: false,
        error: {
          code: "E-UNAUTHENTICATED",
          message: MESSAGES[reason === "expired" ? "S-01.E-04" : "S-01.E-05"],
          details: { reason },
        },
      };
    }
  }

  // ID やページ番号の形が違えば、存在を教えずに E-NOT-FOUND（共通の入力規則）
  const parsed = pathSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "E-NOT-FOUND", message: imageError } };
  }
  const { versionId, page } = parsed.data;

  try {
    // 手順 2
    const version = await findVersionProperty(versionId);
    if (!version) {
      return {
        ok: false,
        error: { code: "E-VERSION-DELETED", message: MESSAGES["S-03.E-07"] },
      };
    }
    // 手順 3
    if (tenantPropertyId && version.propertyId !== tenantPropertyId) {
      return { ok: false, error: { code: "E-FORBIDDEN", message: imageError } };
    }
    // 手順 4
    const webp = await findPageImage({ versionId, page });
    if (!webp) {
      return { ok: false, error: { code: "E-NOT-FOUND", message: imageError } };
    }
    return { ok: true, data: { webp } };
  } catch (error) {
    await recordError({
      requestId,
      operation: "API-05",
      code: "E-INTERNAL",
      error,
    });
    return { ok: false, error: { code: "E-INTERNAL", message: imageError } };
  }
}
