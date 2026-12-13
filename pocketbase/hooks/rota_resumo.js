/// rota_resumo.js
///
/// Painel do Caso (app 89339). Fonte: banco do Painel.
///
/// O resumo oficial do caso mora SÓ aqui (decisão do André, 12/12). O Acervo
/// guarda peças e extrações, não um segundo resumo.
///
/// REGRA JSVM: toda a lógica inline no callback.

routerAdd('POST', '/backend/v1/painel/resumo', (e) => {
  if (!e.auth || !e.auth.id) return e.json(401, { erro: 'não autenticado' })
  const nivel = e.auth.getString('nivel') || ''
  if (nivel !== 'Admin' && nivel !== 'Advogado') {
    return e.json(403, { erro: 'apenas advogado autorizado altera o resumo' })
  }
  const info = e.requestInfo()
  const b = (info && info.body) || {}
  const cnj = String(b.cnj || '').replace(/[^0-9]/g, '')
  if (cnj.length !== 20) return e.json(400, { erro: 'CNJ inválido' })

  try {
    let rec = null
    const achados = $app.findRecordsByFilter('painel_resumos', 'cnj = {:c}', '', 1, 0, { c: cnj })
    if (achados.length > 0) {
      rec = achados[0]
    } else {
      const col = $app.findCollectionByNameOrId('painel_resumos')
      rec = new Record(col)
      rec.set('cnj', cnj)
    }
    const campos = [
      'fase_caso',
      'o_que_mudou',
      'proxima_providencia',
      'em_discussao',
      'o_que_aconteceu',
      'o_que_pendente',
    ]
    for (const c of campos) {
      if (b[c] !== undefined) rec.set(c, String(b[c] || '').slice(0, 8000))
    }
    // ⚠ LIBERAÇÃO PARA A MARLI (13/12): é ato do advogado, e só ele faz.
    // Sem isso a Marli responde "resumo não liberado" e encaminha à equipe.
    // Revogar = mandar liberado_marli: false — o rastro de quem liberou fica.
    if (b.liberado_marli !== undefined) {
      rec.set('liberado_marli', b.liberado_marli === true)
      rec.set('liberado_por', e.auth.getString('name') || e.auth.getString('email'))
      rec.set('liberado_em', new Date().toISOString().replace('T', ' '))
    }
    if (b.sigiloso !== undefined) rec.set('sigiloso', b.sigiloso === true)
    if (b.status_curto !== undefined)
      rec.set('status_curto', String(b.status_curto || '').slice(0, 2000))
    if (b.proxima_data !== undefined) rec.set('proxima_data', String(b.proxima_data || ''))
    if (b.fontes !== undefined) rec.set('fontes', b.fontes)
    rec.set('estado', 'atualizado')
    rec.set('atualizado_em', new Date().toISOString().replace('T', ' '))
    rec.set('atualizado_por', e.auth.getString('name') || e.auth.getString('email'))
    rec.set('versao', (rec.getInt('versao') || 0) + 1)
    $app.save(rec)
    return e.json(200, { ok: true, id: rec.id, versao: rec.getInt('versao') })
  } catch (err) {
    return e.json(500, { erro: 'não foi possível gravar o resumo', detalhe: String(err) })
  }
})
