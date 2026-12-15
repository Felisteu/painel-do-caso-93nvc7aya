// temp_estado_resumo.js — CONTEÚDO COMPLETO do resumo (15/12/2026)
//
// O André perguntou se o resumo do Cristiano está na versão final. Preciso ler
// o texto inteiro gravado para julgar conteúdo, não só tamanho de campo.
// SOMENTE LEITURA.
routerAdd('POST', '/backend/v1/temp/estado-resumo', (e) => {
  const chave = String(e.request.header.get('X-Teste-Key') || '')
  if (chave !== 'teste-isolamento-2026') {
    return e.json(401, { ok: false, motivo: 'chave_do_teste_obrigatoria' })
  }

  let recs = []
  try {
    recs = $app.findRecordsByFilter('painel_resumos', '', '-updated', 50, 0)
  } catch (err) {
    return e.json(500, { ok: false, erro: String(err).slice(0, 150) })
  }

  const itens = []
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i]
    itens.push({
      cnj: String(r.getString('cnj') || ''),
      versao: String(r.getString('versao') || ''),
      estado: String(r.getString('estado') || ''),
      atualizado_por: String(r.getString('atualizado_por') || ''),
      status_curto: String(r.getString('status_curto') || ''),
      fase_caso: String(r.getString('fase_caso') || ''),
      o_que_aconteceu: String(r.getString('o_que_aconteceu') || ''),
      em_discussao: String(r.getString('em_discussao') || ''),
      o_que_pendente: String(r.getString('o_que_pendente') || ''),
      proxima_providencia: String(r.getString('proxima_providencia') || ''),
      proxima_data: String(r.getString('proxima_data') || ''),
      ultimo_ato: String(r.getString('ultimo_ato') || ''),
      o_que_mudou: String(r.getString('o_que_mudou') || ''),
      resumo_conversa: String(r.getString('resumo_conversa') || ''),
      fontes_raw: String(JSON.stringify(r.get('fontes') || {})).slice(0, 600),
      proximos_passos_raw: String(JSON.stringify(r.get('proximos_passos') || [])).slice(0, 1200),
    })
  }

  return e.json(200, { ok: true, total: recs.length, itens: itens })
})
