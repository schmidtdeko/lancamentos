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
check('Outro Lado 111 pode divulgar (por id)', Curadoria.casaPodeDivulgar(casas, 'outro-lado-111'));
check('Rua do Som pode divulgar (por apelido)', Curadoria.casaPodeDivulgar(casas, 'Rua do Som'));
check('Alpone pode divulgar (por id)', Curadoria.casaPodeDivulgar(casas, 'alpone'));
check('Alpone pode divulgar (por nome)', Curadoria.casaPodeDivulgar(casas, 'Alpone'));
check('Inferno pode divulgar sempre', Curadoria.casaPodeDivulgar(casas, 'inferno'));
check('Don so divulga eletronico',
  !Curadoria.casaPodeDivulgar(casas, 'don-under-club', { casa_id: 'don-under-club' }) &&
  Curadoria.casaPodeDivulgar(casas, 'don-under-club', { casa_id: 'don-under-club', eletronico: true }));
check('Balburdia, Biergarten e Cafundo sao so eletronico',
  ['balburdia-prainha', 'biergarten-museu-cerveja', 'cafundo'].every(function (id) {
    return !Curadoria.casaPodeDivulgar(casas, id, { casa_id: id }) &&
      Curadoria.casaPodeDivulgar(casas, id, { casa_id: id, eletronico: true });
  }));
check('Ahoy, Factory, Vitrine 528, Triad, Downtown e Sitio so com selecao do admin',
  ['ahoy', 'factory', 'vitrine-528', 'triad', 'downtown', 'sitio-vila-itoupava'].every(function (id) {
    return !Curadoria.casaPodeDivulgar(casas, id, { casa_id: id, eletronico: true }) &&
      Curadoria.casaPodeDivulgar(casas, id, { casa_id: id, selecionado_admin: true });
  }));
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
check('Nenhum evento real de casa liberada e perdido no filtro',
  filtrado.permitidos.length === eventos.length);

/* --- 2. eventos.json: so o que foi verificado --- */
check('eventos.json so tem eventos permitidos pela curadoria',
  eventos.every(function (e) { return Curadoria.eventoPodeDivulgar(casas, e); }));
check('eventos.json nao tem evento passado (ref. 2026-12-14)',
  Curadoria.eventosFuturos(eventos, '2026-12-14').length === eventos.length);
check('Todo evento manual tem data, lineup, ingresso e fonte verificavel',
  eventos.filter(function (e) { return e.origem !== 'supabase'; }).every(function (e) {
    return e.data && e.lineup && e.lineup.length > 0 &&
      e.ingresso_url && e.ingresso_url.indexOf('https://') === 0 &&
      e.fonte && e.fonte.indexOf('https://') === 0 && e.verificado_em;
  }));
check('Evento do registro aprovado do Supabase tem data, lineup e verificado_em; lacuna fica vazia e link presente e https',
  eventos.filter(function (e) { return e.origem === 'supabase'; }).every(function (e) {
    var linksOk = (!e.ingresso_url || e.ingresso_url.indexOf('https://') === 0) &&
      (!e.fonte || e.fonte.indexOf('https://') === 0);
    return e.data && e.lineup && e.lineup.length > 0 && e.verificado_em && linksOk;
  }));
check('Nenhum evento menciona INSIDE',
  JSON.stringify(eventos).toLowerCase().indexOf('inside') === -1);

/* --- 3. Top 10: criterio transparente, sem numero inventado --- */
var top = Curadoria.top10(vitrine);
check('Top 10 tem 10 faixas', top.length === 10);
check('Top 10 ordenado por data desc (mais recente primeiro)',
  top.every(function (f, i) { return i === 0 || top[i - 1].data >= f.data; }));
/* A vitrine muda a cada coleta diaria: a regra e o topo ser a faixa real
   de data mais recente, seja ela qual for — nunca um artista/data fixos.
   A expectativa sai do proprio vitrine.json, sem enfraquecer a checagem. */
var dataMaisRecente = vitrine.reduce(function (maior, f) {
  return String(f.data || '') > maior ? String(f.data || '') : maior;
}, '');
check('Top 10 comeca pela faixa mais recente da vitrine (' + top[0].artista + ', ' + top[0].data + ')',
  top[0].data === dataMaisRecente &&
  vitrine.some(function (f) {
    return f.data === dataMaisRecente && f.artista === top[0].artista &&
      f.titulo === top[0].titulo && f.url === top[0].url;
  }));
