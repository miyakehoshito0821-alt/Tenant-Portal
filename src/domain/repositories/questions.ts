import { z } from "zod";

import { db } from "./db";

// T-11 conversations と T-12 questions

export type Conversation = {
  id: string;
  kind: "tenant" | "trial";
  propertyId: string;
  tenantId: string | null;
  userId: string | null;
};

export async function findConversation(
  id: string,
): Promise<Conversation | null> {
  const { data, error } = await db()
    .from("conversations")
    .select("id, kind, property_id, tenant_id, user_id")
    .eq("id", id)
    .maybeSingle<{
      id: string;
      kind: "tenant" | "trial";
      property_id: string;
      tenant_id: string | null;
      user_id: string | null;
    }>();
  if (error) {
    throw new Error(`conversations を読めませんでした: ${error.message}`);
  }
  return data
    ? {
        id: data.id,
        kind: data.kind,
        propertyId: data.property_id,
        tenantId: data.tenant_id,
        userId: data.user_id,
      }
    : null;
}

// API-03 の手順 3。テナントの最初の質問でやりとりを作る（property_id はテナントの物件）
export async function insertTenantConversation(input: {
  propertyId: string;
  tenantId: string;
  now: Date;
}): Promise<string> {
  const at = input.now.toISOString();
  const { data, error } = await db()
    .from("conversations")
    .insert({
      kind: "tenant",
      property_id: input.propertyId,
      tenant_id: input.tenantId,
      created_at: at,
      last_question_at: at,
    })
    .select("id")
    .single<{ id: string }>();
  if (error) {
    throw new Error(`conversations に書けませんでした: ${error.message}`);
  }
  return data.id;
}

// API-04 の手順 4。試し質問の最初の質問でやりとりを作る（質問した主体は職員）
export async function insertTrialConversation(input: {
  propertyId: string;
  userId: string;
  now: Date;
}): Promise<string> {
  const at = input.now.toISOString();
  const { data, error } = await db()
    .from("conversations")
    .insert({
      kind: "trial",
      property_id: input.propertyId,
      user_id: input.userId,
      created_at: at,
      last_question_at: at,
    })
    .select("id")
    .single<{ id: string }>();
  if (error) {
    throw new Error(`conversations に書けませんでした: ${error.message}`);
  }
  return data.id;
}

export type PastQuestion = { seq: number; body: string; answer: string | null };

const pastQuestionsSchema = z.array(
  z.object({
    seq: z.number().int(),
    body: z.string(),
    answer: z.string().nullable(),
  }),
);

// API-03 の手順 4。同じやりとりの直近の質問を seq の降順に読む（D-11）
export async function listRecentQuestions(
  conversationId: string,
  limit: number,
): Promise<PastQuestion[]> {
  const { data, error } = await db()
    .from("questions")
    .select("seq, body, answer")
    .eq("conversation_id", conversationId)
    .order("seq", { ascending: false })
    .limit(limit);
  if (error) {
    throw new Error(`questions を読めませんでした: ${error.message}`);
  }
  return pastQuestionsSchema.parse(data);
}

export type StoredSource = {
  bookId: string;
  bookName: string;
  versionId: string;
  page: number;
};

// ANS-10。1 質問 1 件で記録し、やりとりの last_question_at を今にする（R-02-6）
export async function insertQuestion(input: {
  conversationId: string;
  seq: number;
  body: string;
  result: "answered" | "no_evidence" | "refused" | "timeout" | "failed";
  answer: string | null;
  sources: StoredSource[];
  elapsedMs: number;
  now: Date;
}): Promise<string> {
  const at = input.now.toISOString();
  const { data, error } = await db()
    .from("questions")
    .insert({
      conversation_id: input.conversationId,
      seq: input.seq,
      body: input.body,
      result: input.result,
      answer: input.answer,
      // T-12.sources は根拠の写し（Q13）
      sources: input.sources.map((s) => ({
        book_id: s.bookId,
        book_name: s.bookName,
        version_id: s.versionId,
        page: s.page,
      })),
      elapsed_ms: input.elapsedMs,
      created_at: at,
    })
    .select("id")
    .single<{ id: string }>();
  if (error) {
    throw new Error(`questions に書けませんでした: ${error.message}`);
  }
  const touched = await db()
    .from("conversations")
    .update({ last_question_at: at })
    .eq("id", input.conversationId);
  if (touched.error) {
    throw new Error(
      `conversations を更新できませんでした: ${touched.error.message}`,
    );
  }
  return data.id;
}

