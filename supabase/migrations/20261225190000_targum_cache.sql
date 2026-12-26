-- Modo Targum (25/12/2026): cache permanente da tradução fiel gerada a
-- partir do texto original (edge function targum-chapter). Uma linha por
-- versículo; a escrita é feita pela edge com service role. Enquanto esta
-- migration não for aplicada, a edge usa admin_settings como cache com o
-- mesmo comportamento e passa a usar esta tabela automaticamente depois.
create table if not exists public.targum_cache (
  id bigint generated always as identity primary key,
  book_code text not null,
  chapter integer not null check (chapter >= 1),
  verse integer not null check (verse >= 0),
  translation text not null,
  model text,
  provider text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (book_code, chapter, verse)
);

alter table public.targum_cache enable row level security;

-- Leitura pública da tradução em cache (é texto de estudo compartilhado).
drop policy if exists "targum_cache_select_public" on public.targum_cache;
create policy "targum_cache_select_public"
  on public.targum_cache
  for select
  to anon, authenticated
  using (true);

-- Escrita: só service role (edge function), que ignora RLS. Sem policy de
-- insert/update/delete para anon/authenticated, o RLS nega escrita direta
-- e ninguém envenena o cache pelo cliente.

-- Grants da casa: RLS + policies não bastam sem o privilégio de tabela
-- (o PostgREST nega antes do RLS).
grant select on public.targum_cache to anon;
grant select, insert, update, delete on public.targum_cache to authenticated;
