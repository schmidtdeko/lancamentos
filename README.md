# Vitrine Local

Vitrine de lançamentos dos produtores e DJs de Blumenau e região, atualizada
todo dia direto do SoundCloud — sem curadoria de algoritmo.

Site: <https://schmidtdeko.github.io/lancamentos/>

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
   5 por artista — teto justo, pra ninguém dominar a vitrine) e grava:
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

A página (`index.html`) é estática: busca (artista, faixa e gênero), filtro
por artista e por gênero (com contagem em cada opção; o gênero é normalizado
na coleta — "Electronic", "Eletrônica" e "MInimal-Deep-Tech" viram um só — e
faixas sem gênero têm a opção "Sem gênero", em vez de sumirem do filtro),
ordenação (rodízio justo / recentes / antigos / A–Z), grade ou lista,
"Carregar mais" de 18 em 18, destaque do dia que gira por artista, botão de
compartilhar em cada faixa e no destaque, e player do SoundCloud embutido com
playback contínuo. O estado da busca vai para a URL
(`?q=dk&artista=DK&genero=Techno&ordem=recent`), então um filtro pode ser
compartilhado por link. `saude.html` mostra o estado da coleta (última
varredura, falhas, histórico) e não é indexada.

## Entrar na vitrine

Preencha o formulário no site com nome do projeto e link do perfil no
SoundCloud. Não há taxa nem exclusividade. O link precisa ser do perfil
(`soundcloud.com/artista`); links curtos (`on.soundcloud.com/...`) são
expandidos automaticamente. Se o perfil não entrar, o motivo aparece no log
da execução (ver abaixo).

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
| `index.html` | A vitrine (gerada em parte pela coleta) |
| `gerar_vitrine.py` | Coleta do SoundCloud + injeção no HTML |
| `artistas.txt` | Lista fixa de perfis do SoundCloud |
| `vitrine.json` | Faixas atuais da vitrine |
| `status.json` | Carimbo da última coleta |
| `historico.json` | Histórico das coletas com novidade |
| `saude.html` | Página de estado da coleta |
| `manifest.json`, `icone-*.png`, `og.png` | PWA e compartilhamento |
| `tracker.py`, `known_skus.json` | Não fazem parte da vitrine (rastreador Discord, sem uso na Action). Avaliado em 04/12/2026 e mantido de propósito: nada garante que não rode fora da Action; remover é decisão do dono do repo |
| `backup/` | Originais de 2026-09-04 (`gerar_vitrine-original-*.py`, `index-original-*.html`) — ponto de retorno se alguma melhoria quebrar a vitrine |
