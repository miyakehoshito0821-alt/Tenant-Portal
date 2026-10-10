import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AnswerCard } from "@/app/_components/AnswerCard";

afterEach(cleanup);

// TC-78 #2（カード）・TC-15 #2: 回答・根拠なし・断りのカード（モック #S-02 の cardHtml を写す）
function byId(id: string): HTMLElement | null {
  return document.querySelector(`[data-id="${id}"]`);
}

describe("S-02 のカード", () => {
  it("回答: E-11 に本文、E-12 のインデックスタブ（冊名と p.ページ）、E-13「解決しなかった」", () => {
    render(
      <AnswerCard
        propertyName="日本橋 三和ビル"
        question={{
          result: "answered",
          answer: "前日 17 時までに申し込んでください。",
          sources: [
            {
              bookId: "b1",
              bookName: "設備利用ガイド",
              versionId: "v1",
              page: 12,
            },
            {
              bookId: "b1",
              bookName: "設備利用ガイド",
              versionId: "v1",
              page: 13,
            },
          ],
          refusal: null,
        }}
      />,
    );

    expect(byId("S-02.E-11")?.className).toBe("answer-card");
    expect(byId("S-02.E-11")?.textContent).toContain(
      "前日 17 時までに申し込んでください。",
    );
    const tabs = document.querySelectorAll('[data-id="S-02.E-12"]');
    expect(tabs).toHaveLength(2);
    expect(tabs[0].className).toBe("index-tab");
    expect(tabs[0].textContent).toBe("設備利用ガイドp.12");
    expect(tabs[0].querySelector(".page")?.textContent).toBe("p.12");
    expect(
      screen
        .getByRole("button", { name: "解決しなかった" })
        .getAttribute("data-id"),
    ).toBe("S-02.E-13");
  });

  it("回答の本文は改行と **太字** だけを書式にし、それ以外（HTML のタグなど）は文字のまま出す", () => {
    render(
      <AnswerCard
        propertyName="日本橋 三和ビル"
        question={{
          result: "answered",
          answer: "**前日 17 時**までに\n<b>申し込み</b>",
          sources: [
            {
              bookId: "b1",
              bookName: "設備利用ガイド",
              versionId: "v1",
              page: 12,
            },
          ],
          refusal: null,
        }}
      />,
    );

    const card = byId("S-02.E-11")!;
    expect(card.querySelector("strong")?.textContent).toBe("前日 17 時");
    expect(card.querySelector("br")).not.toBeNull();
    expect(card.querySelector("b")).toBeNull();
    expect(card.textContent).toContain("<b>申し込み</b>");
  });

  it("根拠なし: E-15 に物件名入りの文と補足、E-16「管理会社につなぐ」", () => {
    render(
      <AnswerCard
        propertyName="日本橋 三和ビル"
        question={{
          result: "no_evidence",
          answer: null,
          sources: [],
          refusal: null,
        }}
      />,
    );

    expect(byId("S-02.E-15")?.className).toBe("answer-card is-none");
    expect(byId("S-02.E-15")?.textContent).toContain(
      "日本橋 三和ビルのマニュアルには、この質問に当たる記載が見つかりませんでした。",
    );
    expect(byId("S-02.E-15")?.textContent).toContain(
      "管理会社の担当者に引き継ぐことができます。",
    );
    expect(
      screen
        .getByRole("button", { name: "管理会社につなぐ" })
        .getAttribute("data-id"),
    ).toBe("S-02.E-16");
  });

  it("TC-15 #2 断り: E-17「この質問にはお答えできません」と決まった文、E-18 の連絡先 2 件（tel: リンク）、E-16", () => {
    render(
      <AnswerCard
        propertyName="日本橋 三和ビル"
        question={{
          result: "refused",
          answer: null,
          sources: [],
          refusal: {
            message:
              "ガス・電気・消防設備の操作手順は、安全のため、このポータルではご案内していません。緊急のときは緊急連絡先へ、それ以外は管理会社へご連絡ください。",
            emergency: { name: "防災センター（24 時間）", tel: "03-3241-5510" },
            office: { name: "管理課", tel: "03-3241-5500" },
          },
        }}
      />,
    );

    const card = byId("S-02.E-17")!;
    expect(card.className).toBe("answer-card is-refusal");
    expect(card.textContent).toContain("この質問にはお答えできません");
    expect(card.textContent).toContain(
      "ガス・電気・消防設備の操作手順は、安全のため、このポータルではご案内していません。緊急のときは緊急連絡先へ、それ以外は管理会社へご連絡ください。",
    );
    const contacts = byId("S-02.E-18")!;
    expect(contacts.textContent).toContain("緊急連絡先");
    expect(contacts.textContent).toContain("防災センター（24 時間）");
    expect(contacts.textContent).toContain("管理会社");
    expect(contacts.textContent).toContain("管理課");
    const links = Array.from(contacts.querySelectorAll("a")).map((a) =>
      a.getAttribute("href"),
    );
    expect(links).toEqual(["tel:03-3241-5510", "tel:03-3241-5500"]);
    expect(
      screen.getByRole("button", { name: "管理会社につなぐ" }),
    ).toBeTruthy();
  });

  it("TC-18 #5 E-13 を押して API-06 が成功すると、E-13 が消え、E-14「「解決しなかった」と記録しました。」と E-16 が出る", async () => {
    const onUnresolved = vi.fn(async () => ({
      ok: true as const,
      data: { questionId: "q-1" },
    }));
    render(
      <AnswerCard
        propertyName="日本橋 三和ビル"
        question={{
          result: "answered",
          answer: "前日 17 時までに申し込んでください。",
          sources: [
            {
              bookId: "b1",
              bookName: "設備利用ガイド",
              versionId: "v1",
              page: 12,
            },
          ],
          refusal: null,
        }}
        onUnresolved={onUnresolved}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "解決しなかった" }));
    });

    expect(onUnresolved).toHaveBeenCalledTimes(1);
    expect(byId("S-02.E-13")).toBeNull();
    expect(byId("S-02.E-14")?.textContent).toContain(
      "「解決しなかった」と記録しました。",
    );
    expect(
      byId("S-02.E-14")?.querySelector('[data-id="S-02.E-16"]')?.textContent,
    ).toBe("管理会社につなぐ");
    expect(byId("S-02.E-23")).toBeNull();
  });

  it("TC-18 #6 API-06 が E-INTERNAL を返すと、E-13 の左に E-23「記録できませんでした。もう一度押してください。」が出て、E-13 は押せるまま", async () => {
    const onUnresolved = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        error: {
          code: "E-INTERNAL",
          message: "記録できませんでした。もう一度押してください。",
        },
      })
      .mockResolvedValueOnce({ ok: true, data: { questionId: "q-1" } });
    render(
      <AnswerCard
        propertyName="日本橋 三和ビル"
        question={{
          result: "answered",
          answer: "前日 17 時までに申し込んでください。",
          sources: [
            {
              bookId: "b1",
              bookName: "設備利用ガイド",
              versionId: "v1",
              page: 12,
            },
          ],
          refusal: null,
        }}
        onUnresolved={onUnresolved}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "解決しなかった" }));
    });

    expect(byId("S-02.E-23")?.textContent).toBe(
      "記録できませんでした。もう一度押してください。",
    );
    const button = byId("S-02.E-13") as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(byId("S-02.E-23")?.nextElementSibling).toBe(button);
    expect(byId("S-02.E-14")).toBeNull();

    await act(async () => {
      fireEvent.click(button);
    });
    expect(byId("S-02.E-23")).toBeNull();
    expect(byId("S-02.E-14")).not.toBeNull();
  });

  it("通信エラー（API-06 の呼び出しが失敗）でも E-23 を出し、E-13 は押せるまま", async () => {
    render(
      <AnswerCard
        propertyName="日本橋 三和ビル"
        question={{
          result: "answered",
          answer: "前日 17 時までに申し込んでください。",
          sources: [
            {
              bookId: "b1",
              bookName: "設備利用ガイド",
              versionId: "v1",
              page: 12,
            },
          ],
          refusal: null,
        }}
        onUnresolved={vi.fn().mockRejectedValue(new TypeError("fetch failed"))}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "解決しなかった" }));
    });

    expect(byId("S-02.E-23")).not.toBeNull();
    expect(byId("S-02.E-13")).not.toBeNull();
  });
});
