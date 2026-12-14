// temp_teste_painel.js — ISOLAMENTO POR CLIENTE E CNJ no Painel (14/12/2026)
//
// Autorização do André (14/12): "Confirme também, no teste separado do Painel,
// que cada conta autenticada só acessa os próprios CNJs."
//
// O QUE FAZ: cria dois clientes fictícios no Hub? NÃO — não mexo no Hub.
// Em vez disso usa DOIS CNJs REAIS de clientes diferentes (Vínculo real no Hub)
// e prova, pela rota do Painel, que:
//   · pedindo o CNJ do próprio cliente -> entrega
//   · pedindo o CNJ do outro cliente   -> 403
//   · sem cliente_id                   -> 403
//   · cliente inexistente              -> 403
//
// Para isso preciso de um token de serviço válido no Hub. Uso o mesmo caminho
// que o app usa (HUB_VINI_* / PAINEL_HUB_SERVICE_*), montado aqui.
//
// REGRA JSVM: tudo inline no callback.
routerAdd('POST', '/backend/v1/temp/teste-painel', (e) => {
  const chave = String(e.request.header.get('X-Teste-Key') || '')
  if (chave !== 'teste-isolamento-2026') {
    return e.json(401, { ok: false, motivo: 'chave_do_teste_obrigatoria' })
  }

  const HUB = String(
    $secrets.get('PAINEL_HUB_URL') || 'https://hub-de-cadastros-1f843.shrd03-1.internal.goskip.dev',
  )
    .trim()
    .replace(/\/+$/, '')

  const PAINEL = 'https://painel-do-caso-5711e.shrd01.internal.goskip.dev'
  const passos = []
  let erro = ''

  try {
    // ---- 1. credencial de serviço no Hub ----
    const email = $secrets.get('PAINEL_HUB_EMAIL') || $secrets.get('HUB_VINI_EMAIL') || ''
    const senha = $secrets.get('PAINEL_HUB_PASSWORD') || $secrets.get('HUB_VINI_PASSWORD') || ''
    if (!email || !senha) {
      return e.json(200, {
        ok: false,
        erro: 'sem credencial de serviço do Hub configurada neste projeto',
        secrets_esperados: [
          'PAINEL_HUB_EMAIL ou HUB_VINI_EMAIL',
          'PAINEL_HUB_PASSWORD ou HUB_VINI_PASSWORD',
        ],
      })
    }

    const auth = $http.send({
      url: HUB + '/api/collections/users/auth-with-password',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identity: email, password: senha }),
      timeout: 25,
    })
    if (auth.statusCode !== 200 || !auth.json || !auth.json.token) {
      return e.json(200, { ok: false, erro: 'autenticação no Hub falhou', status: auth.statusCode })
    }
    const tok = auth.json.token
    const H = { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }
    passos.push({ passo: 'credencial de serviço no Hub', ok: true })

    // ---- 2. dois clientes com CNJ REAL e diferente ----
    const vinc = $http.send({
      url:
        HUB +
        '/api/collections/processo_clientes/records?perPage=200&fields=processo_id,cliente_id',
      method: 'GET',
      headers: H,
      timeout: 25,
    })
    const vinculos = (vinc.json && vinc.json.items) || []
    // agrupa por cliente, fica com 2 clientes que tenham processo
    const porCliente = {}
    for (let i = 0; i < vinculos.length; i++) {
      const cid = String(vinculos[i].cliente_id || '')
      const pid = String(vinculos[i].processo_id || '')
      if (!cid || !pid) continue
      if (!porCliente[cid]) porCliente[cid] = []
      porCliente[cid].push(pid)
    }
    const clientes = Object.keys(porCliente)
    if (clientes.length < 2) {
      return e.json(200, { ok: false, erro: 'menos de 2 clientes com processo vinculado' })
    }
    const cA = clientes[0]
    const cB = clientes[1]

    function cnjDoPrimeiroProcesso(pids) {
      const filtro = pids
        .slice(0, 20)
        .map(function (p) {
          return 'id="' + p + '"'
        })
        .join(' || ')
      const r = $http.send({
        url:
          HUB +
          '/api/collections/processos/records?perPage=20&fields=numero_processo&filter=' +
          encodeURIComponent(filtro),
        method: 'GET',
        headers: H,
        timeout: 25,
      })
      const it = (r.json && r.json.items) || []
      for (let i = 0; i < it.length; i++) {
        const n = String(it[i].numero_processo || '')
        if (n) return n
      }
      return ''
    }

    const cnjA = cnjDoPrimeiroProcesso(porCliente[cA])
    const cnjB = cnjDoPrimeiroProcesso(porCliente[cB])
    if (!cnjA || !cnjB || cnjA === cnjB) {
      return e.json(200, {
        ok: false,
        erro: 'não consegui dois CNJs distintos',
        cnjA: cnjA,
        cnjB: cnjB,
      })
    }
    passos.push({
      passo: 'dois clientes com CNJ distinto',
      cliente_A: cA.slice(0, 6) + '…',
      cliente_B: cB.slice(0, 6) + '…',
      cnj_A: cnjA,
      cnj_B: cnjB,
    })

    // ---- 3. quatro consultas à rota do Painel, com a credencial de serviço ----
    function consultar(cnj, clienteId) {
      let url = PAINEL + '/backend/v1/painel/resumo/marli?cnj=' + encodeURIComponent(cnj)
      if (clienteId) url += '&cliente_id=' + encodeURIComponent(clienteId)
      const r = $http.send({
        url: url,
        method: 'GET',
        headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
        timeout: 30,
      })
      let motivo = ''
      if (r.json) motivo = String(r.json.erro || r.json.motivo || '')
      return { status: r.statusCode, motivo: motivo }
    }

    const t1 = consultar(cnjA, cA) // A pedindo o próprio
    const t2 = consultar(cnjB, cA) // A pedindo o do B  -> deve dar 403
    const t3 = consultar(cnjB, cB) // B pedindo o próprio
    const t4 = consultar(cnjA, cB) // B pedindo o do A  -> deve dar 403
    const t5 = consultar(cnjA, '') // sem cliente_id     -> deve dar 403
    const t6 = consultar(cnjA, 'naoexiste999') // cliente falso -> 403

    passos.push({
      passo: 'A pedindo o CNJ do A',
      status: t1.status,
      esperado: '200',
      motivo: t1.motivo,
    })
    passos.push({
      passo: 'A pedindo o CNJ do B',
      status: t2.status,
      esperado: '403',
      motivo: t2.motivo,
    })
    passos.push({
      passo: 'B pedindo o CNJ do B',
      status: t3.status,
      esperado: '200',
      motivo: t3.motivo,
    })
    passos.push({
      passo: 'B pedindo o CNJ do A',
      status: t4.status,
      esperado: '403',
      motivo: t4.motivo,
    })
    passos.push({ passo: 'sem cliente_id', status: t5.status, esperado: '403', motivo: t5.motivo })
    passos.push({
      passo: 'cliente inexistente',
      status: t6.status,
      esperado: '403',
      motivo: t6.motivo,
    })

    const ok =
      t1.status === 200 &&
      t2.status === 403 &&
      t3.status === 200 &&
      t4.status === 403 &&
      t5.status === 403 &&
      t6.status === 403

    return e.json(200, {
      ok: ok,
      veredito: ok ? 'ISOLAMENTO POR CLIENTE E CNJ CONFIRMADO' : 'FALHOU — ver passos',
      passos: passos,
    })
  } catch (err) {
    erro = String(err).slice(0, 400)
  }

  return e.json(200, { ok: false, erro: erro || 'erro inesperado', passos: passos })
})
