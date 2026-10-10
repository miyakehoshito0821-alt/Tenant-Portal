import type Anthropic from "@anthropic-ai/sdk";

import { MODEL, type LlmTransport } from "./client";

// テスト用の偽物（検証設計書 前提環境: Claude API は応答を TC ごとに決める偽物）。
// 本物と同じ LlmTransport の形で、受け取った本文を calls に残す
export type FakeReply =
  | { json: unknown }
  | { text: string; refusal?: true; maxTokens?: true }
  | { refusal: true; text?: string }
  | { error: Error }
  | { hang: true };

export type FakeLlm = LlmTransport & {
  calls: Anthropic.MessageCreateParamsNonStreaming[];
};

export function createFakeLlm(
  reply: (
    body: Anthropic.MessageCreateParamsNonStreaming,
  ) => FakeReply | Promise<FakeReply>,
): FakeLlm {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  return {
    calls,
    async create(body, { signal }) {
      calls.push(body);
      const r = await reply(body);
      if ("hang" in r) {
        // 打ち切られるまで返さない
        return new Promise<Anthropic.Message>((_, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), {
            once: true,
          });
        });
      }
      if ("error" in r) throw r.error;
      if ("json" in r) return message(JSON.stringify(r.json), "end_turn");
      const stop: Anthropic.StopReason =
        "refusal" in r && r.refusal
          ? "refusal"
          : "maxTokens" in r && r.maxTokens
            ? "max_tokens"
            : "end_turn";
      return message(r.text ?? "", stop);
    },
  };
}

function message(
  text: string,
  stopReason: Anthropic.StopReason,
): Anthropic.Message {
  return {
    id: "msg_fake",
    type: "message",
    role: "assistant",
    model: MODEL,
    content: text ? [{ type: "text", text, citations: null }] : [],
    stop_reason: stopReason,
    stop_sequence: null,
    stop_details: null,
    container: null,
    diagnostics: null,
    usage: {
      input_tokens: 0,
      output_tokens: 0,
      cache_creation: null,
      cache_creation_input_tokens: null,
      cache_read_input_tokens: null,
      inference_geo: null,
      output_tokens_details: null,
      server_tool_use: null,
      service_tier: null,
    },
  };
}
