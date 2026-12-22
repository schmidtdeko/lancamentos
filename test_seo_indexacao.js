/* Teste da higiene de indexacao (Tarefa 7, SEO T2).
 *
 * O que ele protege:
 *  1. sitemap.xml valido, sem query, sem pagina noindex/admin/saude/remover/404,
 *     com enviar-evento.html e exatamente as URLs de artista que existem em
 *     disco; a lista fixa do gerador inclui enviar-evento.html (senao a
 *     coleta diaria reescreve o sitemap e apaga a URL).
 *  2. artista.html e indice de artistas com title/description proprios, um
 *     unico <h1>, lista estatica linkando cada /artista/<slug>/ atual, sem
 *     DK/b0n, sem o <noscript> velho, e o redirect ?artista=<nome> intacto.
 *  3. 404.html existe na raiz, em portugues, com links absolutos para home,
 *     agenda e artistas, e nao entra no sitemap.
 *  4. Toda URL do sitemap e os links da 404 respondem 200 no repo local.
 *  5. Casos sinteticos no gerador (Python): lista do indice escapada e sem
 *     DK/b0n, marcador ausente nao destroi o HTML, sitemap sintetico idempotente.
 *
 * Rodar: node test_seo_indexacao.js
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
function py(script) {
  return spawnSync('python3', ['-c', script], { cwd: RAIZ, encoding: 'utf8' });
}

/* --- 1. Sitemap --- */
const sitemap = ler('sitemap.xml');
const pyParse = py(
  'import json, sys, xml.etree.ElementTree as ET\n' +
  'raiz = ET.parse("sitemap.xml").getroot()\n' +
  'ns = "{http://www.sitemaps.org/schemas/sitemap/0.9}"\n' +
  'locs = [u.find(ns + "loc").text for u in raiz.findall(ns + "url")]\n' +
  'print(json.dumps({"tag": raiz.tag, "locs": locs}))\n');
ok(pyParse.status === 0, 'sitemap.xml faz parse como XML valido: ' + pyParse.stderr.trim());
let locs = [];
if (pyParse.status === 0) {
  const dados = JSON.parse(pyParse.stdout);
  ok(dados.tag === '{http://www.sitemaps.org/schemas/sitemap/0.9}urlset',
    'sitemap.xml tem urlset no namespace padrao');
  locs = dados.locs;
}
ok(locs.length > 0, 'sitemap.xml tem URLs');
ok(new Set(locs).size === locs.length, 'sitemap.xml sem URL duplicada');
for (const loc of locs) {
  ok(!loc.includes('?'), 'URL do sitemap sem query: ' + loc);
  ok(loc.startsWith('https://cenablumenau.com.br/'), 'URL do sitemap no dominio certo: ' + loc);
}
for (const fora of ['admin.html', 'saude.html', 'remover.html', '404.html', 'index.html']) {
  ok(!locs.some((u) => u.endsWith('/' + fora)),
    'sitemap.xml nao lista ' + fora);
}
function arquivoLocal(loc) {
  const caminho = loc.replace('https://cenablumenau.com.br/', '');
  if (caminho === '') return 'index.html';
  if (caminho.endsWith('/')) return caminho + 'index.html';
  return caminho;
}
for (const loc of locs) {
  ok(fs.existsSync(path.join(RAIZ, arquivoLocal(loc))),
    'URL do sitemap tem arquivo local: ' + loc);
}
ok(locs.includes('https://cenablumenau.com.br/enviar-evento.html'),
  'sitemap.xml inclui enviar-evento.html');
const gerador = ler('gerar_vitrine.py');
ok(gerador.includes('SITE_URL + "enviar-evento.html"'),
  'gerador inclui enviar-evento.html na lista fixa do sitemap');

const dirsArtista = fs.readdirSync(path.join(RAIZ, 'artista'))
  .filter((d) => fs.existsSync(path.join(RAIZ, 'artista', d, 'index.html')))
  .sort();
const urlsArtista = locs.filter((u) => u.includes('/artista/'));
ok(urlsArtista.length === dirsArtista.length &&
  dirsArtista.every((d) => urlsArtista.includes('https://cenablumenau.com.br/artista/' + d + '/')),
  'URLs de artista do sitemap batem com as pastas em artista/');
