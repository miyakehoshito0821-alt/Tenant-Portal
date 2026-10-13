// @vitest-environment node
import { describe, expect, it } from "vitest";

import { csvLine } from "@/domain/csv";

// API-16 の CSV の 1 行（API・IPO 契約書 API-16 の手順 3、TC-30）
describe("CSV の 1 行", () => {
  it("各値をダブルクォートで囲み、中のダブルクォートは 2 つにし、行末は CRLF", () => {
    expect(csvLine(["日時", 'a"b', "c,d"])).toBe('"日時","a""b","c,d"\r\n');
  });

  it("数式として読まれる文字で始まる値は、先頭に ' を付ける（CSV インジェクション）", () => {
    expect(
      csvLine([
        '=HYPERLINK("https://evil.example","x")',
        "+1",
        "-1",
        "@SUM(A1)",
        "\t=1",
        "\r=1",
        "\n=1",
        "＝1",
        "＋1",
        "－1",
        "＠1",
      ]),
    ).toBe(
      [
        '"\'=HYPERLINK(""https://evil.example"",""x"")"',
        '"\'+1"',
        '"\'-1"',
        '"\'@SUM(A1)"',
        '"\'\t=1"',
        '"\'\r=1"',
        '"\'\n=1"',
        '"\'＝1"',
        '"\'＋1"',
        '"\'－1"',
        '"\'＠1"',
      ].join(",") + "\r\n",
    );
  });

  it("途中に記号があるだけの値と、空の値はそのまま", () => {
    expect(csvLine(["空調 = 延長", "2026-10-13 09:00", ""])).toBe(
      '"空調 = 延長","2026-10-13 09:00",""\r\n',
    );
  });
});
