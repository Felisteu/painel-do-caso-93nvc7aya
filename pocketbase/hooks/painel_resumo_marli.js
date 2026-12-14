// painel_resumo_marli.js — LEITURA DO RESUMO PELA MARLI (13-14/12/2026)
//
// Decisão do André: o resumo fica no Painel; o CLIENTE NUNCA LÊ; quem lê para o
// cliente é a Marli. Esta rota é a única porta.
//
// ⚠ 14/12 — FECHAMENTO DE ACESSO (autorização do André):
//   · antes, qualquer token que o Hub confirmasse abria QUALQUER CNJ. Como todo
//     cliente do portal tem token do Hub, ele trocava o número na URL e via o
//     resumo de outro processo.
//   · agora são DOIS caminhos e só esses:
//       (a) sessão INTERNA do app, nível Admin ou Advogado;
//       (b) serviço com `cliente_id` EXPLÍCITO, e o VÍNCULO daquele cliente
//           com aquele CNJ é conferido no Hub antes de entregar.
//   · serviço sem `cliente_id` → 403. Vínculo não confirmado → 403.
//   · falha ao conferir → 403. Falha fechada: nunca entrega na dúvida.
//
// GET /backend/v1/painel/resumo/marli?cnj=...&cliente_id=...
//
// REGRA JSVM: toda a lógica INLINE no callback. Função declarada fora do
// callback não é vista pelo pool que executa o handler — já me custou caro.
routerAdd('GET', '/backend/v1/painel/resumo/marli', (e) => {
  const h = String(e.request.header.get('Authorization') || '').trim()
  const tok = h.indexOf('Bearer ') === 0 ? h.slice(7).trim() : h
  if (!tok) return e.json(401, { erro: 'sem credencial' })

  const q0 = e.request.url.query()
  const clienteId = String(q0.get('cliente_id') || '').replace(/[^a-zA-Z0-9]/g, '')

  // ---------- (a) sessão interna ----------
  let interno = false
  if (e.auth && e.auth.id) {
    const nivel = String(e.auth.getString('nivel') || '')
    interno = nivel === 'Admin' || nivel === 'Advogado'
    if (!interno) return e.json(403, { erro: 'sem permissão para ler o resumo' })
  }

  // ---------- (b) credencial de serviço ----------
  const HUB = String(
    $secrets.get('PAINEL_HUB_URL') || 'https://hub-de-cadastros-1f843.shrd03-1.internal.goskip.dev',
  )
    .trim()
    .replace(/\/+$/, '')

  let credencialServico = false
  if (!interno) {
    try {
      const r = $http.send({
        url: HUB + '/api/collections/users/auth-refresh',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
        body: JSON.stringify({}),
        timeout: 12,
      })
      if (r.statusCode === 200 && r.json && r.json.record && r.json.record.id)
        credencialServico = true
    } catch (_) {}
  }
  if (!interno && !credencialServico) return e.json(401, { erro: 'credencial inválida' })
  if (!interno && !clienteId) {
    return e.json(403, {
      erro: 'cliente_id obrigatório',
      detalhe: 'sem cliente_id não há como conferir se o CNJ é do cliente',
    })
  }

  const cnj = String(q0.get('cnj') || '').replace(/[^0-9]/g, '')
  if (cnj.length !== 20) return e.json(400, { erro: 'cnj inválido' })

  // ---------- VÍNCULO (inline, falha fechada) ----------
  if (!interno && clienteId) {
    const HV = { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }
    let vinculado = false

    // 1. vínculos deste cliente
    let vs = []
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
        $app.logger().warn('[marli] vinculo: falha ao ler vinculos status=' + rv.statusCode)
        return e.json(403, { erro: 'processo não vinculado a este cliente' })
      }
      vs = rv.json.items || []
    } catch (err) {
      $app.logger().warn('[marli] vinculo falhou: ' + String(err).slice(0, 180))
      return e.json(403, { erro: 'processo não vinculado a este cliente' })
    }

    // 2. o CNJ está entre os processos dele?
    if (vs.length) {
      const ids = []
      for (let i = 0; i < vs.length; i++) {
        const pid = String(vs[i].processo_id || '')
        if (pid) ids.push('id="' + pid + '"')
      }
      if (ids.length) {
        try {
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
            $app.logger().warn('[marli] vinculo: falha ao ler processos status=' + rp.statusCode)
            return e.json(403, { erro: 'processo não vinculado a este cliente' })
          }
          const ps = rp.json.items || []
          for (let i = 0; i < ps.length; i++) {
            if (String(ps[i].numero_processo || '').replace(/[^0-9]/g, '') === cnj) vinculado = true
          }
        } catch (err) {
          $app.logger().warn('[marli] vinculo processos falhou: ' + String(err).slice(0, 180))
          return e.json(403, { erro: 'processo não vinculado a este cliente' })
        }
      }
    }

    if (!vinculado) {
      $app.logger().warn('[marli] CNJ NAO vinculado ao cliente', 'cliente', clienteId, 'cnj', cnj)
      return e.json(403, { erro: 'processo não vinculado a este cliente' })
    }
  }

  // ---------- o resumo ----------
  try {
    const recs = $app.findRecordsByFilter('painel_resumos', 'cnj = {:c}', '', 1, 0, { c: cnj })
    if (!recs.length) {
      return e.json(200, {
        ok: true,
        cnj: cnj,
        disponivel: false,
        motivo: 'sem_resumo',
        instrucao: 'Sem resumo deste processo. Não responda sobre o caso; encaminhe à equipe.',
      })
    }
    const r = recs[0]
    if (r.getBool('sigiloso')) {
      return e.json(200, {
        ok: true,
        cnj: cnj,
        disponivel: false,
        motivo: 'sigiloso',
        instrucao: 'Processo marcado como sigiloso. Não responda sobre o caso; encaminhe à equipe.',
      })
    }
    if (!r.getBool('liberado_marli')) {
      return e.json(200, {
        ok: true,
        cnj: cnj,
        disponivel: false,
        motivo: 'nao_liberado',
        instrucao:
          'Resumo ainda não liberado pelo advogado. Não responda sobre o caso; encaminhe à equipe.',
      })
    }

    const j = (n) => {
      try {
        const raw = r.getString(n) || ''
        return raw ? JSON.parse(raw) : null
      } catch (_) {
        return null
      }
    }

    return e.json(200, {
      ok: true,
      cnj: cnj,
      disponivel: true,
      versao: r.getInt('versao'),
      atualizado_em: String(r.get('atualizado_em') || '').slice(0, 10),
      status_curto: r.getString('status_curto') || r.getString('fase_caso'),
      fase_caso: r.getString('fase_caso'),
      o_que_aconteceu: r.getString('o_que_aconteceu'),
      em_discussao: r.getString('em_discussao'),
      o_que_pendente: r.getString('o_que_pendente'),
      proxima_providencia: r.getString('proxima_providencia'),
      proximos_passos: j('proximos_passos'),
      resumo_conversa: r.getString('resumo_conversa'),
      // NÃO devolve valor de causa, pedidos com valor nem honorários.
    })
  } catch (err) {
    return e.json(500, { erro: 'falha ao ler o resumo', detalhe: String(err) })
  }
})
