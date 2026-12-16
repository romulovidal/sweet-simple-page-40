/**
 * Passos de navegação da Biblioteca de Estudos, codificados na URL de
 * /estudos/revistas (ver useStepHistory):
 *
 *   /estudos/revistas                                        categorias
 *   /estudos/revistas?pasta=Parábolas de Jesus               subpastas de tema
 *   /estudos/revistas?pasta=Parábolas de Jesus/Reino de Deus estudos da subpasta
 *   /estudos/revistas?pasta=Todas as Parábolas               lista virtual em ordem
 *   /estudos/revistas?pasta=<pasta>&estudo=<id>              estudo aberto
 *   /estudos/revistas?pasta=<pasta>&estudo=<id>&leitor=1     leitor de PDF
 *
 * O estudo guarda a pasta de onde foi aberto para o voltar cair nela
 * (inclusive "Todas as Parábolas"). Estudo aberto pelo banner de
 * destaque vai sem pasta: voltar do estudo cai nas categorias, de onde
 * ele veio.
 */

export type BibliotecaStep =
  | { kind: "categorias" }
  | { kind: "pasta"; pasta: string }
  | { kind: "estudo"; pasta: string | null; estudoId: string; leitor: boolean };

export const categoriasStep = (): BibliotecaStep => ({ kind: "categorias" });

export const pastaStep = (pasta: string): BibliotecaStep => ({ kind: "pasta", pasta });

export const estudoStep = (
  pasta: string | null,
  estudoId: string,
  leitor: boolean,
): BibliotecaStep => ({ kind: "estudo", pasta, estudoId, leitor });

export function parseBibliotecaStep(search: URLSearchParams): BibliotecaStep {
  const estudoId = search.get("estudo")?.trim();
  const pasta = search.get("pasta")?.trim() || null;
  if (estudoId) {
    return estudoStep(pasta, estudoId, search.get("leitor") === "1");
  }
  if (pasta) return pastaStep(pasta);
  return categoriasStep();
}

export function serializeBibliotecaStep(step: BibliotecaStep): string {
  const params = new URLSearchParams();
  if (step.kind === "pasta") {
    params.set("pasta", step.pasta);
  } else if (step.kind === "estudo") {
    if (step.pasta) params.set("pasta", step.pasta);
    params.set("estudo", step.estudoId);
    if (step.leitor) params.set("leitor", "1");
  }
  return params.toString();
}

/**
 * Cadeia pai->filho para semear a pilha quando a pessoa cai direto num
 * passo fundo (deep-link /e/<slug> ou URL copiada): categorias ->
 * pasta principal -> subpasta do tema -> estudo -> leitor. Assim cada
 * voltar anda um passo até as categorias, sem sair da Biblioteca.
 *
 * `category` é a categoria do estudo ("Pasta/Subpasta" ou só "Pasta").
 * Sem subpasta, a cadeia pula direto das categorias para o estudo.
 */
export function seedChainForEstudo(
  category: string | null | undefined,
  estudoId: string,
  leitor: boolean,
): BibliotecaStep[] {
  const categoria = category?.trim() || "";
  const [principal, ...resto] = categoria.split("/").map((s) => s.trim()).filter(Boolean);
  const subpasta = resto.length > 0 ? categoria : null;

  const chain: BibliotecaStep[] = [categoriasStep()];
  if (principal && subpasta) {
    chain.push(pastaStep(principal), pastaStep(subpasta));
  }
  chain.push(estudoStep(subpasta, estudoId, false));
  if (leitor) chain.push(estudoStep(subpasta, estudoId, true));
  return chain;
}

/** Cadeia pai->filho para cair direto numa pasta/subpasta pela URL. */
export function seedChainForPasta(pasta: string): BibliotecaStep[] {
  const [principal, ...resto] = pasta.split("/").map((s) => s.trim()).filter(Boolean);
  const chain: BibliotecaStep[] = [categoriasStep()];
  if (principal && resto.length > 0) chain.push(pastaStep(principal));
  chain.push(pastaStep(pasta));
  return chain;
}
