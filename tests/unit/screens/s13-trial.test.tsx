import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TrialView } from "@/app/staff/_components/TrialView";
import type { ActionResult } from "@/domain/errors";
import type { AskResult } from "@/domain/services/answering/ask";

const refresh = vi.fn();
// 本物の useRouter と同じく、毎回同じインスタンスを返す
const router = { refresh };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => refresh.mockClear());
afterEach(cleanup);

// TC-78 #14 S-13 試し質問（画面設計書 S-13、モック #S-13）
function byId(id: string): HTMLElement | null {
  return document.querySelector(`[data-id="${id}"]`);
}

function ids(): string[] {
  return Array.from(document.querySelectorAll("[data-id]")).map(
    (el) => el.getAttribute("data-id") ?? "",
  );
}

const options = [
  { id: "p-1", name: "日本橋 三和ビル" },
  { id: "p-2", name: "新宿 西口スクエア" },
];

type Ask = (input: {
  propertyId: string;
  conversationId?: string;
  question: string;
}) => Promise<ActionResult<AskResult>>;

function answer(
  question: Partial<AskResult["question"]> = {},
  conversationId = "c-1",
): ActionResult<AskResult> {
  return {
    ok: true,
    data: {
      conversationId,
      question: {
        id: "q-1",
        result: "answered",
        answer: "前日 **17 時**までに申し込んでください。",
        sources: [
          {
            bookId: "b1",
            bookName: "設備利用ガイド",
            versionId: "v1",
            page: 12,
          },
        ],
        refusal: null,
        ...question,
      },
    },
  };
}

function renderTrial(ask: Ask = vi.fn(), initialPropertyId?: string) {
  return render(
    <TrialView
      options={options}
      initialPropertyId={initialPropertyId}
      ask={ask}
    />,
  );
}

async function send(text: string): Promise<void> {
  fireEvent.change(screen.getByLabelText("質問"), { target: { value: text } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "送る" }));
  });
}

