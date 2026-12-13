/// rota_dashboard.js
///
/// Painel do Caso (app 89339) — "O que pede atenção".
///
/// PADRÃO DOS OUTROS APPS: nada de segredo de serviço. A rota usa o MESMO token
/// do Hub que o usuário usou para entrar e lê o Hub com ele. `eventos` e as
/// coleções de processo/cliente aceitam qualquer usuário autenticado do Hub.
///
/// FONTES (todas no Hub, todas com o token do usuário):
///   eventos tipo=prazo.criado        → prazos (payload: data_vencimento_fatal,
///                                      data_nosso_prazo, status, executor_hub_id)
///   eventos tipo=audiencia.criada    → audiências (payload: data_hora, tipo,
///                                      modalidade, status, cliente)
///   eventos tipo=audiencia.remarcada → mesma informação, é preciso desempatar
///   processos / processo_clientes / clientes / adversos → nome das partes
///
/// ⚠ O QUE ESTE CAMINHO NÃO ENXERGA (declarado, não escondido):
///   - prazo já protocolado/cancelado aparece com o status do evento, não o
///     estado atual do app de prazos;
///   - publicação: o Hub só tem eventos de publicação que geraram prazo. As que
///     exigem providência e AINDA não geraram prazo não aparecem aqui — o
///     bloco fica vazio e a tela diz por quê.
///
/// REGRA JSVM: toda a lógica inline no callback.
routerAdd('GET', '/backend/v1/painel/dashboard', (e) => {
  if (!e.auth || !e.auth.id) return e.json(401, { erro: 'não autenticado' })
  const nivel = e.auth.getString('nivel') || ''
  if (!nivel) return e.json(403, { erro: 'usuário sem nível de acesso no Painel' })

  const HUB = (
    $secrets.get('PAINEL_HUB_URL') || 'https://hub-de-cadastros-1f843.shrd03-1.internal.goskip.dev'
  )
    .trim()
    .replace(/\/+$/, '')

  // o token do Hub do próprio usuário — vem no Authorization desta chamada
  // só quando o front manda; senão tentamos o token guardado no registro local?
  //
  // ⚠ NÃO: o PocketBase não guarda o token do Hub. Por isso o front manda o
  // token do Hub no header X-Hub-Token (ele o tem desde o login) — e só para
  // esta leitura. Sem ele a rota responde "fonte_sem_credencial" em vez de
  // fingir vazio.
  const hubToken = String(e.request.header.get('X-Hub-Token') || '')
    .replace(/^Bearer\s+/i, '')
    .trim()

  const N = (v) => String(v || '').replace(/[^0-9]/g, '')
  const hoje = new Date()
  const iso = (d) => d.toISOString().slice(0, 10)
  const emDias = (n) => iso(new Date(hoje.getTime() + n * 86400000))

  const erroFonte = {}
  const H = { Authorization: 'Bearer ' + hubToken, 'Content-Type': 'application/json' }

  if (!hubToken) {
    const msg = 'sem token do Hub nesta sessão — saia e entre de novo'
    return e.json(200, {
      ok: true,
      nivel: nivel,
      hoje: iso(hoje),
      prazos: [],
      audiencias: [],
      movimentacoes: [],
      totais: { prazos: 0, audiencias: 0, movimentacoes: 0 },
      erro_fonte: { prazos: msg, audiencias: msg, publicacoes: msg, hub: msg },
    })
  }

  // ---------------- processos e partes (Hub) ----------------
  const procPorCnj = {}
  const clientePorProc = {}
  try {
    const rp = $http.send({
      url: HUB + '/api/collections/processos/records?perPage=500&fields=id,numero_processo,status',
      method: 'GET',
      headers: H,
      timeout: 30,
    })
    if (rp.statusCode === 200 && rp.json) {
      for (const p of rp.json.items || []) procPorCnj[N(p.numero_processo)] = p
    } else if (rp.statusCode === 401 || rp.statusCode === 403) {
      erroFonte.hub = 'sessão do Hub expirou — saia e entre de novo'
    } else {
      erroFonte.hub = 'Hub respondeu ' + rp.statusCode
    }

    if (!erroFonte.hub) {
      const rc = $http.send({
        url:
          HUB +
          '/api/collections/processo_clientes/records?perPage=500&fields=processo_id,cliente_id',
        method: 'GET',
        headers: H,
        timeout: 30,
      })
      const links = rc.statusCode === 200 && rc.json ? rc.json.items || [] : []
      const rcl = $http.send({
        url: HUB + '/api/collections/clientes/records?perPage=500&fields=id,nome_completo',
        method: 'GET',
        headers: H,
        timeout: 30,
      })
      const nomes = {}
      if (rcl.statusCode === 200 && rcl.json) {
        for (const c of rcl.json.items || []) nomes[c.id] = c.nome_completo
      }
      for (const l of links) clientePorProc[l.processo_id] = nomes[l.cliente_id] || ''
    }
  } catch (err) {
    erroFonte.hub = 'falha ao ler o Hub: ' + String(err)
  }

  const parte = (cnj) => {
    const p = procPorCnj[N(cnj)]
    return p ? clientePorProc[p.id] || '' : ''
  }

  // ---------------- eventos: prazos e audiências ----------------
  const eventos = { prazos: [], audiencias: [] }
  try {
    // 250 eventos mais recentes de cada tipo — cobre a janela dos blocos
    const filtroPrazo = encodeURIComponent(
      'tipo = "prazo.criado" && payload.origem != "smoke-test"',
    )
    const filtroAud = encodeURIComponent(
      'tipo = "audiencia.criada" || tipo = "audiencia.remarcada"',
    )
    const r1 = $http.send({
      url:
        HUB +
        '/api/collections/eventos/records?perPage=250&sort=-created&fields=tipo,numero_cnj,payload,origem_registro_id&filter=' +
        filtroPrazo,
      method: 'GET',
      headers: H,
      timeout: 30,
    })
    if (r1.statusCode === 200 && r1.json) eventos.prazos = r1.json.items || []
    else if (r1.statusCode === 401 || r1.statusCode === 403)
      erroFonte.prazos = 'sessão do Hub expirou'
    else erroFonte.prazos = 'Hub respondeu ' + r1.statusCode

    const r2 = $http.send({
      url:
        HUB +
        '/api/collections/eventos/records?perPage=250&sort=-created&fields=tipo,numero_cnj,payload,origem_registro_id&filter=' +
        filtroAud,
      method: 'GET',
      headers: H,
      timeout: 30,
    })
    if (r2.statusCode === 200 && r2.json) eventos.audiencias = r2.json.items || []
    else if (r2.statusCode === 401 || r2.statusCode === 403)
      erroFonte.audiencias = 'sessão do Hub expirou'
    else erroFonte.audiencias = 'Hub respondeu ' + r2.statusCode
  } catch (err) {
    erroFonte.prazos = 'falha ao ler eventos: ' + String(err)
    erroFonte.audiencias = erroFonte.prazos
  }

  // prazo: um por registro de origem, vale o evento MAIS NOVO (já vem ordenado)
  const prazoVisto = {}
  const blocoPrazos = []
  for (const ev of eventos.prazos) {
    const id = String(ev.origem_registro_id || ev.id)
    if (prazoVisto[id]) continue
    prazoVisto[id] = true
    const p = ev.payload || {}
    const venc = String(p.data_vencimento_fatal || '').slice(0, 10)
    const st = String(p.status || '')
    if (!venc) continue
    // janela: últimos 7 e próximos 30 dias; fora os encerrados
    if (venc < emDias(-7) || venc > emDias(30)) continue
    if (st === 'Concluído' || st === 'Protocolado' || st === 'Cancelado') continue
    blocoPrazos.push({
      cnj: N(ev.numero_cnj),
      cnj_fmt: String(ev.numero_cnj || ''),
      parte: parte(ev.numero_cnj),
      quando: venc,
      motivo: 'Prazo · ' + (st || 'em aberto'),
      tipo: 'prazo',
      origem: id,
    })
  }
  blocoPrazos.sort((a, b) => String(a.quando).localeCompare(String(b.quando)))

  // audiência: vale o evento mais novo por registro; só as dos próximos 60 dias
  const audVisto = {}
  const blocoAud = []
  for (const ev of eventos.audiencias) {
    const id = String(ev.origem_registro_id || ev.id)
    if (audVisto[id]) continue
    audVisto[id] = true
    const a = ev.payload || {}
    const quando = String(a.data_hora || '')
      .slice(0, 16)
      .replace('T', ' ')
    if (!quando) continue
    const dia = quando.slice(0, 10)
    if (dia < emDias(-1) || dia > emDias(60)) continue
    blocoAud.push({
      cnj: N(ev.numero_cnj),
      cnj_fmt: String(ev.numero_cnj || ''),
      parte: a.cliente || parte(ev.numero_cnj),
      quando: quando,
      motivo:
        (a.tipo || 'Audiência') +
        (a.modalidade ? ' · ' + a.modalidade : '') +
        (a.status ? ' · ' + a.status : ''),
      tipo: 'audiencia',
      origem: id,
    })
  }
  blocoAud.sort((a, b) => String(a.quando).localeCompare(String(b.quando)))

  // publicação: o Hub não guarda as que exigem providência e ainda não geraram
  // prazo. Devolvemos vazio COM a explicação, nunca um zero mudo. Isso é
  // LIMITAÇÃO conhecida, não falha de leitura — vai em campo separado para a
  // tela não pintar alarme onde não há erro (alarme sempre ligado = alarme ignorado).
  const limitacao = {
    publicacoes:
      'pelo token do Hub só se vê publicação que já gerou prazo. As que exigem providência e ainda não geraram ficam na Central de Publicações',
  }

  return e.json(200, {
    ok: true,
    nivel: nivel,
    hoje: iso(hoje),
    prazos: blocoPrazos.slice(0, 40),
    audiencias: blocoAud.slice(0, 40),
    movimentacoes: [],
    totais: {
      prazos: blocoPrazos.length,
      audiencias: blocoAud.length,
      movimentacoes: 0,
    },
    erro_fonte: erroFonte,
    limitacao: limitacao,
  })
})
