import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import type { Components } from "react-markdown";

// Componentes compartilhados do renderizador de markdown das IAs.
// Resolvem os defeitos vistos no app ao vivo (24/11):
//
// 1) Parágrafos grudados: a IA emite uma ideia por linha, com quebra
//    simples entre elas. O markdown colapsa a quebra simples (sem
//    remark-breaks) ou vira <br> indistinguível de quebra de linha
//    (com remark-breaks). A solução determinística é normalizar o
//    texto ANTES de renderizar: cada linha de ideia vira um parágrafo
//    próprio, com a margem real de parágrafo. Não depende do modelo
//    emitir linha em branco. Tabelas, listas, títulos e blocos de
//    código são preservados intactos.
// 2) Tabela estourando no celular: tabela larga sem rolagem esmaga as
//    colunas ou vaza da tela. O wrapper dá rolagem horizontal só na tabela.
// 3) Tabela sem bordas: as bordas vivem nas classes prose-* de cada
//    componente (tabela, th e td com border-white/15), estilo ChatGPT.
// 4) Tabela lado a lado no celular (pedido de 25/12): os prompts agora
//    pedem cartões empilhados, mas se uma tabela vier mesmo assim
//    (resposta antiga, cache ou modelo insistindo), cada linha vira um
//    cartão empilhado em telas de até 640px — a primeira célula é o
//    título do cartão e as demais viram linhas "rótulo: valor" usando o
//    cabeçalho da coluna. No desktop a tabela continua normal. O CSS
//    (index.css) esconde um dos dois formatos conforme a largura; o
//    formato escondido sai também da leitura por leitor de tela.

const TABLE_DELIMITER = /^\s*\|?[\s:|-]+\|[\s:|-]*\|?\s*$/;
const STRUCTURAL_LINE = /^(#{1,6}\s|[-*+]\s|\d+[.)]\s|>\s?|---+$|\*\*\*+$|___+$|```)/;

function isTableRow(line: string): boolean {
  return line.includes("|");
}

/** Insere uma linha em branco entre linhas consecutivas de texto corrido,
 *  transformando cada ideia em um parágrafo próprio. Nunca mexe dentro de
 *  tabelas, listas, títulos, citações, divisórias ou blocos de código. */
export function normalizeAiMarkdown(content: string): string {
  const lines = content.split("\n");

  // Primeiro passo: marcar as linhas que pertencem a tabelas GFM.
  // Um bloco de tabela começa numa linha com | seguida da linha
  // delimitadora (|---|---|) e vai até a primeira linha sem | ou em branco.
  const inTable = new Array<boolean>(lines.length).fill(false);
  for (let i = 0; i < lines.length - 1; i++) {
    if (isTableRow(lines[i]) && TABLE_DELIMITER.test(lines[i + 1])) {
      let j = i;
      while (j < lines.length && lines[j].trim() !== "" && isTableRow(lines[j])) {
        inTable[j] = true;
        j++;
      }
    }
  }

  const out: string[] = [];
  let inCode = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed.startsWith("```")) inCode = !inCode;
    out.push(line);
    if (inCode || inTable[i] || trimmed === "") continue;
    if (STRUCTURAL_LINE.test(trimmed)) continue;
    const next = lines[i + 1];
    if (next === undefined) continue;
    const nextTrim = next.trim();
    if (nextTrim === "" || inTable[i + 1]) continue;
    if (STRUCTURAL_LINE.test(nextTrim)) continue;
    out.push("");
  }
  return out.join("\n");
}

type Cell = { content: ReactNode; text: string };

function nodeText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join("");
  if (isValidElement(node)) {
    return nodeText((node.props as { children?: ReactNode }).children);
  }
  return "";
}

function elementChildren(node: ReactNode): ReactElement[] {
  return Children.toArray(node).filter(isValidElement) as ReactElement[];
}

/** Extrai cabeçalho e linhas da tabela já renderizada pelo react-markdown,
 *  preservando o conteúdo (negrito, cores) de cada célula. Devolve null
 *  quando a estrutura não é a esperada — aí só a tabela normal aparece. */
function parseTable(children: ReactNode): { headers: Cell[]; rows: Cell[][] } | null {
  const sections = elementChildren(children);
  const thead = sections.find((s) => s.type === "thead");
  const tbody = sections.find((s) => s.type === "tbody");
  if (!thead || !tbody) return null;

  const toCells = (row: ReactElement): Cell[] =>
    elementChildren((row.props as { children?: ReactNode }).children).map((cell) => {
      const content = (cell.props as { children?: ReactNode }).children;
      return { content, text: nodeText(content).trim() };
    });

  const headRows = elementChildren((thead.props as { children?: ReactNode }).children);
  const bodyRows = elementChildren((tbody.props as { children?: ReactNode }).children);
  if (headRows.length === 0 || bodyRows.length === 0) return null;

  const headers = toCells(headRows[0]);
  const rows = bodyRows.map(toCells).filter((r) => r.length > 0);
  if (headers.length === 0 || rows.length === 0) return null;
  return { headers, rows };
}

function StackedTableCards({ headers, rows }: { headers: Cell[]; rows: Cell[][] }) {
  return (
    <div className="ai-table-cards">
      {rows.map((row, i) => (
        <div className="ai-table-card" key={i}>
          <div className="ai-table-card-title">{row[0].content}</div>
          {row.slice(1).map((cell, j) =>
            cell.text === "" ? null : (
              <div className="ai-table-card-row" key={j}>
                {headers[j + 1]?.text ? (
                  <span className="ai-table-card-label">{headers[j + 1].text}: </span>
                ) : null}
                {cell.content}
              </div>
            ),
          )}
        </div>
      ))}
    </div>
  );
}

export const aiMarkdownComponents: Components = {
  br: () => <span className="block h-3" aria-hidden="true" />,
  table: ({ node, children, ...props }) => {
    const parsed = parseTable(children);
    return (
      <div className="ai-table-wrap overflow-x-auto -mx-1 px-1">
        <table {...props} className="ai-table-desktop">
          {children}
        </table>
        {parsed ? <StackedTableCards {...parsed} /> : null}
      </div>
    );
  },
};
