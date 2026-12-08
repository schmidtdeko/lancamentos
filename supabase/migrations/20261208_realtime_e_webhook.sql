-- Cena Blumenau — Realtime + webhook (plano gratuito)
-- Rodar UMA VEZ no SQL Editor do projeto cena-blumenau, depois de criar
-- a Edge Function notify-new-submission (ver README, seção "Webhook").
--
-- 1) Realtime: publica as tabelas para o postgres_changes. Sem isto, o
--    /admin não recebe os envios ao vivo e a presença não muda nada.
--    O `if not exists` evita erro se rodar duas vezes.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'events'
  ) then
    execute 'alter publication supabase_realtime add table public.events';
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'removal_requests'
  ) then
    execute 'alter publication supabase_realtime add table public.removal_requests';
  end if;
end $$;

-- 2) Webhook: NÃO é SQL — é no painel, em Database > Webhooks > Create:
--    - Name: notify-new-submission
--    - Table: events, Events: INSERT (criar um webhook por tabela)
--    - Table: removal_requests, Events: INSERT (segundo webhook)
--    - Type: HTTP Request, Method: POST
--    - URL: https://kkzhbyxovkwdtyanoavu.supabase.co/functions/v1/notify-new-submission
--    - HTTP Headers: x-cena-webhook-secret: <mesmo valor de WEBHOOK_SECRET>
--    (se não configurar segredo nenhum, o header é opcional — a função
--    aceita sem ele, mas qualquer um com a URL poderia disparar avisos.)
--    Depois de criar, testar: envia um evento pela página e confere o
--    log da função em Edge Functions > notify-new-submission > Logs.
