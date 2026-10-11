import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TenantList } from "@/app/staff/_components/TenantList";
import type { ActionResult } from "@/domain/errors";
import type { IssuedCode } from "@/domain/services/tenants";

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

// TC-78 #11 S-10: 一覧 / 0 件 / 読込失敗、API-18 の成功・E-VALIDATION・E-CONFLICT・E-INTERNAL、物件が無効の行
function byId(id: string): HTMLElement | null {
  return document.querySelector(`[data-id="${id}"]`);
}

const options = [
  { id: "p-0", name: "大手町 第一ビル", status: "inactive" as const },
  { id: "p-1", name: "日本橋 三和ビル", status: "active" as const },
];

const tenants = [
  {
    id: "t-1",
    name: "株式会社アオバ設計",
    propertyName: "日本橋 三和ビル",
    status: "active" as const,
    codeIssuedAt: new Date("2026-10-09T16:00:00Z"),
  },
  {
    id: "t-2",
    name: "退去済み商事",
    propertyName: "日本橋 三和ビル",
    status: "inactive" as const,
    codeIssuedAt: new Date("2026-09-01T00:00:00Z"),
  },
  {
    id: "t-3",
    name: "大手町の会社",
    propertyName: "大手町 第一ビル",
    status: "property_inactive" as const,
    codeIssuedAt: new Date("2026-08-01T00:00:00Z"),
  },
];

type Actions = Parameters<typeof TenantList>[0]["actions"];

function renderList(
  result: ActionResult<typeof tenants> = { ok: true, data: tenants },
  actions: Partial<Actions> = {},
) {
  return render(
    <TenantList
      options={options}
      filters={{}}
      result={result}
      actions={{
        create: vi.fn(),
        reissue: vi.fn(),
        deactivate: vi.fn(),
        ...actions,
      }}
    />,
  );
}

const issued = (tenantName: string): ActionResult<IssuedCode> => ({
  ok: true,
  data: { tenantId: "t-9", tenantName, code: "K7QM-2XPA-9DLE" },
});

async function openRegister(name: string): Promise<void> {
  fireEvent.click(screen.getByRole("button", { name: "テナントを登録" }));
  fireEvent.change(screen.getByLabelText("テナント名必須"), {
    target: { value: name },
  });
  await act(async () => {
    fireEvent.click(
      screen.getByRole("button", { name: "登録してコードを発行" }),
    );
  });
}

