import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HandoffSheet } from "@/app/_components/HandoffSheet";
import type { ActionResult } from "@/domain/errors";
import type { HandoffResult } from "@/domain/services/handoff";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// TC-78 #4 S-04: 初期、API-07 の E-VALIDATION（全 fields）/ E-CONFLICT / 送信中 / 成功。TC-22 夜間・休日の案内
type Submit = (input: {
  name: string;
  dept: string;
  tel: string;
  email: string;
  callback: string | null;
}) => Promise<ActionResult<HandoffResult>>;

function byId(id: string): HTMLElement | null {
  return document.querySelector(`[data-id="${id}"]`);
}

function renderSheet(
  submit: Submit = vi.fn(),
  handlers: { onClose?: () => void; onDone?: (r: HandoffResult) => void } = {},
) {
  return render(
    <HandoffSheet
      questionCount={2}
      submit={submit}
      onClose={handlers.onClose ?? vi.fn()}
      onDone={handlers.onDone ?? vi.fn()}
    />,
  );
}

function fill(
  values: Partial<Record<"name" | "dept" | "tel" | "email", string>>,
) {
  const labels = {
    name: "氏名必須",
    dept: "部署任意",
    tel: "電話番号",
    email: "メールアドレス",
  } as const;
  for (const [key, value] of Object.entries(values)) {
    fireEvent.change(
      screen.getByLabelText(labels[key as keyof typeof labels]),
      {
        target: { value },
      },
    );
  }
}

async function send(): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "引き継ぐ" }));
  });
}

const NIGHT_NOTICE = "夜間・休日に引き継いだ場合は、翌営業日の対応になります。";

describe("TC-22 夜間・休日の案内を常に出す", () => {
  it.each([
    ["平日 10:00", "2026-10-07T10:00:00+09:00"],
    ["平日 22:00", "2026-10-07T22:00:00+09:00"],
    ["日曜 10:00", "2026-10-11T10:00:00+09:00"],
  ])("TC-22 #1 %s でも E-04 に夜間・休日の案内（太字）", (_label, at) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(at));
    renderSheet();

    expect(byId("S-04.E-04")?.textContent).toBe(
      `このやりとり（質問 2 件）を、管理会社の問い合わせ担当に引き継ぎます。返答は電話かメールで届きます。${NIGHT_NOTICE}`,
    );
    const bold = Array.from(byId("S-04.E-04")?.querySelectorAll("b") ?? []);
    expect(bold.map((b) => b.textContent)).toEqual(["2", NIGHT_NOTICE]);
  });
});

