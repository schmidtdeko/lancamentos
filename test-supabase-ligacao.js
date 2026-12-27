16985
// test-supabase-ligacao.js — testes da ligação com o Supabase.
// Roda com: node test-supabase-ligacao.js
// Não toca no banco de produção: tudo aqui usa fetch/localStorage falsos.
// O único contato real com o Supabase foi a leitura anônima (GET) feita
// na mão, que confirmou RLS: anon lê [] e não vê remoções.
'use strict';

var fs = require('fs');
var passed = 0, failed = 0;
function ok(cond, nome) {
  if (cond) { passed++; console.log('  ok - ' + nome); }
  else { failed++; console.log('  FALHOU - ' + nome); }
}
function tick(ms) { return new Promise(function (r) { setTimeout(r, ms || 10); }); }

/* ---------- stubs globais ---------- */
var chamadasFetch = [];
var respostasFetch = []; // [{match: fn(url, opts), status, body}]
function respostaJson(status, body) {
  return { ok: status >= 200 && status < 300, status: status, json: function () { return Promise.resolve(body); } };
}
// Resposta sem corpo (Prefer: return=minimal): o PostgREST devolve 201/204
// sem JSON, então res.json() rejeita.
function respostaVazia(status) {
  return {
    ok: status >= 200 && status < 300, status: status,
    json: function () { return Promise.reject(new Error('corpo vazio')); }
  };
}
function fetchFalso(url, opts) {
  chamadasFetch.push({ url: url, opts: opts || {} });
  for (var i = 0; i < respostasFetch.length; i++) {
    if (respostasFetch[i].match(url, opts || {})) {
      var r = respostasFetch[i];
      if (r.erro) { return Promise.reject(new Error(r.erro)); }
      if (r.vazio) { return Promise.resolve(respostaVazia(r.status)); }
      return Promise.resolve(respostaJson(r.status, r.body));
    }
  }
  return Promise.resolve(respostaJson(404, { message: 'rota não mapeada no teste: ' + url }));
}
global.fetch = fetchFalso;

var storeLS = {};
global.localStorage = {
  getItem: function (k) { return k in storeLS ? storeLS[k] : null; },
  setItem: function (k, v) { storeLS[k] = String(v); },
  removeItem: function (k) { delete storeLS[k]; }
};
global.alert = function () {};

/* ---------- parte A: supabase-client.js ---------- */
var SB = require('./supabase-client.js');

function resetStubs() {
  chamadasFetch = [];
  respostasFetch = [];
  storeLS = {};
}

