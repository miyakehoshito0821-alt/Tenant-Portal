import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PropertyDetailView } from "@/app/staff/_components/PropertyDetailView";
import type { ActionResult } from "@/domain/errors";
import type { PropertyDetail } from "@/domain/services/properties";

const refresh = vi.fn();
// 本物の useRouter と同じく、毎回同じインスタンスを返す
const router = { refresh };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => refresh.mockClear());
afterEach(cleanup);

// S-12 物件の詳細（物件の部分。マニュアルの部分はタスク 29）
function byId(id: string): HTMLElement | null {
  return document.querySelector(`[data-id="${id}"]`);
}

const detail: PropertyDetail = {
  property: {
    id: "p-1",
    name: "日本橋 三和ビル",
    status: "active",
    emergencyName: "防災センター（24 時間）",
    emergencyTel: "03-3241-5510",
    officeName: "管理課",
    officeTel: "03-3241-5500",
    activeTenantCount: 12,
  },
};

type Update = (
  propertyId: string,
  input: Record<string, string>,
) => Promise<ActionResult<{ propertyId: string }>>;
type Deactivate = (
  propertyId: string,
) => Promise<ActionResult<{ propertyId: string }>>;

function renderDetail(
  value: PropertyDetail | null = detail,
  actions: { update?: Update; deactivate?: Deactivate } = {},
) {
  return render(
    <PropertyDetailView
      detail={value}
      actions={{
        update: actions.update ?? vi.fn(),
        deactivate: actions.deactivate ?? vi.fn(),
      }}
    />,
  );
}

