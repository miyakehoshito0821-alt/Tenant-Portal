import { z } from "zod";

import {
  callStructured,
  type LlmFailure,
  type LlmTransport,
} from "@/domain/llm/client";

// ANS-03 ページの読み取り（F-10、D-2・D-12）。ページの画像と PDF の文字から、本文テキストと言い換え・キーワードを作る

export type PageReading = { text: string; queries: string[] };

export type ReadPageResult =
  | { ok: true; reading: PageReading }
  | { ok: false; failure: LlmFailure; detail: string };

// 呼び出しの失敗・検証の失敗・refusal・打ち切りのとき、そのページだけ 3 回まで（D-12）
const ATTEMPTS = 3;
// 1 回 90 秒（API・IPO 契約 §外部呼び出し）。3 回で関数の上限 300 秒の内側
const TIMEOUT_MS = 90_000;

// 本文は空にしない。API-32 の手順 4 は、本文が空でないページを読み取りの済んだページとして数える
const readingSchema = z.object({
  text: z.string().trim().min(1),
  queries: z.array(z.string().trim().min(1)).max(20),
});

const SYSTEM = `あなたは、ビル管理会社がテナント向けに用意した館内マニュアルを、1 ページずつ文字に起こす係です。答えは JSON で返します。

- text には、そのページに書いてあることだけを書き起こす。見出し・本文・注記・表の中身を、読む順に書く。
- 図・表・写真の中の文字も本文に含める。図や写真は、何を示しているかを一文で添える。
- 書いていないことを補わない。推測や一般的な知識を足さない。
- PDF の文字を渡したときは、書き起こしの確かめに使う。画像と食い違うときは画像に従う。
- 何も書かれていないページは、text を「（空白のページ）」にする。
- queries には、このページの内容についてテナントが質問するときに使いそうな言い方（日本語の言い換え・キーワード）を 20 個まで挙げる。`;

export async function readPage(
  input: {
    image: Uint8Array;
    pdfText: string;
    bookName: string;
    page: number;
  },
  transport?: LlmTransport,
): Promise<ReadPageResult> {
  let last: Extract<ReadPageResult, { ok: false }> | undefined;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const result = await callStructured(
      {
        schema: readingSchema,
        system: SYSTEM,
        // 画像を先に、指示をあとに置く（https://platform.claude.com/docs/en/build-with-claude/vision）
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "base64",
                  media_type: "image/webp",
                  data: Buffer.from(input.image).toString("base64"),
                },
              },
              { type: "text", text: userText(input) },
            ],
          },
        ],
        effort: "medium",
        timeoutMs: TIMEOUT_MS,
      },
      transport,
    );
    if (result.ok) return { ok: true, reading: result.data };
    last = { ok: false, failure: result.failure, detail: result.detail };
  }
  return last!;
}

function userText(input: {
  pdfText: string;
  bookName: string;
  page: number;
}): string {
  const pdf = input.pdfText.trim();
  return `冊名: ${input.bookName}\nページ: ${input.page}\n\n## PDF の文字\n${pdf === "" ? "（なし）" : pdf}`;
}
