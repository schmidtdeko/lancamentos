-- Cena Blumenau — ponte admin -> agenda pública (14/12/2026)
-- Rodar uma vez no SQL Editor do Supabase. Idempotente.
--
-- 1. Coluna `eletronico`: marca que o André confere no /admin ao aprovar.
--    Casa "divulgar_eletronico" (Don, Balbúrdia/Prainha, Biergarten,
--    Cafundó) só entra na agenda com eletronico = true. Casa
--    "selecionar_admin" entra pela própria aprovação, sem coluna nova.
-- 2. Contato de quem enviou evento sai da leitura pública: a policy
--    antiga liberava a linha aprovada inteira (incluindo `contact`) para
--    qualquer visitante via REST. Agora anon lê só as colunas públicas
--    e só de eventos aprovados; o admin continua vendo tudo pela policy
--    de admin já existente.

alter table public.events
  add column if not exists eletronico boolean not null default false;

-- Leitura pública: só anon, só aprovados, só colunas públicas.
drop policy if exists "publico le eventos aprovados" on public.events;
create policy "publico le eventos aprovados"
  on public.events for select
  to anon
  using (status = 'aprovado');

revoke select on public.events from anon;
grant select (
  id, venue, address, title, event_date, start_time, end_time,
  lineup, ticket_url, status, eletronico, created_at
) on public.events to anon;
