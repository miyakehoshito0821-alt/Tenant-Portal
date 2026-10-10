import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HandoffList } from "@/app/staff/_components/HandoffList";

const replace = vi.fn();
const push = vi.fn();
// 本物の useRouter と同じく、毎回同じインスタンスを返す
const router = { replace, push };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => {
  replace.mockClear();
  push.mockClear();
});
afterEach(cleanup);

// TC-78 #8 S-07: 1 件以上 / 0 件 / capped / rangeError / 読込失敗。E-11 は常に出る
function byId(id: string): HTMLElement | null {
  return document.querySelector(`[data-id="${id}"]`);
}

const options = [
  { id: "p-1", name: "日本橋 三和ビル", status: "active" as const },
  { id: "p-2", name: "大手町 第一ビル", status: "inactive" as const },
];

const item = {
  id: "h-1",
  createdAt: new Date("2026-10-09T13:14:00Z"),
  propertyName: "日本橋 三和ビル",
  tenantName: "株式会社アオバ設計",
  firstQuestion: "分電盤のブレーカーが落ちた。どう戻せばいい？",
};

function renderList(
  result: Parameters<typeof HandoffList>[0]["result"],
  filters = {},
) {
  return render(
    <HandoffList options={options} filters={filters} result={result} />,
  );
}

const NOTE =
  "対応状況はこのポータルでは管理しません。テナントへの返答は電話・メールで行ってください。";

describe("TC-78 #8 S-07 引き継ぎの一覧", () => {
  it("1 件以上: E-01・E-11・E-02（E-03〜E-06）・E-07・E-08 をモックの順に。日時は日本時間の YYYY-MM-DD HH:MM", () => {
    renderList({
      ok: true,
      data: { items: [item], capped: false, rangeError: false },
    });

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "引き継ぎ",
    );
    expect(byId("S-07.E-11")?.textContent).toBe(NOTE);
    expect(byId("S-07.E-07")?.textContent).toBe("1 件（新しい順）");
    const cells = Array.from(
      byId("S-07.E-08")?.querySelectorAll("tbody td") ?? [],
    ).map((td) => td.textContent);
    expect(cells).toEqual([
      "2026-10-09 22:14",
      "日本橋 三和ビル",
      "株式会社アオバ設計",
      "分電盤のブレーカーが落ちた。どう戻せばいい？",
    ]);
    expect(
      Array.from(byId("S-07.E-08")?.querySelectorAll("th") ?? []).map(
        (th) => th.textContent,
      ),
    ).toEqual(["日時", "物件", "テナント", "最初の質問"]);
    expect(
      Array.from(document.querySelectorAll("[data-id]")).map((el) =>
        el.getAttribute("data-id"),
      ),
    ).toEqual([
      "S-07.E-01",
      "S-07.E-11",
      "S-07.E-02",
      "S-07.E-03",
      "S-07.E-04",
      "S-07.E-05",
      "S-07.E-06",
      "S-07.E-07",
      "S-07.E-08",
    ]);
  });

  it("E-03 は「すべての物件」と全物件。無効な物件は名前の後に「（無効）」", () => {
    renderList({
      ok: true,
      data: { items: [], capped: false, rangeError: false },
    });

    const select = screen.getByLabelText("物件") as HTMLSelectElement;
    expect(
      Array.from(select.options).map((o) => [o.value, o.textContent]),
    ).toEqual([
      ["", "すべての物件"],
      ["p-1", "日本橋 三和ビル"],
      ["p-2", "大手町 第一ビル（無効）"],
    ]);
  });

  it("行を押す・Enter で、その引き継ぎの S-08 へ（絞り込みを URL に残す）", () => {
    renderList(
      { ok: true, data: { items: [item], capped: false, rangeError: false } },
      { property: "p-1" },
    );
    const row = byId("S-07.E-08")?.querySelector("tbody tr") as HTMLElement;

    expect(row.getAttribute("tabindex")).toBe("0");
    fireEvent.click(row);
    fireEvent.keyDown(row, { key: "Enter" });

    expect(push).toHaveBeenNthCalledWith(1, "/staff/handoffs/h-1?property=p-1");
    expect(push).toHaveBeenCalledTimes(2);
  });

  it("0 件: E-07「0 件（新しい順）」と E-09。表は出さない", () => {
    renderList({
      ok: true,
      data: { items: [], capped: false, rangeError: false },
    });

    expect(byId("S-07.E-07")?.textContent).toBe("0 件（新しい順）");
    expect(byId("S-07.E-09")?.textContent).toBe(
      "条件に合う引き継ぎはありません物件や期間を変えてください。",
    );
    expect(byId("S-07.E-08")).toBeNull();
  });

  it("capped: E-08 の上に E-13「新しい 200 件を表示しています…」", () => {
    renderList({
      ok: true,
      data: { items: [item], capped: true, rangeError: false },
    });

    expect(byId("S-07.E-13")?.textContent).toBe(
      "新しい 200 件を表示しています。古いものは期間で絞り込んでください。",
    );
  });

  it("rangeError: E-07 の上に E-12「期間の開始日は、終了日より前にしてください」。0 件", () => {
    renderList(
      { ok: true, data: { items: [], capped: false, rangeError: true } },
      { from: "2026-10-10", to: "2026-10-01" },
    );

    expect(byId("S-07.E-12")?.textContent).toBe(
      "期間の開始日は、終了日より前にしてください",
    );
    expect(byId("S-07.E-12")?.nextElementSibling).toBe(byId("S-07.E-07"));
    expect(byId("S-07.E-07")?.textContent).toBe("0 件（新しい順）");
    expect((screen.getByLabelText("期間") as HTMLInputElement).value).toBe(
      "2026-10-10",
    );
  });

  it("読込失敗: E-10 を出し、E-07 と表は出さない。E-11 は出る", () => {
    renderList({
      ok: false,
      error: { code: "E-INTERNAL", message: "x" },
    });

    expect(byId("S-07.E-10")?.textContent).toBe(
      "引き継ぎを読み込めませんでした。時間をおいて、ページを読み込み直してください。",
    );
    expect(byId("S-07.E-07")).toBeNull();
    expect(byId("S-07.E-08")).toBeNull();
    expect(byId("S-07.E-11")?.textContent).toBe(NOTE);
  });

  it("絞り込みを変えたら、その場で URL のクエリを変えて読み込み直す。「条件を外す」で初期値に戻す", async () => {
    renderList(
      { ok: true, data: { items: [item], capped: false, rangeError: false } },
      { from: "2026-10-01" },
    );

    await act(async () => {
      fireEvent.change(screen.getByLabelText("物件"), {
        target: { value: "p-2" },
      });
    });
    expect(replace).toHaveBeenLastCalledWith(
      "/staff/handoffs?property=p-2&from=2026-10-01",
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "条件を外す" }));
    });
    expect(replace).toHaveBeenLastCalledWith("/staff/handoffs");
  });
});
