// supabase/functions/notify-new-submission/index.ts
//
// Aviso ao André quando chega um envio novo (evento ou pedido de remoção).
// O gatilho é um Database Webhook do Supabase (painel > Database >
// Webhooks, ver README): INSERT em `events` ou `removal_requests` faz
// POST aqui com o registro. A função manda um e-mail via Resend.
//
// SEGREDOS — nada disto vai no código:
//   RESEND_API_KEY — chave da conta gratuita do Resend (100 e-mails/dia).
//   NOTIFY_EMAIL   — e-mail que recebe o aviso (o do André).
//   RESEND_FROM    — opcional; sem ele usa 'Cena Blumenau <onboarding@resend.dev>'
//                    (no plano grátis do Resend, o remetente padrão só
//                    entrega para o e-mail da própria conta).
//   WEBHOOK_SECRET — opcional; se configurado, o webhook precisa mandar
//                    o header x-cena-webhook-secret com o mesmo valor.
//
// MODO SECO: sem RESEND_API_KEY ou sem NOTIFY_EMAIL, a função só registra
// no log o que avisaria e responde 200 — não quebra o webhook nem o site.
// É o estado inicial, até o André criar a conta no Resend (2 minutos,
// ver README). Sem as secrets, nada é enviado para lugar nenhum.
//
// Escrito em JS puro (sem anotações de tipo) de propósito: o arquivo é
// TS válido e também roda no Node, então o teste test-realtime-webhook.js
// consegue executar o handler de verdade, sem Deno instalado.

function escaparHtml(valor) {
  return String(valor == null ? '' : valor)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function dataBR(iso) {
  if (!iso) return '';
  var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso));
  return m ? m[3] + '/' + m[2] + '/' + m[1] : String(iso);
}

function horaCurta(hora) {
  return hora ? String(hora).slice(0, 5) : '';
}

// Monta assunto + texto + html do e-mail a partir da tabela e do registro.
// Só usa campos que o webhook manda — nada inventado.
function montarEmail(tabela, registro) {
  var adminUrl = 'https://cenablumenau.com.br/admin';
  if (tabela === 'events') {
    var titulo = registro.title || '(sem título)';
    var assunto = 'Novo evento aguardando aprovação: ' + titulo + ' — ' + (registro.venue || '');
    var linhas = [
      'Casa: ' + (registro.venue || ''),
      registro.address ? 'Endereço: ' + registro.address : null,
      'Data: ' + dataBR(registro.event_date) + (registro.start_time
        ? ' às ' + horaCurta(registro.start_time) +
          (registro.end_time ? '–' + horaCurta(registro.end_time) : '')
        : ' (horário a confirmar)'),
      registro.lineup ? 'Lineup: ' + registro.lineup : null,
      registro.ticket_url ? 'Ingressos: ' + registro.ticket_url : null,
      registro.observacoes ? 'Observações de quem enviou: ' + registro.observacoes : null,
      registro.contact ? 'Contato de quem enviou: ' + registro.contact : null,
      '',
      'Aprovar ou recusar em: ' + adminUrl
    ].filter(function (l) { return l !== null; });
    var texto = linhas.join('\n');
    var html = '<p><b>' + escaparHtml(titulo) + '</b> — ' + escaparHtml(registro.venue || '') + '</p>' +
      '<p>' + dataBR(registro.event_date) + (registro.start_time
        ? ' às ' + escaparHtml(horaCurta(registro.start_time)) +
          (registro.end_time ? '–' + escaparHtml(horaCurta(registro.end_time)) : '')
        : ' (horário a confirmar)') + '</p>' +
      (registro.lineup ? '<p>Lineup: ' + escaparHtml(registro.lineup) + '</p>' : '') +
      (registro.observacoes ? '<p>Observações: ' + escaparHtml(registro.observacoes) + '</p>' : '') +
      (registro.contact ? '<p>Contato: ' + escaparHtml(registro.contact) + '</p>' : '') +
      '<p><a href="' + adminUrl + '">Aprovar ou recusar no /admin</a></p>';
    return { assunto: assunto, texto: texto, html: html };
  }
  if (tabela === 'removal_requests') {
    var nome = registro.artist_name || '(sem nome)';
    var assunto2 = 'Novo pedido de remoção: ' + nome;
    var linhas2 = [
      'Artista: ' + nome,
      'SoundCloud: ' + (registro.soundcloud_url || ''),
      registro.reason ? 'Motivo: ' + registro.reason : null,
      '',
      'Aprovar ou recusar em: ' + adminUrl
    ].filter(function (l) { return l !== null; });
    return {
      assunto: assunto2,
      texto: linhas2.join('\n'),
      html: '<p><b>' + escaparHtml(nome) + '</b> pediu pra sair da cena.</p>' +
        '<p>SoundCloud: <a href="' + escaparHtml(registro.soundcloud_url || '') + '">' +
        escaparHtml(registro.soundcloud_url || '') + '</a></p>' +
        (registro.reason ? '<p>Motivo: ' + escaparHtml(registro.reason) + '</p>' : '') +
        '<p><a href="' + adminUrl + '">Aprovar ou recusar no /admin</a></p>'
    };
  }
  return {
    assunto: 'Novo envio na Cena Blumenau (' + tabela + ')',
    texto: 'Chegou um registro novo na tabela ' + tabela + '.\n\nVer em: ' + adminUrl,
    html: '<p>Chegou um registro novo na tabela ' + escaparHtml(tabela) + '.</p>' +
      '<p><a href="' + adminUrl + '">Ver no /admin</a></p>'
  };
}