check('Top 10 ordena pela data mesmo fora da ordem da vitrine (dado sintetico)',
  (function () {
    var foraDeOrdem = [
      { artista: 'Antigo', titulo: 'a', data: '2026-01-01', url: 'https://soundcloud.com/antigo/a' },
      { artista: 'Recente', titulo: 'b', data: '2026-12-01', url: 'https://soundcloud.com/recente/b' }
    ];
    var t = Curadoria.top10(foraDeOrdem, 2);
    return t[0].titulo === 'b' && t[1].titulo === 'a';
  })());
check('Top 10 tem posicao 1..10 e criterio explicado em cada item',
  top.every(function (f, i) { return f.posicao === i + 1 && f.criterio; }));
check('Top 10 NAO inventa plays/ouvintes/posicao externa',
  top.every(function (f) {
    return f.plays === undefined && f.ouvintes === undefined && f.play_count === undefined;
  }));
check('Empate de data: artista com mais faixas na vitrine vem primeiro (dado sintetico)',
  (function () {
    var sintetico = [
      { artista: 'A Pouco', titulo: 'x1', data: '2026-12-01', url: 'https://soundcloud.com/a/x1' },
      { artista: 'B Muito', titulo: 'y1', data: '2026-12-01', url: 'https://soundcloud.com/b/y1' },
      { artista: 'B Muito', titulo: 'y2', data: '2026-11-01', url: 'https://soundcloud.com/b/y2' },
      { artista: 'B Muito', titulo: 'y3', data: '2026-10-01', url: 'https://soundcloud.com/b/y3' }
    ];
    var t = Curadoria.top10(sintetico, 2);
    return t[0].titulo === 'y1' && t[1].titulo === 'x1';
  })());

/* --- 4. Playlist da semana --- */
var playlist = Curadoria.playlistDaSemana(vitrine);
check('Playlist da semana tem as 10 faixas mais recentes, na mesma ordem do Top 10',
  playlist.length === 10 &&
  playlist.every(function (f, i) { return f.url === top[i].url; }));
check('Playlist so aponta para faixas originais no SoundCloud',
  playlist.every(function (f) { return f.url.indexOf('https://soundcloud.com/') === 0; }));


/* --- 5. Novos dessa semana + notificacao (gratis) ---
 * Hoje e 2026-12-04 e a faixa mais recente da vitrine real e de 25/11
 * (9 dias): "novos dessa semana" com os dados reais tem que estar VAZIO
 * — nada pode ser inventado para encher a secao. Os casos com novidade
 * usam dados sinteticos com data relativa a 2026-12-04. */
var HOJE = '2026-12-04';
var sinteticoNovos = [
  { artista: 'Wes', titulo: 'Faixa de hoje', data: '2026-12-04', url: 'https://soundcloud.com/wes/hoje' },
  { artista: 'b0n', titulo: 'Faixa de 7 dias', data: '2026-11-27', url: 'https://soundcloud.com/b0n/7dias' },
  { artista: 'Zoher', titulo: 'Faixa de 8 dias', data: '2026-11-26', url: 'https://soundcloud.com/zoher/8dias' },
  { artista: 'Wes', titulo: 'Faixa futura', data: '2026-12-10', url: 'https://soundcloud.com/wes/futura' },
  { artista: 'DK', titulo: 'Faixa do DK — NUNCA pode notificar', data: '2026-12-04', url: 'https://soundcloud.com/dksoundresearch/x' }
];
check('Novos da semana: so faixas dos ultimos 7 dias (hoje incluido, 8 dias fora, futuro fora)',
  (function () {
    var n = Curadoria.novosDaSemana(sinteticoNovos, HOJE);
    return n.length === 2 && n[0].titulo === 'Faixa de hoje' && n[1].titulo === 'Faixa de 7 dias';
  })());
check('Novos da semana com os dados reais esta vazio hoje (mais recente e 25/11, 9 dias) — sem inventar',
  Curadoria.novosDaSemana(vitrine, HOJE).length === 0);
check('DK nunca entra nos novos, nem com data de hoje',
  Curadoria.novosDaSemana(sinteticoNovos, HOJE).every(function (f) { return f.artista !== 'DK'; }));
check('Mesclar novidades: une data + varredura sem duplicar pela URL',
  (function () {
    var daVarredura = [
      { artista: 'Wes', titulo: 'Faixa de hoje', url: 'https://soundcloud.com/wes/hoje' },
      { artista: 'MSR', titulo: 'Entrou agora na vitrine', url: 'https://soundcloud.com/msr/nova', data: '2026-10-01' }
    ];
    var m = Curadoria.mesclarNovidades(sinteticoNovos, daVarredura, HOJE);
    return m.length === 3 &&
      m.filter(function (f) { return f.url === 'https://soundcloud.com/wes/hoje'; }).length === 1 &&
      m.some(function (f) { return f.titulo === 'Entrou agora na vitrine'; });
  })());
