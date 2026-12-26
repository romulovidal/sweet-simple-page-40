import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

export interface RateLimitResult {
  allowed: boolean;
  current: number;
  limit: number;
  retryAfter: number;
}

/**
 * Atomically check + increment a rate limit counter.
 * Backed by public.check_and_increment_rate_limit (SECURITY DEFINER, service_role only).
 *
 * On any failure (DB down, etc), returns allowed=true (fail-open) to avoid
 * blocking legitimate users when Postgres is unhealthy — errors are logged.
 * With failClosed=true (teto de custo de IA, fatia 1 da auditoria de
 * 26/12/2026), failure denies: sem contador confiável, a IA não roda —
 * leitura/cache continuam, só a chamada paga para.
 */
export async function checkRateLimit(
  supabaseAdmin: SupabaseClient,
  identifier: string,
  endpoint: string,
  max: number,
  windowSeconds: number,
  failClosed = false,
): Promise<RateLimitResult> {
  try {
    const { data, error } = await supabaseAdmin.rpc("check_and_increment_rate_limit", {
      _identifier: identifier,
      _endpoint: endpoint,
      _max: max,
      _window_seconds: windowSeconds,
    });
    if (error) {
      console.error("[rate-limit] rpc error:", JSON.stringify(error), "for", endpoint, identifier);
      return { allowed: !failClosed, current: 0, limit: max, retryAfter: failClosed ? 300 : 0 };
    }
    const d = data as { allowed: boolean; current: number; limit: number; retry_after: number };
    return {
      allowed: d.allowed,
      current: d.current,
      limit: d.limit,
      retryAfter: d.retry_after,
    };
  } catch (e) {
    console.error("[rate-limit] exception:", e);
    return { allowed: !failClosed, current: 0, limit: max, retryAfter: failClosed ? 300 : 0 };
  }
}

export function rateLimitResponse(result: RateLimitResult, corsHeaders: Record<string, string>) {
  return new Response(
    JSON.stringify({
      error: "Muitas requisições. Tente novamente em alguns instantes.",
      retry_after: result.retryAfter,
    }),
    {
      status: 429,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
        "Retry-After": String(result.retryAfter),
        "X-RateLimit-Limit": String(result.limit),
        "X-RateLimit-Remaining": "0",
      },
    },
  );
}

/** Best-effort client identifier: user id if available, else IP address. */
export function getClientIdentifier(req: Request, userId: string | null): string {
  if (userId) return `user:${userId}`;
  // cf-connecting-ip/x-real-ip vêm do proxy; x-forwarded-for pode ser
  // forjado pelo cliente, então é só o último recurso.
  const fwd = req.headers.get("x-forwarded-for") ?? "";
  const ip = req.headers.get("cf-connecting-ip")?.trim() ||
    req.headers.get("x-real-ip")?.trim() ||
    fwd.split(",")[0].trim() || "unknown";
  return `ip:${ip}`;
}

export function createAdminClient(): SupabaseClient {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
}

export async function getRequestUserId(req: Request): Promise<string | null> {
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return null;
  try {
    const client = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const token = authHeader.replace("Bearer ", "");
    const { data } = await client.auth.getClaims(token);
    return (data?.claims?.sub as string) ?? null;
  } catch {
    return null;
  }
}
export interface AiBudget {
  /** Chamadas de IA por dia para o mesmo usuário/IP (igreja no mesmo Wi-Fi conta junto: valor generoso). */
  perDay: number;
  /** Chamadas de IA por dia somando todo mundo — teto de custo do ministério. */
  globalPerDay: number;
}

/**
 * Teto de custo das edges públicas de IA (auditoria 26/12/2026, item 2).
 * Chamar SÓ antes de gastar com o provedor: cache hit não consome teto.
 * Fail-closed: se o contador não responde, a chamada paga não acontece.
 * Devolve null se pode gastar, ou a resposta 429 pronta.
 */
export async function checkAiBudget(
  supabaseAdmin: SupabaseClient,
  identifier: string,
  endpoint: string,
  budget: AiBudget,
  corsHeaders: Record<string, string>,
): Promise<Response | null> {
  const daily = await checkRateLimit(
    supabaseAdmin, identifier, `${endpoint}:dia`, budget.perDay, 86400, true,
  );
  if (!daily.allowed) return budgetResponse(daily, "daily_limit", corsHeaders);
  const global = await checkRateLimit(
    supabaseAdmin, "global", `${endpoint}:global-dia`, budget.globalPerDay, 86400, true,
  );
  if (!global.allowed) return budgetResponse(global, "global_limit", corsHeaders);
  return null;
}

function budgetResponse(
  result: RateLimitResult,
  kind: "daily_limit" | "global_limit",
  corsHeaders: Record<string, string>,
) {
  return new Response(
    JSON.stringify({
      error: kind === "global_limit"
        ? "O limite diário de uso da IA do app foi atingido. A leitura continua normal; tente a IA de novo amanhã."
        : "Você atingiu o limite diário de uso da IA. A leitura continua normal; tente de novo amanhã.",
      kind,
      retry_after: result.retryAfter,
    }),
    {
      status: 429,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
        "Retry-After": String(result.retryAfter),
        "X-RateLimit-Limit": String(result.limit),
        "X-RateLimit-Remaining": "0",
      },
    },
  );
}