async function parteA() {
  console.log('A. supabase-client.js');

  // 1. entrar() faz login e guarda a sessão
  resetStubs();
  respostasFetch.push({
    match: function (u) { return u.indexOf('/auth/v1/token?grant_type=password') !== -1; },
    status: 200,
    body: { access_token: 'tok1', refresh_token: 'ref1', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'u1', email: 'a@b.c' } }
  });
  var sessao = await SB.entrar('a@b.c', 'senha');
  ok(sessao.access_token === 'tok1', 'entrar() devolve a sessão');
  ok(chamadasFetch.length === 1 && chamadasFetch[0].opts.method === 'POST', 'entrar() usa POST no token');
  ok(JSON.parse(storeLS['cena-supabase-auth']).user.id === 'u1', 'entrar() guarda a sessão no localStorage');
  ok(chamadasFetch[0].opts.headers.apikey.indexOf('sb_publishable_') === 0, 'usa a chave publishable, não service_role');

  // 2. enviarPublico() grava evento pendente com a chave anon, SEM pedir a
  // linha de volta (return=minimal) — desde a migration de 14/12/2026 o anon
  // não lê contact, e return=representation devolvia 401 e caía no Google.
  resetStubs();
  respostasFetch.push({
    match: function (u) { return u.indexOf('/rest/v1/events') !== -1; },
    status: 201, vazio: true
  });
  var linhas = await SB.enviarPublico('events', { venue: 'DOCK', status: 'pendente' });
  ok(linhas === null, 'enviarPublico() com return=minimal resolve sem corpo de resposta');
  var ch = chamadasFetch[0];
  ok(ch.opts.headers.Prefer === 'return=minimal', 'enviarPublico() usa Prefer: return=minimal');
  ok(ch.opts.headers.Prefer !== 'return=representation', 'enviarPublico() não pede return=representation');
  ok(ch.url.indexOf('select=') === -1, 'enviarPublico() não pede select nenhum');
  ok(JSON.parse(ch.opts.body).status === 'pendente', 'insert sempre vai como pendente');
  ok(ch.opts.headers.Authorization === 'Bearer sb_publishable_YJ4sdHgNUkHL2vxzpjpzdw_VBOysTnN', 'insert público usa a chave anon');

  // 2b. continua valendo para removal_requests e votes, inclusive 204.
  resetStubs();
  respostasFetch.push({
    match: function (u) { return u.indexOf('/rest/v1/removal_requests') !== -1; },
    status: 201, vazio: true
  });
  ok(await SB.enviarPublico('removal_requests', { artist_name: 'X' }) === null,
    'enviarPublico() removal_requests resolve sem corpo');
  ok(chamadasFetch[0].opts.headers.Prefer === 'return=minimal',
    'removal_requests também usa return=minimal');
  resetStubs();
  respostasFetch.push({
    match: function (u) { return u.indexOf('/rest/v1/votes') !== -1; },
    status: 204
  });
  ok(await SB.enviarPublico('votes', { status: 'pendente' }) === null,
    'enviarPublico() votes com 204 resolve sem corpo');
  ok(chamadasFetch[0].opts.headers.Prefer === 'return=minimal',
    'votes também usa return=minimal');

  // 3. erro HTTP vira Error com status
  resetStubs();
  respostasFetch.push({
    match: function () { return true; },
    status: 401, body: { message: 'JWT expired' }
  });
  var erro401 = null;
  try { await SB.enviarPublico('events', { venue: 'X' }); } catch (e) { erro401 = e; }
  ok(erro401 && erro401.status === 401, 'erro 401 vira Error com status');

  // 4. falha de rede vira erro legível, sem vazar detalhe interno.
  // O envio tenta 3 vezes com despertar no meio — aqui com timeouts
  // curtos, pra não esperar o projeto acordar de verdade.
  resetStubs();
  respostasFetch.push({ match: function () { return true; }, erro: 'fetch failed' });
  var erroRede = null;
  try { await SB.enviarPublico('events', { venue: 'X' }, { timeouts: [10, 10, 10], esperaMs: 0 }); } catch (e) { erroRede = e; }
  ok(erroRede && /Supabase/.test(erroRede.message), 'falha de rede vira erro legível');

  // 5. sessão expirada usa o refresh_token e guarda a nova
  resetStubs();
  storeLS['cena-supabase-auth'] = JSON.stringify({
    access_token: 'velho', refresh_token: 'ref-antigo',
    expires_at: Math.floor(Date.now() / 1000) - 10, user: { id: 'u1' }
  });
  respostasFetch.push({
    match: function (u) { return u.indexOf('grant_type=refresh_token') !== -1; },
    status: 200,
    body: { access_token: 'novo', refresh_token: 'ref-novo', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'u1' } }
  });
  var renovada = await SB.obterSessao();
  ok(renovada && renovada.access_token === 'novo', 'sessão expirada é renovada com refresh_token');
  ok(JSON.parse(storeLS['cena-supabase-auth']).access_token === 'novo', 'sessão renovada é guardada');

  // 6. souAdmin() confere role no banco com o token do usuário
  resetStubs();
  storeLS['cena-supabase-auth'] = JSON.stringify({
    access_token: 'tok-user', refresh_token: 'r',
    expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'uid-9', email: 'a@b.c' }
  });
  respostasFetch.push({
    match: function (u) { return u.indexOf('/rest/v1/profiles') !== -1; },
    status: 200, body: [{ role: 'admin' }]
  });
  ok(await SB.souAdmin() === true, 'souAdmin() true quando role=admin');
  ok(chamadasFetch[0].opts.headers.Authorization === 'Bearer tok-user', 'souAdmin() usa o token do usuário, não a chave anon');
  ok(chamadasFetch[0].url.indexOf('id=eq.uid-9') !== -1, 'souAdmin() consulta o próprio perfil');

  // 7. mudarStatus() faz PATCH com o status certo
  resetStubs();
  storeLS['cena-supabase-auth'] = JSON.stringify({
    access_token: 'tok-user', refresh_token: 'r',
    expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'uid-9' }
  });
  respostasFetch.push({
    match: function (u) { return u.indexOf('/rest/v1/events') !== -1; },
    status: 200, body: [{ id: 1, status: 'aprovado' }]
  });
  await SB.mudarStatus('events', 1, 'aprovado');
  ok(chamadasFetch[0].opts.method === 'PATCH', 'mudarStatus() usa PATCH');
  ok(chamadasFetch[0].url.indexOf('id=eq.1') !== -1, 'mudarStatus() mira o id certo');
  ok(JSON.parse(chamadasFetch[0].opts.body).status === 'aprovado', 'mudarStatus() manda o status certo');

  // 8. listarEventosAprovados() lê só aprovados e nunca pede `contact`
  resetStubs();
  respostasFetch.push({
    match: function (u) { return u.indexOf('/rest/v1/events') !== -1; },
    status: 200, body: [{ id: 2, venue: 'Ahoy', status: 'aprovado', eletronico: false }]
  });
  var aprovados = await SB.listarEventosAprovados();
  ok(aprovados.length === 1, 'listarEventosAprovados() devolve os aprovados');
  ok(chamadasFetch[0].url.indexOf('status=eq.aprovado') !== -1, 'listarEventosAprovados() filtra aprovado');
  ok(chamadasFetch[0].url.indexOf('contact') === -1, 'listarEventosAprovados() nunca pede a coluna contact');
  ok(chamadasFetch[0].url.indexOf('eletronico') !== -1, 'listarEventosAprovados() pede a marca eletronico');

  // 9. sem a coluna eletronico (migration pendente), leitura repete sem ela
  resetStubs();
  respostasFetch.push({
    match: function (u) { return u.indexOf('eletronico') !== -1; },
    status: 400, body: { message: 'column events.eletronico does not exist' }
  });
  respostasFetch.push({
    match: function (u) { return u.indexOf('/rest/v1/events') !== -1; },
    status: 200, body: [{ id: 3, venue: 'DOCK', status: 'aprovado' }]
  });
  var semColuna = await SB.listarEventosAprovados();
  ok(semColuna.length === 1 && chamadasFetch.length === 2,
    'listarEventosAprovados() repete sem eletronico quando a coluna não existe');

  // 10. aprovarEvento() grava status + marca eletronico
  resetStubs();
  storeLS['cena-supabase-auth'] = JSON.stringify({
    access_token: 'tok-user', refresh_token: 'r',
    expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'uid-9' }
  });
  respostasFetch.push({
    match: function (u) { return u.indexOf('/rest/v1/events') !== -1; },
    status: 200, body: [{ id: 4, status: 'aprovado', eletronico: true }]
  });
  var aprovacao = await SB.aprovarEvento(4, true);
  var corpoAprovacao = JSON.parse(chamadasFetch[0].opts.body);
  ok(corpoAprovacao.status === 'aprovado' && corpoAprovacao.eletronico === true,
    'aprovarEvento() manda status aprovado + eletronico');
  ok(aprovacao.semColunaEletronico === false, 'aprovarEvento() confirma a marca gravada');

  // 11. aprovarEvento() sem a coluna aprova só o status e avisa
  resetStubs();
  storeLS['cena-supabase-auth'] = JSON.stringify({
    access_token: 'tok-user', refresh_token: 'r',
    expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'uid-9' }
  });
  var tentativasPatch = 0;
  respostasFetch.push({
    match: function (u, o) {
      if (u.indexOf('/rest/v1/events') === -1 || o.method !== 'PATCH') { return false; }
      tentativasPatch++;
      return tentativasPatch === 1;
    },
    status: 400, body: { message: 'column eletronico does not exist' }
  });
  respostasFetch.push({
    match: function (u) { return u.indexOf('/rest/v1/events') !== -1; },
    status: 200, body: [{ id: 5, status: 'aprovado' }]
  });
  var aprovacaoSemColuna = await SB.aprovarEvento(5, true);
  ok(aprovacaoSemColuna.semColunaEletronico === true && chamadasFetch.length === 2,
    'aprovarEvento() sem coluna aprova o status e sinaliza a marca pendente');
  ok(JSON.parse(chamadasFetch[1].opts.body).eletronico === undefined,
    'aprovarEvento() repete o PATCH sem eletronico');
}

