// Shared AI chat completions fetch.
// Default app chain: Groq → xAI → Gemini.
// ATIS can explicitly restrict the chain to Groq → Gemini without changing
// the behavior of the rest of the application.
// TTS (audio) is NOT handled here — see tts-verse function.

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const XAI_URL = "https://api.x.ai/v1/chat/completions";
const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

export type AiProviderName = "groq" | "xai" | "gemini";

function isTransientStatus(status: number): boolean {
  return status === 408 || status === 409 || status === 425 || status === 429 || status >= 500;
}

function shouldTryFallback(status: number): boolean {
  // Invalid/retired models, auth/quota errors and transient provider failures
  // should never prevent the next configured provider from being attempted.
  return status === 400 || status === 401 || status === 402 || status === 403 || isTransientStatus(status);
}

function retryDelayMs(attempt: number) {
  return Math.min(750, 180 * (attempt + 1));
}

async function wait(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function toGroqModel(model: string): string {
  const m = String(model || "").toLowerCase();
  if (m.startsWith("groq/")) return m.slice("groq/".length);

  // Groq shut down Llama 3.1/3.3 for Free/Developer on 2026-08-16.
  // Use their documented production replacements so ATIS does not depend on
  // an enterprise-only compatibility path.
  if (m === "llama-3.3-70b-versatile") return "openai/gpt-oss-120b";
  if (m === "llama-3.1-8b-instant") return "openai/gpt-oss-20b";
  if (m.startsWith("openai/gpt-oss-") || m.startsWith("qwen/qwen3.6-")) return m;
  if (m.startsWith("mixtral-") || m.startsWith("gemma") || m.startsWith("deepseek-") || m.startsWith("qwen/")) return m;
  return "openai/gpt-oss-120b";
}

function toGrokModel(model: string): string {
  const m = String(model || "").toLowerCase();
  if (m.startsWith("x-ai/") || m.startsWith("grok")) {
    return m.startsWith("x-ai/") ? m.slice("x-ai/".length) : m;
  }
  if (m.includes("pro") || m.includes("gpt-5.5") || m.includes("gpt-5.4") || m.includes("gpt-5.2") || m.includes("o1") || m.includes("thinking")) {
    return "grok-4-fast-reasoning";
  }
  return "grok-4-fast-non-reasoning";
}

function toGeminiModel(model: string): string {
  const raw = String(model || "").toLowerCase();
  const m = raw.startsWith("google/") ? raw.slice("google/".length) : raw;
  if (m.startsWith("gemini-3.6-flash") || m.startsWith("gemini-3.5-flash") || m.startsWith("gemini-3.5-flash-lite")) return m;
  return "gemini-3.6-flash";
}

// Timeout por tentativa: provedor que trava sem responder (nem headers)
// aborta e o fallback entra. Sem isso, um provedor pendurado segura a
// requisição inteira (ExegettAI travado >120s em 25/12/2026).
// Em stream, o relógio para quando os headers chegam; sem stream, vale
// até o corpo inteiro chegar.
async function fetchWithTimeout(url: string, init: RequestInit, stream: boolean): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), stream ? 45_000 : 90_000);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (stream) clearTimeout(timer);
    return res;
  } catch (e) {
    clearTimeout(timer);
    throw e;
  }
}

async function tryGemini(body: Record<string, unknown>, key: string): Promise<Response> {
  // Gemini 3.x deprecates sampling parameters used by older chat callers and
  // does not use Groq GPT-OSS reasoning controls. Strip provider-specific
  // fields before falling back so Groq tuning cannot break Gemini.
  const {
    temperature: _temperature,
    top_p: _topP,
    top_k: _topK,
    reasoning_effort: _reasoningEffort,
    reasoning_format: _reasoningFormat,
    ...rest
  } = body as Record<string, unknown>;
  const geminiBody = { ...rest, model: toGeminiModel(String(body.model ?? "gemini-3.6-flash")) };
  return await fetchWithTimeout(GEMINI_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(geminiBody),
  }, body.stream === true);
}

async function tryGroq(body: Record<string, unknown>, key: string): Promise<Response> {
  const mappedModel = toGroqModel(String(body.model ?? ""));
  const { max_tokens: legacyMaxTokens, ...rest } = body as Record<string, unknown>;
  const groqBody = {
    ...rest,
    model: mappedModel,
    ...(legacyMaxTokens != null && rest.max_completion_tokens == null
      ? { max_completion_tokens: legacyMaxTokens }
      : {}),
  };
  return await fetchWithTimeout(GROQ_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(groqBody),
  }, body.stream === true);
}

