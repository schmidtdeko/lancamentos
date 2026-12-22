// supabase-client.js — cliente mínimo do Supabase para o site estático.
//
// O site não tem backend e não tem build: este arquivo fala direto com a
// API do projeto Supabase (PostgREST + GoTrue) usando só `fetch`, sem
// depender do SDK oficial. Mesmo padrão UMD do curadoria.js: no navegador
// vira `window.CenaSupabase`; no Node vira `module.exports` (pra testes).
//
// CHAVES — leia antes de mexer:
//   * A chave abaixo é a PUBLISHABLE (anon). Ela é pública POR DESIGN e foi
//     feita para ir no código do site: sozinha, ela não abre nada além do
//     que as políticas de RLS permitem (ver o schema no README, seção
//     "Supabase"). Visitante anônimo só lê eventos aprovados e entrevistas
//     publicadas, e só consegue ENVIAR evento/remoção/voto — sempre como
//     pendente. Nada de apagar, nada de aprovar, nada de ver contato.
//   * A chave SERVICE_ROLE nunca entra aqui, nem em nenhum arquivo do repo.
//     Quem tiver ela faz tudo no banco. Ela fica só no painel do Supabase.
//   * O login do André (admin) é email+senha no Supabase Auth. A senha
//     nunca aparece no código: o navegador guarda só o token da sessão.
//
// Se o projeto pausar (plano Free pausa após 7 dias sem uso), as chamadas
// falham — as páginas tratam isso como "Supabase fora do ar" e oferecem o
// formulário do Google como alternativa. Ver README, seção "Supabase".
// O envio público ainda tenta acordar o projeto antes de desistir: até 3
// tentativas, com uma leitura de despertar entre elas (ver enviarPublico).
(function (global, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  global.CenaSupabase = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var SUPABASE_URL = 'https://kkzhbyxovkwdtyanoavu.supabase.co';
  var SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_YJ4sdHgNUkHL2vxzpjpzdw_VBOysTnN';

  // O projeto Free (Nano) "acorda" devagar depois de parado: o primeiro
  // acesso pode demorar. 30 s é folga pra isso sem travar a página — e o
  // envio público tenta de novo com uma leitura de despertar no meio
  // (ver enviarPublico), antes de desistir para o formulário do Google.
  var TIMEOUT_MS = 30000;
  var ENVIAR_TIMEOUTS_MS = [30000, 60000, 60000];
  var ENVIAR_ESPERA_MS = 5000;
  var REALTIME_BATIMENTO_MS = 30000;
  var REALTIME_RECONEXAO_MS = [2000, 5000, 10000];
  var SESSAO_CHAVE = 'cena-supabase-auth';

  function temLocalStorage() {
    try { return typeof localStorage !== 'undefined' && !!localStorage; }
    catch (e) { return false; }
  }

  function erroSupabase(resposta, padrao, statusHttp) {
    var msg = padrao || 'O Supabase não respondeu.';
    if (resposta && typeof resposta.message === 'string' && resposta.message) {
      msg = resposta.message;
    }
    var erro = new Error(msg);
    erro.status = statusHttp || (resposta && resposta.status) || null;
    return erro;
  }

  function comTimeout(ms) {
    if (typeof AbortController === 'undefined') {
      return { signal: undefined, limpar: function () {} };
    }
    var controle = new AbortController();
    var timer = setTimeout(function () { controle.abort(); }, ms);
    return { signal: controle.signal, limpar: function () { clearTimeout(timer); } };
  }

  function requisicao(caminho, opcoes, token) {
    opcoes = opcoes || {};
    var tempo = comTimeout(opcoes.timeoutMs || TIMEOUT_MS);
    var cabecalhos = {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: 'Bearer ' + (token || SUPABASE_PUBLISHABLE_KEY),
      'Content-Type': 'application/json'
    };
    if (opcoes.prefer) { cabecalhos.Prefer = opcoes.prefer; }
    return fetch(SUPABASE_URL + caminho, {
      method: opcoes.method || 'GET',
      headers: cabecalhos,
      body: opcoes.body ? JSON.stringify(opcoes.body) : undefined,
      signal: tempo.signal
    }).then(function (res) {
      tempo.limpar();
      if (res.status === 204) { return null; }
      return res.json().catch(function () { return null; }).then(function (corpo) {
        if (!res.ok) { throw erroSupabase(corpo, 'O Supabase devolveu erro ' + res.status + '.', res.status); }
        return corpo;
      });
    }).catch(function (e) {
      tempo.limpar();
      if (e && e.name === 'AbortError') {
        throw new Error('O Supabase demorou demais pra responder (projeto pausado?).');
      }
      if (e instanceof Error && e.status) { throw e; }
      throw new Error('Não deu pra falar com o Supabase — sem conexão ou projeto fora do ar.');
    });
  }

  /* ------------------------------ sessão ------------------------------ */

  function carregarSessao() {
    if (!temLocalStorage()) { return null; }
    try {
      var cru = localStorage.getItem(SESSAO_CHAVE);
      if (!cru) { return null; }
      var sessao = JSON.parse(cru);
      return sessao && sessao.access_token ? sessao : null;
    } catch (e) { return null; }
  }

  function guardarSessao(sessao) {
    if (!temLocalStorage()) { return; }
    try {
      if (sessao) { localStorage.setItem(SESSAO_CHAVE, JSON.stringify(sessao)); }
      else { localStorage.removeItem(SESSAO_CHAVE); }
    } catch (e) { /* armazenamento indisponível: a sessão só dura a página */ }
  }

  function sessaoExpirada(sessao) {
    if (!sessao || !sessao.expires_at) { return true; }
    // 30 s de folga: renova antes de expirar de fato.
    return (sessao.expires_at * 1000) < (Date.now() + 30000);
  }

  function obterSessao() {
    var sessao = carregarSessao();
    if (!sessao) { return Promise.resolve(null); }
    if (!sessaoExpirada(sessao)) { return Promise.resolve(sessao); }
    if (!sessao.refresh_token) { guardarSessao(null); return Promise.resolve(null); }
    return requisicao('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      body: { refresh_token: sessao.refresh_token }
    }).then(function (nova) {
      var atualizada = {
        access_token: nova.access_token,
        refresh_token: nova.refresh_token || sessao.refresh_token,
        expires_at: nova.expires_at,
        user: nova.user || sessao.user
      };
      guardarSessao(atualizada);
      return atualizada;
    }).catch(function () {
      guardarSessao(null);
      return null;
    });
  }

  /* ------------------------------ auth ------------------------------ */

  // Login do admin (André). A senha vai direto pro Supabase Auth por HTTPS
  // e nunca é guardada: só o token da sessão fica no navegador.
  function entrar(email, senha) {
    return requisicao('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: { email: email, password: senha }
    }).then(function (res) {
      var sessao = {
        access_token: res.access_token,
        refresh_token: res.refresh_token,
        expires_at: res.expires_at,
        user: res.user
      };
      guardarSessao(sessao);
      return sessao;
    }).catch(function (e) {
      if (e && e.status === 400) {
        throw new Error('E-mail ou senha inválidos.');
      }
      throw e;
    });
  }

  // Recuperação de senha do admin: pede o e-mail de redefinição ao
  // Supabase Auth. A resposta é sempre genérica na tela, exista ou não
  // a conta, para não virar oráculo de e-mail cadastrado.
  function pedirRecuperacaoSenha(email, redirectTo) {
    return requisicao('/auth/v1/recover', {
      method: 'POST',
      body: { email: email, redirect_to: redirectTo }
    });
  }

  // Troca a senha usando o token temporário que vem no link de
  // recuperação (fragmento da URL, type=recovery). O token nunca é
  // guardado: só vai no cabeçalho desta chamada.
  function redefinirSenha(tokenRecuperacao, novaSenha) {
    return requisicao('/auth/v1/user', {
      method: 'PUT',
      body: { password: novaSenha }
    }, tokenRecuperacao);
  }

  function sair() {
    var sessao = carregarSessao();
    guardarSessao(null);
    if (!sessao) { return Promise.resolve(); }
    return requisicao('/auth/v1/logout', {
      method: 'POST', body: {}
    }, sessao.access_token).catch(function () { /* sair local já basta */ });
  }

  // true só se a sessão é válida E o perfil no banco tem role='admin'.
  // Qualquer outro usuário logado (ou ninguém) devolve false.
  function souAdmin() {
    return obterSessao().then(function (sessao) {
      if (!sessao || !sessao.user) { return false; }
      return requisicao(
        '/rest/v1/profiles?select=role&id=eq.' + encodeURIComponent(sessao.user.id),
        { method: 'GET' },
        sessao.access_token
      ).then(function (linhas) {
        return Array.isArray(linhas) && linhas.length > 0 && linhas[0].role === 'admin';
      }).catch(function () { return false; });
    });
  }

  /* ------------------------------ dados ------------------------------ */

  function listarPendentes(tabela) {
    return obterSessao().then(function (sessao) {
      if (!sessao) { throw new Error('Faça login para ver as pendências.'); }
      return requisicao(
        '/rest/v1/' + tabela + '?select=*&status=eq.pendente&order=created_at.asc',
        { method: 'GET' },
        sessao.access_token
      );
    });
  }

  function mudarStatus(tabela, id, status) {
    return obterSessao().then(function (sessao) {
      if (!sessao) { throw new Error('Faça login para aprovar.'); }
      return requisicao(
        '/rest/v1/' + tabela + '?id=eq.' + encodeURIComponent(id),
        { method: 'PATCH', body: { status: status }, prefer: 'return=representation' },
        sessao.access_token
      );
    });
  }

  /* Leitura pública da agenda: só eventos aprovados e só as colunas que
     podem aparecer no site — `contact` fica de fora de propósito, mesmo
     a policy de RLS liberando a linha aprovada inteira. Se a coluna
     `eletronico` ainda não existir no banco (migration pendente), a
     primeira leitura falha com 400 e repetimos sem ela: a agenda segue
     funcionando, só que casa "só eletrônico" não libera evento aprovado
     até a coluna existir e o admin marcar. */
  var COLUNAS_EVENTO_PUBLICO =
    'id,venue,address,title,event_date,start_time,end_time,lineup,ticket_url,status';
  function listarEventosAprovados() {
    var filtro = '&status=eq.aprovado&order=event_date.asc,start_time.asc';
    return requisicao(
      '/rest/v1/events?select=' + COLUNAS_EVENTO_PUBLICO + ',eletronico' + filtro,
      { method: 'GET' }
    ).catch(function (erro) {
      if (!erro || erro.status !== 400) { throw erro; }
      return requisicao(
        '/rest/v1/events?select=' + COLUNAS_EVENTO_PUBLICO + filtro,
        { method: 'GET' }
      );
    });
  }

  /* Aprovar evento gravando junto a marca de rolê eletrônico que o admin
     conferiu no painel. Sem a coluna no banco ainda, aprova só o status
     e avisa quem chamou (`semColunaEletronico`) — aprovar não pode
     quebrar por causa da migration pendente. */
  function aprovarEvento(id, eletronico) {
    return obterSessao().then(function (sessao) {
      if (!sessao) { throw new Error('Faça login para aprovar.'); }
      var caminho = '/rest/v1/events?id=eq.' + encodeURIComponent(id);
      return requisicao(caminho, {
        method: 'PATCH',
        body: { status: 'aprovado', eletronico: eletronico === true },
        prefer: 'return=representation'
      }, sessao.access_token).then(function (linhas) {
        return { linhas: linhas, semColunaEletronico: false };
      }).catch(function (erro) {
        if (!erro || erro.status !== 400) { throw erro; }
        return requisicao(caminho, {
          method: 'PATCH',
          body: { status: 'aprovado' },
          prefer: 'return=representation'
        }, sessao.access_token).then(function (linhas) {
          return { linhas: linhas, semColunaEletronico: true };
        });
      });
    });
  }

  // Envio público (sem login): vale para events, removal_requests e votes.
  // O RLS só aceita o insert se vier como pendente — por isso o status vai
  // no corpo. O projeto Free acorda devagar depois de parado (o primeiro
  // acesso ao vivo levou ~100 s): por isso o envio tenta até 3 vezes —
  // entre uma tentativa e outra faz uma leitura leve, que força o projeto
  // a acordar, e espera um pouco. Só depois de esgotar as tentativas é que
  // a página usa o formulário do Google como alternativa (nunca some com
  // o envio). Erro 4xx (ex.: RLS recusando) não é tentado de novo: não é
  // o projeto dormindo, é o envio que não passa.
  // O POST usa Prefer: return=minimal e NÃO pede a linha de volta: desde a
  // migration 20261214_eventos_eletronico.sql o anon não lê a coluna
  // `contact` de public.events, então return=representation devolve
  // 401 permission denied for table events e o envio caía no Google. Com
  // return=minimal o banco grava e responde 201 sem corpo (não há linha
  // pra ler). Nenhum chamador usa a linha devolvida — não voltar pra
  // return=representation nem pedir select de colunas.
  // `opcoes` (só pros testes): { timeouts: [ms...], esperaMs }.
  function dormir(ms) {
    return new Promise(function (res) { setTimeout(res, ms); });
  }

  function deveTentarDeNovo(erro) {
    if (!erro) { return true; }
    var s = erro.status;
    if (s) { return s === 429 || s >= 500; }
    return true; // sem status: rede ou timeout — o projeto pode estar acordando
  }

  // Leitura leve que acorda o projeto: um GET barato que, no projeto
  // dormindo, é o que tira ele da pausa. Nunca rejeita: quem chama só
  // quer saber se acordou, não precisa do dado.
  function acordarProjeto(timeoutMs) {
    return requisicao('/rest/v1/events?select=id&limit=1', {
      method: 'GET', timeoutMs: timeoutMs || 60000
    }).catch(function () { return null; });
  }

  // A mesma leitura leve, pra keep-alive (a Action diária usa o curl;
  // ver README). Devolve true se o projeto respondeu.
  function ping() {
    return acordarProjeto(30000).then(function (r) { return r !== null; });
  }

  function enviarPublico(tabela, linha, opcoes) {
    opcoes = opcoes || {};
    var timeouts = opcoes.timeouts || ENVIAR_TIMEOUTS_MS;
    var espera = (typeof opcoes.esperaMs === 'number') ? opcoes.esperaMs : ENVIAR_ESPERA_MS;
    var tentativa = 0;
    function tentar() {
      var timeoutMs = timeouts[Math.min(tentativa, timeouts.length - 1)];
      return requisicao('/rest/v1/' + tabela, {
        // return=minimal: ver comentario acima (anon sem leitura de contact
        // desde a migration de 14/12/2026). Resolve com null, sem corpo.
        method: 'POST', body: linha, prefer: 'return=minimal', timeoutMs: timeoutMs
      }).catch(function (erro) {
        tentativa += 1;
        if (tentativa >= timeouts.length || !deveTentarDeNovo(erro)) { throw erro; }
        return acordarProjeto(60000).then(function () { return dormir(espera); }).then(tentar);
      });
    }
    return tentar();
  }

  /* ------------------------------ realtime ------------------------------ */
  // Supabase Realtime sem SDK: WebSocket puro no protocolo Phoenix.
  // O cliente entra num canal "realtime:<nome>" com a config (mudanças
  // no banco ou presença) e o servidor empurra os eventos. Nada de
  // biblioteca externa — só WebSocket, que todo navegador moderno tem.
  //
  // Dois usos neste arquivo:
  //   * assinarPendentes(): o /admin logado recebe INSERT/UPDATE em
  //     events e removal_requests na hora, sem recarregar a página.
  //     Entra com o token do usuário logado (admin): o RLS do Realtime
  //     é o mesmo do banco — anônimo não receberia os pendentes.
  //
  // Se o Realtime cair, o painel continua funcionando com a
  // leitura normal: o canal tenta reconectar 3 vezes (2 s, 5 s, 10 s)
  // e depois desiste em silêncio, sem erro na tela.
  var REALTIME_URL = SUPABASE_URL.replace(/^http/, 'ws') +
    '/realtime/v1/websocket?apikey=' + SUPABASE_PUBLISHABLE_KEY + '&vsn=1.0.0';

  function criarCanalRealtime(opcoes) {
    var WS = opcoes.WebSocket || (typeof WebSocket !== 'undefined' ? WebSocket : null);
    if (!WS) {
      if (opcoes.aoEstado) { try { opcoes.aoEstado('indisponivel'); } catch (e) {} }
      return null;
    }
    var ref = 0;
    var tentativa = 0;
    var fechado = false;
    var entrou = false;
    var ws = null;
    var timerBatimento = null;
    var timerReconexao = null;
    var refEntrada = null;
    var esperas = opcoes.esperasReconexaoMs || REALTIME_RECONEXAO_MS;

    function avisarEstado(estado) {
      if (opcoes.aoEstado) { try { opcoes.aoEstado(estado); } catch (e) {} }
    }
    function limparTimers() {
      if (timerBatimento) { clearInterval(timerBatimento); timerBatimento = null; }
      if (timerReconexao) { clearTimeout(timerReconexao); timerReconexao = null; }
    }
    function enviar(obj) {
      try { if (ws && ws.readyState === 1) { ws.send(JSON.stringify(obj)); } } catch (e) {}
    }
    function batimento() {
      ref += 1;
      enviar({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(ref) });
    }
    function entrar() {
      ref += 1;
      refEntrada = String(ref);
      enviar({
        topic: opcoes.topico, event: 'phx_join',
        payload: { access_token: opcoes.token, config: opcoes.config || {} },
        ref: refEntrada
      });
    }
    function agendarReconexao() {
      if (fechado) { return; }
      var espera = esperas[tentativa];
      if (espera == null) { avisarEstado('desligado'); return; }
      tentativa += 1;
      avisarEstado('reconectando');
      timerReconexao = setTimeout(conectar, espera);
    }
    function conectar() {
      if (fechado) { return; }
      limparTimers();
      var socket;
      try { socket = new WS(REALTIME_URL); } catch (e) { agendarReconexao(); return; }
      ws = socket;
      socket.onopen = function () {
        tentativa = 0;
        entrar();
        timerBatimento = setInterval(batimento, opcoes.batimentoMs || REALTIME_BATIMENTO_MS);
      };
      socket.onmessage = function (ev) {
        var msg;
        try { msg = JSON.parse(ev.data); } catch (e) { return; }
        if (!msg || msg.topic !== opcoes.topico) { return; }
        if (msg.event === 'phx_reply') {
          if (msg.ref === refEntrada) {
            var status = msg.payload && msg.payload.status;
            if (status === 'ok') {
              entrou = true;
              avisarEstado('ligado');
              if (opcoes.aoEntrar) { try { opcoes.aoEntrar(); } catch (e) {} }
            } else { avisarEstado('erro'); }
          }
          return;
        }
        if (opcoes.aoMensagem) { try { opcoes.aoMensagem(msg.event, msg.payload); } catch (e) {} }
      };
      socket.onclose = function () {
        limparTimers();
        entrou = false;
        if (!fechado) { agendarReconexao(); }
      };
      socket.onerror = function () {
        try { socket.close(); } catch (e) {}
      };
    }
    conectar();
    return {
      desconectar: function () {
        fechado = true;
        limparTimers();
        try { if (ws) { ws.close(); } } catch (e) {}
        ws = null;
      },
      conectado: function () { return entrou; }
    };
  }

  // Assina INSERT/UPDATE em events e removal_requests para o admin
  // logado. `aoMudar` recebe { tabela, tipo, registro, antigo } a cada
  // mudança; `aoEstado` recebe 'ligado' | 'reconectando' | 'desligado' |
  // 'erro' | 'indisponivel'. Resolve null sem sessão ou sem WebSocket —
  // o /admin segue carregando a lista por REST nesses casos.
  // `opcoes` (só pros testes): { WebSocket, batimentoMs, esperasReconexaoMs }.
  function assinarPendentes(aoMudar, aoEstado, opcoes) {
    opcoes = opcoes || {};
    return obterSessao().then(function (sessao) {
      if (!sessao || !sessao.user) { return null; }
      return criarCanalRealtime({
        topico: 'realtime:cena-admin-pendentes',
        token: sessao.access_token,
        config: { postgres_changes: [
          { event: '*', schema: 'public', table: 'events' },
          { event: '*', schema: 'public', table: 'removal_requests' }
        ] },
        WebSocket: opcoes.WebSocket,
        batimentoMs: opcoes.batimentoMs,
        esperasReconexaoMs: opcoes.esperasReconexaoMs,
        aoEstado: aoEstado,
        aoMensagem: function (evento, carga) {
          if (evento !== 'postgres_changes' || !aoMudar) { return; }
          var dado = (carga && carga.data) || carga || {};
          aoMudar({
            tabela: dado.table || null,
            tipo: dado.type || null,
            registro: dado.record || null,
            antigo: dado.old_record || null
          });
        }
      });
    });
  }

  function listarEntrevistas() {
    return obterSessao().then(function (sessao) {
      if (!sessao) { throw new Error('Faça login para ver as entrevistas.'); }
      return requisicao(
        '/rest/v1/interviews?select=*&order=published_at.desc,created_at.desc',
        { method: 'GET' },
        sessao.access_token
      );
    });
  }

  function salvarEntrevista(id, campos) {
    return obterSessao().then(function (sessao) {
      if (!sessao) { throw new Error('Faça login para editar.'); }
      return requisicao(
        '/rest/v1/interviews?id=eq.' + encodeURIComponent(id),
        { method: 'PATCH', body: campos, prefer: 'return=representation' },
        sessao.access_token
      );
    });
  }

  function criarEntrevista(campos) {
    return obterSessao().then(function (sessao) {
      if (!sessao) { throw new Error('Faça login para criar.'); }
      return requisicao('/rest/v1/interviews', {
        method: 'POST', body: campos, prefer: 'return=representation'
      }, sessao.access_token);
    });
  }

  /* Caixa de curadoria: respostas do André no /admin para processar
     depois (capacidade de casa, cidade-base, identidade, pauta). Só
     admin, pela RLS da tabela notas_curadoria. */
  function listarNotasCuradoria() {
    return obterSessao().then(function (sessao) {
      if (!sessao) { throw new Error('Faça login para ver as notas.'); }
      return requisicao('/rest/v1/notas_curadoria?select=*&order=created_at.desc',
        { method: 'GET' }, sessao.access_token);
    });
  }
  function salvarNotaCuradoria(campos) {
    return obterSessao().then(function (sessao) {
      if (!sessao) { throw new Error('Faça login para salvar a nota.'); }
      return requisicao('/rest/v1/notas_curadoria', {
        method: 'POST', body: campos, prefer: 'return=representation'
      }, sessao.access_token);
    });
  }
  function marcarNotaProcessada(id) {
    return obterSessao().then(function (sessao) {
      if (!sessao) { throw new Error('Faça login para atualizar a nota.'); }
      return requisicao('/rest/v1/notas_curadoria?id=eq.' + encodeURIComponent(id), {
        method: 'PATCH',
        body: { status: 'processado', updated_at: new Date().toISOString() },
        prefer: 'return=representation'
      }, sessao.access_token);
    });
  }

  return {
    SUPABASE_URL: SUPABASE_URL,
    entrar: entrar,
    pedirRecuperacaoSenha: pedirRecuperacaoSenha,
    redefinirSenha: redefinirSenha,
    sair: sair,
    obterSessao: obterSessao,
    souAdmin: souAdmin,
    listarPendentes: listarPendentes,
    mudarStatus: mudarStatus,
    listarEventosAprovados: listarEventosAprovados,
    aprovarEvento: aprovarEvento,
    enviarPublico: enviarPublico,
    ping: ping,
    assinarPendentes: assinarPendentes,
    listarEntrevistas: listarEntrevistas,
    salvarEntrevista: salvarEntrevista,
    criarEntrevista: criarEntrevista,
    listarNotasCuradoria: listarNotasCuradoria,
    salvarNotaCuradoria: salvarNotaCuradoria,
    marcarNotaProcessada: marcarNotaProcessada
  };
});
