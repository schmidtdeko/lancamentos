/* Entrevista curta da Cena Blumenau: uma por semana, 3 perguntas fixas.
 *
 * Um unico arquivo, sem dependencias, usado em tres lugares:
 *  - no navegador (entrevistas.html, index.html e artista.html carregam
 *    este arquivo e usam `window.Entrevistas`);
 *  - no Node, pelo teste `node test_entrevistas.js` (`module.exports`).
 *
 * Regras que nao podem ser afrouxadas por acidente:
 *  1. NENHUMA RESPOSTA E INVENTADA AQUI: entrevista sem resposta tem
 *     `resposta: null` no entrevistas.json e a pagina mostra "a preencher".
 *     Quem preenche e o Andre, com a resposta real do artista.
 *  2. A faixa citada na pergunta 2 so vira link quando a resposta existe
 *     E o `faixa_url` bate exatamente com uma faixa do vitrine.json.
 *     Sem chute por titulo parecido.
 *  3. A lista e ordenada pela data de publicacao (mais recente primeiro);
 *     entrevista com data futura nao aparece como "mais recente".
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.Entrevistas = api;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* As 3 perguntas sao fixas, as mesmas para todo artista. Elas vivem
     tambem em cada entrada do entrevistas.json, para o arquivo ser
     autoexplicativo quando o Andre for preencher. */
  var PERGUNTAS = [
    'Como você começou a produzir/tocar e o que te trouxe pra cena de Blumenau?',
    'Qual faixa sua você mostraria pra alguém que nunca te ouviu — e por quê?',
    'O que você está ouvindo agora — e quem da cena você indica?'
  ];

  var MESES = [
    'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
    'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'
  ];

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function normalizarTexto(s) {
    return String(s == null ? '' : s)
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/^\s+|\s+$/g, '');
  }

  function slug(nome) {
    return normalizarTexto(nome).replace(/ +/g, '-');
  }

  /* '2026-12-08' -> '8 de dezembro de 2026'. Parse manual, sem Date, para
     nao depender de fuso horario. Devolve '' quando a data nao e valida. */
  function dataBR(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!m) return '';
    var mes = MESES[parseInt(m[2], 10) - 1];
    if (!mes) return '';
    return parseInt(m[3], 10) + ' de ' + mes + ' de ' + m[1];
  }

  function hojeISO() {
    var d = new Date();
    var m = d.getMonth() + 1;
    var dia = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (dia < 10 ? '0' : '') + dia;
  }

  function respostaValida(r) {
    return typeof r === 'string' && r.trim().length > 0;
  }

  /* Valida e ordena a lista (mais recente primeiro). Entrada invalida
     (sem artista, sem data valida ou sem as 3 perguntas) e descartada,
     sem quebrar a pagina. */
  function normalizar(lista) {
    if (!Array.isArray(lista)) return [];
    return lista
      .filter(function (ent) {
        return ent && typeof ent.artista === 'string' && ent.artista.trim() &&
          /^\d{4}-\d{2}-\d{2}$/.test(String(ent.data || '')) &&
          Array.isArray(ent.perguntas) && ent.perguntas.length === PERGUNTAS.length &&
          ent.perguntas.every(function (p) { return p && typeof p.pergunta === 'string'; });
      })
      .map(function (ent) {
        return {
          artista: ent.artista.trim(),
          perfil: typeof ent.perfil === 'string' ? ent.perfil.trim() : '',
          data: ent.data,
          perguntas: ent.perguntas.map(function (p, i) {
            return {
              pergunta: p.pergunta,
              resposta: respostaValida(p.resposta) ? p.resposta.trim() : null,
              faixa_url: typeof p.faixa_url === 'string' && p.faixa_url.trim() ? p.faixa_url.trim() : null
            };
          })
        };
      })
      .sort(function (a, b) { return b.data < a.data ? -1 : (b.data > a.data ? 1 : 0); });
  }

  /* A mais recente com data ate hoje. Entrevista com data futura nao conta. */
  function maisRecente(lista, hoje) {
    var hojeISOValue = hoje || hojeISO();
    var validas = normalizar(lista).filter(function (ent) { return ent.data <= hojeISOValue; });
    return validas.length ? validas[0] : null;
  }

  function porArtista(lista, nome) {
    var alvo = normalizarTexto(nome);
    var achadas = normalizar(lista).filter(function (ent) {
      return normalizarTexto(ent.artista) === alvo;
    });
    return achadas.length ? achadas[0] : null;
  }

  /* Respondida = as 3 perguntas com resposta. Enquanto faltar uma, a
     entrevista e "em breve": aparece, mas sem fingir que foi respondida. */
  function respondida(ent) {
    return !!ent && ent.perguntas.every(function (p) { return respostaValida(p.resposta); });
  }

  /* A faixa citada na pergunta 2 (indice 1), so quando a resposta existe
     e o faixa_url bate exatamente com uma faixa do vitrine.json. Sem
     resposta, sem faixa_url ou sem faixa correspondente: null. */
  function faixaCitada(ent, faixas) {
    if (!ent || !Array.isArray(faixas)) return null;
    var p2 = ent.perguntas[1];
    if (!p2 || !respostaValida(p2.resposta) || !p2.faixa_url) return null;
    var alvo = p2.faixa_url.replace(/\/+$/, '');
    var achada = null;
    faixas.forEach(function (f) {
      if (f && typeof f.url === 'string' && f.url.replace(/\/+$/, '') === alvo) achada = f;
    });
    return achada;
  }

  function urlPerfil(nome) {
    return 'artista.html?artista=' + encodeURIComponent(nome);
  }

  function urlEntrevista(ent) {
    return 'entrevistas.html#entrevista-' + slug(ent.artista);
  }

  function avatarDe(ent, faixas) {
    if (!Array.isArray(faixas)) return '';
    var achada = null;
    faixas.forEach(function (f) {
      if (f && normalizarTexto(f.artista) === normalizarTexto(ent.artista) && f.avatar) achada = f.avatar;
    });
    return achada || '';
  }

  /* Bloco pequeno: usado na home (entrevista da semana) e no perfil do
     artista. `opts.perfil` falso omite o botao "Ver perfil" (na propria
     pagina do artista ele seria um link para si mesmo). */
  function htmlTeaser(ent, faixas, opts) {
    var o = opts || {};
    var pronta = respondida(ent);
    var faixa = faixaCitada(ent, faixas || []);
    var avatar = avatarDe(ent, faixas || []);
    var html = '<div class="feature-body">' +
      '<span class="badge">' + (pronta ? 'Entrevista da semana' : 'Entrevista marcada') + '</span>' +
      '<h3>' + esc(ent.artista) + ' em 3 perguntas</h3>' +
      '<p class="feature-artist">' + (pronta
        ? 'Ele respondeu: como começou, a faixa que mostraria pra quem nunca ouviu, e o que está ouvindo agora.'
        : 'As respostas ainda não chegaram — a entrevista sai assim que ele responder.') + '</p>' +
      '<p class="feature-meta">' + esc(dataBR(ent.data) || ent.data) + ' · 3 perguntas</p>';
    if (pronta && faixa) {
      html += '<p class="feature-meta">Faixa que ele mostraria: ' +
        '<a href="' + esc(faixa.url) + '" target="_blank" rel="noopener">' + esc(faixa.titulo) + ' ↗</a></p>';
    }
    html += '<div class="feature-actions">' +
      '<a class="btn btn-primary" href="' + esc(urlEntrevista(ent)) + '">Ler a entrevista</a>';
    if (o.perfil !== false) {
      html += '<a class="btn" href="' + esc(urlPerfil(ent.artista)) + '">Ver perfil de ' + esc(ent.artista) + '</a>';
    }
    html += '</div></div>';
    if (avatar) {
      html = '<div class="feature-art"><img src="' + esc(avatar) + '" alt="Foto de ' + esc(ent.artista) + '" ' +
        'style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border:0"></div>' + html;
    }
    return html;
  }

  /* Entrevista completa, para a pagina entrevistas.html. Pergunta sem
     resposta mostra "a preencher" — nunca inventa texto no lugar. */
  function htmlEntrevista(ent, faixas) {
    var faixa = faixaCitada(ent, faixas || []);
    var html = '<article class="entrevista" id="entrevista-' + esc(slug(ent.artista)) + '">' +
      '<div class="section-head"><div>' +
      '<p class="kicker">' + (respondida(ent) ? 'Entrevista' : 'Entrevista em breve') + '</p>' +
      '<h2>' + esc(ent.artista) + '</h2>' +
      '<p>' + esc(dataBR(ent.data) || ent.data) + ' · 3 perguntas</p>' +
      '</div><div class="rule"></div></div>';
    ent.perguntas.forEach(function (p, i) {
      html += '<div class="pergunta"><h3>' + esc(p.pergunta) + '</h3>';
      if (respostaValida(p.resposta)) {
        html += '<p class="resposta">' + esc(p.resposta).replace(/\n/g, '<br>') + '</p>';
        if (i === 1 && faixa) {
          html += '<p class="faixa-citada">A faixa citada: ' +
            '<a href="' + esc(faixa.url) + '" target="_blank" rel="noopener">' + esc(faixa.titulo) + ' ↗</a></p>';
        }
      } else {
        html += '<p class="a-preencher">Resposta a preencher.</p>';
      }
      html += '</div>';
    });
    html += '<div class="feature-actions">' +
      '<a class="btn btn-primary" href="' + esc(urlPerfil(ent.artista)) + '">Ver perfil de ' + esc(ent.artista) + '</a>';
    if (ent.perfil) {
      html += '<a class="btn" href="' + esc(ent.perfil) + '" target="_blank" rel="noopener">SoundCloud ↗</a>';
    }
    html += '</div></article>';
    return html;
  }

  return {
    PERGUNTAS: PERGUNTAS,
    esc: esc,
    slug: slug,
    dataBR: dataBR,
    hojeISO: hojeISO,
    normalizar: normalizar,
    maisRecente: maisRecente,
    porArtista: porArtista,
    respondida: respondida,
    faixaCitada: faixaCitada,
    urlPerfil: urlPerfil,
    urlEntrevista: urlEntrevista,
    htmlTeaser: htmlTeaser,
    htmlEntrevista: htmlEntrevista
  };
});
