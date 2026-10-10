import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HandoffDetailView } from "@/app/staff/_components/HandoffDetailView";
import type { HandoffDetail } from "@/domain/services/handoff-list";

vi.mock("next/navigation", () => ({ useRouter: () => router }));
const router = { refresh: vi.fn() };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// TC-78 #9 S-08: 連絡先あり / contactPurged / E-NOT-FOUND
function byId(id: string): HTMLElement | null {
  return document.querySelector(`[data-id="${id}"]`);
}

const detail: HandoffDetail = {
  createdAt: new Date("2026-10-09T13:14:00Z"),
  propertyName: "日本橋 三和ビル",
  tenantName: "株式会社アオバ設計",
  callback: "tel",
  contact: {
    name: "山本 彩",
    dept: null,
    tel: "090-1234-5678",
    email: null,
  },
  contactPurged: false,
  questions: [
    {
      body: "空調の延長は？",
      result: "answered",
      answer: "**前日 17 時**までに。",
      sources: [{ bookName: "設備利用ガイド", versionId: "v-1", page: 12 }],
      unresolved: true,
    },
    {
      body: "プールは？",
      result: "no_evidence",
      answer: null,
      sources: [],
      unresolved: false,
    },
    {
      body: "ガスの元栓は？",
      result: "refused",
      answer: null,
      sources: [],
      unresolved: false,
    },
    {
      body: "ブレーカーは？",
      result: "timeout",
      answer: null,
      sources: [],
      unresolved: false,
    },
  ],
};

describe("TC-78 #9 S-08 引き継ぎの詳細", () => {
  it("連絡先あり: E-01（一覧へ・絞り込みを残す）、E-02・E-03、E-04 に E-05〜E-13。未入力は「—」。折り返しは「電話で折り返す」", () => {
    render(
      <HandoffDetailView
        detail={detail}
        backHref="/staff/handoffs?property=p-1"
      />,
    );

    const back = screen.getByRole("link", { name: "引き継ぎの一覧に戻る" });
    expect(back.getAttribute("data-id")).toBe("S-08.E-01");
    expect(back.getAttribute("href")).toBe("/staff/handoffs?property=p-1");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "やりとり",
    );
    expect(byId("S-08.E-05")?.textContent).toBe("2026-10-09 22:14");
    expect(byId("S-08.E-06")?.textContent).toBe("日本橋 三和ビル");
    expect(byId("S-08.E-07")?.textContent).toBe("株式会社アオバ設計");
    expect(byId("S-08.E-09")?.textContent).toBe("電話で折り返す");
    expect(byId("S-08.E-10")?.textContent).toBe("山本 彩");
    expect(byId("S-08.E-11")?.textContent).toBe("—");
    expect(byId("S-08.E-12")?.textContent).toBe("090-1234-5678");
    expect(byId("S-08.E-13")?.textContent).toBe("—");
    expect(byId("S-08.E-14")).toBeNull();
    expect(byId("S-08.E-15")).toBeNull();
  });

  it("やりとり: E-16 の吹き出しと E-18 のカード。印は「断った」「根拠なし」「解決しなかった」（テキスト）。根拠つきは回答（太字の書式）と E-17", () => {
    render(<HandoffDetailView detail={detail} backHref="/staff/handoffs" />);

    expect(
      Array.from(document.querySelectorAll('[data-id="S-08.E-16"]')).map(
        (el) => el.textContent,
      ),
    ).toEqual([
      "空調の延長は？",
      "プールは？",
      "ガスの元栓は？",
      "ブレーカーは？",
    ]);
    const cards = Array.from(
      document.querySelectorAll<HTMLElement>('[data-id="S-08.E-18"]'),
    );
    expect(cards.map((c) => c.className)).toEqual([
      "answer-card",
      "answer-card is-none",
      "answer-card is-refusal",
      "answer-card is-none",
    ]);
    const badges = cards.map((c) =>
      Array.from(c.querySelectorAll(".badge")).map((b) => b.textContent),
    );
    expect(badges).toEqual([["解決しなかった"], ["根拠なし"], ["断った"], []]);
    expect(cards[0].querySelector("strong")?.textContent).toBe("前日 17 時");
    const tab = cards[0].querySelector('[data-id="S-08.E-17"]');
    expect(tab?.textContent).toBe("設備利用ガイドp.12");
    expect(cards[1].textContent).toContain(
      "（マニュアルに当たる記載が見つからず、回答なし）",
    );
    expect(cards[2].textContent).toContain(
      "（決まった断りの文と、物件の緊急連絡先・管理会社の連絡先を表示）",
    );
    expect(cards[3].textContent).toContain(
      "（回答を返せなかった質問。テナントには通信エラーを表示）",
    );
  });

  it("E-17 を押すと履歴を 1 つ積んで S-03 を開く", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {})),
    );
    const pushState = vi.spyOn(window.history, "pushState");
    render(<HandoffDetailView detail={detail} backHref="/staff/handoffs" />);

    fireEvent.click(byId("S-08.E-17") as HTMLElement);

    expect(pushState).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(vi.mocked(fetch)).toHaveBeenCalledWith("/api/page-images/v-1/12");
    pushState.mockRestore();
  });

  it("メールで折り返すなら E-09 は「メールで折り返す」", () => {
    render(
      <HandoffDetailView
        detail={{ ...detail, callback: "mail" }}
        backHref="/staff/handoffs"
      />,
    );

    expect(byId("S-08.E-09")?.textContent).toBe("メールで折り返す");
  });

  it("contactPurged: E-08 の代わりに E-14「連絡先は、引き継いだ日から 1 年の保存期間を過ぎたため削除しました。」", () => {
    render(
      <HandoffDetailView
        detail={{ ...detail, contact: null, contactPurged: true }}
        backHref="/staff/handoffs"
      />,
    );

    expect(byId("S-08.E-14")?.textContent).toBe(
      "連絡先は、引き継いだ日から 1 年の保存期間を過ぎたため削除しました。",
    );
    expect(byId("S-08.E-08")).toBeNull();
    expect(byId("S-08.E-05")?.textContent).toBe("2026-10-09 22:14");
  });

  it("E-NOT-FOUND（読み込めない）: E-01 と E-15 だけ", () => {
    render(<HandoffDetailView detail={null} backHref="/staff/handoffs" />);

    expect(byId("S-08.E-15")?.textContent).toBe(
      "引き継ぎを読み込めませんでした。一覧に戻って、もう一度開いてください。",
    );
    expect(
      Array.from(document.querySelectorAll("[data-id]")).map((el) =>
        el.getAttribute("data-id"),
      ),
    ).toEqual(["S-08.E-01", "S-08.E-15"]);
  });
});
