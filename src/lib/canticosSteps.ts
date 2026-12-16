/**
 * Passos de navegação dos Cânticos, codificados na URL (ver useStepHistory):
 *
 *   /canticos                                   lista
 *   /canticos?categoria=<nome>&ministro=<id>    lista filtrada
 *   /canticos/<número>                          cântico aberto (compartilhável)
 *   /canticos/<número>?categoria=..&ministro=.. cântico aberto da lista filtrada
 *   /canticos?admin=canticos|ministros          área admin
 *
 * O identificador público do cântico é o `numero` — o mesmo que a tela
 * mostra, que o culto referencia (número virtual 100000+numero) e que
 * a pessoa digita na busca. Os filtros viajam na URL (troca de filtro é
 * replace, não empilha) para o voltar do cântico cair na lista filtrada
 * de onde ele foi aberto, inclusive após recarregar.
 */

export interface CanticosFilters {
  categoria?: string;
  ministro?: string;
}

export type CanticosStep =
  | { kind: "list"; filters: CanticosFilters }
  | { kind: "cantico"; numero: number; filters: CanticosFilters }
  | { kind: "admin"; view: "canticos" | "ministros" };

const cleanFilters = (f: CanticosFilters): CanticosFilters => ({
  ...(f.categoria?.trim() ? { categoria: f.categoria.trim() } : {}),
  ...(f.ministro?.trim() ? { ministro: f.ministro.trim() } : {}),
});

export const canticosListStep = (filters: CanticosFilters = {}): CanticosStep => ({
  kind: "list",
  filters: cleanFilters(filters),
});
export const canticoStep = (
  numero: number,
  filters: CanticosFilters = {},
): CanticosStep => ({ kind: "cantico", numero, filters: cleanFilters(filters) });
export const canticosAdminStep = (
  view: "canticos" | "ministros" = "canticos",
): CanticosStep => ({ kind: "admin", view });

export function parseCanticosStep(loc: {
  pathname: string;
  search: URLSearchParams;
}): CanticosStep {
  const filters = cleanFilters({
    categoria: loc.search.get("categoria") ?? undefined,
    ministro: loc.search.get("ministro") ?? undefined,
  });
  const match = loc.pathname.match(/^\/canticos\/(\d+)\/?$/);
  if (match) return canticoStep(Number(match[1]), filters);
  const admin = loc.search.get("admin");
  if (admin === "canticos" || admin === "ministros")
    return canticosAdminStep(admin);
  return canticosListStep(filters);
}

export function canticosStepLocation(step: CanticosStep): {
  pathname: string;
  search: string;
} {
  if (step.kind === "admin")
    return { pathname: "/canticos", search: `?admin=${step.view}` };
  const params = new URLSearchParams();
  if (step.filters.categoria) params.set("categoria", step.filters.categoria);
  if (step.filters.ministro) params.set("ministro", step.filters.ministro);
  const qs = params.toString();
  return {
    pathname:
      step.kind === "cantico" ? `/canticos/${step.numero}` : "/canticos",
    search: qs ? `?${qs}` : "",
  };
}

/**
 * Cadeia pai->filho para semear a pilha num deep-link: quem cai direto
 * em /canticos/<número> (link compartilhado) ganha a lista como pai,
 * então o primeiro voltar cai na lista e não fora do app.
 */
export function seedChainForCanticosStep(step: CanticosStep): CanticosStep[] {
  if (step.kind === "cantico")
    return [canticosListStep(step.filters), step];
  if (step.kind === "admin") return [canticosListStep(), step];
  return [step];
}