describe("S-13 試し質問", () => {
  it("初期（物件を選ぶ前）: E-01・E-02（「物件を選ぶ」と有効な物件）・E-03・E-04 だけ", () => {
    renderTrial();

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "試し質問",
    );
    const select = screen.getByLabelText("物件") as HTMLSelectElement;
    expect(select.getAttribute("data-id")).toBe("S-13.E-02");
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual([
      "物件を選ぶ",
      "日本橋 三和ビル",
      "新宿 西口スクエア",
    ]);
    expect(select.value).toBe("");
    expect(byId("S-13.E-03")?.textContent).toBe(
      "選んだ物件のテナントと同じ規則で回答します。試し質問は「答えられなかった質問」に載らず、管理会社への引き継ぎもできません。物件を変えると、やりとりは消えます。",
    );
    expect(byId("S-13.E-04")?.textContent).toBe("物件を選ぶと、質問できます。");
    expect(ids()).toEqual(["S-13.E-01", "S-13.E-02", "S-13.E-03", "S-13.E-04"]);
  });

  it("S-12 から来たら、その物件を選んだ状態（E-05〜E-07、E-04 なし）", () => {
    renderTrial(vi.fn(), "p-2");

    expect((screen.getByLabelText("物件") as HTMLSelectElement).value).toBe(
      "p-2",
    );
    expect(byId("S-13.E-05")?.getAttribute("aria-live")).toBe("polite");
    expect(screen.getByLabelText("質問").getAttribute("placeholder")).toBe(
      "質問を入力",
    );
    expect(ids()).toEqual([
      "S-13.E-01",
      "S-13.E-02",
      "S-13.E-03",
      "S-13.E-05",
      "S-13.E-06",
      "S-13.E-07",
    ]);
  });

  it("選択肢に無い物件（無効・存在しない）で来たら、選ぶ前の状態", () => {
    renderTrial(vi.fn(), "p-9");

    expect((screen.getByLabelText("物件") as HTMLSelectElement).value).toBe("");
    expect(byId("S-13.E-04")).not.toBeNull();
  });

  it("質問を送ると E-13 と E-15（回答待ち）、answered で E-08・E-09（「解決しなかった」なし）。続けて送るとやりとり ID と物件を渡す", async () => {
    let resolve: (value: ActionResult<AskResult>) => void = () => {};
    const ask = vi
      .fn<Ask>()
      .mockImplementationOnce(() => new Promise((r) => (resolve = r)))
      .mockResolvedValueOnce(answer({ id: "q-2" }));
    renderTrial(ask, "p-1");

    await send("空調の延長は？");
    expect(byId("S-13.E-13")?.textContent).toBe("空調の延長は？");
    expect(byId("S-13.E-15")?.textContent).toBe("マニュアルを確認しています");
    expect(ask).toHaveBeenCalledWith({
      propertyId: "p-1",
      question: "空調の延長は？",
    });

    await act(async () => resolve(answer()));
    expect(byId("S-13.E-15")).toBeNull();
    expect(byId("S-13.E-08")?.textContent).toContain(
      "前日 17 時までに申し込んでください。",
    );
    expect(byId("S-13.E-08")?.querySelector("strong")?.textContent).toBe(
      "17 時",
    );
    expect(byId("S-13.E-09")?.textContent).toBe("設備利用ガイドp.12");
    expect(screen.queryByRole("button", { name: "解決しなかった" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "管理会社につなぐ" }),
    ).toBeNull();

    await send("土日は？");
    expect(ask).toHaveBeenLastCalledWith({
      propertyId: "p-1",
      conversationId: "c-1",
      question: "土日は？",
    });
  });

  it("no_evidence は E-10（物件名の文と、テナントにはつなぐボタンが出る旨）", async () => {
    renderTrial(
      vi
        .fn<Ask>()
        .mockResolvedValue(
          answer({ result: "no_evidence", answer: null, sources: [] }),
        ),
      "p-1",
    );

    await send("駐車場は？");

    expect(byId("S-13.E-10")?.textContent).toBe(
      "日本橋 三和ビルのマニュアルには、この質問に当たる記載が見つかりませんでした。（テナントには、ここに「管理会社につなぐ」が表示されます）",
    );
  });

  it("refused は E-11（断りの文）と E-12（物件の連絡先）。つなぐボタンの代わりに注記", async () => {
    renderTrial(
      vi.fn<Ask>().mockResolvedValue(
        answer({
          result: "refused",
          answer: null,
          sources: [],
          refusal: {
            message:
              "ガス・電気・消防設備の操作手順は、安全のため、このポータルではご案内していません。",
            emergency: { name: "防災センター", tel: "03-3241-5510" },
            office: { name: "管理課", tel: "03-3241-5500" },
          },
        }),
      ),
      "p-1",
    );

    await send("ブレーカーは？");

    const card = byId("S-13.E-11")!;
    expect(card.textContent).toContain("この質問にはお答えできません");
    expect(byId("S-13.E-12")?.textContent).toBe(
      "緊急連絡先防災センター03-3241-5510管理会社管理課03-3241-5500",
    );
    expect(card.lastElementChild?.textContent).toBe(
      "（テナントには、ここに「管理会社につなぐ」が表示されます）",
    );
    expect(
      screen.queryByRole("button", { name: "管理会社につなぐ" }),
    ).toBeNull();
  });

  it("E-TIMEOUT は E-14。「もう一度送る」で同じ質問を送り直す", async () => {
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
      .mockResolvedValueOnce(answer());
    renderTrial(ask, "p-1");

    await send("空調は？");
    expect(byId("S-13.E-14")?.textContent).toBe(
      "回答を取得できませんでした。通信状況を確かめて、もう一度送ってください。もう一度送る",
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "もう一度送る" }));
    });

    expect(ask).toHaveBeenCalledTimes(2);
    expect(ask).toHaveBeenLastCalledWith({
      propertyId: "p-1",
      question: "空調は？",
    });
    expect(byId("S-13.E-14")).toBeNull();
    expect(byId("S-13.E-08")).not.toBeNull();
  });

  it("通信エラー（ask が reject）も E-14。送れる状態に戻り、「もう一度送る」で送り直せる", async () => {
    const ask = vi
      .fn<Ask>()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(answer());
    renderTrial(ask, "p-1");

    await send("空調は？");
    expect(byId("S-13.E-14")).not.toBeNull();
    expect(byId("S-13.E-15")).toBeNull();
    expect(
      (screen.getByRole("button", { name: "送る" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "もう一度送る" }));
    });

    expect(ask).toHaveBeenCalledTimes(2);
    expect(byId("S-13.E-14")).toBeNull();
    expect(byId("S-13.E-08")).not.toBeNull();
  });

  it("500 文字を超えると送らずに E-16（E-06 の上）。サーバーの E-VALIDATION も E-16。空なら送らない", async () => {
    const ask = vi.fn<Ask>().mockResolvedValue({
      ok: false,
      error: {
        code: "E-VALIDATION",
        message: "質問は 500 文字以内で入力してください",
      },
    });
    renderTrial(ask, "p-1");

    await send("   ");
    expect(ask).not.toHaveBeenCalled();
    await send("あ".repeat(501));
    expect(ask).not.toHaveBeenCalled();
    const error = byId("S-13.E-16")!;
    expect(error.textContent).toBe("質問は 500 文字以内で入力してください");
    expect(
      error.compareDocumentPosition(byId("S-13.E-06")!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await send("あ".repeat(500));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(byId("S-13.E-16")).not.toBeNull();
    expect(byId("S-13.E-13")).toBeNull();
  });

  it("物件を変えるとやりとりを消す。「物件を選ぶ」に戻すと初期", async () => {
    renderTrial(vi.fn<Ask>().mockResolvedValue(answer()), "p-1");
    await send("空調は？");
    expect(byId("S-13.E-08")).not.toBeNull();

    fireEvent.change(screen.getByLabelText("物件"), {
      target: { value: "p-2" },
    });
    expect(byId("S-13.E-13")).toBeNull();
    expect(byId("S-13.E-08")).toBeNull();

    fireEvent.change(screen.getByLabelText("物件"), { target: { value: "" } });
    expect(byId("S-13.E-04")).not.toBeNull();
    expect(byId("S-13.E-06")).toBeNull();
  });

  it("物件を変えたあとの最初の質問は、やりとり ID を付けずに新しい物件で送る", async () => {
    const ask = vi.fn<Ask>().mockResolvedValue(answer());
    renderTrial(ask, "p-1");
    await send("空調は？");

    fireEvent.change(screen.getByLabelText("物件"), {
      target: { value: "p-2" },
    });
    await send("ごみは？");

    expect(ask).toHaveBeenLastCalledWith({
      propertyId: "p-2",
      question: "ごみは？",
    });
  });

  it("E-UNAUTHENTICATED なら読み直す（ガードが S-05 へ）", async () => {
    renderTrial(
      vi.fn<Ask>().mockResolvedValue({
        ok: false,
        error: { code: "E-UNAUTHENTICATED", message: "ログインしてください" },
      }),
      "p-1",
    );

    await send("空調は？");

    expect(refresh).toHaveBeenCalled();
  });
});
