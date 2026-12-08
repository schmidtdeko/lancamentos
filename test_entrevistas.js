/* Teste da entrevista curta: `node test_entrevistas.js`.
 * Usa os arquivos reais do repo (entrevistas.json e vitrine.json). */
'use strict';
var fs = require('fs');
var E = require('./entrevistas.js');

var entrevistas = JSON.parse(fs.readFileSync('entrevistas.json', 'utf-8'));
var faixas = JSON.parse(fs.readFileSync('vitrine.json', 'utf-8'));

var falhas = 0;
function ok(cond, nome) {
  if (cond) { console.log('ok - ' + nome); }
  else { falhas++; console.log('FALHOU - ' + nome); }
}

/* O dado real: a primeira entrevista e do Wes, com as 3 perguntas fixas
   e NENHUMA resposta inventada — tudo null, marcado como a preencher. */
var lista = E.normalizar(entrevistas);
ok(lista.length === 1, 'entrevistas.json tem 1 entrevista valida');
ok(lista[0].artista === 'Wes', 'a primeira entrevista e do Wes');
ok(lista[0].data === '2026-12-08', 'data da entrevista do Wes e 2026-12-08');
ok(lista[0].perfil === 'https://soundcloud.com/wesley-lachouski', 'perfil do Wes e o do roster');
ok(lista[0].perguntas.length === 3, 'a entrevista tem as 3 perguntas');
ok(lista[0].perguntas.map(function (p) { return p.pergunta; }).join('|') === E.PERGUNTAS.join('|'),
  'as 3 perguntas sao as fixas, na ordem');
ok(lista[0].perguntas.every(function (p) { return p.resposta === null; }),
  'nenhuma resposta inventada: todas null (a preencher)');
ok(!E.respondida(lista[0]), 'a entrevista do Wes ainda nao esta respondida');
ok(E.maisRecente(entrevistas, '2026-12-08').artista === 'Wes', 'mais recente ate hoje e a do Wes');
ok(E.maisRecente(entrevistas, '2026-12-07') === null, 'um dia antes, ainda nao ha entrevista');
ok(E.porArtista(entrevistas, 'wes').artista === 'Wes', 'porArtista ignora maiusculas/minusculas');
ok(E.porArtista(entrevistas, 'MSR') === null, 'porArtista nao acha quem nao tem entrevista');
ok(E.faixaCitada(lista[0], faixas) === null, 'sem resposta, nao ha faixa citada');
ok(E.dataBR('2026-12-08') === '8 de dezembro de 2026', 'dataBR formata em pt-BR');
ok(E.slug('Z U C H I') === 'z-u-c-h-i', 'slug tira espacos e acentos');
ok(E.urlEntrevista(lista[0]) === 'entrevistas.html#entrevista-wes', 'ancora da entrevista do Wes');

/* Render: a entrevista a preencher mostra "a preencher" e nao inventa
   texto; o teaser da home mostra "em breve" e os links certos. */
var html = E.htmlEntrevista(lista[0], faixas);
ok(html.indexOf('Resposta a preencher.') !== -1, 'html mostra "a preencher" nas 3 perguntas');
ok(html.indexOf('artista.html?artista=Wes') !== -1, 'html linka para o perfil do Wes');
ok(html.indexOf('id="entrevista-wes"') !== -1, 'html tem a ancora da entrevista');
ok(html.indexOf('Faixa que ele mostraria') === -1, 'sem resposta, nao ha faixa citada no html');
var teaser = E.htmlTeaser(lista[0], faixas);
ok(teaser.indexOf('Entrevista marcada') !== -1, 'teaser diz que a entrevista esta marcada');
ok(teaser.indexOf('entrevistas.html#entrevista-wes') !== -1, 'teaser linka para a entrevista');
ok(teaser.indexOf('Ver perfil de Wes') !== -1, 'teaser linka para o perfil');
ok(teaser.indexOf('Ler a entrevista') !== -1, 'teaser tem o CTA de leitura');
var teaserSemPerfil = E.htmlTeaser(lista[0], faixas, { perfil: false });
ok(teaserSemPerfil.indexOf('Ver perfil de Wes') === -1, 'teaser sem perfil omite o botao');

/* Quando o Wes responder e citar a faixa, o link aparece — e so aparece
   quando a URL bate exatamente com uma faixa do vitrine.json. */
var respondida = JSON.parse(JSON.stringify(lista[0]));
respondida.perguntas[0].resposta = 'Comecei tocando em festa de amigo...';
respondida.perguntas[1].resposta = 'Mostraria o edit de Use Somebody, porque foi o que mais girou.';
respondida.perguntas[1].faixa_url = 'https://soundcloud.com/wesley-lachouski/kings-of-leon-use-somebody-wes';
respondida.perguntas[2].resposta = 'Estou ouvindo muita coisa do Kolombo. Indico o MSR.';
ok(E.respondida(respondida), 'com as 3 respostas, a entrevista esta respondida');
var faixa = E.faixaCitada(respondida, faixas);
ok(faixa && faixa.titulo.indexOf('Use Somebody') !== -1,
  'faixaCitada acha o edit de Use Somebody no vitrine.json');
var html2 = E.htmlEntrevista(respondida, faixas);
ok(html2.indexOf('Comecei tocando em festa de amigo') !== -1, 'html mostra a resposta 1');
ok(html2.indexOf('A faixa citada:') !== -1, 'html mostra a faixa citada na pergunta 2');
ok(html2.indexOf('Resposta a preencher.') === -1, 'respondida nao tem mais "a preencher"');
var teaser2 = E.htmlTeaser(respondida, faixas);
ok(teaser2.indexOf('Entrevista da semana') !== -1, 'teaser de respondida diz "Entrevista da semana"');
ok(teaser2.indexOf('Faixa que ele mostraria:') !== -1, 'teaser de respondida cita a faixa');
var errada = JSON.parse(JSON.stringify(respondida));
errada.perguntas[1].faixa_url = 'https://soundcloud.com/wesley-lachouski/faixa-que-nao-existe';
ok(E.faixaCitada(errada, faixas) === null, 'faixa_url sem correspondente nao vira link');

/* Robustez: entrada invalida nao quebra nada. */
ok(E.normalizar(null).length === 0, 'normalizar(null) devolve lista vazia');
ok(E.normalizar([{ artista: 'X' }]).length === 0, 'entrada sem data e sem perguntas e descartada');
ok(E.normalizar([{ artista: 'X', data: '2026-12-08', perguntas: [{ pergunta: 'a' }] }]).length === 0,
  'entrada com menos de 3 perguntas e descartada');
var futura = JSON.parse(JSON.stringify(lista[0]));
futura.artista = 'Futuro';
futura.data = '2027-01-01';
ok(E.maisRecente([futura].concat(entrevistas), '2026-12-08').artista === 'Wes',
  'entrevista com data futura nao vira a mais recente');
ok(E.maisRecente([futura], '2026-12-08') === null, 'so com entrevista futura, nao ha mais recente');

if (falhas) { console.log('\n' + falhas + ' teste(s) falharam.'); process.exit(1); }
console.log('\nTudo ok.');
