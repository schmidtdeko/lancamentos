/* Teste da pagina de artista enriquecida (Tarefa 8, SEO T3).
 *
 * O que ele protege:
 *  1. Existe pagina para todo artista atual do vitrine.json e nenhuma para
 *     DK/b0n; todo o conteudo novo e legivel sem JavaScript.
 *  2. Cada pagina traz, derivado so do vitrine.json: periodo de lancamentos
 *     (primeira e mais recente data), generos predominantes com contagem,
 *     faixa mais recente em destaque com link do SoundCloud e "Outros
 *     artistas de <genero>" so quando outro artista compartilha genero
 *     (lacuna continua lacuna: sem genero nas faixas, sem secao).
 *  3. JSON-LD valido: MusicGroup com @id estavel referenciado pelo byArtist
 *     de cada MusicRecording e BreadcrumbList Home -> Artistas -> Nome.
 *  4. Title/description/canonical/OG/Twitter proprios, description unica
 *     por artista, sem o molde antigo "de Blumenau e regiao".
 *  5. Links internos (breadcrumb, outros artistas) respondem 200 localmente;
 *     sitemap continua valido e sem query.
 *  6. Casos sinteticos no Python: contagem de genero com variante de caixa,
 *     empate, faixa sem data/genero, escape de HTML, DK/b0n fora dos parceiros.
 *
 * Rodar: node test_seo_artista.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');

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
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function slugArtista(nome) {
  return String(nome).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'artista';
}
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
function dataCurta(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? `${+m[3]} ${MESES[+m[2] - 1]} ${m[1]}` : '';
}
function jsonLd(html) {
  const m = /<script type="application\/ld\+json">\n([\s\S]*?)\n<\/script>/.exec(html);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch (e) { return null; }
}
function metaContent(html, attr, nome) {
  const m = new RegExp('<meta ' + attr + '="' + nome + '" content="([^"]*)"').exec(html);
  return m ? m[1] : '';
}

const vitrine = JSON.parse(ler('vitrine.json'));
const EXCLUIDOS = ['soundcloud.com/dksoundresearch', 'soundcloud.com/b0nmusiq'];
function normPerfil(u) {
  return String(u || '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '');
}
const porArtista = {};
for (const it of vitrine) {
  if (!it.url || !(it.artista || '').trim()) continue;
  if (EXCLUIDOS.includes(normPerfil(it.perfil))) continue;
  (porArtista[it.artista.trim()] = porArtista[it.artista.trim()] || []).push(it);
}
for (const nome of Object.keys(porArtista)) {
  porArtista[nome].sort((a, b) => {
    const da = a.data || '', db = b.data || '';
    if (da !== db) return da < db ? 1 : -1;
    const ta = a.titulo || '', tb = b.titulo || '';
    return ta === tb ? 0 : (ta < tb ? 1 : -1);
  });
}
const nomes = Object.keys(porArtista).sort((a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : 1);
const slugs = {};
for (const nome of nomes) slugs[nome] = slugArtista(nome);
const dirs = fs.readdirSync(path.join(RAIZ, 'artista'))
  .filter((d) => fs.existsSync(path.join(RAIZ, 'artista', d, 'index.html'))).sort();

ok(dirs.length === nomes.length && nomes.every((n) => dirs.includes(slugs[n])),
  'uma pagina por artista do vitrine.json (sem DK/b0n): ' + dirs.join(', '));
ok(!dirs.some((d) => /dk|b0n/.test(d)), 'nenhuma pasta de pagina para DK nem b0n');

function genKey(g) { return String(g || '').trim().toLowerCase(); }
const generosDe = {};
for (const nome of nomes) {
  generosDe[nome] = new Set(porArtista[nome].map((f) => genKey(f.genero)).filter(Boolean));
}

/* --- 1 a 4. Conteudo, schema e meta de cada pagina --- */
const descricoes = new Map();
const linksParaConferir = new Set();
const paginas = {};
for (const nome of nomes) {
  const slug = slugs[nome];
  const html = ler('artista/' + slug + '/index.html');
  paginas[nome] = html;
  const faixas = porArtista[nome];
  const url = 'https://cenablumenau.com.br/artista/' + slug + '/';

  ok(/<html lang="pt-BR">/.test(html), nome + ': declara pt-BR');
  ok(/<h1 class="perfil-nome">[^<]+<\/h1>/.test(html), nome + ': tem h1 com nome');
  ok(!/<noscript>/.test(html), nome + ': conteudo legivel sem JavaScript (sem noscript)');

  // Periodo: primeira e mais recente data validas.
  const datas = faixas.map((f) => f.data || '')
    .filter((d) => d && d !== '1970-01-01').sort();
  if (datas.length) {
    const antiga = dataCurta(datas[0]), recente = dataCurta(datas[datas.length - 1]);
    if (antiga === recente) {
      ok(html.includes('lançamento em ' + recente), nome + ': periodo com data unica ' + recente);
    } else {
      ok(html.includes('lançamentos de ' + antiga + ' a ' + recente),
        nome + ': periodo de ' + antiga + ' a ' + recente);
      ok(html.includes('<b>' + esc(antiga) + '</b><i>lançamento mais antigo</i>'),
        nome + ': stat de lancamento mais antigo');
    }
    ok(html.includes('<b>' + esc(recente) + '</b><i>lançamento mais recente</i>'),
      nome + ': stat de lancamento mais recente');
  }

  // Destaque: faixa mais recente com link do SoundCloud.
  const ultima = faixas[0];
  ok(html.includes('id="destaque"'), nome + ': secao de destaque existe');
  ok(html.includes(esc(ultima.url)), nome + ': destaque linka a faixa mais recente');
  const destaque = html.slice(html.indexOf('id="destaque"'), html.indexOf('id="faixas-sec"'));
  ok(destaque.includes(esc(ultima.titulo)), nome + ': destaque mostra o titulo mais recente');

  // Generos predominantes: contagem real, sem chute.
  const contagem = {};
  for (const f of faixas) {
    const k = genKey(f.genero);
    if (k) contagem[k] = (contagem[k] || 0) + 1;
  }
  const valores = Object.values(contagem);
  if (valores.length) {
    const teto = Math.max(...valores);
    const qtd = valores.filter((v) => v === teto).length;
    ok(html.includes('id="generos-sec"'), nome + ': tem secao de generos predominantes');
    const rotuloQtd = `<span>${teto} de ${faixas.length} ${faixas.length === 1 ? 'faixa' : 'faixas'}</span>`;
    ok(html.includes(rotuloQtd),
      nome + ': contagem de genero predominante (' + teto + ' de ' + faixas.length + ')');
    ok((html.match(/<li><b>[^<]+<\/b><span>/g) || []).length === qtd,
      nome + ': so os generos empatados no topo (' + qtd + ')');
  } else {
    ok(!html.includes('id="generos-sec"'), nome + ': sem genero nas faixas, sem secao de genero');
    ok(!/gênero predominante/.test(html), nome + ': nao inventa genero predominante');
  }

  // Outros artistas de <genero>: so genero compartilhado com outro artista.
  const compartilhados = nome === '' ? [] : nomes.filter((outro) =>
    outro !== nome && [...generosDe[nome]].some((g) => generosDe[outro].has(g)));
  if (compartilhados.length) {
    ok(html.includes('id="outros-genero"'), nome + ': tem secao outros artistas de <genero>');
    const bloco = html.slice(html.indexOf('id="outros-genero"'), html.indexOf('id="outros-sec"'));
    for (const outro of compartilhados) {
      ok(bloco.includes('href="../' + slugs[outro] + '/"'),
        nome + ': linka outro artista de genero compartilhado (' + outro + ')');
      linksParaConferir.add('artista/' + slug + '/../' + slugs[outro] + '/');
    }
    ok(!/dksoundresearch|b0nmusiq/.test(bloco), nome + ': DK e b0n fora de outros por genero');
  } else {
    ok(!html.includes('id="outros-genero"'), nome + ': sem genero compartilhado, sem secao vazia');
  }

  // Breadcrumb visivel.
  ok(html.includes('href="../../index.html">Home</a>'), nome + ': breadcrumb com Home');
  ok(html.includes('href="../../artista.html">Artistas</a>'), nome + ': breadcrumb com Artistas');
  ok(html.includes('<span aria-current="page">' + esc(nome) + '</span>'),
    nome + ': breadcrumb com o nome');
  linksParaConferir.add('artista/' + slug + '/../../index.html');
  linksParaConferir.add('artista/' + slug + '/../../artista.html');

  // Title/description/canonical/OG/Twitter proprios; description unica.
  const desc = metaContent(html, 'name', 'description');
  ok(desc.length >= 40, nome + ': tem description');
  ok(desc.includes(esc(metaContent(html, 'property', 'og:title').replace(/ — Cena Blumenau$/, ''))),
    nome + ': description cita o nome');
  ok(!/de Blumenau e região/.test(desc), nome + ': description sem o molde antigo');
  ok(!descricoes.has(desc), nome + ': description unica (nao repete a de ' +
    (descricoes.get(desc) || '?') + ')');
  descricoes.set(desc, nome);
  ok(metaContent(html, 'property', 'og:description') === desc, nome + ': og:description igual');
  ok(metaContent(html, 'name', 'twitter:description') === desc, nome + ': twitter:description igual');
  ok(html.includes('<link rel="canonical" href="' + url + '">'), nome + ': canonical proprio');
  ok(metaContent(html, 'property', 'og:url') === url, nome + ': og:url proprio');

  // JSON-LD: MusicGroup @id estavel, byArtist referenciando, BreadcrumbList.
  const ld = jsonLd(html);
  ok(!!ld && ld['@context'] === 'https://schema.org', nome + ': JSON-LD faz parse');
  if (ld) {
    const grafo = ld['@graph'] || [];
    const grupo = grafo.find((x) => x['@type'] === 'MusicGroup' && x.name === nome);
    const recs = grafo.filter((x) => x['@type'] === 'MusicRecording');
    const trilha = grafo.find((x) => x['@type'] === 'BreadcrumbList');
    ok(!!grupo, nome + ': MusicGroup no JSON-LD');
    ok(!!grupo && grupo['@id'] === url + '#artista', nome + ': MusicGroup com @id estavel');
    ok(!!grupo && Array.isArray(grupo.sameAs) && grupo.sameAs[0] === ultima.perfil,
      nome + ': MusicGroup mantem sameAs do SoundCloud');
    ok(recs.length === faixas.length, nome + ': um MusicRecording por faixa (' + recs.length + ')');
    ok(recs.every((r) => r.byArtist && r.byArtist['@id'] === (grupo && grupo['@id'])),
      nome + ': byArtist referencia o @id do MusicGroup');
    ok(recs.every((r) => r.byArtist && r.byArtist['@type'] === 'MusicGroup'),
      nome + ': byArtist continua MusicGroup');
    ok(!!trilha, nome + ': BreadcrumbList no JSON-LD');
    if (trilha) {
      const itens = trilha.itemListElement || [];
      ok(itens.length === 3 && itens[0].name === 'Home' && itens[1].name === 'Artistas' &&
        itens[2].name === nome, nome + ': trilha Home -> Artistas -> Nome');
      ok(itens[0] && itens[0].item === 'https://cenablumenau.com.br/', nome + ': trilha Home = site');
      ok(itens[1] && itens[1].item === 'https://cenablumenau.com.br/artista.html',
        nome + ': trilha Artistas = /artista.html');
      ok(itens[2] && itens[2].item === url, nome + ': trilha Nome = pagina do artista');
    }
    if (valores.length === 0) {
      ok(grupo && !('genre' in grupo), nome + ': sem genre inventado no MusicGroup');
    }
  }

  // Links internos da pagina existem em disco (relativos ao arquivo).
  const base = path.join(RAIZ, 'artista', slug);
  for (const m of html.matchAll(/href="([^"]+)"/g)) {
    const href = m[1];
    if (/^(https?:|mailto:|data:|#)/.test(href)) continue;
    const alvo = path.normalize(path.join(base, href.split('#')[0].split('?')[0]));
    ok(fs.existsSync(alvo), nome + ': link interno existe (' + href + ')');
  }
  // Nome de DK/b0n nunca aparece como artista.
  ok(!/>DK</.test(html) && !/>b0n</.test(html), nome + ': sem link de artista DK/b0n');
}

/* --- 5. Sitemap continua valido, sem query, com as mesmas URLs de artista --- */
const sitemap = ler('sitemap.xml');
const xml = spawnSync('python3', ['-c',
  'import json, xml.etree.ElementTree as ET\n' +
  'r = ET.parse("sitemap.xml").getroot()\n' +
  'ns = "{http://www.sitemaps.org/schemas/sitemap/0.9}"\n' +
  'print(json.dumps([u.find(ns + "loc").text for u in r.findall(ns + "url")]))\n'],
  { cwd: RAIZ, encoding: 'utf8' });
ok(xml.status === 0, 'sitemap.xml faz parse como XML valido');
let locs = [];
if (xml.status === 0) locs = JSON.parse(xml.stdout);
ok(locs.length > 0 && !locs.some((l) => l.includes('?')), 'sitemap segue sem query');
const urlsArtista = locs.filter((l) => l.includes('/artista/'));
ok(urlsArtista.length === nomes.length &&
  nomes.every((n) => urlsArtista.includes('https://cenablumenau.com.br/artista/' + slugs[n] + '/')),
  'sitemap lista as mesmas paginas de artista');
ok(sitemap.includes('enviar-evento.html'), 'sitemap segue com enviar-evento.html');

/* --- 6. Casos sinteticos no gerador (Python) --- */
const sintetico = spawnSync('python3', ['-c', `
import json, re
import gerar_vitrine as g

def faixa(artista, perfil, data, genero="", titulo="T", url=None, capa="", duracao=0):
    return {"artista": artista, "perfil": perfil, "data": data, "genero": genero,
            "titulo": titulo, "url": url or ("https://soundcloud.com/x/" + artista.replace(" ", "-")),
            "capa": capa, "duracao": duracao, "avatar": ""}

# Contagem agrupa variante de caixa e espaco e ignora faixa sem genero.
cont = g._generos_com_contagem([
    {"genero": "Minimal Deep-Tech"}, {"genero": "Minimal deep-tech"},
    {"genero": "Minimal Deep-Tech"}, {"genero": ""}, {}])
assert cont == [("Minimal Deep-Tech", "minimal deep-tech", 3)], cont
assert g._generos_predominantes(cont) == cont
empate = g._generos_com_contagem([{"genero": "House"}, {"genero": "Disco"}, {"genero": "house"}])
pred = g._generos_predominantes(empate)
assert [p[0] for p in pred] == ["House"], pred
assert g._generos_predominantes([]) == []
assert g._datas_de_lancamento([{"data": "1970-01-01"}, {"data": "2026-02-01"}, {"data": ""},
                               {"data": "2025-12-31"}]) == ["2025-12-31", "2026-02-01"]

v = [
    faixa("Ana <b>", None, "2026-05-01", "House", "Última <faixa>", "https://soundcloud.com/ana/u1", duracao=61000),
    faixa("Ana <b>", None, "2026-01-10", "", "Antiga"),
    faixa("Beto", None, "2025-03-03", "house", "B1"),
    faixa("Sem Genero", None, "2026-02-02", "", "S1"),
    faixa("DK", "https://soundcloud.com/dksoundresearch", "2026-06-01", "House", "DK1"),
    faixa("b0n", "https://soundcloud.com/b0nmusiq", "2026-06-02", "House", "b0n1"),
]
por = g._artistas_com_paginas(v)
assert sorted(por) == ["Ana <b>", "Beto", "Sem Genero"], sorted(por)
slugs = g.slugs_de_artistas(list(por))
assert g._outros_por_genero("Ana <b>", por["Ana <b>"], por) == [("House", ["Beto"])]
assert g._outros_por_genero("Sem Genero", por["Sem Genero"], por) == []
assert g._outros_por_genero("Beto", por["Beto"], por) == [("house", ["Ana <b>"])]

html = g.gerar_pagina_artista("Ana <b>", slugs["Ana <b>"], slugs, por["Ana <b>"], por)
visivel = re.sub(r'<script.*?</script>', '', html, flags=re.S)
assert "Ana &lt;b&gt;" in visivel and "Ana <b>" not in visivel, "escape do nome"
assert "Ana <b>" in html, "nome no JSON-LD"
assert "Última &lt;faixa&gt;" in html, "escape do titulo"
assert "2 faixas na cena · lançamentos de 10 jan 2026 a 1 mai 2026." in html
assert '<span>1 de 2 faixas</span>' in html, "predominante conta so faixa com genero"
assert "Outros artistas de House" in html and 'href="../beto/"' in html
assert ">DK<" not in html and ">b0n<" not in html and "dksoundresearch" not in html

sem_gen = g.gerar_pagina_artista("Sem Genero", slugs["Sem Genero"], slugs, por["Sem Genero"], por)
assert 'id="generos-sec"' not in sem_gen and "Gênero predominante" not in sem_gen
assert 'id="outros-genero"' not in sem_gen
assert "1 faixa na cena · lançamento em 2 fev 2026." in sem_gen

ld = json.loads(re.search(r'<script type="application/ld\\+json">\\n(.*?)\\n</script>', html, re.S).group(1))
grupo = [x for x in ld["@graph"] if x.get("@type") == "MusicGroup"][0]
recs = [x for x in ld["@graph"] if x.get("@type") == "MusicRecording"]
trilha = [x for x in ld["@graph"] if x.get("@type") == "BreadcrumbList"][0]
assert grupo["@id"].endswith("#artista")
assert all(r["byArtist"]["@id"] == grupo["@id"] for r in recs)
assert [i["name"] for i in trilha["itemListElement"]] == ["Home", "Artistas", "Ana <b>"]

print("SINTETICO OK")
`], { cwd: RAIZ, encoding: 'utf8' });
ok(sintetico.status === 0 && sintetico.stdout.includes('SINTETICO OK'),
  'casos sinteticos do gerador passaram: ' +
  (sintetico.stdout + sintetico.stderr).trim().slice(-400));

/* --- HTTP local: paginas de artista e links internos respondem 200 --- */
function subirServidor(porta) {
  return new Promise((resolve, reject) => {
    const proc = spawn('python3', ['-m', 'http.server', String(porta), '--bind', '127.0.0.1'],
      { cwd: RAIZ, stdio: 'ignore' });
    const prazo = Date.now() + 8000;
    (function tentar() {
      const req = http.get({ host: '127.0.0.1', port: porta, path: '/' }, (res) => {
        res.resume();
        resolve(proc);
      });
      req.on('error', () => {
        if (Date.now() > prazo) { proc.kill(); reject(new Error('servidor nao subiu')); return; }
        setTimeout(tentar, 120);
      });
    })();
  });
}
function statusHttp(porta, caminho) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: porta, path: caminho }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error', () => resolve(0));
  });
}

