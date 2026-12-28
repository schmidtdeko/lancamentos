25511
# Cena Blumenau

Lançamentos dos produtores e DJs da cena da região — Blumenau, Indaial, Timbó, Gaspar e Vale do Itajaí — atualizada
todo dia direto do SoundCloud — sem curadoria de algoritmo.

Site: <https://cenablumenau.com.br/>

## Como funciona

1. Todo dia às 09:00 (horário de Brasília, aproximado — o GitHub atrasa o
   cron do plano gratuito), a Action
   [`.github/workflows/monitor.yml`](.github/workflows/monitor.yml) roda
   `gerar_vitrine.py`.
2. O gerador junta duas fontes de perfis, sem repetir ninguém:
   - `artistas.txt` — lista fixa versionada no repo;
   - a planilha de respostas do formulário de inscrição (Google Sheets,
     compartilhada como "Qualquer pessoa com o link: Leitor").
3. Para cada perfil, busca as faixas mais recentes no SoundCloud (no máximo
   5 por artista — teto justo, pra ninguém dominar a cena) e grava:
   - `vitrine.json` — as faixas que a página carrega;
   - `status.json` — carimbo da coleta (hora, faixas, artistas, falhas);
   - `historico.json` — uma linha por execução com novidade (máx. 200);
   - `index.html` — o gerador injeta o roster de artistas, o índice de
     faixas e o pop-up da home entre os marcadores `<!-- ROSTER:INICIO -->` /
     `<!-- INDICE:INICIO -->` / `<!-- POPUP:INICIO -->`, para buscador e
     leitor de tela verem o conteúdo sem executar JavaScript; o pop-up
     também sobrevive à coleta diária (ver "Pop-up da home");
   - `robots.txt` e `sitemap.xml` — regenerados com a data da coleta.
4. Se algo mudou, a Action commita como `update: novos lançamentos na
   vitrine` e o GitHub Pages publica sozinho.

A página (`index.html`) é estática: busca, filtro por artista, ordenação
(rodízio justo / recentes / antigos / A–Z), grade ou lista, destaque do dia
que gira por artista, e player do SoundCloud embutido com playback contínuo.
Além disso: Top 10 da cena e playlist da semana (ver abaixo) e agenda de
festas com curadoria por casa (só casas com divulgação liberada em
`casas.json`).
O estado da busca vai para a URL (`?q=wes&artista=Wes&ordem=recent`), então
um filtro pode ser compartilhado por link. `saude.html` mostra o estado da
coleta (última varredura, falhas, histórico) e não é indexada.

### Pop-up da home

O pop-up do EP "We Like Groove", do Wes (BR), fica no bloco entre
`<!-- POPUP:INICIO -->` e `<!-- POPUP:FIM -->` no `index.html`, gravado a
cada coleta por `gravar_popup_home()`. Para trocar ou aposentar o pop-up,
edite `popup_home_html()` em `gerar_vitrine.py` (CSS, texto e JS) e rode o
gerador; a data-limite (`FIM`) e a chave de sessão (`CHAVE`) ficam no JS do
bloco. O pop-up aparece uma vez por sessão (`sessionStorage`), fecha no X,
em "dispensar", com clique fora e com Esc, e some sozinho a partir de
04/01/2027 00:00 -03. A arte é CSS puro, sem imagem externa.

## Top 10 e playlist da semana

O `vitrine.json` não tem número de plays, ouvintes nem posição — então o
Top 10 **não é um ranking de popularidade** e nenhum desses números é
inventado. O critério, implementado em `curadoria.js` (`top10`) e testado
por `test_curadoria.js`, é:

1. data de lançamento, mais recente primeiro;
2. em empate de data, o artista com mais faixas na cena vem primeiro;
3. em empate, artista A–Z e título A–Z.

A posição é só a ordem nessa lista. A playlist da semana são as 10 faixas
mais recentes da cena, na mesma ordem do Top 10, tocando em sequência no
player do SoundCloud já embutido na página (botão “Ouvir playlist da
semana”). Não é criada nenhuma playlist no SoundCloud: é uma fila dentro
da cena, e cada faixa continua sendo a original, no perfil do artista.

## Rádio removida da home

A rádio 24h saiu da home em 15/12/2026, na atuação do Freebuff que compactou “Novos dessa semana” e colapsou a playlist. A home não carrega `radio.js` nem `supabase-client.js`; o cliente do Supabase continua só nas páginas que usam login/envio (`admin.html`, `enviar-evento.html` e `remover.html`).

## Notificação de lançamento novo (grátis)

Tudo de graça, sem servidor, sem cadastro e sem custo: a notificação é
calculada no navegador de quem abre a página, a partir do que já existe
(`vitrine.json` + `status.json`). Implementada em `curadoria.js`
(`novosDaSemana`, `mesclarNovidades`, `novosDosSeguidos`,
`contarNaoVistos`) e testada por `test_curadoria.js`.

