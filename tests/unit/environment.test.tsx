import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

// 単体テストの設定（jsdom・React Testing Library）が動くことだけを確かめる
it("jsdom の上で React のコンポーネントを描画できる", () => {
  render(<p>テナントポータル</p>);
  expect(screen.getByText("テナントポータル").tagName).toBe("P");
});
