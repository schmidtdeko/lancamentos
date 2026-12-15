/* Testes da Rádio 24h da Cena — `node test-radio.js`.
 *
 * Duas partes:
 *  1. lógica pura de `radio.js` (fila, loop, shuffle, ligar/desligar,
 *     persistência do ponto salvo) com dados falsos — nada de rede, nada
 *     de navegador;
 *  2. verificações estáticas em `index.html` e `radio.js` da regra do
 *     André: a rádio NUNCA toca sem um clique do visitante. O teste lê
 *     os arquivos do mesmo diretório, então rode na raiz do repo.
 */
'use strict';

var fs = require('fs');
var path = require('path');
var Radio = require('./radio.js');

var passou = 0;
var falhou = 0;

function ok(cond, nome) {
  if (cond) { passou++; console.log('  ok - ' + nome); }
  else { falhou++; console.log('  FALHOU - ' + nome); }
}

function iguais(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

function faixas(n) {
  var lista = [];
  for (var i = 0; i < n; i++) {
    lista.push({ artista: 'Artista ' + (i % 3), titulo: 'Faixa ' + i, url: 'https://soundcloud.com/a/f' + i });
  }
  return lista;
}

function urls(estado) { return estado.fila.map(function (f) { return f.url; }); }

console.log('== fila ==');
(function () {
  var f = faixas(5);
  f.push({ artista: 'X', titulo: 'duplicada', url: f[1].url }); // mesma URL
  f.push({ artista: 'Y', titulo: 'sem url' }); // sem URL
  f.push(null);
  var fila = Radio.criarFila(f);
  ok(fila.length === 5, 'criarFila: descarta duplicada, sem URL e nulo');
  ok(iguais(fila.map(function (x) { return x.url; }), faixas(5).map(function (x) { return x.url; })),
    'criarFila: mantém a ordem original');

  var vazio = Radio.criarEstado([]);
  ok(vazio.fila.length === 0 && vazio.indice === -1 && vazio.ligada === false && vazio.shuffle === false,
    'criarEstado vazio: desligado, sem índice, sem shuffle');
  ok(Radio.ligar(vazio) === null && vazio.ligada === false,
    'ligar sem fila: não liga e não quebra');
})();

console.log('== avançar / voltar / pular ==');
(function () {
  var e = Radio.criarEstado(faixas(4));
  ok(Radio.atual(e) === null, 'antes de ligar: nenhuma faixa atual');
  ok(Radio.proximo(e) === 0 && Radio.atual(e).titulo === 'Faixa 0', 'proximo do início: faixa 0');
  ok(Radio.proximo(e) === 1, 'proximo: faixa 1');
  Radio.irPara(e, 3);
  ok(Radio.proximo(e) === 0, 'proximo no fim da fila: volta ao início (loop 24h)');
  ok(Radio.anterior(e) === 3, 'anterior no início: vai para a última (loop)');
  ok(Radio.anterior(e) === 2, 'anterior: faixa 2');
  ok(Radio.irPara(e, 99) === 3, 'irPara além do fim: trava na última');
  ok(Radio.irPara(e, -5) === 0, 'irPara negativo: trava na primeira');
  ok(Radio.irPara(e, NaN) === 0, 'irPara NaN: não muda o índice');
})();

console.log('== shuffle ==');
(function () {
  var e = Radio.criarEstado(faixas(10));
  Radio.ligar(e, 3);
  var antes = urls(e);
  var tocando = Radio.atual(e).url;
  Radio.embaralhar(e);
  ok(e.shuffle === true, 'embaralhar: marca shuffle');
  ok(Radio.atual(e).url === tocando && e.indice === 0,
    'embaralhar: a faixa que tocava continua tocando, na posição 0');
  var depois = urls(e).slice().sort();
  ok(iguais(depois, antes.slice().sort()), 'embaralhar: não repete nem perde faixa');
  ok(urls(e).length === 10 && new Set(urls(e)).size === 10, 'embaralhar: 10 URLs únicas');

  Radio.desembaralhar(e);
  ok(e.shuffle === false, 'desembaralhar: desmarca shuffle');
  ok(iguais(urls(e), antes), 'desembaralhar: volta à ordem original');
  ok(Radio.atual(e).url === tocando, 'desembaralhar: continua na mesma faixa');
  ok(Radio.alternarShuffle(e).shuffle === true && Radio.alternarShuffle(e).shuffle === false,
    'alternarShuffle: liga e desliga');
})();

console.log('== ligar / desligar — a regra do André ==');
(function () {
  var e = Radio.criarEstado(faixas(5));
  ok(e.ligada === false, 'estado novo: desligado');
  // Nenhuma operação pura liga a rádio: avançar, voltar, pular, embaralhar
  // e desembaralhar são só decisão de fila — tocar é outra coisa.
  Radio.proximo(e);
  Radio.anterior(e);
  Radio.irPara(e, 2);
  Radio.embaralhar(e);
  Radio.desembaralhar(e);
  ok(e.ligada === false, 'operações de fila não ligam a rádio');
  ok(Radio.atual(e) !== null, '...mas o índice anda (a fila está pronta, sem tocar)');

  var e2 = Radio.criarEstado(faixas(5));
  var tocando = Radio.ligar(e2, 2);
  ok(e2.ligada === true && tocando.titulo === 'Faixa 2',
    'ligar(indice): liga e começa do ponto pedido');
  var e3 = Radio.criarEstado(faixas(5));
  ok(Radio.ligar(e3).titulo === 'Faixa 0', 'ligar sem índice: começa do início');
  Radio.desligar(e2);
  ok(e2.ligada === false && e2.indice === -1,
    'desligar: apaga o estado ligado e zera o índice');
})();

console.log('== persistência: só o índice, nunca "ligada" ==');
(function () {
  var memoria = {};
  var falsoStorage = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(memoria, k) ? memoria[k] : null; },
    setItem: function (k, v) { memoria[k] = String(v); }
  };
  Radio.salvarUltima(falsoStorage, 7);
  ok(memoria[Radio.CHAVE_ULTIMA] === '7', 'salvarUltima: guarda o índice como número');
  ok(Radio.lerUltima(falsoStorage, 37) === 7, 'lerUltima: lê o ponto salvo');
  ok(Radio.lerUltima(falsoStorage, 5) === -1, 'lerUltima: índice fora da fila vira -1');
  Radio.salvarUltima(falsoStorage, -1);
  ok(memoria[Radio.CHAVE_ULTIMA] === '7', 'salvarUltima: índice inválido não sobrescreve');
  memoria[Radio.CHAVE_ULTIMA] = 'lixo';
  ok(Radio.lerUltima(falsoStorage, 37) === -1, 'lerUltima: lixo vira -1');
  ok(Radio.lerUltima(falsoStorage, 0) === -1, 'lerUltima: fila vazia vira -1');
  ok(Radio.lerUltima(null, 37) === -1, 'lerUltima: sem storage vira -1');
  ok(!/true|false/.test(memoria[Radio.CHAVE_ULTIMA]),
    'o que foi salvo nunca é um booleano "ligada"');
})();

console.log('== estático: radio.js é lógica pura ==');
(function () {
  var src = fs.readFileSync(path.join(__dirname, 'radio.js'), 'utf8');
  ['play(', 'autoplay', 'auto_play', 'document.', 'window.', 'localStorage', 'iframe', 'addEventListener', 'setTimeout', 'setInterval'].forEach(function (proibido) {
    ok(src.indexOf(proibido) === -1, 'radio.js não contém "' + proibido + '"');
  });
})();

/* A seção da rádio saiu da página (pedido do cliente em 15/12/2026):
   o index.html não carrega mais radio.js. A lógica pura de radio.js
   continua testada acima; a integração com a página não existe mais. */
(function () {
  var html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  ok(html.indexOf('radio.js') === -1, 'index.html não carrega mais radio.js');
  ok(html.indexOf('id="radio"') === -1, 'index.html não tem mais a seção da rádio');
})();

console.log('\n' + passou + ' passando, ' + falhou + ' falhando.');
process.exit(falhou ? 1 : 0);
