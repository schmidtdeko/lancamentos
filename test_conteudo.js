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
 *  6. Dados das casas de nivel 1 e 2 (Tarefa 18): mesmo conjunto de campos
 *     no casas.json e no card (Cidade, Instagram, Site, Ingressos,
 *     Capacidade), link publicado quando ha fonte, lacuna quando o campo
 *     esta vazio, e casa de nivel 3 sem bloco novo (nao expandir).
 *  7. Dados dos coletivos (Tarefa 19): todo card de coletivos.html tem o
 *     bloco de dados (Cidade/base, Instagram, SoundCloud), com link
 *     https quando o perfil oficial foi confirmado e lacuna declarada
 *     quando nao; Papaya e Fora da Curva Crew entraram com fonte.
 *  8. Circuitos por cidade (Tarefa 20): cada bloco de cidade nomeia a
 *     cidade, linka casa/coletivo/artista existente e traz fonte externa;
 *     artista da vitrine so aparece com faixa publicada que nomeia o
 *     lugar, Timbó/Gaspar sem evidencia ficam como lacuna declarada e
 *     DK/b0n nunca aparecem.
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

// Dados das casas de nivel 1 e 2: igual pra todas, cada link publicado,
// lacuna declarada quando nao ha fonte, e nivel 3 sem bloco novo.
const NIVEIS_12 = ['dock', 'outro-lado-111', 'alpone', 'inferno',
  'don-under-club', 'balburdia-prainha', 'biergarten-museu-cerveja', 'cafundo'];
