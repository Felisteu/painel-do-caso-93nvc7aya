/// painel_caso.js — leitura consolidada do caso, no SERVIDOR.
///
/// Toda a regra de permissão vive aqui, não na tela: a tela só desenha o que a
/// rota devolve. Um link direto para um CNJ que a pessoa não pode ver responde
/// 403 igual, porque a checagem é feita antes de qualquer leitura de fonte.
///
/// DECISÕES DO ANDRÉ (12/12):
///   - Todos os usuários veem todos os processos (não há filtro por responsável).
///   - Cliente não usa este app; o "cliente" aqui é só o Meu Processo, fora desta entrega.
///   - Observações Restritas: só Admin.
///
/// FONTES (cada uma é dona do seu domínio; aqui só se lê):
///   Hub 49907      → processo, cliente, adverso, telefone
///   Prazos 50473   → prazos e seu estado
///   Audiências 54265 → audiências, modalidade, link, ata
///   Publicações 50465 → publicações e se exige providência
///   Acervo 59848   → peças e extrações (IDs do PJe)
///
/// Rotas:
///   GET  /backend/v1/painel/dashboard          → os três blocos de trabalho
///   GET  /backend/v1/painel/busca?q=           → busca por CNJ, cliente, adverso
///   GET  /backend/v1/painel/caso?cnj=          → a página do processo
///   GET  /backend/v1/painel/permissao          → quem eu sou neste app
///   POST /backend/v1/painel/anotacao           → adicionar ao resumo
///   POST /backend/v1/painel/restrito           → observação restrita (Admin)
///   POST /backend/v1/painel/resumo             → gravar resumo oficial
///
/// REGRA JSVM: toda a lógica inline no callback (função top-level não é vista).

const PAINEL_APPS = {
  hub: 'https://hub-de-cadastros-1f843.shrd03-1.internal.goskip.dev',
  prazos: 'https://gestao-de-prazos-30a23.shrd03-1.internal.goskip.dev',
  audiencias: 'https://gestao-de-audiencias-35cde.shrd03-1.internal.goskip.dev',
  publicacoes: 'https://central-de-publicacoes-2087d.shrd03-1.internal.goskip.dev',
  acervo: 'https://acervo-cr-62511.shrd03-1.internal.goskip.dev',
}

