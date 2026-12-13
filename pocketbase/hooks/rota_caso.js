/// rota_caso.js
///
/// Painel do Caso (app 89339) — a página do processo.
///
/// PADRÃO DOS OUTROS APPS: o front manda o token do Hub em `X-Hub-Token` e esta
/// rota lê o Hub com ele. Nenhum segredo de serviço. A identidade é a do
/// usuário; o que ele pode ver é o que o Hub permite a ele.
///
/// Fontes no Hub:
///   processos, processo_clientes, clientes, adversos → cadastro e telefone
///   eventos prazo.criado / audiencia.criada / audiencia.remarcada → prazos e audiências
/// Banco do Painel: resumo oficial, anotações, observações restritas.
///
/// REGRA JSVM: tudo inline no callback.
routerAdd('GET', '/backend/v1/painel/caso', (e) => {
  if (!e.auth || !e.auth.id) return e.json(401, { erro: 'não autenticado' })
  const nivel = e.auth.getString('nivel') || ''
  if (!nivel) return e.json(403, { erro: 'usuário sem nível de acesso' })

  const cnj = String(e.request.url.query().get('cnj') || '').replace(/[^0-9]/g, '')
  if (cnj.length !== 20) return e.json(400, { erro: 'CNJ inválido' })

  const fmt =
    cnj.slice(0, 7) +
    '-' +
    cnj.slice(7, 9) +
    '.' +
    cnj.slice(9, 13) +
    '.' +
    cnj.slice(13, 14) +
    '.' +
    cnj.slice(14, 16) +
    '.' +
    cnj.slice(16, 20)
  // o Hub guarda o CNJ formatado; o evento também. Consultamos as duas grafias.
  const filtroCnj = 'numero_processo = "' + fmt + '" || numero_processo = "' + cnj + '"'
  const filtroEv = 'numero_cnj = "' + fmt + '" || numero_cnj = "' + cnj + '"'

  const HUB = (
    $secrets.get('PAINEL_HUB_URL') || 'https://hub-de-cadastros-1f843.shrd03-1.internal.goskip.dev'
  )
    .trim()
    .replace(/\/+$/, '')

  const hubToken = String(e.request.header.get('X-Hub-Token') || '')
    .replace(/^Bearer\s+/i, '')
    .trim()

  const erroFonte = {}
  if (!hubToken) {
    erroFonte.hub = 'sem token do Hub nesta sessão — saia e entre de novo'
    erroFonte.prazos = erroFonte.hub
    erroFonte.audiencias = erroFonte.hub
    erroFonte.publicacoes = erroFonte.hub
    erroFonte.pecas = erroFonte.hub
  }
  const H = { Authorization: 'Bearer ' + hubToken, 'Content-Type': 'application/json' }

  // ---------------- processo, cliente, adverso ----------------
  let processo = null
  let cliente = null
  let adverso = null
  if (hubToken) {
    try {
      const r = $http.send({
        url:
          HUB +
          '/api/collections/processos/records?perPage=1&filter=' +
          encodeURIComponent(filtroCnj),
        method: 'GET',
        headers: H,
        timeout: 25,
      })
      if (r.statusCode === 200 && r.json) processo = (r.json.items || [])[0] || null
      else if (r.statusCode === 401 || r.statusCode === 403)
        erroFonte.hub = 'sessão do Hub expirou — saia e entre de novo'
      else erroFonte.hub = 'Hub respondeu ' + r.statusCode

      if (processo) {
        const rl = $http.send({
          url:
            HUB +
            '/api/collections/processo_clientes/records?perPage=5&fields=cliente_id,polo&filter=' +
            encodeURIComponent('processo_id = "' + processo.id + '"'),
          method: 'GET',
          headers: H,
          timeout: 20,
        })
        const link = rl.statusCode === 200 && rl.json ? (rl.json.items || [])[0] : null
        if (link) {
          const rc = $http.send({
            url: HUB + '/api/collections/clientes/records/' + link.cliente_id,
            method: 'GET',
            headers: H,
            timeout: 20,
          })
          if (rc.statusCode === 200 && rc.json) {
            cliente = {
              id: rc.json.id,
              nome: rc.json.nome_completo || '',
              telefone: rc.json.telefone || '',
              polo: link.polo || '',
            }
          }
        }
        const rad = $http.send({
          url:
            HUB +
            '/api/collections/processo_adversos/records?perPage=5&fields=adverso_id&filter=' +
            encodeURIComponent('processo_id = "' + processo.id + '"'),
          method: 'GET',
          headers: H,
          timeout: 20,
        })
        const la = rad.statusCode === 200 && rad.json ? (rad.json.items || [])[0] : null
        if (la) {
          const ra = $http.send({
            url: HUB + '/api/collections/adversos/records/' + la.adverso_id,
            method: 'GET',
            headers: H,
            timeout: 20,
          })
          if (ra.statusCode === 200 && ra.json) {
            adverso = { id: ra.json.id, nome: ra.json.nome_completo || ra.json.nome || '' }
          }
        }
      }
    } catch (err) {
      erroFonte.hub = 'falha ao ler o Hub: ' + String(err)
    }
  }

  // ---------------- prazos e audiências (eventos do Hub) ----------------
  const prazos = []
  const audiencias = []
  if (hubToken && !erroFonte.hub) {
    try {
      const rp = $http.send({
        url:
          HUB +
          '/api/collections/eventos/records?perPage=100&sort=-created&fields=tipo,payload,origem_registro_id,created&filter=' +
          encodeURIComponent('tipo = "prazo.criado" && (' + filtroEv + ')'),
        method: 'GET',
        headers: H,
        timeout: 25,
      })
      if (rp.statusCode === 200 && rp.json) {
        const visto = {}
        for (const ev of rp.json.items || []) {
          const id = String(ev.origem_registro_id || ev.id)
          if (visto[id]) continue
          visto[id] = true
          const p = ev.payload || {}
          prazos.push({
            id: id,
            descricao: p.tipo ? String(p.tipo) : 'Prazo',
            status: String(p.status || 'em aberto'),
            vencimento: String(p.data_vencimento_fatal || '').slice(0, 10),
            nosso_prazo: String(p.data_nosso_prazo || '').slice(0, 10),
            url: '',
          })
        }
      } else if (rp.statusCode === 401 || rp.statusCode === 403) {
        erroFonte.prazos = 'sessão do Hub expirou'
      } else erroFonte.prazos = 'Hub respondeu ' + rp.statusCode

      const ra = $http.send({
        url:
          HUB +
          '/api/collections/eventos/records?perPage=100&sort=-created&fields=tipo,payload,origem_registro_id,created&filter=' +
          encodeURIComponent(
            '(tipo = "audiencia.criada" || tipo = "audiencia.remarcada") && (' + filtroEv + ')',
          ),
        method: 'GET',
        headers: H,
        timeout: 25,
      })
      if (ra.statusCode === 200 && ra.json) {
        const visto = {}
        for (const ev of ra.json.items || []) {
          const id = String(ev.origem_registro_id || ev.id)
          if (visto[id]) continue
          visto[id] = true
          const a = ev.payload || {}
          audiencias.push({
            id: id,
            tipo: String(a.tipo || 'Audiência'),
            modalidade: String(a.modalidade || ''),
            data_hora: String(a.data_hora || '')
              .slice(0, 16)
              .replace('T', ' '),
            status: String(a.status || ''),
            link: '',
            endereco: '',
            ata: '',
            url: '',
          })
        }
      } else if (ra.statusCode === 401 || ra.statusCode === 403) {
        erroFonte.audiencias = 'sessão do Hub expirou'
      } else erroFonte.audiencias = 'Hub respondeu ' + ra.statusCode
    } catch (err) {
      erroFonte.prazos = 'falha ao ler eventos: ' + String(err)
      erroFonte.audiencias = erroFonte.prazos
    }
  }

  // publicação e peças não vêm pelo token do Hub: isso é LIMITAÇÃO conhecida, não
  // falha de leitura. Vai num campo separado para a tela não pintar alarme em todo
  // caso — alarme que aparece sempre treina a pessoa a ignorar o alarme.
  const limitacao = {}
  limitacao.publicacoes =
    'pelo token do Hub só se vê publicação que já gerou prazo. As demais ficam na Central de Publicações'
  limitacao.pecas = 'as peças vivem no Acervo e ainda não estão ligadas a este Painel'

  // ---------------- banco do Painel ----------------
  let resumo = null
  try {
    const recs = $app.findRecordsByFilter('painel_resumos', 'cnj = {:c}', '', 1, 0, { c: cnj })
    if (recs.length > 0) {
      const r = recs[0]
      resumo = {
        fase_caso: r.getString('fase_caso'),
        o_que_mudou: r.getString('o_que_mudou'),
        proxima_providencia: r.getString('proxima_providencia'),
        proxima_data: String(r.getString('proxima_data') || '').slice(0, 10),
        em_discussao: r.getString('em_discussao'),
        o_que_aconteceu: r.getString('o_que_aconteceu'),
        o_que_pendente: r.getString('o_que_pendente'),
        estado: r.getString('estado') || 'sem resumo',
        atualizado_em: String(r.getString('atualizado_em') || '')
          .slice(0, 16)
          .replace('T', ' '),
        atualizado_por: r.getString('atualizado_por'),
      }
    }
  } catch (err) {
    console.error('[painel/caso] resumo: ' + String(err))
  }

  const anotacoes = []
  try {
    const recs = $app.findRecordsByFilter('painel_anotacoes', 'cnj = {:c}', '-created', 200, 0, {
      c: cnj,
    })
    for (const a of recs) {
      anotacoes.push({
        id: a.id,
        tipo: a.getString('tipo'),
        texto: a.getString('texto'),
        autor: a.getString('autor_nome') || a.getString('autor_email'),
        criado: String(a.getString('created') || '')
          .slice(0, 16)
          .replace('T', ' '),
      })
    }
  } catch (err) {
    console.error('[painel/caso] anotacoes: ' + String(err))
  }

  // Restritas SÓ para Admin, e a lista nem é montada para os outros níveis.
  const restritas = []
  if (nivel === 'Admin') {
    try {
      const recs = $app.findRecordsByFilter('painel_restrito', 'cnj = {:c}', '-created', 100, 0, {
        c: cnj,
      })
      for (const r of recs) {
        restritas.push({
          id: r.id,
          texto: r.getString('texto'),
          autor: r.getString('autor_nome') || r.getString('autor_email'),
          criado: String(r.getString('created') || '')
            .slice(0, 16)
            .replace('T', ' '),
        })
      }
    } catch (err) {
      console.error('[painel/caso] restrito: ' + String(err))
    }
  }

  return e.json(200, {
    ok: true,
    nivel: nivel,
    cnj: cnj,
    cnj_formatado: fmt,
    erro_fonte: erroFonte,
    limitacao: limitacao,
    processo: processo
      ? {
          status: processo.status || '',
          fase: processo.fase_processual || '',
          vara: processo.vara || '',
          comarca: processo.comarca || '',
          tribunal: processo.tribunal || '',
          tipo_acao: processo.tipo_acao || '',
          valor_causa: processo.valor_causa || 0,
          distribuicao: String(processo.data_distribuicao || '').slice(0, 10),
        }
      : null,
    cliente: cliente,
    adverso: adverso,
    prazos: prazos,
    audiencias: audiencias,
    publicacoes: [],
    pecas: [],
    resumo: resumo,
    anotacoes: anotacoes,
    restritas: restritas,
  })
})
