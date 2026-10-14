// @vitest-environment node
import { describe, expect, it } from "vitest";

import nextConfig from "../../next.config";

// TC-100 応答ヘッダー（N-06、インフラ・実行環境設計書 §3「応答ヘッダー」）

async function headersFor(source: string) {
  const rules = (await nextConfig.headers?.()) ?? [];
  const rule = rules.find((r) => r.source === source);
  return new Map(rule?.headers.map((h) => [h.key, h.value]));
}

describe("TC-100 応答ヘッダー", () => {
  it("TC-100 #1 すべてのパスに、iframe への読み込みを禁じる CSP と X-Frame-Options、nosniff、Referrer-Policy、HSTS を付ける", async () => {
    const headers = await headersFor("/(.*)");

    const csp = headers.get("Content-Security-Policy") ?? "";
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("form-action 'self'");
    expect(headers.get("X-Frame-Options")).toBe("DENY");
    expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headers.get("Referrer-Policy")).toBe("same-origin");
    expect(headers.get("Strict-Transport-Security")).toBe(
      "max-age=63072000; includeSubDomains",
    );
  });
});
