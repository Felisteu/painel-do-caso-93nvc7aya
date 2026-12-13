/// rota_dashboard.js
///
/// Painel do Caso (app 89339) — "O que pede atenção".
///
/// Sem segredo de serviço: usa o token do Hub do próprio usuário, que o front
/// manda em `X-Hub-Token`. É o padrão dos outros apps do escritório.
///
/// FONTES (todas no Hub):
///   eventos prazo.criado        → prazo (payload: data_vencimento_fatal,
///                                  data_nosso_prazo, status)
///   eventos prazo.protocolado   → o prazo foi cumprido (fecha o registro)
///   eventos prazo.cancelado     → o prazo caiu (fecha o registro)
///   eventos audiencia.criada / audiencia.remarcada → audiência
///   processos, processo_clientes, clientes → nome da parte, casado por CNJ
///
/// ⚠ DEFEITO QUE ESTA VERSÃO CORRIGE (medido em 12/12): a versão anterior só
/// olhava `prazo.criado` e o `status` do payload. O `status` do payload de
/// criação é sempre "Não iniciado" — então prazo JÁ PROTOCOLADO voltava a
/// aparecer como pendente. Dos 47 prazos vencidos na janela, 35 tinham evento
/// de protocolado/cancelado. "Protocolado" não é status de criação: é um evento
/// separado, que precisa ser cruzado por `origem_registro_id`.
///
/// ⚠ JANELA: só os próximos 30 dias. Prazo com vencimento no passado NÃO entra
/// aqui — "o que pede atenção" é o que vem; o que passou sem baixa é assunto da
/// Gestão de Prazos, e misturar os dois enche a tela de passado.
///
/// ⚠ LIMITE CONHECIDO: o Hub não tem publicação que exija providência e ainda
/// não tenha gerado prazo. Vai em `limitacao` (não em `erro_fonte`), para a tela
/// não pintar alarme onde não há falha.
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
      tarefas: [],
      totais: { prazos: 0, audiencias: 0, tarefas: 0 },
      erro_fonte: { prazos: msg, audiencias: msg, hub: msg },
      erro_tarefas: msg,
    })
  }

  // ---------------- processos e partes ----------------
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

  // quem é o executor: o evento traz o ID do Hub, a tela precisa do nome
  const nomePorId = {}
  if (hubToken && !erroFonte.hub) {
    try {
      const rad = $http.send({
        url: HUB + '/api/collections/advogados/records?perPage=200&fields=id,nome_completo',
        method: 'GET',
        headers: H,
        timeout: 25,
      })
      if (rad.statusCode === 200 && rad.json) {
        for (const a of rad.json.items || [])
          nomePorId[a.id] = String(a.nome || a.nome_completo || '')
      }
      const rco = $http.send({
        url: HUB + '/api/collections/correspondentes/records?perPage=200&fields=id,nome_completo',
        method: 'GET',
        headers: H,
        timeout: 25,
      })
      if (rco.statusCode === 200 && rco.json) {
        for (const a of rco.json.items || [])
          nomePorId[a.id] = String(a.nome || a.nome_completo || '')
      }
    } catch (_) {}
  }

  // ---------------- PRAZOS: o MESMO conteúdo que vai para o Google Agenda ----------------
  // Pedido do André (13/12): "nesse card exatamente o que vai para o google".
  //
  // O card deixa de ser uma interpretação e passa a mostrar os campos que a
  // Gestão de Prazos monta em google_agenda_prazos.js:
  //   TÍTULO   = {3 primeiras letras do 1º nome do executor}-{tipo curto}-{cliente}
  //              e "OK-" na frente quando protocolado
  //   DIA      = data_vencimento_fatal
  //   DESCR.   = Processo / Cliente / Adverso / Tipo / Tribunal + Descrição e
  //              Observações quando existirem
  //
  // A lista vem da coleção `prazos` do próprio app (50473), pela ROTA dele
  // (`/backend/v1/prazos/agenda`), que repassa a permissão — o mesmo padrão que
  // o app usa para processos. Não se mexe na regra da coleção.
  //
  // Se a rota não existir/responder, cai no caminho antigo (eventos) e a tela
  // DIZ que caiu — não mistura os dois em silêncio.
  let prazosGoogle = []
  let fontePrazos = 'eventos'
  let erroPrazosGoogle = ''
  if (hubToken) {
    try {
      const rq = $http.send({
        url:
          'https://gestao-de-prazos-30a23.shrd03-1.internal.goskip.dev' +
          '/backend/v1/prazos/agenda?de=' +
          iso(hoje) +
          '&ate=' +
          emDias(30),
        method: 'GET',
        headers: { Authorization: 'Bearer ' + hubToken },
        timeout: 30,
      })
      if (rq.statusCode === 200 && rq.json && Array.isArray(rq.json.itens)) {
        prazosGoogle = rq.json.itens
        fontePrazos = 'prazos'
      } else if (rq.statusCode === 404) {
        erroPrazosGoogle = 'a rota de agenda da Gestão de Prazos ainda não existe'
      } else if (rq.statusCode === 401 || rq.statusCode === 403) {
        erroPrazosGoogle = 'sua sessão no Hub expirou'
      } else {
        erroPrazosGoogle = 'Gestão de Prazos respondeu ' + rq.statusCode
      }
    } catch (err) {
      erroPrazosGoogle = 'falha ao ler a Gestão de Prazos: ' + String(err)
    }
  }

  // ---------------- eventos ----------------
  // lê 800 eventos recentes: cobre os prazos da janela + os fechamentos deles
  const evPrazos = []
  const evFechados = []
  const evAudiencias = []
  try {
    const campos = 'fields=tipo,numero_cnj,payload,origem_registro_id,created'

    const r1 = $http.send({
      url:
        HUB +
        '/api/collections/eventos/records?perPage=500&sort=-created&' +
        campos +
        '&filter=' +
        encodeURIComponent('tipo = "prazo.criado"'),
      method: 'GET',
      headers: H,
      timeout: 30,
    })
    if (r1.statusCode === 200 && r1.json) evPrazos.push(...(r1.json.items || []))
    else if (r1.statusCode === 401 || r1.statusCode === 403)
      erroFonte.prazos = 'sessão do Hub expirou'
    else erroFonte.prazos = 'Hub respondeu ' + r1.statusCode

    const r1b = $http.send({
      url:
        HUB +
        '/api/collections/eventos/records?perPage=500&sort=-created&' +
        campos +
        '&filter=' +
        encodeURIComponent('tipo = "prazo.protocolado" || tipo = "prazo.cancelado"'),
      method: 'GET',
      headers: H,
      timeout: 30,
    })
    if (r1b.statusCode === 200 && r1b.json) evFechados.push(...(r1b.json.items || []))
    else if (!erroFonte.prazos) erroFonte.prazos = 'Hub respondeu ' + r1b.statusCode

    const r2 = $http.send({
      url:
        HUB +
        '/api/collections/eventos/records?perPage=400&sort=-created&' +
        campos +
        '&filter=' +
        encodeURIComponent('tipo = "audiencia.criada" || tipo = "audiencia.remarcada"'),
      method: 'GET',
      headers: H,
      timeout: 30,
    })
    if (r2.statusCode === 200 && r2.json) evAudiencias.push(...(r2.json.items || []))
    else if (r2.statusCode === 401 || r2.statusCode === 403)
      erroFonte.audiencias = 'sessão do Hub expirou'
    else erroFonte.audiencias = 'Hub respondeu ' + r2.statusCode
  } catch (err) {
    if (!erroFonte.prazos) erroFonte.prazos = 'falha ao ler eventos: ' + String(err)
    if (!erroFonte.audiencias) erroFonte.audiencias = 'falha ao ler eventos: ' + String(err)
  }

  // prazo FECHADO: qualquer protocolado/cancelado encerra aquele registro
  const fechado = {}
  for (const ev of evFechados) {
    const id = String(ev.origem_registro_id || '')
    if (id) fechado[id] = ev.tipo === 'prazo.cancelado' ? 'Cancelado' : 'Protocolado'
  }

  // ===== prazos: quando a rota da Gestão de Prazos responde, vale ela =====
  // ela já devolve exatamente os campos do Google (titulo, dia, descricao).
  const prazoVisto = {}
  const blocoPrazos = []
  if (fontePrazos === 'prazos') {
    for (const p of prazosGoogle) {
      if (!p || !p.dia) continue
      blocoPrazos.push({
        cnj: N(p.cnj),
        cnj_fmt: String(p.cnj || ''),
        parte: String(p.cliente || '') || parte(p.cnj),
        quando: String(p.dia).slice(0, 10),
        motivo: String(p.titulo || ''),
        descricao: String(p.descricao || ''),
        executor: String(p.executor || ''),
        executor_id: String(p.executor_id || ''),
        tipo: 'prazo',
        origem: String(p.id || ''),
      })
    }
  } else
    for (const ev of evPrazos) {
      const id = String(ev.origem_registro_id || ev.id)
      if (prazoVisto[id]) continue // o mais recente vale
      prazoVisto[id] = true

      const p = ev.payload || {}
      const venc = String(p.data_vencimento_fatal || '').slice(0, 10)
      const execId = String(p.executor_hub_id || '')
      if (!venc) continue
      // só o que ainda vai vencer: hoje até +30 dias
      if (venc < iso(hoje) || venc > emDias(30)) continue
      // já cumprido ou cancelado (por evento, não pelo status da criação)
      if (fechado[id]) continue
      // e também pelo status de criação, que às vezes vem certo
      const st = String(p.status || '')
      if (st === 'Concluído' || st === 'Protocolado' || st === 'Cancelado') continue

      blocoPrazos.push({
        cnj: N(ev.numero_cnj),
        cnj_fmt: String(ev.numero_cnj || ''),
        parte: parte(ev.numero_cnj),
        quando: venc,
        motivo: 'Prazo fatal · ' + (st || 'em aberto'),
        executor: nomePorId[execId] || (execId ? 'executor' : 'sem executor'),
        executor_id: execId,
        tipo: 'prazo',
        origem: id,
      })
    }
  blocoPrazos.sort((a, b) => String(a.quando).localeCompare(String(b.quando)))

  // ---------------- audiências: de hoje a +60 dias ----------------
  const audVisto = {}
  const blocoAud = []
  for (const ev of evAudiencias) {
    const id = String(ev.origem_registro_id || ev.id)
    if (audVisto[id]) continue
    audVisto[id] = true

    const a = ev.payload || {}
    const quando = String(a.data_hora || '')
      .slice(0, 16)
      .replace('T', ' ')
    if (!quando) continue
    const dia = quando.slice(0, 10)
    if (dia < iso(hoje) || dia > emDias(60)) continue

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

  // ---------------- TAREFAS EM ABERTO (Hub) ----------------
  // Fontes: as MESMAS tarefas que o Portal do Advogado e o da Assistente usam.
  // Não é coleção nova nem cópia: é a rota /backend/v1/tarefas do Hub, com o
  // token do próprio usuário, que já aplica a regra de lá — sócio/admin vê
  // `caixa=todas`; os demais veem as suas. Nenhuma mudança no Hub foi feita.
  //
  // O bloco antigo ("Movimentações que pedem atenção") saiu: ele prometia
  // publicação sem prazo, que o token do Hub não alcança.
  const tarefas = []
  let erroTarefas = ''
  if (hubToken) {
    try {
      const rt = $http.send({
        url: HUB + '/backend/v1/tarefas?caixa=todas',
        method: 'GET',
        headers: H,
        timeout: 25,
      })
      if (rt.statusCode === 200 && rt.json && rt.json.ok) {
        for (const t of rt.json.itens || []) {
          const st = String(t.status || '')
          if (st === 'Feita' || st === 'Cancelada' || st === 'Concluída') continue
          tarefas.push({
            id: t.id,
            titulo: String(t.titulo || ''),
            cnj: N(t.cnj),
            cnj_fmt: String(t.cnj || ''),
            parte: parte(t.cnj),
            responsavel: String(t.responsavel_nome || t.responsavel_email || ''),
            quando: String(t.data_alvo || '').slice(0, 10),
            origem: String(t.origem || ''),
            observacao: String(t.observacao || ''),
            atrasada:
              String(t.data_alvo || '').slice(0, 10) !== '' &&
              String(t.data_alvo).slice(0, 10) < iso(hoje),
          })
        }
        // vencida primeiro, depois por data
        tarefas.sort((a, b) => {
          const da = a.quando || '9999-99-99'
          const db = b.quando || '9999-99-99'
          return String(da).localeCompare(String(db))
        })
      } else if (rt.statusCode === 401 || rt.statusCode === 403) {
        erroTarefas = 'sessão do Hub expirou — saia e entre de novo'
      } else if (rt.json && rt.json.error) {
        erroTarefas = String(rt.json.error)
      } else {
        erroTarefas = 'Hub respondeu ' + rt.statusCode
      }
    } catch (err) {
      erroTarefas = 'falha ao ler tarefas: ' + String(err)
    }
  } else {
    erroTarefas = 'sem token do Hub nesta sessão — saia e entre de novo'
  }

  return e.json(200, {
    ok: true,
    nivel: nivel,
    hoje: iso(hoje),
    // ⚠ o total é o da JANELA, não o da lista cortada. Antes o cartão
    // dizia "40" com 43 prazos na janela — número que mente sobre o que existe.
    prazos: blocoPrazos.slice(0, 200),
    audiencias: blocoAud.slice(0, 200),
    tarefas: tarefas.slice(0, 200),
    totais: {
      prazos: blocoPrazos.length,
      audiencias: blocoAud.length,
      tarefas: tarefas.length,
    },
    erro_fonte: erroFonte,
    erro_tarefas: erroTarefas,
    fonte_prazos: fontePrazos,
    erro_prazos: erroPrazosGoogle,
  })
})