export type QuestionOwner = {
  result: "answered" | "no_evidence" | "refused" | "timeout" | "failed";
  conversation: { kind: "tenant" | "trial"; tenantId: string | null };
};

// API-06 の手順 2。T-12 と、その T-11 の種類・テナントを読む。無ければ null
export async function findQuestionOwner(
  id: string,
): Promise<QuestionOwner | null> {
  const { data, error } = await db()
    .from("questions")
    .select("id, result, conversations!inner(kind, tenant_id)")
    .eq("id", id)
    .maybeSingle<{
      id: string;
      result: QuestionOwner["result"];
      conversations: { kind: "tenant" | "trial"; tenant_id: string | null };
    }>();
  if (error) {
    throw new Error(`questions を読めませんでした: ${error.message}`);
  }
  return data
    ? {
        result: data.result,
        conversation: {
          kind: data.conversations.kind,
          tenantId: data.conversations.tenant_id,
        },
      }
    : null;
}

// API-06 の手順 4。印がまだ無いときだけ今を書く（2 回目は何も変えない）
export async function markQuestionUnresolved(
  id: string,
  now: Date,
): Promise<void> {
  const { error } = await db()
    .from("questions")
    .update({ unresolved_at: now.toISOString() })
    .eq("id", id)
    .is("unresolved_at", null);
  if (error) {
    throw new Error(`questions を更新できませんでした: ${error.message}`);
  }
}

// API-07 の手順 5。引き継げる質問（根拠なし・断り・解決しなかった）の数（R-05-1）
export async function countHandoffTargets(
  conversationId: string,
): Promise<number> {
  const { count, error } = await db()
    .from("questions")
    .select("id", { count: "exact", head: true })
    .eq("conversation_id", conversationId)
    .or("result.in.(no_evidence,refused),unresolved_at.not.is.null");
  if (error) {
    throw new Error(`questions を読めませんでした: ${error.message}`);
  }
  return count ?? 0;
}

// S-15.E-06 の「最初の質問」
export async function findFirstQuestionBody(
  conversationId: string,
): Promise<string | null> {
  const { data, error } = await db()
    .from("questions")
    .select("body")
    .eq("conversation_id", conversationId)
    .order("seq", { ascending: true })
    .limit(1)
    .maybeSingle<{ body: string }>();
  if (error) {
    throw new Error(`questions を読めませんでした: ${error.message}`);
  }
  return data?.body ?? null;
}

// API-13 の手順 3。やりとりごとの最初の質問（seq = 1）の文
export async function findFirstQuestionBodies(
  conversationIds: string[],
): Promise<Map<string, string>> {
  if (conversationIds.length === 0) return new Map();
  const { data, error } = await db()
    .from("questions")
    .select("conversation_id, body")
    .in("conversation_id", conversationIds)
    .eq("seq", 1);
  if (error) {
    throw new Error(`questions を読めませんでした: ${error.message}`);
  }
  return new Map(
    z
      .array(z.object({ conversation_id: z.string(), body: z.string() }))
      .parse(data)
      .map((row) => [row.conversation_id, row.body]),
  );
}

export type HandedOffQuestion = {
  body: string;
  result: "answered" | "no_evidence" | "refused" | "timeout" | "failed";
  answer: string | null;
  sources: { bookName: string; versionId: string; page: number }[];
  unresolved: boolean;
};

