import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PropertyList } from "@/app/staff/_components/PropertyList";
import type { ActionResult } from "@/domain/errors";
import type { PropertySummary } from "@/domain/repositories/properties";

const push = vi.fn();
const refresh = vi.fn();
// 本物の useRouter と同じく、毎回同じインスタンスを返す
const router = { push, refresh };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => {
  push.mockClear();
  refresh.mockClear();
});
afterEach(cleanup);

// TC-78 #12 S-11: 一覧 / 0 件 / 読込失敗、API-22 の E-VALIDATION・E-INTERNAL
function byId(id: string): HTMLElement | null {
  return document.querySelector(`[data-id="${id}"]`);
}

const summary = (overrides: Partial<PropertySummary>): PropertySummary => ({
  id: "p-1",
  name: "日本橋 三和ビル",
  status: "active",
  activeTenantCount: 12,
  bookCount: 3,
  failedCount: 0,
  processingCount: 0,
  ...overrides,
});

const properties = [
  summary({}),
  summary({
    id: "p-2",
    name: "品川 イーストタワー",
    failedCount: 1,
    processingCount: 1,
  }),
  summary({ id: "p-3", name: "大手町 第一ビル", processingCount: 2 }),
  summary({
    id: "p-4",
    name: "新宿 南ビル",
    status: "inactive",
    bookCount: 0,
    activeTenantCount: 0,
  }),
];

type Create = (
  input: Record<string, string>,
) => Promise<ActionResult<{ propertyId: string }>>;

function renderList(
  result: ActionResult<PropertySummary[]> = { ok: true, data: properties },
  create: Create = vi.fn(),
) {
  return render(<PropertyList result={result} create={create} />);
}

const input = {
  物件名必須: "品川 イーストタワー",
  緊急連絡先の名称必須: "防災センター（24 時間）",
  緊急連絡先の電話番号必須: "03-5321-7700",
  管理会社の連絡先の名称必須: "三和ビルマネジメント",
  管理会社の電話番号必須: "03-5321-7701",
};

async function register(values: Record<string, string>): Promise<void> {
  fireEvent.click(screen.getByRole("button", { name: "物件を登録" }));
  for (const [label, value] of Object.entries(values)) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "登録する" }));
  });
}

