"use server";

import { cookies } from "next/headers";

import type { ActionResult } from "@/domain/errors";
import type { PropertyInput } from "@/domain/schemas/property";
import {
  createProperty as createPropertyService,
  deactivateProperty as deactivatePropertyService,
  updateProperty as updatePropertyService,
} from "@/domain/services/properties";
import { STAFF_COOKIE } from "@/domain/services/staff-auth";

// API-22・API-24・API-25。S-11 のモーダルと S-12 が引数で呼ぶ

async function staffToken(): Promise<string | undefined> {
  return (await cookies()).get(STAFF_COOKIE.name)?.value;
}

export async function createProperty(
  input: PropertyInput,
): Promise<ActionResult<{ propertyId: string }>> {
  return createPropertyService(await staffToken(), input, { now: new Date() });
}

export async function updateProperty(
  propertyId: string,
  input: PropertyInput,
): Promise<ActionResult<{ propertyId: string }>> {
  return updatePropertyService(await staffToken(), propertyId, input, {
    now: new Date(),
  });
}

export async function deactivateProperty(
  propertyId: string,
): Promise<ActionResult<{ propertyId: string }>> {
  return deactivatePropertyService(await staffToken(), propertyId, {
    now: new Date(),
  });
}
