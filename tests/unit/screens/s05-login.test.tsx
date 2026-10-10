import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { StaffLoginForm } from "@/app/staff/_components/StaffLoginForm";
import type { ActionResult } from "@/domain/errors";

afterEach(cleanup);

// TC-78 #5 S-05: 初期、idle / limit、E-CREDENTIALS / E-RATE-LIMITED / E-INTERNAL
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

function ids(): (string | null)[] {
  return Array.from(document.querySelectorAll("[data-id]")).map((el) =>
    el.getAttribute("data-id"),
  );
}

async function submitWith(result: ActionResult<never>): Promise<FormData> {
  let sent = new FormData();
  render(
    <StaffLoginForm
      notice={null}
      action={async (_prev, formData) => {
        sent = formData;
        return result;
      }}
    />,
  );
  fireEvent.change(screen.getByLabelText("メールアドレス"), {
    target: { value: "sato@example.com" },
  });
  fireEvent.change(screen.getByLabelText("パスワード"), {
    target: { value: "ABCD-EFGH" },
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "次へ" }));
  });
  return sent;
}

describe("TC-78 #5 S-05 職員ログイン", () => {
  it("初期: E-01・E-02・E-05〜E-07・E-09・E-10 をモックの順に出し、通知とエラーは出さない", () => {
    render(<StaffLoginForm notice={null} action={neverCalled} />);

    expect(byId("S-05.E-01")?.textContent).toBe("テナントポータル 管理");
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent).toBe("職員ログイン");
    expect(heading.getAttribute("data-id")).toBe("S-05.E-02");
    const email = screen.getByLabelText("メールアドレス") as HTMLInputElement;
    expect(email.getAttribute("data-id")).toBe("S-05.E-06");
    expect(email.type).toBe("email");
    expect(email.getAttribute("autocomplete")).toBe("username");
    const password = screen.getByLabelText("パスワード") as HTMLInputElement;
    expect(password.getAttribute("data-id")).toBe("S-05.E-07");
    expect(password.type).toBe("password");
    expect(password.getAttribute("autocomplete")).toBe("current-password");
    expect(byId("S-05.E-10")?.textContent).toBe(
      "パスワードが分からないとき、認証アプリを入れたスマホを替えたときは、システムの運用担当に連絡してください。",
    );
    expect(ids()).toEqual([
      "S-05.E-01",
      "S-05.E-02",
      "S-05.E-05",
      "S-05.E-06",
      "S-05.E-07",
      "S-05.E-09",
      "S-05.E-10",
    ]);
  });

  it("idle: E-03「30 分間操作がなかったため…」/ limit: E-04「ログインから 12 時間たったため…」", () => {
    render(<StaffLoginForm notice="idle" action={neverCalled} />);
    expect(byId("S-05.E-03")?.textContent).toBe(
      "30 分間操作がなかったため、ログアウトしました。もう一度ログインしてください。",
    );
    expect(byId("S-05.E-04")).toBeNull();
    cleanup();

    render(<StaffLoginForm notice="limit" action={neverCalled} />);
    expect(byId("S-05.E-04")?.textContent).toBe(
      "ログインから 12 時間たったため、ログアウトしました。もう一度ログインしてください。",
    );
    expect(byId("S-05.E-03")).toBeNull();
  });

  it("E-CREDENTIALS: E-08 をエラーとして出し、E-06 にフォーカスする。メールとパスワードはフォームの email・password で送る", async () => {
    const sent = await submitWith({
      ok: false,
      error: {
        code: "E-CREDENTIALS",
        message: "メールアドレスまたはパスワードが正しくありません",
      },
    });

    expect(sent.get("email")).toBe("sato@example.com");
    expect(sent.get("password")).toBe("ABCD-EFGH");
    expect(byId("S-05.E-08")?.textContent).toBe(
      "メールアドレスまたはパスワードが正しくありません",
    );
    expect(byId("S-05.E-08")?.className).toBe("field-error");
    expect(document.activeElement).toBe(
      screen.getByLabelText("メールアドレス"),
    );
  });

  it("E-RATE-LIMITED: E-12 に解除時刻を太字で出し、E-09 を押せない", async () => {
    await submitWith({
      ok: false,
      error: {
        code: "E-RATE-LIMITED",
        message:
          "ログインの誤りが続いたため、15 分間はログインできません。21:47 以降にもう一度お試しください。",
        details: { until: new Date(Date.now() + 60_000).toISOString() },
      },
    });

    expect(byId("S-05.E-12")?.textContent).toBe(
      "ログインの誤りが続いたため、15 分間はログインできません。21:47 以降にもう一度お試しください。",
    );
    expect(byId("S-05.E-12")?.querySelector("b")?.textContent).toBe("21:47");
    expect(
      (screen.getByRole("button", { name: "次へ" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(byId("S-05.E-08")).toBeNull();
  });

  it("E-INTERNAL: E-11「接続できませんでした…」", async () => {
    await submitWith({
      ok: false,
      error: {
        code: "E-INTERNAL",
        message:
          "接続できませんでした。通信状況を確かめて、もう一度お試しください。",
      },
    });

    expect(byId("S-05.E-11")?.textContent).toBe(
      "接続できませんでした。通信状況を確かめて、もう一度お試しください。",
    );
    expect(byId("S-05.E-08")).toBeNull();
  });
});
