import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { NoticeBanner } from "@/components/NoticeBanner";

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