/* ---------- mini-DOM para os testes das páginas ---------- */
function criarElemento(id) {
  var el = {
    id: id, value: '', hidden: false, textContent: '', innerHTML: '',
    disabled: false, href: '#', style: {}, _listeners: {},
    addEventListener: function (tipo, fn) { (this._listeners[tipo] = this._listeners[tipo] || []).push(fn); },
    setAttribute: function () {}, getAttribute: function () { return null; },
    scrollIntoView: function () {}, closest: function () { return null; },
    parentElement: null, reset: function () {}
  };
  return el;
}
var registro = {};
function docFalso() {
  return {
    getElementById: function (id) {
      if (!registro[id]) { registro[id] = criarElemento(id); }
      return registro[id];
    }
  };
}
function disparar(el, tipo, ev) {
  var fns = el._listeners[tipo] || [];
  var e = ev || { preventDefault: function () {} };
  fns.forEach(function (fn) { fn(e); });
  return Promise.resolve().then(tick).then(tick).then(tick);
}
function carregarPagina(arquivo) {
  registro = {};
  var html = fs.readFileSync(arquivo, 'utf-8');
  var m = html.match(/<script>([\s\S]*?)<\/script>/);
  if (!m) { throw new Error('sem script inline em ' + arquivo); }
  global.document = docFalso();
  global.window = global;
  eval(m[1]); // eslint-disable-line no-eval
  // O script só busca os campos do formulário dentro do submit; pré-cria
  // todos os elementos com id que o teste vai preencher.
  var ids = html.match(/ id="([^"]+)"/g) || [];
  ids.forEach(function (attr) {
    global.document.getElementById(attr.slice(5, -1));
  });
}

