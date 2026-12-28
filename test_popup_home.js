/* Teste do pop-up do EP do Wes na home (Tarefa 25).
 *
 * O que ele protege:
 *  1. O bloco do pop-up (entre <!-- POPUP:INICIO --> e <!-- POPUP:FIM -->)
 *     tem "LANÇAMENTO NOVO NA CENA", WES — WE LIKE GROOVE, as 5 faixas na
 *     ordem, "Castle" em destaque como favorita da curadoria e o CTA
 *     "Ouvir no Spotify" com o link certo do álbum.
 *  2. Comportamento do padrão: 1x por sessão via sessionStorage, data-limite
 *     04/01/2027 00:00 -03, fechar no X / dispensar / clique fora / Esc,
 *     foco no botão de fechar ao abrir e nenhum travamento de rolagem.
 *  3. Visual preto/verde neon em CSS puro (sem imagem externa nova), com
 *     ajuste para mobile (<=680px) e prefers-reduced-motion.
 *  4. O pop-up mora no gerador (gerar_vitrine.py: popup_home_html /
 *     gravar_popup_home, chamado na coleta diária), então sobrevive à coleta;
 *     regravar restaura o bloco e não duplica nada.
 *  5. O pop-up antigo da MINILAB / HOLZ² (expirado em 12/12/2026) saiu.
 *
 * Rodar: node test_popup_home.js
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');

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
const py = ler('gerar_vitrine.py');

/* --- 1. Bloco do pop-up no index.html --- */
const abre = '<!-- POPUP:INICIO -->';
const fecha = '<!-- POPUP:FIM -->';
ok(html.includes(abre) && html.includes(fecha), 'index.html tem os marcadores POPUP:INICIO / POPUP:FIM');
ok(html.indexOf(abre) < html.indexOf(fecha) && html.indexOf(fecha) < html.indexOf('</body>'),
  'marcador do pop-up fica no fim do body');
const bloco = entre(html, abre, fecha) || '';
ok(bloco.includes('id="popup-wes"'), 'bloco tem o pop-up do Wes');
ok(html.split('id="popup-wes"').length - 1 === 1, 'o pop-up aparece uma vez só no index.html');

ok(/<div class="popup-overlay" id="popup-wes" hidden role="dialog" aria-modal="true" aria-labelledby="popup-wes-titulo">/.test(bloco),
  'overlay começa escondido (hidden), com role dialog, aria-modal e aria-labelledby');
ok(/<h2 id="popup-wes-titulo">/.test(bloco), 'título do pop-up tem o id que o aria-labelledby aponta');
ok(bloco.includes('LANÇAMENTO NOVO NA CENA'), 'chamada "LANÇAMENTO NOVO NA CENA" presente');
ok(/WES — <span class="neon">WE LIKE GROOVE<\/span>/.test(bloco), 'título "WES — WE LIKE GROOVE" presente');
ok(bloco.includes('@wes___music') && bloco.includes('La Blue Label') && bloco.includes('LBL284'),
  'créditos: @wes___music, La Blue Label e LBL284');

/* Faixas: 5, na ordem, com Castle em destaque. */
const lista = entre(bloco, '<ol class="popup-faixas"', '</ol>') || '';
const faixas = ['Move like that', 'Nasty', 'Blunt', 'We like groove', 'Castle'];
const uls = (lista.match(/<li\b/g) || []).length;
ok(uls === 5, 'pop-up lista exatamente 5 faixas (veio ' + uls + ')');
let ultima = -1;
let ordemOk = true;
faixas.forEach((nome, i) => {
  const pos = lista.indexOf('<b>' + nome + '</b>');
  if (pos === -1 || pos < ultima) ordemOk = false;
  ultima = pos;
  const num = String(i + 1).padStart(2, '0');
  ok(lista.includes('<span>' + num + '</span>'), 'faixa ' + num + ' numerada');
});
ok(ordemOk, 'as 5 faixas aparecem na ordem Move like that, Nasty, Blunt, We like groove, Castle');
ok(/<li class="destaque"><span>05<\/span><b>Castle<\/b><em>★ favorita da curadoria<\/em><\/li>/.test(lista),
  '"Castle" em destaque como favorita da curadoria');
ok((lista.match(/class="destaque"/g) || []).length === 1, 'só Castle está em destaque');
ok(!/class="destaque"[\s\S]*class="destaque"/.test(lista), 'destaque único');

/* CTA Spotify. */
ok(/<a class="popup-cta" id="popup-wes-cta" href="https:\/\/open\.spotify\.com\/album\/6AKK569MjIIDkIiZQSyJk4" target="_blank" rel="noopener">/.test(bloco),
  'CTA aponta para o álbum certo no Spotify, em nova aba com noopener');
