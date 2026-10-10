import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { TenantCodeForm } from "@/app/_components/TenantCodeForm";
import type { ActionResult } from "@/domain/errors";

afterEach(cleanup);

// TC-78 #1 S-01: API-02 の none / expired / revoked、API-01 の E-CODE-INVALID / E-RATE-LIMITED / E-INTERNAL、確認中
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

async function submitWith(result: ActionResult<never>): Promise<void> {
  render(<TenantCodeForm initialStatus="none" action={async () => result} />);
  fireEvent.change(screen.getByLabelText("テナントコード"), {
    target: { value: "ZZZZ-ZZZZ-ZZZZ" },
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "入る" }));
  });
}

describe("TC-78 #1 S-01 テナントコードの入力", () => {
  it("初期（API-02 が none）: E-01〜E-03, E-06〜E-08, E-11, E-12 を出し、E-04・E-05・E-09・E-10・E-13 は出さない", () => {
    render(<TenantCodeForm initialStatus="none" action={neverCalled} />);

    expect(byId("S-01.E-01")?.textContent).toBe("テナントポータル");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "入居ビルのマニュアルに、質問で答えます",
    );
    expect(byId("S-01.E-03")?.textContent).toBe(
      "はじめに、入居時の書類に記載されている「テナントコード」を入力してください。このブラウザでは 90 日間、入力を省けます。",
    );
    const input = screen.getByLabelText("テナントコード");
    expect(input.getAttribute("data-id")).toBe("S-01.E-07");
    expect((input as HTMLInputElement).value).toBe("");
    expect(input.getAttribute("aria-describedby")).toContain(
      byId("S-01.E-08")?.id,
    );
    expect(byId("S-01.E-08")?.textContent).toBe(
      "英数字 12 文字。ハイフンはあってもなくてもかまいません。",
    );
    const button = screen.getByRole("button", { name: "入る" });
    expect(button.getAttribute("data-id")).toBe("S-01.E-11");
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect(byId("S-01.E-12")?.textContent).toBe(
      "テナントコードが分からないときは、ビルの管理会社にお問い合わせください。",
    );
    for (const id of ["E-04", "E-05", "E-09", "E-10", "E-13"]) {
      expect(byId(`S-01.${id}`)).toBeNull();
    }
  });

  it("要素の順序はモックの #S-01 と同じ", () => {
    render(<TenantCodeForm initialStatus="none" action={neverCalled} />);
    const ids = Array.from(document.querySelectorAll("[data-id]")).map((el) =>
      el.getAttribute("data-id"),
    );
    expect(ids).toEqual([
      "S-01.E-01",
      "S-01.E-02",
      "S-01.E-03",
      "S-01.E-06",
      "S-01.E-07",
      "S-01.E-08",
      "S-01.E-11",
      "S-01.E-12",
    ]);
  });

  it("入力し直し（API-02 が expired）: E-04", () => {
    render(<TenantCodeForm initialStatus="expired" action={neverCalled} />);
    expect(byId("S-01.E-04")?.textContent).toBe(
      "前回の入力から 90 日が過ぎたため、テナントコードをもう一度入力してください。",
    );
    expect(byId("S-01.E-05")).toBeNull();
  });

  it("入力し直し（API-02 が revoked）: E-05", () => {
    render(<TenantCodeForm initialStatus="revoked" action={neverCalled} />);
    expect(byId("S-01.E-05")?.textContent).toBe(
      "このブラウザに保存されていたテナントコードは使えなくなりました。新しいテナントコードを入力してください。",
    );
    expect(byId("S-01.E-04")).toBeNull();
  });

  it("API-02 が E-INTERNAL: 開いたときから E-13", () => {
    render(<TenantCodeForm initialStatus="error" action={neverCalled} />);
    expect(byId("S-01.E-13")?.textContent).toBe(
      "接続できませんでした。通信状況を確かめて、もう一度お試しください。",
    );
  });

  it("API-01 が E-CODE-INVALID: E-07 直下に E-09、aria-invalid が立ち E-07 にフォーカスが戻る", async () => {
    await submitWith({
      ok: false,
      error: {
        code: "E-CODE-INVALID",
        message:
          "テナントコードが正しくありません。入居時の書類に記載のコードを確かめてください。",
      },
    });

    await waitFor(() => expect(byId("S-01.E-09")).not.toBeNull());
    expect(byId("S-01.E-09")?.textContent).toBe(
      "テナントコードが正しくありません。入居時の書類に記載のコードを確かめてください。",
    );
    const input = screen.getByLabelText("テナントコード");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toContain(
      byId("S-01.E-09")?.id,
    );
    expect(document.activeElement).toBe(input);
    // E-09 は E-08 の後ろ、E-11 より前
    const ids = Array.from(document.querySelectorAll("[data-id]")).map((el) =>
      el.getAttribute("data-id"),
    );
    expect(ids.indexOf("S-01.E-09")).toBe(ids.indexOf("S-01.E-08") + 1);
  });

  it("API-01 が E-RATE-LIMITED: E-11 の上に E-10（時刻は太字）、E-11 を押せない", async () => {
    await submitWith({
      ok: false,
      error: {
        code: "E-RATE-LIMITED",
        message:
          "入力の誤りが続いたため、15 分間は入力を受け付けません。21:47 以降にもう一度お試しください。",
        details: { until: new Date(Date.now() + 15 * 60 * 1000).toISOString() },
      },
    });

    await waitFor(() => expect(byId("S-01.E-10")).not.toBeNull());
    expect(byId("S-01.E-10")?.textContent).toBe(
      "入力の誤りが続いたため、15 分間は入力を受け付けません。21:47 以降にもう一度お試しください。",
    );
    expect(byId("S-01.E-10")?.querySelector("b")?.textContent).toBe("21:47");
    const button = screen.getByRole("button", { name: "入る" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    const ids = Array.from(document.querySelectorAll("[data-id]")).map((el) =>
      el.getAttribute("data-id"),
    );
    expect(ids.indexOf("S-01.E-10")).toBe(ids.indexOf("S-01.E-11") - 1);
  });

  it("API-01 が E-INTERNAL: E-07 直下に E-13", async () => {
    await submitWith({
      ok: false,
      error: {
        code: "E-INTERNAL",
        message:
          "接続できませんでした。通信状況を確かめて、もう一度お試しください。",
      },
    });

    await waitFor(() => expect(byId("S-01.E-13")).not.toBeNull());
    expect(byId("S-01.E-13")?.textContent).toBe(
      "接続できませんでした。通信状況を確かめて、もう一度お試しください。",
    );
  });

  it("確認中: E-11 が「確認しています」になり押せない", async () => {
    render(
      <TenantCodeForm
        initialStatus="none"
        action={() => new Promise<ActionResult<never>>(() => {})}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "入る" }));
    });

    const button = await screen.findByRole("button", {
      name: "確認しています",
    });
    expect(button.getAttribute("data-id")).toBe("S-01.E-11");
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it("送ったフォームにはテナントコードが code として入る", async () => {
    let sent: FormData | null = null;
    render(
      <TenantCodeForm
        initialStatus="none"
        action={async (_prev, formData) => {
          sent = formData;
          return {
            ok: false,
            error: { code: "E-CODE-INVALID", message: "x" },
          };
        }}
      />,
    );
    fireEvent.change(screen.getByLabelText("テナントコード"), {
      target: { value: "k7qm-2xpa-9dle" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "入る" }));
    });

    await waitFor(() => expect(sent).not.toBeNull());
    expect(sent!.get("code")).toBe("k7qm-2xpa-9dle");
  });
});