- **"Novos dessa semana" na home:** faixas lançadas nos últimos 7 dias
  (data da faixa) mais as que entraram na cena na última coleta
  (`status.json`, `novas_faixas`), sem duplicar pela URL. As faixas novas
  ganham o selo **NOVO** na grade, no Top 10 e na página do artista.
- **Aviso de quem você segue:** quem segue um artista (`localStorage`, do
  perfil) e esse artista lançou faixa nova vê um aviso em destaque na home
  ("Novo do Wes que você segue") e um sino 🔔 na navegação com a contagem
  de novidades ainda não vistas. Clicar no sino marca tudo como visto.
- **Notificação do navegador (opcional):** o botão "Ativar notificações"
  pede permissão à Notification API. Se liberado, quando a página estiver
  aberta e houver novidade de artista seguido, aparece uma notificação
  local — uma vez por faixa, sem repetir a cada recarregada. Se o navegador
  negar, a seção de novidades continua funcionando.
- **Hoje (04/12/2026) a seção está vazia — e é assim mesmo:** a faixa mais
  recente da cena é de 25/11, 9 dias atrás, fora da janela de 7 dias.
  A seção mostra "Nada novo nos últimos 7 dias" em vez de inventar
  lançamento. Assim que alguém lançar, aparece aqui primeiro.

**O que ela NÃO faz:** não há push fora do site (a notificação só aparece
com a página aberta — não existe servidor mandando push), não há e-mail e
não há aviso para quem não segue o artista. Push/e-mail de verdade
precisariam de um serviço externo com cadastro — fora do orçamento zero
deste projeto. **O DK nunca é notificado:** as funções de novidade
descartam qualquer faixa dele, mesmo que apareça nos dados por engano.

## Perfil de cada artista

Cada artista tem uma página própria, `artista.html?artista=<nome>` — ex.
`artista.html?artista=Wes`. A página mostra a foto do perfil no SoundCloud,
o link do perfil, todas as faixas dele na cena (da mais recente pra mais
antiga), os gêneros que aparecem nas faixas, a contagem e o lançamento mais
recente, com ouvir e compartilhar em cada faixa. O botão **Seguir** salva o
artista só no navegador de quem clicou (`localStorage`, sem conta e sem
custo); a home mostra a seção "Artistas que você segue" com quem foi
seguido — o ✕ tira da lista.

O roster ("Quem toca aqui"), o nome do artista nos cards e o Top 10 levam
para o perfil. O filtro por artista na home continua existindo, e o perfil
tem o link "Ver só as faixas dele na cena" (`index.html?artista=<nome>`).

**Sem bio inventada:** o `vitrine.json` não traz biografia, então o perfil
não mostra bio nenhuma — só o que existe de verdade (faixas, datas e
gêneros). **O DK não tem perfil:** removido a pedido dele em 04/12/2026, o
`artista.html` também bloqueia o perfil dele (mesma lista `PERFIS_EXCLUIDOS`
do gerador) e mostra "artista não encontrado" — nenhum link da home leva
para ele.

## Agenda e curadoria por casa

A agenda vive em dois arquivos:

| Arquivo | O quê |
| --- | --- |
| `casas.json` | Uma entrada por casa: `id`, `nome`, `endereco`, `instagram`, `fonte_agenda` e `status` — `divulgar`, `divulgar_eletronico`, `selecionar_admin` ou `nao_divulgar` — com `motivo`. As casas dos níveis 1 e 2 trazem também `cidade`, `instagram_url`, `site`, `ingresso_url` e `capacidade` (vazio quando não há fonte pública). |
| `eventos.json` | Só eventos reais e verificados: `titulo`, `data`, `hora_inicio`, `casa_id`, `lineup`, `ingresso_url`, `fonte` e `verificado_em`. Opcionais: `hora_fim`, `observacao` (vira `description` no schema), `imagem` (URL https do flyer do evento; sem ela vale o `og.png` do site), `preco` e `disponibilidade` (`InStock`, `LimitedAvailability`, `PreOrder`, `SoldOut`, `Waitlist` ou `OutOfStock` — `offers` só sai com os dois confirmados), e `origem: "supabase"` quando os dados vieram do registro aprovado do `/admin` (lacuna fica vazia, nunca preenchida por chute). Eventos passados não entram. |

Regras que valem sempre:

- **Quatro níveis de curadoria por casa:** `divulgar` entra sempre;
  `divulgar_eletronico` só entra com `eletronico: true` no evento;
  `selecionar_admin` só entra com `selecionado_admin: true`, marcado pelo
  André no painel admin; `nao_divulgar` nunca entra. Quais casas estão em
  cada nível — e por quê — está em `casas.json`.
- **Casas com status `nao_divulgar` não aparecem**, por decisão de curadoria do André, mesmo sendo casas noturnas. Nenhum evento delas aparece.
- **Negar por padrão:** casa que não está no `casas.json` também não
  aparece. O filtro (`curadoria.js`, `filtrarEventos`) resolve a casa por
  id, nome ou apelido, então um evento de casa bloqueada que chegue por
  fonte genérica (ex. Sympla) cai fora antes de renderizar — e o motivo do
  bloqueio fica registrado.
