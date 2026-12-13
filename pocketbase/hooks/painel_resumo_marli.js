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

  // quem pode: sessão local (advogado testando) ou token de serviço do Hub
  let autorizado = false
  if (e.auth && e.auth.id) autorizado = true
  if (!autorizado) {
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
  if (!autorizado) return e.json(401, { erro: 'credencial inválida' })

  const cnj = String(e.request.url.query().get('cnj') || '').replace(/[^0-9]/g, '')
  if (cnj.length !== 20) return e.json(400, { erro: 'cnj inválido' })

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
