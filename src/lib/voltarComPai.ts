/**
 * voltarComPai — lógica pura da semeadura de pai em deep-link frio
 * (fatia 8 do mapa de navegação).
 *
 * Telas cuja hierarquia é de ROTAS (Batismo: /batismo -> /batismo/curso
 * -> /batismo/licao/:ordem -> /batismo/exercicio/:ordem) já têm cada
 * passo no histórico quando a pessoa navega por dentro. O problema é a
 * entrada fria (link colado, QR Code, aba nova): a entrada atual é a
 * primeira do app (idx 0 do react-router) e o voltar do sistema sai do
 * app, enquanto o botão interno de destino fixo empilhava uma rota nova
 * (sensação de loop ao voltar depois).
 *
 * A correção semeia a cadeia de pais ABAIXO da entrada atual, sem
 * remontar tela nenhuma: replaceState no primeiro pai + pushState nos
 * demais e na URL atual, com o state no formato do react-router
 * ({ usr, key, idx }). O voltar — sistema ou botão interno, que chama
 * history.back() — anda um passo de cada vez até a raiz da cadeia.
 */

export interface EntradaSemeada {
  url: string;
  idx: number;
  /** true só na entrada final (a tela atual), para não semear de novo. */
  atual: boolean;
}

/**
 * Deve semear? Só na primeira entrada do documento do app (idx === 0),
 * com cadeia de pais não vazia e sem a marca de já semeada. Quem navegou
 * por dentro tem idx > 0 e a pilha real é respeitada; recarregar a
 * página num passo fundo volta a idx 0 e semeia a cadeia declarada
 * (o voltar cai no pai da tela, não fora do app).
 */
export function deveSemearPai(
  idx: number | undefined,
  jaSemeado: boolean,
  pais: string[],
): boolean {
  return idx === 0 && !jaSemeado && pais.length > 0;
}

/** Cadeia completa de entradas: pais na ordem + a URL atual no topo. */
export function cadeiaSemeada(pais: string[], urlAtual: string): EntradaSemeada[] {
  const urls = [...pais, urlAtual];
  return urls.map((url, idx) => ({ url, idx, atual: idx === urls.length - 1 }));
}

/** Pai imediato declarado (último da cadeia), ou null se não houver. */
export function paiImediato(pais: string[]): string | null {
  return pais.length > 0 ? pais[pais.length - 1] : null;
}
