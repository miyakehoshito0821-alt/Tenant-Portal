import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Forbidden } from "@/app/staff/_components/Forbidden";
import { StaffNav } from "@/app/staff/_components/StaffNav";
import { NoticeBanner } from "@/components/NoticeBanner";

let pathname = "/staff/handoffs";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

afterEach(cleanup);

describe("TC-78 #15 共通: 計画停止の告知帯 C.E-01", () => {
  it("TC-78 #15 API-29 が 0 件なら C.E-01 を出さない", () => {
    const { container } = render(<NoticeBanner messages={[]} />);

    expect(container.querySelector('[data-id="C.E-01"]')).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("TC-78 #15 API-29 が 1 件なら C.E-01 に「計画停止のお知らせ」と告知文を出す", () => {
    const message =
      "10月18日（土）2:00〜4:00 は、メンテナンスのため利用できません。";

    render(<NoticeBanner messages={[message]} />);

    const banner = screen.getByRole("status");
    expect(banner.getAttribute("data-id")).toBe("C.E-01");
    expect(banner.className).toContain("notice-stop");
    expect(banner.textContent).toContain("計画停止のお知らせ");
    expect(banner.textContent).toContain(message);
  });
});

// TC-78 #15（API-30 の 3 種の権限、権限のない画面）・TC-57 #2: 職員の共通レイアウト C.E-02〜C.E-12
describe("TC-78 #15 共通: 職員の左メニュー C.E-02〜C.E-11", () => {
  const logout = async () => {};
  const inquiry = { name: "佐藤 美咲", isInquiry: true, isMaintainer: false };
  const maintainer = { name: "鈴木 健", isInquiry: false, isMaintainer: true };
  const both = { name: "田中 葵", isInquiry: true, isMaintainer: true };

  function byId(id: string): HTMLElement | null {
    return document.querySelector(`[data-id="${id}"]`);
  }

  beforeEach(() => {
    pathname = "/staff/handoffs";
  });

  it("C.E-02 の中に製品名・職員名・権限、メニュー（aria-label「メニュー」）、ログアウト（C.E-11）をモックの順に出す", () => {
    render(<StaffNav staff={both} logout={logout} />);

    expect(byId("C.E-02")?.tagName).toBe("ASIDE");
    expect(byId("C.E-03")?.textContent).toBe("テナントポータル 管理");
    expect(byId("C.E-04")?.textContent).toBe("田中 葵");
    expect(byId("C.E-05")?.textContent).toBe(
      "問い合わせ担当 ／ マニュアル保守担当",
    );
    expect(screen.getByRole("navigation", { name: "メニュー" })).toBeTruthy();
    const logoutButton = screen.getByRole("button", { name: "ログアウト" });
    expect(logoutButton.getAttribute("data-id")).toBe("C.E-11");
    expect(
      Array.from(document.querySelectorAll("[data-id]")).map((el) =>
        el.getAttribute("data-id"),
      ),
    ).toEqual([
      "C.E-02",
      "C.E-03",
      "C.E-04",
      "C.E-05",
      "C.E-06",
      "C.E-07",
      "C.E-08",
      "C.E-09",
      "C.E-10",
      "C.E-11",
    ]);
  });

  it("TC-57 #2 問い合わせ担当だけ: 見出し「問い合わせ対応」と C.E-06〜C.E-08 だけ。リンク先は S-07・S-09・S-10", () => {
    render(<StaffNav staff={inquiry} logout={logout} />);

    expect(byId("C.E-05")?.textContent).toBe("問い合わせ担当");
    expect(screen.getByText("問い合わせ対応")).toBeTruthy();
    expect(screen.queryByText("マニュアル")).toBeNull();
    expect(byId("C.E-06")?.textContent).toBe("引き継ぎ");
    expect(byId("C.E-06")?.getAttribute("href")).toBe("/staff/handoffs");
    expect(byId("C.E-07")?.textContent).toBe("答えられなかった質問");
    expect(byId("C.E-07")?.getAttribute("href")).toBe("/staff/unanswered");
    expect(byId("C.E-08")?.textContent).toBe("テナント");
    expect(byId("C.E-08")?.getAttribute("href")).toBe("/staff/tenants");
    expect(byId("C.E-09")).toBeNull();
    expect(byId("C.E-10")).toBeNull();
  });

  it("TC-57 #2 保守担当だけ: 見出し「マニュアル」と C.E-09・C.E-10 だけ。リンク先は S-11・S-13", () => {
    pathname = "/staff/properties";
    render(<StaffNav staff={maintainer} logout={logout} />);

    expect(byId("C.E-05")?.textContent).toBe("マニュアル保守担当");
    expect(screen.queryByText("問い合わせ対応")).toBeNull();
    expect(screen.getByText("マニュアル")).toBeTruthy();
    expect(byId("C.E-06")).toBeNull();
    expect(byId("C.E-07")).toBeNull();
    expect(byId("C.E-08")).toBeNull();
    expect(byId("C.E-09")?.textContent).toBe("物件とマニュアル");
    expect(byId("C.E-09")?.getAttribute("href")).toBe("/staff/properties");
    expect(byId("C.E-10")?.textContent).toBe("試し質問");
    expect(byId("C.E-10")?.getAttribute("href")).toBe("/staff/trial");
  });

  it('選択中のメニューに aria-current="page"。S-08（/staff/handoffs/{id}）では「引き継ぎ」、S-12 では「物件とマニュアル」', () => {
    pathname = "/staff/handoffs/7f6c";
    render(<StaffNav staff={both} logout={logout} />);
    expect(byId("C.E-06")?.getAttribute("aria-current")).toBe("page");
    expect(byId("C.E-09")?.getAttribute("aria-current")).toBeNull();
    cleanup();

    pathname = "/staff/properties/3a1b";
    render(<StaffNav staff={both} logout={logout} />);
    expect(byId("C.E-09")?.getAttribute("aria-current")).toBe("page");
    expect(byId("C.E-06")?.getAttribute("aria-current")).toBeNull();
  });
});

describe("TC-78 #15 共通: 権限なしの表示 C.E-12", () => {
  it("問い合わせ担当の画面を保守担当だけの職員が開くと、権限名「問い合わせ担当」と「最初の画面へ」（S-11）", () => {
    render(<Forbidden role="inquiry" home="/staff/properties" />);

    const card = document.querySelector('[data-id="C.E-12"]');
    expect(card).not.toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "このページを開く権限がありません",
    );
    expect(card?.textContent).toContain(
      "この画面は「問い合わせ担当」の権限を持つ職員だけが使えます。権限が必要な場合は、システムの運用担当に依頼してください。",
    );
    expect(
      screen.getByRole("link", { name: "最初の画面へ" }).getAttribute("href"),
    ).toBe("/staff/properties");
  });

  it("保守担当の画面を問い合わせ担当だけの職員が開くと、権限名「マニュアル保守担当」と「最初の画面へ」（S-07）", () => {
    render(<Forbidden role="maintainer" home="/staff/handoffs" />);

    expect(document.querySelector('[data-id="C.E-12"]')?.textContent).toContain(
      "この画面は「マニュアル保守担当」の権限を持つ職員だけが使えます。",
    );
    expect(
      screen.getByRole("link", { name: "最初の画面へ" }).getAttribute("href"),
    ).toBe("/staff/handoffs");
  });
});
