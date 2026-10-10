import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Conversation } from "@/app/_components/Conversation";
import type { ActionResult } from "@/domain/errors";
import type { AskResult } from "@/domain/services/answering/ask";

// 入場が無効になったら画面を読み直し、サーバーが S-01 を出す
const refresh = vi.fn();
// 本物の useRouter と同じく、毎回同じインスタンスを返す
const router = { refresh };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => refresh.mockClear());
afterEach(cleanup);

// TC-78 #2（やりとり）・TC-11 #2: S-02 質問とやりとり
function byId(id: string): HTMLElement | null {
  return document.querySelector(`[data-id="${id}"]`);
}

type Ask = (input: {
  conversationId?: string;
  question: string;
}) => Promise<ActionResult<AskResult>>;

const answered = (
  conversationId: string,
  id: string,
): ActionResult<AskResult> => ({
  ok: true,
  data: {
    conversationId,
    question: {
      id,
      result: "answered",
      answer: "前日 17 時までに申し込んでください。",
      sources: [
        { bookId: "b1", bookName: "設備利用ガイド", versionId: "v1", page: 12 },
      ],
      refusal: null,
    },
  },
});

type MarkUnresolved = (input: {
  questionId: string;
}) => Promise<ActionResult<{ questionId: string }>>;

function renderS02(ask: Ask, markUnresolved: MarkUnresolved = vi.fn()) {
  return render(
    <Conversation
      propertyName="日本橋 三和ビル"
      tenantName="株式会社アオバ設計"
      ask={ask}
      markUnresolved={markUnresolved}
    />,
  );
}

async function send(text: string): Promise<void> {
  fireEvent.change(screen.getByPlaceholderText("質問を入力"), {
    target: { value: text },
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "送る" }));
  });
}

