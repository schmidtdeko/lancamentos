# Cena Blumenau

Lançamentos dos produtores e DJs de Blumenau e região, atualizada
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
   - `index.html` — o gerador injeta o roster de artistas e o índice de
     faixas entre os marcadores `<!-- ROSTER:INICIO -->` /
     `<!-- INDICE:INICIO -->`, para buscador e leitor de tela verem o
     conteúdo sem executar JavaScript;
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
| `casas.json` | Uma entrada por casa: `id`, `nome`, `endereco`, `instagram`, `fonte_agenda` e `status` — `divulgar` ou `nao_divulgar` — com `motivo`. |
| `eventos.json` | Só eventos reais e verificados: `titulo`, `data`, `hora_inicio`, `casa_id`, `lineup`, `ingresso_url`, `fonte` e `verificado_em`. Eventos passados não entram. |

Regras que valem sempre:

- **Só casas com status `divulgar` aparecem.** Quais casas estão liberadas — e por quê — está em `casas.json`, com o motivo de cada decisão. Todos os eventos de uma casa liberada podem ser divulgados.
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
e `motivo`. Para **liberar** uma casa, use `"status": "divulgar"`; para
**bloquear**, `"status": "nao_divulgar"` com o motivo da decisão. Depois
rode `node test_curadoria.js` para confirmar que o filtro continua
barrando o que deve barrar.

### Adicionar um evento

1. Confira o evento na fonte pública (Sympla ou Instagram da casa):
   data, casa, lineup e link de ingresso.
2. Acrescente uma entrada em `eventos.json` com `casa_id` igual ao `id` da
   casa no `casas.json`, `data` em `AAAA-MM-DD`, `lineup` com os nomes
   como estão na fonte, `ingresso_url` e `fonte` (o link conferido) e
   `verificado_em` com a data da conferência.