// API-14 の手順 3。引き継いだ時点（その時刻）までの質問を seq 順に（データモデル Q12）
export async function listQuestionsUntil(
  conversationId: string,
  until: Date,
): Promise<HandedOffQuestion[]> {
  const { data, error } = await db()
    .from("questions")
    .select("body, result, answer, sources, unresolved_at")
    .eq("conversation_id", conversationId)
    .lte("created_at", until.toISOString())
    .order("seq", { ascending: true });
  if (error) {
    throw new Error(`questions を読めませんでした: ${error.message}`);
  }
  return z
    .array(
      z.object({
        body: z.string(),
        result: z.enum([
          "answered",
          "no_evidence",
          "refused",
          "timeout",
          "failed",
        ]),
        answer: z.string().nullable(),
        // T-12.sources は根拠の写し（Q13）
        sources: z.array(
          z.object({
            book_name: z.string(),
            version_id: z.string(),
            page: z.number().int(),
          }),
        ),
        unresolved_at: z.string().nullable(),
      }),
    )
    .parse(data)
    .map((row) => ({
      body: row.body,
      result: row.result,
      answer: row.answer,
      sources: row.sources.map((s) => ({
        bookName: s.book_name,
        versionId: s.version_id,
        page: s.page,
      })),
      unresolved: row.unresolved_at !== null,
    }));
}

export type UnansweredKind = "no_evidence" | "unresolved" | "handed_off";

export type UnansweredRow = {
  id: string;
  createdAt: Date;
  propertyName: string;
  tenantName: string;
  body: string;
  result: "answered" | "no_evidence" | "refused" | "timeout" | "failed";
  answer: string | null;
  sources: { bookName: string; page: number }[];
  unresolved: boolean;
  handoffId: string | null;
};

// 種類の条件（API-15 の手順 3）。PostgREST の or の書式
const KIND_FILTERS: Record<UnansweredKind, string> = {
  no_evidence: "result.in.(no_evidence,refused)",
  unresolved: "unresolved_at.not.is.null",
  handed_off: "handoff_id.not.is.null",
};

const unansweredRowSchema = z.object({
  id: z.string(),
  created_at: z.string(),
  body: z.string(),
  result: z.enum(["answered", "no_evidence", "refused", "timeout", "failed"]),
  answer: z.string().nullable(),
  sources: z.array(z.object({ book_name: z.string(), page: z.number() })),
  unresolved_at: z.string().nullable(),
  handoff_id: z.string().nullable(),
  conversations: z.object({
    properties: z.object({ name: z.string() }),
    tenants: z.object({ name: z.string() }).nullable(),
  }),
});

// API-15・API-16 の手順 3。テナントのやりとり（R-07-4）の質問のうち、種類のどれかに当たるものを新しい順に
// [offset, offset + limit) の範囲で読む。期間は [from, until)。kinds が空なら呼ばない
export async function listUnansweredRows(input: {
  kinds: UnansweredKind[];
  propertyId?: string;
  from?: Date;
  until?: Date;
  offset: number;
  limit: number;
}): Promise<UnansweredRow[]> {
  let query = db()
    .from("questions")
    .select(
      "id, created_at, body, result, answer, sources, unresolved_at, handoff_id, conversations!inner(kind, property_id, properties(name), tenants(name))",
    )
    .eq("conversations.kind", "tenant")
    .or(input.kinds.map((kind) => KIND_FILTERS[kind]).join(","));
  if (input.propertyId) {
    query = query.eq("conversations.property_id", input.propertyId);
  }
  if (input.from) query = query.gte("created_at", input.from.toISOString());
  if (input.until) query = query.lt("created_at", input.until.toISOString());
  // 何回かに分けて読んでも順序がずれないよう、日時が同じなら ID で並べる
  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(input.offset, input.offset + input.limit - 1);
  if (error) {
    throw new Error(`questions を読めませんでした: ${error.message}`);
  }
  return z
    .array(unansweredRowSchema)
    .parse(data)
    .map((row) => ({
      id: row.id,
      createdAt: new Date(row.created_at),
      propertyName: row.conversations.properties.name,
      tenantName: row.conversations.tenants?.name ?? "",
      body: row.body,
      result: row.result,
      answer: row.answer,
      sources: row.sources.map((s) => ({
        bookName: s.book_name,
        page: s.page,
      })),
      unresolved: row.unresolved_at !== null,
      handoffId: row.handoff_id,
    }));
}
