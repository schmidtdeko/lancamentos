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
 *  2. A agenda e NEGAR POR PADRAO: so aparece evento de casa que esta em
 *     casas.json com status "divulgar". Casa bloqueada ("nao_divulgar") ou
 *     casa desconhecida (fora do casas.json) e filtrada fora, mesmo que
 *     venha de uma fonte generica como a Sympla.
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

  /* true so quando a casa existe em casas.json E tem status "divulgar".
     Qualquer outra coisa — "nao_divulgar", status ausente, casa que nao
     esta no arquivo — e false. E este o ponto que protege a INSIDE CLUB:
     ela esta no arquivo como "nao_divulgar", entao nenhum evento dela
     passa, venha de onde vier. */
  function casaPodeDivulgar(casas, referencia) {
    var casa = resolverCasa(casas, referencia);
    return !!casa && casa.status === 'divulgar';
  }

  /* Separa eventos permitidos de bloqueados, sem apagar o motivo do
     bloqueio: quem for importar de fonte generica ve o que caiu fora e
     por que, em vez de o evento sumir em silencio. */
  function filtrarEventos(casas, eventos) {
    var permitidos = [];
    var bloqueados = [];
    (eventos || []).forEach(function (ev) {
      var casa = resolverCasa(casas, ev.casa_id || ev.casa);
      if (casa && casa.status === 'divulgar') {
        permitidos.push(ev);
      } else if (casa) {
        bloqueados.push({
          evento: ev,
          motivo: 'Casa "' + casa.nome + '" com status "' +
            casa.status + '": ' + (casa.motivo || 'sem motivo registrado.')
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

  return {
    normalizarTexto: normalizarTexto,
    resolverCasa: resolverCasa,
    casaPodeDivulgar: casaPodeDivulgar,
    filtrarEventos: filtrarEventos,
    eventosFuturos: eventosFuturos,
    contarPorArtista: contarPorArtista,
    top10: top10,
    playlistDaSemana: playlistDaSemana
  };
});
