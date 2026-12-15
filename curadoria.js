/* Curadoria da Vitrine Local: ranking, playlist da semana e agenda.
 *
 * Um unico arquivo, sem dependencias, usado em dois lugares:
 *  - no navegador (index.html carrega este arquivo antes do script da pagina
 *    e usa `window.Curadoria`);
 *  - no Node, pelo teste `node test_curadoria.js` (`module.exports`).
 *
 * Regras que nao podem ser afrouxadas por acidente:
 *  1. O vitrine.json NAO tem plays, ouvintes nem posicao: o Top 10 ordena
 *     so pelo que existe nos dados (data de lancamento + quantas faixas o
 *     artista tem na vitrine). Nenhum numero de play e inventado aqui.
 *  2. A agenda e NEGAR POR PADRAO, com quatro status em casas.json:
 *     "divulgar" (sempre), "divulgar_eletronico" (so evento marcado
 *     eletronico=true), "selecionar_admin" (so evento marcado
 *     selecionado_admin=true pelo Andre) e "nao_divulgar" (nunca).
 *     Casa desconhecida tambem e filtrada fora, mesmo que venha de uma
 *     fonte generica como a Sympla.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.Curadoria = api;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function normalizarTexto(s) {
    return String(s == null ? '' : s)
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/^\s+|\s+$/g, '');
  }

  /* Resolve uma referencia de casa (id, nome ou apelido) para o registro do
     casas.json. "D.O.C.K.", "DOCK" e "dock" sao a mesma casa. Devolve null
     quando nao ha casa com esse nome — e null significa BLOQUEADO. */
  function resolverCasa(casas, referencia) {
    var ref = normalizarTexto(referencia);
    if (!ref) return null;
    var i, casa, nomes, j;
    for (i = 0; i < casas.length; i++) {
      casa = casas[i];
      nomes = [casa.id, casa.nome, casa.nome_completo]
        .concat(casa.apelidos || []);
      for (j = 0; j < nomes.length; j++) {
        if (nomes[j] && normalizarTexto(nomes[j]) === ref) return casa;
      }
    }
    return null;
  }

  /* true so quando a casa existe em casas.json E o evento satisfaz o
     status dela. Sem evento, so "divulgar" passa: casa condicional nao
     pode ser liberada no abstrato. E este o ponto que protege a INSIDE
     CLUB: ela esta no arquivo como "nao_divulgar", entao nenhum evento
     dela passa, venha de onde vier. */
  function casaPodeDivulgar(casas, referencia, evento) {
    var casa = resolverCasa(casas, referencia);
    if (!casa) return false;
    if (casa.status === 'divulgar') return true;
    if (!evento) return false;
    if (casa.status === 'divulgar_eletronico') {
      return evento.eletronico === true ||
        (Array.isArray(evento.tags) && evento.tags.indexOf('eletronico') !== -1);
    }
    if (casa.status === 'selecionar_admin') {
      return evento.selecionado_admin === true || evento.aprovado_admin === true;
    }
    return false;
  }

  function eventoPodeDivulgar(casas, evento) {
    return !!evento && casaPodeDivulgar(casas, evento.casa_id || evento.casa, evento);
  }

  /* Separa eventos permitidos de bloqueados, sem apagar o motivo do
     bloqueio: quem for importar de fonte generica ve o que caiu fora e
     por que, em vez de o evento sumir em silencio. */
  function filtrarEventos(casas, eventos) {
    var permitidos = [];
    var bloqueados = [];
    (eventos || []).forEach(function (ev) {
      var casa = resolverCasa(casas, ev.casa_id || ev.casa);
      if (casa && casaPodeDivulgar(casas, casa.id, ev)) {
        permitidos.push(ev);
      } else if (casa) {
        var detalhe = '';
        if (casa.status === 'divulgar_eletronico') {
          detalhe = ' Evento sem eletronico=true nao entra.';
        } else if (casa.status === 'selecionar_admin') {
          detalhe = ' Evento sem selecionado_admin=true nao entra.';
        }
        bloqueados.push({
          evento: ev,
          motivo: 'Casa "' + casa.nome + '" com status "' +
            casa.status + '": ' + (casa.motivo || 'sem motivo registrado.') + detalhe
        });
      } else {
        bloqueados.push({
          evento: ev,
          motivo: 'Casa "' + (ev.casa_id || ev.casa || '?') +
            '" nao esta no casas.json: negado por padrao.'
        });
      }
    });
    return { permitidos: permitidos, bloqueados: bloqueados };
  }

  /* Converte uma linha aprovada da tabela `events` do Supabase para o
     formato da agenda publica (o mesmo de eventos.json). A aprovacao no
     /admin E a selecao do Andre: por isso `selecionado_admin` nasce true
     aqui — e so aqui, nunca de um envio pendente. `eletronico` so vem
     true se o admin marcou na aprovacao (coluna `eletronico`); sem a
     marca, casa "divulgar_eletronico" continua barrando o evento.
     A casa vai como texto livre (`venue`) e quem resolve/bloqueia e o
     filtrarEventos, igual a qualquer fonte generica. O contato de quem
     enviou nunca entra neste objeto. */
  function eventoDoSupabase(linha) {
    if (!linha || linha.status !== 'aprovado') return null;
    var lineup = String(linha.lineup || '')
      .split(/[\n,;]+/)
      .map(function (s) { return s.replace(/^\s+|\s+$/g, ''); })
      .filter(Boolean);
    return {
      casa_id: linha.venue || '',
      titulo: linha.title || '',
      data: linha.event_date || '',
      hora_inicio: linha.start_time ? String(linha.start_time).slice(0, 5) : null,
      hora_fim: linha.end_time ? String(linha.end_time).slice(0, 5) : null,
      lineup: lineup,
      ingresso_url: linha.ticket_url || '',
      fonte: linha.ticket_url || '',
      observacao: '',
      eletronico: linha.eletronico === true,
      selecionado_admin: true,
      origem: 'admin'
    };
  }

  /* Junta a agenda manual (eventos.json, verificada na fonte) com os
     eventos aprovados no /admin, sem duplicar: mesma casa resolvida,
     mesma data e mesmo titulo normalizado = o mesmo evento, e vale a
     versao manual (mais completa). */
  function mesclarEventosAgenda(casas, manuais, aprovados) {
    var vistos = {};
    var saida = [];
    function chave(ev) {
      var casa = resolverCasa(casas, ev.casa_id || ev.casa);
      return (casa ? casa.id : normalizarTexto(ev.casa_id || ev.casa)) +
        '|' + (ev.data || '') + '|' + normalizarTexto(ev.titulo);
    }
    (manuais || []).concat(aprovados || []).forEach(function (ev) {
      if (!ev) return;
      var k = chave(ev);
      if (vistos[k]) return;
      vistos[k] = true;
      saida.push(ev);
    });
    return saida;
  }

  /* So eventos com data de hoje em diante. Comparacao por string funciona
     porque as datas sao ISO (AAAA-MM-DD). */
  function eventosFuturos(eventos, hojeISO) {
    var hoje = hojeISO || new Date().toISOString().slice(0, 10);
    return (eventos || []).filter(function (ev) {
      return ev.data && ev.data >= hoje;
    });
  }

  /* Quantas faixas cada artista tem na vitrine. E o desempate do Top 10:
     em empate de data, o artista com mais faixas na vitrine vem primeiro. */
  function contarPorArtista(faixas) {
    var contagem = {};
    (faixas || []).forEach(function (f) {
      var a = f.artista || 'Artista desconhecido';
      contagem[a] = (contagem[a] || 0) + 1;
    });
    return contagem;
  }

  /* Top 10 da vitrine, com criterio transparente e auditavel:
     1. data de lancamento, mais recente primeiro;
     2. em empate de data, artista com mais faixas na vitrine primeiro;
     3. em empate, artista A-Z e titulo A-Z (ordem estavel, sem sorteio).
     A "posicao" e so a ordem nesta lista — nao e voto, nao e play, nao e
     popularidade. Cada item volta com `posicao` (1..10) e `criterio`, a
     frase que explica por que ele esta ali, para a pagina exibir. */
  function top10(faixas, n) {
    var total = (n == null ? 10 : n);
    var contagem = contarPorArtista(faixas);
    var copia = (faixas || []).slice();
    copia.sort(function (a, b) {
      var difData = String(b.data || '') < String(a.data || '') ? -1 :
        (String(b.data || '') > String(a.data || '') ? 1 : 0);
      if (difData) return difData;
      var difQtd = (contagem[b.artista] || 0) - (contagem[a.artista] || 0);
      if (difQtd) return difQtd;
      var difArtista = String(a.artista || '').localeCompare(String(b.artista || ''), 'pt-BR');
      if (difArtista) return difArtista;
      return String(a.titulo || '').localeCompare(String(b.titulo || ''), 'pt-BR');
    });
    return copia.slice(0, total).map(function (f, i) {
      var copiaFaixa = {};
      Object.keys(f).forEach(function (k) { copiaFaixa[k] = f[k]; });
      copiaFaixa.posicao = i + 1;
      copiaFaixa.criterio = 'Lançamento de ' + (f.data || 'data desconhecida') +
        ' — ' + (contagem[f.artista] || 0) + ' faixa(s) deste artista na vitrine.';
      return copiaFaixa;
    });
  }

  /* Playlist da semana: as faixas mais recentes da vitrine, em sequencia,
     na mesma ordem do Top 10. Nao e uma playlist do SoundCloud — e uma
     fila dentro da vitrine, que toca faixa por faixa no player embutido e
     sempre aponta para a faixa original no SoundCloud. */
  function playlistDaSemana(faixas, n) {
    return top10(faixas, n == null ? 10 : n);
  }

  /* ---------- Notificacao de lancamento novo (gratis) ----------
   * Sem servidor, sem push, sem e-mail, sem cadastro: tudo e calculado
   * no navegador, a partir do que ja existe (vitrine.json + status.json).
   * "Novo" tem duas fontes, unidas sem duplicar:
   *  a) data da faixa: lancada nos ultimos 7 dias;
   *  b) varredura: entrou no vitrine.json na ultima coleta (status.json
   *     traz `novas_faixas`), mesmo que a data no SoundCloud seja antiga
   *     — e o caso de um perfil que entrou agora na vitrine.
   * O DK esta fora por decisao dele: qualquer faixa dele e descartada
   * aqui, mesmo que apareca nos dados por engano. */
  var DIAS_NOVO = 7;
  var EXCLUIDOS_NOTIFICACAO = ['dk', 'dksoundresearch'];

  function ehArtistaExcluido(faixa) {
    var artista = normalizarTexto(faixa.artista || '');
    var url = String(faixa.url || '').toLowerCase();
    return EXCLUIDOS_NOTIFICACAO.some(function (x) {
      return artista === x || url.indexOf(x) !== -1;
    });
  }

  /* Data ISO (AAAA-MM-DD) dentro dos ultimos 7 dias, contando hoje.
     Data futura nao conta como novo — e dado errado, nao lancamento. */
  function ehNovo(faixa, hojeISO) {
    if (!faixa || !faixa.data || ehArtistaExcluido(faixa)) return false;
    var hoje = hojeISO || new Date().toISOString().slice(0, 10);
    var data = String(faixa.data).slice(0, 10);
    if (data > hoje) return false;
    var ms = Date.parse(data + 'T00:00:00Z') - Date.parse(hoje + 'T00:00:00Z');
    var dias = Math.round(ms / 86400000);
    return dias >= -DIAS_NOVO && dias <= 0;
  }

  /* Faixas lancadas nos ultimos 7 dias, mais recentes primeiro. */
  function novosDaSemana(faixas, hojeISO) {
    var copia = (faixas || []).filter(function (f) { return ehNovo(f, hojeISO); });
    copia.sort(function (a, b) {
      return String(b.data || '') < String(a.data || '') ? -1 :
        (String(b.data || '') > String(a.data || '') ? 1 : 0);
    });
    return copia;
  }

  /* Une as novidades por data com as da ultima varredura (status.json),
     sem duplicar pela URL. A varredura traz so artista/titulo/url — a
     data vem do vitrine.json quando a faixa esta la; se nao estiver,
     ela entra sem data, no fim da lista. */
  function mesclarNovidades(faixas, novasDaVarredura, hojeISO) {
    var porUrl = {};
    var saida = [];
    function incluir(f) {
      if (!f || !f.url || porUrl[f.url] || ehArtistaExcluido(f)) return;
      porUrl[f.url] = true;
      saida.push(f);
    }
    novosDaSemana(faixas, hojeISO).forEach(incluir);
    (novasDaVarredura || []).forEach(function (n) {
      var completa = null;
      (faixas || []).forEach(function (f) { if (f.url === n.url) completa = f; });
      incluir(completa || { artista: n.artista, titulo: n.titulo, url: n.url, data: n.data || '' });
    });
    saida.sort(function (a, b) {
      return String(b.data || '') < String(a.data || '') ? -1 :
        (String(b.data || '') > String(a.data || '') ? 1 : 0);
    });
    return saida;
  }

  /* Novidades so dos artistas que o visitante segue (lista do
     localStorage). Sem seguidos, a lista e vazia — nunca inventa. */
  function novosDosSeguidos(novos, seguidos) {
    var lista = seguidos || [];
    return (novos || []).filter(function (f) { return lista.indexOf(f.artista) !== -1; });
  }

  /* Quantas novidades o visitante ainda nao viu (URLs fora da lista de
     vistos, guardada no localStorage). E o numero do sino. */
  function contarNaoVistos(novos, vistos) {
    var v = vistos || [];
    return (novos || []).filter(function (f) { return v.indexOf(f.url) === -1; }).length;
  }

  return {
    normalizarTexto: normalizarTexto,
    resolverCasa: resolverCasa,
    casaPodeDivulgar: casaPodeDivulgar,
    eventoPodeDivulgar: eventoPodeDivulgar,
    filtrarEventos: filtrarEventos,
    eventoDoSupabase: eventoDoSupabase,
    mesclarEventosAgenda: mesclarEventosAgenda,
    eventosFuturos: eventosFuturos,
    contarPorArtista: contarPorArtista,
    top10: top10,
    playlistDaSemana: playlistDaSemana,
    DIAS_NOVO: DIAS_NOVO,
    ehNovo: ehNovo,
    novosDaSemana: novosDaSemana,
    mesclarNovidades: mesclarNovidades,
    novosDosSeguidos: novosDosSeguidos,
    contarNaoVistos: contarNaoVistos
  };
});