describe("TC-78 #12 S-11 物件の一覧", () => {
  it("一覧: E-01・E-02・E-03。物件名・状態・「n 社」・「n 冊」・反映状態（失敗 n / 反映中 n / すべて反映済み / —）", () => {
    renderList();

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "物件とマニュアル",
    );
    const rows = Array.from(
      byId("S-11.E-03")?.querySelectorAll("tbody tr") ?? [],
    ) as HTMLElement[];
    expect(
      rows.map((r) =>
        Array.from(r.querySelectorAll("td")).map((td) => td.textContent),
      ),
    ).toEqual([
      ["日本橋 三和ビル", "有効", "12 社", "3 冊", "すべて反映済み"],
      ["品川 イーストタワー", "有効", "12 社", "3 冊", "失敗 1"],
      ["大手町 第一ビル", "有効", "12 社", "3 冊", "反映中 2"],
      ["新宿 南ビル", "無効（受託終了）", "0 社", "0 冊", "—"],
    ]);
    expect(
      rows.map(
        (r) =>
          r.querySelectorAll("td")[4].querySelector(".badge")?.className ??
          null,
      ),
    ).toEqual(["badge badge-ok", "badge badge-fail", "badge badge-busy", null]);
    expect(rows[3].querySelector(".badge")?.className).toBe("badge badge-off");
    expect(
      Array.from(byId("S-11.E-03")?.querySelectorAll("th") ?? []).map(
        (th) => th.textContent,
      ),
    ).toEqual(["物件名", "状態", "テナント", "マニュアル", "反映状態"]);
  });

  it("行を押す・Enter で、その物件の S-12 へ", () => {
    renderList();
    const row = byId("S-11.E-03")?.querySelector("tbody tr") as HTMLElement;

    expect(row.getAttribute("tabindex")).toBe("0");
    fireEvent.click(row);
    fireEvent.keyDown(row, { key: "Enter" });

    expect(push).toHaveBeenNthCalledWith(1, "/staff/properties/p-1");
    expect(push).toHaveBeenCalledTimes(2);
  });

  it("0 件: E-04。読込失敗: E-05", () => {
    renderList({ ok: true, data: [] });
    expect(byId("S-11.E-04")?.textContent).toBe(
      "物件が登録されていません「物件を登録」から始めてください。",
    );
    expect(byId("S-11.E-03")).toBeNull();
    cleanup();

    renderList({ ok: false, error: { code: "E-INTERNAL", message: "x" } });
    expect(byId("S-11.E-05")?.textContent).toBe(
      "物件を読み込めませんでした。時間をおいて、ページを読み込み直してください。",
    );
  });

  it("登録モーダル E-06: E-07 に 5 項目（すべて必須、例のプレースホルダ）と注記、E-08。最初の入力にフォーカス", () => {
    renderList();

    fireEvent.click(screen.getByRole("button", { name: "物件を登録" }));

    const dialog = screen.getByRole("dialog", { name: "物件を登録" });
    expect(dialog.querySelector('[data-id="S-11.E-06"]')).not.toBeNull();
    const form = byId("S-11.E-07") as HTMLElement;
    expect(
      Array.from(form.querySelectorAll("input")).map((i) => i.placeholder),
    ).toEqual([
      "例: 品川 イーストタワー",
      "例: 防災センター（24 時間）",
      "例: 03-0000-0000",
      "例: 三和ビルマネジメント 品川事務所（平日 9:00〜17:30）",
      "例: 03-0000-0000",
    ]);
    expect(form.textContent).toContain(
      "緊急連絡先と管理会社の連絡先は、テナントが安全制約に当たる質問をしたときに表示されます。",
    );
    expect(document.activeElement).toBe(screen.getByLabelText("物件名必須"));
    expect(
      within(dialog)
        .getByRole("button", { name: "登録する" })
        .getAttribute("data-id"),
    ).toBe("S-11.E-08");
  });

  it("登録: 空の項目があれば送らずに項目直下にエラー。満たせば送り、成功したらその物件の S-12 へ", async () => {
    const create = vi.fn<Create>(async () => ({
      ok: true,
      data: { propertyId: "p-9" },
    }));
    renderList(undefined, create);

    await register({ 物件名必須: "" });
    expect(create).not.toHaveBeenCalled();
    expect(
      screen.getByLabelText("物件名必須").nextElementSibling?.textContent,
    ).toBe("物件名を入力してください");
    expect(
      screen.getByLabelText("物件名必須").getAttribute("aria-invalid"),
    ).toBe("true");

    for (const [label, value] of Object.entries(input)) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "登録する" }));
    });

    expect(create).toHaveBeenCalledWith({
      name: "品川 イーストタワー",
      emergencyName: "防災センター（24 時間）",
      emergencyTel: "03-5321-7700",
      officeName: "三和ビルマネジメント",
      officeTel: "03-5321-7701",
    });
    expect(push).toHaveBeenCalledWith("/staff/properties/p-9");
  });

  it("API-22 の E-VALIDATION は項目直下、E-INTERNAL は E-08 の上に E-09（モーダルは開いたまま）", async () => {
    const create = vi
      .fn<Create>()
      .mockResolvedValueOnce({
        ok: false,
        error: {
          code: "E-VALIDATION",
          message: "x",
          fields: {
            emergencyTel:
              "電話番号は数字とハイフンで入力してください（例: 03-1234-5678）",
          },
        },
      })
      .mockResolvedValueOnce({
        ok: false,
        error: {
          code: "E-INTERNAL",
          message: "保存できませんでした。もう一度お試しください。",
        },
      });
    renderList(undefined, create);

    await register(input);
    expect(
      screen.getByLabelText("緊急連絡先の電話番号必須").nextElementSibling
        ?.textContent,
    ).toBe("電話番号は数字とハイフンで入力してください（例: 03-1234-5678）");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "登録する" }));
    });
    expect(byId("S-11.E-09")?.textContent).toBe(
      "保存できませんでした。もう一度お試しください。",
    );
    expect(screen.getByRole("dialog", { name: "物件を登録" })).toBeTruthy();
  });
});
