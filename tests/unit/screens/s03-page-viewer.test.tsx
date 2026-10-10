import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PageViewer } from "@/app/_components/PageViewer";

const refresh = vi.fn();
// 本物の useRouter と同じく、毎回同じインスタンスを返す
const router = { refresh };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

// TC-78 #3 S-03: API-05 の 200 / 読込中 / E-VERSION-DELETED / E-NOT-FOUND
function byId(id: string): HTMLElement | null {
  return document.querySelector(`[data-id="${id}"]`);
}

const source = { versionId: "v-1", page: 12, bookName: "設備利用ガイド" };

function respond(status: number, body?: unknown): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      status === 200
        ? new Response(new Uint8Array([0x52, 0x49, 0x46, 0x46]), {
            status,
            headers: { "Content-Type": "image/webp" },
          })
        : new Response(JSON.stringify(body), { status }),
    ),
  );
}

beforeEach(() => {
  refresh.mockClear();
  vi.stubGlobal(
    "URL",
    Object.assign(URL, {
      createObjectURL: () => "blob:page",
      revokeObjectURL: () => {},
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("TC-78 #3 S-03 根拠ページの表示", () => {
  it("200: E-01〜E-05。冊名と p.ページ、画像の代替テキストは「{冊名} {ページ} ページ」。dialog と aria-modal、E-04 にフォーカス", async () => {
    respond(200);
    render(<PageViewer source={source} onClose={vi.fn()} />);

    const image = await screen.findByAltText("設備利用ガイド 12 ページ");
    expect(image.getAttribute("data-id")).toBe("S-03.E-05");
    expect(image.getAttribute("src")).toBe("blob:page");
    expect(byId("S-03.E-02")?.textContent).toBe("設備利用ガイド");
    expect(byId("S-03.E-03")?.textContent).toBe("p.12");
    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "やりとりに戻る" }),
    );
    expect(vi.mocked(fetch)).toHaveBeenCalledWith("/api/page-images/v-1/12");
  });

  it("読込中: 回転アイコンと「ページを読み込んでいます」", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {})),
    );
    render(<PageViewer source={source} onClose={vi.fn()} />);

    expect(screen.getByText("ページを読み込んでいます")).toBeTruthy();
    expect(byId("S-03.E-05")).toBeNull();
  });

  it("E-VERSION-DELETED: E-07", async () => {
    respond(404, { error: { code: "E-VERSION-DELETED", message: "x" } });
    render(<PageViewer source={source} onClose={vi.fn()} />);

    await waitFor(() => expect(byId("S-03.E-07")).not.toBeNull());
    expect(byId("S-03.E-07")?.textContent).toBe(
      "このページは、マニュアルの差し替えか削除により、表示できなくなりました。いまのマニュアルは「物件とマニュアル」で確かめてください。",
    );
    expect(byId("S-03.E-06")).toBeNull();
  });

  it("E-NOT-FOUND（通信の失敗も同じ）: E-06", async () => {
    respond(404, { error: { code: "E-NOT-FOUND", message: "x" } });
    render(<PageViewer source={source} onClose={vi.fn()} />);

    await waitFor(() => expect(byId("S-03.E-06")).not.toBeNull());
    expect(byId("S-03.E-06")?.textContent).toBe(
      "ページの画像を表示できませんでした。「やりとりに戻る」を押してから、もう一度開いてください。",
    );
  });

  it("E-UNAUTHENTICATED: 画面を読み直して S-01 に移る", async () => {
    respond(401, { error: { code: "E-UNAUTHENTICATED", message: "x" } });
    render(<PageViewer source={source} onClose={vi.fn()} />);

    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("「やりとりに戻る」と Esc は履歴を 1 つ戻し、戻る（popstate）で閉じる", async () => {
    respond(200);
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    const onClose = vi.fn();
    render(<PageViewer source={source} onClose={onClose} />);

    fireEvent.click(screen.getByRole("button", { name: "やりとりに戻る" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(back).toHaveBeenCalledTimes(2);
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("要素の順序はモックの #S-03 と同じ", async () => {
    respond(200);
    render(<PageViewer source={source} onClose={vi.fn()} />);
    await screen.findByAltText("設備利用ガイド 12 ページ");

    const ids = Array.from(document.querySelectorAll("[data-id]")).map((el) =>
      el.getAttribute("data-id"),
    );
    expect(ids).toEqual([
      "S-03.E-01",
      "S-03.E-02",
      "S-03.E-03",
      "S-03.E-04",
      "S-03.E-05",
    ]);
  });
});
