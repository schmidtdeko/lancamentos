-- Cena Blumenau — observação do envio de evento (27/12/2026)
-- Rodar uma vez no SQL Editor do Supabase depois do merge. Idempotente.
--
-- Coluna `observacoes`: recado opcional de quem envia um evento pelo
-- enviar-evento.html (hora a confirmar, classificação, recado pra
-- curadoria), visível SÓ para o admin logado no /admin — mesma regra de
-- `contact`. A leitura pública do anon continua com a lista fechada de
-- colunas concedida na migration 20261214_eventos_eletronico.sql, que não
-- inclui `observacoes`: nenhum visitante lê a coluna.
--
-- Sem esta migration, o envio continua funcionando: o formulário detecta
-- o erro da coluna ausente, grava o evento sem a observação e avisa quem
-- enviou.

alter table public.events
  add column if not exists observacoes text;
