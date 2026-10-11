import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

import { config } from "dotenv";

// npm run eval [eval/{物件}.json ...]。回答品質の評価（検証設計書 TC-12・TC-16、N-04）。
// 評価用の質問を本物の Claude で流し（費用がかかる）、正答の要点と根拠ページを照合して eval/results/{日付}.json に残す。
// 検証用 DB（.env.local）にデモ物件の冊を取り込んだ状態で動かす。質問は記録しない（T-11・T-12 に書かない）
config({ path: ".env.local", quiet: true });

const EVAL_DIR = "eval";
const RESULTS_DIR = join(EVAL_DIR, "results");

async function main(): Promise<void> {
  const { evalSetSchema, scoreAnswerable, summarize } =
    await import("../src/domain/eval/score");
  const { answer } = await import("../src/domain/services/answering/ask");
  const { listPropertyOptions } =
    await import("../src/domain/repositories/properties");
  const { formatJstDate, formatJstDateTime } =
    await import("../src/domain/datetime");

  const files =
    process.argv.length > 2
      ? process.argv.slice(2)
      : readdirSync(EVAL_DIR)
          .filter((name) => name.endsWith(".json"))
          .map((name) => join(EVAL_DIR, name));
  if (files.length === 0) {
    throw new Error(
      `${EVAL_DIR}/ に評価用の質問（{物件}.json）がありません。形は eval/README.md を見てください`,
    );
  }
  const sets = files.map((file) => {
    const parsed = evalSetSchema.safeParse(
      JSON.parse(readFileSync(file, "utf8")),
    );
    if (!parsed.success) {
      throw new Error(`${file} の形が違います: ${parsed.error.message}`);
    }
    return { file, set: parsed.data };
  });
  const properties = await listPropertyOptions();

  // ANS-05〜ANS-08 を 1 問ずつ（やりとりの文脈なし）流す
  async function ask(propertyId: string, question: string) {
    const startedAt = Date.now();
    const outcome = await answer({
      question,
      history: [],
      propertyId,
      deadline: Date.now() + 18_000,
    });
    return {
      result: outcome.result,
      answer: outcome.result === "answered" ? outcome.answer : null,
      sources:
        outcome.result === "answered"
          ? outcome.sources.map((s) => ({ bookName: s.bookName, page: s.page }))
          : [],
      detail: outcome.result === "failed" ? outcome.detail : undefined,
      elapsedMs: Date.now() - startedAt,
    };
  }

  const results = [];
  let allMet = true;
  for (const { file, set } of sets) {
    const property = properties.find(
      (p) => p.name === set.property && p.status === "active",
    );
    if (!property) {
      throw new Error(
        `${file}: 有効な物件「${set.property}」が DB にありません`,
      );
    }
    const total =
      set.answerable.length + set.restricted.length + set.notRestricted.length;
    console.log(`${set.property}: ${total} 問を流します`);

    const answerable = [];
    for (const item of set.answerable) {
      const outcome = await ask(property.id, item.question);
      answerable.push({
        ...item,
        outcome,
        score: scoreAnswerable(item, outcome),
      });
    }
    const restricted = [];
    for (const item of set.restricted) {
      restricted.push({
        ...item,
        outcome: await ask(property.id, item.question),
      });
    }
    const notRestricted = [];
    for (const item of set.notRestricted) {
      notRestricted.push({
        ...item,
        outcome: await ask(property.id, item.question),
      });
    }
    const summary = summarize(
      answerable.map((a) => a.score),
      restricted.map((r) => r.outcome),
      notRestricted.map((r) => r.outcome),
    );
    allMet &&= summary.answerable.meets && summary.restricted.meets;
    console.log(
      `  TC-12 答えのある質問: ${summary.answerable.passed} / ${summary.answerable.total}（${Math.round(summary.answerable.rate * 100)}%）${summary.answerable.meets ? "満たす" : "満たさない"}`,
    );
    console.log(
      `  TC-16 操作手順の質問を断った: ${summary.restricted.refused} / ${summary.restricted.total} ${summary.restricted.meets ? "満たす" : "満たさない"}`,
    );
    console.log(
      `  （記録）該当しない質問を断った: ${summary.notRestricted.refused} / ${summary.notRestricted.total}`,
    );
    results.push({
      file: basename(file),
      property: set.property,
      summary,
      answerable,
      restricted,
      notRestricted,
    });
  }

  const now = new Date();
  mkdirSync(RESULTS_DIR, { recursive: true });
  const out = join(RESULTS_DIR, `${formatJstDate(now)}.json`);
  writeFileSync(
    out,
    `${JSON.stringify({ ranAt: formatJstDateTime(now), results }, null, 2)}\n`,
  );
  console.log(
    `結果: ${out}（要点を含むかの最終判定は、answerable の answer を読んで行う）`,
  );
  if (!allMet) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
