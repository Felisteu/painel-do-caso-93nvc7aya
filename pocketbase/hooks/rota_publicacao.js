// rota_publicacao.js — LIBERAÇÃO EXPLÍCITA ao Meu Processo (13/12/2026)
//
// Decisão do André: o Meu Processo NÃO lê a ficha. Ele lê uma lista explícita,
// campo por campo. O que é interno nunca "vaza por descuido": o portal nem tem
// permissão de ler `painel_ficha` — esta coleção é a única porta.
//
// Regra que fica: liberar é um ATO, com autor e data. Nada entra sozinho.
//
// GET  /backend/v1/painel/publicacao?cnj=...   -> o que está liberado
// POST /backend/v1/painel/publicacao           -> libera um campo
// DELETE? -> não há rota de apagar: revogar é liberar vazio (mantém o rastro)

routerAdd('GET', '/backend/v1/painel/publicacao', (e) => {
  // Quem lê: o Meu Processo (por token do Hub do usuário) ou o Painel.
  let autorizado = false
  const h = String(e.request.header.get('Authorization') || '').trim()
  const tok = h.indexOf('Bearer ') === 0 ? h.slice(7).trim() : h
  if (e.auth && e.auth.id) autorizado = true
  else if (tok) {
    try {
      if ($app.findAuthRecordByToken(tok)) autorizado = true
    } catch (_) {}
  }
  if (!autorizado && tok) {
    try {
      const HUB = String(
        $secrets.get('HUB_URL') || 'https://hub-de-cadastros-1f843.shrd03-1.internal.goskip.dev',
      )
        .trim()
        .replace(/\/+$/, '')
      const r = $http.send({
        url: HUB + '/api/collections/users/auth-refresh',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
        body: JSON.stringify({}),
        timeout: 15,
      })
      if (r.statusCode === 200 && r.json && r.json.record && r.json.record.id) autorizado = true
    } catch (_) {}
  }
  if (!autorizado) return e.json(401, { erro: 'não autenticado' })

  const cnj = String(e.request.url.query().get('cnj') || '').trim()
  if (!cnj) return e.json(400, { erro: 'cnj obrigatório' })

  try {
    const recs = $app.findRecordsByFilter(
      'painel_publicacao',
      'cnj = {:c}',
      '-liberado_em',
      500,
      0,
      {
        c: cnj,
      },
    )
    const itens = []
    for (let i = 0; i < recs.length; i++) {
      const r = recs[i]
      const valor = r.getString('valor') || ''
      if (!valor) continue // revogado
      itens.push({
        campo: r.getString('campo'),
        valor: valor,
        liberado_por: r.getString('liberado_por'),
        liberado_em: String(r.get('liberado_em') || '').slice(0, 10),
      })
    }
    return e.json(200, { ok: true, cnj: cnj, total: itens.length, itens: itens })
  } catch (err) {
    return e.json(500, { erro: 'falha ao ler a liberação', detalhe: String(err) })
  }
})

routerAdd('POST', '/backend/v1/painel/publicacao', (e) => {
  if (!e.auth || !e.auth.id) return e.json(401, { erro: 'não autenticado' })
  const nivel = e.auth.getString('nivel') || ''
  if (nivel !== 'Admin' && nivel !== 'Advogado') {
    return e.json(403, { erro: 'só advogado libera informação ao cliente' })
  }
  const b = e.requestInfo().body || {}
  const cnj = String(b.cnj || '').trim()
  const campo = String(b.campo || '').trim()
  const valor = String(b.valor === undefined ? '' : b.valor)
  if (!cnj || !campo) return e.json(400, { erro: 'cnj e campo são obrigatórios' })

  try {
    const col = $app.findCollectionByNameOrId('painel_publicacao')
    let rec = null
    const achados = $app.findRecordsByFilter(
      'painel_publicacao',
      'cnj = {:c} && campo = {:f}',
      '',
      1,
      0,
      { c: cnj, f: campo },
    )
    if (achados.length) rec = achados[0]
    if (!rec) rec = new Record(col)
    rec.set('cnj', cnj)
    rec.set('campo', campo)
    rec.set('valor', valor.slice(0, 8000))
    rec.set('liberado_por', e.auth.getString('name') || e.auth.getString('email'))
    rec.set('liberado_em', new Date().toISOString().replace('T', ' '))
    $app.save(rec)
    return e.json(200, {
      ok: true,
      cnj: cnj,
      campo: campo,
      liberado: !!valor,
      // revogar = gravar valor vazio; o rastro de quem liberou permanece
      revogado: !valor,
    })
  } catch (err) {
    return e.json(500, { erro: 'não foi possível gravar a liberação', detalhe: String(err) })
  }
})