async function tratar(req) {
  if (req.method !== 'POST') {
    return new Response('só POST', { status: 405 });
  }
  var segredo = Deno.env.get('WEBHOOK_SECRET');
  if (segredo) {
    var recebido = req.headers.get('x-cena-webhook-secret');
    if (recebido !== segredo) {
      return new Response('não autorizado', { status: 401 });
    }
  }
  var corpo;
  try {
    corpo = await req.json();
  } catch (e) {
    return new Response('JSON inválido', { status: 400 });
  }
  // O webhook só dispara em INSERT (ver README), mas ignora qualquer
  // outro tipo em vez de avisar à toa.
  if (corpo.type && corpo.type !== 'INSERT') {
    return Response.json({ ok: true, ignorado: corpo.type });
  }
  var tabela = corpo.table || corpo.tabela;
  var registro = corpo.record || corpo.registro;
  if (!tabela || !registro || typeof registro !== 'object') {
    return new Response('payload sem tabela/registro', { status: 400 });
  }
  var email = montarEmail(tabela, registro);
  var chaveResend = Deno.env.get('RESEND_API_KEY');
  var destino = Deno.env.get('NOTIFY_EMAIL');
  var remetente = Deno.env.get('RESEND_FROM') || 'Cena Blumenau <onboarding@resend.dev>';
  if (!chaveResend || !destino) {
    console.log('[notify] modo seco: avisaria ' + (destino || '(sem NOTIFY_EMAIL)') +
      ' — ' + email.assunto);
    return Response.json({ ok: true, dry_run: true, assunto: email.assunto });
  }
  var resp;
  try {
    resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + chaveResend,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: remetente,
        to: destino,
        subject: email.assunto,
        text: email.texto,
        html: email.html
      })
    });
  } catch (e) {
    console.error('[notify] Resend fora do ar:', e && e.message ? e.message : e);
    return new Response('Resend fora do ar', { status: 502 });
  }
  if (!resp.ok) {
    var detalhe = '';
    try { detalhe = await resp.text(); } catch (e) {}
    console.error('[notify] Resend devolveu ' + resp.status + ': ' + detalhe);
    return new Response('Resend falhou', { status: 502 });
  }
  var feito = {};
  try { feito = await resp.json(); } catch (e) {}
  return Response.json({ ok: true, id: feito.id || null });
}

Deno.serve(tratar);
