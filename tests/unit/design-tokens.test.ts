import { readFileSync } from "node:fs";

import { expect, it } from "vitest";

// 画面設計書 §3「実装への転記」: @theme の値と変数名はモックからそのまま写す。
// globals.css は Prettier で整形されるので、文字列ではなく宣言を取り出して比べる
function themeDeclarations(css: string): string[] {
  const block = /@theme\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
  return block
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split(";")
    .map((d) => d.replace(/\s+/g, " ").trim().toLowerCase())
    .filter((d) => d.startsWith("--"));
}

it("globals.css の @theme はモック（mock-agreed）の @theme と同じ変数名・値", () => {
  const mock = readFileSync("docs/design/mocks/screens.html", "utf8");
  const globals = readFileSync("src/app/globals.css", "utf8");

  const expected = themeDeclarations(mock);
  expect(expected).toContain("--color-*: initial");
  expect(expected).toContain("--text-*: initial");
  expect(themeDeclarations(globals)).toEqual(expected);
});