async function tryXai(body: Record<string, unknown>, key: string): Promise<Response> {
  const { reasoning_effort: _re, reasoning_format: _rf, ...rest } = body as Record<string, unknown>;
  const grokBody = { ...rest, model: toGrokModel(String(body.model ?? "grok-4-fast-non-reasoning")) };
  return await fetchWithTimeout(XAI_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(grokBody),
  }, body.stream === true);
}

export async function aiChatFetchWithProviders(
  body: Record<string, unknown>,
  providerOrder: AiProviderName[] = ["groq", "xai", "gemini"],
): Promise<Response> {
  const GROQ_API_KEY = Deno.env.get("GROQ_API_KEY");
  const XAI_API_KEY = Deno.env.get("XAI_API_KEY");
  const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");

  const available: Record<AiProviderName, (() => Promise<Response>) | null> = {
    groq: GROQ_API_KEY ? () => tryGroq(body, GROQ_API_KEY) : null,
    xai: XAI_API_KEY ? () => tryXai(body, XAI_API_KEY) : null,
    gemini: GEMINI_API_KEY ? () => tryGemini(body, GEMINI_API_KEY) : null,
  };

  const labels: Record<AiProviderName, string> = { groq: "Groq", xai: "xAI", gemini: "Gemini" };
  const modelFor = (name: AiProviderName) => {
    const requested = String(body.model ?? "");
    if (name === "groq") return toGroqModel(requested);
    if (name === "xai") return toGrokModel(requested);
    return toGeminiModel(requested);
  };
  const uniqueOrder = [...new Set(providerOrder)].filter((name): name is AiProviderName => name in available);
  const providers = uniqueOrder
    .map((name) => ({ name, run: available[name] }))
    .filter((provider): provider is { name: AiProviderName; run: () => Promise<Response> } => typeof provider.run === "function");

  type Attempt = {
    provider: AiProviderName;
    model: string;
    attempt: number;
    status: number | "throw";
    ms: number;
    retry_after?: string;
    remaining_tokens?: string;
    reset_tokens?: string;
    remaining_requests?: string;
    detail?: string;
  };
  const attempts: Attempt[] = [];
  const compactDiagnostics = () => attempts.map((item) => [
    `${item.provider}/${item.model}`,
    `a${item.attempt}`,
    String(item.status),
    item.remaining_tokens ? `tok=${item.remaining_tokens}` : null,
    item.reset_tokens ? `tokreset=${item.reset_tokens}` : null,
    item.remaining_requests ? `req=${item.remaining_requests}` : null,
    item.retry_after ? `retry=${item.retry_after}` : null,
    item.detail ? `msg=${item.detail}` : null,
  ].filter(Boolean).join(':')).join('|').slice(0, 1400);

  let lastRes: Response | null = null;
  for (let i = 0; i < providers.length; i++) {
    const provider = providers[i];
    const maxAttempts = 2;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const startedAt = Date.now();
      try {
        const res = await provider.run();
        if (res.ok) {
          const providerModel = modelFor(provider.name);
          let finishReason = "";
          if (body.stream !== true) {
            const successBody = await res.clone().json().catch(() => null) as any;
            finishReason = String(successBody?.choices?.[0]?.finish_reason ?? "").trim().toLowerCase();
          }

          // A provider can return HTTP 200 while the model stopped because the
          // completion budget ended. Never deliver that partial answer. Try the
          // next configured provider instead; if every provider truncates,
          // surface a controlled failure rather than broken WhatsApp text.
          if (finishReason === "length" || finishReason === "max_tokens") {
            attempts.push({
              provider: provider.name,
              model: providerModel,
              attempt: attempt + 1,
              status: 200,
              ms: Date.now() - startedAt,
              remaining_tokens: res.headers.get('x-ratelimit-remaining-tokens') ?? undefined,
              reset_tokens: res.headers.get('x-ratelimit-reset-tokens') ?? undefined,
              remaining_requests: res.headers.get('x-ratelimit-remaining-requests') ?? undefined,
              detail: `finish_reason=${finishReason}`,
            });
            const headers = new Headers(res.headers);
            headers.set('Content-Type', 'application/json');
            headers.set('x-atis-ai-diagnostic', compactDiagnostics());
            headers.set('x-atis-ai-provider', provider.name);
            headers.set('x-atis-ai-model', providerModel);
            headers.set('x-atis-ai-finish-reason', finishReason);
            const truncatedResponse = new Response(JSON.stringify({ error: 'AI_TRUNCATED_RESPONSE' }), { status: 502, headers });
            lastRes = truncatedResponse;
            if (i < providers.length - 1) {
              console.error(`[ai-fetch] ${labels[provider.name]} returned a truncated completion; trying next fallback.`);
              break;
            }
            return truncatedResponse;
          }

          const headers = new Headers(res.headers);
          headers.set('x-atis-ai-provider', provider.name);
          headers.set('x-atis-ai-model', providerModel);
          if (finishReason) headers.set('x-atis-ai-finish-reason', finishReason);
          console.info(`[ai-fetch] success ${provider.name}/${providerModel} a${attempt + 1} ${Date.now() - startedAt}ms finish=${finishReason || 'unknown'}`);
          return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
        }
        lastRes = res;
        const errText = await res.clone().text().catch(() => "");
        const detail = errText.replace(/\s+/g, ' ').slice(0, 180);
        attempts.push({
          provider: provider.name,
          model: modelFor(provider.name),
          attempt: attempt + 1,
          status: res.status,
          ms: Date.now() - startedAt,
          retry_after: res.headers.get('retry-after') ?? undefined,
          remaining_tokens: res.headers.get('x-ratelimit-remaining-tokens') ?? undefined,
          reset_tokens: res.headers.get('x-ratelimit-reset-tokens') ?? undefined,
          remaining_requests: res.headers.get('x-ratelimit-remaining-requests') ?? undefined,
          detail: detail || undefined,
        });

        const retrySameProvider = attempt + 1 < maxAttempts && isTransientStatus(res.status);
        if (retrySameProvider) {
          console.error(`[ai-fetch] ${labels[provider.name]} ${res.status}, retrying once.`, detail);
          await wait(retryDelayMs(attempt));
          continue;
        }

        const isLastProvider = i === providers.length - 1;
        if (!isLastProvider && shouldTryFallback(res.status)) {
          console.error(`[ai-fetch] ${labels[provider.name]} ${res.status}, trying next fallback.`, detail);
          break;
        }

        console.error(`[ai-fetch] ${labels[provider.name]} ${res.status}:`, detail);
        const headers = new Headers(res.headers);
        headers.set('x-atis-ai-diagnostic', compactDiagnostics());
        return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
      } catch (error) {
        const detail = String((error as Error)?.message ?? error).replace(/\s+/g, ' ').slice(0, 180);
        attempts.push({
          provider: provider.name,
          model: modelFor(provider.name),
          attempt: attempt + 1,
          status: 'throw',
          ms: Date.now() - startedAt,
          detail,
        });
        console.error(`[ai-fetch] ${labels[provider.name]} threw:`, detail);
        if (attempt + 1 < maxAttempts) {
          await wait(retryDelayMs(attempt));
          continue;
        }
        break;
      }
    }
  }

  const diagnostic = compactDiagnostics();
  console.error('[ai-fetch] all configured providers exhausted', diagnostic);
  if (lastRes) {
    const headers = new Headers(lastRes.headers);
    headers.set('x-atis-ai-diagnostic', diagnostic);
    return new Response(lastRes.body, { status: lastRes.status, statusText: lastRes.statusText, headers });
  }
  return new Response(JSON.stringify({ error: "No AI provider available" }), {
    status: 503,
    headers: { "Content-Type": "application/json", "x-atis-ai-diagnostic": diagnostic || "no-configured-provider" },
  });
}

