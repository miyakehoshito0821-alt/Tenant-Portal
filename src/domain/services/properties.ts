import { z } from "zod";

import { MESSAGES, type ActionResult } from "@/domain/errors";
import {
  countActiveTenants,
  deactivatePropertyInDb,
  findPropertyById,
  insertProperty,
  listPropertySummaries,
  updatePropertyInDb,
  type PropertySummary,
} from "@/domain/repositories/properties";
import { listBooksOfProperty, type BookRow } from "@/domain/repositories/books";
import { newRequestId } from "@/domain/request-id";
import { parsePropertyInput } from "@/domain/schemas/property";

import { failStaleVersions } from "./books";
import { recordError } from "./error-events";
import { authorizeStaff } from "./staff-auth";

// F-09 物件の登録と無効化（API-21〜API-25）。マニュアル保守担当だけ。API-23 の冊の一覧はタスク 29 で足す

type Deps = { now: Date };

export type PropertyDetail = {
  property: {
    id: string;
    name: string;
    status: "active" | "inactive";
    emergencyName: string;
    emergencyTel: string;
    officeName: string;
    officeTel: string;
    activeTenantCount: number;
  };
  // 冊（名前順）と反映状態（S-12.E-12）
  books: BookRow[];
};

const saveError = (
  code: "E-NOT-FOUND" | "E-CONFLICT" | "E-INTERNAL",
): ActionResult<never> => ({
  ok: false,
  error: { code, message: MESSAGES["S-12.E-31"] },
});

function validationError(fields: Record<string, string>): ActionResult<never> {
  return {
    ok: false,
    error: {
      code: "E-VALIDATION",
      message: Object.values(fields)[0] ?? MESSAGES["S-11.E-09"],
      fields,
    },
  };
}

async function failed(
  operation: string,
  error: unknown,
  message: string,
): Promise<ActionResult<never>> {
  await recordError({
    requestId: newRequestId(),
    operation,
    code: "E-INTERNAL",
    error,
  });
  return { ok: false, error: { code: "E-INTERNAL", message } };
}

// API-21 物件の一覧（S-11）。名前順に、有効なテナント数・冊数・反映状態の集計を添える
export async function listProperties(
  token: string | undefined,
  deps: Deps,
): Promise<ActionResult<PropertySummary[]>> {
  const staff = await authorizeStaff(token, "maintainer", deps);
  if (!staff.ok) return staff;
  try {
    // 手順 2。30 分を過ぎた取り込み中の版を失敗にしてから読む
    await failStaleVersions(null, deps.now);
    return { ok: true, data: await listPropertySummaries() };
  } catch (error) {
    return failed("API-21", error, MESSAGES["S-11.E-05"]);
  }
}

// API-22 物件の登録。成功したら S-12 へ（画面がその ID で移る）
export async function createProperty(
  token: string | undefined,
  input: Record<string, unknown>,
  deps: Deps,
): Promise<ActionResult<{ propertyId: string }>> {
  const staff = await authorizeStaff(token, "maintainer", deps);
  if (!staff.ok) return staff;
  const parsed = parsePropertyInput(input);
  if (!parsed.ok) return validationError(parsed.fields);
  try {
    return {
      ok: true,
      data: { propertyId: await insertProperty(parsed.data, deps.now) },
    };
  } catch (error) {
    return failed("API-22", error, MESSAGES["S-11.E-09"]);
  }
}

// API-23 物件の詳細（S-12 の Server Component）。いまは物件の情報と有効なテナント数
export async function getProperty(
  token: string | undefined,
  propertyId: string,
  deps: Deps,
): Promise<ActionResult<PropertyDetail>> {
  const staff = await authorizeStaff(token, "maintainer", deps);
  if (!staff.ok) return staff;
  const notFound: ActionResult<never> = {
    ok: false,
    error: { code: "E-NOT-FOUND", message: MESSAGES["S-12.E-16"] },
  };
  const id = z.uuid().safeParse(propertyId);
  if (!id.success) return notFound;
  try {
    const property = await findPropertyById(id.data);
    if (!property) return notFound;
    // 手順 2。この物件の、30 分を過ぎた取り込み中の版を失敗にしてから読む
    await failStaleVersions(property.id, deps.now);
    return {
      ok: true,
      data: {
        property: {
          id: property.id,
          name: property.name,
          status: property.status,
          emergencyName: property.emergencyName,
          emergencyTel: property.emergencyTel,
          officeName: property.officeName,
          officeTel: property.officeTel,
          activeTenantCount: await countActiveTenants(property.id),
        },
        books: await listBooksOfProperty(property.id),
      },
    };
  } catch (error) {
    return failed("API-23", error, MESSAGES["S-12.E-16"]);
  }
}

// API-24 物件情報の変更
export async function updateProperty(
  token: string | undefined,
  propertyId: unknown,
  input: Record<string, unknown>,
  deps: Deps,
): Promise<ActionResult<{ propertyId: string }>> {
  const staff = await authorizeStaff(token, "maintainer", deps);
  if (!staff.ok) return staff;
  const parsed = parsePropertyInput(input);
  if (!parsed.ok) return validationError(parsed.fields);
  const id = z.uuid().safeParse(propertyId);
  if (!id.success) return saveError("E-NOT-FOUND");
  try {
    const property = await findPropertyById(id.data);
    if (!property) return saveError("E-NOT-FOUND");
    if (property.status !== "active") return saveError("E-CONFLICT");
    await updatePropertyInDb(property.id, parsed.data, deps.now);
    return { ok: true, data: { propertyId: property.id } };
  } catch (error) {
    return failed("API-24", error, MESSAGES["S-12.E-31"]);
  }
}

// API-25 物件の無効化（すでに無効なら何もせず成功）。テナント・入場状態・履歴は変えない
export async function deactivateProperty(
  token: string | undefined,
  propertyId: unknown,
  deps: Deps,
): Promise<ActionResult<{ propertyId: string }>> {
  const staff = await authorizeStaff(token, "maintainer", deps);
  if (!staff.ok) return staff;
  const id = z.uuid().safeParse(propertyId);
  if (!id.success) return saveError("E-NOT-FOUND");
  try {
    const property = await findPropertyById(id.data);
    if (!property) return saveError("E-NOT-FOUND");
    await deactivatePropertyInDb(property.id, deps.now);
    return { ok: true, data: { propertyId: property.id } };
  } catch (error) {
    return failed("API-25", error, MESSAGES["S-12.E-31"]);
  }
}
