/* Teste da agenda estatica + schema Event (Tarefa 6, SEO T1).
 *
 * O que ele protege:
 *  1. index.html tem a agenda estatica entre os marcadores AGENDA:INICIO/FIM
 *     (nao mais o <noscript> velho): sem JavaScript a home mostra so os
 *     eventos futuros de eventos.json que a curadoria libera.
 *  2. O JSON-LD Event (AGENDA-LD) faz parse, tem um Event por evento
 *     futuro, startDate/endDate com -03:00, location vinda de casas.json,
 *     performer so com lineup confirmado, offers.url sem preco inventado.
 *  3. Nenhum evento passado do <noscript> antigo sobrou no HTML.
 *  4. Casos sinteticos no gerador (Python): passado fora, curadoria valendo,
 *     virada de noite no endDate, casa desconhecida sem endereco inventado,
 *     escape de HTML e agenda vazia.
 *
 * Rodar: node test_agenda_estatica.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const Curadoria = require('./curadoria.js');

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
function hojeSaoPaulo() {
  return new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

const html = ler('index.html');
const casas = JSON.parse(ler('casas.json')).casas;
const eventos = JSON.parse(ler('eventos.json'));
const hoje = hojeSaoPaulo();

/* --- 1. Marcadores e fim do noscript velho --- */
const ini = html.indexOf('<!-- AGENDA:INICIO -->');
const fim = html.indexOf('<!-- AGENDA:FIM -->');
ok(ini !== -1 && fim !== -1 && fim > ini, 'index.html tem os marcadores AGENDA:INICIO/FIM');
const blocoAgenda = html.slice(ini, fim);
ok(blocoAgenda.indexOf('<article class="evento">') !== -1, 'bloco AGENDA tem artigo estatico');
const posLista = html.indexOf('id="agenda-lista"');
ok(posLista !== -1 && posLista < ini, 'marcadores estao dentro de #agenda-lista');
const posSecao = html.lastIndexOf('<section', posLista);
ok(html.slice(posSecao, posLista).indexOf('id="agenda"') !== -1, 'marcadores estao na secao #agenda');
for (const velho of ['Intelectro 05/12', 'MINILAB apresenta HOLZ²', 'Involvers Label — Chapter One']) {
  ok(blocoAgenda.indexOf(velho) === -1, 'evento velho do noscript sumiu da agenda: ' + velho);
}
ok(!/<noscript>[\s\S]*?class="evento"[\s\S]*?<\/noscript>/.test(html),
  'nao existe mais agenda dentro de <noscript>');

/* --- 2. JSON-LD Event --- */
const mld = /<!-- AGENDA-LD:INICIO -->\n([\s\S]*?)\n<!-- AGENDA-LD:FIM -->/.exec(html);
ok(!!mld, 'index.html tem bloco AGENDA-LD');
let grafo = [];
if (mld) {
  const ms = /<script type="application\/ld\+json">\n([\s\S]*?)\n<\/script>/.exec(mld[1]);
  ok(!!ms, 'AGENDA-LD contem um unico script ld+json');
  if (ms) {
    let dados = null;
    try {
      dados = JSON.parse(ms[1]);
    } catch (e) {
      ok(false, 'JSON-LD Event faz parse sem erro: ' + e.message);
    }
    if (dados) {
      ok(dados['@context'] === 'https://schema.org', 'JSON-LD Event declara @context schema.org');
      ok(Array.isArray(dados['@graph']), 'JSON-LD Event tem @graph');
      grafo = dados['@graph'] || [];
    }
  }
  ok(mld[1].indexOf('"price"') === -1 && mld[1].indexOf('"priceCurrency"') === -1,
    'JSON-LD Event nao inventa preco (sem price/priceCurrency)');
}

const permitidos = Curadoria.filtrarEventos(casas, eventos).permitidos;
const futuros = Curadoria.eventosFuturos(permitidos, hoje)
  .sort((a, b) => (String(a.data) < String(b.data) ? -1 : String(a.data) > String(b.data) ? 1 : 0));

ok(grafo.length === futuros.length,
  'um Event por evento futuro permitido (' + grafo.length + ' de ' + futuros.length + ')');
