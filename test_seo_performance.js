/* Teste da performance das páginas principais (Tarefa 13, SEO T5).
 *
 * O que ele protege:
 *  1. Toda <img> das páginas alvo (home, artista.html, páginas de artista
 *     geradas, casas/coletivos/circuitos) tem width e height (imagens do
 *     SoundCloud -large são quadradas 100x100); nenhuma imagem sem dimensão.
 *  2. O visual não muda: o CSS continua fixando o tamanho real de avatar,
 *     capa do Top 10, perfil-avatar e capa de card (.art aspect-ratio:1).
 *  3. O gerador (gerar_vitrine.py) emite as mesmas dimensões, então a
 *     próxima coleta diária não apaga a correção.
 *  4. O script api.js do SoundCloud usa defer na home e em artista.html, e
 *     o uso de SC.Widget continua protegido por guarda (nada quebra se a
 *     API não carregar; rádio/player não tocam sozinhos).
 *  5. Sem regressão de base: agenda estática/schema Event e bloco mobile da
 *     home continuam presentes.
 *
 * Rodar: node test_seo_performance.js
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
function paginasDeArtista() {
  const dir = path.join(RAIZ, 'artista');
  return fs.readdirSync(dir)
    .filter((d) => fs.existsSync(path.join(dir, d, 'index.html')))
    .map((d) => 'artista/' + d + '/index.html');
}

const PAGINAS = ['index.html', 'artista.html', 'casas.html', 'coletivos.html', 'circuitos.html']
  .concat(paginasDeArtista());

/* Extrai as tags <img ...> do texto (pega também as montadas em string de
   JS, que são o template do que o navegador insere na página). */
function imgs(html) {
  return html.match(/<img\b[^>]*>/g) || [];
}
function temDimensoes(tag) {
  const m = /<img\b[^>]*>/i.exec(tag);
  if (!m) return false;
  const a = /\swidth="(\d+)"/.exec(tag);
  const b = /\sheight="(\d+)"/.exec(tag);
  if (!a || !b) return false;
  return +a[1] > 0 && +b[1] > 0;
}
function imgsSemDimensao(html) {
  return imgs(html).filter((t) => !temDimensoes(t));
}

/* --- 1. Dimensões de imagem nas páginas alvo --- */
const vitrine = JSON.parse(ler('vitrine.json'));
function slugArtista(nome) {
  return String(nome).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'artista';
}
const slugsDoVitrine = [...new Set(vitrine.map((x) => x.artista))].map(slugArtista).sort();
const slugsGerados = fs.readdirSync(path.join(RAIZ, 'artista'))
  .filter((d) => fs.existsSync(path.join(RAIZ, 'artista', d, 'index.html'))).sort();
ok(JSON.stringify(slugsGerados) === JSON.stringify(slugsDoVitrine),
  'uma página por artista atual do vitrine.json e nenhuma a mais');
ok(slugsGerados.indexOf('wes') === -1 && slugsGerados.indexOf('dk') === -1 && slugsGerados.indexOf('b0n') === -1,
  'sem página de artista fora do vitrine (DK/b0n/Wes)');
['casas.html', 'coletivos.html', 'circuitos.html'].forEach((p) => {
  ok(fs.existsSync(path.join(RAIZ, p)), p + ' existe');
});
PAGINAS.forEach((p) => {
  ok(fs.existsSync(path.join(RAIZ, p)), p + ' existe');
  const html = ler(p);
  const todas = imgs(html);
  const sem = imgsSemDimensao(html);
  ok(sem.length === 0, p + ': nenhuma <img> sem width/height' +
    (sem.length ? ' — ' + sem.length + ' (ex.: ' + sem[0].slice(0, 90) + ')' : ''));
  todas.forEach((t) => {
    ok(temDimensoes(t), p + ': <img> com width/height positivos (' + t.slice(0, 70) + ')');
  });
});
const indexHtml = ler('index.html');
const artistaHtml = ler('artista.html');
ok(imgs(indexHtml).length >= 13, 'index.html tem as imagens do roster e templates JS (≥13)');
ok(imgs(artistaHtml).length >= 2, 'artista.html tem templates de capa e perfil-avatar');
ok(/width="100" height="100"/.test(indexHtml), 'index.html usa 100x100 nas imagens do SoundCloud');
paginasDeArtista().forEach((p) => {
  const html = ler(p);
  ok(imgs(html).length >= 3, p + ': perfil + destaque + cards com <img>');
  ok(/<img class="perfil-avatar"[^>]*width="100" height="100"/.test(html),
    p + ': perfil-avatar com width/height');
  ok(/<div class="art"><img [^>]*width="100" height="100"/.test(html),
    p + ': capa de card/destaque com width/height');
});

/* --- 2. CSS mantém o tamanho real (atributos não distorcem o layout) --- */
ok(/\.roster-item \.avatar\{width:30px;height:30px\}/.test(indexHtml),
  'index.html: avatar do roster segue 30px pelo CSS');
