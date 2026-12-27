// test-realtime-webhook.js — testes do Realtime, da do retry
// do envio e da Edge Function de aviso.
// Roda com: node test-realtime-webhook.js
// Não toca no banco de produção: fetch e WebSocket são falsos, e a Edge
// Function roda numa vm com Deno e fetch falsos. Nenhum e-mail é enviado
// de verdade: o Resend também é falso.
'use strict';

var fs = require('fs');
var vm = require('vm');
var passed = 0, failed = 0;
function ok(cond, nome) {
  if (cond) { passed++; console.log('  ok - ' + nome); }
  else { failed++; console.log('  FALHOU - ' + nome); }
}
function tick(ms) { return new Promise(function (r) { setTimeout(r, ms || 10); }); }

/* ---------- stubs globais ---------- */
var chamadasFetch = [];
var respostasFetch = []; // [{match: fn(url, opts), status, body}] ou {erro}
function respostaJson(status, body) {
  return { ok: status >= 200 && status < 300, status: status, json: function () { return Promise.resolve(body); } };
}
function fetchFalso(url, opts) {
  chamadasFetch.push({ url: url, opts: opts || {} });
  for (var i = 0; i < respostasFetch.length; i++) {
    if (respostasFetch[i].match(url, opts || {})) {
      var r = respostasFetch[i];
      if (r.erro) { return Promise.reject(new Error(r.erro)); }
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

function resetStubs() {
  chamadasFetch = [];
  respostasFetch = [];
  storeLS = {};
}

function guardarSessaoValida() {
  storeLS['cena-supabase-auth'] = JSON.stringify({
    access_token: 'tok-admin',
    refresh_token: 'ref-admin',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: 'u-admin', email: 'admin@cena' }
  });
}

var SB = require('./supabase-client.js');

/* ---------- WebSocket falso ---------- */
function WSfalso(url) {
  this.url = url;
  this.readyState = 0;
  this.enviadas = [];
  WSfalso.instancias.push(this);
}
WSfalso.instancias = [];
WSfalso.prototype.send = function (s) { this.enviadas.push(JSON.parse(s)); };
WSfalso.prototype.close = function () {
  this.readyState = 3;
  if (this.onclose) { this.onclose(); }
};
WSfalso.prototype.abrir = function () {
  this.readyState = 1;
  if (this.onopen) { this.onopen(); }
};
WSfalso.prototype.receber = function (obj) {
  if (this.onmessage) { this.onmessage({ data: JSON.stringify(obj) }); }
};
WSfalso.prototype.ultimaEnviada = function () {
  return this.enviadas[this.enviadas.length - 1];
};
function resetWS() { WSfalso.instancias = []; }

/* ---------- parte A: retry do envio ---------- */
async function parteA() {
  console.log('A. retry do envio (projeto frio)');

  // 1. Falha duas vezes na rede, acorda no meio e consegue na terceira.
  resetStubs();
  var tentativasPost = 0;
  // Troca o fetch por um contador: reescreve o fetch falso para esta parte.
  var fetchOriginal = global.fetch;
  var chamadas = [];
  global.fetch = function (url, opts) {
    chamadas.push({ url: url, opts: opts || {} });
    if (url.indexOf('/rest/v1/events') !== -1 && (opts || {}).method === 'POST') {
      tentativasPost += 1;
      if (tentativasPost < 3) { return Promise.reject(new Error('fetch failed')); }
      // return=minimal: 201 sem corpo (não há linha pra ler).
      return Promise.resolve({
        ok: true, status: 201,
        json: function () { return Promise.reject(new Error('corpo vazio')); }
      });
    }
    return Promise.resolve(respostaJson(200, [])); // GET de despertar
  };
  var linhas = await SB.enviarPublico('events', { venue: 'DOCK', status: 'pendente' },
    { timeouts: [10, 10, 10], esperaMs: 0 });
  ok(linhas === null, 'retry: consegue na terceira tentativa e resolve sem corpo');
  ok(chamadas.filter(function (c) { return c.opts.method === 'POST'; })
    .every(function (c) { return c.opts.headers.Prefer === 'return=minimal'; }),
    'retry: todo POST usa Prefer: return=minimal');
  ok(tentativasPost === 3, 'retry: tentou o POST 3 vezes');
  var gets = chamadas.filter(function (c) { return (c.opts.method || 'GET') === 'GET'; });
  ok(gets.length === 2, 'retry: fez leitura de despertar entre as tentativas');
  ok(chamadas.filter(function (c) { return c.opts.method === 'POST'; }).length === 3,
    'retry: ordem POST, despertar, POST, despertar, POST');
  global.fetch = fetchOriginal;

  // 2. Se tudo falha, rejeita (e a página cai no Google).
  resetStubs();
  respostasFetch.push({ match: function () { return true; }, erro: 'fetch failed' });
  var erroFinal = null;
  try {
    await SB.enviarPublico('events', { venue: 'X' }, { timeouts: [10, 10], esperaMs: 0 });
  } catch (e) { erroFinal = e; }
  ok(erroFinal && /Supabase/.test(erroFinal.message), 'retry: esgotadas as tentativas, rejeita com erro legível');
  ok(chamadasFetch.length === 3, 'retry: 2 POSTs + 1 despertar quando tudo falha');

  // 3. Erro 400 (RLS/recusa) não é tentado de novo.
  resetStubs();
  respostasFetch.push({
    match: function () { return true; }, status: 400, body: { message: 'RLS recusou' }
  });
  var erro400 = null;
  try {
    await SB.enviarPublico('events', { venue: 'X' }, { timeouts: [10, 10, 10], esperaMs: 0 });
  } catch (e) { erro400 = e; }
  ok(erro400 && erro400.status === 400, 'retry: erro 400 não é tentado de novo');
  ok(chamadasFetch.length === 1, 'retry: erro 400 fez só 1 chamada');

  // 4. ping() diz se o projeto responde.
  resetStubs();
  respostasFetch.push({
    match: function (u) { return u.indexOf('/rest/v1/events?select=id') !== -1; },
    status: 200, body: []
  });
  ok(await SB.ping() === true, 'ping(): true quando o projeto responde');
  resetStubs();
  respostasFetch.push({ match: function () { return true; }, erro: 'fetch failed' });
  ok(await SB.ping() === false, 'ping(): false quando o projeto não responde');
}

/* ---------- parte B: Realtime no /admin ---------- */
async function parteB() {
  console.log('B. Realtime — assinarPendentes()');

  // 1. Entra no canal certo, com o token do admin e as duas tabelas.
  resetStubs(); resetWS();
  guardarSessaoValida();
  var estados = [];
  var mudancas = [];
  var assinatura = await SB.assinarPendentes(
    function (m) { mudancas.push(m); },
    function (e) { estados.push(e); },
    { WebSocket: WSfalso, batimentoMs: 60000, esperasReconexaoMs: [5] }
  );
  ok(!!assinatura, 'realtime: devolve a assinatura quando logado');
  ok(WSfalso.instancias.length === 1, 'realtime: abre 1 WebSocket');
  var ws = WSfalso.instancias[0];
  ok(ws.url.indexOf('wss://') === 0 && ws.url.indexOf('/realtime/v1/websocket') !== -1,
    'realtime: conecta no endpoint do Realtime com wss');
  ok(ws.url.indexOf('sb_publishable_') !== -1, 'realtime: usa a chave publishable na URL');
  ws.abrir();
  var join = ws.enviadas.find(function (m) { return m.event === 'phx_join'; });
  ok(!!join && join.topic === 'realtime:cena-admin-pendentes', 'realtime: entra no canal do admin');
  ok(join && join.payload.access_token === 'tok-admin', 'realtime: entra com o token do usuário logado');
  ok(join && join.payload.config.postgres_changes.length === 2 &&
    join.payload.config.postgres_changes.some(function (c) { return c.table === 'events'; }) &&
    join.payload.config.postgres_changes.some(function (c) { return c.table === 'removal_requests'; }),
    'realtime: assina events e removal_requests');
  ws.receber({ topic: 'realtime:cena-admin-pendentes', event: 'phx_reply', ref: join.ref,
    payload: { status: 'ok', response: {} } });
  ok(estados.indexOf('ligado') !== -1, 'realtime: avisa "ligado" quando o servidor aceita');

  // 2. INSERT em events chega como mudança, com tabela/tipo/registro.
  ws.receber({ topic: 'realtime:cena-admin-pendentes', event: 'postgres_changes',
    payload: { data: { schema: 'public', table: 'events', type: 'INSERT',
      record: { id: 7, title: 'TESTE — Evento ao vivo', status: 'pendente' }, old_record: null } } });
  ok(mudancas.length === 1 && mudancas[0].tabela === 'events' &&
    mudancas[0].tipo === 'INSERT' && mudancas[0].registro.id === 7,
    'realtime: INSERT em events vira mudança com registro');
  ws.receber({ topic: 'realtime:cena-admin-pendentes', event: 'postgres_changes',
    payload: { data: { schema: 'public', table: 'removal_requests', type: 'UPDATE',
      record: { id: 3, status: 'aprovado' }, old_record: { id: 3, status: 'pendente' } } } });
  ok(mudancas.length === 2 && mudancas[1].tabela === 'removal_requests' &&
    mudancas[1].tipo === 'UPDATE', 'realtime: UPDATE em removal_requests também chega');

  // 3. Batimento (heartbeat) só depois do intervalo configurado.
  await tick(30);
  var batimentos = ws.enviadas.filter(function (m) { return m.event === 'heartbeat'; });
  ok(batimentos.length === 0, 'realtime: sem batimento antes do intervalo (60000 ms no teste)');
  assinatura.desconectar();

  // 4. Queda reconecta (com espera curta no teste) e desconectar para.
  resetStubs(); resetWS();
  guardarSessaoValida();
  var estados2 = [];
  var ass2 = await SB.assinarPendentes(function () {}, function (e) { estados2.push(e); },
    { WebSocket: WSfalso, batimentoMs: 60000, esperasReconexaoMs: [5, 5] });
  var w1 = WSfalso.instancias[0];
  w1.abrir();
  w1.close(); // derruba: o onclose agenda a reconexão
  ok(estados2.indexOf('reconectando') !== -1, 'realtime: avisa "reconectando" quando cai');
  await tick(30);
  ok(WSfalso.instancias.length === 2, 'realtime: tenta reconectar depois da queda');
  ass2.desconectar();
  await tick(30);
  ok(WSfalso.instancias.length === 2, 'realtime: desconectar para as reconexões');

  // 5. Sem sessão, resolve null — o /admin segue por REST.
  resetStubs(); resetWS();
  var semSessao = await SB.assinarPendentes(function () {}, function () {},
    { WebSocket: WSfalso, batimentoMs: 60000 });
  ok(semSessao === null && WSfalso.instancias.length === 0,
    'realtime: sem login não abre socket nenhum');

  // 6. Sem WebSocket no ambiente, resolve null sem quebrar.
  resetStubs();
  guardarSessaoValida();
  var wsGlobal = global.WebSocket;
  delete global.WebSocket;
  var semWS = await SB.assinarPendentes(function () {}, function () {},
    { batimentoMs: 60000 });
  global.WebSocket = wsGlobal;
  ok(semWS === null, 'realtime: sem WebSocket disponível, resolve null');
}

/* ---------- parte D: Edge Function ---------- */
function carregarFuncao(envMap) {
  var codigo = fs.readFileSync('./supabase/functions/notify-new-submission/index.ts', 'utf8');
  var chamadasResend = [];
  var logs = [];
  var handler = null;
  var sandbox = {
    console: {
      log: function () { logs.push(Array.prototype.join.call(arguments, ' ')); },
      error: function () { logs.push(Array.prototype.join.call(arguments, ' ')); }
    },
    Deno: {
      env: { get: function (k) { return envMap[k]; } },
      serve: function (h) { handler = h; }
    },
    fetch: function (url, opts) {
      chamadasResend.push({ url: url, opts: opts || {} });
      return Promise.resolve({
        ok: true, status: 200,
        json: function () { return Promise.resolve({ id: 'resend-123' }); },
        text: function () { return Promise.resolve('{}'); }
      });
    },
    Response: Response
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(codigo, sandbox, { filename: 'notify-new-submission/index.ts' });
  return { handler: handler, chamadasResend: chamadasResend, logs: logs, sandbox: sandbox };
}

async function parteD() {
  console.log('D. Edge Function notify-new-submission');

  var evento = {
    type: 'INSERT', table: 'events', schema: 'public',
    record: { id: 9, title: 'TESTE — Evento ao vivo', venue: 'TESTE — Casa',
      address: 'Rua Teste, 123', event_date: '2026-12-31', start_time: '22:00:00',
      lineup: 'TESTE', ticket_url: null, contact: 'teste@exemplo.com', status: 'pendente' }
  };
  function requisicao(corpo, headers) {
    return new Request('https://x/functions/v1/notify-new-submission', {
      method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}),
      body: JSON.stringify(corpo)
    });
  }

  // 1. Modo seco: sem secrets, não chama o Resend e responde 200.
  var seco = carregarFuncao({});
  var respSeco = await seco.handler(requisicao(evento));
  var corpoSeco = await respSeco.json();
  ok(respSeco.status === 200 && corpoSeco.dry_run === true, 'função: sem secrets, modo seco com 200');
  ok(seco.chamadasResend.length === 0, 'função: modo seco não chama o Resend');
  ok(/TESTE — Evento ao vivo/.test(corpoSeco.assunto), 'função: modo seco registra o assunto do aviso');

  // 2. Com secrets, chama o Resend com o e-mail certo.
  var comSegredos = carregarFuncao({
    RESEND_API_KEY: 're_chave_falsa', NOTIFY_EMAIL: 'andre@exemplo.com'
  });
  var respOk = await comSegredos.handler(requisicao(evento));
  var corpoOk = await respOk.json();
  ok(respOk.status === 200 && corpoOk.ok === true && corpoOk.id === 'resend-123',
    'função: com secrets, envia e devolve o id');
  ok(comSegredos.chamadasResend.length === 1 &&
    comSegredos.chamadasResend[0].url === 'https://api.resend.com/emails',
    'função: chama a API do Resend');
  var payload = JSON.parse(comSegredos.chamadasResend[0].opts.body);
  ok(payload.to === 'andre@exemplo.com', 'função: envia para o NOTIFY_EMAIL');
  ok(/TESTE — Evento ao vivo/.test(payload.subject) && /TESTE — Casa/.test(payload.subject),
    'função: assunto tem título e casa do evento');
  ok(/22:00/.test(payload.text) && /31\/12\/2026/.test(payload.text),
    'função: texto tem data e hora do evento');
  ok(/cenablumenau\.com\.br\/admin/.test(payload.text), 'função: texto aponta pro /admin');
  ok(payload.from === 'Cena Blumenau <onboarding@resend.dev>',
    'função: remetente padrão do Resend grátis sem RESEND_FROM');

  // 2b. Evento sem hora confirmada + observação: o e-mail não deixa "às"
  // vazio, diz "horário a confirmar" e mostra a observação de quem enviou.
  var semHora = { type: 'INSERT', table: 'events', schema: 'public',
    record: { id: 10, title: 'GUEST w/ Laura Solar', venue: 'DOCK', event_date: '2027-01-09',
      start_time: null, lineup: 'Laura Solar', observacoes: 'Horário a confirmar com a casa', status: 'pendente' } };
  await comSegredos.handler(requisicao(semHora));
  var payloadSemHora = JSON.parse(comSegredos.chamadasResend[comSegredos.chamadasResend.length - 1].opts.body);
  ok(/09\/01\/2027 \(horário a confirmar\)/.test(payloadSemHora.text),
    'função: evento sem hora diz "horário a confirmar" no texto');
  ok(/às\s*\n/.test(payloadSemHora.text) === false,
    'função: evento sem hora não deixa "às" vazio no texto');
  ok(/Observações de quem enviou: Horário a confirmar com a casa/.test(payloadSemHora.text),
    'função: aviso traz a observação de quem enviou');
  ok(/horário a confirmar/.test(payloadSemHora.html) &&
    /Observações: Horário a confirmar com a casa/.test(payloadSemHora.html),
    'função: HTML do aviso também traz horário a confirmar e observação');

  // 3. Pedido de remoção monta outro assunto.
  var remocao = { type: 'INSERT', table: 'removal_requests', schema: 'public',
    record: { id: 4, artist_name: 'DJ Teste', soundcloud_url: 'https://soundcloud.com/dj-teste', reason: 'saindo', status: 'pendente' } };
  var respRem = await comSegredos.handler(requisicao(remocao));
  var corpoRem = await respRem.json();
  ok(respRem.status === 200 && corpoRem.ok === true, 'função: remoção também avisa');
  var payloadRem = JSON.parse(comSegredos.chamadasResend[comSegredos.chamadasResend.length - 1].opts.body);
  ok(/DJ Teste/.test(payloadRem.subject) && /remoção/.test(payloadRem.subject),
    'função: assunto da remoção tem o nome do artista');

  // 4. Segredo do webhook: errado barra, certo passa.
  var comSegredo = carregarFuncao({
    RESEND_API_KEY: 're_chave_falsa', NOTIFY_EMAIL: 'andre@exemplo.com',
    WEBHOOK_SECRET: 'segredo-certo'
  });
  var respErrado = await comSegredo.handler(requisicao(evento, { 'x-cena-webhook-secret': 'errado' }));
  ok(respErrado.status === 401, 'função: segredo errado dá 401');
  var respCerto = await comSegredo.handler(requisicao(evento, { 'x-cena-webhook-secret': 'segredo-certo' }));
  ok(respCerto.status === 200, 'função: segredo certo passa');

  // 5. UPDATE não avisa (o webhook só dispara INSERT mesmo).
  var respUpd = await comSegredos.handler(requisicao(
    { type: 'UPDATE', table: 'events', record: { id: 9 } }));
  var corpoUpd = await respUpd.json();
  ok(respUpd.status === 200 && corpoUpd.ignorado === 'UPDATE', 'função: UPDATE é ignorado sem avisar');

  // 6. Resend fora do ar: 502, pra o webhook tentar de novo.
  var falha = carregarFuncao({ RESEND_API_KEY: 're_chave_falsa', NOTIFY_EMAIL: 'andre@exemplo.com' });
  falha.sandbox.fetch = function () {
    return Promise.resolve({ ok: false, status: 500,
      text: function () { return Promise.resolve('erro'); } });
  };
  var respFalha = await falha.handler(requisicao(evento));
  ok(respFalha.status === 502, 'função: Resend com erro dá 502 (webhook tenta de novo)');

  // 7. Payload sem tabela/registro: 400, sem inventar aviso.
  var respRuim = await comSegredos.handler(requisicao({ type: 'INSERT' }));
  ok(respRuim.status === 400, 'função: payload sem tabela/registro dá 400');
}

/* ---------- parte E: mensagens honestas e fiação ---------- */
function parteE() {
  console.log('E. mensagens honestas + fiação nas páginas');

  var enviar = fs.readFileSync('./enviar-evento.html', 'utf8');
  var remover = fs.readFileSync('./remover.html', 'utf8');
  var admin = fs.readFileSync('./admin.html', 'utf8');
  var index = fs.readFileSync('./index.html', 'utf8');
  var cliente = fs.readFileSync('./supabase-client.js', 'utf8');

  ok(enviar.indexOf('chega pra lista de aprovação') === -1,
    'honesto: enviar-evento não promete mais que o Google chega na aprovação');
  ok(remover.indexOf('chega pra aprovação') === -1,
    'honesto: remover não promete mais que o Google chega na aprovação');
  ok(enviar.indexOf('não aparece na lista de aprovação do /admin') !== -1,
    'honesto: enviar-evento diz que o Google não aparece no /admin');
  ok(remover.indexOf('não aparece na lista de aprovação do /admin') !== -1,
    'honesto: remover diz que o Google não aparece no /admin');

  ok(enviar.indexOf('id="hora-confirmar"') !== -1,
    'enviar-evento: tem a opção "horário a confirmar"');
  ok(enviar.indexOf('id="observacoes"') !== -1,
    'enviar-evento: tem o campo de observações');
  ok(admin.indexOf('horário a confirmar') !== -1,
    'admin: evento pendente sem hora mostra "horário a confirmar"');
  ok(admin.indexOf('Observações: ') !== -1,
    'admin: painel mostra as observações de quem enviou');

  ok(admin.indexOf('assinarPendentesAoVivo') !== -1, 'admin: assina pendências ao vivo');
  ok(admin.indexOf('ao vivo') !== -1, 'admin: tem selo "ao vivo"');
  ok(admin.indexOf('desligarPendentesAoVivo') !== -1, 'admin: desliga a assinatura ao sair');

  ok(index.indexOf('supabase-client.js') !== -1, 'index: carrega supabase-client.js para a ponte admin-agenda');
  ok(index.indexOf('radio-ouvindo') === -1, 'index: sem contador de ouvintes da radio removida');
  ok(index.indexOf('radio.js') === -1, 'index: nao carrega radio.js');

  ok(cliente.indexOf('assinarPendentes') !== -1, 'cliente: exporta assinarPendentes');
  ok(cliente.indexOf('presencaRadio') === -1, 'cliente: sem presencaRadio da radio removida');
  ok(cliente.indexOf('enviarPublico') !== -1, 'cliente: enviarPublico com retry existe');
  var envio = cliente.slice(cliente.indexOf('Envio público (sem login)'),
    cliente.indexOf('/* ------------------------------ realtime'));
  ok(envio.indexOf("prefer: 'return=minimal'") !== -1,
    'cliente: enviarPublico usa Prefer: return=minimal');
  ok(envio.indexOf("prefer: 'return=representation'") === -1,
    'cliente: enviarPublico não usa return=representation (só cita no comentário)');
  ok(/contact/.test(envio) && /20261214_eventos_eletronico|14\/12\/2026/.test(envio),
    'cliente: comentário explica o porquê (anon sem contact desde a migration de 14/12/2026)');
  ok(cliente.indexOf('sb_secret_') === -1, 'cliente: sem chave secreta no código');
}

/* ---------- roda tudo ---------- */
(async function () {
  try {
    await parteA();
    await parteB();
    await parteD();
    parteE();
  } catch (e) {
    failed++;
    console.log('  FALHOU (exceção) - ' + (e && e.stack || e));
  }
  console.log('\n' + passed + ' ok, ' + failed + ' falharam');
  process.exit(failed ? 1 : 0);
})();
