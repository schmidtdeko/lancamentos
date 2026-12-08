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
(function (global, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  global.CenaSupabase = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var SUPABASE_URL = 'https://kkzhbyxovkwdtyanoavu.supabase.co';
  var SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_YJ4sdHgNUkHL2vxzpjpzdw_VBOysTnN';

  // O projeto Free (Nano) "acorda" devagar depois de parado: o primeiro
  // acesso pode demorar. 30 s é folga pra isso sem travar a página.
  var TIMEOUT_MS = 30000;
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

  // Envio público (sem login): vale para events, removal_requests e votes.
  // O RLS só aceita o insert se vier como pendente — por isso o status vai
  // no corpo. Se o projeto estiver pausado, isto falha e a página usa o
  // formulário do Google como alternativa (nunca some com o envio).
  function enviarPublico(tabela, linha) {
    return requisicao('/rest/v1/' + tabela, {
      method: 'POST', body: linha, prefer: 'return=representation'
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

  return {
    SUPABASE_URL: SUPABASE_URL,
    entrar: entrar,
    sair: sair,
    obterSessao: obterSessao,
    souAdmin: souAdmin,
    listarPendentes: listarPendentes,
    mudarStatus: mudarStatus,
    enviarPublico: enviarPublico,
    listarEntrevistas: listarEntrevistas,
    salvarEntrevista: salvarEntrevista,
    criarEntrevista: criarEntrevista
  };
});
