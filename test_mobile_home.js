/* Teste da experiencia mobile da home (Tarefa 9).
 *
 * O que ele protege:
 *  1. Bloco CSS mobile (bloco MOBILE-HOME) so vale ate 680px: carrossel
 *     horizontal com snap no Top 10, grade de 2 colunas compacta nos
 *     lancamentos, barra fixa de atalhos, scroll-margin-top maior pras
 *     ancoras nao ficarem cobertas por nav + barra, padding menor e
 *     prefers-reduced-motion tirando o snap forcado.
 *  2. Desktop intacto: barra de atalhos escondida fora do media query,
 *     carrossel so dentro do breakpoint, nada de corte no desktop.
 *  3. Banner de atalhos com Novos, Top 10, Lancamentos e Agenda; os ids
 *     de destino existem e a ordem das secoes nao mudou.
 *  4. Logica do corte mobile (corteMobile): 8 primeiros no celular,
 *     "Mostrar mais" revela o resto, lista filtrada curta nao ganha botao
 *     e no desktop nada e cortado. Botao tem aria-label; filtros/ordem
 *     resetam o corte; carrossel e focavel por teclado.
 *
 * Rodar: node test_mobile_home.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const RAIZ = __dirname;
let falhas = 0;
let total = 0;
function ok(cond, msg) {
  total++;
  if (!cond) {
    falhas++;
    console.error('FALHOU: ' + msg);
  }
}
function ler(nome) {
  return fs.readFileSync(path.join(RAIZ, nome), 'utf8');
}
function entre(texto, ini, fim) {
  const a = texto.indexOf(ini);
  const b = texto.indexOf(fim);
  if (a === -1 || b === -1 || b <= a) return null;
  return texto.slice(a + ini.length, b);
}

const html = ler('index.html');

/* --- 1. Bloco CSS mobile --- */
const css = entre(html, '/* MOBILE-HOME:INICIO */', '/* MOBILE-HOME:FIM */');
ok(css !== null, 'index.html tem o bloco CSS MOBILE-HOME');
const bloco = css || '';

ok(/\.mobile-anchors\{display:none\}/.test(bloco),
  'barra de atalhos escondida no desktop (fora do media query)');
ok(/@media \(max-width:680px\)\{/.test(bloco),
  'bloco mobile usa o breakpoint <=680px');
ok(/\.card\[hidden\],\.btn-mostrar-mais\[hidden\]\{display:none\}/.test(bloco),
  'cards e botao escondidos via [hidden] continuam com display:none');

// So as regras dentro do @media (max-width:680px) contam como mobile.
const media = bloco.slice(bloco.indexOf('@media (max-width:680px){'));
ok(/\.mobile-anchors\{[^}]*display:flex/.test(media),
  'barra de atalhos vira flex no mobile');
ok(/\.mobile-anchors\{[^}]*position:sticky/.test(media) && /top:60px/.test(media),
  'barra de atalhos fica sticky logo abaixo da nav (60px)');
ok(/\.mobile-anchors a\{[^}]*min-height:44px/.test(media),
  'links da barra de atalhos tem alvo de 44px');

// Carrossel do Top 10.
const regraTop10 = media.slice(media.indexOf('#top10-lista{'));
ok(/#top10-lista\{[^}]*display:flex/.test(media), 'Top 10 vira trilho flex no mobile');
ok(/#top10-lista\{[^}]*overflow-x:auto/.test(media), 'Top 10 tem overflow-x:auto');
ok(/#top10-lista\{[^}]*scroll-snap-type:x mandatory/.test(media),
  'Top 10 tem scroll-snap-type:x mandatory');
ok(/#top10-lista\{[^}]*overscroll-behavior-x:contain/.test(media),
  'overflow do carrossel fica contido na secao');
ok(/#top10-lista \.top10-item\{[^}]*scroll-snap-align:start/.test(media),
  'itens do Top 10 alinham no snap (scroll-snap-align:start)');
ok(/#top10-lista \.top10-item\{[^}]*width:min\(78vw,300px\)/.test(media),
  'item do carrossel tem largura ~78vw com teto');
ok(/#top10-lista \.top10-item\{[^}]*flex:0 0 auto/.test(media),
  'item do carrossel nao encolhe');
ok(/scrollbar-width:thin/.test(regraTop10.slice(0, regraTop10.indexOf('}') + 1)) ||
  /scrollbar-width:thin/.test(media),
  'barra de rolagem discreta no carrossel');
ok(!/\.novos-lista[^}]*overflow-x/.test(media),
  'carrossel nao afeta a lista de novos (.novos-lista)');

// Grade compacta de 2 colunas.
ok(/\.grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\);gap:10px\}/.test(media),
  'lancamentos em grade de 2 colunas no mobile');