/* ---------- parte B: enviar-evento.html e remover.html ---------- */
async function parteB() {
  console.log('B. envio com fallback (Supabase -> Google Forms)');

  // --- enviar-evento: Supabase ok => Forms NÃO é chamado
  resetStubs();
  global.CenaSupabase = { enviarPublico: function () { return Promise.resolve(null); } };
  carregarPagina('./enviar-evento.html');
  var f = registro['form-evento'];
  registro['casa'].value = 'DOCK';
  registro['endereco'].value = 'Rua Itajaí, 35';
  registro['titulo'].value = 'MINILAB apresenta HOLZ²';
  registro['data'].value = '2099-12-11';
  registro['hora-inicio'].value = '22:00';
  registro['lineup'].value = 'HOLZ²';
  registro['ingresso'].value = '';
  await disparar(f, 'submit');
  await tick(30);
  ok(chamadasFetch.length === 0, 'enviar-evento: Supabase ok => Google Forms não é chamado');
  ok(registro['estado-ok'].hidden === false, 'enviar-evento: mostra sucesso com Supabase ok');
  ok(registro['estado-erro'].hidden === true, 'enviar-evento: sem erro com Supabase ok');

  // --- enviar-evento: Supabase falha => cai no Google Forms
  resetStubs();
  global.CenaSupabase = { enviarPublico: function () { return Promise.reject(new Error('pausado')); } };
  respostasFetch.push({
    match: function (u) { return u.indexOf('docs.google.com/forms') !== -1; },
    status: 200, body: {}
  });
  carregarPagina('./enviar-evento.html');
  registro['casa'].value = 'DOCK';
  registro['endereco'].value = 'Rua Itajaí, 35';
  registro['titulo'].value = 'MINILAB apresenta HOLZ²';
  registro['data'].value = '2099-12-11';
  registro['hora-inicio'].value = '22:00';
  registro['lineup'].value = 'HOLZ²';
  await disparar(registro['form-evento'], 'submit');
  await tick(30);
  var google = chamadasFetch.find(function (c) { return c.url.indexOf('formResponse') !== -1; });
  ok(!!google, 'enviar-evento: Supabase fora => tenta o Google Forms');
  ok(google && google.opts.body.get('entry.1988504162') === 'DOCK', 'enviar-evento: fallback manda a casa certa');
  ok(google && google.opts.body.get('entry.1810606758') === 'MINILAB apresenta HOLZ²', 'enviar-evento: fallback manda o título certo');
  ok(registro['estado-ok'].hidden === false, 'enviar-evento: mostra sucesso via fallback');
  ok(/Google/.test(registro['estado-ok'].innerHTML), 'enviar-evento: sucesso via fallback avisa que foi pelo Google');

  // --- enviar-evento: os dois falham => erro, sem sucesso inventado
  resetStubs();
  global.CenaSupabase = { enviarPublico: function () { return Promise.reject(new Error('pausado')); } };
  respostasFetch.push({ match: function (u) { return u.indexOf('docs.google.com') !== -1; }, erro: 'rede fora' });
  carregarPagina('./enviar-evento.html');
  registro['casa'].value = 'DOCK';
  registro['endereco'].value = 'Rua Itajaí, 35';
  registro['titulo'].value = 'T';
  registro['data'].value = '2099-12-11';
  registro['hora-inicio'].value = '22:00';
  registro['lineup'].value = 'X';
  await disparar(registro['form-evento'], 'submit');
  await tick(30);
  ok(registro['estado-ok'].hidden === true, 'enviar-evento: tudo falhou => sem sucesso inventado');
  ok(registro['estado-erro'].hidden === false, 'enviar-evento: tudo falhou => mostra erro');

  // --- enviar-evento: sem hora confirmada + observação vão pro pendente
  resetStubs();
  var enviado = null;
  global.CenaSupabase = { enviarPublico: function (tabela, linha) {
    enviado = { tabela: tabela, linha: linha };
    return Promise.resolve(null);
  } };
  carregarPagina('./enviar-evento.html');
  registro['casa'].value = 'DOCK';
  registro['endereco'].value = 'Rua Itajaí, 35';
  registro['titulo'].value = 'GUEST w/ Laura Solar';
  registro['data'].value = '2099-01-09';
  registro['hora-confirmar'].checked = true;
  registro['lineup'].value = 'Laura Solar';
  registro['observacoes'].value = 'Horário a confirmar com a casa';
  await disparar(registro['form-evento'], 'submit');
  await tick(30);
  ok(enviado && enviado.tabela === 'events' && enviado.linha.start_time === null,
    'enviar-evento: sem hora confirmada manda start_time null (sem hora inventada)');
  ok(enviado && enviado.linha.observacoes === 'Horário a confirmar com a casa',
    'enviar-evento: observação vai junto do pendente');
  ok(registro['estado-ok'].hidden === false && registro['estado-erro'].hidden === true,
    'enviar-evento: envio sem hora confirmada mostra sucesso');

  // --- enviar-evento: sem hora e sem marcar "a confirmar" => erro, não envia
  resetStubs();
  var tentativasSemHora = 0;
  global.CenaSupabase = { enviarPublico: function () { tentativasSemHora++; return Promise.resolve(null); } };
  carregarPagina('./enviar-evento.html');
  registro['casa'].value = 'DOCK';
  registro['endereco'].value = 'Rua Itajaí, 35';
  registro['titulo'].value = 'T';
  registro['data'].value = '2099-01-09';
  registro['lineup'].value = 'X';
  await disparar(registro['form-evento'], 'submit');
  await tick(30);
  ok(tentativasSemHora === 0, 'enviar-evento: sem hora e sem "a confirmar" não envia nada');
  ok(/confirmar/.test(registro['erro-hora-inicio'].textContent),
    'enviar-evento: erro de hora pede a hora ou a caixa "horário a confirmar"');

  // --- enviar-evento: banco sem a coluna observacoes (400) => grava sem a observação
  resetStubs();
  var lotes = [];
  global.CenaSupabase = { enviarPublico: function (tabela, linha) {
    lotes.push(linha);
    if ('observacoes' in linha) {
      var erroColuna = new Error("Could not find the 'observacoes' column of 'events' in the schema cache");
      erroColuna.status = 400;
      return Promise.reject(erroColuna);
    }
    return Promise.resolve(null);
  } };
  carregarPagina('./enviar-evento.html');
  registro['casa'].value = 'DOCK';
  registro['endereco'].value = 'Rua Itajaí, 35';
  registro['titulo'].value = 'GUEST w/ Laura Solar';
  registro['data'].value = '2099-01-09';
  registro['hora-inicio'].value = '22:00';
  registro['lineup'].value = 'Laura Solar';
  registro['observacoes'].value = 'Recado pra curadoria';
  await disparar(registro['form-evento'], 'submit');
  await tick(30);
  ok(lotes.length === 2 && !('observacoes' in lotes[1]) && lotes[1].title === 'GUEST w/ Laura Solar',
    'enviar-evento: coluna observacoes ausente => reenvia o evento sem a observação');
  ok(/observação não foi gravada/.test(registro['estado-ok'].innerHTML),
    'enviar-evento: avisa que a observação não foi gravada');

  // --- enviar-evento: fallback Google sem hora => manda "horário a confirmar"
  resetStubs();
  global.CenaSupabase = { enviarPublico: function () { return Promise.reject(new Error('pausado')); } };
  respostasFetch.push({
    match: function (u) { return u.indexOf('docs.google.com/forms') !== -1; },
    status: 200, body: {}
  });
  carregarPagina('./enviar-evento.html');
  registro['casa'].value = 'DOCK';
  registro['endereco'].value = 'Rua Itajaí, 35';
  registro['titulo'].value = 'GUEST w/ Laura Solar';
  registro['data'].value = '2099-01-09';
  registro['hora-confirmar'].checked = true;
  registro['lineup'].value = 'Laura Solar';
  await disparar(registro['form-evento'], 'submit');
  await tick(30);
  var googleSemHora = chamadasFetch.find(function (c) { return c.url.indexOf('formResponse') !== -1; });
  ok(googleSemHora && googleSemHora.opts.body.get('entry.563719757') === 'horário a confirmar',
    'enviar-evento: fallback Google sem hora manda "horário a confirmar"');

  // --- remover: Supabase falha => cai no Google Forms com os 3 campos
  resetStubs();
  global.CenaSupabase = { enviarPublico: function () { return Promise.reject(new Error('pausado')); } };
  respostasFetch.push({
    match: function (u) { return u.indexOf('docs.google.com/forms') !== -1; },
    status: 200, body: {}
  });
  carregarPagina('./remover.html');
  registro['nome'].value = 'Artista Teste';
  registro['soundcloud'].value = 'https://soundcloud.com/teste-artista';
  registro['motivo'].value = 'Quero sair';
  await disparar(registro['form-remover'], 'submit');
  await tick(30);
  var g2 = chamadasFetch.find(function (c) { return c.url.indexOf('formResponse') !== -1; });
  ok(!!g2, 'remover: Supabase fora => tenta o Google Forms');
  ok(g2 && g2.opts.body.get('entry.156866640') === 'https://soundcloud.com/teste-artista', 'remover: fallback manda o SoundCloud certo');
  ok(registro['estado-ok'].hidden === false, 'remover: mostra sucesso via fallback');

  // --- remover: Supabase ok (minimal, sem corpo) => Forms NÃO é chamado
  resetStubs();
  global.CenaSupabase = { enviarPublico: function () { return Promise.resolve(null); } };
  carregarPagina('./remover.html');
  registro['nome'].value = 'Artista Teste';
  registro['soundcloud'].value = 'https://soundcloud.com/teste-artista';
  registro['motivo'].value = 'Quero sair';
  await disparar(registro['form-remover'], 'submit');
  await tick(30);
  ok(chamadasFetch.length === 0, 'remover: Supabase ok (sem corpo) => Google Forms não é chamado');
  ok(registro['estado-ok'].hidden === false, 'remover: mostra sucesso com Supabase ok');
  ok(registro['estado-erro'].hidden === true, 'remover: sem erro com Supabase ok');

  // --- remover: validação continua bloqueando link inválido (não envia nada)
  resetStubs();
  var tentativas = 0;
  global.CenaSupabase = { enviarPublico: function () { tentativas++; return Promise.resolve(null); } };
  carregarPagina('./remover.html');
  registro['nome'].value = 'X';
  registro['soundcloud'].value = 'https://exemplo.com/nao-e-soundcloud';
  await disparar(registro['form-remover'], 'submit');
  await tick(30);
  ok(tentativas === 0 && chamadasFetch.length === 0, 'remover: link inválido não envia nada');
}