export async function aiChatFetch(body: Record<string, unknown>): Promise<Response> {
  return await aiChatFetchWithProviders(body, ["groq", "xai", "gemini"]);
}

// Backwards-compat helper retained for older imports.
async function _legacyGeminiOnly(body: Record<string, unknown>): Promise<Response> {
  const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
  if (GEMINI_API_KEY) return await tryGemini(body, GEMINI_API_KEY);
  return new Response(JSON.stringify({ error: "No AI provider available" }), { status: 402 });
}

export async function aiGenerateText(opts: {
  system?: string;
  user: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
}): Promise<string> {
  const messages: Array<{ role: string; content: string }> = [];
  if (opts.system) messages.push({ role: "system", content: opts.system });
  messages.push({ role: "user", content: opts.user });
  try {
    const res = await aiChatFetch({
      model: opts.model ?? "openai/gpt-oss-120b",
      messages,
      temperature: opts.temperature ?? 0.9,
      max_tokens: opts.maxTokens ?? 2048,
    });
    if (!res.ok) {
      try {
        const errText = await res.clone().text();
        console.error(`[ai-generate] ${res.status}:`, errText.slice(0, 300));
      } catch { /* ignore */ }
      return "";
    }
    const body = await res.json().catch(() => null) as any;
    const text = body?.choices?.[0]?.message?.content ?? "";
    return typeof text === "string" ? text.trim().replace(/^"|"$/g, "") : "";
  } catch (error) {
    console.error("[ai-generate] threw:", (error as Error)?.message);
    return "";
  }
}

export function hasAnyAiKey(): boolean {
  return !!(
    Deno.env.get("GROQ_API_KEY") ||
    Deno.env.get("XAI_API_KEY") ||
    Deno.env.get("GEMINI_API_KEY")
  );
}
