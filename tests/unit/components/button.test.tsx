import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Button } from "@/components/Button";

afterEach(cleanup);

// 画面設計書 §3「実装への転記」: .btn-* → <Button variant>、.btn-sm → size="sm"
describe("Button は部品クラスに 1 対 1 で対応する", () => {
  it.each([
    ["primary", "btn-primary"],
    ["secondary", "btn-secondary"],
    ["danger", "btn-danger"],
    ["ghost", "btn-ghost"],
  ] as const)("variant=%s は .%s", (variant, className) => {
    render(<Button variant={variant}>送る</Button>);
    expect(screen.getByRole("button", { name: "送る" }).className).toBe(
      className,
    );
  });

  it('size="sm" は .btn-sm を重ね、className を後ろに足す', () => {
    render(
      <Button variant="secondary" size="sm" className="w-full">
        送る
      </Button>,
    );
    expect(screen.getByRole("button", { name: "送る" }).className).toBe(
      "btn-secondary btn-sm w-full",
    );
  });

  it("既定は type=button（フォームを誤って送らない）", () => {
    render(<Button variant="primary">送る</Button>);
    expect(screen.getByRole("button").getAttribute("type")).toBe("button");
  });
});