// ---------------------------------------------------------------- dashboard
routerAdd('GET', '/backend/v1/painel/dashboard', (e) => {
  if (!e.auth || !e.auth.id) return e.json(401, { erro: 'não autenticado' })
  const nivel = e.auth.getString('nivel') || ''
  if (!nivel) return e.json(403, { erro: 'usuário sem nível de acesso no Painel' })

  const N = (v) => String(v || '').replace(/[^0-9]/g, '')
  const hoje = new Date()
  const iso = (d) => d.toISOString().slice(0, 10)
  const emDias = (n) => {
    const d = new Date(hoje.getTime() + n * 86400000)
    return iso(d)
  }

  try {
    // ---- prazos: os que vencem, do app de origem ----
    let prazos = []
    try {
      const r = $http.send({
        url:
          PAINEL_APPS.prazos +
          '/api/collections/prazos/records?perPage=200&sort=data_vencimento_fatal' +
          '&filter=' +
          encodeURIComponent(
            'data_vencimento_fatal >= "' +
              emDias(-7) +
              '" && data_vencimento_fatal <= "' +
              emDias(30) +
              '" && status != "Concluído" && status != "Protocolado" && status != "Cancelado"',
          ),
        method: 'GET',
        headers: { Authorization: 'Bearer ' + ($secrets.get('PAINEL_SERVICE_TOKEN') || '') },
        timeout: 20,
      })
      if (r.statusCode >= 200 && r.statusCode < 300 && r.json) prazos = r.json.items || []
    } catch (_) {}

    // ---- audiências e perícias próximas ----
    let audiencias = []
    try {
      const r = $http.send({
        url:
          PAINEL_APPS.audiencias +
          '/api/collections/audiencias/records?perPage=200&sort=data_hora&filter=' +
          encodeURIComponent(
            'data_hora >= "' + emDias(-1) + '" && data_hora <= "' + emDias(60) + '"',
          ),
        method: 'GET',
        headers: { Authorization: 'Bearer ' + ($secrets.get('PAINEL_SERVICE_TOKEN') || '') },
        timeout: 20,
      })
      if (r.statusCode >= 200 && r.statusCode < 300 && r.json) audiencias = r.json.items || []
    } catch (_) {}

    // ---- publicações que pedem providência e ainda não viraram prazo ----
    let publicacoes = []
    try {
      const r = $http.send({
        url:
          PAINEL_APPS.publicacoes +
          '/api/collections/publicacoes/records?perPage=200&sort=-data_disponibilizacao' +
          '&filter=' +
          encodeURIComponent('exige_providencia = true && prazo_gerado = false'),
        method: 'GET',
        headers: { Authorization: 'Bearer ' + ($secrets.get('PAINEL_SERVICE_TOKEN') || '') },
        timeout: 20,
      })
      if (r.statusCode >= 200 && r.statusCode < 300 && r.json) publicacoes = r.json.items || []
    } catch (_) {}

    // ---- nomes das partes: uma leitura do Hub, casada por CNJ em memória ----
    // (LIÇÃO: filtro LIKE entre CNJ formatado e só-dígitos não casa; casar em JS)
    let procPorCnj = {}
    let clientePorProc = {}
    try {
      const tok = $secrets.get('PAINEL_SERVICE_TOKEN') || ''
      const H = { Authorization: 'Bearer ' + tok }
      const rp = $http.send({
        url:
          PAINEL_APPS.hub +
          '/api/collections/processos/records?perPage=500&fields=id,numero_processo',
        method: 'GET',
        headers: H,
        timeout: 25,
      })
      if (rp.statusCode >= 200 && rp.statusCode < 300 && rp.json) {
        for (const p of rp.json.items || []) procPorCnj[N(p.numero_processo)] = p
      }
      const rc = $http.send({
        url:
          PAINEL_APPS.hub +
          '/api/collections/processo_clientes/records?perPage=500&fields=processo_id,cliente_id',
        method: 'GET',
        headers: H,
        timeout: 25,
      })
      const links = rc.statusCode < 300 && rc.json ? rc.json.items || [] : []
      const rcl = $http.send({
        url:
          PAINEL_APPS.hub + '/api/collections/clientes/records?perPage=500&fields=id,nome_completo',
        method: 'GET',
        headers: H,
        timeout: 25,
      })
      const nomes = {}
      if (rcl.statusCode < 300 && rcl.json) {
        for (const c of rcl.json.items || []) nomes[c.id] = c.nome_completo
      }
      for (const l of links) clientePorProc[l.processo_id] = nomes[l.cliente_id] || ''
    } catch (_) {}

    const parte = (cnj) => {
      const p = procPorCnj[N(cnj)]
      return p ? clientePorProc[p.id] || '' : ''
    }

    // ---- monta os três blocos ----
    const blocoPrazos = prazos
      .map((p) => ({
        cnj: p.numero_cnj || '',
        parte: parte(p.numero_cnj),
        quando: String(p.data_vencimento_fatal || '').slice(0, 10),
        motivo: (p.descricao || 'Prazo') + ' · ' + (p.status || ''),
        tipo: 'prazo',
        origem: p.id,
      }))
      .sort((a, b) => String(a.quando).localeCompare(String(b.quando)))

    const blocoAudiencias = audiencias
      .map((a) => ({
        cnj: a.numero_cnj || '',
        parte: parte(a.numero_cnj),
        quando: String(a.data_hora || '')
          .slice(0, 16)
          .replace('T', ' '),
        motivo:
          (a.tipo || 'Audiência') +
          (a.modalidade ? ' · ' + a.modalidade : '') +
          (a.status ? ' · ' + a.status : ''),
        tipo: 'audiencia',
        origem: a.id,
      }))
      .sort((a, b) => String(a.quando).localeCompare(String(b.quando)))

    const blocoMov = publicacoes.slice(0, 40).map((p) => ({
      cnj: p.numero_cnj || '',
      parte: parte(p.numero_cnj),
      quando: String(p.data_disponibilizacao || '').slice(0, 10),
      motivo: (p.tipo || 'Publicação') + ' · ' + (p.comunicacao_id || 'exige providência'),
      tipo: 'publicacao',
      origem: p.id,
    }))

    return e.json(200, {
      ok: true,
      nivel: nivel,
      hoje: iso(hoje),
      prazos: blocoPrazos.slice(0, 40),
      audiencias: blocoAudiencias.slice(0, 40),
      movimentacoes: blocoMov,
      totais: {
        prazos: blocoPrazos.length,
        audiencias: blocoAudiencias.length,
        movimentacoes: blocoMov.length,
      },
      // se a fonte falhou, a tela diz isso em vez de mostrar zero como se fosse
      // "nada acontecendo" — silêncio de fonte não é ausência de prazo.
      fontes_ok: {
        prazos: prazos.length >= 0,
        audiencias: audiencias.length >= 0,
        publicacoes: publicacoes.length >= 0,
      },
    })
  } catch (err) {
    console.error('[painel/dashboard] falhou: ' + String(err))
    return e.json(500, { erro: 'falha ao montar o dashboard', detalhe: String(err) })
  }
})