describe("S-12 物件の詳細（物件の部分）", () => {
  it("表示: E-01（S-11 へ）・E-02・E-03「有効」・E-04（E-05、E-06・E-07 は名称と太字の電話番号、注記）・E-14（E-15）", () => {
    renderDetail();

    const back = screen.getByRole("link", { name: "物件の一覧に戻る" });
    expect(back.getAttribute("data-id")).toBe("S-12.E-01");
    expect(back.getAttribute("href")).toBe("/staff/properties");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "日本橋 三和ビル",
    );
    expect(byId("S-12.E-03")?.textContent).toBe("有効");
    expect(byId("S-12.E-06")?.textContent).toBe(
      "防災センター（24 時間）03-3241-5510",
    );
    expect(byId("S-12.E-06")?.querySelector("b")?.textContent).toBe(
      "03-3241-5510",
    );
    expect(byId("S-12.E-07")?.textContent).toBe("管理課03-3241-5500");
    expect(byId("S-12.E-04")?.textContent).toContain(
      "この 2 つは、テナントが安全制約に当たる質問をしたときに、断りの文と一緒に表示されます。",
    );
    expect(byId("S-12.E-14")?.textContent).toContain(
      "この物件を無効にする管理の受託が終わったときに使います。この物件のテナントコードはすべて使えなくなります。質問と引き継ぎの履歴は残ります。",
    );
    expect(
      Array.from(document.querySelectorAll("[data-id]")).map((el) =>
        el.getAttribute("data-id"),
      ),
    ).toEqual([
      "S-12.E-01",
      "S-12.E-02",
      "S-12.E-03",
      "S-12.E-04",
      "S-12.E-05",
      "S-12.E-06",
      "S-12.E-07",
      "S-12.E-14",
      "S-12.E-15",
    ]);
  });

  it("無効な物件: E-03「無効（受託終了）」、E-05・E-14 を出さない（見るだけ）", () => {
    renderDetail({ property: { ...detail.property, status: "inactive" } });

    expect(byId("S-12.E-03")?.textContent).toBe("無効（受託終了）");
    expect(byId("S-12.E-05")).toBeNull();
    expect(byId("S-12.E-14")).toBeNull();
  });

  it("読み込めない: E-01 と E-16 だけ", () => {
    renderDetail(null);

    expect(byId("S-12.E-16")?.textContent).toBe(
      "物件を読み込めませんでした。一覧に戻って、もう一度開いてください。",
    );
    expect(
      Array.from(document.querySelectorAll("[data-id]")).map((el) =>
        el.getAttribute("data-id"),
      ),
    ).toEqual(["S-12.E-01", "S-12.E-16"]);
  });

  it("変更する: E-06・E-07 の代わりに E-08（現在の値）。やめるで戻る。保存すると送って表示に戻り、読み直す", async () => {
    const update = vi.fn<Update>(async () => ({
      ok: true,
      data: { propertyId: "p-1" },
    }));
    renderDetail(undefined, { update });

    fireEvent.click(screen.getByRole("button", { name: "変更する" }));
    expect(byId("S-12.E-06")).toBeNull();
    expect(
      (screen.getByLabelText("物件名必須") as HTMLInputElement).value,
    ).toBe("日本橋 三和ビル");
    fireEvent.click(screen.getByRole("button", { name: "やめる" }));
    expect(byId("S-12.E-08")).toBeNull();
    expect(byId("S-12.E-06")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "変更する" }));
    fireEvent.change(screen.getByLabelText("緊急連絡先の名称必須"), {
      target: { value: "中央管理室" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "保存する" }));
    });

    expect(update).toHaveBeenCalledWith("p-1", {
      name: "日本橋 三和ビル",
      emergencyName: "中央管理室",
      emergencyTel: "03-3241-5510",
      officeName: "管理課",
      officeTel: "03-3241-5500",
    });
    expect(refresh).toHaveBeenCalled();
    expect(byId("S-12.E-08")).toBeNull();
  });

  it("保存: 空の項目は送らずに項目直下。API-24 の失敗は E-19 の上に E-31", async () => {
    const update = vi.fn<Update>(async () => ({
      ok: false,
      error: {
        code: "E-CONFLICT",
        message: "保存できませんでした。もう一度お試しください。",
      },
    }));
    renderDetail(undefined, { update });
    fireEvent.click(screen.getByRole("button", { name: "変更する" }));

    fireEvent.change(screen.getByLabelText("物件名必須"), {
      target: { value: "" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "保存する" }));
    });
    expect(update).not.toHaveBeenCalled();
    expect(
      screen.getByLabelText("物件名必須").nextElementSibling?.textContent,
    ).toBe("物件名を入力してください");

    fireEvent.change(screen.getByLabelText("物件名必須"), {
      target: { value: "日本橋 三和ビル" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "保存する" }));
    });
    expect(byId("S-12.E-31")?.textContent).toBe(
      "保存できませんでした。もう一度お試しください。",
    );
    expect(
      byId("S-12.E-31")?.nextElementSibling?.contains(byId("S-12.E-19")),
    ).toBe(true);
  });

  it("無効にする: E-15 で E-20（太字の物件名、テナント n 社の文）。E-21 で無効にし、モーダルを閉じて読み直す。失敗なら E-31", async () => {
    const deactivate = vi
      .fn<Deactivate>()
      .mockResolvedValueOnce({
        ok: false,
        error: {
          code: "E-INTERNAL",
          message: "保存できませんでした。もう一度お試しください。",
        },
      })
      .mockResolvedValueOnce({ ok: true, data: { propertyId: "p-1" } });
    renderDetail(undefined, { deactivate });

    fireEvent.click(screen.getByRole("button", { name: "無効にする" }));
    const dialog = screen.getByRole("dialog", {
      name: "この物件を無効にしますか",
    });
    expect(dialog.querySelector("p.font-bold")?.textContent).toBe(
      "日本橋 三和ビル",
    );
    expect(dialog.textContent).toContain(
      "この物件のテナント 12 社のテナントコードが、すべて使えなくなります。質問と引き継ぎの履歴は残り、「引き継ぎ」「答えられなかった質問」で引き続き見られます。元に戻す操作はありません。",
    );
    const confirm = within(dialog).getByRole("button", { name: "無効にする" });
    expect(confirm.getAttribute("data-id")).toBe("S-12.E-21");

    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(byId("S-12.E-31")).not.toBeNull();

    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(deactivate).toHaveBeenLastCalledWith("p-1");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(refresh).toHaveBeenCalled();
  });
});
