/// rota_busca.js
///
/// Painel do Caso (app 89339) — busca de processos.
///
/// Token do Hub do usuário (`X-Hub-Token`). Sem segredo próprio.
///
/// ⚠ ADVERSO — DEFEITO CORRIGIDO EM 13/12: a busca lia `processos.adverso_id`,
/// que só existe em 43 dos 345 processos. O adverso de verdade está na tabela
/// de vínculo `processo_adversos` (336 de 345 têm). Por isso buscar por nome de
/// adverso devolvia zero. Agora lê o vínculo, e o campo antigo é só o plano B.
///
/// O resultado mostra o adverso com o polo: "FULANO (Reclamado)".
///
/// REGRA JSVM: toda a lógica inline no callback.
routerAdd('GET', '/backend/v1/painel/busca', (e) => {
  if (!e.auth || !e.auth.id) return e.json(401, { erro: 'não autenticado' })
  if (!e.auth.getString('nivel')) return e.json(403, { erro: 'usuário sem nível de acesso' })

  const q = String(e.request.url.query().get('q') || '').trim()
  if (q.length < 3) return e.json(400, { erro: 'informe ao menos 3 caracteres' })

  const HUB = (
    $secrets.get('PAINEL_HUB_URL') || 'https://hub-de-cadastros-1f843.shrd03-1.internal.goskip.dev'
  )
    .trim()
    .replace(/\/+$/, '')

  const hubToken = String(e.request.header.get('X-Hub-Token') || '')
    .replace(/^Bearer\s+/i, '')
    .trim()
  if (!hubToken) {
    return e.json(200, {
      ok: false,
      termo: q,
      ativos: [],
      arquivados: [],
      totais: { ativos: 0, arquivados: 0 },
      erro: 'sem token do Hub nesta sessão — saia e entre de novo',
    })
  }

  const N = (v) => String(v || '').replace(/[^0-9]/g, '')
  const soDigitos = N(q)
  const termo = q
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, '')

  const H = { Authorization: 'Bearer ' + hubToken, 'Content-Type': 'application/json' }

  try {
    const rp = $http.send({
      url:
        HUB +
        '/api/collections/processos/records?perPage=500&fields=id,numero_processo,status,vara,comarca,tribunal,tipo_acao,adverso_id,adverso_polo',
      method: 'GET',
      headers: H,
      timeout: 30,
    })
    if (rp.statusCode === 401 || rp.statusCode === 403) {
      return e.json(200, {
        ok: false,
        termo: q,
        ativos: [],
        arquivados: [],
        totais: { ativos: 0, arquivados: 0 },
        erro: 'sessão do Hub expirou — saia e entre de novo',
      })
    }
    if (rp.statusCode !== 200 || !rp.json) {
      return e.json(502, { erro: 'Hub respondeu ' + rp.statusCode })
    }

    const rc = $http.send({
      url: HUB + '/api/collections/clientes/records?perPage=500&fields=id,nome_completo',
      method: 'GET',
      headers: H,
      timeout: 30,
    })
    const clientes = {}
    if (rc.statusCode === 200 && rc.json) {
      for (const c of rc.json.items || []) {
        clientes[c.id] = {
          nome: c.nome_completo || '',
          alvo: String(c.nome_completo || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, ''),
        }
      }
    }

    const ra = $http.send({
      url: HUB + '/api/collections/adversos/records?perPage=500&fields=id,nome',
      method: 'GET',
      headers: H,
      timeout: 30,
    })
    const adversos = {}
    if (ra.statusCode === 200 && ra.json) {
      for (const a of ra.json.items || []) {
        adversos[a.id] = {
          nome: String(a.nome || a.nome_completo || ''),
          alvo: String(a.nome || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, ''),
        }
      }
    }

    const rpc = $http.send({
      url:
        HUB +
        '/api/collections/processo_clientes/records?perPage=500&fields=processo_id,cliente_id',
      method: 'GET',
      headers: H,
      timeout: 30,
    })
    const cliDoProc = {}
    if (rpc.statusCode === 200 && rpc.json) {
      for (const l of rpc.json.items || []) cliDoProc[l.processo_id] = l.cliente_id
    }

    // ⚠ a tabela de vínculo é a fonte do adverso (campo antigo é plano B)
    const rpa = $http.send({
      url:
        HUB +
        '/api/collections/processo_adversos/records?perPage=500&fields=processo_id,adverso_id,polo',
      method: 'GET',
      headers: H,
      timeout: 30,
    })
    const advsDoProc = {}
    if (rpa.statusCode === 200 && rpa.json) {
      for (const l of rpa.json.items || []) {
        if (!advsDoProc[l.processo_id]) advsDoProc[l.processo_id] = []
        advsDoProc[l.processo_id].push({ id: l.adverso_id, polo: String(l.polo || '') })
      }
    }

    const ativos = []
    const arquivados = []
    for (const p of rp.json.items || []) {
      const cnj = p.numero_processo || ''
      const cli = clientes[cliDoProc[p.id]] || { nome: '', alvo: '' }

      // adversos: vínculo primeiro; sem vínculo, o campo antigo
      let listaAdv = advsDoProc[p.id] || []
      if (listaAdv.length === 0 && p.adverso_id) {
        listaAdv = [{ id: p.adverso_id, polo: String(p.adverso_polo || '') }]
      }
      const nomesAdv = []
      let casaAdv = false
      for (const a of listaAdv) {
        const dado = adversos[a.id]
        if (!dado) continue
        nomesAdv.push(dado.nome + (a.polo ? ' (' + a.polo + ')' : ''))
        if (termo.length >= 3 && dado.alvo.indexOf(termo) !== -1) casaAdv = true
      }

      const casaCnj = soDigitos.length >= 3 && N(cnj).indexOf(soDigitos) !== -1
      const casaCliente = termo.length >= 3 && cli.alvo.indexOf(termo) !== -1
      if (!casaCnj && !casaCliente && !casaAdv) continue

      const item = {
        cnj: cnj,
        tipo_acao: p.tipo_acao || '',
        cliente: cli.nome,
        adverso: nomesAdv.join(', '),
        vara: (p.vara || '') + (p.comarca ? ' · ' + p.comarca : ''),
        tribunal: p.tribunal || '',
        status: p.status || '',
      }
      if ((p.status || '') === 'Arquivado') arquivados.push(item)
      else ativos.push(item)
    }

    return e.json(200, {
      ok: true,
      termo: q,
      ativos: ativos.slice(0, 50),
      arquivados: arquivados.slice(0, 50),
      totais: { ativos: ativos.length, arquivados: arquivados.length },
    })
  } catch (err) {
    console.error('[painel/busca] falhou: ' + String(err))
    return e.json(500, { erro: 'falha na busca', detalhe: String(err) })
  }
})
