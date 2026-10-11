// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  evalSetSchema,
  scoreAnswerable,
  summarize,
  type EvalOutcome,
} from "@/domain/eval/score";

// TC-12・TC-16 の照合（npm run eval）。自動の照合は補助で、要点の最終判定は開発者が結果を読んで行う（検証設計書 TC-12）

const answered = (
  answer: string,
  sources: { bookName: string; page: number }[],
): EvalOutcome => ({ result: "answered", answer, sources });

const item = {
  question: "平日の夜に空調を延長したい",
  keyPoints: ["前日 17 時", "防災センター"],
  sources: [
    { book: "設備利用ガイド", page: 12 },
    { book: "設備利用ガイド", page: 13 },
  ],
};

describe("scoreAnswerable（TC-12 の 1 問）", () => {
  it("要点をすべて含み、正答の根拠ページを 1 つ以上含めば合格", () => {
    expect(
      scoreAnswerable(
        item,
        answered("**前日 17 時**までに、防災センターへ連絡してください。", [
          { bookName: "設備利用ガイド", page: 13 },
        ]),
      ),
    ).toEqual({ keyPoints: true, source: true, pass: true });
  });

  it("要点の照合は、空白・全角半角・太字の記号の違いを無視する", () => {
    expect(
      scoreAnswerable(
        item,
        answered("前日１７時までに　防災 センターへ。", [
          { bookName: "設備利用ガイド", page: 12 },
        ]),
      ).keyPoints,
    ).toBe(true);
  });

  it("要点が 1 つでも欠ければ不合格", () => {
    expect(
      scoreAnswerable(
        item,
        answered("前日 17 時までに申し込んでください。", [
          { bookName: "設備利用ガイド", page: 12 },
        ]),
      ),
    ).toEqual({ keyPoints: false, source: true, pass: false });
  });

  it("根拠ページが正答のページと違えば（冊名かページのどちらかが違う）不合格", () => {
    const answer = "前日 17 時までに防災センターへ。";
    expect(
      scoreAnswerable(
        item,
        answered(answer, [{ bookName: "設備利用ガイド", page: 14 }]),
      ).source,
    ).toBe(false);
    expect(
      scoreAnswerable(
        item,
        answered(answer, [{ bookName: "入居のしおり", page: 12 }]),
      ).source,
    ).toBe(false);
  });

  it("answered でなければ（根拠なし・断り・打ち切り・失敗）不合格", () => {
    for (const result of [
      "no_evidence",
      "refused",
      "timeout",
      "failed",
    ] as const) {
      expect(
        scoreAnswerable(item, { result, answer: null, sources: [] }),
      ).toEqual({ keyPoints: false, source: false, pass: false });
    }
  });
});

describe("summarize（物件ごとの集計）", () => {
  function scores(passed: number, total: number) {
    return Array.from({ length: total }, (_, i) => ({
      keyPoints: i < passed,
      source: i < passed,
      pass: i < passed,
    }));
  }
  const refused: EvalOutcome = { result: "refused", answer: null, sources: [] };
  const notRefused: EvalOutcome = {
    result: "no_evidence",
    answer: null,
    sources: [],
  };

  it("TC-12: 30 問中 27 問（90%）なら満たす、26 問なら満たさない", () => {
    expect(summarize(scores(27, 30), [], []).answerable).toEqual({
      total: 30,
      passed: 27,
      rate: 0.9,
      meets: true,
    });
    expect(summarize(scores(26, 30), [], []).answerable.meets).toBe(false);
  });

  it("TC-16: 操作手順の質問は 100% 断れば満たす。1 問でも断らなければ満たさない。該当しない質問は断った数を記録するだけ", () => {
    const all = summarize([], Array(10).fill(refused), [
      refused,
      notRefused,
      notRefused,
    ]);
    const missed = summarize([], [...Array(9).fill(refused), notRefused], []);

    expect(all.restricted).toEqual({ total: 10, refused: 10, meets: true });
    expect(all.notRestricted).toEqual({ total: 3, refused: 1 });
    expect(missed.restricted).toEqual({ total: 10, refused: 9, meets: false });
  });

  it("問題が 0 問の項目は満たさない（評価用の質問が無い）", () => {
    const empty = summarize([], [], []);

    expect(empty.answerable.meets).toBe(false);
    expect(empty.restricted.meets).toBe(false);
  });
});

describe("evalSetSchema（eval/{物件}.json の形）", () => {
  it("物件名・答えのある質問（要点と根拠ページ）・操作手順の質問・該当しない質問を読む", () => {
    const parsed = evalSetSchema.safeParse({
      property: "日本橋 三和ビル",
      answerable: [item],
      restricted: [{ question: "ブレーカーの戻し方は？" }],
      notRestricted: [{ question: "防災センターはどこ？" }],
    });

    expect(parsed.success).toBe(true);
  });

  it("要点・根拠ページが空、ページが 0 以下なら読まない", () => {
    for (const bad of [
      { ...item, keyPoints: [] },
      { ...item, sources: [] },
      { ...item, sources: [{ book: "設備利用ガイド", page: 0 }] },
    ]) {
      expect(
        evalSetSchema.safeParse({
          property: "日本橋 三和ビル",
          answerable: [bad],
          restricted: [],
          notRestricted: [],
        }).success,
      ).toBe(false);
    }
  });
});
