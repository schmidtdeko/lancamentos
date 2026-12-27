/* Teste do schema de entidades do mapa da cena (Tarefa 11, SEO T4).
 *
 * O que ele protege:
 *  1. casas.html, coletivos.html e circuitos.html tem JSON-LD valido com
 *     @graph: WebPage (com @id estavel, breadcrumb e about/mainEntity),
 *     BreadcrumbList Home -> pagina e as entidades da pagina.
 *  2. Um Place por casa listada em casas.html (nome = h3 do card, endereco
 *     so com o que esta publicado: rua quando o card traz, cidade e UF),
 *     um Organization por coletivo listado em coletivos.html (nome = h3,
 *     sameAs so com o perfil oficial confirmado na Tarefa 19 e publicado
 *     no card: Instagram e SoundCloud, nada de perfil inventado) e um
 *     ItemList com os circuitos listados em circuitos.html.
 *  3. Contagem de entidades = contagem de cards da pagina; nenhuma entidade
 *     sem nome; todo @id de entidade aponta para ancora que existe na pagina.
 *  4. Tratamento igual: mesmas chaves por entidade do mesmo tipo, salvo dado
 *     ausente (rua que o card nao publica, sameAs so quando o Instagram
 *     oficial esta confirmado no casas.json e publicado na pagina); casa
 *     bloqueada em casas.json nao aparece em entidade nenhuma.
 *  5. BreadcrumbList e trilha visivel presentes nas tres paginas.
 *
 * Rodar: node test_seo_entidades.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const RAIZ = __dirname;
const SITE = 'https://cenablumenau.com.br/';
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
function desescapar(s) {
  return String(s).replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}
function jsonLd(html) {
  const m = /<script type="application\/ld\+json">\n([\s\S]*?)\n<\/script>/.exec(html);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch (e) { return null; }
}
function cards(html) {
  const out = [];
  const re = /<article class="card" id="([^"]+)">\s*<h3>([^<]+)<\/h3>\s*<p class="onde">([^<]+)<\/p>/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    out.push({ id: m[1], nome: desescapar(m[2]).trim(), onde: desescapar(m[3]).trim() });
  }
  return out;
}
function idsDoHtml(html) {
  return new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
}
function chaves(obj) {
  return Object.keys(obj).sort().join(',');
}

const casasJson = JSON.parse(ler('casas.json')).casas;
const bloqueadas = casasJson.filter((c) => c.status === 'nao_divulgar')
  .map((c) => c.nome.toLowerCase());

const PAGINAS = [
  { arquivo: 'casas.html', rotulo: 'Casas', tipo: 'Place' },
  { arquivo: 'coletivos.html', rotulo: 'Coletivos', tipo: 'Organization' },
  { arquivo: 'circuitos.html', rotulo: 'Circuitos', tipo: 'ItemList' },
];

for (const pag of PAGINAS) {
  const html = ler(pag.arquivo);
  const url = SITE + pag.arquivo;
  const cs = cards(html);
  ok(cs.length > 0, pag.arquivo + ': cards extraidos da pagina (' + cs.length + ')');

  const ld = jsonLd(html);
  ok(!!ld && ld['@context'] === 'https://schema.org' && Array.isArray(ld['@graph']),
    pag.arquivo + ': JSON-LD faz parse com @graph');
  if (!ld) continue;
  const grafo = ld['@graph'];
  const porTipo = (t) => grafo.filter((x) => x['@type'] === t);
  const idsHtml = idsDoHtml(html);

  // WebPage: mantem o que existia e referencia breadcrumb + entidades.
  const wp = porTipo('WebPage')[0];
  ok(!!wp, pag.arquivo + ': WebPage no @graph');
  ok(!!wp && wp['@id'] === url + '#webpage', pag.arquivo + ': WebPage com @id estavel');
  ok(!!wp && wp.url === url, pag.arquivo + ': WebPage.url e a pagina');
  ok(!!wp && typeof wp.name === 'string' && wp.name.length > 0, pag.arquivo + ': WebPage com name');
  ok(!!wp && wp.isPartOf && wp.isPartOf['@type'] === 'WebSite',
    pag.arquivo + ': WebPage mantem isPartOf WebSite');
  ok(!!wp && wp.breadcrumb && wp.breadcrumb['@id'] === url + '#breadcrumb',
    pag.arquivo + ': WebPage.breadcrumb referencia a trilha');

  // BreadcrumbList Home -> pagina, igual ao padrao da pagina de artista.
  const trilha = porTipo('BreadcrumbList')[0];
  ok(!!trilha && trilha['@id'] === url + '#breadcrumb',
    pag.arquivo + ': BreadcrumbList com @id estavel');
  if (trilha) {
    const itens = trilha.itemListElement || [];
    ok(itens.length === 2, pag.arquivo + ': trilha com 2 itens');
    ok(itens[0] && itens[0]['@type'] === 'ListItem' && itens[0].position === 1 &&
      itens[0].name === 'Home' && itens[0].item === SITE,
      pag.arquivo + ': trilha Home = site');
    ok(itens[1] && itens[1]['@type'] === 'ListItem' && itens[1].position === 2 &&
      itens[1].name === pag.rotulo && itens[1].item === url,
      pag.arquivo + ': trilha ' + pag.rotulo + ' = pagina');
  }

  // Trilha visivel na pagina (mesmo padrao da pagina de artista).
  ok(html.includes('<nav class="breadcrumb wrap" aria-label="Trilha de navegação">'),
    pag.arquivo + ': breadcrumb visivel');
  ok(html.includes('<a href="index.html">Home</a>'), pag.arquivo + ': breadcrumb visivel com Home');
  ok(html.includes('<span aria-current="page">' + pag.rotulo + '</span>'),
    pag.arquivo + ': breadcrumb visivel com ' + pag.rotulo);

  // Entidades do tipo da pagina: nome sempre presente; nenhuma bloqueada.
  const entidades = porTipo(pag.tipo);
  ok(entidades.length > 0, pag.arquivo + ': tem entidade do tipo ' + pag.tipo);
  ok(entidades.every((e) => typeof e.name === 'string' && e.name.trim().length > 0),
    pag.arquivo + ': nenhuma entidade sem nome');
  const textoLd = JSON.stringify(grafo).toLowerCase();
  for (const bloqueada of bloqueadas) {
    ok(!textoLd.includes(bloqueada),
      pag.arquivo + ': JSON-LD nao cita casa bloqueada (' + bloqueada + ')');
  }

  if (pag.arquivo === 'casas.html') {
    const places = entidades;
    ok(places.length === cs.length,
      'casas.html: um Place por casa listada (' + places.length + ' = ' + cs.length + ')');
    ok(places.every((p) => p['@type'] === 'Place'), 'casas.html: Place em todas as casas');
    const ids = new Set(places.map((p) => p['@id']));
    const chavesBase = new Set(places.map((p) => {
      const copia = Object.assign({}, p);
      delete copia.address;
      delete copia.sameAs;
      return chaves(copia);
    }));
    ok(chavesBase.size === 1, 'casas.html: mesmas chaves em todos os Place (fora address e sameAs)');
    const chavesEndereco = new Set(places.map((p) => {
      const copia = Object.assign({}, p.address || {});
      delete copia.streetAddress;
      return chaves(copia);
    }));
    ok(chavesEndereco.size === 1,
      'casas.html: endereco com as mesmas chaves (streetAddress so quando publicado)');
    for (const card of cs) {
      const id = url + '#' + card.id;
      const p = places.find((x) => x['@id'] === id);
      ok(!!p, 'casas.html: Place com @id da ancora ' + card.id);
      ok(!!p && p.name === card.nome, 'casas.html: Place ' + card.id + ' com nome do card');
      ok(idsHtml.has(card.id), 'casas.html: ancora #' + card.id + ' existe no HTML');
      const end = (p && p.address) || {};
      ok(end['@type'] === 'PostalAddress', 'casas.html: ' + card.id + ' com PostalAddress');
      ok(end.addressLocality === 'Blumenau' && end.addressRegion === 'SC',
        'casas.html: ' + card.id + ' com cidade e UF publicadas');
      const ruaEsperada = card.onde.startsWith('Rua ') ? card.onde.split(' — ')[0].trim() : null;
      if (ruaEsperada) {
        ok(end.streetAddress === ruaEsperada,
          'casas.html: ' + card.id + ' com a rua publicada no card');
      } else {
        ok(!('streetAddress' in end),
          'casas.html: ' + card.id + ' sem rua inventada (lacuna continua lacuna)');
      }
      // sameAs: so o Instagram oficial confirmado no casas.json, e so se
      // esse mesmo link estiver publicado no HTML da pagina.
      const casa = casasJson.find((c) => c.id === card.id);
      ok(!!casa, 'casas.html: casa ' + card.id + ' esta no casas.json');
      if (casa && casa.instagram_url) {
        const lista = Array.isArray(p.sameAs) ? p.sameAs : [];
        ok(lista.length === 1 && lista[0] === casa.instagram_url,
          'casas.html: sameAs de ' + card.id + ' igual ao Instagram oficial do cadastro');
        ok(lista.every((u) => /^https:\/\/www\.instagram\.com\/[^\s"]+$/.test(u) && html.includes(u)),
          'casas.html: sameAs de ' + card.id + ' so com perfil publicado na pagina');
      } else if (p) {
        ok(!('sameAs' in p),
          'casas.html: ' + card.id + ' sem sameAs sem perfil oficial confirmado');
      }
    }
    const about = (wp && Array.isArray(wp.about)) ? wp.about : [];
    ok(about.length === places.length && about.every((a) => ids.has(a['@id'])),
      'casas.html: WebPage.about referencia todos os Place');
  }

  if (pag.arquivo === 'coletivos.html') {
    const orgs = entidades;
    ok(orgs.length === cs.length,
      'coletivos.html: um Organization por coletivo listado (' + orgs.length + ' = ' + cs.length + ')');
    ok(orgs.every((o) => o['@type'] === 'Organization'),
      'coletivos.html: Organization em todos os coletivos');
    const chavesOrg = new Set(orgs.map((o) => {
      const copia = Object.assign({}, o);
      delete copia.sameAs;
      return chaves(copia);
    }));
    ok(chavesOrg.size === 1,
      'coletivos.html: mesmas chaves em todos os Organization (fora sameAs)');
    const ids = new Set(orgs.map((o) => o['@id']));
    // Perfis oficiais confirmados (Tarefa 19): sameAs so com o que esta
    // publicado no card. Vazio = lacuna declarada, sem sameAs inventado.
    const PERFIS_ORG = {
      'intelectro': [],
      'involvers': ['https://www.instagram.com/involvers.label'],
      'minilab': ['https://www.instagram.com/minilab.label'],
      'ocsid': ['https://www.instagram.com/ocsid.label', 'https://soundcloud.com/ocsid-records'],
      'phobia': ['https://www.instagram.com/phobia.project'],
      'raw47': ['https://www.instagram.com/raw47.sun'],
      'zero-um': ['https://www.instagram.com/zeroum.xyz'],
      '333': ['https://www.instagram.com/333code_'],
      'papaya': ['https://www.instagram.com/papayalabel_'],
      'pico': ['https://www.instagram.com/pico.au'],
      'subsolo': ['https://www.instagram.com/subsolowd', 'https://soundcloud.com/subsolowd'],
      'tactille': [],
      'fexxtinhaa': ['https://www.instagram.com/equipe_fexxtinhaa', 'https://www.instagram.com/fourstation_eventos'],
      'fora-da-curva': [],
      'arme': ['https://www.instagram.com/armebnu'],
      'ground': ['https://www.instagram.com/groundbr_'],
    };
    for (const card of cs) {
      const id = url + '#' + card.id;
      const o = orgs.find((x) => x['@id'] === id);
      ok(!!o, 'coletivos.html: Organization com @id da ancora ' + card.id);
      ok(!!o && o.name === card.nome, 'coletivos.html: Organization ' + card.id + ' com nome do card');
      ok(idsHtml.has(card.id), 'coletivos.html: ancora #' + card.id + ' existe no HTML');
      const esperado = PERFIS_ORG[card.id];
      ok(!!esperado, 'coletivos.html: perfil do coletivo ' + card.id + ' mapeado no teste');
      if (!o || !esperado) continue;
      if (esperado.length) {
        const lista = Array.isArray(o.sameAs) ? o.sameAs : (o.sameAs ? [o.sameAs] : []);
        ok(lista.length === esperado.length && esperado.every((u, i) => lista[i] === u),
          'coletivos.html: sameAs de ' + card.id + ' igual ao perfil oficial confirmado');
      } else {
        ok(!('sameAs' in o),
          'coletivos.html: ' + card.id + ' sem sameAs sem perfil oficial confirmado');
      }
    }
    for (const o of orgs) {
      if ('sameAs' in o) {
        const lista = Array.isArray(o.sameAs) ? o.sameAs : [o.sameAs];
        ok(lista.length > 0 && lista.every((u) =>
          /^https:\/\/(www\.)?(instagram\.com\/[^\s"]+|soundcloud\.com\/[^\s"]+)$/.test(u) && html.includes(u)),
          'coletivos.html: sameAs de ' + o.name + ' so com URL publicada na pagina');
      }
    }
    const about = (wp && Array.isArray(wp.about)) ? wp.about : [];
    ok(about.length === orgs.length && about.every((a) => ids.has(a['@id'])),
      'coletivos.html: WebPage.about referencia todos os Organization');
  }

  if (pag.arquivo === 'circuitos.html') {
    const listas = porTipo('ItemList');
    ok(listas.length === 1, 'circuitos.html: um ItemList no @graph');
    const lista = listas[0] || {};
    const itens = lista.itemListElement || [];
    ok(lista.numberOfItems === cs.length && itens.length === cs.length,
      'circuitos.html: ItemList com um item por circuito listado (' + itens.length + ' = ' + cs.length + ')');
    ok(lista['@id'] === url + '#circuitos', 'circuitos.html: ItemList com @id estavel');
    ok(lista.itemListOrder === 'https://schema.org/ItemListUnordered',
      'circuitos.html: ItemList declarado sem hierarquia');
    ok(idsHtml.has('circuitos'), 'circuitos.html: ancora #circuitos existe no HTML');
    cs.forEach((card, i) => {
      const it = itens[i] || {};
      ok(it['@type'] === 'ListItem' && it.position === i + 1,
        'circuitos.html: item ' + (i + 1) + ' com posicao');
      ok(it.name === card.nome, 'circuitos.html: item ' + (i + 1) + ' com nome do card');
      ok(it.url === url + '#' + card.id,
        'circuitos.html: item ' + (i + 1) + ' aponta para a ancora do card');
      ok(idsHtml.has(card.id), 'circuitos.html: ancora #' + card.id + ' existe no HTML');
    });
    ok(wp && wp.mainEntity && wp.mainEntity['@id'] === url + '#circuitos',
      'circuitos.html: WebPage.mainEntity referencia o ItemList');
  }
}

if (falhas) {
  console.error('\n' + falhas + ' de ' + total + ' verificacoes falharam.');
  process.exit(1);
}
console.log('TUDO OK — ' + total + ' verificacoes do schema de entidades passaram.');
