"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import type { ActionResult } from "@/domain/errors";
import {
  TENANT_COOKIE,
  enterWithTenantCode as enterWithTenantCodeService,
} from "@/domain/services/tenant-entry";

// 接続元が取れない・形が違うときは 1 つの共通の枠で数える（API-01 の補足）
const UNKNOWN_IP = "0.0.0.0";
const ipSchema = z.union([z.ipv4(), z.ipv6()]);

// API-01。S-01 のフォーム（useActionState）から呼ぶ
export async function enterWithTenantCode(
  _prev: ActionResult<never> | null,
  formData: FormData,
): Promise<ActionResult<never>> {
  const forwarded = (await headers()).get("x-forwarded-for") ?? "";
  const parsedIp = ipSchema.safeParse(forwarded.split(",")[0]?.trim());
  const code = formData.get("code");

  const result = await enterWithTenantCodeService(
    {
      code: typeof code === "string" ? code : "",
      ip: parsedIp.success ? parsedIp.data : UNKNOWN_IP,
    },
    { now: new Date() },
  );
  if (!result.ok) return result;

  (await cookies()).set(
    TENANT_COOKIE.name,
    result.data.token,
    TENANT_COOKIE.options,
  );
  // S-01〜S-04 は / の中（SPEC.md Project Structure）。redirect は try の外で呼ぶ
  redirect("/");
}