const CAMPOS_CASA = ['cidade', 'instagram', 'instagram_url', 'site', 'ingresso_url', 'capacidade'];
const ROTULOS = ['Cidade', 'Instagram', 'Site', 'Ingressos', 'Capacidade'];
function blocoCard(id) {
  const m = new RegExp('<article class="card" id="' + id + '">[\\s\\S]*?</article>').exec(conteudo['casas.html']);
  return m ? m[0] : '';
}
for (const id of NIVEIS_12) {
  const casa = casas.find((c) => c.id === id);
  ok(!!casa, 'casas.json tem a casa de nivel 1/2 ' + id);
  if (!casa) continue;
  for (const campo of CAMPOS_CASA) {
    ok(Object.prototype.hasOwnProperty.call(casa, campo),
      id + ': casas.json tem o campo ' + campo);
  }
  ok(typeof casa.cidade === 'string' && casa.cidade.length > 0,
    id + ': cidade preenchida no casas.json');
  ok(typeof casa.capacidade === 'string', id + ': capacidade e texto (vazio quando nao ha fonte)');
  for (const campoUrl of ['instagram_url', 'site', 'ingresso_url']) {
    if (casa[campoUrl]) {
      ok(/^https:\/\//.test(casa[campoUrl]), id + ': ' + campoUrl + ' e URL https');
    }
  }
  const card = blocoCard(id);
  ok(!!card, 'casas.html tem o card ' + id);
  ok(/<dl class="dados">[\s\S]*?<\/dl>/.test(card), id + ': card com bloco de dados');
  const rotulos = [...card.matchAll(/<dt>([^<]+)<\/dt>/g)].map((m) => m[1]);
  ok(rotulos.join(',') === ROTULOS.join(','),
    id + ': mesmo conjunto de campos no card (' + rotulos.join('/') + ')');
  const dds = [...card.matchAll(/<dd>([\s\S]*?)<\/dd>/g)].map((m) => m[1]);
  ok(dds.length === ROTULOS.length, id + ': um valor por campo no card');
  ok(dds[0] && dds[0].includes(casa.cidade), id + ': card mostra a cidade do casas.json');
  if (casa.instagram_url) {
    ok(card.includes('href="' + casa.instagram_url + '"'),
      id + ': card linka o Instagram oficial');
  } else {
    ok(dds[1] && dds[1].includes('lacuna'), id + ': Instagram vazio aparece como lacuna');
  }
  if (casa.site) {
    ok(card.includes('href="' + casa.site + '"'), id + ': card linka o site oficial');
  } else {
    ok(dds[2] && dds[2].includes('lacuna'), id + ': site vazio aparece como lacuna');
  }
  if (casa.ingresso_url) {
    ok(card.includes('href="' + casa.ingresso_url + '"'), id + ': card linka os ingressos');
  } else {
    ok(dds[3] && dds[3].includes('lacuna'), id + ': ingressos vazios aparecem como lacuna');
  }
  if (!casa.capacidade) {
    ok(dds[4] && dds[4].includes('lacuna'), id + ': capacidade vazia aparece como lacuna');
  }
}
// Nivel 3 nao expande: card que ja existia continua sem o bloco novo.
for (const casa of casas) {
  if (NIVEIS_12.includes(casa.id) || casa.status === 'nao_divulgar') continue;
  ok(!blocoCard(casa.id).includes('<dl class="dados">'),
    casa.id + ': nivel 3 continua sem bloco de dados novo');
}

// Dados dos coletivos (Tarefa 19): mesmo bloco de campos em todo card,
// perfil oficial linkado quando confirmado, lacuna quando nao.
const ROTULOS_COLETIVO = ['Cidade/base', 'Instagram', 'SoundCloud'];
const PERFIS_COLETIVO = {
  'intelectro': { ig: [], sc: [] },
  'involvers': { ig: ['involvers.label'], sc: [] },
  'minilab': { ig: ['minilab.label'], sc: [] },
  'ocsid': { ig: ['ocsid.label'], sc: ['ocsid-records'] },
  'phobia': { ig: ['phobia.project'], sc: [] },
  'raw47': { ig: ['raw47.sun'], sc: [] },
  'zero-um': { ig: ['zeroum.xyz'], sc: [] },
  '333': { ig: ['333code_'], sc: [] },
  'papaya': { ig: ['papayalabel_'], sc: [] },
  'pico': { ig: ['pico.au'], sc: [] },
  'subsolo': { ig: ['subsolowd'], sc: ['subsolowd'] },
  'tactille': { ig: [], sc: [] },
  'fexxtinhaa': { ig: ['equipe_fexxtinhaa', 'fourstation_eventos'], sc: [] },
  'fora-da-curva': { ig: [], sc: [] },
  'arme': { ig: ['armebnu'], sc: [] },
  'ground': { ig: ['groundbr_'], sc: [] },
};
function blocoColetivo(id) {
  const m = new RegExp('<article class="card" id="' + id + '">[\\s\\S]*?</article>').exec(conteudo['coletivos.html']);
  return m ? m[0] : '';
}
for (const id of Object.keys(PERFIS_COLETIVO)) {
  const card = blocoColetivo(id);
  ok(!!card, 'coletivos.html tem o card ' + id);
  if (!card) continue;
  ok(/<dl class="dados">[\s\S]*?<\/dl>/.test(card), id + ': card com bloco de dados');
  const rotulos = [...card.matchAll(/<dt>([^<]+)<\/dt>/g)].map((m) => m[1]);
  ok(rotulos.join(',') === ROTULOS_COLETIVO.join(','),
    id + ': mesmo conjunto de campos no card (' + rotulos.join('/') + ')');
  const dds = [...card.matchAll(/<dd>([\s\S]*?)<\/dd>/g)].map((m) => m[1]);
  ok(dds.length === ROTULOS_COLETIVO.length, id + ': um valor por campo no card');
  ok(!!dds[0] && dds[0].trim().length > 0, id + ': cidade/base publicada ou lacuna declarada');
  const perfis = PERFIS_COLETIVO[id];
  for (const handle of perfis.ig) {
    const u = 'https://www.instagram.com/' + handle;
    ok(card.includes('href="' + u + '"'), id + ': card linka o Instagram oficial ' + handle);
  }
  for (const handle of perfis.sc) {
    const u = 'https://soundcloud.com/' + handle;
    ok(card.includes('href="' + u + '"'), id + ': card linka o SoundCloud oficial ' + handle);
  }
  if (!perfis.ig.length) {
    ok(!!dds[1] && dds[1].includes('lacuna'), id + ': Instagram sem perfil confirmado aparece como lacuna');
  }
  if (!perfis.sc.length) {
    ok(!!dds[2] && dds[2].includes('lacuna'), id + ': SoundCloud sem perfil confirmado aparece como lacuna');
  }
  const instaIg = [...card.matchAll(/href="(https:\/\/www\.instagram\.com\/[^"]+)"/g)].map((m) => m[1]);
  ok(instaIg.every((u) => u.startsWith('https://www.instagram.com/')),
    id + ': Instagram com URL https do perfil');
}

// Circuitos por cidade (Tarefa 20): cada cidade entra com o que o site
// publica (casa, coletivo ou faixa da vitrine). Cidade sem evidencia
// fica como lacuna declarada, nao como bloco.
const CIDADES = {
  'cidade-blumenau': {
    nome: 'Blumenau',
    links: ['casas.html', 'coletivos.html#ocsid', 'artista/z-u-c-h-i/'],
  },
  'cidade-indaial': {
    nome: 'Indaial',
    links: ['artista/z-u-c-h-i/'],
  },
  'cidade-joinville': {
    nome: 'Joinville',
    links: ['coletivos.html#pico', 'coletivos.html#intelectro', 'coletivos.html#ocsid'],
  },
  'cidade-balneario-camboriu': {
    nome: 'Balneário Camboriú',
    links: ['coletivos.html#zero-um', 'coletivos.html#333', 'coletivos.html#papaya',
      'coletivos.html#tactille'],
  },
  'cidade-florianopolis': {
    nome: 'Florianópolis',
    links: ['coletivos.html#subsolo', 'casas.html#don-under-club'],
  },
  'cidade-itajai': {
    nome: 'Itajaí',
    links: ['coletivos.html#subsolo'],
  },
  'cidade-barra-velha': {
    nome: 'Barra Velha',
    links: ['artista/gabriel-walter-iles/'],
  },
};
const htmlCircuitos = conteudo['circuitos.html'];
ok(/<section class="section" id="cidades">/.test(htmlCircuitos),
  'circuitos.html tem a secao por cidade');
function blocoCidade(id) {
  const m = new RegExp('<article class="cidade" id="' + id + '">[\\s\\S]*?</article>')
    .exec(htmlCircuitos);
  return m ? m[0] : '';
}
for (const id of Object.keys(CIDADES)) {
  const c = CIDADES[id];
  const bloco = blocoCidade(id);
  ok(!!bloco, 'circuitos.html tem o bloco da cidade ' + id);
  if (!bloco) continue;
  ok(bloco.includes('<h3>' + c.nome + '</h3>'), id + ': titulo nomeia a cidade');
  ok(/<p class="onde">[^<]+<\/p>/.test(bloco), id + ': bloco com linha de contexto');
  ok(/<p class="fonte">[\s\S]*?href="https:\/\//.test(bloco), id + ': bloco com fonte externa');
  for (const link of c.links) {
    ok(bloco.includes('href="' + link + '"'), id + ': bloco linka ' + link);
  }
}
// Artista da vitrine so entra na cidade com faixa publicada que nomeia o lugar.
const vitrine = JSON.parse(ler('vitrine.json'));
const faixasZuchi = vitrine.filter((f) => f.artista === 'Z U C H I');
ok(faixasZuchi.some((f) => /Indaial/.test(f.titulo)),
  'vitrine.json tem faixa da ZUCHI citando Indaial');
ok(faixasZuchi.some((f) => /Blumenau/.test(f.titulo)),
  'vitrine.json tem faixa da ZUCHI citando Blumenau');
ok(vitrine.some((f) => f.artista === 'Gabriel Walter Iles' && /Barra Velha/.test(f.titulo)),
  'vitrine.json tem faixa de Gabriel Walter Iles citando Barra Velha');
const secaoCidades = (/<section class="section" id="cidades">[\s\S]*?<\/section>/)
  .exec(htmlCircuitos);
const linksArtista = secaoCidades
  ? [...secaoCidades[0].matchAll(/href="artista\/([^/"]+)\/"/g)].map((m) => m[1]) : [];
ok(linksArtista.length > 0, 'secao por cidade linka pagina de artista existente');
const slugDe = (n) => n.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const slugsVitrine = new Set(vitrine.map((f) => slugDe(f.artista)));
for (const slug of linksArtista) {
  ok(slugsVitrine.has(slug),
    'artista linkado na secao por cidade esta na vitrine (' + slug + ')');
}
// Sem evidencia no site, a cidade vira lacuna declarada, nao bloco.
ok(!/id="cidade-timbo"/.test(htmlCircuitos) && !/id="cidade-gaspar"/.test(htmlCircuitos),
  'circuitos.html nao cria bloco para cidade sem evidencia (Timbo, Gaspar)');
ok(/Timbó/.test(htmlCircuitos) && /Gaspar/.test(htmlCircuitos),
  'circuitos.html cita Timbo e Gaspar na lacuna declarada');
// A secao por cidade nao cita DK nem b0n, nem em link nem em texto.
ok(!/artista\/(dk|b0n)|dksoundresearch|b0nmusiq/i.test(htmlCircuitos),
  'circuitos.html mantem DK e b0n fora');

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