ok(/▶ Ouvir no Spotify<\/a>/.test(bloco), 'CTA com o texto "Ouvir no Spotify"');
ok((bloco.match(/https?:\/\//g) || []).length === 1 &&
  /https:\/\/open\.spotify\.com\/album\/6AKK569MjIIDkIiZQSyJk4/.test(bloco),
  'único link externo do bloco é o álbum no Spotify');

/* Controles de fechar. */
ok(/<button type="button" class="popup-fechar" id="popup-wes-fechar" aria-label="Fechar">✕<\/button>/.test(bloco),
  'botão X com aria-label "Fechar"');
ok(/<button type="button" class="popup-dispensar" id="popup-wes-dispensar">dispensar<\/button>/.test(bloco),
  'botão "dispensar"');

/* --- 2. JS: sessão, data-limite e fechamento --- */
const script = entre(bloco, '<script>', '</script>') || '';
ok(script.length > 0, 'bloco tem o script do pop-up');
ok(script.includes("var CHAVE = 'popup-wes-we-like-groove-2026-12-28';"), 'chave de sessão definida no script');
ok(script.includes("var FIM = new Date('2027-01-04T00:00:00-03:00');"), 'data-limite 04/01/2027 00:00 -03 no script');
ok(/Date\.now\(\) >= FIM\.getTime\(\)/.test(script), 'script checa a data-limite antes de exibir');
ok(/jaViu\(\)/.test(script) && /sessionStorage\.getItem\(CHAVE\)/.test(script) && /sessionStorage\.setItem\(CHAVE, '1'\)/.test(script),
  '1x por sessão via sessionStorage');
ok(/if \(Date\.now\(\) >= FIM\.getTime\(\)\) return;[\s\S]*if \(jaViu\(\)\) return;/.test(script),
  'data-limite e sessão são checadas antes de qualquer listener/exibição');
ok(/addEventListener\('click', fechar\)/.test(script) &&
  /getElementById\('popup-wes-fechar'\)\.addEventListener\('click', fechar\)/.test(script) &&
  /getElementById\('popup-wes-dispensar'\)\.addEventListener\('click', fechar\)/.test(script),
  'X e dispensar fecham pelo mesmo fechar()');
ok(/ev\.target === overlay/.test(script) && /overlay\.addEventListener\('click'/.test(script),
  'clique fora (no overlay) fecha');
ok(/ev\.key === 'Escape'/.test(script) && /document\.addEventListener\('keydown'/.test(script),
  'Esc fecha');
ok(!/body\.style\.overflow|document\.body|overflow\s*=/.test(script),
  'script não trava a rolagem do body (nada de overflow hidden)');
ok(/getElementById\('popup-wes-cta'\)\.addEventListener\('click', marcarVisto\)/.test(script),
  'clique no CTA marca como visto');
ok(/setTimeout\(/.test(script) && /overlay\.hidden = false;/.test(script), 'pop-up aparece após pequeno atraso');
ok(/btn\.focus/.test(script), 'foco vai para o botão de fechar ao abrir');
ok(!/<script src=/.test(bloco), 'nenhum script externo novo no bloco');

/* Sintaxe do script inline. */
let syntaxOk = true;
try { new Function(script); } catch (e) { syntaxOk = false; }
ok(syntaxOk, 'script inline do pop-up tem sintaxe válida');

/* Comportamento real do script, com DOM/sessionStorage/Date simulados. */
function rodarPopup({ agora, jaVisto }) {
  const vistos = new Map();
  if (jaVisto) vistos.set('popup-wes-we-like-groove-2026-12-28', '1');
  const elementos = {};
  const handlersEl = {};
  const handlersDoc = {};
  const timers = [];
  const body = { style: {} };
  function criarEl(id) {
    return {
      id,
      hidden: true,
      focado: false,
      focus() { this.focado = true; },
      addEventListener(tipo, fn) { (handlersEl[id] = handlersEl[id] || {})[tipo] = fn; },
    };
  }
  ['popup-wes', 'popup-wes-fechar', 'popup-wes-dispensar', 'popup-wes-cta'].forEach((id) => {
    elementos[id] = criarEl(id);
  });
  // O overlay fica hidden=false quando o script exibe; os demais começam nulos.
  const doc = {
    body,
    getElementById(id) { return elementos[id] || null; },
    addEventListener(tipo, fn) { handlersDoc[tipo] = fn; },
  };
  const sessionStorage = {
    getItem(k) { return vistos.has(k) ? vistos.get(k) : null; },
    setItem(k, v) { vistos.set(k, String(v)); },
  };
  const RealDate = Date;
  function FakeDate(...args) { return new RealDate(...args); }
  FakeDate.now = () => agora;
  FakeDate.parse = RealDate.parse;
  FakeDate.UTC = RealDate.UTC;
  const sandbox = {
    document: doc,
    sessionStorage,
    Date: FakeDate,
    setTimeout(fn) { timers.push(fn); return timers.length; },
    console,
  };
  vm.runInNewContext(script, sandbox);
  return {
    elementos, handlersEl, handlersDoc, timers, vistos, body,
    abrir() { timers.splice(0).forEach((fn) => fn()); },
  };
}

const HORA_EP = new Date('2026-12-28T12:00:00-03:00').getTime();
const ANTES_FIM = new Date('2027-01-03T23:59:59-03:00').getTime();
const NO_FIM = new Date('2027-01-04T00:00:00-03:00').getTime();

// Primeira visita dentro do prazo: aparece depois do atraso, foco no X.
let r = rodarPopup({ agora: HORA_EP, jaVisto: false });
ok(r.timers.length === 1, 'primeira visita: agenda a exibição do pop-up');
ok(r.elementos['popup-wes'].hidden === true, 'primeira visita: começa escondido até o timeout');
r.abrir();
ok(r.elementos['popup-wes'].hidden === false, 'primeira visita: pop-up aparece depois do timeout');
ok(r.elementos['popup-wes-fechar'].focado === true, 'ao abrir, foco vai para o botão de fechar');

// Fechar no X: esconde, marca a sessão e não trava a rolagem.
r.handlersEl['popup-wes-fechar'].click();
ok(r.elementos['popup-wes'].hidden === true, 'X fecha o pop-up');
ok(r.vistos.get('popup-wes-we-like-groove-2026-12-28') === '1', 'fechar no X marca a sessão');
ok(r.body.style.overflow === undefined, 'depois de fechar, rolagem do body não fica travada');

// X fecha; dispensar fecha; clique fora fecha; clique dentro não fecha; Esc fecha.
r = rodarPopup({ agora: HORA_EP, jaVisto: false });
r.abrir();
r.handlersEl['popup-wes-dispensar'].click();
ok(r.elementos['popup-wes'].hidden === true && r.vistos.get('popup-wes-we-like-groove-2026-12-28') === '1',
  'dispensar fecha e marca a sessão');

r = rodarPopup({ agora: HORA_EP, jaVisto: false });
r.abrir();
r.handlersEl['popup-wes'].click({ target: r.elementos['popup-wes'] });
ok(r.elementos['popup-wes'].hidden === true, 'clique fora (overlay) fecha');

r = rodarPopup({ agora: HORA_EP, jaVisto: false });
r.abrir();
r.handlersEl['popup-wes'].click({ target: {} });
ok(r.elementos['popup-wes'].hidden === false, 'clique dentro do card não fecha');

r = rodarPopup({ agora: HORA_EP, jaVisto: false });
r.abrir();
r.handlersDoc.keydown({ key: 'Enter' });
ok(r.elementos['popup-wes'].hidden === false, 'outra tecla não fecha');
r.handlersDoc.keydown({ key: 'Escape' });
ok(r.elementos['popup-wes'].hidden === true, 'Esc fecha o pop-up');

// CTA marca a sessão (não esconde o card; o link abre em nova aba).
r = rodarPopup({ agora: HORA_EP, jaVisto: false });
r.abrir();
r.handlersEl['popup-wes-cta'].click();
ok(r.vistos.get('popup-wes-we-like-groove-2026-12-28') === '1', 'clique no CTA marca a sessão');
ok(r.elementos['popup-wes'].hidden === false, 'clique no CTA não esconde o pop-up');

// Já visto nesta sessão: não agenda exibição.
r = rodarPopup({ agora: HORA_EP, jaVisto: true });
ok(r.timers.length === 0 && r.elementos['popup-wes'].hidden === true, 'já visto na sessão: não aparece de novo');

// Data-limite: em 04/01/2027 00:00 -03 nunca mais aparece.
r = rodarPopup({ agora: NO_FIM, jaVisto: false });
ok(r.timers.length === 0 && r.elementos['popup-wes'].hidden === true, 'no limite (04/01/2027 00:00 -03) não aparece');
r = rodarPopup({ agora: NO_FIM + 86400000, jaVisto: false });
ok(r.timers.length === 0 && r.elementos['popup-wes'].hidden === true, 'depois do limite não aparece');
ok(!r.vistos.has('popup-wes-we-like-groove-2026-12-28'), 'fora do prazo nem marca a sessão');

// Um segundo antes do limite ainda aparece.
r = rodarPopup({ agora: ANTES_FIM, jaVisto: false });
ok(r.timers.length === 1, '1 segundo antes do limite ainda aparece');
r.abrir();
ok(r.elementos['popup-wes'].hidden === false, '1 segundo antes do limite: exibe depois do timeout');

/* --- 3. Visual: preto/verde neon em CSS puro, mobile e reduced-motion --- */
const css = entre(bloco, '<style>', '</style>') || '';
ok(css.includes('--neon:#39ff14'), 'CSS define o verde neon do pop-up');
ok(/\.popup\{[^}]*background:#030703/.test(css), 'fundo preto do card no CSS');
ok(/\.popup-overlay\{[^}]*background:rgba\(0,0,0,\.88\)/.test(css), 'overlay escurecido no CSS');
ok(/@media \(max-width:680px\)\{[\s\S]*\.popup-overlay\{padding:12px\}[\s\S]*\.popup\{padding:24px 16px 18px/.test(css),
  'ajuste mobile (<=680px) do pop-up');
ok(/\.popup\{[^}]*max-height:calc\(100vh - 40px\);[^}]*overflow:auto/.test(css),
  'card com max-height e overflow para caber na tela');
ok(/@media \(prefers-reduced-motion:reduce\)\{\s*\.popup,\.popup-vinil,\.popup-cta\{animation:none\}/.test(css),
  'prefers-reduced-motion desliga as animações do pop-up');
ok(!/<img\b/.test(bloco), 'nenhuma imagem nova no pop-up');
ok(!/url\(http|url\(['"]?https?:/.test(css), 'CSS sem imagem externa (arte em código)');
ok(!/url\(/.test(css), 'CSS sem nenhum url() (arte só em gradiente)');
ok(!/@import|fonts\.googleapis|fonts\.gstatic/.test(bloco), 'sem fonte externa nova');

/* --- 4. Pop-up no gerador (sobrevive à coleta diária) --- */
ok(py.includes('MARCA_POPUP = ("<!-- POPUP:INICIO -->", "<!-- POPUP:FIM -->")'),
  'gerar_vitrine.py define MARCA_POPUP');
ok(/def popup_home_html\(\):/.test(py), 'gerar_vitrine.py tem popup_home_html()');
ok(/def gravar_popup_home\(pagina_path=None\):/.test(py), 'gerar_vitrine.py tem gravar_popup_home()');
ok(/gravar_agenda_estatica\(\)\s*\n\s+gravar_popup_home\(\)/.test(py),
  'coleta diária chama gravar_popup_home() junto com a agenda');
ok(py.includes("MARCA_POPUP") && /abre, fecha = MARCA_POPUP/.test(py),
  'gravar_popup_home usa os marcadores POPUP');

// Regravar restaura o bloco (mesmo esvaziado) e não duplica.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'popup-home-'));
const copia = path.join(tmp, 'index.html');
const testePy = `
import sys, shutil, gerar_vitrine as g
p = sys.argv[1]
shutil.copy('index.html', p)
abre, fecha = '<!-- POPUP:INICIO -->', '<!-- POPUP:FIM -->'
s = open(p, encoding='utf-8').read()
i, j = s.find(abre), s.find(fecha)
assert i != -1 and j != -1 and i < j
vazio = s[:i + len(abre)] + '\\n' + s[j:]
open(p, 'w', encoding='utf-8').write(vazio)
assert g.gravar_popup_home(p) is True
s2 = open(p, encoding='utf-8').read()
assert 'id="popup-wes"' in s2
assert s2.count('id="popup-wes"') == 1
assert s2.count(abre) == 1 and s2.count(fecha) == 1
assert g.gravar_popup_home(p) is True
s3 = open(p, encoding='utf-8').read()
assert s3 == s2, 'regravar nao pode duplicar nem mudar o bloco'
# marcador ausente: avisa e nao mexe no arquivo (nao quebra a coleta)
quebrado = s3.replace(fecha, '')
open(p, 'w', encoding='utf-8').write(quebrado)
assert g.gravar_popup_home(p) is False
assert open(p, encoding='utf-8').read() == quebrado
# a pasta temporaria de um arquivo real continua valida
assert 'id="popup-wes"' in s2 and '<!-- POPUP:FIM -->' in s2
print('gerador ok')
`;
const run = spawnSync('python3', ['-c', testePy, copia], { cwd: RAIZ, encoding: 'utf8' });
ok(run.status === 0, 'gerador: gravar_popup_home restaura e não duplica o bloco (' + (run.stderr || run.stdout || '').trim() + ')');
ok((run.stdout || '').includes('gerador ok'), 'gerador: script Python terminou ok');
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* sem problema */ }

/* --- 5. Pop-up antigo (MINILAB / HOLZ²) saiu --- */
ok(!html.includes('popup-minilab'), 'index.html não tem mais o pop-up expirado da MINILAB');
ok(!html.includes('minilab-presents-holz2'), 'link do Sympla do pop-up antigo saiu');
ok(!html.includes('ABERTURA_PISTA'), 'contador do pop-up antigo saiu');

console.log(total + ' verificações, ' + falhas + ' falha(s).');
if (falhas) process.exit(1);
