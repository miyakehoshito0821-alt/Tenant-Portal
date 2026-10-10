import { z } from "zod";

import { MESSAGES, type ActionResult } from "@/domain/errors";
import { buildHandoffNotice } from "@/domain/mail/handoff-notice";
import { sendMail, type MailTransport } from "@/domain/mail/sender";
import {
  createHandoffInDb,
  findHandoffByConversation,
  findHandoffById,
  type HandoffSummary,
} from "@/domain/repositories/handoffs";
import { findPropertyById } from "@/domain/repositories/properties";
import {
  countHandoffTargets,
  findConversation,
  findFirstQuestionBody,
} from "@/domain/repositories/questions";
import { findTenantById } from "@/domain/repositories/tenants";
import { listActiveInquiryEmails } from "@/domain/repositories/users";
import { newRequestId } from "@/domain/request-id";
import { parseHandoffInput } from "@/domain/schemas/handoff";

import { recordError } from "./error-events";
import { getTenantEntry } from "./tenant-entry";

// API-07 引き継ぎ（F-05、ADR-003、ADR-005）。同じやりとりの 2 回目は、記録もメールもせずに 1 回目の結果を返す

type Env = Record<string, string | undefined>;

// 時計・メールの送信口・環境変数はテストで差し替える（検証設計書 前提環境）
type Deps = { now: Date; mail?: MailTransport; env?: Env };

export type HandoffResult = {
  handoffId: string;
  callback: "tel" | "mail";
  // 折り返し先の電話番号かメールアドレス（S-02.E-19）
  contact: string;
};

function toResult(handoff: HandoffSummary): HandoffResult {
  return {
    handoffId: handoff.id,
    callback: handoff.callback,
    contact:
      (handoff.callback === "tel"
        ? handoff.contactTel
        : handoff.contactEmail) ?? "",
  };
}

export async function createHandoff(
  input: {
    token: string | undefined;
    conversationId: unknown;
    form: Record<string, unknown>;
  },
  deps: Deps,
): Promise<ActionResult<HandoffResult>> {
  const requestId = newRequestId();
  const sendError = MESSAGES["S-04.E-16"];
  const fail = (
    code: "E-NOT-FOUND" | "E-FORBIDDEN" | "E-CONFLICT" | "E-INTERNAL",
  ): ActionResult<never> => ({
    ok: false,
    error: { code, message: sendError },
  });

  // 手順 1
  const entry = await getTenantEntry(input.token, { now: deps.now });
  if (!entry.ok) return fail("E-INTERNAL");
  if (entry.data.status !== "active") {
    const reason = entry.data.status;
    return {
      ok: false,
      error: {
        code: "E-UNAUTHENTICATED",
        message: MESSAGES[reason === "expired" ? "S-01.E-04" : "S-01.E-05"],
        details: { reason },
      },
    };
  }
  const { tenant, property } = entry.data;

  // 手順 2
  const parsed = parseHandoffInput(input.form);
  if (!parsed.ok) {
    return {
      ok: false,
      error: {
        code: "E-VALIDATION",
        message: Object.values(parsed.fields)[0] ?? sendError,
        fields: parsed.fields,
      },
    };
  }
  // やりとり ID が UUID の形でなければ E-NOT-FOUND（共通の入力規則）
  const conversationId = z.uuid().safeParse(input.conversationId);
  if (!conversationId.success) return fail("E-NOT-FOUND");

  let handoff: HandoffSummary;
  try {
    // 手順 3
    const conversation = await findConversation(conversationId.data);
    if (!conversation) return fail("E-NOT-FOUND");
    if (conversation.kind !== "tenant" || conversation.tenantId !== tenant.id) {
      return fail("E-FORBIDDEN");
    }

    // 手順 4
    const existing = await findHandoffByConversation(conversation.id);
    if (existing) return { ok: true, data: toResult(existing) };

    // 手順 5
    if ((await countHandoffTargets(conversation.id)) === 0) {
      return fail("E-CONFLICT");
    }

    // 手順 6
    const created = await createHandoffInDb({
      conversationId: conversation.id,
      tenantId: tenant.id,
      propertyId: conversation.propertyId,
      ...parsed.data,
      now: deps.now,
    });
    const stored = await findHandoffById(created.handoffId);
    if (!stored) throw new Error("記録した引き継ぎを読めませんでした");
    handoff = stored;
    // 同時に送られて、ほかの送信が先に記録していたら、メールはそちらが送る
    if (!created.created) return { ok: true, data: toResult(handoff) };
  } catch (error) {
    // 連絡先と質問の文はログと T-15 に出さない（TC-66。summarizeError は種類と DB の文だけを残す）
    await recordError({
      requestId,
      operation: "API-07",
      code: "E-INTERNAL",
      error,
    });
    return fail("E-INTERNAL");
  }

  // 手順 7・8。メールの失敗では引き継ぎを成功のままにし、ログと T-15 に残す（Q8）
  await notifyInquiryStaff(
    {
      handoff,
      conversationId: conversationId.data,
      propertyId: property.id,
      tenantId: tenant.id,
    },
    { ...deps, requestId },
  );

  // 手順 9
  return { ok: true, data: toResult(handoff) };
}

async function notifyInquiryStaff(
  input: {
    handoff: HandoffSummary;
    conversationId: string;
    propertyId: string;
    tenantId: string;
  },
  deps: Deps & { requestId: string },
): Promise<void> {
  const env = deps.env ?? process.env;
  try {
    const baseUrl = z.url().safeParse(env.APP_BASE_URL?.trim());
    if (!baseUrl.success) throw new Error("APP_BASE_URL が未設定です");
    const [recipients, property, tenant, firstQuestion] = await Promise.all([
      listActiveInquiryEmails(),
      findPropertyById(input.propertyId),
      findTenantById(input.tenantId),
      findFirstQuestionBody(input.conversationId),
    ]);
    if (!property || !tenant || firstQuestion === null) {
      throw new Error("通知に載せる物件・テナント・質問を読めませんでした");
    }
    const notice = buildHandoffNotice({
      propertyName: property.name,
      tenantName: tenant.name,
      handedOffAt: deps.now,
      firstQuestion,
      callback: input.handoff.callback,
      detailUrl: new URL(
        `/staff/handoffs/${input.handoff.id}`,
        baseUrl.data,
      ).toString(),
    });
    const result = await sendMail(
      {
        to: recipients,
        subject: notice.subject,
        text: notice.text,
        idempotencyKeyBase: input.handoff.id,
      },
      { transport: deps.mail, env },
    );
    if (!result.ok) {
      // 宛先のアドレスは残さず、件数と送信口の返した種類だけ
      throw new Error(
        `${result.failures.length} 通を送れませんでした: ${[
          ...new Set(result.failures.map((f) => f.detail)),
        ].join(", ")}`,
      );
    }
  } catch (error) {
    await recordError({
      requestId: deps.requestId,
      operation: "API-07",
      code: "E-MAIL-FAILED",
      error,
    });
  }
}
