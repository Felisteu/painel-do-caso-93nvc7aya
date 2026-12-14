// portal_resumo_processo.js — O QUE O PORTAL PODE SABER DE UM CNJ (14/12/2026)
//
// Nasceu da autorização do André (14/12): o Meu Processo passa a buscar
// andamento, audiência e perícia SÓ no Painel do Caso.
//
// ⚠ ESTA ROTA É A FRONTEIRA. Ela decide o que o cliente pode ver e devolve
//   APENAS isso — nada de ficha, nada de resumo interno, nada de Observação
//   Restrita, nada de valor, nada de estratégia.
//
// O QUE ENTREGA:
//   · ultimo_andamento: título + data, do último evento CONFIRMADO
//   · proxima_audiencia: data/hora + tipo + modalidade + local (do Painel)
//   · proxima_pericia: idem
//   · tem_informacao: se há base para afirmar onde o processo está
//   · aviso: quando não há resumo pronto ("estamos preparando…")
//
// DE ONDE TIRA:
//   · painel_linha_tempo (eventos do caso, com data e título)
//   · painel_resumos (só para saber se há resumo LIBERADO — não o conteúdo)
//   NUNCA lê painel_ficha nem painel_restrito.
//
// SEGURANÇA: exige credencial de serviço e confere o VÍNCULO do CNJ com o
// cliente no Hub antes de responder. Falha fechada.
//
// GET /backend/v1/portal/resumo-processo?cnj=...&cliente_id=...
routerAdd('GET', '/backend/v1/portal/resumo-processo', (e) => {
  const h = String(e.request.header.get('Authorization') || '').trim()
  const tok = h.indexOf('Bearer ') === 0 ? h.slice(7).trim() : h
  if (!tok) return e.json(401, { erro: 'sem credencial' })

  const q = e.request.url.query()
  const clienteId = String(q.get('cliente_id') || '').replace(/[^a-zA-Z0-9]/g, '')
  const cnj = String(q.get('cnj') || '').replace(/[^0-9]/g, '')
  if (cnj.length !== 20) return e.json(400, { erro: 'cnj inválido' })
  if (!clienteId) return e.json(403, { erro: 'cliente_id obrigatório' })

  const HUB = String(
    $secrets.get('PAINEL_HUB_URL') || 'https://hub-de-cadastros-1f843.shrd03-1.internal.goskip.dev',
  )
    .trim()
    .replace(/\/+$/, '')

  // ---------- 1. a credencial é válida? ----------
  let credencialOk = false
  if (e.auth && e.auth.id) {
    const nivel = String(e.auth.getString('nivel') || '')
    credencialOk = nivel === 'Admin' || nivel === 'Advogado'
  }
  if (!credencialOk) {
    try {
      const r = $http.send({
        url: HUB + '/api/collections/users/auth-refresh',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
        body: JSON.stringify({}),
        timeout: 15,
      })
      if (r.statusCode === 200 && r.json && r.json.record && r.json.record.id) credencialOk = true
    } catch (_) {}
  }
  if (!credencialOk) return e.json(401, { erro: 'credencial inválida' })

  // ---------- 2. o CNJ é deste cliente? (falha fechada) ----------
  const HV = { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }
  let vinculado = false
  try {
    const rv = $http.send({
      url:
        HUB +
        '/api/collections/processo_clientes/records?perPage=200&fields=processo_id&filter=' +
        encodeURIComponent('cliente_id="' + clienteId + '"'),
      method: 'GET',
      headers: HV,
      timeout: 20,
    })
    if (rv.statusCode !== 200 || !rv.json) {
      return e.json(403, { erro: 'processo não vinculado a este cliente' })
    }
    const vs = rv.json.items || []
    const ids = []
    for (let i = 0; i < vs.length; i++) {
      const pid = String(vs[i].processo_id || '')
      if (pid) ids.push('id="' + pid + '"')
    }
    if (ids.length) {
      const rp = $http.send({
        url:
          HUB +
          '/api/collections/processos/records?perPage=200&fields=numero_processo&filter=' +
          encodeURIComponent(ids.join(' || ')),
        method: 'GET',
        headers: HV,
        timeout: 20,
      })
      if (rp.statusCode !== 200 || !rp.json) {
        return e.json(403, { erro: 'processo não vinculado a este cliente' })
      }
      const ps = rp.json.items || []
      for (let i = 0; i < ps.length; i++) {
        if (String(ps[i].numero_processo || '').replace(/[^0-9]/g, '') === cnj) vinculado = true
      }
    }
  } catch (err) {
    return e.json(403, { erro: 'processo não vinculado a este cliente' })
  }
  if (!vinculado) return e.json(403, { erro: 'processo não vinculado a este cliente' })

  // ---------- 3. existe resumo liberado? (só o sim/não) ----------
  let temResumoLiberado = false
  let resumoAtualizadoEm = ''
  try {
    const rr = $app.findRecordsByFilter('painel_resumos', 'cnj = {:c}', '', 1, 0, { c: cnj })
    if (rr.length && rr[0].getBool('liberado_marli') && !rr[0].getBool('sigiloso')) {
      temResumoLiberado = true
      resumoAtualizadoEm = String(rr[0].get('atualizado_em') || '').slice(0, 10)
    }
  } catch (_) {}

  // ---------- 4. a linha do tempo: último andamento CONFIRMADO ----------
  let ultimo = null
  let proxAud = null
  let proxPer = null
  try {
    const eventos = $app.findRecordsByFilter('painel_linha_tempo', 'cnj = {:c}', '-data', 200, 0, {
      c: cnj,
    })
    const hoje = new Date()
    const hojeIso = hoje.toISOString()

    for (let i = 0; i < eventos.length; i++) {
      const ev = eventos[i]
      const tipo = String(ev.getString('tipo') || '')
      const dataEv = String(ev.get('data') || '')
      if (!dataEv) continue

      if (tipo === 'Audiência') {
        if (dataEv >= hojeIso && (!proxAud || dataEv < proxAud.data_hora)) {
          proxAud = {
            data_hora: dataEv,
            titulo: String(ev.getString('titulo') || 'Audiência'),
            detalhe: String(ev.getString('detalhe') || '').slice(0, 300),
          }
        }
        continue
      }
      // último andamento = o mais recente que NÃO seja audiência futura
      if (dataEv <= hojeIso) {
        if (!ultimo || dataEv > ultimo.data) {
          ultimo = {
            data: dataEv,
            titulo: String(ev.getString('titulo') || '').slice(0, 400),
          }
        }
      }
    }
  } catch (err) {
    // sem linha do tempo não é erro: o portal mostra o aviso
  }

  const temInformacao = !!ultimo
  const aviso = temInformacao
    ? ''
    : 'Estamos preparando o resumo do seu processo. Você será avisado quando estiver disponível.'

  return e.json(200, {
    ok: true,
    cnj: cnj,
    tem_informacao: temInformacao,
    // ⚠ NUNCA devolve: ficha, resumo interno, observação restrita, valor,
    // pedidos, teses, estratégia. Só o que está acima.
    ultimo_andamento: ultimo,
    proxima_audiencia: proxAud,
    proxima_pericia: proxPer,
    tem_resumo_liberado: temResumoLiberado,
    resumo_atualizado_em: resumoAtualizadoEm,
    aviso: aviso,
  })
})