describe("TC-78 #2 S-02 質問とやりとり", () => {
  it("初期: ヘッダ（物件名・テナント名 様）、E-04 の見出しと本文、E-05 の例文 3 つ、空の E-06（aria-live）、質問欄、E-10", () => {
    renderS02(vi.fn());

    expect(byId("S-02.E-02")?.textContent).toBe("日本橋 三和ビル");
    expect(byId("S-02.E-03")?.textContent).toBe("株式会社アオバ設計 様");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "日本橋 三和ビルのマニュアルから答えます",
    );
    expect(byId("S-02.E-04")?.textContent).toContain(
      "設備の使い方、ビルのルール、手続きなどを、ふだんの言葉で質問してください。答えには、マニュアルの該当ページが付きます。",
    );
    const examples = Array.from(
      byId("S-02.E-05")!.querySelectorAll("button"),
    ).map((b) => b.textContent);
    expect(examples).toEqual([
      "平日の夜に空調を延長したい",
      "ごみの出し方は？",
      "荷物の搬入はできる？",
    ]);
    expect(byId("S-02.E-06")?.getAttribute("aria-live")).toBe("polite");
    expect(byId("S-02.E-06")?.children).toHaveLength(0);
    expect(byId("S-02.E-08")?.getAttribute("placeholder")).toBe("質問を入力");
    expect(
      screen.getByRole("button", { name: "送る" }).getAttribute("data-id"),
    ).toBe("S-02.E-09");
    expect(byId("S-02.E-10")?.textContent).toBe(
      "答えはこのビルのマニュアルだけに基づきます。ガス・電気・消防設備の操作手順にはお答えできません。この画面を閉じると、やりとりは消えます。",
    );
    expect(byId("S-02.E-24")).toBeNull();
  });

  it("要素の順序はモックの #S-02 と同じ", () => {
    renderS02(vi.fn());
    const ids = Array.from(document.querySelectorAll("[data-id]")).map((el) =>
      el.getAttribute("data-id"),
    );
    expect(ids).toEqual([
      "S-02.E-01",
      "S-02.E-02",
      "S-02.E-03",
      "S-02.E-04",
      "S-02.E-05",
      "S-02.E-06",
      "S-02.E-07",
      "S-02.E-08",
      "S-02.E-09",
      "S-02.E-10",
    ]);
  });

  it("例文を押すとその文を送り、E-20 の吹き出しと E-22「マニュアルを確認しています」を出し、E-09 を押せない", async () => {
    const ask = vi.fn<Ask>(() => new Promise(() => {}));
    renderS02(ask);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "ごみの出し方は？" }));
    });

    expect(ask).toHaveBeenCalledWith({ question: "ごみの出し方は？" });
    expect(byId("S-02.E-20")?.textContent).toBe("ごみの出し方は？");
    expect(byId("S-02.E-22")?.textContent).toBe("マニュアルを確認しています");
    expect(
      (screen.getByRole("button", { name: "送る" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("answered: E-11・E-12・E-13 を足し、E-04 を消す。次の質問は同じやりとり ID で送る", async () => {
    const ask = vi
      .fn<Ask>()
      .mockResolvedValueOnce(answered("conv-1", "q-1"))
      .mockResolvedValueOnce(answered("conv-1", "q-2"));
    renderS02(ask);

    await send("空調を延長したい");
    await waitFor(() => expect(byId("S-02.E-11")).not.toBeNull());
    expect(byId("S-02.E-12")?.textContent).toBe("設備利用ガイドp.12");
    expect(byId("S-02.E-13")).not.toBeNull();
    expect(byId("S-02.E-04")).toBeNull();
    expect(byId("S-02.E-22")).toBeNull();
    expect(
      (screen.getByPlaceholderText("質問を入力") as HTMLTextAreaElement).value,
    ).toBe("");

    await send("それは土日も？");
    await waitFor(() =>
      expect(document.querySelectorAll('[data-id="S-02.E-11"]')).toHaveLength(
        2,
      ),
    );
    expect(ask).toHaveBeenLastCalledWith({
      conversationId: "conv-1",
      question: "それは土日も？",
    });
  });

  it("no_evidence: E-15 と E-16 / refused: E-17・E-18・E-16", async () => {
    const ask = vi
      .fn<Ask>()
      .mockResolvedValueOnce({
        ok: true,
        data: {
          conversationId: "c",
          question: {
            id: "q1",
            result: "no_evidence",
            answer: null,
            sources: [],
            refusal: null,
          },
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          conversationId: "c",
          question: {
            id: "q2",
            result: "refused",
            answer: null,
            sources: [],
            refusal: {
              message: "決まった文",
              emergency: { name: "防災センター", tel: "03-1" },
              office: { name: "管理課", tel: "03-2" },
            },
          },
        },
      });
    renderS02(ask);

    await send("プールは？");
    await waitFor(() => expect(byId("S-02.E-15")).not.toBeNull());
    await send("ブレーカーの戻し方は？");
    await waitFor(() => expect(byId("S-02.E-17")).not.toBeNull());
    expect(byId("S-02.E-18")).not.toBeNull();
    expect(document.querySelectorAll('[data-id="S-02.E-16"]')).toHaveLength(2);
  });

  it("E-TIMEOUT: E-21 の文と「もう一度送る」。押すと直前の質問を送り直し、E-21 は消える", async () => {
    const ask = vi
      .fn<Ask>()
      .mockResolvedValueOnce({
        ok: false,
        error: {
          code: "E-TIMEOUT",
          message:
            "回答を取得できませんでした。通信状況を確かめて、もう一度送ってください。",
        },
      })
      .mockResolvedValueOnce(answered("conv-1", "q-1"));
    renderS02(ask);

    await send("空調を延長したい");
    await waitFor(() => expect(byId("S-02.E-21")).not.toBeNull());
    expect(byId("S-02.E-21")?.textContent).toContain(
      "回答を取得できませんでした。通信状況を確かめて、もう一度送ってください。",
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "もう一度送る" }));
    });

    await waitFor(() => expect(byId("S-02.E-11")).not.toBeNull());
    expect(byId("S-02.E-21")).toBeNull();
    expect(ask).toHaveBeenLastCalledWith({ question: "空調を延長したい" });
    expect(document.querySelectorAll('[data-id="S-02.E-20"]')).toHaveLength(1);
  });

  it("E-VALIDATION（500 文字超）: 送らずに E-10 の上に E-24。空のときは何もしない", async () => {
    const ask = vi.fn<Ask>();
    renderS02(ask);

    await send("   ");
    expect(ask).not.toHaveBeenCalled();
    expect(byId("S-02.E-20")).toBeNull();

    await send("あ".repeat(501));
    expect(ask).not.toHaveBeenCalled();
    expect(byId("S-02.E-24")?.textContent).toBe(
      "質問は 500 文字以内で入力してください",
    );
    const ids = Array.from(document.querySelectorAll("[data-id]")).map((el) =>
      el.getAttribute("data-id"),
    );
    expect(ids.indexOf("S-02.E-24")).toBe(ids.indexOf("S-02.E-10") - 1);
  });

  it("サーバーが E-VALIDATION を返したときも E-24 を出す", async () => {
    const ask = vi.fn<Ask>().mockResolvedValueOnce({
      ok: false,
      error: {
        code: "E-VALIDATION",
        message: "質問は 500 文字以内で入力してください",
      },
    });
    renderS02(ask);

    await send("質問");

    await waitFor(() => expect(byId("S-02.E-24")).not.toBeNull());
    expect(byId("S-02.E-21")).toBeNull();
  });

  it("E-UNAUTHENTICATED: 画面を読み直して S-01 に移る", async () => {
    const ask = vi.fn<Ask>().mockResolvedValueOnce({
      ok: false,
      error: {
        code: "E-UNAUTHENTICATED",
        message: "x",
        details: { reason: "revoked" },
      },
    });
    renderS02(ask);

    await send("空調は？");

    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("Enter で送り、Shift+Enter と変換中の Enter では送らない", async () => {
    const ask = vi.fn<Ask>(() => new Promise(() => {}));
    renderS02(ask);
    const box = screen.getByPlaceholderText("質問を入力");
    fireEvent.change(box, { target: { value: "空調は？" } });

    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    fireEvent.keyDown(box, { key: "Enter", isComposing: true });
    expect(ask).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.keyDown(box, { key: "Enter" });
    });
    expect(ask).toHaveBeenCalledWith({ question: "空調は？" });
  });

  it("TC-11 #2 回答が出ている画面を外して付け直すと、やりとりは空で E-04・E-05 が出て、やりとり ID を持たない", async () => {
    const ask = vi.fn<Ask>().mockResolvedValue(answered("conv-1", "q-1"));
    const first = renderS02(ask);
    await send("空調を延長したい");
    await waitFor(() => expect(byId("S-02.E-11")).not.toBeNull());
    first.unmount();

    renderS02(ask);

    expect(byId("S-02.E-06")?.children).toHaveLength(0);
    expect(byId("S-02.E-04")).not.toBeNull();
    expect(byId("S-02.E-05")).not.toBeNull();
    await send("駐輪場は？");
    expect(ask).toHaveBeenLastCalledWith({ question: "駐輪場は？" });
  });

  it("E-12 のインデックスタブを押すと履歴を 1 つ積んで S-03 を開き、戻る（popstate）で閉じてやりとりとタブのフォーカスが元に戻る", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {})),
    );
    const pushState = vi.spyOn(window.history, "pushState");
    renderS02(vi.fn(async () => answered("c-1", "q-1")));
    await send("空調を延長したい");

    const tab = byId("S-02.E-12") as HTMLElement;
    tab.focus();
    fireEvent.click(tab);

    expect(pushState).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(byId("S-03.E-02")?.textContent).toBe("設備利用ガイド");
    expect(byId("S-03.E-03")?.textContent).toBe("p.12");
    expect(vi.mocked(fetch)).toHaveBeenCalledWith("/api/page-images/v1/12");

    await act(async () => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(byId("S-02.E-11")).not.toBeNull();
    expect(document.activeElement).toBe(byId("S-02.E-12"));

    pushState.mockRestore();
    vi.unstubAllGlobals();
  });

  it("E-13 を押すと、その回答の質問 ID で API-06 を呼び、E-14 に置き換える", async () => {
    const markUnresolved = vi.fn<MarkUnresolved>(async ({ questionId }) => ({
      ok: true,
      data: { questionId },
    }));
    renderS02(
      vi.fn(async () => answered("c-1", "q-1")),
      markUnresolved,
    );
    await send("空調を延長したい");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "解決しなかった" }));
    });

    expect(markUnresolved).toHaveBeenCalledWith({ questionId: "q-1" });
    expect(byId("S-02.E-14")).not.toBeNull();
  });

  it("API-06 が E-UNAUTHENTICATED なら画面を読み直して S-01 に移る", async () => {
    const markUnresolved = vi.fn<MarkUnresolved>(async () => ({
      ok: false,
      error: { code: "E-UNAUTHENTICATED", message: "x" },
    }));
    renderS02(
      vi.fn(async () => answered("c-1", "q-1")),
      markUnresolved,
    );
    await send("空調を延長したい");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "解決しなかった" }));
    });

    expect(refresh).toHaveBeenCalled();
  });
});
