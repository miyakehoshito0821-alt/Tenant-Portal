import { beforeEach, describe, expect, it } from "vitest";

import { GET } from "@/app/api/health/route";

import { resetDatabase } from "./setup";

describe("TC-64 死活監視 API-33", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it("TC-64 #1 DB が動いていれば T-14 が空でも 200 { status: ok } と Cache-Control: no-store", async () => {
    const res = await GET();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });
});
