// API-16 の CSV の 1 行（API・IPO 契約書 API-16 の手順 3）。各値はダブルクォートで囲み、中のダブルクォートは 2 つにし、行末は CRLF。
// 表計算ソフトが数式として読む文字（全角を含む）で始まる値は、先頭に ' を付けて文字として扱わせる
// （CSV インジェクション。https://community.owasp.org/attacks/CSV_Injection で確かめた）
const FORMULA_START = /^[=+\-@\t\r\n＝＋－＠]/;

function cell(value: string): string {
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function csvLine(values: string[]): string {
  return `${values.map(cell).join(",")}\r\n`;
}