ok(/\.avatar\{[\s\S]*?width:24px;height:24px/.test(indexHtml),
  'index.html: avatar do card segue 24px pelo CSS');
ok(/\.feature-body \.avatar\{width:40px;height:40px\}/.test(indexHtml),
  'index.html: avatar em destaque segue 40px pelo CSS');
ok(/\.top10-capa\{width:56px;height:56px/.test(indexHtml),
  'index.html: capa do Top 10 segue 56px pelo CSS');
ok(/\.art\{position:relative;aspect-ratio:1/.test(indexHtml) &&
   /\.art img\{width:100%;height:100%;object-fit:cover/.test(htmlDe('index.html')),
   'index.html: capa de card em container quadrado (aspect-ratio:1)');
ok(/\.perfil-avatar\{width:150px;height:150px/.test(artistaHtml),
  'artista.html: perfil-avatar segue 150px pelo CSS');
ok(/\.art\{position:relative;aspect-ratio:1/.test(artistaHtml) &&
   /\.art img\{width:100%;height:100%;object-fit:cover/.test(artistaHtml),
   'artista.html: capa de card em container quadrado');
paginasDeArtista().forEach((p) => {
  const html = ler(p);
  ok(/\.perfil-avatar\{width:150px;height:150px/.test(html), p + ': perfil-avatar 150px no CSS');
  ok(/\.art\{position:relative;aspect-ratio:1/.test(html) &&
     /\.art img\{width:100%;height:100%;object-fit:cover/.test(html),
     p + ': capa em container quadrado (aspect-ratio:1)');
});
function htmlDe(nome) { return ler(nome); }

/* --- 3. Gerador emite as mesmas dimensões --- */
const gerador = ler('gerar_vitrine.py');
const occ = (gerador.match(/width="100" height="100"/g) || []).length;
ok(occ === 4, 'gerar_vitrine.py: 4 modelos de <img> com width/height (roster, perfil, destaque, card) — achei ' + occ);
ok(/<img class="avatar" src="\{avatar\}"[^>]*width="100" height="100"/.test(gerador),
  'gerar_vitrine.py: avatar do roster com dimensões');
ok(/<img class="perfil-avatar" src="\{e\(representante\["avatar"\]\)\}"[\s\S]*?width="100" height="100"/.test(gerador),
  'gerar_vitrine.py: perfil-avatar com dimensões');
ok(/<div class="art"><img src="\{e\(representante\["capa"\]\)\}"[\s\S]*?width="100" height="100"/.test(gerador),
  'gerar_vitrine.py: capa em destaque com dimensões');
ok(/<div class="art"><img src="\{e\(f\["capa"\]\)\}"[\s\S]*?width="100" height="100"/.test(gerador),
  'gerar_vitrine.py: capa de card com dimensões');

/* --- 4. SoundCloud api.js com defer, sem quebrar o player --- */
ok(/<script src="https:\/\/w\.soundcloud\.com\/player\/api\.js" defer><\/script>/.test(indexHtml),
  'index.html: api.js do SoundCloud com defer');
ok(/<script src="https:\/\/w\.soundcloud\.com\/player\/api\.js" defer><\/script>/.test(artistaHtml),
  'artista.html: api.js do SoundCloud com defer');
const semDefer = [];
(function varrer(dir) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => {
    if (e.name === '.git' || e.name === 'node_modules' || e.name === 'backup') return;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return varrer(p);
    if (!/\.html$/.test(e.name)) return;
    const html = fs.readFileSync(p, 'utf8');
    (html.match(/<script\b[^>]*w\.soundcloud\.com\/player\/api\.js[^>]*>/g) || []).forEach((t) => {
      if (!/\sdefer\b/.test(t)) semDefer.push(path.relative(RAIZ, p) + ': ' + t);
    });
  });
})(RAIZ);
ok(semDefer.length === 0, 'nenhum api.js do SoundCloud sem defer no site' +
  (semDefer.length ? ' — ' + semDefer.join(' | ') : ''));
ok(/if \(!window\.SC \|\| !SC\.Widget\) return;/.test(indexHtml),
  'index.html: uso de SC.Widget protegido por guarda');
ok(/if \(!window\.SC \|\| !SC\.Widget\) return;/.test(artistaHtml),
  'artista.html: uso de SC.Widget protegido por guarda');
ok(!/SC\.initialize|SC\.stream\(/.test(indexHtml) && !/SC\.initialize|SC\.stream\(/.test(artistaHtml),
  'nenhuma chamada ao SoundCloud no carregamento (nada toca sozinho)');

/* --- 5. Sem regressão de base: agenda estática, Event, mobile --- */
ok(/id="agenda"/.test(indexHtml), 'index.html: seção #agenda intacta');
ok(/"@type":\s*"Event"/.test(indexHtml), 'index.html: JSON-LD de Event intacto');
ok(/\/\* MOBILE-HOME:INICIO \*\//.test(indexHtml) && /\/\* MOBILE-HOME:FIM \*\//.test(indexHtml),
  'index.html: bloco CSS mobile (Tarefa 9) intacto');
ok(/Prefer:\s*'return=minimal'|Prefer: return=minimal/.test(ler('supabase-client.js')),
  'supabase-client.js: return=minimal (Tarefa 10) intacto');

/* --- 6. Caso sintético: o verificador acusa <img> sem dimensão --- */
ok(imgsSemDimensao('<img src="x.jpg" alt="a">').length === 1, 'sintético: <img> sem width/height é acusada');
ok(imgsSemDimensao('<img src="x.jpg" alt="a" width="100" height="100">').length === 0,
  'sintético: <img> com width/height passa');
ok(imgsSemDimensao('<img src="x.jpg" width="100">').length === 1, 'sintético: só width não basta');
ok(imgsSemDimensao('<img src="x.jpg" width="0" height="0">').length === 1, 'sintético: dimensão zero é acusada');

console.log(total + ' ok, ' + falhas + ' falhas');
if (falhas) process.exit(1);
