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
    ok(!/confirmar|a revelar/i.test(p.name || ''),
      'performer nao inclui lacuna ("a confirmar"/"a revelar"): ' + p.name);
  }
  ok(/^https:\/\//.test(ev.image || ''), 'Event tem image https: ' + ev.name);
  ok(ev.organizer && ev.organizer['@type'] === 'Organization' &&
    typeof ev.organizer.name === 'string' && ev.organizer.name.length > 0,
    'Event tem organizer (Organization) com nome: ' + ev.name);
  ok(/^https:\/\//.test((ev.organizer && ev.organizer.url) || ''),
    'organizer tem url oficial https do cadastro da casa: ' + ev.name);
  if (ev.description !== undefined) {
    ok(typeof ev.description === 'string' && ev.description.length > 0,
      'description e texto: ' + ev.name);
  }
  if (ev.offers) {
    ok(ev.offers['@type'] === 'Offer', 'offers tem @type Offer: ' + ev.name);
    ok(typeof ev.offers.price === 'number', 'offers.price numerico: ' + ev.name);
    ok(ev.offers.priceCurrency === 'BRL', 'offers.priceCurrency BRL: ' + ev.name);
    ok(/^https:\/\/schema\.org\/(InStock|LimitedAvailability|PreOrder|SoldOut|Waitlist|OutOfStock)$/
      .test(ev.offers.availability || ''), 'offers.availability schema.org: ' + ev.name);
    if (ev.offers.url) {
      ok(/^https:\/\//.test(ev.offers.url), 'offers.url https: ' + ev.name);
    }
  }
}

/* --- 2b. Os 3 reveillons de 31/12 (Alpone, Outro Lado, Inferno) --- */
const alpone = grafo.find((e) => e.name === 'Réveillon 2027 no Alpone');
const outro = grafo.find((e) => e.name === 'Réveillon Outro Lado 2027');
const inferno = grafo.find((e) => e.name === 'Réveillon Inferno');
const evManual = (titulo) => eventos.find((e) => e.titulo === titulo) || {};
const evInferno = eventos.find((e) => e.titulo === 'Réveillon Inferno');
ok(!!alpone && !!outro && !!inferno, 'os 3 reveillons de 31/12 estao no JSON-LD');
ok(grafo.every((e) => !e.offers), 'nenhum evento real tem offers (preco nao confirmado)');
ok(!!evInferno && evInferno.casa_id === 'inferno' && evInferno.data === '2026-12-31' &&
  evInferno.hora_inicio === '22:00' && evInferno.hora_fim === '04:00' &&
  evInferno.origem === 'supabase',
  'eventos.json tem o Reveillon Inferno do registro aprovado do Supabase');
if (alpone) {
  ok(alpone.description === evManual('Réveillon 2027 no Alpone').observacao && alpone.description,
    'Alpone: description reusa a observacao exibida na agenda');
  ok(alpone.organizer.name === 'Alpone' &&
    alpone.organizer.url === 'https://www.instagram.com/alponepub',
    'Alpone: organizer e a casa com a url oficial do cadastro');
}
if (outro) {
  ok(outro.description === evManual('Réveillon Outro Lado 2027').observacao && outro.description,
    'Outro Lado: description reusa a observacao exibida na agenda');
  ok(outro.organizer.name === 'Outro Lado 111 / Rua do Som' &&
    outro.organizer.url === 'https://www.instagram.com/outrolado111',
    'Outro Lado: organizer e a casa com a url oficial do cadastro');
}
if (inferno) {
  ok(inferno.startDate === '2026-12-31T22:00:00-03:00', 'Inferno: startDate 22h: ' + inferno.startDate);
  ok(inferno.endDate === '2027-01-01T04:00:00-03:00',
    'Inferno: endDate 04h do dia seguinte: ' + inferno.endDate);
  ok(inferno.location && /XV de Novembro, 930/.test(inferno.location.address || ''),
    'Inferno: endereco vem do cadastro da casa');
  ok(inferno.organizer.name === 'Inferno Techno Bar' &&
    inferno.organizer.url === 'https://www.instagram.com/inferno.techno',
    'Inferno: organizer e a casa com a url oficial do cadastro');
  ok(!inferno.performer, 'Inferno: lineup a revelar nao vira performer');
  ok(!inferno.description, 'Inferno: sem description (registro sem texto — lacuna declarada)');
  ok(!inferno.offers, 'Inferno: sem offers (preco nao confirmado)');
  ok(inferno.image === 'https://cenablumenau.com.br/og.png',
    'Inferno: image usa o og:image padrao');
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
const reveillons31 = futuros.filter((e) => e.data === '2026-12-31');
ok(reveillons31.length === 3, 'agenda estatica tem os 3 reveillons de 31/12: ' +
  reveillons31.map((e) => e.titulo).join(', '));
ok(blocoAgenda.indexOf('Réveillon Inferno') !== -1, 'Reveillon Inferno aparece no HTML estatico');
ok(blocoAgenda.indexOf('22:00–04:00') !== -1 && blocoAgenda.indexOf('Inferno Techno Bar') !== -1,
  'Inferno: horario 22h-04h e casa no HTML estatico');
ok(html.indexOf('horário a confirmar') !== -1,
  'index.html mostra "horário a confirmar" quando o evento não tem hora (renderAgenda)');
ok(blocoAgenda.indexOf('Lineup a revelar (hard techno)') !== -1,
  'Inferno: lineup como esta no registro aprovado');
ok(html.indexOf('Carregando agenda…') === -1 || !/id="agenda-count"[^>]*>Carregando agenda…/.test(html),
  'contagem da agenda nao fica mais presa em "Carregando agenda…" sem JS');

/* --- 4. Casos sinteticos no gerador (Python) --- */
const py = String.raw`
import json, os, tempfile
import gerar_vitrine as g

casas = [
    {"id": "dock", "nome": "DOCK", "endereco": "Rua A, 1, Blumenau/SC", "status": "divulgar",
     "site": "https://dock.exemplo.com"},
    {"id": "don", "nome": "Don Under Club", "endereco": "Rua B, 2, Blumenau/SC", "status": "divulgar_eletronico"},
    {"id": "inside", "nome": "INSIDE CLUB", "endereco": "Rua C, 3, Blumenau/SC", "status": "nao_divulgar"},
]
hoje = "2026-12-21"
eventos = [
    {"casa_id": "dock", "titulo": "Passado", "data": "2026-12-20", "hora_inicio": "21:00",
     "hora_fim": "04:00", "lineup": ["DJ X"], "ingresso_url": "https://ex.com/p", "fonte": "https://ex.com/p"},
    {"casa_id": "dock", "titulo": "Virada", "data": "2026-12-21", "hora_inicio": "21:00",
     "hora_fim": "04:00", "lineup": ["DJ A", "Lineup a confirmar", "Lineup a revelar"],
     "observacao": "Texto que ja aparece na agenda.",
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
# Evento sem hora (ex.: aprovado sem horario confirmado) mostra
# "horario a confirmar" em vez de ficar sem nada ou inventar hora.
assert "horário a confirmar" in html

ld = g.gerar_agenda_json_ld(eventos, casas, hoje)
dados = json.loads(ld.split(">", 1)[1].rsplit("</script>", 1)[0].strip())
grafo = dados["@graph"]
assert len(grafo) == 3
virada = grafo[0]
assert virada["startDate"] == "2026-12-21T21:00:00-03:00", virada
assert virada["endDate"] == "2026-12-22T04:00:00-03:00", virada
assert virada["location"]["name"] == "DOCK" and virada["location"]["address"].startswith("Rua A")
assert [p["name"] for p in virada["performer"]] == ["DJ A"], virada["performer"]
assert virada["description"] == "Texto que ja aparece na agenda.", virada
assert virada["image"] == "https://cenablumenau.com.br/og.png", virada["image"]
assert virada["organizer"] == {"@type": "Organization", "name": "DOCK",
                               "url": "https://dock.exemplo.com"}, virada["organizer"]
assert "offers" not in virada  # sem preco confirmado: offers inteiro fica fora
assert "price" not in json.dumps(dados)

don = grafo[1]
assert don["startDate"] == "2026-12-23", don  # sem hora: so a data, sem inventar hora
# e no HTML, o evento sem hora diz "horario a confirmar" (ver bloco acima)
assert "endDate" not in don and "performer" not in don and "offers" not in don
assert "description" not in don  # sem observacao no dado: description fica fora
assert don["organizer"] == {"@type": "Organization", "name": "Don Under Club"}, don["organizer"]

# Offers so com preco E disponibilidade confirmados: preco numerico, BRL e
# availability schema.org; qualquer lacuna mantem offers fora.
com_preco = g.json_ld_evento({"casa_id": "dock", "titulo": "Com preco", "data": "2026-12-26",
                              "hora_inicio": "20:00", "preco": 40, "disponibilidade": "InStock",
                              "ingresso_url": "https://ex.com/pago"}, casas[0])
assert com_preco["offers"] == {"@type": "Offer", "price": 40, "priceCurrency": "BRL",
                               "availability": "https://schema.org/InStock",
                               "url": "https://ex.com/pago"}, com_preco["offers"]
esgotado = g.json_ld_evento({"casa_id": "dock", "titulo": "Esgotado", "data": "2026-12-27",
                             "preco": "35", "disponibilidade": "SoldOut"}, casas[0])
assert esgotado["offers"]["price"] == 35 and esgotado["offers"]["priceCurrency"] == "BRL"
assert esgotado["offers"]["availability"] == "https://schema.org/SoldOut"
assert "url" not in esgotado["offers"]
for sem_oferta in ({"preco": 20}, {"disponibilidade": "InStock"},
                   {"preco": "a confirmar", "disponibilidade": "InStock"},
                   {"preco": -5, "disponibilidade": "InStock"},
                   {"preco": 20, "disponibilidade": "Qualquer"},
                   {"ingresso_url": "https://ex.com/i"}):
    ev_sem = g.json_ld_evento(dict({"casa_id": "dock", "titulo": "Sem oferta",
                                    "data": "2026-12-27"}, **sem_oferta), casas[0])
    assert "offers" not in ev_sem, sem_oferta

# Imagem do evento quando existe; senao og:image padrao do site.
com_img = g.json_ld_evento({"casa_id": "dock", "titulo": "Flyer", "data": "2026-12-27",
                            "imagem": "https://ex.com/flyer.jpg"}, casas[0])
assert com_img["image"] == "https://ex.com/flyer.jpg"
sem_img = g.json_ld_evento({"casa_id": "dock", "titulo": "Sem flyer", "data": "2026-12-27",
                             "imagem": "http://ex.com/flyer.jpg"}, casas[0])
assert sem_img["image"] == "https://cenablumenau.com.br/og.png"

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
