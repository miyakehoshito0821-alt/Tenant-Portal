// @vitest-environment node
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { callStructured } from "@/domain/llm/client";
import { createFakeLlm } from "@/domain/llm/fake";

// 回答生成の方式 §2「共通: LLM の呼び出し」・§3「失敗と扱い」。本物の API は呼ばない
const schema = z.object({
  safety: z.enum(["restricted", "allowed"]),
  keywords: z.array(z.string()).max(10),
});

const base = {
  schema,
  system: "判定する",
  messages: [{ role: "user" as const, content: "ブレーカーの場所はどこ" }],
  effort: "low" as const,
  timeoutMs: 1000,
};

describe("callStructured: LLM の呼び出し口", () => {
  it("スキーマに合う応答は型つきで返り、claude-sonnet-5-5・adaptive・effort・Structured Output で呼ぶ", async () => {
    const llm = createFakeLlm(() => ({
      json: { safety: "allowed", keywords: ["ブレーカー 場所"] },
    }));

    const result = await callStructured(base, llm);

    expect(result).toEqual({
      ok: true,
      data: { safety: "allowed", keywords: ["ブレーカー 場所"] },
    });
    const body = llm.calls[0];
    expect(body.model).toBe("claude-sonnet-5-5");
    expect(body.thinking).toEqual({ type: "adaptive" });
    expect(body.output_config?.effort).toBe("low");
    expect(body.output_config?.format?.type).toBe("json_schema");
    expect(body.system).toBe("判定する");
  });

  it("スキーマに合わない応答（値が一覧に無い）は失敗 invalid", async () => {
    const llm = createFakeLlm(() => ({
      json: { safety: "maybe", keywords: [] },
    }));

    const result = await callStructured(base, llm);

    expect(result.ok).toBe(false);
    expect(!result.ok && result.failure).toBe("invalid");
  });

  it("API が受け付けない制約（配列 10 個まで）も手元の Zod で確かめ、超えれば失敗 invalid", async () => {
    const llm = createFakeLlm(() => ({
      json: { safety: "allowed", keywords: Array(11).fill("語") },
    }));

    const result = await callStructured(base, llm);

    expect(!result.ok && result.failure).toBe("invalid");
  });

  it("JSON でない応答は失敗 invalid", async () => {
    const llm = createFakeLlm(() => ({ text: "すみません" }));

    const result = await callStructured(base, llm);

    expect(!result.ok && result.failure).toBe("invalid");
  });

  it("stop_reason が refusal なら、本文に関わらず失敗 refusal", async () => {
    const llm = createFakeLlm(() => ({
      refusal: true,
      text: "お答えできません",
    }));

    const result = await callStructured(base, llm);

    expect(!result.ok && result.failure).toBe("refusal");
  });

  it("stop_reason が max_tokens なら（JSON が途中で切れている）失敗 invalid", async () => {
    const llm = createFakeLlm(() => ({
      maxTokens: true,
      text: '{"safety":"all',
    }));

    const result = await callStructured(base, llm);

    expect(!result.ok && result.failure).toBe("invalid");
  });

  it("打ち切りの時間を過ぎたら失敗 timeout", async () => {
    const llm = createFakeLlm(() => ({ hang: true }));

    const started = Date.now();
    const result = await callStructured({ ...base, timeoutMs: 50 }, llm);

    expect(!result.ok && result.failure).toBe("timeout");
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("呼び出しが失敗したら失敗 error", async () => {
    const llm = createFakeLlm(() => ({ error: new Error("接続できません") }));

    const result = await callStructured(base, llm);

    expect(!result.ok && result.failure).toBe("error");
  });
});

describe("callStructured: API に送るスキーマの差し替え", () => {
  it("jsonSchema を渡すと API にはそれを送り、検証は Zod のスキーマで行う", async () => {
    const wire = {
      type: "object",
      properties: {
        safety: { type: "string", enum: ["restricted", "allowed"] },
        keywords: { type: "array", items: { type: "string" } },
      },
      required: ["safety", "keywords"],
      additionalProperties: false,
    };
    const llm = createFakeLlm(() => ({
      json: { safety: "allowed", keywords: Array(11).fill("語") },
    }));

    const result = await callStructured({ ...base, jsonSchema: wire }, llm);

    expect(llm.calls[0].output_config?.format?.schema).toEqual(wire);
    // 10 個までの制約は API には送らないが、Zod で確かめる
    expect(!result.ok && result.failure).toBe("invalid");
  });
});
