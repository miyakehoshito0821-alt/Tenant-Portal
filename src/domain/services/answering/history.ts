import type { HistoryTurn } from "./judge";

// 前のやりとりの切り出し（D-11）。同じやりとりの直近 5 往復の「質問と回答の本文」だけを古い順に渡す。
// 根拠ページの本文は渡さない（入力を膨らませないため）
const TURNS = 5;

export function recentHistory(
  questions: { seq: number; body: string; answer: string | null }[],
): HistoryTurn[] {
  return [...questions]
    .sort((a, b) => a.seq - b.seq)
    .slice(-TURNS)
    .map((q) => ({ question: q.body, answer: q.answer }));
}
