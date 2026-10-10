// @vitest-environment node
import { describe, expect, it } from "vitest";

import { runCheckClaude } from "../../../scripts/lib/check-claude";

describe("scripts/check-claude.ts", () => {
  it("ANTHROPIC_API_KEY が無いときは呼び出さずに、分かるエラーで止まる", async () => {
    const logs: string[] = [];
    let called = false;

    const code = await runCheckClaude({
      env: {},
      createLlm: () => {
        called = true;
        throw new Error("呼ばれてはいけない");
      },
      log: (line) => logs.push(line),
    });

    expect(code).toBe(1);
    expect(called).toBe(false);
    expect(logs.join("\n")).toContain("ANTHROPIC_API_KEY");
  });
});