ok(/\.grid:not\(\.list\) \.btn-ouvir\{display:none\}/.test(media),
  'botao grande Ouvir some do card mobile (ouvir fica na capa/play)');
ok(/\.grid:not\(\.list\) \.btn-share\{[^}]*min-height:44px/.test(media),
  'Compartilhar encolhe mas mantem alvo de 44px');
ok(/\.grid \.artista-nome\{[^}]*min-height:44px/.test(media),
  'link do artista com alvo de toque de 44px');
ok(/\.card-title\{[^}]*font-size:13px/.test(media) ||
  /\.grid \.card-title\{font-size:13px\}/.test(media),
  'titulo do card compacto no mobile');
ok(/\.grid\.list\{gap:8px\}/.test(media), 'modo lista segue em 1 coluna compacta');

// Ancoras sem cobrir o titulo: scroll-margin-top maior que nav + barra.
const mScroll = /section\{scroll-margin-top:(\d+)px\}/.exec(media);
ok(!!mScroll && +mScroll[1] >= 104,
  'secoes tem scroll-margin-top >= 104px no mobile (nav 60 + barra 44)');
const mPad = /\.section\{padding:(\d+)px 0\}/.exec(media);
ok(!!mPad && +mPad[1] < 48, 'padding das secoes reduzido no mobile (base 48px)');

// Movimento reduzido.
ok(/@media \(max-width:680px\) and \(prefers-reduced-motion:reduce\)\{[^}]*#top10-lista\{scroll-snap-type:none\}/.test(bloco),
  'prefers-reduced-motion desliga o snap forcado');

// 360px: nav principal sem empurrar o botao pra fora da tela.
ok(/@media \(max-width:380px\)\{[^}]*\.nav-in\{gap:8px\}/.test(bloco) &&
  /\.nav \.btn\{padding:10px 10px;font-size:12px\}/.test(bloco),
  'nav principal apertada em <=380px pra nao gerar rolagem horizontal');

/* --- 2. HTML: atalhos, carrossel focavel, botao mostrar mais --- */
const nav = /<nav class="mobile-anchors" aria-label="[^"]+">([\s\S]*?)<\/nav>/.exec(html);
ok(!!nav, 'barra de atalhos mobile existe no HTML');
const links = nav ? [...nav[1].matchAll(/href="#([^"]+)">([^<]+)</g)].map((m) => ({ id: m[1], txt: m[2] })) : [];
ok(links.length === 4 &&
  links[0].id === 'novos' && links[1].id === 'top10' &&
  links[2].id === 'lancamentos' && links[3].id === 'agenda',
  'barra de atalhos tem Novos, Top 10, Lancamentos e Agenda nessa ordem');
for (const l of links) {
  ok(new RegExp('<section[^>]*id="' + l.id + '"').test(html),
    'atalho #' + l.id + ' aponta pra uma secao que existe');
}
const pos = (id) => html.indexOf('id="' + id + '"');
ok(pos('novos') < pos('top10') && pos('top10') < pos('lancamentos') && pos('lancamentos') < pos('agenda'),
  'ordem das secoes inalterada (novos, top10, lancamentos, agenda)');

ok(/<ol class="top10-list" id="top10-lista" tabindex="0"/.test(html),
  'carrossel do Top 10 e focavel por teclado (tabindex=0)');
ok(/<button type="button" class="btn btn-mostrar-mais" id="mostrar-mais" hidden aria-label="Mostrar mais lançamentos">Mostrar mais lançamentos<\/button>/.test(html),
  'botao Mostrar mais existe, nasce escondido e tem aria-label');

