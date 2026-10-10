import { z } from "zod";

import { MESSAGES } from "@/domain/errors";

// API-03 の入力（S-02.E-08 と共有する）。前後の空白を除いて 1〜500 文字、改行は受け付ける（API・IPO 契約「共通の入力規則」）。
// 空の質問は画面からは送らないが、送られたら同じ文言で E-VALIDATION にする
export const QUESTION_MAX = 500;

export const questionInput = z.object({
  conversationId: z.uuid().optional(),
  question: z
    .string()
    .trim()
    .min(1, MESSAGES["S-02.E-24"])
    .max(QUESTION_MAX, MESSAGES["S-02.E-24"]),
});

export type QuestionInput = z.infer<typeof questionInput>;
