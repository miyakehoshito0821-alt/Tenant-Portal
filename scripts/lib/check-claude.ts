import { z } from "zod";

import {
  callStructured,
  createAnthropicTransport,
  type LlmTransport,
} from "@/domain/llm/client";

// npx tsx scripts/check-claude.ts の中身。本物の Claude API を 1 回呼び、Structured Output が Zod を通ることを確かめる
const checkSchema = z.object({
  capital: z.string(),
  confident: z.boolean(),
});

export async function runCheckClaude(deps: {
  env: Record<string, string | undefined>;
  createLlm?: (apiKey: string) => LlmTransport;
  log: (line: string) => void;
}): Promise<number> {
  const apiKey = deps.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    deps.log(
      "ANTHROPIC_API_KEY が未設定です。.env.local に入れてからもう一度実行してください（Claude API は呼んでいません）",
    );
    return 1;
  }

  const llm = (deps.createLlm ?? createAnthropicTransport)(apiKey);
  const result = await callStructured(
    {
      schema: checkSchema,
      system: "質問に JSON で答える。",
      messages: [{ role: "user", content: "日本の首都はどこですか。" }],
      effort: "low",
      timeoutMs: 60_000,
      maxTokens: 2000,
    },
    llm,
  );

  if (!result.ok) {
    deps.log(`失敗しました: ${result.failure}（${result.detail}）`);
    return 1;
  }
  deps.log(`Zod を通りました: ${JSON.stringify(result.data)}`);
  return 0;
}
