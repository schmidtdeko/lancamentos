/* Teste do mapa da cena (casas.html, coletivos.html, circuitos.html).
 *
 * O que ele protege, pra nao afrouxar por acidente numa edicao futura:
 *  1. As tres paginas existem, tem title/description/canonical/OG proprios
 *     e linkam entre si e pra home/agenda (conteudo orfao nao adianta).
 *  2. As tres estao no sitemap.xml E na lista fixa do gerador
 *     (gerar_vitrine.py) — senao a coleta diaria reescreve o sitemap
 *     sem elas e a pagina some do buscador em silencio.
 *  3. Curadoria vale no conteudo: toda casa liberada de casas.json
 *     aparece em casas.html (ancora com o id da casa) e NENHUMA casa
 *     com status nao_divulgar aparece em nenhuma das tres paginas.
 *  4. Cada pagina declara lacuna (o que nao foi confirmado) e linka
 *     fonte externa — conteudo sem fonte nem lacuna e chute.
 *  5. Links internos das tres paginas apontam pra arquivo que existe
 *     e, quando tem ancora, pra um id que existe no destino.
 *
 * Rodar: node test_conteudo.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const RAIZ = __dirname;
const PAGINAS = ['casas.html', 'coletivos.html', 'circuitos.html'];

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

const conteudo = {};
for (const pagina of PAGINAS) {
  ok(fs.existsSync(path.join(RAIZ, pagina)), pagina + ' existe');
  conteudo[pagina] = ler(pagina);
  const html = conteudo[pagina];

  ok(/<html lang="pt-BR">/.test(html), pagina + ' declara pt-BR');
  ok(/<title>[^<]+Cena Blumenau<\/title>/.test(html), pagina + ' tem title proprio');
  ok(/<meta name="description" content="[^"]{40,}">/.test(html),
    pagina + ' tem meta description');
  ok(html.includes('<link rel="canonical" href="https://cenablumenau.com.br/' + pagina + '">'),
    pagina + ' tem canonical pra si mesma');
  ok(html.includes('<meta property="og:url" content="https://cenablumenau.com.br/' + pagina + '">'),
    pagina + ' tem og:url');
  ok(html.includes('application/ld+json'), pagina + ' tem JSON-LD');

  // Links entre as tres paginas e de volta pra home/agenda.
  for (const outra of PAGINAS) {
    ok(html.includes('href="' + outra + '"') || html.includes('href="' + outra + '#'),
      pagina + ' linka pra ' + outra);
  }
  ok(html.includes('href="index.html"'), pagina + ' linka pra home');
  ok(html.includes('href="index.html#agenda"'), pagina + ' linka pra agenda');

  // Fonte externa e lacuna declarada: sem isso e chute.
  ok(/href="https:\/\/(?!cenablumenau\.com\.br)/.test(html),
    pagina + ' linka pelo menos uma fonte externa');
  ok(/lacuna/i.test(html), pagina + ' declara lacuna do que nao foi confirmado');
}

// Sitemap atual + lista fixa do gerador (a coleta diaria reescreve o
// sitemap; pagina fora da lista fixa some na proxima coleta).
const sitemap = ler('sitemap.xml');
const gerador = ler('gerar_vitrine.py');
for (const pagina of PAGINAS) {
  ok(sitemap.includes('https://cenablumenau.com.br/' + pagina),
    pagina + ' esta no sitemap.xml');
  ok(gerador.includes('"' + pagina + '"'),
    pagina + ' esta na lista fixa do gerador (sitemap nao a apaga)');
}

// Home linka pro mapa (menu), senao ninguem acha as paginas.
const home = ler('index.html');
for (const pagina of PAGINAS) {
  ok(home.includes('href="' + pagina + '"'), 'index.html linka pra ' + pagina);
}

// Curadoria no conteudo: casa liberada aparece; casa bloqueada, nunca.
const casas = JSON.parse(ler('casas.json')).casas;
for (const casa of casas) {
  if (casa.status === 'nao_divulgar') {
    for (const pagina of PAGINAS) {
      const texto = conteudo[pagina].toLowerCase();
      ok(!texto.includes(casa.nome.toLowerCase()),
        pagina + ' NAO cita casa bloqueada (' + casa.nome + ')');
      for (const apelido of casa.apelidos || []) {
        // Apelido curto/generico pode colidir com palavra comum; so
        // testa apelido com cara de nome proprio da casa.
        if (apelido.length >= 5) {
          ok(!texto.includes(apelido.toLowerCase()),
            pagina + ' NAO cita apelido de casa bloqueada (' + apelido + ')');
        }
      }
    }
  } else {
    ok(conteudo['casas.html'].includes('id="' + casa.id + '"'),
      'casas.html tem ancora da casa liberada ' + casa.id);
  }
}

// Links internos resolvem: arquivo existe e ancora existe no destino.
const idsPorArquivo = {};
function idsDe(arquivo) {
  if (!idsPorArquivo[arquivo]) {
    const html = ler(arquivo);
    idsPorArquivo[arquivo] = new Set(
      [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  }
  return idsPorArquivo[arquivo];
}
for (const pagina of PAGINAS) {
  const hrefs = [...conteudo[pagina].matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  for (const href of hrefs) {
    if (/^(https?:|mailto:|data:)/.test(href)) continue;
    const [arquivo, ancora] = href.split('#');
    const destino = arquivo || pagina;
    ok(fs.existsSync(path.join(RAIZ, destino)),
      pagina + ' -> ' + href + ' (arquivo existe)');
    if (ancora && destino.endsWith('.html') && fs.existsSync(path.join(RAIZ, destino))) {
      ok(idsDe(destino).has(ancora),
        pagina + ' -> ' + href + ' (ancora existe)');
    }
  }
}

if (falhas) {
  console.error('\n' + falhas + ' de ' + total + ' verificacoes falharam.');
  process.exit(1);
}
console.log('TUDO OK — ' + total + ' verificacoes do mapa da cena passaram.');
