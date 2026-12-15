-- Caixa de curadoria do /admin: respostas do André para o Muse processar.
-- Só admin lê/escreve. Nada aqui é público.
create table if not exists public.notas_curadoria (
  id bigint generated always as identity primary key,
  topico text not null,
  pergunta text not null,
  resposta text not null,
  fonte text,
  status text not null default 'pendente' check (status in ('pendente','processado')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.notas_curadoria enable row level security;
drop policy if exists "admin gerencia notas de curadoria" on public.notas_curadoria;
create policy "admin gerencia notas de curadoria"
  on public.notas_curadoria for all
  using (public.is_admin())
  with check (public.is_admin());
