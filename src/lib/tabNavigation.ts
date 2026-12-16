/**
 * tabNavigation — regras das abas principais (BottomNav/DesktopSidebar),
 * fatia 6 do mapa de navegação: aba é raiz, como app nativo.
 *
 * - Trocar de aba usa replace (não empilha): voltar de uma aba-raiz não
 *   desfaz trocas de aba.
 * - Se a pessoa está num passo fundo da aba atual (ex.: leitura na
 *   Bíblia, estudo na Biblioteca), a troca primeiro retorna à entrada
 *   raiz da aba atual (history.go(-profundidade)) e só então substitui
 *   essa entrada pela raiz da nova aba — a pilha interna da aba
 *   anterior não vaza: o voltar seguinte sai por baixo da raiz, sem
 *   cair nos passos abandonados.
 * - Tocar na aba atual estando fundo volta à raiz da aba (pop até a
 *   entrada raiz, sem remontar a página nem apagar estado); já na
 *   raiz, só rola ao topo. Exceção consciente: a Bíblia, cuja raiz
 *   reabre o "continue lendo" — tocar nela só rola ao topo, mantendo
 *   o último texto lido (comportamento que ela já tinha).
 *
 * A profundidade é medida pelo idx que o react-router grava em
 * history.state, comparando com o idx da entrada raiz da aba,
 * observado quando a pessoa passa por ela (observeTabLocation, chamado
 * pelo ScrollManager a cada troca de localização). Sem raiz observada
 * (ex.: deep-link frio direto num passo fundo, antes de passar pela
 * raiz), a troca cai no replace simples da entrada atual.
 */

export interface TabDef {
  to: string;
  label: string;
  tour: string;
  /** Prefixos de rota que pertencem a esta aba (passos fundos dela). */
  ownedPrefixes: string[];
}

export const TABS: TabDef[] = [
  { to: "/", label: "Início", tour: "nav-home", ownedPrefixes: ["/"] },
  { to: "/biblia", label: "Bíblia", tour: "nav-bible", ownedPrefixes: ["/biblia"] },
  { to: "/planos", label: "Planos", tour: "nav-plans", ownedPrefixes: ["/planos"] },
  {
    to: "/descubra",
    label: "Explore",
    tour: "nav-discover",
    // Biblioteca, Harpa e Cânticos são acessados pelo Explore: são
    // passos fundos desta aba.
    ownedPrefixes: ["/descubra", "/estudos", "/harpa", "/canticos"],
  },
  { to: "/perfil", label: "Perfil", tour: "nav-profile", ownedPrefixes: ["/perfil"] },
];

/** Aba dona da rota atual, ou null fora das abas (batismo, manual…). */
export function tabForPathname(pathname: string): TabDef | null {
  for (const tab of TABS) {
    if (tab.to === "/") {
      if (pathname === "/") return tab;
      continue;
    }
    if (tab.ownedPrefixes.some((p) => pathname === p || pathname.startsWith(p + "/"))) {
      return tab;
    }
  }
  return null;
}

/**
 * Raiz da aba = pathname da aba sem query string. Qualquer query é um
 * passo interno (ex.: /biblia?book=gn, /perfil?secao=salvos,
 * /?tab=comunidade, /planos?dia=3).
 */
export function isAtTabRoot(tab: TabDef, pathname: string, search: string): boolean {
  return pathname === tab.to && (search === "" || search === "?");
}

/** Profundidade atual dentro da aba, ou null se a raiz não foi observada. */
export function depthInTab(
  rootIdx: number | undefined,
  currentIdx: number | undefined,
): number | null {
  if (rootIdx === undefined || currentIdx === undefined) return null;
  const depth = currentIdx - rootIdx;
  return depth > 0 ? depth : 0;
}

const rootIdxByTab = new Map<string, number>();

/** Registra o idx da entrada raiz quando a pessoa passa por ela. */
export function observeTabLocation(pathname: string, search: string, idx: unknown): void {
  if (typeof idx !== "number") return;
  const tab = tabForPathname(pathname);
  if (tab && isAtTabRoot(tab, pathname, search)) {
    rootIdxByTab.set(tab.to, idx);
  }
}

export function rootIdxOf(tab: TabDef): number | undefined {
  return rootIdxByTab.get(tab.to);
}

export function currentHistoryIdx(): number | undefined {
  if (typeof window === "undefined") return undefined;
  const idx = (window.history.state as { idx?: unknown } | null)?.idx;
  return typeof idx === "number" ? idx : undefined;
}
