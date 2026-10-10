import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { OneTimeCodeForm } from "@/app/staff/_components/OneTimeCodeForm";
import type { ActionResult } from "@/domain/errors";

afterEach(cleanup);

// TC-78 #6 S-06: E-CREDENTIALS / E-RATE-LIMITED / E-INTERNAL
type Action = (
  prev: ActionResult<never> | null,
  formData: FormData,
) => Promise<ActionResult<never>>;

const neverCalled: Action = async () => {
  throw new Error("呼ばれてはいけない");
};

function byId(id: string): HTMLElement | null {
  return document.querySelector(`[data-id="${id}"]`);
}

async function submitWith(result: ActionResult<never>): Promise<FormData> {
  let sent = new FormData();
  render(
    <OneTimeCodeForm
      action={async (_prev, formData) => {
        sent = formData;
        return result;
      }}
    />,
  );
  fireEvent.change(screen.getByLabelText("ワンタイムコード"), {
    target: { value: "482915" },
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "ログイン" }));
  });
  return sent;
}

describe("TC-78 #6 S-06 ワンタイムコード", () => {
  it("初期: 製品名と E-01、E-02〜E-04・E-06・E-07 をモックの順に出し、E-04 にフォーカスする。E-07 は S-05 へ", () => {
    render(<OneTimeCodeForm action={neverCalled} />);

    expect(screen.getByText("テナントポータル 管理")).toBeTruthy();
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent).toBe("ワンタイムコード");
    expect(heading.getAttribute("data-id")).toBe("S-06.E-01");
    expect(byId("S-06.E-03")?.textContent).toBe(
      "認証アプリに表示されている 6 桁のコードを入力してください。",
    );
    const input = screen.getByLabelText("ワンタイムコード") as HTMLInputElement;
    expect(input.getAttribute("data-id")).toBe("S-06.E-04");
    expect(input.getAttribute("inputmode")).toBe("numeric");
    expect(input.getAttribute("autocomplete")).toBe("one-time-code");
    expect(input.maxLength).toBe(6);
    expect(document.activeElement).toBe(input);
    const back = screen.getByRole("link", {
      name: "メールアドレスの入力に戻る",
    });
    expect(back.getAttribute("data-id")).toBe("S-06.E-07");
    expect(back.getAttribute("href")).toBe("/staff");
    expect(
      Array.from(document.querySelectorAll("[data-id]")).map((el) =>
        el.getAttribute("data-id"),
      ),
    ).toEqual([
      "S-06.E-01",
      "S-06.E-02",
      "S-06.E-03",
      "S-06.E-04",
      "S-06.E-06",
      "S-06.E-07",
    ]);
  });

  it("E-CREDENTIALS: E-04 の直下に E-05。コードはフォームの code で送る", async () => {
    const sent = await submitWith({
      ok: false,
      error: {
        code: "E-CREDENTIALS",
        message:
          "ワンタイムコードが正しくありません。認証アプリの最新のコードを入力してください",
      },
    });

    expect(sent.get("code")).toBe("482915");
    expect(byId("S-06.E-05")?.textContent).toBe(
      "ワンタイムコードが正しくありません。認証アプリの最新のコードを入力してください",
    );
    expect(byId("S-06.E-04")?.nextElementSibling).toBe(byId("S-06.E-05"));
  });

  it("E-RATE-LIMITED: E-06 の上に E-09（解除時刻は太字）、E-06 を押せない", async () => {
    await submitWith({
      ok: false,
      error: {
        code: "E-RATE-LIMITED",
        message:
          "ログインの誤りが続いたため、15 分間はログインできません。21:47 以降にもう一度お試しください。",
        details: { until: new Date(Date.now() + 60_000).toISOString() },
      },
    });

    expect(byId("S-06.E-09")?.querySelector("b")?.textContent).toBe("21:47");
    expect(byId("S-06.E-09")?.nextElementSibling).toBe(byId("S-06.E-06"));
    expect((byId("S-06.E-06") as HTMLButtonElement).disabled).toBe(true);
  });

  it("E-INTERNAL: E-04 の直下に E-08「接続できませんでした…」", async () => {
    await submitWith({
      ok: false,
      error: {
        code: "E-INTERNAL",
        message:
          "接続できませんでした。通信状況を確かめて、もう一度お試しください。",
      },
    });

    expect(byId("S-06.E-08")?.textContent).toBe(
      "接続できませんでした。通信状況を確かめて、もう一度お試しください。",
    );
    expect(byId("S-06.E-05")).toBeNull();
  });
});