describe("TC-78 #11 S-10 テナント", () => {
  it("一覧: E-01・E-02・E-03・件数・E-04。状態のバッジ、発行日は YYYY-MM-DD（日本時間）。有効は E-07・E-08、無効は E-09、物件が無効は「操作できません」", () => {
    renderList();

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "テナント",
    );
    expect(screen.getByText("3 社")).toBeTruthy();
    const rows = Array.from(
      byId("S-10.E-04")?.querySelectorAll("tbody tr") ?? [],
    ) as HTMLElement[];
    expect(
      rows.map((r) =>
        Array.from(r.querySelectorAll("td")).map((td) => td.textContent),
      ),
    ).toEqual([
      [
        "株式会社アオバ設計",
        "日本橋 三和ビル",
        "有効",
        "2026-10-10",
        "再発行 無効にする",
      ],
      [
        "退去済み商事",
        "日本橋 三和ビル",
        "無効",
        "2026-09-01",
        "再発行して有効にする",
      ],
      [
        "大手町の会社",
        "大手町 第一ビル",
        "物件が無効",
        "2026-08-01",
        "操作できません",
      ],
    ]);
    expect(
      within(rows[0])
        .getByRole("button", { name: "再発行" })
        .getAttribute("data-id"),
    ).toBe("S-10.E-07");
    expect(
      within(rows[0])
        .getByRole("button", { name: "無効にする" })
        .getAttribute("data-id"),
    ).toBe("S-10.E-08");
    expect(
      within(rows[1])
        .getByRole("button", { name: "再発行して有効にする" })
        .getAttribute("data-id"),
    ).toBe("S-10.E-09");
    expect(rows[0].querySelector(".badge")?.className).toBe("badge badge-ok");
    expect(rows[2].querySelector(".badge")?.className).toBe("badge badge-off");
  });

  it("0 件: E-05。読込失敗: E-06", () => {
    renderList({ ok: true, data: [] });
    expect(byId("S-10.E-05")?.textContent).toBe(
      "この物件にはテナントが登録されていません「テナントを登録」から登録すると、テナントコードが発行されます。",
    );
    expect(byId("S-10.E-04")).toBeNull();
    cleanup();

    renderList({ ok: false, error: { code: "E-INTERNAL", message: "x" } });
    expect(byId("S-10.E-06")?.textContent).toBe(
      "テナントを読み込めませんでした。時間をおいて、ページを読み込み直してください。",
    );
  });

  it("物件で絞ると、その場で URL のクエリを変えて読み込み直す", async () => {
    renderList();

    await act(async () => {
      fireEvent.change(screen.getByLabelText("物件"), {
        target: { value: "p-1" },
      });
    });

    expect(replace).toHaveBeenLastCalledWith("/staff/tenants?property=p-1");
  });

  it("登録モーダル E-10: 物件 E-11 は無効な物件を選べず「（無効のため登録できません）」、初期値は先頭の有効な物件。最初の入力（E-11）にフォーカス", () => {
    renderList();

    fireEvent.click(screen.getByRole("button", { name: "テナントを登録" }));

    const dialog = screen.getByRole("dialog", { name: "テナントを登録" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(
      within(dialog).getByText("登録すると、テナントコードが発行されます。"),
    ).toBeTruthy();
    const select = within(dialog).getByLabelText(
      "物件必須",
    ) as HTMLSelectElement;
    expect(
      Array.from(select.options).map((o) => [o.textContent, o.disabled]),
    ).toEqual([
      ["大手町 第一ビル（無効のため登録できません）", true],
      ["日本橋 三和ビル", false],
    ]);
    expect(select.value).toBe("p-1");
    expect(document.activeElement).toBe(select);
  });

  it("登録: テナント名が空なら送らずに E-13。成功したら表を読み直し、E-20 にコード（E-21）・コピー（E-22）・閉じる（E-23）", async () => {
    const create = vi.fn(async () => issued("テスト商事"));
    renderList(undefined, { create });

    await openRegister("");
    expect(create).not.toHaveBeenCalled();
    expect(byId("S-10.E-13")?.textContent).toBe("テナント名を入力してください");

    fireEvent.change(screen.getByLabelText("テナント名必須"), {
      target: { value: "テスト商事" },
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "登録してコードを発行" }),
      );
    });

    expect(create).toHaveBeenCalledWith({
      propertyId: "p-1",
      name: "テスト商事",
    });
    expect(refresh).toHaveBeenCalled();
    const dialog = screen.getByRole("dialog", {
      name: "テナントコードを発行しました",
    });
    expect(within(dialog).getByText("テスト商事")).toBeTruthy();
    expect(byId("S-10.E-21")?.textContent).toBe("K7QM-2XPA-9DLEコピー");
    expect(dialog.textContent).toContain(
      "入居時の書類などでテナントにお渡しください。この画面を閉じると、コードは二度と表示できません。分からなくなったときは再発行してください。",
    );
    expect(dialog.textContent).not.toContain("前のコードはすでに使えません。");

    fireEvent.click(byId("S-10.E-23") as HTMLElement);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("コピー（E-22）を押すとクリップボードに入れ「コピーしました」に変わる", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    renderList(undefined, { create: vi.fn(async () => issued("テスト商事")) });
    await openRegister("テスト商事");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "コピー" }));
    });

    expect(writeText).toHaveBeenCalledWith("K7QM-2XPA-9DLE");
    expect(byId("S-10.E-22")?.textContent).toBe("コピーしました");
  });

  it("API-18 の E-VALIDATION は E-13、E-CONFLICT は E-25、E-INTERNAL は E-24（モーダルは開いたまま）", async () => {
    const create = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        error: {
          code: "E-VALIDATION",
          message: "x",
          fields: { name: "テナント名は 100 文字以内で入力してください" },
        },
      })
      .mockResolvedValueOnce({
        ok: false,
        error: {
          code: "E-CONFLICT",
          message: "無効な物件にはテナントを登録できません",
        },
      })
      .mockResolvedValueOnce({
        ok: false,
        error: {
          code: "E-INTERNAL",
          message: "保存できませんでした。もう一度お試しください。",
        },
      });
    renderList(undefined, { create });

    await openRegister("テスト商事");
    expect(byId("S-10.E-13")?.textContent).toBe(
      "テナント名は 100 文字以内で入力してください",
    );

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "登録してコードを発行" }),
      );
    });
    expect(byId("S-10.E-25")?.textContent).toBe(
      "無効な物件にはテナントを登録できません",
    );

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "登録してコードを発行" }),
      );
    });
    expect(byId("S-10.E-24")?.textContent).toBe(
      "保存できませんでした。もう一度お試しください。",
    );
    expect(screen.getByRole("dialog", { name: "テナントを登録" })).toBeTruthy();
  });

  it("再発行: E-07 で E-15（有効なテナントの文）、E-16 で再発行し E-20 は「再発行しました」と「前のコードはすでに使えません。」。無効なテナントは E-09 で E-15 の文が変わる", async () => {
    const reissue = vi.fn(async () => issued("株式会社アオバ設計"));
    renderList(undefined, { reissue });

    fireEvent.click(screen.getByRole("button", { name: "再発行" }));
    const confirm = screen.getByRole("dialog", {
      name: "テナントコードを再発行しますか",
    });
    expect(confirm.textContent).toContain(
      "株式会社アオバ設計（日本橋 三和ビル）",
    );
    expect(confirm.textContent).toContain(
      "いまのコードはすぐに使えなくなります。このコードで入っているブラウザも、次のアクセスで新しいコードの入力を求められます。",
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "再発行する" }));
    });

    expect(reissue).toHaveBeenCalledWith("t-1");
    expect(refresh).toHaveBeenCalled();
    const done = screen.getByRole("dialog", {
      name: "テナントコードを再発行しました",
    });
    expect(done.textContent).toContain("前のコードはすでに使えません。");
    fireEvent.click(byId("S-10.E-23") as HTMLElement);

    fireEvent.click(
      screen.getByRole("button", { name: "再発行して有効にする" }),
    );
    expect(
      screen.getByRole("dialog", { name: "テナントコードを再発行しますか" })
        .textContent,
    ).toContain("新しいコードを発行し、このテナントを有効に戻します。");
  });

  it("無効化: E-08 で E-17、E-18 で無効にし、モーダルを閉じて表を読み直す。失敗なら E-24", async () => {
    const deactivate = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        error: {
          code: "E-INTERNAL",
          message: "保存できませんでした。もう一度お試しください。",
        },
      })
      .mockResolvedValueOnce({ ok: true, data: { tenantId: "t-1" } });
    renderList(undefined, { deactivate });

    fireEvent.click(screen.getByRole("button", { name: "無効にする" }));
    const confirm = screen.getByRole("dialog", {
      name: "このテナントを無効にしますか",
    });
    expect(confirm.textContent).toContain(
      "退去したテナントに使います。このテナントのコードは使えなくなり、ポータルに入れなくなります。あとで再発行すると、もう一度有効にできます。",
    );
    const confirmButton = within(confirm).getByRole("button", {
      name: "無効にする",
    });
    expect(confirmButton.getAttribute("data-id")).toBe("S-10.E-18");

    await act(async () => {
      fireEvent.click(confirmButton);
    });
    expect(byId("S-10.E-24")).not.toBeNull();

    await act(async () => {
      fireEvent.click(confirmButton);
    });
    expect(deactivate).toHaveBeenLastCalledWith("t-1");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(refresh).toHaveBeenCalled();
  });

  it("モーダルは「やめる」・×・Esc で閉じる", () => {
    renderList();
    fireEvent.click(screen.getByRole("button", { name: "テナントを登録" }));
    fireEvent.click(screen.getByRole("button", { name: "やめる" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "テナントを登録" }));
    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "テナントを登録" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