- **Nada inventado:** cada evento de `eventos.json` foi conferido na fonte
  (Sympla) antes de entrar — data, lineup e link de ingresso. Preço não é
  listado: a Sympla vende em lotes e o valor muda conforme o lote.

### Adicionar uma casa nova

Edite `casas.json` e acrescente uma entrada com `id` (curto, sem espaço,
ex. `"casa-exemplo"`), `nome`, `endereco`, `instagram`, `fonte_agenda`, `status`
e `motivo`. Use `"status": "divulgar"` para liberar sempre,
`"divulgar_eletronico"` para só rolê eletrônico, `"selecionar_admin"` para
só entrar com seleção do André e `"nao_divulgar"` para bloquear, sempre com
o motivo da decisão. Depois
rode `node test_curadoria.js` para confirmar que o filtro continua
barrando o que deve barrar.

### Adicionar um evento

1. Confira o evento na fonte pública (Sympla ou Instagram da casa):
   data, casa, lineup e link de ingresso.
2. Acrescente uma entrada em `eventos.json` com `casa_id` igual ao `id` da
   casa no `casas.json`, `data` em `AAAA-MM-DD`, `lineup` com os nomes
   como estão na fonte, `ingresso_url` e `fonte` (o link conferido) e
   `verificado_em` com a data da conferência. Casa `divulgar_eletronico`
   exige também `eletronico: true`; casa `selecionar_admin` exige
   `selecionado_admin: true`.
3. Rode `node test_curadoria.js` — ele falha se o evento for de casa
   bloqueada/desconhecida, se estiver no passado ou se faltar
data/lineup/link de ingresso. Evento marcado com `origem: "supabase"`
   (registro aprovado no `/admin`) pode ficar sem link quando o registro não
   tem um; a lacuna fica declarada no PR.

O schema `Event` gravado na home (JSON-LD `AGENDA-LD`) sai de
`json_ld_evento` em `gerar_vitrine.py`: `description` reusa a `observacao`
exibida na agenda (sem texto novo), `image` é a `imagem` do evento ou o
`og.png` padrão do site, `organizer` é a casa do evento com a URL oficial do
`casas.json` (`site` ou `instagram_url`) e `offers` só aparece com `preco` e
`disponibilidade` confirmados (`priceCurrency: "BRL"`, `availability` do
schema.org) — sem preço confirmado, `offers` fica fora. `performer` ignora
lacuna como "Lineup a confirmar" e "a revelar".


### Testar o filtro

```bash
node test_curadoria.js
```

O teste inclui um evento **fictício** de uma casa bloqueada (só no arquivo de
teste, nunca em `eventos.json`) e prova que ele some do resultado, junto
com eventos de casas desconhecidas, sem perder nenhum evento real de casa liberada.

### Enviar evento — agenda colaborativa