/* ---------- parte C: admin.html (login + aprovação) ---------- */
async function parteC() {
  console.log('C. admin.html (login de admin + aprovar)');
  resetStubs();
  storeLS['cena-supabase-auth'] = JSON.stringify({
    access_token: 'tok-admin', refresh_token: 'r',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: 'uid-admin', email: 'emaildodeko@gmail.com' }
  });
  var eventoPendente = {
    id: 7, venue: 'DOCK', address: 'Rua Itajaí, 35', title: 'MINILAB apresenta HOLZ²',
    event_date: '2026-12-11', start_time: '22:00:00', end_time: null,
    lineup: 'HOLZ²', ticket_url: null, contact: '@minilab', status: 'pendente',
    created_at: '2026-12-08T10:00:00Z'
  };
  respostasFetch.push(
    { match: function (u) { return u.indexOf('vitrine.json') !== -1; }, status: 200,
      body: [{ artista: 'Wes', titulo: 'Use Somebody (Wes edit)', url: 'https://soundcloud.com/x', data: '2026-11-25', genero: 'House' }] },
    { match: function (u) { return u.indexOf('status.json') !== -1; }, status: 200,
      body: { faixas: 1, artistas: 1, novas_faixas: [], perfis_com_falha: 0, atualizado_em: '2026-12-08T01:07:27Z' } },
    { match: function (u) { return u.indexOf('historico.json') !== -1; }, status: 200, body: [] },
    { match: function (u) { return u.indexOf('/rest/v1/profiles') !== -1; }, status: 200, body: [{ role: 'admin' }] },
    { match: function (u) { return u.indexOf('/rest/v1/events') !== -1 && u.indexOf('status=eq.pendente') !== -1; },
      status: 200, body: [eventoPendente] },
    { match: function (u) { return u.indexOf('/rest/v1/removal_requests') !== -1; }, status: 200, body: [] },
    { match: function (u) { return u.indexOf('/rest/v1/interviews') !== -1; }, status: 200,
      body: [{ id: 3, artist_name: 'Wes', soundcloud_url: 'https://soundcloud.com/wesley-lachouski',
               published_at: '2026-12-08', answer_1: null, answer_2: null, answer_3: null, featured_track_url: null }] },
    { match: function (u, o) { return u.indexOf('/rest/v1/events') !== -1 && o.method === 'PATCH'; },
      status: 200, body: [{ id: 7, status: 'aprovado' }] }
  );
  global.CenaSupabase = SB;
  carregarPagina('./admin.html');
  await tick(60);

  ok(registro['sec-aprovacao'].hidden === false, 'admin: logado como admin => seção de aprovação aparece');
  ok(registro['sec-entrevistas'].hidden === false, 'admin: logado como admin => seção de entrevistas aparece');
  ok(registro['form-login'].hidden === true, 'admin: logado => form de login some');
  ok(/MINILAB/.test(registro['aprovacao-eventos'].innerHTML), 'admin: evento pendente é listado com título');
  ok(/@minilab/.test(registro['aprovacao-eventos'].innerHTML), 'admin: contato do pedido aparece só pro admin logado');
  ok(/Wes/.test(registro['lista-entrevistas'].innerHTML), 'admin: entrevista do Wes é listada');

  // Clica em Aprovar: monta o clique como o navegador faria.
  var antes = chamadasFetch.length;
  var card = { getAttribute: function (a) { return a === 'data-id' ? '7' : null; },
                parentElement: { id: 'aprovacao-eventos' } };
  var botao = {
    disabled: false, textContent: 'Aprovar',
    getAttribute: function (a) { return a === 'data-acao' ? 'aprovar' : null; },
    closest: function (sel) {
      if (sel === 'button[data-acao]') { return botao; }
      if (sel === '[data-id]') { return card; }
      return null;
    }
  };
  await disparar(registro['aprovacao-eventos'], 'click', { target: botao });
  await tick(60);
  var patch = chamadasFetch.slice(antes).find(function (c) { return c.opts.method === 'PATCH'; });
  ok(!!patch, 'admin: aprovar dispara PATCH');
  ok(patch && patch.url.indexOf('/rest/v1/events?id=eq.7') !== -1, 'admin: PATCH mira o evento certo');
  ok(patch && JSON.parse(patch.opts.body).status === 'aprovado', 'admin: PATCH manda status=aprovado');
  ok(patch && patch.opts.headers.Authorization === 'Bearer tok-admin', 'admin: PATCH usa o token do usuário logado');
}

/* ---------- roda tudo ---------- */
(async function () {
  try {
    await parteA();
    await parteB();
    await parteC();
  } catch (e) {
    failed++;
    console.log('  FALHOU (exceção) - ' + (e && e.stack || e));
  }
  console.log('\n' + passed + ' ok, ' + failed + ' falharam');
  process.exit(failed ? 1 : 0);
})();