3. Rode `node test_curadoria.js` — ele falha se o evento for de casa
   bloqueada/desconhecida, se estiver no passado ou se faltar
   data/lineup/link de ingresso.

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
principais. O envio tem 9 campos: nome da casa/local, endereço, título do
evento, data, hora de início, hora de fim (opcional), lineup/artistas, link
de ingressos (opcional) e contato de quem envia (opcional). A página valida
na hora: campos obrigatórios preenchidos, data de hoje em diante (evento
passado não entra) e link de ingressos válido, se preenchido. O envio vai
direto para o formulário "Enviar evento — Cena Blumenau" ([respostas aqui](https://docs.google.com/forms/d/e/1FAIpQLSct6r6lT3SaV0lVhgMLMfWBxT_biSnP20Vw-RjcHFWSodYzPw/viewform)),
criado pela API do Google Forms em 08/12/2026, com os `entry.*` validados
por um envio real de teste.

**Nada entra na agenda automaticamente.** O fluxo de aprovação é manual, pelo
André:
1. O envio cai na lista de eventos pendentes (respostas do formulário).
2. O André confere se a casa e o evento são legítimos — casa real, endereço
   certo, lineup e link de ingresso conferidos na fonte (Sympla ou Instagram
   da casa). Se não bater, o envio é ignorado.
3. Se bater, ele confere se a casa tem status `divulgar` em `casas.json` —
   **a regra de curadoria continua valendo: casa sem `divulgar` não aparece,
   mesmo com o evento aprovado no formulário.** Casa nova liberada precisa
   primeiro entrar em `casas.json` (ver "Adicionar uma casa nova" acima).
4. Aprovado e liberado, ele adiciona o evento a `eventos.json` seguindo o
   passo a passo de "Adicionar um evento" acima e roda `node test_curadoria.js`.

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
identificador do cadastro) e motivo (opcional). O envio vai direto para o
formulário "Sair da Cena — solicitar remoção" ([respostas aqui](https://docs.google.com/forms/d/e/1FAIpQLSdjJMi71CCsGynerqNJkeosHGyttyysnBobizkk1HrbstHaig/viewform)),
criado pela API do Google Forms em 08/12/2026, com os `entry.*` validados
por um envio real de teste.

**Nada é removido automaticamente.** O fluxo de aprovação é manual, pelo
André:
1. O pedido cai na lista de remoções pendentes (respostas do formulário).
2. O André confere se o SoundCloud informado bate com o artista cadastrado
   — é o que impede alguém de pedir a remoção de outro artista. Se não
   bater, o pedido é ignorado.
3. Se bater, ele tira o perfil de `artistas.txt` (e da planilha de
   inscrições, se o cadastro veio de lá) e adiciona o perfil a
   `PERFIS_EXCLUIDOS` em `gerar_vitrine.py`, pra não voltar numa inscrição
   futura. As faixas somem da cena na próxima varredura diária.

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

## /admin — painel de dados

`admin.html` junta os números do site num lugar só: faixas e artistas no ar,
novas na última varredura e nos últimos 7 dias, top artistas, faixas por
gênero, últimos lançamentos, histórico das varreduras e as pendências
(remoções e eventos aguardando aprovação — só as contagens, sem nomes nem
links, porque o `status.json` público não tem esses dados). Também aponta
para onde ver o que não cabe numa página estática: Search Console
(impressões, cliques e termos, só com o login do André) e as execuções no
GitHub Actions.

**Isto não é uma área restrita — e não finge ser uma.** Não existe login
porque não existe backend: o site é estático. Qualquer senha em JavaScript
seria teatro, legível no código-fonte. O painel só mostra dados que já são
públicos (`vitrine.json`, `status.json`, `historico.json`). Por isso a página
não entra no `sitemap.xml` (tem `noindex,nofollow`) e nenhum link do site
aponta pra ela: só abre quem souber a URL, `cenablumenau.com.br/admin.html`.

> **Atenção ao mexer no gerador:** `gravar_arquivos_de_busca()` em
> `gerar_vitrine.py` reescreve o `sitemap.xml` a partir de uma lista fixa de
> URLs — `admin.html` não está nessa lista e nunca deve entrar.

## Entrevista curta

Uma entrevista por semana, sempre as mesmas 3 perguntas, com quem faz a
cena. Conteúdo lento de propósito: a cena tem poucos artistas e pouco
movimento, então cada entrevista dura meses, não um dia.

As 3 perguntas fixas:

1. "Como você começou a produzir/tocar e o que te trouxe pra cena de Blumenau?"
2. "Qual faixa sua você mostraria pra alguém que nunca te ouviu — e por quê?"
3. "O que você está ouvindo agora — e quem da cena você indica?"

**Como publicar uma entrevista nova:** é só dado, sem planilha e sem
formulário. Adiciona uma entrada no `entrevistas.json` — o André entrevista
o artista direto (ele tem acesso a todos os DJs) e preenche as respostas:

```json
{
  "artista": "Wes",
  "data": "2026-12-08",
  "perfil": "https://soundcloud.com/wesley-lachouski",
  "perguntas": [
    { "pergunta": "Como você começou...?", "resposta": "Comecei...", "faixa_url": null },
    { "pergunta": "Qual faixa sua...?", "resposta": "Mostraria...", "faixa_url": "https://soundcloud.com/wesley-lachouski/kings-of-leon-use-somebody-wes" },
    { "pergunta": "O que você está ouvindo...?", "resposta": "Estou ouvindo...", "faixa_url": null }
  ]
}
```

- `data` é a data de publicação (uma por semana). Entrevista com data
  futura não aparece como "mais recente" na home.
- `resposta: null` significa "a preencher": a entrevista aparece como
  marcada, mostrando as perguntas, sem inventar texto no lugar.
- `faixa_url` (só na pergunta 2) é o link do SoundCloud da faixa citada.
  Só vira link na página quando bate exatamente com uma faixa do
  `vitrine.json` — sem chute por título parecido.
- Depois de editar, roda `node test_entrevistas.js` e commita. A página
  `entrevistas.html`, o bloco da home e o perfil do artista passam a
  mostrar a entrevista sozinhos, sem tocar em mais nada.
- Pra mandar as respostas do Wes (e dos próximos): responde com as 3
  respostas e, na pergunta 2, qual faixa citar — eu preencho o JSON.

Onde ela aparece: bloco pequeno "Na cena, em 3 perguntas" na home (só a
mais recente, some se não houver nenhuma), página `entrevistas.html` com
todas, e um bloco no perfil do artista (`artista.html`) quando ele tem
entrevista. Cada entrevista linka para o perfil do artista e, quando a
resposta existe, para a faixa citada.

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
| `gerar_vitrine.py` | Coleta do SoundCloud + injeção no HTML |
| `artistas.txt` | Lista fixa de perfis do SoundCloud |
| `vitrine.json` | Faixas atuais da cena |
| `casas.json` | Casas da agenda, com status divulgar / nao_divulgar |
| `eventos.json` | Eventos reais e verificados da agenda (só casas liberadas) |
| `curadoria.js` | Top 10, playlist da semana e filtro da agenda (navegador + Node) |
| `test_curadoria.js` | Teste da curadoria: `node test_curadoria.js` |
| `status.json` | Carimbo da última coleta |
| `historico.json` | Histórico das coletas com novidade |
| `saude.html` | Página de estado da coleta |
| `admin.html` | Painel de dados (não entra no sitemap, sem login — ver seção) |
| `entrevistas.json` | Entrevistas publicadas (1 por semana, 3 perguntas fixas) |
| `entrevistas.js` | Lógica das entrevistas (navegador + Node, sem inventar resposta) |
| `entrevistas.html` | Página com todas as entrevistas |
| `test_entrevistas.js` | Teste das entrevistas: `node test_entrevistas.js` |
| `manifest.json`, `icone-*.png`, `og.png` | PWA e compartilhamento |
| `tracker.py`, `known_skus.json` | Não fazem parte da cena (rastreador Discord, sem uso na Action) |
| `backup/` | Diretório vazio, sem uso atual |
