/**
 * Passos de navegação da Harpa, codificados na URL (ver useStepHistory):
 *
 *   /harpa                                lista (aba Todos)
 *   /harpa?aba=cultos|favoritos|historico|temas
 *   /harpa?aba=temas&tema=<id>            tema aberto
 *   /harpa/culto/<id>                     seleção de culto aberta
 *   /harpa/<número>                       hino aberto (link compartilhável)
 *   /harpa/<número>?de=favoritos          hino aberto a partir de uma aba
 *   /harpa/<número>?de=tema:<id>          hino aberto a partir de um tema
 *   /harpa/culto/<id>?hino=<número>       hino/cântico aberto dentro do culto
 *                                         (número virtual >= 100000 = cântico)
 *
 * O `de=` só registra o pai para semear a pilha num deep-link/recarregar;
 * o compartilhar continua mandando /harpa/<número> limpo. Dentro do culto
 * o hino fica sob a URL do culto para o contexto (sequência, playback e
 * marcações do culto) sobreviver ao recarregar.
 */

export type HarpaTab = "todos" | "cultos" | "favoritos" | "historico" | "temas";

export const HARPA_TABS: HarpaTab[] = [
  "todos",
  "cultos",
  "favoritos",
  "historico",
  "temas",
];

export type HarpaParent =
  | { kind: "tab"; tab: HarpaTab }
  | { kind: "theme"; theme: string }
  | { kind: "culto"; cultoId: string };

export type HarpaStep =
  | { kind: "list"; tab: HarpaTab }
  | { kind: "theme"; theme: string }
  | { kind: "culto"; cultoId: string }
  | { kind: "hymn"; number: number; parent: HarpaParent };

export const harpaListStep = (tab: HarpaTab = "todos"): HarpaStep => ({
  kind: "list",
  tab,
});
export const harpaThemeStep = (theme: string): HarpaStep => ({
  kind: "theme",
  theme,
});
export const harpaCultoStep = (cultoId: string): HarpaStep => ({
  kind: "culto",
  cultoId,
});
export const harpaHymnStep = (
  number: number,
  parent: HarpaParent = { kind: "tab", tab: "todos" },
): HarpaStep => ({ kind: "hymn", number, parent });

const isTab = (v: string | null): v is HarpaTab =>
  !!v && (HARPA_TABS as string[]).includes(v);

function parseParent(de: string | null): HarpaParent {
  if (de?.startsWith("tema:") && de.length > 5)
    return { kind: "theme", theme: de.slice(5) };
  if (isTab(de)) return { kind: "tab", tab: de };
  return { kind: "tab", tab: "todos" };
}

export function parseHarpaStep(loc: {
  pathname: string;
  search: URLSearchParams;
}): HarpaStep {
  const cultoMatch = loc.pathname.match(/^\/harpa\/culto\/([^/]+)\/?$/);
  if (cultoMatch) {
    const cultoId = decodeURIComponent(cultoMatch[1]);
    const hino = Number(loc.search.get("hino"));
    if (Number.isInteger(hino) && hino > 0)
      return harpaHymnStep(hino, { kind: "culto", cultoId });
    return harpaCultoStep(cultoId);
  }

  const hymnMatch = loc.pathname.match(/^\/harpa\/(\d+)\/?$/);
  if (hymnMatch)
    return harpaHymnStep(Number(hymnMatch[1]), parseParent(loc.search.get("de")));

  const tab = isTab(loc.search.get("aba")) ? (loc.search.get("aba") as HarpaTab) : "todos";
  const tema = loc.search.get("tema")?.trim();
  if (tab === "temas" && tema) return harpaThemeStep(tema);
  return harpaListStep(tab);
}

export function harpaStepLocation(step: HarpaStep): {
  pathname: string;
  search: string;
} {
  switch (step.kind) {
    case "list":
      return {
        pathname: "/harpa",
        search: step.tab === "todos" ? "" : `?aba=${step.tab}`,
      };
    case "theme":
      return {
        pathname: "/harpa",
        search: `?aba=temas&tema=${encodeURIComponent(step.theme)}`,
      };
    case "culto":
      return {
        pathname: `/harpa/culto/${encodeURIComponent(step.cultoId)}`,
        search: "",
      };
    case "hymn": {
      if (step.parent.kind === "culto")
        return {
          pathname: `/harpa/culto/${encodeURIComponent(step.parent.cultoId)}`,
          search: `?hino=${step.number}`,
        };
      const de =
        step.parent.kind === "theme"
          ? `tema:${step.parent.theme}`
          : step.parent.tab !== "todos"
            ? step.parent.tab
            : null;
      return {
        pathname: `/harpa/${step.number}`,
        search: de ? `?de=${encodeURIComponent(de)}` : "",
      };
    }
  }
}

/** Passo pai de um passo (null na raiz: lista Todos). */
export function harpaParentStep(step: HarpaStep): HarpaStep | null {
  switch (step.kind) {
    case "list":
      return step.tab === "todos" ? null : harpaListStep("todos");
    case "theme":
      return harpaListStep("temas");
    case "culto":
      return harpaListStep("cultos");
    case "hymn":
      if (step.parent.kind === "theme") return harpaThemeStep(step.parent.theme);
      if (step.parent.kind === "culto") return harpaCultoStep(step.parent.cultoId);
      return harpaListStep(step.parent.tab);
  }
}

/**
 * Cadeia pai->filho para semear a pilha num deep-link: quem cai direto
 * em /harpa/1, /harpa/culto/<id> ou num tema ganha os pais montados,
 * então o primeiro voltar cai no pai certo e nunca pula pra fora.
 */
export function seedChainForHarpaStep(step: HarpaStep): HarpaStep[] {
  const chain: HarpaStep[] = [step];
  let parent = harpaParentStep(step);
  while (parent) {
    chain.unshift(parent);
    parent = harpaParentStep(parent);
  }
  return chain;
}

/** Aba que a tela deve mostrar para um passo (hino mantém a aba do pai). */
export function harpaTabOf(step: HarpaStep): HarpaTab {
  switch (step.kind) {
    case "list":
      return step.tab;
    case "theme":
      return "temas";
    case "culto":
      return "cultos";
    case "hymn":
      if (step.parent.kind === "theme") return "temas";
      if (step.parent.kind === "culto") return "cultos";
      return step.parent.tab;
  }
}