check('Novos dos seguidos: so artistas seguidos, sem seguidos a lista e vazia',
  (function () {
    var n = Curadoria.novosDaSemana(sinteticoNovos, HOJE);
    return Curadoria.novosDosSeguidos(n, ['Wes']).length === 1 &&
      Curadoria.novosDosSeguidos(n, ['b0n']).length === 1 &&
      Curadoria.novosDosSeguidos(n, []).length === 0 &&
      Curadoria.novosDosSeguidos(n, ['Crunchy']).length === 0;
  })());
check('Contar nao vistos: sino conta so URLs fora da lista de vistos',
  (function () {
    var n = Curadoria.novosDaSemana(sinteticoNovos, HOJE);
    return Curadoria.contarNaoVistos(n, []) === 2 &&
      Curadoria.contarNaoVistos(n, ['https://soundcloud.com/wes/hoje']) === 1 &&
      Curadoria.contarNaoVistos(n, n.map(function (f) { return f.url; })) === 0;
  })());

/* --- 6. Ponte admin -> agenda publica ---
 * Linha aprovada no /admin vira evento da agenda; a aprovacao e a
 * selecao do admin. Casa so-eletronico exige a marca eletronico;
 * bloqueada/desconhecida continua fora mesmo aprovada; pendente nem
 * converte. Dados sinteticos, nunca eventos reais. */
function linhaAprovada(venue, extra) {
  var base = {
    venue: venue, title: 'Festa Sintetica de Teste',
    event_date: '2027-01-15', start_time: '22:00:00', end_time: '04:00:00',
    lineup: 'DJ Um, DJ Dois', ticket_url: 'https://example.com/ingresso',
    contact: 'contato-que-nunca-pode-vazar', status: 'aprovado'
  };
  Object.keys(extra || {}).forEach(function (k) { base[k] = extra[k]; });
  return base;
}
check('Aprovado de casa selecionar_admin entra (aprovacao = selecao)',
  Curadoria.eventoPodeDivulgar(casas,
    Curadoria.eventoDoSupabase(linhaAprovada('Ahoy'))));
check('Aprovado de casa so-eletronico SEM marca nao entra',
  !Curadoria.eventoPodeDivulgar(casas,
    Curadoria.eventoDoSupabase(linhaAprovada('Don Under Club'))));
check('Aprovado de casa so-eletronico COM marca entra',
  Curadoria.eventoPodeDivulgar(casas,
    Curadoria.eventoDoSupabase(linhaAprovada('Don', { eletronico: true }))));
check('Aprovado da INSIDE continua fora mesmo aprovado',
  !Curadoria.eventoPodeDivulgar(casas,
    Curadoria.eventoDoSupabase(linhaAprovada('Inside Club', { eletronico: true }))));
check('Aprovado de casa desconhecida continua fora (negar por padrao)',
  !Curadoria.eventoPodeDivulgar(casas,
    Curadoria.eventoDoSupabase(linhaAprovada('Casa Inventada'))));
check('Pendente/recusado nem converte para evento',
  Curadoria.eventoDoSupabase(linhaAprovada('DOCK', { status: 'pendente' })) === null &&
  Curadoria.eventoDoSupabase(linhaAprovada('DOCK', { status: 'recusado' })) === null);
check('Contato de quem enviou nunca entra no evento publico',
  JSON.stringify(Curadoria.eventoDoSupabase(linhaAprovada('DOCK')))
    .indexOf('contato-que-nunca-pode-vazar') === -1);
check('Mesclar agenda: aprovado duplicado do manual nao duplica',
  (function () {
    var manual = [{
      casa_id: 'dock', titulo: 'Festa Sintetica de Teste', data: '2027-01-15',
      lineup: ['DJ Um'], ingresso_url: 'https://example.com/manual'
    }];
    var aprovado = [Curadoria.eventoDoSupabase(linhaAprovada('D.O.C.K.'))];
    var m = Curadoria.mesclarEventosAgenda(casas, manual, aprovado);
    return m.length === 1 && m[0].ingresso_url === 'https://example.com/manual';
  })());

console.log(falhas === 0
  ? '\nTUDO OK: ' + 'curadoria, Top 10 e playlist validados.'
  : '\n' + falhas + ' FALHA(S) — nao commitar.');
process.exit(falhas === 0 ? 0 : 1);