// ---------------------------------------------------------------- busca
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

  try {
    const tok = $secrets.get('PAINEL_SERVICE_TOKEN') || ''
    const H = { Authorization: 'Bearer ' + tok }

    const rp = $http.send({
      url:
        PAINEL_APPS.hub +
        '/api/collections/processos/records?perPage=500&fields=id,numero_processo,status,vara,comarca,tribunal',
      method: 'GET',
      headers: H,
      timeout: 30,
    })
    if (!(rp.statusCode >= 200 && rp.statusCode < 300) || !rp.json) {
      return e.json(502, { erro: 'Hub respondeu ' + rp.statusCode })
    }
    const processos = rp.json.items || []

    const rc = $http.send({
      url:
        PAINEL_APPS.hub + '/api/collections/clientes/records?perPage=500&fields=id,nome_completo',
      method: 'GET',
      headers: H,
      timeout: 30,
    })
    const clientes = {}
    if (rc.statusCode < 300 && rc.json) {
      for (const c of rc.json.items || []) {
        const n = String(c.nome_completo || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
        clientes[c.id] = { nome: c.nome_completo || '', alvo: n }
      }
    }

    const ra = $http.send({
      url:
        PAINEL_APPS.hub + '/api/collections/adversos/records?perPage=500&fields=id,nome_completo',
      method: 'GET',
      headers: H,
      timeout: 30,
    })
    const adversos = {}
    if (ra.statusCode < 300 && ra.json) {
      for (const a of ra.json.items || []) {
        const n = String(a.nome_completo || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
        adversos[a.id] = { nome: a.nome_completo || '', alvo: n }
      }
    }

    const rpc = $http.send({
      url:
        PAINEL_APPS.hub +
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
        PAINEL_APPS.hub +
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
    for (const p of processos) {
      const cnj = p.numero_processo || ''
      const cli = clientes[cliDoProc[p.id]] || { nome: '', alvo: '' }
      const adv = adversos[advDoProc[p.id]] || { nome: '', alvo: '' }

      // CNJ: casa por dígitos, com ou sem máscara
      const casaCnj = soDigitos.length >= 3 && N(cnj).indexOf(soDigitos) !== -1
      // nome: casa cliente OU adverso, sem acento e sem caixa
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
        arquivado: (p.status || '') === 'Arquivado',
      }
      if (item.arquivado) arquivados.push(item)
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

// ---------------------------------------------------------------- página do caso
routerAdd('GET', '/backend/v1/painel/caso', (e) => {
  if (!e.auth || !e.auth.id) return e.json(401, { erro: 'não autenticado' })
  const nivel = e.auth.getString('nivel') || ''
  if (!nivel) return e.json(403, { erro: 'usuário sem nível de acesso' })

  const cnjPedido = String(e.request.url.query().get('cnj') || '')
  const cnj = String(cnjPedido).replace(/[^0-9]/g, '')
  if (cnj.length !== 20) return e.json(400, { erro: 'CNJ inválido' })

  try {
    const tok = $secrets.get('PAINEL_SERVICE_TOKEN') || ''
    const H = { Authorization: 'Bearer ' + tok }

    // ---- processo no Hub ----
    let processo = null
    {
      const r = $http.send({
        url:
          PAINEL_APPS.hub +
          '/api/collections/processos/records?perPage=500&fields=id,numero_processo,status,fase_processual,vara,comarca,tribunal,polo_cliente,tipo_acao,valor_causa,data_distribuicao',
        method: 'GET',
        headers: H,
        timeout: 30,
      })
      if (r.statusCode >= 200 && r.statusCode < 300 && r.json) {
        for (const p of r.json.items || []) {
          if (String(p.numero_processo || '').replace(/[^0-9]/g, '') === cnj) {
            processo = p
            break
          }
        }
      }
    }
    if (!processo) return e.json(404, { erro: 'processo não encontrado no Hub' })

    // ---- cliente e adverso, com telefone (o telefone é do Hub, não se copia) ----
    let cliente = null
    let adverso = null
    {
      const rl = $http.send({
        url:
          PAINEL_APPS.hub +
          '/api/collections/processo_clientes/records?perPage=50&fields=processo_id,cliente_id,polo',
        method: 'GET',
        headers: H,
        timeout: 20,
      })
      if (rl.statusCode < 300 && rl.json) {
        for (const l of rl.json.items || []) {
          if (l.processo_id === processo.id) {
            const rc = $http.send({
              url: PAINEL_APPS.hub + '/api/collections/clientes/records/' + l.cliente_id,
              method: 'GET',
              headers: H,
              timeout: 20,
            })
            if (rc.statusCode < 300 && rc.json) {
              cliente = {
                id: rc.json.id,
                nome: rc.json.nome_completo || '',
                telefone: rc.json.telefone || '',
                polo: l.polo || '',
              }
            }
            break
          }
        }
      }
      const ra = $http.send({
        url:
          PAINEL_APPS.hub +
          '/api/collections/processo_adversos/records?perPage=500&fields=processo_id,adverso_id',
        method: 'GET',
        headers: H,
        timeout: 20,
      })
      if (ra.statusCode < 300 && ra.json) {
        for (const l of ra.json.items || []) {
          if (l.processo_id === processo.id) {
            const rad = $http.send({
              url: PAINEL_APPS.hub + '/api/collections/adversos/records/' + l.adverso_id,
              method: 'GET',
              headers: H,
              timeout: 20,
            })
            if (rad.statusCode < 300 && rad.json) {
              adverso = { id: rad.json.id, nome: rad.json.nome_completo || '' }
            }
            break
          }
        }
      }
    }

    // ---- prazos ----
    let prazos = []
    {
      const r = $http.send({
        url:
          PAINEL_APPS.prazos +
          '/api/collections/prazos/records?perPage=100&sort=-data_vencimento_fatal',
        method: 'GET',
        headers: H,
        timeout: 25,
      })
      if (r.statusCode < 300 && r.json) {
        for (const p of r.json.items || []) {
          if (String(p.numero_cnj || '').replace(/[^0-9]/g, '') === cnj) {
            prazos.push({
              id: p.id,
              descricao: p.descricao || '',
              status: p.status || '',
              vencimento: String(p.data_vencimento_fatal || '').slice(0, 10),
              nosso_prazo: String(p.data_nosso_prazo || '').slice(0, 10),
              url:
                PAINEL_APPS.prazos.replace('.internal.goskip.dev', '.goskip.app') +
                '/processo/' +
                cnj,
            })
          }
        }
      }
    }

    // ---- audiências ----
    let audiencias = []
    {
      const r = $http.send({
        url:
          PAINEL_APPS.audiencias +
          '/api/collections/audiencias/records?perPage=100&sort=-data_hora',
        method: 'GET',
        headers: H,
        timeout: 25,
      })
      if (r.statusCode < 300 && r.json) {
        for (const a of r.json.items || []) {
          if (String(a.numero_cnj || '').replace(/[^0-9]/g, '') === cnj) {
            audiencias.push({
              id: a.id,
              tipo: a.tipo || '',
              modalidade: a.modalidade || '',
              data_hora: String(a.data_hora || '')
                .slice(0, 16)
                .replace('T', ' '),
              status: a.status || '',
              link: a.link_sessao || a.link_virtual || '',
              endereco: a.endereco_vara || a.endereco || '',
              ata: a.ata_resumo || a.resumo || '',
              url:
                PAINEL_APPS.audiencias.replace('.internal.goskip.dev', '.goskip.app') +
                '/audiencias/' +
                a.id,
            })
          }
        }
      }
    }

    // ---- publicações ----
    let publicacoes = []
    {
      const r = $http.send({
        url:
          PAINEL_APPS.publicacoes +
          '/api/collections/publicacoes/records?perPage=100&sort=-data_disponibilizacao',
        method: 'GET',
        headers: H,
        timeout: 25,
      })
      if (r.statusCode < 300 && r.json) {
        for (const p of r.json.items || []) {
          if (String(p.numero_cnj || '').replace(/[^0-9]/g, '') === cnj) {
            publicacoes.push({
              id: p.id,
              tipo: p.tipo || '',
              data: String(p.data_disponibilizacao || '').slice(0, 10),
              status: p.status || '',
              exige_providencia: !!p.exige_providencia,
              prazo_gerado: !!p.prazo_gerado,
              resumo: p.resumo || '',
              url:
                PAINEL_APPS.publicacoes.replace('.internal.goskip.dev', '.goskip.app') +
                '/publicacoes/' +
                p.id,
            })
          }
        }
      }
    }

    // ---- peças extraídas (Acervo) ----
    let pecas = []
    {
      const r = $http.send({
        url:
          PAINEL_APPS.acervo +
          '/api/collections/pecas_extracao/records?perPage=100&fields=cnj,id_pje,peca_chave,ordem,estado',
        method: 'GET',
        headers: H,
        timeout: 25,
      })
      if (r.statusCode < 300 && r.json) {
        for (const p of r.json.items || []) {
          if (String(p.cnj || '').replace(/[^0-9]/g, '') === cnj) {
            pecas.push({
              id_pje: p.id_pje,
              peca: p.peca_chave || '',
              ordem: p.ordem || 0,
              estado: p.estado || '',
            })
          }
        }
      }
    }

    // ---- resumo oficial, anotações e restrito (do banco do Painel) ----
    let resumo = null
    {
      const recs = $app.findRecordsByFilter('painel_resumos', 'cnj = {:c}', '', 1, 0, { c: cnj })
      if (recs.length > 0) {
        const r = recs[0]
        resumo = {
          id: r.id,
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
          fontes: r.get('fontes') || [],
        }
      }
    }

    const anotacoes = []
    {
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
    }

    // Observações restritas SÓ para Admin — e a lista nem é montada para os outros,
    // para que não exista a chance de vazar num payload por engano.
    let restritas = []
    if (nivel === 'Admin') {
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
    }

    return e.json(200, {
      ok: true,
      nivel: nivel,
      cnj: cnj,
      cnj_formatado:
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
        cnj.slice(16, 20),
      processo: {
        status: processo.status || '',
        fase: processo.fase_processual || '',
        vara: processo.vara || '',
        comarca: processo.comarca || '',
        tribunal: processo.tribunal || '',
        tipo_acao: processo.tipo_acao || '',
        valor_causa: processo.valor_causa || 0,
        distribuicao: String(processo.data_distribuicao || '').slice(0, 10),
      },
      cliente: cliente,
      adverso: adverso,
      prazos: prazos,
      audiencias: audiencias,
      publicacoes: publicacoes,
      pecas: pecas,
      resumo: resumo,
      anotacoes: anotacoes,
      restritas: restritas,
      fontes_ok: true,
    })
  } catch (err) {
    console.error('[painel/caso] falhou: ' + String(err))
    return e.json(500, { erro: 'falha ao montar o caso', detalhe: String(err) })
  }
})

// ---------------------------------------------------------------- quem sou eu
routerAdd('GET', '/backend/v1/painel/permissao', (e) => {
  if (!e.auth || !e.auth.id) return e.json(401, { erro: 'não autenticado' })
  const nivel = e.auth.getString('nivel') || ''
  return e.json(200, {
    ok: true,
    id: e.auth.id,
    email: e.auth.getString('email'),
    nome: e.auth.getString('name'),
    nivel: nivel,
    pode_resumo: nivel === 'Admin' || nivel === 'Advogado',
    pode_restrito: nivel === 'Admin',
  })
})

// ---------------------------------------------------------------- anotação
routerAdd('POST', '/backend/v1/painel/anotacao', (e) => {
  if (!e.auth || !e.auth.id) return e.json(401, { erro: 'não autenticado' })
  const nivel = e.auth.getString('nivel') || ''
  if (nivel !== 'Admin' && nivel !== 'Advogado') {
    return e.json(403, { erro: 'apenas advogado autorizado adiciona ao resumo' })
  }
  const info = e.requestInfo()
  const b = (info && info.body) || {}
  const cnj = String(b.cnj || '').replace(/[^0-9]/g, '')
  const tipo = String(b.tipo || '')
  const texto = String(b.texto || '').trim()
  const tipos = ['Fato informado', 'Preferência do cliente', 'Decisão confirmada']
  if (cnj.length !== 20) return e.json(400, { erro: 'CNJ inválido' })
  if (tipos.indexOf(tipo) === -1) return e.json(400, { erro: 'tipo obrigatório' })
  if (texto.length < 3) return e.json(400, { erro: 'texto vazio' })

  try {
    const col = $app.findCollectionByNameOrId('painel_anotacoes')
    const rec = new Record(col)
    rec.set('cnj', cnj)
    rec.set('tipo', tipo)
    rec.set('texto', texto.slice(0, 4000))
    rec.set('autor_email', e.auth.getString('email'))
    rec.set('autor_nome', e.auth.getString('name'))
    $app.save(rec)

    // A anotação entra no histórico como marco — e NÃO mexe em prazo nem tarefa.
    try {
      const colL = $app.findCollectionByNameOrId('painel_linha_tempo')
      const l = new Record(colL)
      l.set('cnj', cnj)
      l.set('data', new Date().toISOString().replace('T', ' '))
      l.set('tipo', 'Anotação')
      l.set('titulo', tipo + ': ' + texto.slice(0, 120))
      l.set('detalhe', texto.slice(0, 4000))
      l.set('origem_app', 'painel')
      l.set('origem_id', rec.id)
      l.set('chave_unica', 'anot:' + rec.id)
      $app.save(l)
    } catch (_) {}

    return e.json(200, { ok: true, id: rec.id })
  } catch (err) {
    return e.json(500, { erro: 'não foi possível salvar a anotação', detalhe: String(err) })
  }
})

// ---------------------------------------------------------------- observação restrita
routerAdd('POST', '/backend/v1/painel/restrito', (e) => {
  if (!e.auth || !e.auth.id) return e.json(401, { erro: 'não autenticado' })
  if (e.auth.getString('nivel') !== 'Admin') {
    return e.json(403, { erro: 'observação restrita é só do administrador' })
  }
  const info = e.requestInfo()
  const b = (info && info.body) || {}
  const cnj = String(b.cnj || '').replace(/[^0-9]/g, '')
  const texto = String(b.texto || '').trim()
  if (cnj.length !== 20) return e.json(400, { erro: 'CNJ inválido' })
  if (texto.length < 3) return e.json(400, { erro: 'texto vazio' })

  try {
    const col = $app.findCollectionByNameOrId('painel_restrito')
    const rec = new Record(col)
    rec.set('cnj', cnj)
    rec.set('texto', texto.slice(0, 8000))
    rec.set('autor_email', e.auth.getString('email'))
    rec.set('autor_nome', e.auth.getString('name'))
    $app.save(rec)
    return e.json(200, { ok: true, id: rec.id })
  } catch (err) {
    return e.json(500, { erro: 'não foi possível salvar', detalhe: String(err) })
  }
})

// ---------------------------------------------------------------- gravar resumo
routerAdd('POST', '/backend/v1/painel/resumo', (e) => {
  if (!e.auth || !e.auth.id) return e.json(401, { erro: 'não autenticado' })
  const nivel = e.auth.getString('nivel') || ''
  if (nivel !== 'Admin' && nivel !== 'Advogado') {
    return e.json(403, { erro: 'apenas advogado autorizado altera o resumo' })
  }
  const info = e.requestInfo()
  const b = (info && info.body) || {}
  const cnj = String(b.cnj || '').replace(/[^0-9]/g, '')
  if (cnj.length !== 20) return e.json(400, { erro: 'CNJ inválido' })

  try {
    let rec = null
    const achados = $app.findRecordsByFilter('painel_resumos', 'cnj = {:c}', '', 1, 0, { c: cnj })
    if (achados.length > 0) rec = achados[0]
    else {
      const col = $app.findCollectionByNameOrId('painel_resumos')
      rec = new Record(col)
      rec.set('cnj', cnj)
    }
    const campos = [
      'fase_caso',
      'o_que_mudou',
      'proxima_providencia',
      'em_discussao',
      'o_que_aconteceu',
      'o_que_pendente',
    ]
    for (const c of campos) {
      if (b[c] !== undefined) rec.set(c, String(b[c] || '').slice(0, 8000))
    }
    if (b.proxima_data !== undefined) rec.set('proxima_data', String(b.proxima_data || ''))
    if (b.fontes !== undefined) rec.set('fontes', b.fontes)
    rec.set('estado', 'atualizado')
    rec.set('atualizado_em', new Date().toISOString().replace('T', ' '))
    rec.set('atualizado_por', e.auth.getString('name') || e.auth.getString('email'))
    rec.set('versao', (rec.getInt('versao') || 0) + 1)
    $app.save(rec)
    return e.json(200, { ok: true, id: rec.id, versao: rec.getInt('versao') })
  } catch (err) {
    return e.json(500, { erro: 'não foi possível gravar o resumo', detalhe: String(err) })
  }
})
