/* Teste da curadoria: `node test_curadoria.js` (sem dependencias).
 *
 * O evento da INSIDE CLUB abaixo e FICTICIO e existe SO neste arquivo de
 * teste, para provar que o filtro barra a casa bloqueada. Ele NAO esta em
 * eventos.json e nunca pode ser copiado para la como evento real.
 */
'use strict';

var fs = require('fs');
var Curadoria = require('./curadoria.js');

var falhas = 0;
function check(nome, condicao, detalhe) {
  if (condicao) {
    console.log('ok   - ' + nome);
  } else {
    falhas++;
    console.log('FALHOU - ' + nome + (detalhe ? ' — ' + detalhe : ''));
  }
}

var casas = JSON.parse(fs.readFileSync('casas.json', 'utf-8')).casas;
var eventos = JSON.parse(fs.readFileSync('eventos.json', 'utf-8'));
var vitrine = JSON.parse(fs.readFileSync('vitrine.json', 'utf-8'));

/* --- 1. Curadoria por casa: o ponto central --- */
check('DOCK pode divulgar (por id)', Curadoria.casaPodeDivulgar(casas, 'dock'));
check('DOCK pode divulgar (por "D.O.C.K.")', Curadoria.casaPodeDivulgar(casas, 'D.O.C.K.'));
check('DOCK pode divulgar (por "DOCK")', Curadoria.casaPodeDivulgar(casas, 'DOCK'));
check('INSIDE CLUB NAO pode divulgar (por id)', !Curadoria.casaPodeDivulgar(casas, 'inside'));
check('INSIDE CLUB NAO pode divulgar (por nome)', !Curadoria.casaPodeDivulgar(casas, 'Inside Club'));
check('Casa desconhecida NAO pode divulgar (negar por padrao)',
  !Curadoria.casaPodeDivulgar(casas, 'Casa Inventada Qualquer'));

/* Evento ficticio da INSIDE, como chegaria de uma fonte generica (Sympla):
   mesmo com titulo, data futura e link, tem que sumir. */
var eventoFicticioInside = {
  casa_id: 'inside',
  titulo: 'FESTA FICTICIA — SO PARA TESTE, NAO E REAL',
  data: '2026-12-06',
  lineup: ['DJ Inventado'],
  ingresso_url: 'https://example.com/ficticio'
};
var eventoGenericoDesconhecido = {
  casa_id: 'casa-que-nao-existe',
  titulo: 'FESTA FICTICIA DE CASA DESCONHECIDA — SO PARA TESTE',
  data: '2026-12-06',
  lineup: [],
  ingresso_url: 'https://example.com/ficticio'
};
var mistura = eventos.concat([eventoFicticioInside, eventoGenericoDesconhecido]);
var filtrado = Curadoria.filtrarEventos(casas, mistura);
check('Evento ficticio da INSIDE some do resultado',
  filtrado.permitidos.every(function (e) { return e.casa_id !== 'inside'; }) &&
  filtrado.permitidos.length === eventos.length);
check('Evento de casa desconhecida some do resultado',
  filtrado.permitidos.every(function (e) { return e.casa_id !== 'casa-que-nao-existe'; }));
check('Bloqueados registram o motivo (nada some em silencio)',
  filtrado.bloqueados.length === 2 &&
  filtrado.bloqueados.every(function (b) { return b.motivo && b.evento; }));
check('Nenhum evento real do DOCK e perdido no filtro',
  filtrado.permitidos.length === 3);

/* --- 2. eventos.json: so o que foi verificado --- */
check('eventos.json so tem eventos do DOCK (casa divulgar)',
  eventos.every(function (e) { return e.casa_id === 'dock'; }));
check('eventos.json nao tem evento passado (ref. 2026-12-04)',
  Curadoria.eventosFuturos(eventos, '2026-12-04').length === eventos.length);
check('Todo evento tem data, lineup, ingresso e fonte verificavel',
  eventos.every(function (e) {
    return e.data && e.lineup && e.lineup.length > 0 &&
      e.ingresso_url && e.ingresso_url.indexOf('https://www.sympla.com.br/evento/') === 0 &&
      e.fonte === e.ingresso_url && e.verificado_em;
  }));
check('Nenhum evento menciona INSIDE',
  JSON.stringify(eventos).toLowerCase().indexOf('inside') === -1);

/* --- 3. Top 10: criterio transparente, sem numero inventado --- */
var top = Curadoria.top10(vitrine);
check('Top 10 tem 10 faixas', top.length === 10);
check('Top 10 ordenado por data desc (mais recente primeiro)',
  top.every(function (f, i) { return i === 0 || top[i - 1].data >= f.data; }));
check('Top 10 comeca pela faixa mais recente da vitrine (Wes, 2026-11-25)',
  top[0].artista === 'Wes' && top[0].data === '2026-11-25');
check('Top 10 tem posicao 1..10 e criterio explicado em cada item',
  top.every(function (f, i) { return f.posicao === i + 1 && f.criterio; }));
check('Top 10 NAO inventa plays/ouvintes/posicao externa',
  top.every(function (f) {
    return f.plays === undefined && f.ouvintes === undefined && f.play_count === undefined;
  }));
check('Empate de data: artista com mais faixas na vitrine vem primeiro',
  (function () {
    var de14 = top.filter(function (f) { return f.data === '2026-10-14'; });
    return de14.length === 2 && de14[0].titulo.indexOf('FLOPPY') !== -1;
  })());

/* --- 4. Playlist da semana --- */
var playlist = Curadoria.playlistDaSemana(vitrine);
check('Playlist da semana tem as 10 faixas mais recentes, na mesma ordem do Top 10',
  playlist.length === 10 &&
  playlist.every(function (f, i) { return f.url === top[i].url; }));
check('Playlist so aponta para faixas originais no SoundCloud',
  playlist.every(function (f) { return f.url.indexOf('https://soundcloud.com/') === 0; }));

console.log(falhas === 0
  ? '\nTUDO OK: ' + 'curadoria, Top 10 e playlist validados.'
  : '\n' + falhas + ' FALHA(S) — nao commitar.');
process.exit(falhas === 0 ? 0 : 1);