Qualquer casa pode mandar um evento pela página própria `enviar-evento.html`,
ligada por um link discreto no fim da seção da agenda ("Tem um evento na
cena? Enviar evento") — de propósito pequeno, sem competir com os CTAs
principais. O envio tem 10 campos: nome da casa/local, endereço, título do
evento, data, hora de início (opcional — com a caixa "horário a
confirmar"), hora de fim (opcional), lineup/artistas, link de ingressos
(opcional), contato de quem envia (opcional) e observações (opcional,
recado pra curadoria que só o admin vê no `/admin`, nunca na agenda
pública). A página valida na hora: campos obrigatórios preenchidos, data de
hoje em diante (evento passado não entra), hora preenchida ou marcada como
"horário a confirmar" e link de ingressos válido, se preenchido. Sem hora
confirmada, o envio grava `start_time` nulo; na agenda o evento aparece
como "horário a confirmar" e o schema `Event` usa só a data em
`startDate`, sem hora inventada. A observação fica na coluna `observacoes`
da tabela `events` (migration `20261227_eventos_observacoes.sql`); sem a
coluna, o envio grava o evento sem a observação e avisa quem enviou. O envio vai
primeiro para o Supabase (tabela `events`, status pendente) e aparece na
lista de aprovação do `/admin`; o envio tenta até 3 vezes e acorda o projeto
no meio (ver `enviarPublico` em `supabase-client.js`) — só depois de esgotar
as tentativas é que cai no formulário "Enviar evento — Cena Blumenau"
([respostas aqui](https://docs.google.com/forms/d/e/1FAIpQLSct6r6lT3SaV0lVhgMLMfWBxT_biSnP20Vw-RjcHFWSodYzPw/viewform)),
criado pela API do Google Forms em 08/12/2026, com os `entry.*` validados
por um envio real de teste — o envio nunca some em silêncio. **O envio pelo
Google NÃO aparece na lista de aprovação do `/admin`**: as respostas caem no
próprio formulário e o André confere lá — a mensagem de sucesso da página
diz isso, sem prometer o que o formulário não entrega.

**Nada entra na agenda automaticamente.** O fluxo de aprovação é manual, pelo
André, agora dentro do `/admin` (login do Supabase):
1. O envio cai na lista de eventos pendentes do Supabase (ou nas respostas
   do formulário, se foi por lá).
2. No `/admin`, o André confere se a casa e o evento são legítimos — casa
   real, endereço certo, lineup e link de ingresso conferidos na fonte
   (Sympla ou Instagram da casa) — e clica em Aprovar ou Recusar. O contato
   de quem enviou só aparece pra ele, logado.
3. Se bater, ele marca **"É rolê eletrônico"** quando for o caso e clica em
   Aprovar. **A aprovação é a seleção do admin**: evento aprovado de casa
   `selecionar_admin` entra na agenda pública na hora, sem editar arquivo.
   Casa `divulgar_eletronico` só entra com a marca de eletrônico gravada na
   aprovação; casa `nao_divulgar` ou fora do `casas.json` continua fora mesmo
   aprovada — **a regra de curadoria continua valendo.** Casa nova liberada
   precisa primeiro entrar em `casas.json` (ver "Adicionar uma casa nova"
   acima).
4. A agenda pública junta `eventos.json` (manual, verificado na fonte) com os
   aprovados do Supabase, sem duplicar (mesma casa + data + título vale a
   versão manual). Se o Supabase estiver fora do ar, a agenda manual aparece
   sozinha. A leitura pública pede só colunas públicas — o contato de quem
   enviou nunca sai do banco.
5. Pré-requisito único da marca de eletrônico: rodar
   `supabase/migrations/20261214_eventos_eletronico.sql` no SQL Editor do
   Supabase (cria a coluna `eletronico` e fecha a leitura pública da coluna
   `contact`). Sem ela, aprovar continua funcionando e casa
   `selecionar_admin` já publica; só a marca de eletrônico não grava, e o
   painel avisa. A observação opcional do envio depende de
   `supabase/migrations/20261227_eventos_observacoes.sql` (cria a coluna
   `observacoes`, só visível para o admin); sem ela, o envio grava sem a
   observação e avisa quem enviou.

**Onde ver que tem envio pendente sem abrir a planilha:** o gerador diário
conta os envios na planilha de eventos e expõe só a contagem em
`status.json` (`eventos_pendentes`, sem casa, título nem contato — o arquivo
é público), além de um aviso `::warning` e uma seção no resumo da execução
no GitHub Actions quando há envio aguardando.

> **Passos manuais que faltam para ligar a contagem:**
> 1. Apagar a resposta de teste ("TESTE — Evento") nas respostas do
>    formulário de eventos — a API do Google Forms não tem exclusão de
>    resposta, então é na interface do formulário (Respostas > excluir).
>    O gerador ignora linhas de teste mesmo se ela chegar na planilha.
> 2. No formulário de eventos, ligar as respostas a uma planilha nova
>    (Respostas > Vincular ao Planilhas).
> 3. Compartilhar a planilha como "Qualquer pessoa com o link: Leitor" e
>    preencher o `PLANILHA_EVENTOS_ID` em `gerar_vitrine.py`. Até lá, a
>    contagem fica desligada e o `status.json` nem ganha o campo — o
>    formulário de eventos já funciona e os envios já chegam.

## Mapa da cena: casas, coletivos e circuitos

Três páginas estáticas de conteúdo que dura, ligadas no menu da home:

| Página | O quê |
| --- | --- |
| `casas.html` | As casas e espaços acompanhados, agrupados pelo jeito que entram na agenda (sempre / só rolê eletrônico / só com seleção da curadoria), em ordem alfabética dentro de cada grupo — nenhuma casa é "a oficial" e não há parceria firmada com nenhuma. |
| `coletivos.html` | Coletivos, labels e produtoras locais, visitantes de 2026 e memória histórica. |
| `circuitos.html` | Os circuitos da cidade (underground, hard techno, bass, sunset, club popular, psy, dance nostálgico), os circuitos por cidade (com fonte e lacuna), a circulação regional e a linha do tempo recente. |

Regras do conteúdo:

- **Só fato com fonte:** cada casa/coletivo linka a fonte pública (página de
  ingresso, perfil da casa, mídia) do que afirma. O que não foi confirmado
  aparece como **lacuna** declarada na própria página — nunca preenchido
  com chute, número de público inventado ou post antigo tratado como atual.
- **Curadoria vale aqui também:** casa com status `nao_divulgar` em
  `casas.json` não aparece em nenhuma das três páginas, e as demais aparecem
  no grupo do seu status. Casa fora do `casas.json` não entra em `casas.html`.
- **Dados das casas de nível 1 e 2:** cada card dessas casas mostra o mesmo
  bloco — Cidade, Instagram, Site, Ingressos e Capacidade — com link para o
  perfil/site oficial quando confirmado e **lacuna** quando não há fonte
  pública. Campo sem fonte fica vazio no `casas.json` e vira lacuna na
  página; casa de nível 3 não expande, e o `sameAs` do schema só entra com
  o Instagram oficial confirmado.
- **Sem nomes internos** nas páginas: detalhe técnico fica neste README.
- As três páginas estão na lista fixa de `gravar_arquivos_de_busca()` em
  `gerar_vitrine.py`, senão a coleta diária reescreveria o `sitemap.xml`
  sem elas.
- **Teste:** `node test_conteudo.js` — confere que as páginas existem, têm
  meta/canonical/OG, linkam entre si e pra home, estão no sitemap e no
  gerador, que toda casa liberada de `casas.json` está em `casas.html`, que
  nenhuma casa bloqueada aparece e que os campos novos das casas de nível 1
  e 2 batem com o `casas.json`.

Pra atualizar: edita o HTML da página (é estático, sem build), mantém a
fonte linkada junto de cada afirmação nova e roda `node test_conteudo.js`.

## Entrar na cena

> **Remoção a pedido do artista:** um perfil pode ser removido da cena
> a pedido do próprio artista. A remoção é permanente: o perfil sai de
> `artistas.txt` e entra em `PERFIS_EXCLUIDOS` em `gerar_vitrine.py`, que
> filtra tanto a lista do repo quanto as inscrições do formulário — assim
> ele não volta na varredura diária nem se alguém inscrever o perfil de
> novo. Em 04/12/2026 o DK (https://soundcloud.com/dksoundresearch) foi
> removido a pedido dele: 44 faixas / 12 artistas passaram a 39 / 11.

### Sair da cena — solicitar remoção

Quem quiser sair pede na página própria `remover.html`, ligada por um link
discreto no rodapé de `entrar.html` ("Sair da Cena — solicitar remoção") —
de propósito pequeno, sem competir com o CTA de inscrição. O pedido tem 3
campos: nome artístico, link do perfil no SoundCloud (obrigatório — é o
identificador do cadastro) e motivo (opcional). O envio vai primeiro para o
Supabase (tabela `removal_requests`, status pendente) e aparece na lista de
aprovação do `/admin`; o envio tenta até 3 vezes e acorda o projeto no meio
(ver `enviarPublico` em `supabase-client.js`) — só depois de esgotar as
tentativas é que cai no formulário "Sair da Cena — solicitar remoção"
([respostas aqui](https://docs.google.com/forms/d/e/1FAIpQLSdjJMi71CCsGynerqNJkeosHGyttyysnBobizkk1HrbstHaig/viewform)),
criado pela API do Google Forms em 08/12/2026, com os `entry.*` validados
por um envio real de teste — o pedido nunca some em silêncio. **O pedido
pelo Google NÃO aparece na lista de aprovação do `/admin`**: as respostas
caem no próprio formulário e o André confere lá — a mensagem de sucesso da
página diz isso, sem prometer o que o formulário não entrega.

**Nada é removido automaticamente.** O fluxo de aprovação é manual, pelo
André, agora dentro do `/admin` (login do Supabase):
1. O pedido cai na lista de remoções pendentes do Supabase (ou nas respostas
   do formulário, se foi por lá).
2. No `/admin`, o André confere se o SoundCloud informado bate com o artista
   cadastrado — é o que impede alguém de pedir a remoção de outro artista —
   e clica em Aprovar ou Recusar.
3. Se bater, ele tira o perfil de `artistas.txt` (e da planilha de
   inscrições, se o cadastro veio de lá) e adiciona o perfil a
   `PERFIS_EXCLUIDOS` em `gerar_vitrine.py`, pra não voltar numa inscrição
   futura. As faixas somem da cena na próxima varredura diária. (Aprovar no
   `/admin` ainda não remove o perfil sozinho — a remoção do arquivo
   continua manual.)

**Onde ver que tem pedido pendente sem abrir a planilha:** o gerador diário
conta os pedidos na planilha de remoções e expõe só a contagem em
`status.json` (`remocoes_pendentes`, sem nomes nem links — o arquivo é
público), além de um aviso `::warning` e uma seção no resumo da execução
no GitHub Actions quando há pedido aguardando.

> **Passos manuais que faltam para ligar a contagem:**
> 1. Apagar a resposta de teste ("TESTE — Remoção") nas respostas do
>    formulário de remoção — a API do Google Forms não tem exclusão de
>    resposta, então é na interface do formulário (Respostas > excluir).
>    O gerador ignora linhas de teste mesmo se ela chegar na planilha.
> 2. No formulário de remoção, ligar as respostas a uma planilha nova
>    (Respostas > Vincular ao Planilhas).
> 3. Compartilhar a planilha como "Qualquer pessoa com o link: Leitor" e
>    preencher o `PLANILHA_REMOCAO_ID` em `gerar_vitrine.py`. Até lá, a
>    contagem fica desligada e o `status.json` nem ganha o campo — o
>    formulário de remoção já funciona e os pedidos já chegam.

A inscrição é feita na página própria `entrar.html`, com o visual da cena:
nome do projeto, link do perfil no SoundCloud, gênero principal e contato
(Instagram ou WhatsApp, opcionais). O link do SoundCloud é validado na hora
(aceita com ou sem `https://`, `www.` e `m.`) e o envio vai direto para o
formulário novo, sem sair para a página do Google. O formulário antigo foi
fechado pelo Google ("não aceita mais respostas") e aposentado — nenhum botão
do site aponta mais para ele.

> **Passo manual que falta (o formulário novo ainda não existe):** a criação
> do formulário pela API do Google Forms falhou 8 vezes com erro 500
> ("Internal error"), e as contas do Google Sheets e do Google Drive não
> estão conectadas neste ambiente — sem elas não dá para ligar as respostas
> a uma planilha automaticamente. Para terminar a ligação:
> 1. Crie no Google Forms o formulário "Entrar na Cena — Cena Blumenau"
>    com os 4 campos (nome, SoundCloud, gênero, contato) e publique-o.
> 2. Pegue o `formId` e os `entry.*` de cada pergunta (link pré-preenchido) e
>    preencha o bloco `CONFIG` no topo do script de `entrar.html`.
> 3. No formulário, ligue as respostas a uma planilha nova, compartilhe-a
>    como "Qualquer pessoa com o link: Leitor" e troque o `PLANILHA_ID` em
>    `gerar_vitrine.py` pelo ID da planilha nova. Até lá, a coleta diária
>    continua lendo a planilha antiga e `entrar.html` mostra o aviso de que
>    as inscrições estão sendo ligadas — sem inventar sucesso no envio.
> 4. Faça uma inscrição de teste marcada como TESTE, confira que ela chegou
>    nas respostas/planilha e remova-a depois.

Não há taxa nem exclusividade. O link precisa ser do perfil
(`soundcloud.com/artista`); links curtos (`on.soundcloud.com/...`) são
expandidos automaticamente. Se o perfil não entrar, o motivo aparece no log
da execução (ver abaixo).

**Regra de texto visível:** a página nunca mostra nomes de arquivos internos
ao visitante (nada de `casas.json`, `curadoria.js`, `test_curadoria.js`,
`vitrine.json` etc. na tela, nem nas mensagens de erro). Detalhes técnicos
ficam só neste README e em comentários de código.

## /admin — painel de dados e aprovações

`admin.html` junta os números do site num lugar só: faixas e artistas no ar,
novas na última varredura e nos últimos 7 dias, top artistas, faixas por
gênero, últimos lançamentos, histórico das varreduras e as pendências
(remoções e eventos aguardando aprovação — só as contagens, sem nomes nem
links, porque o `status.json` público não tem esses dados). Também aponta
para onde ver o que não cabe numa página estática: Search Console
(impressões, cliques e termos, só com o login do André) e as execuções no
GitHub Actions.

**O login é de verdade, pelo Supabase.** O painel tem login com email e
senha (Supabase Auth, usuário admin do André). Sem login, ele mostra só os
números públicos. Logado como admin, ele mostra as pendências com nomes e
contatos (só o admin vê o contato de quem enviou) e os botões
Aprovar/Recusar, que atualizam o status no banco — e uma seção de
Entrevistas, pra editar as respostas e a data de publicação (nada é
inventado: só entra o que o André digitar). A senha nunca passa pelo código
do site: ela vai direto pro Supabase por HTTPS e só o token da sessão fica
no navegador. A página continua fora do `sitemap.xml` (tem
`noindex,nofollow`) e nenhum link do site aponta pra ela: só abre quem
souber a URL, `cenablumenau.com.br/admin.html`.

> **Atenção ao mexer no gerador:** `gravar_arquivos_de_busca()` em
> `gerar_vitrine.py` reescreve o `sitemap.xml` a partir de uma lista fixa de
> URLs — `admin.html` não está nessa lista e nunca deve entrar.

## Supabase — banco de dados, login e aprovações

O site continua estático no GitHub Pages. O Supabase entra só como backend,
via `supabase-client.js` (fetch direto na API, sem SDK): projeto
**cena-blumenau**, plano Free, região São Paulo (sa-east-1),
`https://kkzhbyxovkwdtyanoavu.supabase.co`. O schema (tabelas + RLS) está
em `~/workspace/cena-blumenau-supabase-schema.sql` e já foi executado em
08/12/2026.

| Tabela | O quê |
| --- | --- |
| `profiles` | Usuário + papel (`user` / `admin`). O André já é admin. |
| `events` | Eventos enviados (`pendente` / `aprovado` / `recusado`). |
| `removal_requests` | Pedidos de remoção (`pendente` / `aprovado` / `recusado`). |
| `interviews` | Entrevistas, com as 3 respostas e `published_at`. |
| `votes` | Votos da faixa da semana — criada, mas **sem uso no site ainda**. |

**Regras de acesso (RLS) — o cadeado de verdade:** o público só lê
eventos aprovados e entrevistas publicadas; qualquer visitante pode inserir
evento, remoção e voto (sempre como pendente, no caso de evento/remoção);
só o admin logado aprova, edita e apaga. A chave que vai no código é a
**publishable (anon)**, pública por design — sozinha, ela não abre nada
além do que o RLS permite. A chave **service_role nunca entra no repo**:
quem tiver ela faz tudo no banco.

**Projeto pausado:** o plano Free pausa o projeto após 7 dias sem uso — o
site passa a falhar nos envios e o `/admin` avisa que o Supabase não
respondeu. Pra voltar, é só apertar **Resume project** no painel do
Supabase. O envio público não desiste na primeira falha: tenta até 3 vezes
com uma leitura de despertar no meio (o projeto frio acorda em ~1 minuto),
então o fallback do Google só aparece quando o projeto está pausado de
verdade ou sem conexão. Pra evitar a pausa, a coleta diária pode fazer uma
consultinha no banco todo dia (keep-alive). Isso ainda não está no workflow: o app do
GitHub não tem permissão pra editar `.github/workflows/monitor.yml`, então
é passo manual — acrescentar este passo ao job `update-json`, depois do
checkout:

```yaml
      - name: Manter o Supabase acordado
        run: |
          curl -s -o /dev/null -w "supabase: %{http_code}\n" \
            "https://kkzhbyxovkwdtyanoavu.supabase.co/rest/v1/events?select=id&limit=1" \
            -H "apikey: sb_publishable_YJ4sdHgNUkHL2vxzpjpzdw_VBOysTnN" \
            -H "Authorization: Bearer sb_publishable_YJ4sdHgNUkHL2vxzpjpzdw_VBOysTnN"
```

**Entrevistas — duas fontes, por enquanto:** a página pública de
entrevistas (PR #18, ainda aberto) lê `entrevistas.json`, enquanto o
`/admin` edita a tabela `interviews` do Supabase. Até alguém migrar a
leitura pública pro Supabase, as duas fontes coexistem — o `/admin` é onde
o André escreve as respostas, e a publicação no site segue pelo JSON.
Não edita um achando que mexeu no outro.

**Testes:** `node test-supabase-ligacao.js` (42 verificações: cliente,
fallback dos envios e login/aprovação do admin, tudo com fetch e DOM
falsos). Nenhum dado de teste foi criado no banco de produção: o insert
real ficou para o André validar com o login dele, sem criar lixo (a chave
anon não apaga nem recusa nada — de propósito).

## Realtime — /admin ao vivo

O Realtime do Supabase (WebSocket, protocolo Phoenix) empurra mudanças pro
site na hora, sem recarregar a página — tudo no plano Free, sem SDK, só com
o `supabase-client.js` (ver `assinarPendentes()`).

- **`/admin` ao vivo:** depois do login, o painel assina INSERT/UPDATE em
  `events` e `removal_requests`. Quando chega um envio novo (ou muda um
  status), a lista de pendentes recarrega sozinha e aparece o selo
  "● ao vivo" no título da seção. Se o Realtime cair, nada quebra: a lista
  já foi carregada por REST, o botão de aprovar continua funcionando e o
  selo some. O canal tenta reconectar 3 vezes (2 s, 5 s, 10 s) e depois
  desiste em silêncio. A assinatura entra com o token do usuário logado:
  o RLS do Realtime é o mesmo do banco — anônimo não receberia os
  pendentes.

**Ativar (uma vez, no painel do Supabase):** o Realtime só empurra as
tabelas que estão publicadas — roda o arquivo
`supabase/migrations/20261208_realtime_e_webhook.sql` no SQL Editor (ele
adiciona `events` e `removal_requests` à publicação `supabase_realtime`,
sem erro se rodar duas vezes). Sem esse passo, o /admin continua por REST
e o selo “ao vivo” não aparece.

## Webhook — aviso quando chega envio (Edge Function + Resend)

Quando chega um evento ou pedido de remoção, o banco dispara um webhook
que manda um e-mail ao André — sem ele precisar abrir o `/admin` pra ver
se chegou algo. O fluxo é: INSERT em `events`/`removal_requests` →
Database Webhook → Edge Function `notify-new-submission` → e-mail via
Resend (plano grátis, 100 e-mails/dia).

- **Edge Function:** `supabase/functions/notify-new-submission/index.ts`
  (Deno, sem dependências). O e-mail tem título/casa/data/hora/lineup e o
  link do `/admin` (evento) ou nome/SoundCloud/motivo (remoção). UPDATE e
  DELETE são ignorados — o webhook só dispara em INSERT mesmo.
- **Segredos (nunca no código):** `RESEND_API_KEY`, `NOTIFY_EMAIL`,
  `RESEND_FROM` (opcional) e `WEBHOOK_SECRET` (opcional — se configurado,
  o webhook precisa mandar o header `x-cena-webhook-secret`).
- **Modo seco:** sem `RESEND_API_KEY` ou sem `NOTIFY_EMAIL`, a função só
  registra no log o que avisaria e responde 200 — não quebra nada. É o
  estado inicial até o André ativar.
- **Se o Resend falhar,** a função responde 502 pra o webhook tentar de
  novo.

**Ativar (2 minutos):**
1. Cria a conta grátis no [Resend](https://resend.com) e copia a API key.
   No plano grátis, o remetente padrão é `Cena Blumenau
   <onboarding@resend.dev>` e só entrega para o e-mail da própria conta —
   usa o e-mail da conta no `NOTIFY_EMAIL`.
2. Sobe a função (precisa do [Supabase CLI](https://supabase.com/docs/guides/cli)
   logado no projeto):
   ```bash
   supabase functions deploy notify-new-submission --project-ref kkzhbyxovkwdtyanoavu
   supabase secrets set RESEND_API_KEY=re_... NOTIFY_EMAIL=... --project-ref kkzhbyxovkwdtyanoavu
   ```
3. No painel do Supabase, em Database > Webhooks, cria **um webhook por
   tabela** (events e removal_requests): Type HTTP Request, Method POST,
   Events INSERT, URL
   `https://kkzhbyxovkwdtyanoavu.supabase.co/functions/v1/notify-new-submission`
   e, se configurou `WEBHOOK_SECRET`, o header
   `x-cena-webhook-secret: <o mesmo valor>`. (O arquivo da migration tem
   esses passos comentados.)
4. Testa: envia um evento pela página e confere o log da função em Edge
   Functions > notify-new-submission > Logs — e o e-mail na caixa de
   entrada.

**Testes:** `node test-realtime-webhook.js` (retry do
envio, Realtime do admin com WebSocket falso, Edge Function com Deno e
Resend falsos, e as mensagens honestas do fallback). Tudo sem tocar no
banco de produção e sem enviar e-mail de verdade.

## Avisos e logs (issue #1)

- Perfil que não pode ser lido vira `::error` destacado no topo da página da
  execução, além do aviso no log e da seção "Perfis que não entraram" no
  resumo da Action.
- Perfil que resolve mas não devolve faixa nenhuma gera aviso próprio.
- Ao fim de cada execução, o passo "Mostrar resumo da varredura" imprime o
  `status.json` e a contagem de faixas por artista no log.
- `saude.html` responde "quando quebrou?" e "quando entrou gente nova?" sem
  precisar abrir o GitHub.

## Rodar localmente

```bash
pip install soundcloud-v2
python gerar_vitrine.py
```

Isso sobrescreve `vitrine.json`, `status.json`, `historico.json`,
`index.html`, `robots.txt` e `sitemap.xml` — confira o `git diff` antes de
commitar. A planilha só é lida se estiver pública como leitor; sem ela, o
gerador segue só com `artistas.txt`.

## Arquivos

| Arquivo | O quê |
| --- | --- |
| `index.html` | A cena (gerada em parte pela coleta) |
| `gerar_vitrine.py` | Coleta do SoundCloud + injeção no HTML (roster, índice, agenda e pop-up da home) |
| `artistas.txt` | Lista fixa de perfis do SoundCloud |
| `vitrine.json` | Faixas atuais da cena |
| `casas.json` | Casas da agenda, com os quatro status de curadoria |
| `eventos.json` | Eventos reais e verificados da agenda (só casas liberadas) |
| `curadoria.js` | Top 10, playlist da semana e filtro da agenda (navegador + Node) |
| `test_curadoria.js` | Teste da curadoria: `node test_curadoria.js` |
| `casas.html`, `coletivos.html`, `circuitos.html` | Mapa da cena: conteúdo estático com fonte e lacuna declarada (ver seção) |
| `test_conteudo.js` | Teste do mapa da cena: `node test_conteudo.js` |
| `status.json` | Carimbo da última coleta |
| `historico.json` | Histórico das coletas com novidade |
| `saude.html` | Página de estado da coleta |
| `admin.html` | Painel de dados + login e aprovações via Supabase (não entra no sitemap — ver seção) |
| `supabase-client.js` | Cliente do Supabase (PostgREST + Auth + Realtime, sem SDK) — chave publishable, pública por design; nunca a service_role; envio com retry pra acordar o projeto frio |
| `test-supabase-ligacao.js` | Teste da ligação: `node test-supabase-ligacao.js` |
| `test-realtime-webhook.js` | Teste do Realtime do admin, retry e Edge Function: `node test-realtime-webhook.js` |
| `supabase/functions/notify-new-submission/index.ts` | Edge Function que avisa por e-mail quando chega envio (Resend; modo seco sem secrets) |
| `supabase/migrations/20261208_realtime_e_webhook.sql` | Publica `events` e `removal_requests` no Realtime (rodar uma vez no SQL Editor) |
| `supabase/migrations/20261227_eventos_observacoes.sql` | Coluna `observacoes` em `events` (recado de quem envia, só admin lê; rodar uma vez no SQL Editor depois do merge) |
| `manifest.json`, `icone-*.png`, `og.png` | PWA e compartilhamento |
| `tracker.py`, `known_skus.json` | Não fazem parte da cena (rastreador Discord, sem uso na Action) |
| `backup/` | Diretório vazio, sem uso atual |

