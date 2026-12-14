/// vinculo.js — VÍNCULO CLIENTE × CNJ (14/12/2026)
///
/// Autorização do André (14/12): "o cliente deve receber somente o conteúdo
/// liberado dos CNJs vinculados a ele. Proteja também o acesso por link direto."
///
/// POR QUE ESTE ARQUIVO EXISTE: as rotas que o Meu Processo chama validavam
/// que o token era válido, mas NÃO conferiam de quem era o CNJ pedido. Trocando
/// o número do processo na URL, um cliente via o que estivesse liberado de
/// outro processo. Esse é exatamente o teste "cada cliente só abre o próprio
/// CNJ, inclusive por link direto" — e ele falhava.
///
/// REGRA JSVM: função no TOPO de um arquivo de hook NÃO é vista pelos outros
/// hooks (pool separado). Por isso o helper vive aqui como uma ROTA interna:
/// as rotas que precisam dele chamam por HTTP na rede interna, com a mesma
/// credencial de serviço do Hub. É o padrão que já funciona no ecossistema.
///
/// GET /backend/v1/painel/vinculo?cliente_id=&cnj=
///   → { ok, vinculado: true|false, motivo }
///
/// Só responde a quem tem o token de SERVIÇO do Hub (ou sessão local do app).
/// É leitura: consulta o Hub e compara. Não grava nada.
routerAdd('GET', '/backend/v1/painel/vinculo', (e) => {
  // ---- quem pode perguntar: sessão do próprio app ou serviço do Hub ----
  let autorizado = false
  if (e.auth && e.auth.id) autorizado = true

  const h = String(e.request.header.get('Authorization') || '').trim()
  const tok = h.indexOf('Bearer ') === 0 ? h.slice(7).trim() : h
  if (!autorizado && tok) {
    try {
      if ($app.findAuthRecordByToken(tok)) autorizado = true
    } catch (_) {}
  }
  // token de serviço do Hub: confirma no próprio Hub
  if (!autorizado && tok) {
    try {
      const HUB = String(
        $secrets.get('PAINEL_HUB_URL') ||
          'https://hub-de-cadastros-1f843.shrd03-1.internal.goskip.dev',
      )
        .trim()
        .replace(/\/+$/, '')
      const r = $http.send({
        url: HUB + '/api/collections/users/auth-refresh',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
        body: JSON.stringify({}),
        timeout: 12,
      })
      if (r.statusCode === 200 && r.json && r.json.record && r.json.record.id) autorizado = true
    } catch (_) {}
  }
  if (!autorizado) return e.json(401, { ok: false, erro: 'não autorizado' })

  const q = e.request.url.query()
  const clienteId = String(q.get('cliente_id') || '').trim()
  const cnjBruto = String(q.get('cnj') || '').trim()
  if (!clienteId) return e.json(400, { ok: false, erro: 'cliente_id obrigatório' })
  const alvo = cnjBruto.replace(/[^0-9]/g, '')
  if (alvo.length !== 20) return e.json(400, { ok: false, erro: 'cnj inválido' })

  // ---- consulta o Hub: vínculos do cliente e o CNJ de cada processo ----
  const HUB = String(
    $secrets.get('PAINEL_HUB_URL') || 'https://hub-de-cadastros-1f843.shrd03-1.internal.goskip.dev',
  )
    .trim()
    .replace(/\/+$/, '')
  const HUB_EMAIL = $secrets.get('PAINEL_HUB_EMAIL') || $secrets.get('HUB_SERVICE_EMAIL') || ''
  const HUB_SENHA = $secrets.get('PAINEL_HUB_SENHA') || $secrets.get('HUB_SERVICE_PASSWORD') || ''
  if (!HUB_EMAIL || !HUB_SENHA) {
    return e.json(503, { ok: false, erro: 'sem credencial de serviço' })
  }

  let hubTok = ''
  try {
    const a = $http.send({
      url: HUB + '/api/collections/users/auth-with-password',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identity: HUB_EMAIL, password: HUB_SENHA }),
      timeout: 12,
    })
    if (a.statusCode === 200 && a.json && a.json.token) hubTok = String(a.json.token)
    else return e.json(503, { ok: false, erro: 'Hub recusou a credencial de serviço' })
  } catch (err) {
    return e.json(503, { ok: false, erro: 'Hub indisponível' })
  }

  // vínculos deste cliente
  let vinculos = []
  try {
    const v = $http.send({
      url:
        HUB +
        '/api/collections/processo_clientes/records?perPage=200&filter=' +
        encodeURIComponent('cliente_id="' + clienteId + '"'),
      method: 'GET',
      headers: { Authorization: 'Bearer ' + hubTok, 'Content-Type': 'application/json' },
      timeout: 15,
    })
    if (v.statusCode === 200 && v.json && v.json.items) vinculos = v.json.items
  } catch (err) {
    return e.json(503, { ok: false, erro: 'falha ao ler vínculos' })
  }

  if (!vinculos.length) {
    return e.json(200, {
      ok: true,
      vinculado: false,
      motivo: 'cliente sem vínculo de processo',
    })
  }

  // para cada vínculo, confere o número do processo
  for (let i = 0; i < vinculos.length; i++) {
    const pid = String(vinculos[i].processo_id || '')
    if (!pid) continue
    try {
      const p = $http.send({
        url: HUB + '/api/collections/processos/records/' + pid,
        method: 'GET',
        headers: { Authorization: 'Bearer ' + hubTok, 'Content-Type': 'application/json' },
        timeout: 12,
      })
      if (p.statusCode === 200 && p.json) {
        const num = String(p.json.numero_processo || '').replace(/[^0-9]/g, '')
        if (num && num === alvo) {
          return e.json(200, { ok: true, vinculado: true, motivo: 'vínculo confirmado' })
        }
      }
    } catch (_) {}
  }

  return e.json(200, { ok: true, vinculado: false, motivo: 'CNJ não pertence a este cliente' })
})
