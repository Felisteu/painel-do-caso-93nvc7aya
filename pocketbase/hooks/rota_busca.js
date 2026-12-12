/// rota_busca.js
///
/// Painel do Caso (app 89339). Fonte: Hub de Cadastros — só leitura.
///
/// A busca aceita CNJ com ou sem máscara, e nome do cliente OU do adverso,
/// independente do polo processual (pedido do documento, item 2).
///
/// REGRA JSVM: toda a lógica inline no callback.

routerAdd('GET', '/backend/v1/painel/busca', (e) => {
  if (!e.auth || !e.auth.id) return e.json(401, { erro: 'não autenticado' })
  if (!e.auth.getString('nivel')) return e.json(403, { erro: 'usuário sem nível de acesso' })

  const q = String(e.request.url.query().get('q') || '').trim()
  if (q.length < 3) return e.json(400, { erro: 'informe ao menos 3 caracteres' })

  const N = (v) => String(v || '').replace(/[^0-9]/g, '')
  const soDigitos = N(q)
  const termo = q
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, '')

  const HUB = 'https://hub-de-cadastros-1f843.shrd03-1.internal.goskip.dev'

  try {
    const tok = $secrets.get('PAINEL_SERVICE_TOKEN') || ''
    if (!tok)
      return e.json(200, {
        ok: false,
        ativos: [],
        arquivados: [],
        erro: 'credencial de leitura não configurada',
      })
    const H = { Authorization: 'Bearer ' + tok }

    const rp = $http.send({
      url:
        HUB +
        '/api/collections/processos/records?perPage=500&fields=id,numero_processo,status,vara,comarca,tribunal',
      method: 'GET',
      headers: H,
      timeout: 30,
    })
    if (!(rp.statusCode >= 200 && rp.statusCode < 300) || !rp.json) {
      return e.json(502, { erro: 'Hub respondeu ' + rp.statusCode })
    }

    const rc = $http.send({
      url: HUB + '/api/collections/clientes/records?perPage=500&fields=id,nome_completo',
      method: 'GET',
      headers: H,
      timeout: 30,
    })
    const clientes = {}
    if (rc.statusCode < 300 && rc.json) {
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
      url: HUB + '/api/collections/adversos/records?perPage=500&fields=id,nome_completo',
      method: 'GET',
      headers: H,
      timeout: 30,
    })
    const adversos = {}
    if (ra.statusCode < 300 && ra.json) {
      for (const a of ra.json.items || []) {
        adversos[a.id] = {
          nome: a.nome_completo || '',
          alvo: String(a.nome_completo || '')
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
    if (rpc.statusCode < 300 && rpc.json) {
      for (const l of rpc.json.items || []) cliDoProc[l.processo_id] = l.cliente_id
    }

    const rpa = $http.send({
      url:
        HUB +
        '/api/collections/processo_adversos/records?perPage=500&fields=processo_id,adverso_id',
      method: 'GET',
      headers: H,
      timeout: 30,
    })
    const advDoProc = {}
    if (rpa.statusCode < 300 && rpa.json) {
      for (const l of rpa.json.items || []) advDoProc[l.processo_id] = l.adverso_id
    }

    const ativos = []
    const arquivados = []
    for (const p of rp.json.items || []) {
      const cnj = p.numero_processo || ''
      const cli = clientes[cliDoProc[p.id]] || { nome: '', alvo: '' }
      const adv = adversos[advDoProc[p.id]] || { nome: '', alvo: '' }

      // CNJ casa por dígitos: "0000285-98..." e "0000285982022..." dão o mesmo
      const casaCnj = soDigitos.length >= 3 && N(cnj).indexOf(soDigitos) !== -1
      // Nome casa em cliente OU adverso, sem acento e sem caixa
      const casaNome =
        termo.length >= 3 && (cli.alvo.indexOf(termo) !== -1 || adv.alvo.indexOf(termo) !== -1)

      if (!casaCnj && !casaNome) continue

      const item = {
        cnj: cnj,
        cliente: cli.nome,
        adverso: adv.nome,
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