/* --- 3. Logica do corte mobile (roda a funcao real do index.html) --- */
const js = entre(html, '/* CORTE-MOBILE:INICIO */', '/* CORTE-MOBILE:FIM */');
ok(js !== null, 'index.html tem o bloco JS CORTE-MOBILE');
let corteMobile = null;
let limite = null;
try {
  const api = new Function(js + '; return { corteMobile: corteMobile, limite: LIMITE_MOBILE };')();
  corteMobile = api.corteMobile;
  limite = api.limite;
} catch (e) {
  ok(false, 'bloco CORTE-MOBILE avalia sem erro: ' + e.message);
}
if (corteMobile) {
  ok(limite === 8, 'LIMITE_MOBILE e 8');
  const c = (t, m, v) => corteMobile(t, m, v);

  ok(c(50, false, false).visiveis === 50 && c(50, false, false).cortado === false,
    'desktop: 50 lancamentos, nada cortado');
  ok(c(9, false, false).visiveis === 9 && c(9, false, false).cortado === false,
    'desktop: 9 lancamentos, nada cortado e sem botao');
  ok(c(8, false, false).visiveis === 8 && c(8, false, false).cortado === false,
    'desktop: 8 lancamentos, nada cortado');

  ok(c(50, true, false).visiveis === 8 && c(50, true, false).cortado === true,
    'mobile: 50 lancamentos -> mostra 8 e botao aparece');
  ok(c(9, true, false).visiveis === 8 && c(9, true, false).cortado === true,
    'mobile: 9 lancamentos -> mostra 8 e botao aparece');
  ok(c(8, true, false).visiveis === 8 && c(8, true, false).cortado === false,
    'mobile: 8 lancamentos -> tudo visivel, sem botao');
  ok(c(5, true, false).visiveis === 5 && c(5, true, false).cortado === false,
    'mobile: filtro curto (5 faixas) -> sem corte e sem botao');
  ok(c(0, true, false).visiveis === 0 && c(0, true, false).cortado === false,
    'mobile: lista vazia -> sem corte');
  ok(c(50, true, true).visiveis === 50 && c(50, true, true).cortado === false,
    'mobile: depois de Mostrar mais -> restante todo visivel');
  // Simula lista filtrada de 12 faixas no celular.
  const filtrada = 12;
  const r = c(filtrada, true, false);
  ok(r.visiveis === 8 && filtrada - r.visiveis === 4,
    'mobile com filtro: corte vale sobre a lista filtrada (8 de 12, 4 no botao)');
}

/* --- 4. Ligacao do corte com a grade e o botao --- */
ok(/mostrarTudo`?|var mostrarTudo = false/.test(html) && /var mostrarTudo = false/.test(html),
  'estado mostrarTudo nasce falso');
ok(html.includes('var corte = corteMobile(lista.length, ehMobile(), mostrarTudo);'),
  'render() aplica o corte mobile na lista filtrada/ordenada');
ok(html.includes('if (elMostrarMais) elMostrarMais.hidden = !corte.cortado;'),
  'botao Mostrar mais aparece so quando ha corte');
ok(html.includes('if (idx >= corte.visiveis) card.hidden = true;'),
  'cards alem dos 8 ficam hidden no mobile');
ok(/elMostrarMais\.addEventListener\('click', function \(\) \{\s*mostrarTudo = true;/.test(html),
  'clique em Mostrar mais revela o resto sem recarregar');
ok(/elQ\.addEventListener\('input', function \(\) \{\s*mostrarTudo = false;/.test(html),
  'busca resetam o corte (a lista filtrada vale sobre os 8 primeiros)');
ok(/elArtist\.addEventListener\('change', function \(\) \{ mostrarTudo = false;/.test(html),
  'filtro de artista reseta o corte');
ok(/elSort\.addEventListener\('change', function \(\) \{ mostrarTudo = false;/.test(html),
  'ordenacao reseta o corte');
ok(/window\.matchMedia\('\(max-width: 680px\)'\)/.test(html),
  'ehMobile usa o mesmo breakpoint 680px');

if (falhas) {
  console.error('\n' + falhas + ' de ' + total + ' verificacoes falharam.');
  process.exit(1);
}
console.log('TUDO OK — ' + total + ' verificacoes da home mobile passaram.');
