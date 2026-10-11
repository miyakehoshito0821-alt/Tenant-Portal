"use server";

import { cookies } from "next/headers";

import type { ActionResult } from "@/domain/errors";
import { STAFF_COOKIE } from "@/domain/services/staff-auth";
import {
  createTenant as createTenantService,
  deactivateTenant as deactivateTenantService,
  reissueTenantCode as reissueTenantCodeService,
  type IssuedCode,
} from "@/domain/services/tenants";

// API-18〜API-20。S-10 のモーダルが引数で呼ぶ

async function staffToken(): Promise<string | undefined> {
  return (await cookies()).get(STAFF_COOKIE.name)?.value;
}

export async function createTenant(input: {
  propertyId: string;
  name: string;
}): Promise<ActionResult<IssuedCode>> {
  return createTenantService(await staffToken(), input, { now: new Date() });
}

export async function reissueTenantCode(
  tenantId: string,
): Promise<ActionResult<IssuedCode>> {
  return reissueTenantCodeService(await staffToken(), tenantId, {
    now: new Date(),
  });
}

export async function deactivateTenant(
  tenantId: string,
): Promise<ActionResult<{ tenantId: string }>> {
  return deactivateTenantService(await staffToken(), tenantId, {
    now: new Date(),
  });
}
