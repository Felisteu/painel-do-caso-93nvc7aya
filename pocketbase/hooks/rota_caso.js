/// rota_caso.js
///
/// Painel do Caso (app 89339) — a página do processo.
///
/// Sem segredo próprio: usa o token do Hub do usuário (`X-Hub-Token`).
///
/// ⚠ ADVERSO — DEFEITO CORRIGIDO EM 13/12: eu lia `processos.adverso_id`, um
/// campo antigo que só está preenchido em 43 dos 345 processos. O adverso de
/// verdade vive na tabela de vínculo `processo_adversos` (336 dos 345 processos
/// têm vínculo lá). O usuário do Hub já fazia certo — re-resolve por CNJ quando
/// o `processo_id` é fantasma. Aqui: vínculo primeiro, campo antigo como
/// segunda tentativa. Também nomeia o polo: "FULANO (Reclamado)".
///
/// ⚠ PRAZOS: só o prazo FATAL. `data_nosso_prazo` (prazo interno) não entra em
/// nenhuma conta nem aparece como "o prazo" — decisão do André 13/12.
///
/// O executor vem em `executor_hub_id` (ID do Hub) e é traduzido para nome aqui;
/// sem essa tradução a tela mostraria um código de 15 letras.
///
/// REGRA JSVM: toda a lógica inline no callback.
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
    const m = 'sem token do Hub nesta sessão — saia e entre de novo'
    erroFonte.hub = m
    erroFonte.prazos = m
    erroFonte.audiencias = m
    erroFonte.adverso = m
  }
  const H = { Authorization: 'Bearer ' + hubToken, 'Content-Type': 'application/json' }
  const N = (v) => String(v || '').replace(/[^0-9]/g, '')

  // ---------------- processo, cliente ----------------
  let processo = null
  let cliente = null
  if (hubToken) {
    try {
      const r = $http.send({
        url:
          HUB +
          '/api/collections/processos/records?perPage=1&fields=id,numero_processo,status,fase_processual,vara,comarca,tribunal,tipo_acao,nome_classe,valor_causa,data_distribuicao,adverso_id,adverso_polo&filter=' +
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
      }
    } catch (err) {
      erroFonte.hub = 'falha ao ler o Hub: ' + String(err)
    }
  }

  // ---------------- ADVERSO: vínculo primeiro, campo antigo depois ----------------
  const adversos = []
  if (hubToken && processo) {
    try {
      let achouPeloVinculo = false
      const rv = $http.send({
        url:
          HUB +
          '/api/collections/processo_adversos/records?perPage=20&fields=adverso_id,polo&filter=' +
          encodeURIComponent('processo_id = "' + processo.id + '"'),
        method: 'GET',
        headers: H,
        timeout: 20,
      })
      if (rv.statusCode === 200 && rv.json) {
        for (const j of rv.json.items || []) {
          if (!j.adverso_id) continue
          achouPeloVinculo = true
          const ra = $http.send({
            url: HUB + '/api/collections/adversos/records/' + j.adverso_id,
            method: 'GET',
            headers: H,
            timeout: 20,
          })
          if (ra.statusCode === 200 && ra.json) {
            adversos.push({
              id: ra.json.id,
              nome: String(ra.json.nome || ra.json.nome_completo || ''),
              polo: String(j.polo || ''),
              telefone: String(ra.json.telefone || ''),
            })
          }
        }
      } else if (rv.statusCode === 401 || rv.statusCode === 403) {
        erroFonte.adverso = 'sessão do Hub expirou'
      }

      // segunda tentativa: campo antigo do processo
      if (!achouPeloVinculo && processo.adverso_id) {
        const ra = $http.send({
          url: HUB + '/api/collections/adversos/records/' + processo.adverso_id,
          method: 'GET',
          headers: H,
          timeout: 20,
        })
        if (ra.statusCode === 200 && ra.json) {
          adversos.push({
            id: ra.json.id,
            nome: String(ra.json.nome || ra.json.nome_completo || ''),
            polo: String(processo.adverso_polo || ''),
            telefone: String(ra.json.telefone || ''),
          })
        }
      }
    } catch (err) {
      if (!erroFonte.adverso) erroFonte.adverso = 'falha ao ler o adverso: ' + String(err)
    }
  }

  const adverso = adversos.length > 0 ? adversos[0] : null
  const adversoTexto = adversos.map((a) => a.nome + (a.polo ? ' (' + a.polo + ')' : '')).join(', ')

  // ---------------- nomes de executor ----------------
  const nomePorId = {}
  if (hubToken) {
    try {
      const ra = $http.send({
        url: HUB + '/api/collections/advogados/records?perPage=200&fields=id,nome_completo',
        method: 'GET',
        headers: H,
        timeout: 20,
      })
      if (ra.statusCode === 200 && ra.json) {
        for (const a of ra.json.items || []) {
          nomePorId[a.id] = String(a.nome || a.nome_completo || '')
        }
      }
      // os que não são advogado (ex.: correspondente) também têm nome no Hub
      const ra2 = $http.send({
        url: HUB + '/api/collections/correspondentes/records?perPage=200&fields=id,nome_completo',
        method: 'GET',
        headers: H,
        timeout: 20,
      })
      if (ra2.statusCode === 200 && ra2.json) {
        for (const a of ra2.json.items || []) {
          nomePorId[a.id] = String(a.nome || a.nome_completo || '')
        }
      }
    } catch (_) {}
  }

  // ---------------- prazos e audiências (eventos do Hub) ----------------
  const eventos = { criados: [], protocolados: [], cancelados: [], audiencias: [] }
  if (hubToken && !erroFonte.hub) {
    try {
      const campos = 'fields=tipo,payload,origem_registro_id,created'
      const r1 = $http.send({
        url:
          HUB +
          '/api/collections/eventos/records?perPage=200&sort=-created&' +
          campos +
          '&filter=' +
          encodeURIComponent('tipo = "prazo.criado" && (' + filtroEv + ')'),
        method: 'GET',
        headers: H,
        timeout: 25,
      })
      if (r1.statusCode === 200 && r1.json) eventos.criados = r1.json.items || []
      else if (r1.statusCode === 401 || r1.statusCode === 403)
        erroFonte.prazos = 'sessão do Hub expirou'
      else erroFonte.prazos = 'Hub respondeu ' + r1.statusCode

      const r1b = $http.send({
        url:
          HUB +
          '/api/collections/eventos/records?perPage=200&sort=-created&' +
          campos +
          '&filter=' +
          encodeURIComponent(
            '(tipo = "prazo.protocolado" || tipo = "prazo.cancelado") && (' + filtroEv + ')',
          ),
        method: 'GET',
        headers: H,
        timeout: 25,
      })
      if (r1b.statusCode === 200 && r1b.json) {
        for (const ev of r1b.json.items || []) {
          if (ev.tipo === 'prazo.cancelado') eventos.cancelados.push(ev)
          else eventos.protocolados.push(ev)
        }
      }

      const r2 = $http.send({
        url:
          HUB +
          '/api/collections/eventos/records?perPage=200&sort=-created&' +
          campos +
          '&filter=' +
          encodeURIComponent(
            '(tipo = "audiencia.criada" || tipo = "audiencia.remarcada") && (' + filtroEv + ')',
          ),
        method: 'GET',
        headers: H,
        timeout: 25,
      })
      if (r2.statusCode === 200 && r2.json) eventos.audiencias = r2.json.items || []
      else if (r2.statusCode === 401 || r2.statusCode === 403)
        erroFonte.audiencias = 'sessão do Hub expirou'
    } catch (err) {
      if (!erroFonte.prazos) erroFonte.prazos = 'falha ao ler eventos: ' + String(err)
    }
  }

  // protocolo por registro de prazo (o que foi protocolado, quando)
  const protocolo = {}
  for (const ev of eventos.protocolados) {
    const id = String(ev.origem_registro_id || '')
    if (!id || protocolo[id]) continue
    const p = ev.payload || {}
    protocolo[id] = {
      em: String(p.protocolado_em || ev.created || '')
        .slice(0, 16)
        .replace('T', ' '),
      numero: String(p.numero_protocolo || ''),
      executor_id: String(p.executor_hub_id || ''),
    }
  }
  const cancelado = {}
  for (const ev of eventos.cancelados) {
    const id = String(ev.origem_registro_id || '')
    if (id) cancelado[id] = true
  }

  // ⚠ FONTE DOS PRAZOS: a COLEÇÃO `prazos` da Gestão de Prazos, não os eventos.
  // Motivo medido em 13/12: o evento `prazo.criado` é a FOTO do momento da
  // criação e NUNCA é atualizado quando o prazo é remarcado (0010724-17:
  // evento diz 24/11, a coleção tem 18/02). E há 191 eventos órfãos — registro
  // que não existe mais na coleção —, 69 deles depois de 20/11, período do uso
  // real. Ler evento mostrava prazo que não existe e escondia a data certa.
  // Os eventos continuam sendo lidos só pelo que eles sabem de verdade: QUEM
  // protocolou (o registro guarda data e número, não o autor).
  const prazosGoogleCaso = []
  let fontePrazosCaso = 'eventos'
  let erroPrazosCaso = ''
  if (hubToken) {
    try {
      const rga = $http.send({
        url:
          'https://gestao-de-prazos-30a23.shrd03-1.internal.goskip.dev' +
          '/backend/v1/prazos/agenda?todas=1&cnj=' +
          encodeURIComponent(cnj),
        method: 'GET',
        headers: { Authorization: 'Bearer ' + hubToken },
        timeout: 40,
      })
      if (rga.statusCode === 200 && rga.json && Array.isArray(rga.json.itens)) {
        for (const it of rga.json.itens) prazosGoogleCaso.push(it)
        fontePrazosCaso = 'prazos'
      } else if (rga.statusCode === 404) {
        erroPrazosCaso = 'a rota de agenda da Gestão de Prazos ainda não existe'
      } else {
        erroPrazosCaso = 'Gestão de Prazos respondeu ' + rga.statusCode
      }
    } catch (err) {
      erroPrazosCaso = 'falha ao ler a Gestão de Prazos: ' + String(err)
    }
  }

  // A coleção é a verdade quando ela responde.
  const prazos = []
  if (fontePrazosCaso === 'prazos') {
    for (const it of prazosGoogleCaso) {
      prazos.push({
        id: it.id,
        tipo: '', // o nome do tipo já vai no titulo (igual ao Google)
        origem: '',
        fatal: it.dia,
        executor_id: it.executor_id,
        executor: it.executor || 'sem executor',
        status: it.status || 'Não iniciado',
        protocolado_em: it.protocolado_em || '',
        protocolo_numero: it.numero_protocolo || '',
        // QUEM protocolou só o evento sabe (o registro guarda data e número).
        protocolado_por: protocolo[it.id] ? nomePorId[protocolo[it.id].executor_id] || '' : '',
        titulo: it.titulo || '',
        descricao: it.descricao || '',
      })
    }
  } else {
    const visto = {}
    for (const ev of eventos.criados) {
      const id = String(ev.origem_registro_id || ev.id)
      if (visto[id]) continue
      visto[id] = true
      const p = ev.payload || {}
      const fatal = String(p.data_vencimento_fatal || '').slice(0, 10)
      const execId = String(p.executor_hub_id || '')
      const prot = protocolo[id]
      prazos.push({
        id: id,
        // ⚠ "tipo" do payload vem vazio em muitos prazos; o nome do tipo vive no
        // app de prazos. Aqui vai vazio e a tela mostra "Prazo" — não inventar.
        tipo: String(p.tipo || ''),
        origem: String(p.origem || ''),
        // PRAZO FATAL é a única data que conta
        fatal: fatal,
        executor_id: execId,
        executor: nomePorId[execId] || (execId ? 'executor não identificado' : 'sem executor'),
        status: cancelado[id]
          ? 'Cancelado'
          : prot
            ? 'Protocolado'
            : String(p.status || 'Não iniciado'),
        protocolado_em: prot ? prot.em : '',
        protocolo_numero: prot ? prot.numero : '',
        protocolado_por: prot ? nomePorId[prot.executor_id] || '' : '',
      })
    }
  } // fim do caminho antigo (eventos)
  // mais recente primeiro, pelo prazo fatal
  prazos.sort((a, b) => String(b.fatal).localeCompare(String(a.fatal)))

  const audiencias = []
  const audVisto = {}
  for (const ev of eventos.audiencias) {
    const id = String(ev.origem_registro_id || ev.id)
    if (audVisto[id]) continue
    audVisto[id] = true
    const a = ev.payload || {}
    const execId = String(a.executor_hub_id || '')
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
      executor: nomePorId[execId] || '',
    })
  }
  audiencias.sort((a, b) => String(b.data_hora).localeCompare(String(a.data_hora)))

  // ---------------- preparação da audiência (régua da assistente) --------
  // Pedido do André (13/12): a preparação da audiência é da ESTHER, na coluna
  // do meio do Portal da Assistente — "não entraria como se fosse prazo".
  // Aqui é só LEITURA, o mesmo que ela já vê lá: nada é marcado daqui e nada
  // duplica no portal dela (caminho A, escolhido por ele).
  // A fonte é o Portal da Assistente (61022), que consome a régua da própria
  // audiência na Gestão de Audiências (54265) — dona do dado.
  let preparacao = []
  let erroPreparacao = ''
  let fontePreparacao = ''
  if (hubToken) {
    try {
      const portaUrl = 'https://portal-da-assistente-juridica-cr-632cd.shrd03-1.internal.goskip.dev'
      const rp = $http.send({
        url: portaUrl + '/backend/v1/regua/tarefas',
        method: 'GET',
        headers: { Authorization: 'Bearer ' + hubToken },
        timeout: 30,
      })
      if (rp.statusCode === 200 && rp.json && Array.isArray(rp.json.itens)) {
        const alvo = N(cnj)
        for (const it of rp.json.itens) {
          const a = it.audiencia || {}
          if (N(a.numero_cnj) !== alvo) continue
          preparacao.push({
            audiencia_id: String(it.audiencia_id || ''),
            tarefa: String(it.tarefa || ''),
            data: String(it.data || '').slice(0, 10),
            dias: typeof it.dias === 'number' ? it.dias : Number(it.dias || 0),
            data_audiencia: String(a.data_hora || '').slice(0, 10),
            tipo_audiencia: String(a.tipo || ''),
          })
        }
        preparacao.sort((x, y) => String(x.data).localeCompare(String(y.data)))
        fontePreparacao = 'regua'
      } else if (rp.statusCode === 401 || rp.statusCode === 403) {
        erroPreparacao = 'sua sessão no Hub expirou'
      } else {
        erroPreparacao = 'Portal da Assistente respondeu ' + rp.statusCode
      }
    } catch (err) {
      erroPreparacao = 'falha ao ler a régua: ' + String(err)
    }
  }

  // ⚠ LIMITAÇÃO CONHECIDA ≠ FALHA: publicação sem prazo e peças não ligadas
  // são limites do desenho, não erro de leitura. Vão em `limitacao` para a tela
  // não pintar alarme em todo caso (alarme permanente ninguém lê).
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

  // restritas só para Admin, e a lista nem é montada para os outros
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
          // o PJe grava o tipo em CÓDIGO (ATOrd, CumPrSe, ATSum). O nome
          // legível está em `nome_classe` em parte dos registros. Usa o nome;
          // se não houver, mostra o código — nunca inventar o nome.
          tipo_acao: processo.nome_classe || processo.tipo_acao || '',
          tipo_acao_codigo: processo.tipo_acao || '',
          valor_causa: processo.valor_causa || 0,
          distribuicao: String(processo.data_distribuicao || '').slice(0, 10),
        }
      : null,
    cliente: cliente,
    adverso: adverso,
    adversos: adversos,
    adverso_texto: adversoTexto,
    prazos: prazos,
    audiencias: audiencias,
    preparacao: preparacao,
    fonte_preparacao: fontePreparacao,
    erro_preparacao: erroPreparacao,
    fonte_prazos: fontePrazosCaso,
    erro_prazos: erroPrazosCaso,
    publicacoes: [],
    pecas: [],
    resumo: resumo,
    anotacoes: anotacoes,
    restritas: restritas,
  })
})
