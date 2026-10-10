import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { TotpEnrollmentForm } from "@/app/staff/_components/TotpEnrollmentForm";
import type { ActionResult } from "@/domain/errors";

afterEach(cleanup);

// TC-78 #7 S-14: API-10 の成功 / 失敗、API-11 の E-CREDENTIALS / E-RATE-LIMITED / E-INTERNAL
type Action = (
  prev: ActionResult<never> | null,
  formData: FormData,
) => Promise<ActionResult<never>>;

const neverCalled: Action = async () => {
  throw new Error("呼ばれてはいけない");
};

const enrollment = {
  qrSvg:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21"><path d="M0 0h1v1H0z"/></svg>',
  manualKey: "JBSW Y3DP EHPK 3PXP",
};

function byId(id: string): HTMLElement | null {
  return document.querySelector(`[data-id="${id}"]`);
}

async function submitWith(result: ActionResult<never>): Promise<FormData> {
  let sent = new FormData();
  render(
    <TotpEnrollmentForm
      enrollment={enrollment}
      action={async (_prev, formData) => {
        sent = formData;
        return result;
      }}
    />,
  );
  fireEvent.change(
    screen.getByLabelText("3. アプリに表示された 6 桁のコード"),
    { target: { value: "271828" } },
  );
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "登録してログイン" }));
  });
  return sent;
}

describe("TC-78 #7 S-14 認証アプリの登録", () => {
  it("API-10 の成功: E-01〜E-07・E-09 をモックの順に出す。E-05 に QR コード（aria-label）、E-06 に手入力用のキー", () => {
    render(<TotpEnrollmentForm enrollment={enrollment} action={neverCalled} />);

    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent).toBe("認証アプリの登録");
    expect(heading.getAttribute("data-id")).toBe("S-14.E-01");
    expect(byId("S-14.E-02")?.textContent).toBe(
      "はじめてのログインです。ログインのたびに使うワンタイムコードを受け取るため、スマホの認証アプリにこのポータルを登録してください。登録は最初の 1 回だけです。",
    );
    expect(byId("S-14.E-04")?.textContent).toBe(
      "Google Authenticator、Microsoft Authenticator など、ワンタイムコードを表示するアプリをスマホに入れてください。",
    );
    const qr = screen.getByRole("img", { name: "登録用の QR コード" });
    expect(qr.getAttribute("data-id")).toBe("S-14.E-05");
    expect(qr.querySelector("svg")).not.toBeNull();
    expect(byId("S-14.E-06")?.textContent).toBe(
      "読み取れないときは、アプリでこのキーを入力してください: JBSW Y3DP EHPK 3PXP",
    );
    expect(byId("S-14.E-06")?.querySelector("b")?.textContent).toBe(
      "JBSW Y3DP EHPK 3PXP",
    );
    const input = screen.getByLabelText(
      "3. アプリに表示された 6 桁のコード",
    ) as HTMLInputElement;
    expect(input.getAttribute("data-id")).toBe("S-14.E-07");
    expect(input.getAttribute("inputmode")).toBe("numeric");
    expect(input.getAttribute("autocomplete")).toBe("one-time-code");
    expect(input.maxLength).toBe(6);
    expect(
      Array.from(document.querySelectorAll("[data-id]")).map((el) =>
        el.getAttribute("data-id"),
      ),
    ).toEqual([
      "S-14.E-01",
      "S-14.E-02",
      "S-14.E-03",
      "S-14.E-04",
      "S-14.E-05",
      "S-14.E-06",
      "S-14.E-07",
      "S-14.E-09",
    ]);
  });

  it("API-10 の失敗: E-05 の代わりに E-11「登録の準備ができませんでした…」", () => {
    render(<TotpEnrollmentForm enrollment={null} action={neverCalled} />);

    expect(byId("S-14.E-11")?.textContent).toBe(
      "登録の準備ができませんでした。ページを読み込み直してください。",
    );
    expect(byId("S-14.E-05")).toBeNull();
  });

  it("API-11 の E-CREDENTIALS: E-07 の直下に E-08。コードはフォームの code で送る", async () => {
    const sent = await submitWith({
      ok: false,
      error: {
        code: "E-CREDENTIALS",
        message:
          "コードが正しくありません。アプリに表示されている最新のコードを入力してください",
      },
    });

    expect(sent.get("code")).toBe("271828");
    expect(byId("S-14.E-08")?.textContent).toBe(
      "コードが正しくありません。アプリに表示されている最新のコードを入力してください",
    );
    expect(byId("S-14.E-07")?.nextElementSibling).toBe(byId("S-14.E-08"));
  });

  it("API-11 の E-RATE-LIMITED: E-09 の上に E-12、E-09 を押せない", async () => {
    await submitWith({
      ok: false,
      error: {
        code: "E-RATE-LIMITED",
        message:
          "ログインの誤りが続いたため、15 分間はログインできません。21:47 以降にもう一度お試しください。",
        details: { until: new Date(Date.now() + 60_000).toISOString() },
      },
    });

    expect(byId("S-14.E-12")?.querySelector("b")?.textContent).toBe("21:47");
    expect(byId("S-14.E-12")?.nextElementSibling).toBe(byId("S-14.E-09"));
    expect((byId("S-14.E-09") as HTMLButtonElement).disabled).toBe(true);
  });

  it("API-11 の E-INTERNAL: E-07 の直下に E-10「接続できませんでした…」", async () => {
    await submitWith({
      ok: false,
      error: {
        code: "E-INTERNAL",
        message:
          "接続できませんでした。通信状況を確かめて、もう一度お試しください。",
      },
    });

    expect(byId("S-14.E-10")?.textContent).toBe(
      "接続できませんでした。通信状況を確かめて、もう一度お試しください。",
    );
  });
});