ok(!urlsArtista.some((u) => /dksoundresearch|b0nmusiq|\/dk\/|\/b0n\//.test(u)),
  'sitemap.xml nao tem pagina de DK nem de b0n');

/* --- 2. artista.html como indice --- */
const art = ler('artista.html');
ok(/<title>Artistas — Cena Blumenau<\/title>/.test(art), 'artista.html tem title proprio de indice');
ok(/<meta name="description" content="[^"]{40,}">/.test(art), 'artista.html tem description propria');
ok(art.includes('property="og:title" content="Artistas — Cena Blumenau"'), 'artista.html tem og:title proprio');
ok(!art.includes('Perfil — Cena Blumenau'), 'artista.html nao usa mais o title generico Perfil');
ok((art.match(/<h1\b/g) || []).length === 1, 'artista.html tem exatamente um <h1>');
ok(art.includes('<link rel="canonical" href="https://cenablumenau.com.br/artista.html">'),
  'artista.html mantem canonical para si mesma');
ok(!/<noscript>[\s\S]*?precisa de JavaScript[\s\S]*?<\/noscript>/.test(art),
  'artista.html sem o <noscript> antigo de "precisa de JavaScript"');

const marcIni = art.indexOf('<!-- ARTISTAS:INICIO -->');
const marcFim = art.indexOf('<!-- ARTISTAS:FIM -->');
ok(marcIni !== -1 && marcFim !== -1 && marcFim > marcIni,
  'artista.html tem os marcadores ARTISTAS:INICIO/FIM');
const blocoIndice = art.slice(marcIni, marcFim);
const linksIndice = [...blocoIndice.matchAll(/href="artista\/([a-z0-9-]+)\/"/g)].map((m) => m[1]);
ok(linksIndice.length === dirsArtista.length,
  'indice de artistas linka a mesma quantidade de artistas que existem em disco');
ok(dirsArtista.every((d) => linksIndice.includes(d)),
  'indice de artistas linka todos os /artista/<slug>/ atuais');
for (const slug of linksIndice) {
  ok(fs.existsSync(path.join(RAIZ, 'artista', slug, 'index.html')),
    'link do indice tem pagina local: artista/' + slug + '/');
}
ok(!linksIndice.some((s) => /dk|b0n/.test(s)), 'indice de artistas sem DK e sem b0n');
ok(art.includes('id="indice-artistas"'), 'artista.html tem a secao #indice-artistas');

/* Redirect do link antigo: mesma regra de slug do gerador. */
function slugArtista(nome) {
  return String(nome).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'artista';
}
const vitrine = JSON.parse(ler('vitrine.json'));
const nomes = [...new Set(vitrine.map((i) => i.artista))];
ok(art.includes('location.replace(urlArtista(nome))'),
  'artista.html continua redirecionando ?artista=<nome> para /artista/<slug>/');
ok(art.includes("if (!alvo) return;"),
  'artista.html sem ?artista= nao esconde o indice nem mostra "nao encontrado"');
for (const nome of nomes) {
  ok(dirsArtista.includes(slugArtista(nome)),
    'slug do redirect existe em disco para ' + nome);
}
ok(art.includes('mostrarIndice(); mostrarNaoEncontrado();'),
  'artista.html com ?artista= inexistente mantem o indice visivel');

/* --- 3. 404.html --- */
ok(fs.existsSync(path.join(RAIZ, '404.html')), '404.html existe na raiz');
const pagina404 = ler('404.html');
ok(/<html lang="pt-BR">/.test(pagina404), '404.html declara pt-BR');
ok(/<title>[^<]+Cena Blumenau<\/title>/.test(pagina404), '404.html tem title proprio');
ok((pagina404.match(/<h1\b/g) || []).length === 1, '404.html tem um <h1>');
ok(pagina404.includes('href="/"'), '404.html linka para a home');
ok(pagina404.includes('href="/#agenda"'), '404.html linka para a agenda');
ok(pagina404.includes('href="/artista.html"'), '404.html linka para artistas');
const hrefs404 = [...pagina404.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
for (const href of hrefs404) {
  if (/^(https?:|mailto:|data:)/.test(href)) continue;
  ok(href.startsWith('/'), 'link da 404 e absoluto na raiz: ' + href);
  const [caminho, ancora] = href.split('#');
  const destino = caminho === '/' ? 'index.html' : caminho.replace(/^\//, '');
  ok(fs.existsSync(path.join(RAIZ, destino)), 'link da 404 existe localmente: ' + href);
  if (ancora) {
    const htmlDestino = ler(destino);
    ok(new RegExp('\\bid="' + ancora + '"').test(htmlDestino),
      'ancora do link da 404 existe: ' + href);
  }
}
ok(!locs.some((u) => u.endsWith('/404.html')), '404.html nao entra no sitemap');

/* --- 5. Casos sinteticos no gerador (Python) --- */
const sintetico = py(`
import contextlib, io, json, os, shutil, tempfile, xml.etree.ElementTree as ET
import gerar_vitrine as g

def faixa(artista, perfil, data, titulo="T"):
    return {"artista": artista, "perfil": perfil, "data": data, "titulo": titulo,
            "url": "https://soundcloud.com/x/" + titulo}

vitrine = [
    faixa("Zeta", "https://soundcloud.com/zeta", "2026-01-02"),
    faixa("Ana <b>", "https://soundcloud.com/ana", "2026-05-01"),
    faixa("DK", "https://soundcloud.com/dksoundresearch", "2026-06-01"),
    faixa("b0n", "https://soundcloud.com/b0nmusiq", "2026-06-02"),
]
html_indice = g.indice_de_artistas_html(vitrine)
assert 'href="artista/ana-b/"' in html_indice, html_indice
assert '&lt;b&gt;' in html_indice and '<b>' not in html_indice, html_indice
assert html_indice.index("Ana") < html_indice.index("Zeta"), "ordem alfabetica"
assert "DK" not in html_indice and "b0n" not in html_indice, html_indice
assert g.indice_de_artistas_html([]) == ""

tmp = tempfile.mkdtemp()
try:
    alvo = os.path.join(tmp, "artista.html")
    shutil.copy(g.PAGINA_ARTISTAS, alvo)
    g.gravar_indice_de_artistas(vitrine, alvo)
    conteudo = open(alvo, encoding="utf-8").read()
    assert conteudo.count("artista/ana-b/") == 1, "indice gravado"
    g.gravar_indice_de_artistas(vitrine, alvo)
    assert open(alvo, encoding="utf-8").read() == conteudo, "idempotente"

    sem_marca = os.path.join(tmp, "sem-marca.html")
    open(sem_marca, "w", encoding="utf-8").write("<html>sem marcador</html>")
    saida = io.StringIO()
    with contextlib.redirect_stdout(saida):
        g.gravar_indice_de_artistas(vitrine, sem_marca)
    assert open(sem_marca, encoding="utf-8").read() == "<html>sem marcador</html>", "marcador ausente nao mexe"
    assert "Marcador ausente" in saida.getvalue(), "marcador ausente avisa"

    cwd = os.getcwd()
    os.chdir(tmp)
    try:
        g.gravar_arquivos_de_busca(vitrine)
        xml1 = open("sitemap.xml", encoding="utf-8").read()
        g.gravar_arquivos_de_busca(vitrine)
        xml2 = open("sitemap.xml", encoding="utf-8").read()
        assert xml1 == xml2, "sitemap sintetico idempotente"
        raiz = ET.fromstring(xml1)
        ns = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
        locs = [u.find(ns + "loc").text for u in raiz.findall(ns + "url")]
        assert "https://cenablumenau.com.br/enviar-evento.html" in locs, locs
        assert "https://cenablumenau.com.br/artista/ana-b/" in locs, locs
        assert "https://cenablumenau.com.br/artista/zeta/" in locs, locs
        assert not any("dk" in l or "b0n" in l for l in locs), locs
        assert not any("?" in l for l in locs), locs
        assert not any(l.endswith("404.html") or l.endswith("remover.html") for l in locs), locs
    finally:
        os.chdir(cwd)
finally:
    shutil.rmtree(tmp)

print("SINTETICO OK")
`);
ok(sintetico.status === 0 && sintetico.stdout.includes('SINTETICO OK'),
  'casos sinteticos do gerador passaram: ' + (sintetico.stdout + sintetico.stderr).trim().slice(-300));

/* --- 4. HTTP local: tudo responde 200 --- */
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
function status(porta, caminho) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: porta, path: caminho }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error', () => resolve(0));
  });
}

(async () => {
  const porta = 8791;
  let servidor;
  try {
    servidor = await subirServidor(porta);
  } catch (e) {
    ok(false, 'servidor HTTP local subiu: ' + e.message);
  }
  if (servidor) {
    for (const loc of locs) {
      const caminho = '/' + loc.replace('https://cenablumenau.com.br/', '');
      const st = await status(porta, caminho);
      ok(st === 200, 'sitemap URL responde 200 localmente: ' + caminho + ' (' + st + ')');
    }
    for (const caminho of ['/artista.html', '/artista.html?artista=Zoher', '/404.html', '/']) {
      const st = await status(porta, caminho);
      ok(st === 200, 'pagina responde 200 localmente: ' + caminho + ' (' + st + ')');
    }
    servidor.kill();
  }

  if (falhas) {
    console.error('\n' + falhas + ' de ' + total + ' verificacoes falharam.');
    process.exit(1);
  }
  console.log('TUDO OK — ' + total + ' verificacoes de indexacao passaram.');
})();
