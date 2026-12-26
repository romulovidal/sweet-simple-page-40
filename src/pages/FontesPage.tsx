/**
 * /fontes — fontes do Modo Targum.
 *
 * Página acessível só pela URL direta (ordem do Rômulo, 25/12/2026):
 * nenhum botão ou link no app aponta para cá. Existe para cumprir a
 * atribuição exigida pela licença dos dados do texto original.
 */
const FontesPage = () => (
  <div className="mx-auto max-w-2xl px-5 py-10">
    <h1 className="font-scripture text-2xl font-bold text-dark-text">
      Fontes do Modo Targum
    </h1>
    <div className="mt-4 space-y-4 text-sm leading-relaxed text-dark-text">
      <p>
        O texto original (hebraico e grego), a transliteração, o lema, o
        número de Strong e a morfologia palavra a palavra exibidos no
        Modo Targum vêm de dados abertos de estudo bíblico:
      </p>
      <p className="rounded-xl border border-[hsl(var(--dark-card-hover))] bg-dark-card px-4 py-3">
        Texto original e análise: Tyndale House, Cambridge e
        STEPBible.org (CC BY 4.0) —{" "}
        <a
          href="https://STEPBible.github.io/STEPBible-Data"
          target="_blank"
          rel="noreferrer"
          className="font-semibold text-primary underline underline-offset-2"
        >
          STEPBible.github.io/STEPBible-Data
        </a>
      </p>
      <p>
        Os dados são distribuídos sob a licença Creative Commons
        Attribution 4.0 International (CC BY 4.0), que permite o uso em
        software e publicações com a atribuição acima.
      </p>
      <p>
        A tradução em português do Modo Targum é uma tradução de estudo
        feita a partir desse texto original, palavra a palavra, e não
        substitui as traduções da Bíblia disponíveis no app. Quando ela
        não está disponível, o app mostra a KJA como tradução de apoio,
        marcada no cartão.
      </p>
      <p className="text-dark-muted">Ministério Atalaias de Betel</p>
    </div>
  </div>
);

export default FontesPage;
