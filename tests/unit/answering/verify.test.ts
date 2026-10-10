// @vitest-environment node
import { describe, expect, it } from "vitest";

import { verifySources } from "@/domain/services/answering/verify";

// 検証設計書 §3「根拠の確かめ（ANS-08）」: 渡していないページの根拠は捨て、残らなければ根拠なし（R-02-2）
const given = [
  {
    label: "B1",
    bookId: "book-1",
    bookName: "設備利用ガイド",
    versionId: "v-1",
    page: 12,
    body: "…",
  },
  {
    label: "B1",
    bookId: "book-1",
    bookName: "設備利用ガイド",
    versionId: "v-1",
    page: 13,
    body: "…",
  },
  {
    label: "B2",
    bookId: "book-2",
    bookName: "館内ルール",
    versionId: "v-2",
    page: 3,
    body: "…",
  },
];

describe("verifySources: ANS-08 根拠の確かめ", () => {
  it("渡したページの根拠は、冊名と版を付けて残す", () => {
    expect(
      verifySources(
        { answer: "延長できます。", sources: [{ book: "B1", page: 12 }] },
        given,
      ),
    ).toEqual({
      result: "answered",
      answer: "延長できます。",
      sources: [
        {
          bookId: "book-1",
          bookName: "設備利用ガイド",
          versionId: "v-1",
          page: 12,
        },
      ],
    });
  });

  it("渡していないページ（p.99、知らない冊）の根拠は捨て、残ったものだけにする。重複は 1 つにする", () => {
    const verified = verifySources(
      {
        answer: "回答",
        sources: [
          { book: "B1", page: 99 },
          { book: "B9", page: 3 },
          { book: "B2", page: 3 },
          { book: "B2", page: 3 },
        ],
      },
      given,
    );
    expect(verified).toEqual({
      result: "answered",
      answer: "回答",
      sources: [
        { bookId: "book-2", bookName: "館内ルール", versionId: "v-2", page: 3 },
      ],
    });
  });

  it("1 つも残らなければ根拠なし（回答の本文は使わない）", () => {
    expect(
      verifySources(
        { answer: "作った回答", sources: [{ book: "B1", page: 99 }] },
        given,
      ),
    ).toEqual({ result: "no_evidence" });
  });
});
