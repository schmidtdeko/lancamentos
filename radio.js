/* Rádio 24h da Cena: a fila que toca os lançamentos sem parar.
 *
 * Um único arquivo, sem dependências, usado em dois lugares:
 *  - no navegador (index.html carrega este arquivo antes do script da página
 *    e usa o objeto global `Radio`);
 *  - no Node, pelo teste `node test-radio.js` (`module.exports`).
 *
 * "24h" aqui é fila contínua, não transmissão ao vivo: quando uma faixa
 * termina, a próxima começa; no fim da fila, volta ao início. Nada de
 * servidor, nada de stream — é o player do SoundCloud já embutido no site,
 * faixa por faixa, apontando sempre para a faixa original.
 *
 * REGRA QUE NÃO PODE SER AFROUXADA POR ACIDENTE (pedido do André):
 * o padrão é DESLIGADO. Nada toca sozinho quando abre o site. A rádio só
 * começa quando o visitante aperta play — `ligada` só vira true dentro de
 * `ligar()`, que a página só chama a partir de um clique. Este arquivo não
 * toca em DOM, não dispara reprodução e não conhece reprodução automática:
 * ele só decide QUAL faixa é a próxima. Quem toca é a página, depois do
 * clique.
 *
 * Persistência: o navegador guarda SÓ o índice da última faixa, para
 * continuar de onde parou. Nunca guarda "ligada": ao abrir o site a rádio
 * sempre começa desligada, e só toca após play explícito.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.Radio = api;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CHAVE_ULTIMA = 'cena-radio-ultima';

  /* A fila é o vitrine.json inteiro, sem inventar faixa nem URL: só entra
     quem tem URL, e URL repetida entra uma vez. A ordem quem decide é a
     página (o rodízio de sempre); aqui só se garante que a fila é limpa. */
  function criarFila(faixas) {
    var vistas = {};
    var fila = [];
    (faixas || []).forEach(function (f) {
      if (!f || !f.url || vistas[f.url]) return;
      vistas[f.url] = true;
      fila.push(f);
    });
    return fila;
  }

  /* Estado novo: sempre desligado. `indice` -1 significa "ainda não
     tocou nada nesta visita" — o play começa do início ou do ponto
     salvo, nunca do meio de uma reprodução que não existe. */
  function criarEstado(faixas) {
    var fila = criarFila(faixas);
    return {
      fila: fila,
      original: fila.slice(),
      indice: -1,
      shuffle: false,
      ligada: false
    };
  }

  function atual(estado) {
    if (!estado || estado.indice < 0 || estado.indice >= estado.fila.length) return null;
    return estado.fila[estado.indice];
  }

  /* Avança com loop: no fim da fila, volta ao início — é isso que faz a
     rádio ser "24h". Sem faixa, não avança. */
  function proximo(estado) {
    if (!estado || !estado.fila.length) return -1;
    estado.indice = (estado.indice + 1) % estado.fila.length;
    return estado.indice;
  }

  /* Volta com loop: no início da fila, vai para a última faixa. */
  function anterior(estado) {
    if (!estado || !estado.fila.length) return -1;
    estado.indice = (estado.indice - 1 + estado.fila.length) % estado.fila.length;
    return estado.indice;
  }

  /* Pula para uma posição da fila (clicar num item da lista). Fora do
     intervalo, trava na borda mais próxima — nunca quebra. */
  function irPara(estado, i) {
    if (!estado || !estado.fila.length) return -1;
    if (isNaN(i)) return estado.indice;
    estado.indice = Math.max(0, Math.min(Math.floor(i), estado.fila.length - 1));
    return estado.indice;
  }

  /* Embaralha a fila sem repetir nem perder faixa: Fisher-Yates sobre
     uma cópia. Se já estiver tocando, a faixa atual vai para a posição 0
     e continua tocando — o shuffle não corta o que está no ar. */
  function embaralhar(estado) {
    if (!estado || !estado.fila.length) return estado;
    var tocando = atual(estado);
    var resto = estado.fila.slice();
    if (tocando) {
      resto.splice(estado.indice, 1);
    }
    for (var i = resto.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = resto[i];
      resto[i] = resto[j];
      resto[j] = tmp;
    }
    estado.fila = tocando ? [tocando].concat(resto) : resto;
    estado.indice = tocando ? 0 : -1;
    estado.shuffle = true;
    return estado;
  }

  /* Desliga o shuffle e volta à ordem original da fila, mantendo a faixa
     atual: acha onde ela está na ordem original e retoma dali. */
  function desembaralhar(estado) {
    if (!estado) return estado;
    var tocando = atual(estado);
    estado.fila = estado.original.slice();
    estado.indice = -1;
    if (tocando) {
      for (var i = 0; i < estado.fila.length; i++) {
        if (estado.fila[i].url === tocando.url) { estado.indice = i; break; }
      }
    }
    estado.shuffle = false;
    return estado;
  }

  function alternarShuffle(estado) {
    if (!estado) return estado;
    return estado.shuffle ? desembaralhar(estado) : embaralhar(estado);
  }

  /* O ÚNICO lugar onde `ligada` vira true. A página só chama isto a
     partir de um clique no botão de play — nunca na carga, nunca no
     boot, nunca por timer. `indiceInicial` é o ponto salvo (continuar
     de onde parou) ou -1 para começar do início. */
  function ligar(estado, indiceInicial) {
    if (!estado || !estado.fila.length) return null;
    if (typeof indiceInicial === 'number' && !isNaN(indiceInicial)) {
      irPara(estado, indiceInicial);
    } else if (estado.indice < 0) {
      estado.indice = 0;
    }
    estado.ligada = true;
    return atual(estado);
  }

  /* Desligar é o contrário: para a fila e zera o índice — na próxima
     visita (ou no próximo play) começa do início ou do ponto salvo,
     nunca do meio de uma reprodução que já acabou. */
  function desligar(estado) {
    if (!estado) return estado;
    estado.ligada = false;
    estado.indice = -1;
    return estado;
  }

  /* Guarda SÓ o índice da última faixa. Nunca guarda "ligada": quem
     lê isto de volta recebe um número, não uma ordem de tocar. */
  function salvarUltima(storage, indice) {
    if (!storage || typeof indice !== 'number' || isNaN(indice) || indice < 0) return;
    try { storage.setItem(CHAVE_ULTIMA, String(Math.floor(indice))); } catch (e) {}
  }

  /* Lê o ponto salvo e valida: número inteiro dentro da fila. Qualquer
     outra coisa (lixo, texto, fora do intervalo) vira -1 — começar do
     início. */
  function lerUltima(storage, total) {
    if (!storage || !total) return -1;
    try {
      var v = parseInt(storage.getItem(CHAVE_ULTIMA), 10);
      if (isNaN(v) || v < 0 || v >= total) return -1;
      return v;
    } catch (e) { return -1; }
  }

  return {
    CHAVE_ULTIMA: CHAVE_ULTIMA,
    criarFila: criarFila,
    criarEstado: criarEstado,
    atual: atual,
    proximo: proximo,
    anterior: anterior,
    irPara: irPara,
    embaralhar: embaralhar,
    desembaralhar: desembaralhar,
    alternarShuffle: alternarShuffle,
    ligar: ligar,
    desligar: desligar,
    salvarUltima: salvarUltima,
    lerUltima: lerUltima
  };
});
