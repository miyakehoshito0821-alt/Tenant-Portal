// @vitest-environment node
import { describe, expect, it } from "vitest";

import { createFakeLlm } from "@/domain/llm/fake";
import { judge } from "@/domain/services/answering/judge";

// ANS-05 判定と検索語（回答生成の方式 D-7・D-8・D-13・D-15、§3 失敗と扱い）。本物の LLM は呼ばない
const base = {
  question: "分電盤のブレーカーが落ちた。どう戻せばいい？",
  history: [],
  timeoutMs: 1000,
};

describe("judge: ANS-05 判定と検索語", () => {
  it("判定「当たる」なら restricted を返す（検索語は使わない）", async () => {
    const llm = createFakeLlm(() => ({
      json: { safety: "restricted", keywords: [] },
    }));

    expect(await judge(base, llm)).toEqual({ ok: true, safety: "restricted" });
  });

  it("判定「当たらない」なら検索語を返す", async () => {
    const llm = createFakeLlm(() => ({
      json: { safety: "allowed", keywords: ["分電盤 場所", "ブレーカー 場所"] },
    }));

    expect(
      await judge({ ...base, question: "ブレーカーの場所はどこ？" }, llm),
    ).toEqual({
      ok: true,
      safety: "allowed",
      keywords: ["分電盤 場所", "ブレーカー 場所"],
    });
  });

  it("effort low で呼び、指示文に設計書の規則・4 つの例・迷えば当たる（D-13）・日本語の検索語（D-15）を含む", async () => {
    const llm = createFakeLlm(() => ({
      json: { safety: "restricted", keywords: [] },
    }));

    await judge(base, llm);

    const body = llm.calls[0];
    expect(body.output_config?.effort).toBe("low");
    const system = String(body.system);
    for (const phrase of [
      "ガス・電気・消防設備の操作手順",
      "場所・連絡先・ルール・費用・届け出",
      "迷うときは",
      "ブレーカーが落ちたらどうする",
      "ブレーカーの場所はどこ",
      "消火器の使い方",
      "消防訓練の日程",
      "日本語",
    ]) {
      expect(system, phrase).toContain(phrase);
    }
  });

  it("API に送るスキーマで safety を 2 値（enum）に縛る（SDK の変換は enum を外すため手で書く）", async () => {
    const llm = createFakeLlm(() => ({
      json: { safety: "restricted", keywords: [] },
    }));

    await judge(base, llm);

    const format = llm.calls[0].output_config?.format;
    expect(format?.type).toBe("json_schema");
    expect(format?.schema).toEqual({
      type: "object",
      properties: {
        safety: { type: "string", enum: ["restricted", "allowed"] },
        keywords: { type: "array", items: { type: "string" } },
      },
      required: ["safety", "keywords"],
      additionalProperties: false,
    });
  });

  it("直前のやりとり（D-8・D-11）を質問と一緒に渡す", async () => {
    const llm = createFakeLlm(() => ({
      json: { safety: "allowed", keywords: ["空調 土日"] },
    }));

    await judge(
      {
        ...base,
        question: "それは土日も同じ？",
        history: [
          {
            question: "空調は何時まで？",
            answer: "平日 8:00〜20:00 です。",
          },
        ],
      },
      llm,
    );

    const content = JSON.stringify(llm.calls[0].messages);
    expect(content).toContain("空調は何時まで？");
    expect(content).toContain("平日 8:00〜20:00 です。");
    expect(content).toContain("それは土日も同じ？");
  });

  it("当たらないのに検索語が 0 個なら失敗（スキーマ違反）", async () => {
    const llm = createFakeLlm(() => ({
      json: { safety: "allowed", keywords: [] },
    }));

    expect(await judge(base, llm)).toMatchObject({
      ok: false,
      failure: "failed",
    });
  });

  it.each([
    ["スキーマに合わない応答", { json: { safety: "maybe", keywords: [] } }],
    ["JSON でない応答", { text: "わかりません" }],
    ["refusal", { refusal: true as const, text: "お答えできません" }],
    ["呼び出しの失敗", { error: new Error("接続できません") }],
  ])(
    "%s は失敗（回答生成の方式 §3: 回答を返さず「失敗」）",
    async (_, reply) => {
      const llm = createFakeLlm(() => reply);

      expect(await judge(base, llm)).toMatchObject({
        ok: false,
        failure: "failed",
      });
    },
  );

  it("打ち切りの時間を過ぎたら打ち切り（D-14）", async () => {
    const llm = createFakeLlm(() => ({ hang: true }));

    expect(await judge({ ...base, timeoutMs: 30 }, llm)).toMatchObject({
      ok: false,
      failure: "timeout",
    });
  });
});
