/// rota_caso.js
///
/// Painel do Caso (app 89339). A página do processo.
///
/// Fontes (cada uma dona do seu domínio; aqui só se LÊ):
///   Hub 49907        → processo, cliente, adverso, telefone
///   Prazos 50473     → prazos
///   Audiências 54265 → audiências, modalidade, link, ata
///   Publicações 50465→ publicações
///   Acervo 59848     → peças extraídas
/// Banco do Painel    → resumo oficial, anotações, observações restritas
///
/// REGRA JSVM: toda a lógica inline no callback.
///
/// ⚠ CREDENCIAL: um token de um app NÃO vale nos outros. Cada app exige a sua
/// própria sessão. Por isso a leitura usa UM par e-mail/senha de serviço por
/// app (segredo por app), autenticando na hora. Se o segredo daquele app não
/// estiver configurado, aquele bloco volta com `erro` — nunca volta vazio
/// fingindo que não há prazo.
///
/// ⚠ CNJ: o banco guarda ora formatado, ora só dígitos. Filtro com LIKE entre
/// os dois não casa (lição já paga). Aqui se consulta pelas duas formas.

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
  // filtro que pega o CNJ nas duas grafias
  const filtroCnj = 'numero_cnj = "' + fmt + '" || numero_cnj = "' + cnj + '"'

  const HUB = 'https://hub-de-cadastros-1f843.shrd03-1.internal.goskip.dev'
  const PRAZOS = 'https://gestao-de-prazos-30a23.shrd03-1.internal.goskip.dev'
  const AUD = 'https://gestao-de-audiencias-35cde.shrd03-1.internal.goskip.dev'
  const PUB = 'https://central-de-publicacoes-2087d.shrd03-1.internal.goskip.dev'
  const ACERVO = 'https://acervo-cr-62511.shrd03-1.internal.goskip.dev'

  // autentica num app e devolve o cabeçalho pronto; '' se não houver segredo
  const auth = (base, emailKey, passKey) => {
    const email = $secrets.get(emailKey) || ''
    const senha = $secrets.get(passKey) || ''
    if (!email || !senha) return { ok: false, erro: 'credencial de leitura não configurada' }
    try {
      const r = $http.send({
        url: base + '/api/collections/users/auth-with-password',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identity: email, password: senha }),
        timeout: 20,
      })
      if (r.statusCode === 200 && r.json && r.json.token) {
        return { ok: true, h: { Authorization: 'Bearer ' + r.json.token } }
      }
      return { ok: false, erro: 'login de serviço recusado (' + r.statusCode + ')' }
    } catch (err) {
      return { ok: false, erro: 'falha ao autenticar: ' + String(err) }
    }
  }

  const erroFonte = {}

  // ---------------- Hub: processo, cliente, adverso ----------------
  let processo = null
  let cliente = null
  let adverso = null
  {
    const a = auth(HUB, 'PAINEL_HUB_EMAIL', 'PAINEL_HUB_PASSWORD')
    if (!a.ok) erroFonte.hub = a.erro
    else {
      try {
        const r = $http.send({
          url:
            HUB +
            '/api/collections/processos/records?perPage=1&filter=' +
            encodeURIComponent(
              'numero_processo = "' + fmt + '" || numero_processo = "' + cnj + '"',
            ) +
            '&fields=id,numero_processo,status,fase_processual,vara,comarca,tribunal,polo_cliente,tipo_acao,valor_causa,data_distribuicao',
          method: 'GET',
          headers: a.h,
          timeout: 25,
        })
        if (r.statusCode >= 200 && r.statusCode < 300 && r.json) {
          processo = (r.json.items || [])[0] || null
        } else erroFonte.hub = 'Hub respondeu ' + r.statusCode
      } catch (err) {
        erroFonte.hub = 'falha ao ler o Hub: ' + String(err)
      }

      if (processo) {
        try {
          const rl = $http.send({
            url:
              HUB +
              '/api/collections/processo_clientes/records?perPage=5&fields=cliente_id,polo&filter=' +
              encodeURIComponent('processo_id = "' + processo.id + '"'),
            method: 'GET',
            headers: a.h,
            timeout: 20,
          })
          const link = rl.statusCode < 300 && rl.json ? (rl.json.items || [])[0] : null
          if (link) {
            const rc = $http.send({
              url:
                HUB +
                '/api/collections/clientes/records/' +
                link.cliente_id +
                '?fields=id,nome_completo,telefone',
              method: 'GET',
              headers: a.h,
              timeout: 20,
            })
            if (rc.statusCode < 300 && rc.json) {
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
            headers: a.h,
            timeout: 20,
          })
          const la = rad.statusCode < 300 && rad.json ? (rad.json.items || [])[0] : null
          if (la) {
            const ra = $http.send({
              url:
                HUB +
                '/api/collections/adversos/records/' +
                la.adverso_id +
                '?fields=id,nome_completo',
              method: 'GET',
              headers: a.h,
              timeout: 20,
            })
            if (ra.statusCode < 300 && ra.json) {
              adverso = { id: ra.json.id, nome: ra.json.nome_completo || '' }
            }
          }
        } catch (err) {
          erroFonte.hub = 'falha ao ler partes: ' + String(err)
        }
      }
    }
  }

  // ---------------- prazos ----------------
  const prazos = []
  {
    const a = auth(PRAZOS, 'PAINEL_PRAZOS_EMAIL', 'PAINEL_PRAZOS_PASSWORD')
    if (!a.ok) erroFonte.prazos = a.erro
    else {
      try {
        const r = $http.send({
          url:
            PRAZOS +
            '/api/collections/prazos/records?perPage=100&sort=-data_vencimento_fatal&filter=' +
            encodeURIComponent(filtroCnj),
          method: 'GET',
          headers: a.h,
          timeout: 25,
        })
        if (r.statusCode >= 200 && r.statusCode < 300 && r.json) {
          for (const p of r.json.items || []) {
            prazos.push({
              id: p.id,
              descricao: p.descricao || '',
              status: p.status || '',
              vencimento: String(p.data_vencimento_fatal || '').slice(0, 10),
              nosso_prazo: String(p.data_nosso_prazo || '').slice(0, 10),
              url: 'https://gestao-de-prazos-30a23.goskip.app/processo/' + fmt,
            })
          }
        } else erroFonte.prazos = 'Gestão de Prazos respondeu ' + r.statusCode
      } catch (err) {
        erroFonte.prazos = 'falha ao ler prazos: ' + String(err)
      }
    }
  }

  // ---------------- audiências ----------------
  const audiencias = []
  {
    const a = auth(AUD, 'PAINEL_AUDIENCIAS_EMAIL', 'PAINEL_AUDIENCIAS_PASSWORD')
    if (!a.ok) erroFonte.audiencias = a.erro
    else {
      try {
        const r = $http.send({
          url:
            AUD +
            '/api/collections/audiencias/records?perPage=100&sort=-data_hora&filter=' +
            encodeURIComponent(filtroCnj),
          method: 'GET',
          headers: a.h,
          timeout: 25,
        })
        if (r.statusCode >= 200 && r.statusCode < 300 && r.json) {
          for (const x of r.json.items || []) {
            audiencias.push({
              id: x.id,
              tipo: x.tipo || '',
              modalidade: x.modalidade || '',
              data_hora: String(x.data_hora || '')
                .slice(0, 16)
                .replace('T', ' '),
              status: x.status || '',
              link: x.link_sessao || x.link_virtual || '',
              endereco: x.endereco_vara || x.endereco || '',
              ata: x.ata_resumo || x.resumo || '',
              url: 'https://gestao-de-audiencias-35cde.goskip.app/audiencias/' + x.id,
            })
          }
        } else erroFonte.audiencias = 'Gestão de Audiências respondeu ' + r.statusCode
      } catch (err) {
        erroFonte.audiencias = 'falha ao ler audiências: ' + String(err)
      }
    }
  }

  // ---------------- publicações ----------------
  const publicacoes = []
  {
    const a = auth(PUB, 'PAINEL_PUBLICACOES_EMAIL', 'PAINEL_PUBLICACOES_PASSWORD')
    if (!a.ok) erroFonte.publicacoes = a.erro
    else {
      try {
        const r = $http.send({
          url:
            PUB +
            '/api/collections/publicacoes/records?perPage=100&sort=-data_disponibilizacao&filter=' +
            encodeURIComponent(filtroCnj),
          method: 'GET',
          headers: a.h,
          timeout: 25,
        })
        if (r.statusCode >= 200 && r.statusCode < 300 && r.json) {
          for (const p of r.json.items || []) {
            publicacoes.push({
              id: p.id,
              tipo: p.tipo || '',
              data: String(p.data_disponibilizacao || '').slice(0, 10),
              status: p.status || '',
              exige_providencia: !!p.exige_providencia,
              prazo_gerado: !!p.prazo_gerado,
              resumo: p.resumo || '',
              url: 'https://central-de-publicacoes-2087d.goskip.app',
            })
          }
        } else erroFonte.publicacoes = 'Central de Publicações respondeu ' + r.statusCode
      } catch (err) {
        erroFonte.publicacoes = 'falha ao ler publicações: ' + String(err)
      }
    }
  }

  // ---------------- peças (Acervo) ----------------
  const pecas = []
  {
    const a = auth(ACERVO, 'PAINEL_ACERVO_EMAIL', 'PAINEL_ACERVO_PASSWORD')
    if (!a.ok) erroFonte.pecas = a.erro
    else {
      try {
        const r = $http.send({
          url:
            ACERVO +
            '/api/collections/pecas_extracao/records?perPage=200&fields=cnj,id_pje,peca_chave,ordem,estado&filter=' +
            encodeURIComponent('cnj = "' + fmt + '" || cnj = "' + cnj + '"'),
          method: 'GET',
          headers: a.h,
          timeout: 25,
        })
        if (r.statusCode >= 200 && r.statusCode < 300 && r.json) {
          for (const p of r.json.items || []) {
            pecas.push({
              id_pje: p.id_pje,
              peca: p.peca_chave || '',
              ordem: p.ordem || 0,
              estado: p.estado || '',
            })
          }
        } else erroFonte.pecas = 'Acervo respondeu ' + r.statusCode
      } catch (err) {
        erroFonte.pecas = 'falha ao ler peças: ' + String(err)
      }
    }
  }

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

  // Restritas SÓ para Admin — e a lista nem é montada para os outros níveis,
  // para não existir a chance de vazar num payload por engano.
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
    publicacoes: publicacoes,
    pecas: pecas,
    resumo: resumo,
    anotacoes: anotacoes,
    restritas: restritas,
  })
})