ok(grafo.every((ev) => ev['@type'] === 'Event'), 'todo item do grafo e @type Event');
for (const ev of grafo) {
  ok(typeof ev.name === 'string' && ev.name.length > 0, 'Event tem name');
  ok(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}-03:00)?$/.test(ev.startDate || ''),
    'Event startDate valido com fuso -03:00: ' + ev.startDate);
  ok(String(ev.startDate || '').slice(0, 10) >= hoje, 'Event e de hoje em diante: ' + ev.name);
  if (ev.endDate) {
    ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}-03:00$/.test(ev.endDate),
      'Event endDate com fuso -03:00: ' + ev.endDate);
  }
  ok(ev.location && ev.location['@type'] === 'Place' && ev.location.name,
    'Event tem location (Place) com nome');
  for (const p of ev.performer || []) {
    ok(!/confirmar/i.test(p.name || ''), 'performer nao inclui lacuna "a confirmar"');
  }
  if (ev.offers) {
    ok(ev.offers['@type'] === 'Offer' && /^https:\/\//.test(ev.offers.url || ''),
      'offers tem @type Offer e url https: ' + ev.name);
    ok(ev.offers.price === undefined && ev.offers.priceCurrency === undefined,
      'offers sem preco inventado: ' + ev.name);
  }
}

/* --- 3. HTML estatico: mesmos eventos futuros, na mesma ordem --- */
const artigos = blocoAgenda.match(/<article class="evento">/g) || [];
ok(artigos.length === futuros.length,
  'HTML estatico tem um artigo por evento futuro (' + artigos.length + ' de ' + futuros.length + ')');
let ultimaData = '';
let posAnterior = -1;
for (const ev of futuros) {
  const pos = blocoAgenda.indexOf(ev.titulo);
  ok(pos !== -1, 'evento futuro aparece no HTML estatico: ' + ev.titulo);
  ok(pos > posAnterior, 'eventos em data crescente, ordem do eventos.json: ' + ev.titulo);
  posAnterior = pos;
  ultimaData = ev.data;
  ok(Curadoria.eventoPodeDivulgar(casas, ev), 'evento estatico respeita a curadoria: ' + ev.titulo);
}
for (const ev of eventos) {
  if (String(ev.data) < hoje) {
    ok(blocoAgenda.indexOf(ev.titulo) === -1, 'evento passado fora do HTML estatico: ' + ev.titulo);
  }
}
ok(!/inside/i.test(blocoAgenda), 'HTML estatico nao cita INSIDE (casa bloqueada)');
ok(html.indexOf('Carregando agenda…') === -1 || !/id="agenda-count"[^>]*>Carregando agenda…/.test(html),
  'contagem da agenda nao fica mais presa em "Carregando agenda…" sem JS');

