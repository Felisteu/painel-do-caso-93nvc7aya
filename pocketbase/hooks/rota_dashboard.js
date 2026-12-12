/// rota_dashboard.js
///
/// Painel do Caso (app 89339). Fonte: Hub, Prazos, Audiências e Publicações —
/// só leitura.
///
/// DECISÃO DO ANDRÉ (12/12): todos os usuários veem todos os processos. Não há
/// filtro por responsável nesta versão.
///
/// REGRA JSVM: toda a lógica inline no callback — constante ou função fora do
/// callback não é vista pelo pool que executa o handler (erro já cometido nesta
/// construção: uma constante no topo derrubou a integração inteira).
///
/// ⚠ Se a fonte falhar, a tela precisa dizer "não consegui falar com a fonte",
/// nunca mostrar zero como se fosse "nada acontecendo" — silêncio de fonte não
/// é ausência de prazo. Por isso cada bloco devolve `erro_fonte` quando falha.

routerAdd('GET', '/backend/v1/painel/dashboard', (e) => {
  if (!e.auth || !e.auth.id) return e.json(401, { erro: 'não autenticado' })
  const nivel = e.auth.getString('nivel') || ''
  if (!nivel) return e.json(403, { erro: 'usuário sem nível de acesso no Painel' })

  const N = (v) => String(v || '').replace(/[^0-9]/g, '')
  const hoje = new Date()
  const iso = (d) => d.toISOString().slice(0, 10)
  const emDias = (n) => iso(new Date(hoje.getTime() + n * 86400000))

  const HUB = 'https://hub-de-cadastros-1f843.shrd03-1.internal.goskip.dev'
  const PRAZOS = 'https://gestao-de-prazos-30a23.shrd03-1.internal.goskip.dev'
  const AUD = 'https://gestao-de-audiencias-35cde.shrd03-1.internal.goskip.dev'
  const PUB = 'https://central-de-publicacoes-2087d.shrd03-1.internal.goskip.dev'

  let prazos = []
  let erroPrazos = ''
  let audiencias = []
  let erroAudiencias = ''
  let publicacoes = []
  let erroPublicacoes = ''
  let erroHub = ''

  try {
    const tok = $secrets.get('PAINEL_SERVICE_TOKEN') || ''
    if (!tok) {
      erroPrazos = 'credencial de leitura não configurada'
      erroAudiencias = erroPrazos
      erroPublicacoes = erroPrazos
      erroHub = erroPrazos
    } else {
      // ---- prazos vencendo (últimos 7 e próximos 30 dias), fora dos encerrados
      try {
        const f =
          'data_vencimento_fatal >= "' +
          emDias(-7) +
          '" && data_vencimento_fatal <= "' +
          emDias(30) +
          '" && status != "Concluído" && status != "Protocolado" && status != "Cancelado"'
        const r = $http.send({
          url:
            PRAZOS +
            '/api/collections/prazos/records?perPage=200&sort=data_vencimento_fatal&filter=' +
            encodeURIComponent(f),
          method: 'GET',
          headers: { Authorization: 'Bearer ' + tok },
          timeout: 25,
        })
        if (r.statusCode >= 200 && r.statusCode < 300 && r.json) prazos = r.json.items || []
        else erroPrazos = 'Gestão de Prazos respondeu ' + r.statusCode
      } catch (err) {
        erroPrazos = 'falha ao ler a Gestão de Prazos: ' + String(err)
      }

      // ---- audiências dos próximos 60 dias
      try {
        const f = 'data_hora >= "' + emDias(-1) + '" && data_hora <= "' + emDias(60) + '"'
        const r = $http.send({
          url:
            AUD +
            '/api/collections/audiencias/records?perPage=200&sort=data_hora&filter=' +
            encodeURIComponent(f),
          method: 'GET',
          headers: { Authorization: 'Bearer ' + tok },
          timeout: 25,
        })
        if (r.statusCode >= 200 && r.statusCode < 300 && r.json) audiencias = r.json.items || []
        else erroAudiencias = 'Gestão de Audiências respondeu ' + r.statusCode
      } catch (err) {
        erroAudiencias = 'falha ao ler a Gestão de Audiências: ' + String(err)
      }

      // ---- publicações que exigem providência e ainda não geraram prazo
      try {
        const f = 'exige_providencia = true && prazo_gerado = false'
        const r = $http.send({
          url:
            PUB +
            '/api/collections/publicacoes/records?perPage=200&sort=-data_disponibilizacao&filter=' +
            encodeURIComponent(f),
          method: 'GET',
          headers: { Authorization: 'Bearer ' + tok },
          timeout: 25,
        })
        if (r.statusCode >= 200 && r.statusCode < 300 && r.json) publicacoes = r.json.items || []
        else erroPublicacoes = 'Central de Publicações respondeu ' + r.statusCode
      } catch (err) {
        erroPublicacoes = 'falha ao ler a Central de Publicações: ' + String(err)
      }
    }
  } catch (err) {
    erroHub = String(err)
  }

  // ---- partes: lê o Hub uma vez e casa por CNJ em memória.
  // (LIÇÃO: filtro com LIKE entre CNJ formatado e CNJ só-dígitos não casa.)
  const procPorCnj = {}
  const clientePorProc = {}
  try {
    const tok = $secrets.get('PAINEL_SERVICE_TOKEN') || ''
    if (tok && !erroHub) {
      const H = { Authorization: 'Bearer ' + tok }
      const rp = $http.send({
        url: HUB + '/api/collections/processos/records?perPage=500&fields=id,numero_processo',
        method: 'GET',
        headers: H,
        timeout: 30,
      })
      if (rp.statusCode >= 200 && rp.statusCode < 300 && rp.json) {
        for (const p of rp.json.items || []) procPorCnj[N(p.numero_processo)] = p
      } else {
        erroHub = 'Hub respondeu ' + rp.statusCode
      }
      const rc = $http.send({
        url:
          HUB +
          '/api/collections/processo_clientes/records?perPage=500&fields=processo_id,cliente_id',
        method: 'GET',
        headers: H,
        timeout: 30,
      })
      const links = rc.statusCode < 300 && rc.json ? rc.json.items || [] : []
      const rcl = $http.send({
        url: HUB + '/api/collections/clientes/records?perPage=500&fields=id,nome_completo',
        method: 'GET',
        headers: H,
        timeout: 30,
      })
      const nomes = {}
      if (rcl.statusCode < 300 && rcl.json) {
        for (const c of rcl.json.items || []) nomes[c.id] = c.nome_completo
      }
      for (const l of links) clientePorProc[l.processo_id] = nomes[l.cliente_id] || ''
    }
  } catch (err) {
    erroHub = 'falha ao ler o Hub: ' + String(err)
  }

  const parte = (cnj) => {
    const p = procPorCnj[N(cnj)]
    return p ? clientePorProc[p.id] || '' : ''
  }

  const blocoPrazos = prazos
    .map((p) => ({
      cnj: String(p.numero_cnj || '').replace(/\D/g, ''),
      parte: parte(p.numero_cnj),
      quando: String(p.data_vencimento_fatal || '').slice(0, 10),
      motivo: (p.descricao || 'Prazo') + (p.status ? ' · ' + p.status : ''),
      tipo: 'prazo',
      origem: p.id,
    }))
    .sort((a, b) => String(a.quando).localeCompare(String(b.quando)))

  const blocoAudiencias = audiencias
    .map((a) => ({
      cnj: String(a.numero_cnj || '').replace(/\D/g, ''),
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
    cnj: String(p.numero_cnj || '').replace(/\D/g, ''),
    parte: parte(p.numero_cnj),
    quando: String(p.data_disponibilizacao || '').slice(0, 10),
    motivo: (p.tipo || 'Publicação') + ' · exige providência',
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
    // vazio com erro NÃO é vazio de verdade: a tela mostra o aviso.
    erro_fonte: {
      prazos: erroPrazos,
      audiencias: erroAudiencias,
      publicacoes: erroPublicacoes,
      hub: erroHub,
    },
  })
})
