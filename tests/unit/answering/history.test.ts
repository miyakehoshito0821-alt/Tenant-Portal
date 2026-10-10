// @vitest-environment node
import { describe, expect, it } from "vitest";

import { recentHistory } from "@/domain/services/answering/history";

// 検証設計書 §3「前のやりとりの切り出し」: 直近 5 往復だけ、根拠ページの本文を含めない（D-11）
describe("recentHistory: 前のやりとりの切り出し", () => {
  const questions = Array.from({ length: 6 }, (_, i) => ({
    seq: i + 1,
    body: `質問${i + 1}`,
    answer: i % 2 === 0 ? `回答${i + 1}` : null,
    sources: [{ page: 99, body: "根拠ページの本文" }],
  }));

  it("6 問のあとは 2〜6 問目の 5 往復だけ（古い順）", () => {
    expect(recentHistory(questions).map((t) => t.question)).toEqual([
      "質問2",
      "質問3",
      "質問4",
      "質問5",
      "質問6",
    ]);
  });

  it("質問と回答の本文だけで、根拠ページの本文を含めない（回答が無い質問は null）", () => {
    const history = recentHistory(questions);
    expect(history[0]).toEqual({ question: "質問2", answer: null });
    expect(history[1]).toEqual({ question: "質問3", answer: "回答3" });
    expect(JSON.stringify(history)).not.toContain("根拠ページの本文");
  });

  it("seq の順がばらばらでも古い順に並べる。最初の質問では空", () => {
    expect(recentHistory([...questions].reverse())[4].question).toBe("質問6");
    expect(recentHistory([])).toEqual([]);
  });
});
