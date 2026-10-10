import Anthropic, { AnthropicError } from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

// 回答生成の方式 §2「共通: LLM の呼び出し」。モデルはすべての呼び出しで同じ（ADR-007）
export const MODEL = "claude-sonnet-5-5";

export type Effort = "low" | "medium" | "high";

// 呼び出し先。本物は Anthropic の SDK、テストは fake.ts の偽物（同じ形）
export type LlmTransport = {
  create(
    body: Anthropic.MessageCreateParamsNonStreaming,
    options: { signal: AbortSignal },
  ): Promise<Anthropic.Message>;
};

// 失敗の種類（§3「失敗と扱い」の 呼び出し失敗 / 検証失敗 / refusal / 打ち切り）
export type LlmFailure = "error" | "invalid" | "refusal" | "timeout";

export type LlmResult<T> =
  { ok: true; data: T } | { ok: false; failure: LlmFailure; detail: string };

export type StructuredCall<S extends z.ZodType> = {
  schema: S;
  system: string;
  messages: Anthropic.MessageParam[];
  effort: Effort;
  // 打ち切りの時間（ANS-05〜ANS-07 は合計 18 秒の残りを渡す。D-14）
  timeoutMs: number;
  maxTokens?: number;
  // API に送る JSON Schema を差し替える。SDK の zodOutputFormat の変換は、API が受け付ける enum・const まで
  // 説明文に移して外すので、API の側でも縛りたい制約があるときに手で書いて渡す。検証は常に schema（Zod）で行う
  jsonSchema?: Record<string, unknown>;
};

const DEFAULT_MAX_TOKENS = 16000;

export async function callStructured<S extends z.ZodType>(
  call: StructuredCall<S>,
  transport: LlmTransport = defaultTransport(),
): Promise<LlmResult<z.infer<S>>> {
  const zodFormat = zodOutputFormat(call.schema);
  const format = call.jsonSchema
    ? { ...zodFormat, schema: call.jsonSchema }
    : zodFormat;
  const signal = AbortSignal.timeout(call.timeoutMs);

  let message: Anthropic.Message;
  try {
    message = await transport.create(
      {
        model: MODEL,
        max_tokens: call.maxTokens ?? DEFAULT_MAX_TOKENS,
        thinking: { type: "adaptive" },
        output_config: { effort: call.effort, format },
        system: call.system,
        messages: call.messages,
      },
      { signal },
    );
  } catch (error) {
    if (signal.aborted) {
      return fail("timeout", `${call.timeoutMs}ms で打ち切りました`);
    }
    return fail("error", describeError(error));
  }

  // refusal と max_tokens のときは出力がスキーマに合わないことがあるので、パースする前に確かめる
  // （https://platform.claude.com/docs/en/build-with-claude/structured-outputs）
  if (message.stop_reason === "refusal") {
    return fail("refusal", `refusal: ${message.stop_details?.category ?? "-"}`);
  }
  if (message.stop_reason === "max_tokens") {
    return fail("invalid", "max_tokens で出力が切れました");
  }

  const text = message.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");
  try {
    // JSON として読み、元の Zod スキーマで検証する（API が受け付けない制約もここで確かめる）
    return { ok: true, data: format.parse(text) };
  } catch (error) {
    if (error instanceof AnthropicError) {
      return fail("invalid", error.message.split("\n")[0]);
    }
    throw error;
  }
}

function fail(failure: LlmFailure, detail: string): LlmResult<never> {
  return { ok: false, failure, detail };
}

// T-15 にも書くので、プロンプトや応答の本文は入れない
function describeError(error: unknown): string {
  if (error instanceof Anthropic.APIError) {
    return `${error.name} ${error.status ?? "-"} ${error.type ?? "-"}`;
  }
  return error instanceof Error ? error.name : "Unknown";
}

const envSchema = z.object({ ANTHROPIC_API_KEY: z.string().trim().min(1) });

let transport: LlmTransport | undefined;

// サーバー側だけで使う。再試行は呼び出し側が決める（回答は再試行しない、ANS-03 は 3 回まで）
function defaultTransport(): LlmTransport {
  if (!transport) {
    const parsed = envSchema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error("ANTHROPIC_API_KEY が未設定です");
    }
    transport = createAnthropicTransport(parsed.data.ANTHROPIC_API_KEY);
  }
  return transport;
}

export function createAnthropicTransport(apiKey: string): LlmTransport {
  const client = new Anthropic({ apiKey, maxRetries: 0 });
  return {
    create: (body, options) => client.messages.create(body, options),
  };
}
