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
import type {
  IngestDeps,
  OpenPdf,
} from "@/app/staff/_components/browser-ingest";
import type { ActionResult } from "@/domain/errors";
import type { PropertyDetail } from "@/domain/services/properties";

const refresh = vi.fn();
// 本物の useRouter と同じく、毎回同じインスタンスを返す
const router = { refresh };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => refresh.mockClear());
afterEach(cleanup);

// S-12 物件の詳細（TC-78 #13）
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
  books: [],
};

type Update = (
  propertyId: string,
  input: Record<string, string>,
) => Promise<ActionResult<{ propertyId: string }>>;
type Deactivate = (
  propertyId: string,
) => Promise<ActionResult<{ propertyId: string }>>;

type BookActions = Pick<
  Parameters<typeof PropertyDetailView>[0]["actions"],
  "startAddition" | "startReplacement" | "deleteBook" | "complete"
>;

function renderDetail(
  value: PropertyDetail | null = detail,
  actions: {
    update?: Update;
    deactivate?: Deactivate;
  } & Partial<BookActions> = {},
  ingest?: { open: OpenPdf; sendPage: IngestDeps["sendPage"] },
) {
  return render(
    <PropertyDetailView
      detail={value}
      actions={{
        update: actions.update ?? vi.fn(),
        deactivate: actions.deactivate ?? vi.fn(),
        startAddition: actions.startAddition ?? vi.fn(),
        startReplacement: actions.startReplacement ?? vi.fn(),
        deleteBook: actions.deleteBook ?? vi.fn(),
        complete: actions.complete ?? vi.fn(),
      }}
      ingest={ingest}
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
      "S-12.E-09",
      "S-12.E-10",
      "S-12.E-11",
      "S-12.E-13",
      "S-12.E-14",
      "S-12.E-15",
    ]);
  });

  it("無効な物件: E-03「無効（受託終了）」、E-05・E-14 を出さない（見るだけ）", () => {
    renderDetail({
      ...detail,
      property: { ...detail.property, status: "inactive" },
    });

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

type Book = PropertyDetail["books"][number];

const readyBook: Book = {
  id: "b-1",
  name: "設備利用ガイド",
  status: "ready",
  hasActiveVersion: true,
  fileName: "nihonbashi_setsubi_v3.pdf",
  pageCount: 36,
  updatedAt: "2026-09-12T06:40:00.000Z",
};

function withBooks(books: Book[], status: "active" | "inactive" = "active") {
  return { property: { ...detail.property, status }, books };
}

function rowOf(name: string): HTMLTableRowElement {
  const cell = within(byId("S-12.E-12")!).getByText(name);
  return cell.closest("tr")!;
}

describe("S-12 物件の詳細（マニュアルの部分）", () => {
  it("表示: E-09（見出し・E-10・E-11・注記）、E-12 の列と行（冊名は太字、更新日時は日本時間、反映済み、E-17・E-18）", () => {
    renderDetail(withBooks([readyBook]));

    const card = byId("S-12.E-09")!;
    expect(within(card).getByRole("heading", { level: 2 }).textContent).toBe(
      "マニュアル",
    );
    const trial = byId("S-12.E-10")!;
    expect(trial.textContent).toBe("試し質問で確かめる");
    expect(trial.getAttribute("href")).toBe("/staff/trial?property=p-1");
    expect(byId("S-12.E-11")?.textContent).toBe("冊を追加");
    expect(card.textContent).toContain(
      "追加・差し替えた PDF は、30 分以内に回答に使われるようになります。反映が終わるまでは、差し替え前の版で回答します。",
    );
    expect(
      Array.from(byId("S-12.E-12")!.querySelectorAll("th")).map(
        (th) => th.textContent,
      ),
    ).toEqual(["冊名", "ファイル", "ページ", "更新日時", "反映状態", "操作"]);
    const cells = Array.from(rowOf("設備利用ガイド").querySelectorAll("td"));
    expect(cells.map((td) => td.textContent)).toEqual([
      "設備利用ガイド",
      "nihonbashi_setsubi_v3.pdf",
      "36",
      "2026-09-12 15:40",
      "反映済み",
      "差し替え 削除",
    ]);
    expect(cells[0].className).toContain("font-bold");
    expect(byId("S-12.E-13")).toBeNull();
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
      "S-12.E-09",
      "S-12.E-10",
      "S-12.E-11",
      "S-12.E-12",
      "S-12.E-17",
      "S-12.E-18",
      "S-12.E-14",
      "S-12.E-15",
    ]);
  });

  it("冊なし: E-12 の代わりに E-13", () => {
    renderDetail(withBooks([]));

    expect(byId("S-12.E-12")).toBeNull();
    expect(byId("S-12.E-13")?.textContent).toBe(
      "まだマニュアルがありません。マニュアルが 1 冊も反映されるまで、この物件のテナントの質問には答えられません。",
    );
  });

  it("反映中（差し替え）は「反映中」と注記「差し替え前の版で回答しています」。失敗は差し替え・追加で注記を出し分ける", () => {
    renderDetail(
      withBooks([
        { ...readyBook, id: "b-1", name: "A", status: "processing" },
        { ...readyBook, id: "b-2", name: "B", status: "failed" },
        {
          ...readyBook,
          id: "b-3",
          name: "C",
          status: "failed",
          hasActiveVersion: false,
        },
      ]),
    );

    const state = (name: string) =>
      rowOf(name).querySelectorAll("td")[4].textContent;
    expect(state("A")).toBe("反映中差し替え前の版で回答しています");
    expect(state("B")).toBe(
      "失敗反映できませんでした。差し替え前の版で回答しています。もう一度差し替えてください",
    );
    expect(state("C")).toBe(
      "失敗反映できませんでした。この冊は回答に使われていません。もう一度追加してください",
    );
  });

  it("無効な物件: E-10・E-11・E-17・E-18 を出さない（見るだけ）", () => {
    renderDetail(withBooks([readyBook], "inactive"));

    for (const id of ["S-12.E-10", "S-12.E-11", "S-12.E-17", "S-12.E-18"]) {
      expect(byId(id)).toBeNull();
    }
    expect(byId("S-12.E-12")).not.toBeNull();
  });

  it("反映中の冊があるあいだ、30 秒ごとに読み直す", () => {
    vi.useFakeTimers();
    try {
      renderDetail(withBooks([{ ...readyBook, status: "processing" }]));
      vi.advanceTimersByTime(29_000);
      expect(refresh).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1_000);
      expect(refresh).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("冊を追加: E-23（E-24・E-26・E-28「追加する」）。空なら E-25・E-27、同じ冊名なら E-25", async () => {
    const startAddition = vi.fn();
    renderDetail(withBooks([readyBook]), { startAddition });

    fireEvent.click(screen.getByRole("button", { name: "冊を追加" }));
    const dialog = screen.getByRole("dialog", { name: "冊を追加" });
    expect(dialog.querySelector('[data-id="S-12.E-23"]')).not.toBeNull();
    const name = within(dialog).getByLabelText("冊名必須");
    expect(name.getAttribute("placeholder")).toBe("例: 設備利用ガイド");
    expect(name.getAttribute("data-id")).toBe("S-12.E-24");
    const file = within(dialog).getByLabelText("PDF ファイル必須");
    expect(file.getAttribute("accept")).toBe("application/pdf,.pdf");
    expect(file.getAttribute("data-id")).toBe("S-12.E-26");
    const submit = within(dialog).getByRole("button", { name: "追加する" });
    expect(submit.getAttribute("data-id")).toBe("S-12.E-28");

    await act(async () => {
      fireEvent.click(submit);
    });
    expect(byId("S-12.E-25")?.textContent).toBe("冊名を入力してください");
    expect(byId("S-12.E-27")?.textContent).toBe("PDF ファイルを選んでください");

    fireEvent.change(name, { target: { value: "設備利用ガイド" } });
    await act(async () => {
      fireEvent.click(submit);
    });
    expect(byId("S-12.E-25")?.textContent).toBe(
      "この物件には、同じ冊名のマニュアルがすでにあります",
    );
    expect(startAddition).not.toHaveBeenCalled();
  });

  it("冊を追加: PDF として開けなければ E-27「PDF 以外のファイルは追加できません」", async () => {
    const startAddition = vi.fn();
    renderDetail(
      withBooks([]),
      { startAddition },
      {
        open: async () => {
          throw new Error("Invalid PDF");
        },
        sendPage: vi.fn(),
      },
    );

    fireEvent.click(screen.getByRole("button", { name: "冊を追加" }));
    fireEvent.change(screen.getByLabelText("冊名必須"), {
      target: { value: "入居のしおり" },
    });
    fireEvent.change(screen.getByLabelText("PDF ファイル必須"), {
      target: { files: [new File(["x"], "a.png", { type: "image/png" })] },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "追加する" }));
    });

    expect(byId("S-12.E-27")?.textContent).toBe(
      "PDF 以外のファイルは追加できません",
    );
    expect(startAddition).not.toHaveBeenCalled();
  });

  it("冊を追加: API-26 の E-CONFLICT（無効な物件）は E-32、E-INTERNAL は E-31、E-VALIDATION の name は E-25", async () => {
    const startAddition = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        error: {
          code: "E-CONFLICT",
          message: "無効な物件のマニュアルは変更できません",
        },
      })
      .mockResolvedValueOnce({
        ok: false,
        error: {
          code: "E-INTERNAL",
          message: "保存できませんでした。もう一度お試しください。",
        },
      })
      .mockResolvedValueOnce({
        ok: false,
        error: {
          code: "E-VALIDATION",
          message: "この物件には、同じ冊名のマニュアルがすでにあります",
          fields: {
            name: "この物件には、同じ冊名のマニュアルがすでにあります",
          },
        },
      });
    renderDetail(
      withBooks([]),
      { startAddition },
      {
        open: async () => ({
          pageCount: 2,
          getPage: vi.fn(),
          close: async () => {},
        }),
        sendPage: vi.fn(),
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "冊を追加" }));
    fireEvent.change(screen.getByLabelText("冊名必須"), {
      target: { value: "入居のしおり" },
    });
    fireEvent.change(screen.getByLabelText("PDF ファイル必須"), {
      target: { files: [new File(["%PDF"], "shiori.pdf")] },
    });
    const submit = screen.getByRole("button", { name: "追加する" });

    await act(async () => {
      fireEvent.click(submit);
    });
    expect(byId("S-12.E-32")?.textContent).toBe(
      "無効な物件のマニュアルは変更できません",
    );
    expect(startAddition).toHaveBeenLastCalledWith({
      propertyId: "p-1",
      name: "入居のしおり",
      fileName: "shiori.pdf",
      fileSize: 4,
      pageCount: 2,
    });

    await act(async () => {
      fireEvent.click(submit);
    });
    expect(byId("S-12.E-32")).toBeNull();
    expect(byId("S-12.E-31")?.textContent).toBe(
      "保存できませんでした。もう一度お試しください。",
    );

    await act(async () => {
      fireEvent.click(submit);
    });
    expect(byId("S-12.E-25")?.textContent).toBe(
      "この物件には、同じ冊名のマニュアルがすでにあります",
    );
  });

  it("冊を追加: 版ができたらモーダルを閉じ、E-33「「{冊名}」を取り込み中です（n / 総ページ数 ページ）…」を出す。終わったら消して読み直す", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const sendPage = vi.fn(async () => {
      await gate;
      return { ok: true } as const;
    });
    const complete = vi.fn(async () => ({
      ok: true as const,
      data: { status: "ready" as const },
    }));
    const startAddition = vi.fn(async () => ({
      ok: true as const,
      data: { bookId: "b-9", versionId: "v-9" },
    }));
    renderDetail(
      withBooks([]),
      { startAddition, complete },
      {
        open: async () => ({
          pageCount: 2,
          getPage: async () => ({
            text: "",
            toWebp: async () => new Blob(["x"], { type: "image/webp" }),
          }),
          close: async () => {},
        }),
        sendPage,
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "冊を追加" }));
    fireEvent.change(screen.getByLabelText("冊名必須"), {
      target: { value: "入居のしおり" },
    });
    fireEvent.change(screen.getByLabelText("PDF ファイル必須"), {
      target: { files: [new File(["%PDF"], "shiori.pdf")] },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "追加する" }));
    });

    expect(screen.queryByRole("dialog")).toBeNull();
    const progress = byId("S-12.E-33")!;
    expect(progress.getAttribute("role")).toBe("status");
    expect(progress.textContent).toBe(
      "「入居のしおり」を取り込み中です（0 / 2 ページ）。終わるまでこの画面を閉じないでください。閉じると取り込みが止まり、30 分後に「失敗」になります。",
    );
    expect(refresh).toHaveBeenCalled();

    await act(async () => {
      release();
      await gate;
    });

    expect(complete).toHaveBeenCalledWith({
      versionId: "v-9",
      outcome: "completed",
    });
    expect(byId("S-12.E-33")).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("冊を追加: 完了（API-32）が通信エラーでも E-33 を消して読み直す（取り込み中のまま残さない）", async () => {
    const complete = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    const startAddition = vi.fn(async () => ({
      ok: true as const,
      data: { bookId: "b-9", versionId: "v-9" },
    }));
    renderDetail(
      withBooks([]),
      { startAddition, complete },
      {
        open: async () => ({
          pageCount: 2,
          getPage: async () => ({
            text: "",
            toWebp: async () => new Blob(["x"], { type: "image/webp" }),
          }),
          close: async () => {},
        }),
        sendPage: vi.fn(async () => ({ ok: true }) as const),
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "冊を追加" }));
    fireEvent.change(screen.getByLabelText("冊名必須"), {
      target: { value: "入居のしおり" },
    });
    fireEvent.change(screen.getByLabelText("PDF ファイル必須"), {
      target: { files: [new File(["%PDF"], "shiori.pdf")] },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "追加する" }));
    });

    expect(complete).toHaveBeenCalled();
    expect(byId("S-12.E-33")).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("差し替え: E-22（「{冊名}」を差し替える、いまのファイルの文、E-28「差し替える」）。API-27 に冊を渡す", async () => {
    const startReplacement = vi.fn(async () => ({
      ok: false as const,
      error: {
        code: "E-CONFLICT" as const,
        message: "無効な物件のマニュアルは変更できません",
      },
    }));
    renderDetail(
      withBooks([readyBook]),
      { startReplacement },
      {
        open: async () => ({
          pageCount: 3,
          getPage: vi.fn(),
          close: async () => {},
        }),
        sendPage: vi.fn(),
      },
    );

    fireEvent.click(screen.getByRole("button", { name: "差し替え" }));
    const dialog = screen.getByRole("dialog", {
      name: "「設備利用ガイド」を差し替える",
    });
    expect(dialog.querySelector('[data-id="S-12.E-22"]')).not.toBeNull();
    expect(dialog.textContent).toContain(
      "いまのファイル: nihonbashi_setsubi_v3.pdf（36 ページ）。反映が終わるまでは、いまの版で回答を続けます。",
    );
    expect(within(dialog).queryByLabelText("冊名必須")).toBeNull();
    fireEvent.change(within(dialog).getByLabelText("PDF ファイル必須"), {
      target: { files: [new File(["%PDF"], "v4.pdf")] },
    });
    await act(async () => {
      fireEvent.click(
        within(dialog).getByRole("button", { name: "差し替える" }),
      );
    });

    expect(startReplacement).toHaveBeenCalledWith({
      bookId: "b-1",
      fileName: "v4.pdf",
      fileSize: 4,
      pageCount: 3,
    });
    expect(byId("S-12.E-32")).not.toBeNull();
  });

  it("削除: E-29（見出し・文、最後の 1 冊の注意）。E-30 で削除して閉じ、読み直す。失敗なら E-31", async () => {
    const deleteBook = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        error: {
          code: "E-INTERNAL",
          message: "保存できませんでした。もう一度お試しください。",
        },
      })
      .mockResolvedValueOnce({ ok: true, data: { bookId: "b-1" } });
    renderDetail(withBooks([readyBook]), { deleteBook });

    fireEvent.click(screen.getByRole("button", { name: "削除" }));
    const dialog = screen.getByRole("dialog", {
      name: "「設備利用ガイド」を削除しますか",
    });
    expect(dialog.querySelector('[data-id="S-12.E-29"]')).not.toBeNull();
    expect(dialog.textContent).toContain(
      "削除した時点から、この冊は回答の根拠に使われません。元に戻すには、もう一度追加してください。",
    );
    expect(dialog.textContent).toContain(
      "この物件の最後の 1 冊です。削除すると、この物件のテナントの質問には答えられなくなります。",
    );
    const confirm = within(dialog).getByRole("button", { name: "削除する" });
    expect(confirm.getAttribute("data-id")).toBe("S-12.E-30");

    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(byId("S-12.E-31")).not.toBeNull();
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(deleteBook).toHaveBeenLastCalledWith("b-1");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(refresh).toHaveBeenCalled();
  });

  it("削除: 冊が 2 冊以上なら最後の 1 冊の注意は出さない", () => {
    renderDetail(
      withBooks([readyBook, { ...readyBook, id: "b-2", name: "B" }]),
    );

    fireEvent.click(within(rowOf("B")).getByRole("button", { name: "削除" }));

    expect(screen.getByRole("dialog").textContent).not.toContain(
      "この物件の最後の 1 冊です。",
    );
  });
});
