import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UnansweredList } from "@/app/staff/_components/UnansweredList";

const replace = vi.fn();
const refresh = vi.fn();
// 本物の useRouter と同じく、毎回同じインスタンスを返す
const router = { replace, refresh };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => {
  replace.mockClear();
  refresh.mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// TC-78 #10 S-09: 1 件以上 / 0 件 / capped / rangeError / 読込失敗 / CSV の失敗、引き継がれた行の展開
function byId(id: string): HTMLElement | null {
  return document.querySelector(`[data-id="${id}"]`);
}

const options = [
  { id: "p-1", name: "日本橋 三和ビル", status: "active" as const },
];

const items = [
  {
    id: "q-1",
    createdAt: new Date("2026-10-09T13:14:00Z"),
    propertyName: "日本橋 三和ビル",
    tenantName: "株式会社アオバ設計",
    question: "プールはある？",
    kinds: ["no_evidence" as const, "handed_off" as const],
    answer: "（回答なし）",
    sources: "",
    handoffId: "h-1",
  },
  {
    id: "q-2",
    createdAt: new Date("2026-10-08T01:00:00Z"),
    propertyName: "日本橋 三和ビル",
    tenantName: "株式会社アオバ設計",
    question: "空調の延長は？",
    kinds: ["unresolved" as const],
    answer: "前日 17 時までに。",
    sources: "設備利用ガイド p.12",
    handoffId: null,
  },
];

type Result = Parameters<typeof UnansweredList>[0]["result"];

function renderList(result: Result, filters = {}) {
  return render(
    <UnansweredList options={options} filters={filters} result={result} />,
  );
}

const ok = (
  overrides: Partial<{ capped: boolean; rangeError: boolean }> = {},
) =>
  ({
    ok: true,
    data: { items, capped: false, rangeError: false, ...overrides },
  }) as const;

describe("TC-78 #10 S-09 答えられなかった質問", () => {
  it("1 件以上: E-01・E-02・E-03（E-04〜E-08）・E-13・E-09・E-10 をモックの順に。種類はバッジの文字、日時は日本時間", () => {
    renderList(ok());

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "答えられなかった質問",
    );
    expect(byId("S-09.E-09")?.textContent).toBe(
      "2 件（新しい順）。行を押すと回答と根拠を表示します。CSV には連絡先を含めません。",
    );
    const firstRow = byId("S-09.E-10")?.querySelector(
      "tbody tr",
    ) as HTMLElement;
    expect(
      Array.from(firstRow.querySelectorAll("td")).map((td) => td.textContent),
    ).toEqual([
      "2026-10-09 22:14",
      "日本橋 三和ビル",
      "株式会社アオバ設計",
      "プールはある？",
      "根拠なし引き継がれた",
    ]);
    expect(
      Array.from(firstRow.querySelectorAll(".badge")).map((b) => b.className),
    ).toEqual(["badge badge-busy", "badge badge-ok"]);
    expect(byId("S-09.E-13")?.textContent).toContain(
      "根拠なしマニュアルに当たる記載が見つからなかった質問と、安全制約で断った質問。回答した時点で自動で付きます。",
    );
    const checkboxes = screen.getAllByRole("checkbox") as HTMLInputElement[];
    expect(checkboxes.map((c) => [c.value, c.checked])).toEqual([
      ["no_evidence", true],
      ["unresolved", true],
      ["handed_off", true],
    ]);
    expect(
      Array.from(document.querySelectorAll("[data-id]")).map((el) =>
        el.getAttribute("data-id"),
      ),
    ).toEqual([
      "S-09.E-01",
      "S-09.E-02",
      "S-09.E-03",
      "S-09.E-04",
      "S-09.E-05",
      "S-09.E-06",
      "S-09.E-07",
      "S-09.E-08",
      "S-09.E-13",
      "S-09.E-09",
      "S-09.E-10",
    ]);
  });

  it("引き継がれた行を押すと展開欄（回答・根拠「—」・E-14「引き継ぎの詳細を見る」→ S-08）を開き、もう一度で閉じる。Enter でも開く", () => {
    renderList(ok());
    const [first, second] = Array.from(
      byId("S-09.E-10")?.querySelectorAll("tbody tr") ?? [],
    ) as HTMLElement[];

    fireEvent.click(first);
    const detail = first.nextElementSibling as HTMLElement;
    expect(first.getAttribute("aria-expanded")).toBe("true");
    expect(detail.textContent).toBe(
      "回答（回答なし）根拠—引き継ぎの詳細を見る",
    );
    expect(byId("S-09.E-14")?.getAttribute("href")).toBe("/staff/handoffs/h-1");
    fireEvent.click(first);
    expect(first.getAttribute("aria-expanded")).toBe("false");
    expect(byId("S-09.E-14")).toBeNull();

    fireEvent.keyDown(second, { key: "Enter" });
    expect(second.nextElementSibling?.textContent).toBe(
      "回答前日 17 時までに。根拠設備利用ガイド p.12",
    );
  });

  it("0 件: E-11 を出し、E-02 と表は出さない", () => {
    renderList({
      ok: true,
      data: { items: [], capped: false, rangeError: false },
    });

    expect(byId("S-09.E-11")?.textContent).toBe(
      "条件に合う質問はありません物件・期間・種類を変えてください。",
    );
    expect(byId("S-09.E-02")).toBeNull();
    expect(byId("S-09.E-10")).toBeNull();
  });

  it("capped: E-10 の上に E-17", () => {
    renderList(ok({ capped: true }));

    expect(byId("S-09.E-17")?.textContent).toBe(
      "新しい 200 件を表示しています。CSV にはこの条件に合う全件が入ります。古いものは期間で絞り込んでください。",
    );
    expect(byId("S-09.E-17")?.nextElementSibling?.querySelector("table")).toBe(
      byId("S-09.E-10"),
    );
  });

  it("rangeError: E-09 の上に E-15、0 件", () => {
    renderList(
      { ok: true, data: { items: [], capped: false, rangeError: true } },
      { from: "2026-10-10", to: "2026-10-01" },
    );

    expect(byId("S-09.E-15")?.textContent).toBe(
      "期間の開始日は、終了日より前にしてください",
    );
    expect(byId("S-09.E-15")?.nextElementSibling).toBe(byId("S-09.E-09"));
  });

  it("読込失敗: E-12。E-02・E-09・表は出さない", () => {
    renderList({ ok: false, error: { code: "E-INTERNAL", message: "x" } });

    expect(byId("S-09.E-12")?.textContent).toBe(
      "質問の一覧を読み込めませんでした。時間をおいて、ページを読み込み直してください。",
    );
    expect(byId("S-09.E-02")).toBeNull();
    expect(byId("S-09.E-09")).toBeNull();
  });

  it("種類を外すとクエリ kinds を変えて読み込み直す（3 つとも外すと kinds= 、3 つに戻すと kinds なし）", async () => {
    renderList(ok(), { kinds: "no_evidence,unresolved" });
    const [, unresolved, handedOff] = screen.getAllByRole(
      "checkbox",
    ) as HTMLInputElement[];
    expect(handedOff.checked).toBe(false);

    await act(async () => {
      fireEvent.click(unresolved);
    });
    expect(replace).toHaveBeenLastCalledWith(
      "/staff/unanswered?kinds=no_evidence",
    );

    await act(async () => {
      fireEvent.click(handedOff);
    });
    expect(replace).toHaveBeenLastCalledWith("/staff/unanswered");
  });

  it("3 つとも外した状態（kinds=）は、すべて外れて表示される", () => {
    renderList(
      { ok: true, data: { items: [], capped: false, rangeError: false } },
      { kinds: "" },
    );

    expect(
      (screen.getAllByRole("checkbox") as HTMLInputElement[]).map(
        (c) => c.checked,
      ),
    ).toEqual([false, false, false]);
  });

  it("CSV で書き出す: いまの条件で API-16 を取り、ダウンロードさせる。失敗なら E-09 の上に E-16 を出し、一覧はそのまま", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("x", { status: 500 }))
      .mockResolvedValueOnce(
        new Response("csv", {
          status: 200,
          headers: {
            "Content-Disposition":
              'attachment; filename="unanswered_2026-10-11.csv"',
          },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: () => "blob:csv",
        revokeObjectURL: () => {},
      }),
    );
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    renderList(ok(), { property: "p-1" });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "CSV で書き出す" }));
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/unanswered-questions.csv?property=p-1",
    );
    expect(byId("S-09.E-16")?.textContent).toBe(
      "CSV を書き出せませんでした。もう一度お試しください。",
    );
    expect(byId("S-09.E-16")?.nextElementSibling).toBe(byId("S-09.E-09"));
    expect(byId("S-09.E-10")).not.toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "CSV で書き出す" }));
    });
    expect(click).toHaveBeenCalledTimes(1);
    expect(byId("S-09.E-16")).toBeNull();
    click.mockRestore();
  });
});