/* --- 4. Casos sinteticos no gerador (Python) --- */
const py = String.raw`
import json, os, tempfile
import gerar_vitrine as g

casas = [
    {"id": "dock", "nome": "DOCK", "endereco": "Rua A, 1, Blumenau/SC", "status": "divulgar"},
    {"id": "don", "nome": "Don Under Club", "endereco": "Rua B, 2, Blumenau/SC", "status": "divulgar_eletronico"},
    {"id": "inside", "nome": "INSIDE CLUB", "endereco": "Rua C, 3, Blumenau/SC", "status": "nao_divulgar"},
]
hoje = "2026-12-21"
eventos = [
    {"casa_id": "dock", "titulo": "Passado", "data": "2026-12-20", "hora_inicio": "21:00",
     "hora_fim": "04:00", "lineup": ["DJ X"], "ingresso_url": "https://ex.com/p", "fonte": "https://ex.com/p"},
    {"casa_id": "dock", "titulo": "Virada", "data": "2026-12-21", "hora_inicio": "21:00",
     "hora_fim": "04:00", "lineup": ["DJ A", "Lineup a confirmar"],
     "ingresso_url": "https://ex.com/i", "fonte": "https://ex.com/i"},
    {"casa_id": "dock", "titulo": "Outro dia", "data": "2026-12-25", "hora_inicio": "22:00",
     "hora_fim": None, "lineup": [], "ingresso_url": "", "fonte": ""},
    {"casa_id": "don", "titulo": "Don sem marca", "data": "2026-12-22", "hora_inicio": "22:00",
     "lineup": ["DJ B"], "ingresso_url": "https://ex.com/b"},
    {"casa_id": "don", "titulo": "Don eletronico", "data": "2026-12-23", "eletronico": True,
     "hora_inicio": "", "lineup": [], "ingresso_url": ""},
    {"casa_id": "inside", "titulo": "INSIDE nao entra", "data": "2026-12-24",
     "hora_inicio": "22:00", "lineup": ["DJ C"], "ingresso_url": "https://ex.com/c"},
    {"casa_id": "casa-desconhecida", "titulo": "Desconhecida nao entra", "data": "2026-12-24",
     "hora_inicio": "22:00", "lineup": ["DJ D"], "ingresso_url": "https://ex.com/d"},
]
lista = g.eventos_da_agenda(eventos, casas, hoje)
titulos = [e["titulo"] for e in lista]
assert titulos == ["Virada", "Don eletronico", "Outro dia"], titulos

html = g.gerar_agenda_html(eventos, casas, hoje)
assert "Passado" not in html
assert "INSIDE" not in html and "Desconhecida" not in html and "Don sem marca" not in html
assert html.index("Virada") < html.index("Don eletronico") < html.index("Outro dia")
assert "21:00–04:00" in html

ld = g.gerar_agenda_json_ld(eventos, casas, hoje)
dados = json.loads(ld.split(">", 1)[1].rsplit("</script>", 1)[0].strip())
grafo = dados["@graph"]
assert len(grafo) == 3
virada = grafo[0]
assert virada["startDate"] == "2026-12-21T21:00:00-03:00", virada
assert virada["endDate"] == "2026-12-22T04:00:00-03:00", virada
assert virada["location"]["name"] == "DOCK" and virada["location"]["address"].startswith("Rua A")
assert [p["name"] for p in virada["performer"]] == ["DJ A"], virada["performer"]
assert virada["offers"] == {"@type": "Offer", "url": "https://ex.com/i"}, virada["offers"]
assert "price" not in json.dumps(dados)

don = grafo[1]
assert don["startDate"] == "2026-12-23", don  # sem hora: so a data, sem inventar hora
assert "endDate" not in don and "performer" not in don and "offers" not in don

outro = grafo[2]
assert outro["startDate"] == "2026-12-25T22:00:00-03:00" and "endDate" not in outro
assert "offers" not in outro

# Casa desconhecida direto no helper: so o dado do evento, sem endereco inventado.
sem_casa = g.json_ld_evento({"casa_id": "casa-x", "titulo": "Sem casa", "data": "2027-01-01",
                             "ingresso_url": ""}, None)
assert sem_casa["location"] == {"@type": "Place", "name": "casa-x"}, sem_casa

# Escape: titulo com HTML nunca vira tag.
sujo = g.gerar_agenda_html([{"casa_id": "dock", "titulo": "<script>alert(1)</script>",
                             "data": "2027-01-02", "lineup": []}], casas, hoje)
assert "<script>alert" not in sujo and "&lt;script&gt;" in sujo

# Agenda vazia: mensagem do site, JSON-LD nao gravado.
assert "Nada na agenda por aqui" in g.gerar_agenda_html([], casas, hoje)
assert g.gerar_agenda_json_ld([], casas, hoje) == ""

# gravacao no arquivo entre marcadores e contagem
with tempfile.TemporaryDirectory() as d:
    pag = os.path.join(d, "index.html")
    open(pag, "w", encoding="utf-8").write(
        '<span id="agenda-count" role="status">Carregando agenda…</span>'
        '<div id="agenda-lista"><!-- AGENDA:INICIO -->\n<!-- AGENDA:FIM --></div>'
        '<!-- AGENDA-LD:INICIO -->\n<!-- AGENDA-LD:FIM -->')
    ev_path = os.path.join(d, "eventos.json")
    json.dump(eventos, open(ev_path, "w", encoding="utf-8"))
    ca_path = os.path.join(d, "casas.json")
    json.dump({"casas": casas}, open(ca_path, "w", encoding="utf-8"))
    saida = g.gravar_agenda_estatica(pagina_path=pag, eventos_path=ev_path,
                                     casas_path=ca_path, hoje=hoje)
    escrito = open(pag, encoding="utf-8").read()
    assert len(saida) == 3
    assert "3 eventos · só casas com divulgação liberada." in escrito, escrito
    assert "Virada" in escrito and "Passado" not in escrito
    assert '"@type": "Event"' in escrito

print("PY OK")
`;

const r = spawnSync('python3', ['-c', py], { cwd: RAIZ, encoding: 'utf8' });
ok(r.status === 0, 'casos sinteticos do gerador (Python) passam: ' + (r.stderr || r.stdout || '').slice(0, 600));

if (falhas) {
  console.error('\n' + falhas + ' de ' + total + ' verificacoes falharam.');
  process.exit(1);
}
console.log('TUDO OK — ' + total + ' verificacoes da agenda estatica e do schema Event passaram.');
