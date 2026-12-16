/**
 * Passos de navegação do Perfil, codificados na URL de /perfil
 * (ver useStepHistory):
 *
 *   /perfil                              visão geral
 *   /perfil?secao=saved                  versículos salvos
 *   /perfil?secao=history                histórico de leitura
 *   /perfil?secao=verse-history          versículos do dia
 *   /perfil?secao=settings               configurações
 *   /perfil?secao=auth                   entrar (login)
 *   /perfil?secao=auth&modo=cadastro     criar conta
 *
 * Voltar de uma seção cai na visão geral; voltar do cadastro cai no
 * login. Deep-link numa seção semeia a visão geral atrás. A tela de
 * login de quem está deslogado é a própria raiz (não semeia): voltar
 * dela sai do Perfil, como num app nativo.
 */

export type PerfilSecao =
  | "saved"
  | "history"
  | "verse-history"
  | "settings"
  | "auth";

export type PerfilStep =
  | { kind: "overview" }
  | { kind: "secao"; secao: PerfilSecao; modo: "login" | "cadastro" };

const SECOES: PerfilSecao[] = [
  "saved",
  "history",
  "verse-history",
  "settings",
  "auth",
];

export const overviewPerfilStep = (): PerfilStep => ({ kind: "overview" });

export const secaoPerfilStep = (
  secao: PerfilSecao,
  modo: "login" | "cadastro" = "login",
): PerfilStep => ({ kind: "secao", secao, modo });

export function parsePerfilStep(search: URLSearchParams): PerfilStep {
  const secao = search.get("secao")?.trim() as PerfilSecao | undefined;
  if (!secao || !SECOES.includes(secao)) return overviewPerfilStep();
  const modo =
    secao === "auth" && search.get("modo") === "cadastro"
      ? "cadastro"
      : "login";
  return secaoPerfilStep(secao, modo);
}

export function serializePerfilStep(step: PerfilStep): string {
  const params = new URLSearchParams();
  if (step.kind === "secao") {
    params.set("secao", step.secao);
    if (step.secao === "auth" && step.modo === "cadastro") {
      params.set("modo", "cadastro");
    }
  }
  return params.toString();
}

/**
 * Cadeia pai->filho para deep-link numa seção: visão geral -> seção
 * (-> cadastro). Auth não semeia: login é a raiz de quem está
 * deslogado, então o voltar dele não cai numa visão geral duplicada.
 */
export function seedChainForPerfilStep(step: PerfilStep): PerfilStep[] {
  if (step.kind === "overview") return [overviewPerfilStep()];
  if (step.secao === "auth") {
    return step.modo === "cadastro"
      ? [secaoPerfilStep("auth", "login"), secaoPerfilStep("auth", "cadastro")]
      : [secaoPerfilStep("auth", "login")];
  }
  return [overviewPerfilStep(), step];
}