(async () => {
  const porta = 8792;
  let servidor;
  try {
    servidor = await subirServidor(porta);
  } catch (e) {
    ok(false, 'servidor HTTP local subiu: ' + e.message);
  }
  if (servidor) {
    for (const loc of urlsArtista) {
      const caminho = '/' + loc.replace('https://cenablumenau.com.br/', '');
      const st = await statusHttp(porta, caminho);
      ok(st === 200, 'pagina de artista responde 200: ' + caminho + ' (' + st + ')');
    }
    for (const slug of dirs) {
      const html = paginas[nomes.find((n) => slugs[n] === slug)] || '';
      for (const m of html.matchAll(/href="(\.\.\/[^"]*|\.\.\/\.\.\/[^"]*)"/g)) {
        const href = m[1].split('#')[0];
        const resolvido = path.posix.normalize('/artista/' + slug + '/' + href);
        const destino = resolvido.endsWith('/') ? resolvido + 'index.html' : resolvido;
        const st = await statusHttp(porta, destino);
        ok(st === 200, 'link interno de artista/' + slug + '/ responde 200: ' + href + ' (' + st + ')');
      }
    }
    servidor.kill();
  }

  if (falhas) {
    console.error('\n' + falhas + ' de ' + total + ' verificacoes falharam.');
    process.exit(1);
  }
  console.log('TUDO OK — ' + total + ' verificacoes da pagina de artista enriquecida passaram.');
})();
