/// vinculo.js — VÍNCULO CLIENTE × CNJ (14/12/2026)
///
/// Autorização do André (14/12): "o cliente deve receber somente o conteúdo
/// liberado dos CNJs vinculados a ele. Proteja também o acesso por link direto."
///
/// DEFEITO QUE ESTE ARQUIVO CORRIGE: as rotas que servem o cliente validavam
/// que o token era válido, mas NÃO conferiam de quem era o CNJ pedido. Trocando
/// o número do processo na URL, um cliente via o conteúdo liberado de outro
/// processo.
///
/// COMO A CONFERÊNCIA FUNCIONA:
///   1. o token que chama é validado no Hub (auth-refresh) — quem não tem
///      credencial válida não chega às consultas;
///   2. com esse mesmo token, pergunta ao Hub quais processos estão ligados ao
///      `cliente_id` informado;
///   3. compara o CNJ pedido com os números desses processos.
///
/// Nada é gravado. A resposta é só sim/não — não devolve dado de processo.
///
/// REGRA JSVM: função no topo de um hook não é vista por outro hook. Por isso
/// esta checagem vive numa rota, e as outras rotas chamam por HTTP interno.
///
/// GET /backend/v1/painel/vinculo?cliente_id=&cnj=
///   Authorization: Bearer <token do Hub>
///   → { ok, vinculado: true|false, motivo }
routerAdd('GET', '/backend/v1/painel/vinculo', (e) => {
  const h = String(e.request.header.get('Authorization') || '').trim()
  const tok = h.indexOf('Bearer ') === 0 ? h.slice(7).trim() : h
  if (!tok) return e.json(401, { ok: false, erro: 'sem credencial' })

  const q = e.request.url.query()
  const clienteId = String(q.get('cliente_id') || '').replace(/[^a-zA-Z0-9]/g, '')
  const cnjBruto = String(q.get('cnj') || '')
  if (!clienteId) return e.json(400, { ok: false, erro: 'cliente_id obrigatório' })
  const alvo = cnjBruto.replace(/[^0-9]/g, '')
  if (alvo.length !== 20) return e.json(400, { ok: false, erro: 'cnj inválido' })

  const HUB = String(
    $secrets.get('PAINEL_HUB_URL') || 'https://hub-de-cadastros-1f843.shrd03-1.internal.goskip.dev',
  )
    .trim()
    .replace(/\/+$/, '')

  // ---- 1. a credencial vale? confirma no Hub e guarda o token renovado ----
  let hubTok = ''
  try {
    const a = $http.send({
      url: HUB + '/api/collections/users/auth-refresh',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
      body: JSON.stringify({}),
      timeout: 15,
    })
    if (a.statusCode === 200 && a.json && a.json.record && a.json.record.id) {
      hubTok = String(a.json.token || tok)
    } else {
      return e.json(401, { ok: false, erro: 'credencial inválida no Hub' })
    }
  } catch (err) {
    return e.json(503, { ok: false, erro: 'Hub indisponível' })
  }

  const H = { Authorization: 'Bearer ' + hubTok, 'Content-Type': 'application/json' }

  // ---- 2. vínculos deste cliente ----
  let vinculos = []
  try {
    const v = $http.send({
      url:
        HUB +
        '/api/collections/processo_clientes/records?perPage=200&fields=processo_id&filter=' +
        encodeURIComponent('cliente_id="' + clienteId + '"'),
      method: 'GET',
      headers: H,
      timeout: 20,
    })
    if (v.statusCode === 401 || v.statusCode === 403) {
      return e.json(503, { ok: false, erro: 'sem permissão para ler vínculos no Hub' })
    }
    if (v.statusCode !== 200 || !v.json) {
      return e.json(503, { ok: false, erro: 'falha ao ler vínculos' })
    }
    vinculos = v.json.items || []
  } catch (err) {
    return e.json(503, { ok: false, erro: 'falha ao ler vínculos' })
  }

  if (!vinculos.length) {
    return e.json(200, { ok: true, vinculado: false, motivo: 'cliente sem vínculo de processo' })
  }

  // ---- 3. o CNJ está entre os processos dele? ----
  const ids = []
  for (let i = 0; i < vinculos.length; i++) {
    const pid = String(vinculos[i].processo_id || '')
    if (pid) ids.push('id="' + pid + '"')
  }
  if (!ids.length) {
    return e.json(200, { ok: true, vinculado: false, motivo: 'vínculo sem processo' })
  }

  try {
    const p = $http.send({
      url:
        HUB +
        '/api/collections/processos/records?perPage=200&fields=numero_processo&filter=' +
        encodeURIComponent(ids.join(' || ')),
      method: 'GET',
      headers: H,
      timeout: 20,
    })
    if (p.statusCode === 200 && p.json && p.json.items) {
      for (let i = 0; i < p.json.items.length; i++) {
        const num = String(p.json.items[i].numero_processo || '').replace(/[^0-9]/g, '')
        if (num && num === alvo) {
          return e.json(200, { ok: true, vinculado: true, motivo: 'vínculo confirmado' })
        }
      }
    }
  } catch (err) {
    return e.json(503, { ok: false, erro: 'falha ao conferir o processo' })
  }

  return e.json(200, {
    ok: true,
    vinculado: false,
    motivo: 'CNJ não pertence a este cliente',
  })
})
