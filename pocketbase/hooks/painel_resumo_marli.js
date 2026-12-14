// painel_resumo_marli.js — LEITURA DO RESUMO PELA MARLI (13/12/2026)
//
// Decisão do André:
//  · o resumo fica no Painel do Caso, salvo no Menu do Processo;
//  · ele vai para o Meu Processo, mas o CLIENTE NUNCA LÊ;
//  · quem lê para o cliente é a **Marli**, a agente do chat.
//
// Esta rota é a única porta por onde a Marli busca o resumo. Ela exige o token
// de SERVIÇO do Hub (o mesmo que a Marli já usa para falar com o Hub), então
// não precisa de segredo novo e não abre o resumo para o cliente.
//
// REGRAS GRAVADAS AQUI (pedido do André, 13/12):
//   · só devolve resumo com `liberado_marli = true` — liberação é ato humano;
//   · `sigiloso = true` nunca sai;
//   · devolve o histórico completo: a Marli começa pelo status curto e vai
//     detalhando conforme a pergunta, como ele pediu.
//
// GET /backend/v1/painel/resumo/marli?cnj=...
// Header: Authorization: Bearer <token de serviço do Hub>

routerAdd('GET', '/backend/v1/painel/resumo/marli', (e) => {
  const h = String(e.request.header.get('Authorization') || '').trim()
  const tok = h.indexOf('Bearer ') === 0 ? h.slice(7).trim() : h
  if (!tok) return e.json(401, { erro: 'sem credencial' })

  // ⚠ QUEM PODE LER (corrigido 14/12 — autorização do André)
  //
  // Antes: bastava um token de serviço do Hub válido. Como o Meu Processo usa
  // essa mesma credencial para falar com o Painel, o portal podia pedir
  // QUALQUER CNJ e receber o resumo. Trocando o número na URL, o cliente via
  // o resumo de outro processo.
  //
  // Agora são DOIS caminhos, e só esses:
  //   (a) SESSÃO INTERNA do app (e.auth) com nível Admin ou Advogado — é o
  //       advogado consultando pelo Painel;
  //   (b) CHAMADA DE SERVIÇO com `cliente_id` EXPLÍCITO, e o vínculo daquele
  //       cliente com aquele CNJ é conferido no Hub antes de entregar.
  // Token de serviço sozinho NÃO abre nada: sem `cliente_id` com vínculo, 403.
  const q0 = e.request.url.query()
  const clienteId = String(q0.get('cliente_id') || '').replace(/[^a-zA-Z0-9]/g, '')

  let interno = false
  if (e.auth && e.auth.id) {
    const nivel = String(e.auth.getString('nivel') || '')
    interno = nivel === 'Admin' || nivel === 'Advogado'
    if (!interno) return e.json(403, { erro: 'sem permissão para ler o resumo' })
  }

  let credencialServico = false
  if (!interno) {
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
      if (r.statusCode === 200 && r.json && r.json.record && r.json.record.id)
        credencialServico = true
    } catch (_) {}
  }
  if (!interno && !credencialServico) return e.json(401, { erro: 'credencial inválida' })
  // serviço só passa com cliente_id — é o que amarra a entrega ao vínculo
  if (!interno && !clienteId) {
    return e.json(403, {
      erro: 'cliente_id obrigatório',
      detalhe: 'sem cliente_id não há como conferir se o CNJ é do cliente',
    })
  }

  const cnj = String(e.request.url.query().get('cnj') || '').replace(/[^0-9]/g, '')
  if (cnj.length !== 20) return e.json(400, { erro: 'cnj inválido' })

  // ⚠ VÍNCULO: quando quem pede é o CLIENTE (serviço + cliente_id), o CNJ
  // tem de pertencer a ele. É a proteção do link direto: trocar o número na
  // URL deixa de adiantar. Não se confia no CNJ que veio: confere no Hub.
  if (!interno && clienteId) {
    let vinculado = false
    let motivoVinculo = ''
    try {
      const HUB_V = String(
        $secrets.get('PAINEL_HUB_URL') ||
          'https://hub-de-cadastros-1f843.shrd03-1.internal.goskip.dev',
      )
        .trim()
        .replace(/\/+$/, '')
      const rv = $http.send({
        url:
          HUB_V +
          '/backend/v1/painel/vinculo?cliente_id=' +
          encodeURIComponent(clienteId) +
          '&cnj=' +
          encodeURIComponent(cnj),
        method: 'GET',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
        timeout: 20,
      })
      $app
        .logger()
        .warn(
          '[marli] conferencia de vinculo',
          'status',
          String(rv.statusCode),
          'corpo',
          String(JSON.stringify(rv.json || {})).slice(0, 200),
        )
      if (rv.statusCode === 200 && rv.json) {
        vinculado = rv.json.vinculado === true
        motivoVinculo = String(rv.json.motivo || '')
      } else {
        // falha ao conferir = NÃO entrega. Falha fechada.
        return e.json(503, { erro: 'não consegui conferir o vínculo do processo' })
      }
    } catch (err) {
      $app.logger().warn('[marli] conferencia falhou: ' + String(err).slice(0, 200))
      return e.json(503, { erro: 'não consegui conferir o vínculo do processo' })
    }
    if (!vinculado) {
      $app
        .logger()
        .warn(
          '[marli] CNJ não vinculado ao cliente',
          'cliente',
          clienteId,
          'cnj',
          cnj,
          'motivo',
          motivoVinculo,
        )
      return e.json(403, { erro: 'processo não vinculado a este cliente' })
    }
  }

  try {
    const recs = $app.findRecordsByFilter('painel_resumos', 'cnj = {:c}', '', 1, 0, { c: cnj })
    if (!recs.length) {
      return e.json(200, {
        ok: true,
        cnj: cnj,
        disponivel: false,
        motivo: 'sem_resumo',
        // a Marli NÃO deve inventar: sem resumo ela escala para a equipe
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

    console.log('[marli] resumo servido cnj=' + cnj + ' versao=' + r.getInt('versao'))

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
      // NÃO devolve: valor de causa, pedidos com valor, honorários, fontes
      // internas. A Marli não fala de valores (regra do André, 13/12).
    })
  } catch (err) {
    return e.json(500, { erro: 'falha ao ler o resumo', detalhe: String(err) })
  }
})
