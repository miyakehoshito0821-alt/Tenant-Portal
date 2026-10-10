// @vitest-environment node
import { describe, expect, it } from "vitest";

import { createFakeLlm } from "@/domain/llm/fake";
import { compose } from "@/domain/services/answering/compose";

// ANS-07 回答の作成（R-02-1、D-10・D-11・D-15、§3 失敗と扱い）。本物の LLM は呼ばない
const pages = [
  {
    label: "B1",
    bookId: "book-1",
    bookName: "設備利用ガイド",
    versionId: "v-1",
    page: 12,
    body: "空調の延長は前日 17 時までに申し込む。",
  },
  {
    label: "B1",
    bookId: "book-1",
    bookName: "設備利用ガイド",
    versionId: "v-1",
    page: 13,
    body: "延長の費用は 1 時間 3,000 円。",
  },
];
const base = {
  question: "平日の夜に空調を延長したい",
  history: [{ question: "空調は何時まで？", answer: "平日 20 時までです。" }],
  pages,
  timeoutMs: 1000,
};

describe("compose: ANS-07 回答の作成", () => {
  it("answered なら本文と根拠（冊の記号とページ番号）を返す", async () => {
    const llm = createFakeLlm(() => ({
      json: {
        result: "answered",
        answer: "前日 17 時までに申し込んでください。",
        sources: [{ book: "B1", page: 12 }],
      },
    }));

    expect(await compose(base, llm)).toEqual({
      ok: true,
      result: "answered",
      answer: "前日 17 時までに申し込んでください。",
      sources: [{ book: "B1", page: 12 }],
    });
  });

  it("no_evidence なら根拠なし", async () => {
    const llm = createFakeLlm(() => ({
      json: { result: "no_evidence", answer: "", sources: [] },
    }));

    expect(await compose(base, llm)).toEqual({
      ok: true,
      result: "no_evidence",
    });
  });

  it("effort medium で呼び、渡したページ（冊の記号・冊名・ページ番号・本文）と前のやりとりと質問を渡す。指示文に設計書の規則を含む", async () => {
    const llm = createFakeLlm(() => ({
      json: { result: "no_evidence", answer: "", sources: [] },
    }));

    await compose(base, llm);

    const body = llm.calls[0];
    expect(body.output_config?.effort).toBe("medium");
    const content = JSON.stringify(body.messages);
    for (const text of [
      "B1",
      "設備利用ガイド",
      "12",
      "空調の延長は前日 17 時までに申し込む。",
      "空調は何時まで？",
      "平日 20 時までです。",
      "平日の夜に空調を延長したい",
    ]) {
      expect(content, text).toContain(text);
    }
    const system = String(body.system);
    for (const phrase of [
      "渡したページに書いてあることだけ",
      "根拠なし",
      "日本語",
      "改行と太字",
    ]) {
      expect(system, phrase).toContain(phrase);
    }
    expect(body.output_config?.format?.schema).toMatchObject({
      properties: {
        result: { type: "string", enum: ["answered", "no_evidence"] },
      },
    });
  });

  it.each([
    [
      "answered なのに本文が空",
      {
        json: {
          result: "answered",
          answer: "",
          sources: [{ book: "B1", page: 12 }],
        },
      },
    ],
    [
      "answered なのに根拠が 0 個",
      { json: { result: "answered", answer: "回答", sources: [] } },
    ],
    [
      "スキーマに合わない応答",
      { json: { result: "maybe", answer: "", sources: [] } },
    ],
    ["refusal", { refusal: true as const, text: "お答えできません" }],
    ["呼び出しの失敗", { error: new Error("接続できません") }],
  ])("%s は失敗（§3）", async (_, reply) => {
    const llm = createFakeLlm(() => reply);
    expect(await compose(base, llm)).toMatchObject({
      ok: false,
      failure: "failed",
    });
  });

  it("打ち切りの時間を過ぎたら打ち切り（D-14）", async () => {
    const llm = createFakeLlm(() => ({ hang: true }));
    expect(await compose({ ...base, timeoutMs: 30 }, llm)).toMatchObject({
      ok: false,
      failure: "timeout",
    });
  });
});