describe("TC-78 #4 S-04 管理会社につなぐ", () => {
  it("初期: dialog（aria-modal、見出し E-02）、E-01〜E-05・E-07〜E-09・E-11・E-14・E-17・E-18 をモックの順に出し、E-05 にフォーカス。折り返しは「電話」", () => {
    renderSheet();

    const dialog = screen.getByRole("dialog", { name: "管理会社につなぐ" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("data-id")).toBe("S-04.E-01");
    expect(document.activeElement).toBe(screen.getByLabelText("氏名必須"));
    expect(screen.getByLabelText("氏名必須").getAttribute("autocomplete")).toBe(
      "name",
    );
    expect((screen.getByLabelText("電話") as HTMLInputElement).checked).toBe(
      true,
    );
    expect(
      Array.from(document.querySelectorAll("[data-id]")).map((el) =>
        el.getAttribute("data-id"),
      ),
    ).toEqual([
      "S-04.E-01",
      "S-04.E-02",
      "S-04.E-03",
      "S-04.E-04",
      "S-04.E-05",
      "S-04.E-07",
      "S-04.E-08",
      "S-04.E-09",
      "S-04.E-11",
      "S-04.E-14",
      "S-04.E-17",
      "S-04.E-18",
    ]);
  });

  it("画面内の確認: 氏名が空・電話とメールが空なら送らずに E-06 と E-13 を出し、項目に aria-invalid", async () => {
    const submit = vi.fn<Submit>();
    renderSheet(submit);

    await send();

    expect(submit).not.toHaveBeenCalled();
    expect(byId("S-04.E-06")?.textContent).toBe("氏名を入力してください");
    expect(byId("S-04.E-13")?.textContent).toBe(
      "電話番号かメールアドレスのどちらかを入力してください",
    );
    expect(screen.getByLabelText("氏名必須").getAttribute("aria-invalid")).toBe(
      "true",
    );
    expect(byId("S-04.E-10")).toBeNull();
    expect(byId("S-04.E-12")).toBeNull();
  });

  it("API-07 の E-VALIDATION（全 fields）: E-06・E-19・E-10・E-12・E-13・E-15 を各項目の直下に出す", async () => {
    renderSheet(async () => ({
      ok: false,
      error: {
        code: "E-VALIDATION",
        message: "x",
        fields: {
          name: "氏名は 50 文字以内で入力してください",
          dept: "部署は 50 文字以内で入力してください",
          tel: "電話番号は数字とハイフンで入力してください（例: 03-1234-5678）",
          email: "メールアドレスの形式が正しくありません",
          either: "電話番号かメールアドレスのどちらかを入力してください",
          callback: "折り返しの方法を選んでください",
        },
      },
    }));
    fill({
      name: "山本 彩",
      dept: "総務部",
      tel: "090-1234-5678",
      email: "y@example.com",
    });

    await send();

    expect(byId("S-04.E-05")?.nextElementSibling).toBe(byId("S-04.E-06"));
    expect(byId("S-04.E-07")?.nextElementSibling).toBe(byId("S-04.E-19"));
    expect(byId("S-04.E-09")?.nextElementSibling).toBe(byId("S-04.E-10"));
    expect(byId("S-04.E-11")?.nextElementSibling).toBe(byId("S-04.E-12"));
    expect(byId("S-04.E-13")?.textContent).toBe(
      "電話番号かメールアドレスのどちらかを入力してください",
    );
    expect(byId("S-04.E-15")?.textContent).toBe(
      "折り返しの方法を選んでください",
    );
    expect(byId("S-04.E-16")).toBeNull();
  });

  it("API-07 の E-CONFLICT: E-16「送信できませんでした…」を出し、入力は残す", async () => {
    renderSheet(async () => ({
      ok: false,
      error: { code: "E-CONFLICT", message: "x" },
    }));
    fill({ name: "山本 彩", tel: "090-1234-5678" });

    await send();

    expect(byId("S-04.E-16")?.textContent).toBe(
      "送信できませんでした。入力した内容はそのままです。通信状況を確かめて、もう一度送ってください。",
    );
    expect((screen.getByLabelText("氏名必須") as HTMLInputElement).value).toBe(
      "山本 彩",
    );
  });

  it("通信エラー（呼び出しが失敗）も E-16", async () => {
    renderSheet(
      vi.fn<Submit>().mockRejectedValue(new TypeError("fetch failed")),
    );
    fill({ name: "山本 彩", tel: "090-1234-5678" });

    await send();

    expect(byId("S-04.E-16")).not.toBeNull();
  });

  it("送信中: E-18 が「送っています」で押せない", async () => {
    renderSheet(() => new Promise(() => {}));
    fill({ name: "山本 彩", tel: "090-1234-5678" });

    await send();

    const sending = screen.getByRole("button", { name: "送っています" });
    expect((sending as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "引き継ぐ" })).toBeNull();
  });

  it("成功: 入力欄の値と折り返しの方法を送り、結果を onDone に渡す", async () => {
    const result = {
      handoffId: "h-1",
      callback: "mail" as const,
      contact: "y@example.com",
    };
    const submit = vi.fn<Submit>(async () => ({ ok: true, data: result }));
    const onDone = vi.fn();
    renderSheet(submit, { onDone });
    fill({ name: "山本 彩", dept: "総務部", email: "y@example.com" });
    fireEvent.click(screen.getByLabelText("メール"));

    await send();

    expect(submit).toHaveBeenCalledWith({
      name: "山本 彩",
      dept: "総務部",
      tel: "",
      email: "y@example.com",
      callback: "mail",
    });
    expect(onDone).toHaveBeenCalledWith(result);
  });

  it("E-17「やめる」・E-03「閉じる」・背景・Esc はどれも onClose を呼ぶ", () => {
    const onClose = vi.fn();
    renderSheet(vi.fn(), { onClose });

    fireEvent.click(screen.getByRole("button", { name: "やめる" }));
    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    fireEvent.click(document.querySelector(".scrim") as HTMLElement);
    fireEvent.keyDown(document, { key: "Escape" });

    expect(onClose).toHaveBeenCalledTimes(4);
  });
});
