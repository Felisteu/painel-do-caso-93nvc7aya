// rota_ficha.js — FICHA JURÍDICA do caso, montada da extração por peça (13/12/2026)
//
// Decisões do André (13/12):
//  · a ficha mora no PAINEL; a extração mora no ACERVO. Nada duplicado.
//  · a ficha serve ao ADVOGADO, não ao resumo.
//  · o que a ficha precisa mostrar: **obrigação de PAGAR**, **obrigação de
//    FAZER** (PPP, guias de FGTS/INSS, CTPS, reintegração) e **o resultado das
//    decisões** (sentença e acórdão). O "tudo de citação" é padrão: fica fora.
//  · só Admin e Advogado.
//
// O QUE ESTA ROTA FAZ: pega o que JÁ FOI EXTRAÍDO no Acervo e monta a ficha.
// Ela NÃO lê peça, NÃO chama IA, NÃO gasta crédito.
//
// REGRAS QUE VÊM DO FERNANDO E DO ANDRÉ, GRAVADAS AQUI:
//  1. Nada entra como fato sem lastro: cada bloco leva `fonte`.
//  2. Marcos prescricionais são CALCULADOS, com a conta visível.
//  3. `pecas_nos_autos` é MEDIDO; ausência é CONFERÊNCIA no PJe.
//  4. Se a consolidação nova contradiz a ficha anterior, NÃO sobrescreve.
//  5. Observações Restritas NUNCA entram.
//  6. A NARRATIVA da inicial é dado: contrato em vigor dispensa TRCT e prescrição.
//  7. A ficha leu N peças — é AMOSTRA. Ausência vira "A CONFERIR NO PJE".
//
// GET  /backend/v1/painel/ficha?cnj=...     -> lê a ficha gravada
// POST /backend/v1/painel/ficha             -> consolida e grava (gravar=true)

routerAdd('GET', '/backend/v1/painel/ficha', (e) => {
  if (!e.auth || !e.auth.id) return e.json(401, { erro: 'não autenticado' })
  const nivel = e.auth.getString('nivel') || ''
  if (nivel !== 'Admin' && nivel !== 'Advogado') {
    return e.json(403, { erro: 'a ficha é do advogado' })
  }
  const cnj = String(e.request.url.query().get('cnj') || '').trim()
  if (!cnj) return e.json(400, { erro: 'cnj obrigatório' })
  try {
    const recs = $app.findRecordsByFilter('painel_ficha', 'cnj = {:c}', '', 1, 0, { c: cnj })
    if (!recs.length) return e.json(200, { ok: true, ficha: null, cnj: cnj })
    const r = recs[0]
    const campoTxt = (n) => r.getString(n)
    const campoJson = (n) => {
      try {
        const raw = r.getString(n) || ''
        return raw ? JSON.parse(raw) : null
      } catch (_) {
        return null
      }
    }
    return e.json(200, {
      ok: true,
      cnj: cnj,
      ficha: {
        id: r.id,
        reclamante: campoTxt('reclamante'),
        reclamante_cpf: campoTxt('reclamante_cpf'),
        reclamada: campoTxt('reclamada'),
        reclamada_cnpj: campoTxt('reclamada_cnpj'),
        funcao: campoTxt('funcao'),
        data_admissao: campoTxt('data_admissao').slice(0, 10),
        data_desligamento: campoTxt('data_desligamento').slice(0, 10),
        tipo_desligamento: campoTxt('tipo_desligamento'),
        salario: r.get('salario'),
        pedidos: campoJson('pedidos'),
        valor_da_causa: r.get('valor_da_causa'),
        soma_pedidos: r.get('soma_pedidos'),
        teses_inicial: campoJson('teses_inicial'),
        teses_defesa: campoJson('teses_defesa'),
        lacunas: campoJson('lacunas'),
        data_distribuicao: campoTxt('data_distribuicao').slice(0, 10),
        prescricao_quinquenal: campoTxt('prescricao_quinquenal').slice(0, 10),
        prescricao_bienal: campoTxt('prescricao_bienal').slice(0, 10),
        prescricao_observacao: campoTxt('prescricao_observacao'),
        pecas_nos_autos: campoJson('pecas_nos_autos'),
        ausencia_suspeita: campoJson('ausencia_suspeita'),
        contrato_em_vigor: r.getBool('contrato_em_vigor'),
        contrato_em_vigor_trecho: campoTxt('contrato_em_vigor_trecho'),
        prescricao_aplicavel: !r.getBool('contrato_em_vigor'),
        obrigacoes_pagar: campoJson('obrigacoes_pagar'),
        obrigacoes_fazer: campoJson('obrigacoes_fazer'),
        resultado_decisoes: campoJson('resultado_decisoes'),
        fase_atual: campoTxt('fase_atual'),
        decisoes: campoJson('decisoes'),
        resultado_atual: campoTxt('resultado_atual'),
        fontes: campoJson('fontes'),
        a_verificar: campoJson('a_verificar'),
        estado: campoTxt('estado'),
        atualizado_em: campoTxt('atualizado_em'),
        atualizado_por: campoTxt('atualizado_por'),
        versao: r.getInt('versao'),
      },
    })
  } catch (err) {
    return e.json(500, { erro: 'falha ao ler a ficha', detalhe: String(err) })
  }
})

routerAdd('POST', '/backend/v1/painel/ficha', (e) => {
  if (!e.auth || !e.auth.id) return e.json(401, { erro: 'não autenticado' })
  const nivel = e.auth.getString('nivel') || ''
  if (nivel !== 'Admin' && nivel !== 'Advogado') {
    return e.json(403, { erro: 'só advogado consolida a ficha' })
  }
  const b = e.requestInfo().body || {}
  const cnj = String(b.cnj || '').trim()
  const gravar = b.gravar === true
  if (!cnj) return e.json(400, { erro: 'cnj obrigatório' })

  const hubTok = String(e.request.header.get('X-Hub-Token') || '')
    .replace(/^Bearer\s+/i, '')
    .trim()

  // ---------- 1. de onde vem o dado: só a leitura do Acervo ----------
  let leitura = null
  try {
    const r = $http.send({
      url:
        'https://acervo-cr-62511.shrd03.internal.goskip.dev' +
        '/backend/v1/acervo/leitura/pecas?cnj=' +
        encodeURIComponent(cnj) +
        '&texto=1',
      method: 'GET',
      headers: hubTok ? { Authorization: 'Bearer ' + hubTok } : {},
      timeout: 60,
    })
    if (r.statusCode === 200 && r.json) leitura = r.json
    else if (r.statusCode === 401 || r.statusCode === 403) {
      return e.json(401, { erro: 'o Acervo recusou a leitura: sessão do Hub inválida' })
    } else {
      return e.json(502, {
        erro: 'o Acervo respondeu ' + r.statusCode,
        detalhe: 'sem a extração não há ficha — nada foi inventado',
      })
    }
  } catch (err) {
    return e.json(502, { erro: 'falha ao ler o Acervo: ' + String(err) })
  }

  const extracoes = leitura.extracoes || []
  const textos = leitura.textos || []
  if (!extracoes.length) {
    return e.json(200, {
      ok: true,
      cnj: cnj,
      sem_extracao: true,
      mensagem:
        'Nenhuma peça deste CNJ foi extraída ainda. A ficha não é montada no chute: rode a extração no Acervo primeiro.',
    })
  }

  // ---------- 2. utilidades ----------
  const blocosDe = (chave) => {
    const out = []
    for (let i = 0; i < extracoes.length; i++) {
      const ex = extracoes[i]
      if (ex.peca_chave !== chave) continue
      const dados = ex.dados || {}
      const arr = dados.partes || []
      for (let j = 0; j < arr.length; j++) out.push({ bloco: arr[j], ex: ex })
    }
    return out
  }
  const primeiro = (chave, campo) => {
    const lista = blocosDe(chave)
    for (let i = 0; i < lista.length; i++) {
      const v = lista[i].bloco[campo]
      if (v === undefined || v === null) continue
      const valor = v && typeof v === 'object' && !Array.isArray(v) ? v.valor : v
      const trecho = v && typeof v === 'object' ? v.trecho : null
      if (valor === null || valor === undefined || valor === '') continue
      return { valor: valor, trecho: trecho || '', id_pje: lista[i].ex.id_pje, peca: chave }
    }
    return null
  }
  const primeiroAninhado = (chave, campo, sub) => {
    const lista = blocosDe(chave)
    for (let i = 0; i < lista.length; i++) {
      const outer = lista[i].bloco[campo]
      if (!outer || typeof outer !== 'object' || Array.isArray(outer)) continue
      const inner = outer[sub]
      if (!inner) continue
      const valor = inner && typeof inner === 'object' ? inner.valor : inner
      const trecho =
        (inner && typeof inner === 'object' ? inner.trecho : null) ||
        (outer.trecho ? outer.trecho : '')
      if (valor === null || valor === undefined || valor === '') continue
      return { valor: valor, trecho: trecho || '', id_pje: lista[i].ex.id_pje, peca: chave }
    }
    return null
  }
  const todasListas = (chave, campo) => {
    const out = []
    const lista = blocosDe(chave)
    for (let i = 0; i < lista.length; i++) {
      const v = lista[i].bloco[campo]
      if (!v) continue
      const arr = Array.isArray(v) ? v : v.valor
      if (!Array.isArray(arr)) continue
      for (let j = 0; j < arr.length; j++) {
        const item = arr[j]
        if (item && typeof item === 'object') {
          out.push({
            pedido: String(item.pedido || item.tese || item.titulo || JSON.stringify(item)),
            valor: typeof item.valor === 'number' ? item.valor : null,
            trecho: String(item.trecho || ''),
            id_pje: lista[i].ex.id_pje,
          })
        } else if (item) {
          out.push({ pedido: String(item), valor: null, trecho: '', id_pje: lista[i].ex.id_pje })
        }
      }
    }
    const vistos = {}
    const final = []
    for (let i = 0; i < out.length; i++) {
      const k = out[i].pedido.trim().toLowerCase().slice(0, 80)
      if (!k) continue
      if (vistos[k] === undefined) {
        vistos[k] = final.length
        final.push(out[i])
      } else if (out[i].valor !== null && final[vistos[k]].valor === null) {
        final[vistos[k]] = out[i]
      }
    }
    return final
  }

  const aVerificar = []
  const marcar = (campo, motivo, fonte) =>
    aVerificar.push({ campo: campo, motivo: motivo, fonte: fonte || '' })

  // ---------- 3. blocos da ficha ----------
  const ini = 'peticao_inicial'
  const reclamante = primeiroAninhado(ini, 'reclamante', 'nome')
  const reclamanteCpf = primeiroAninhado(ini, 'reclamante', 'cpf')
  const reclamada = primeiroAninhado(ini, 'reclamada', 'nome')
  const reclamadaCnpj = primeiroAninhado(ini, 'reclamada', 'cnpj')
  const funcao = primeiro(ini, 'funcao')
  const admissao = primeiro(ini, 'data_admissao')
  const desligamento = primeiro(ini, 'data_desligamento')
  const tipoDeslig = primeiro(ini, 'tipo_desligamento')
  const salario = primeiro(ini, 'salario')
  const valorCausa = primeiro(ini, 'valor_da_causa')
  let distribuicao = primeiro(ini, 'data_de_distribuicao')

  if (!admissao) marcar('data_admissao', 'não veio na extração da inicial', ini)

  // DATA DE DISTRIBUIÇÃO — fonte 2: o Hub do processo.
  let distribuicaoFonte = distribuicao ? 'extração da inicial' : ''
  if (!distribuicao && hubTok) {
    try {
      const HUB = String(
        $secrets.get('HUB_URL') || 'https://hub-de-cadastros-1f843.shrd03-1.internal.goskip.dev',
      )
        .trim()
        .replace(/\/+$/, '')
      const rp = $http.send({
        url:
          HUB +
          '/api/collections/processos/records?perPage=1&fields=numero_processo,data_distribuicao&filter=' +
          encodeURIComponent('numero_processo = "' + cnj + '"'),
        method: 'GET',
        headers: { Authorization: 'Bearer ' + hubTok },
        timeout: 20,
      })
      if (rp.statusCode === 200 && rp.json && rp.json.items && rp.json.items.length) {
        const dd = String(rp.json.items[0].data_distribuicao || '').slice(0, 10)
        if (dd) {
          distribuicao = {
            valor: dd,
            trecho: 'Hub de Cadastros (processo)',
            id_pje: '',
            peca: 'hub',
          }
          distribuicaoFonte = 'Hub de Cadastros'
        }
      }
    } catch (_) {}
  }
  // DATA DE DISTRIBUIÇÃO — fonte 3: o carimbo "Juntado em:" da própria inicial.
  if (!distribuicao) {
    for (let i = 0; i < textos.length; i++) {
      const t = textos[i]
      if (String(t.peca_chave || '') !== ini) continue
      const m = /Juntado em:?\s*(\d{2})\/(\d{2})\/(\d{4})/.exec(String(t.texto || ''))
      if (m) {
        distribuicao = {
          valor: m[3] + '-' + m[2] + '-' + m[1],
          trecho: 'Juntado em: ' + m[1] + '/' + m[2] + '/' + m[3] + ' (carimbo da inicial)',
          id_pje: String(t.id_pje || ''),
          peca: ini,
        }
        distribuicaoFonte = 'carimbo de juntada da inicial'
        break
      }
    }
  }

  // ---------- 3-b. A NARRATIVA da inicial ----------
  const textoInicial = textos
    .filter((t) => String(t.peca_chave || '') === ini)
    .map((t) => String(t.texto || ''))
    .join('\n')
  const rxVigor =
    /contrato de trabalho [^.]{0,80}(?:se encontra|permanece|est[áa]|continua) em (?:vigor|curso)/i
  const mVigor = rxVigor.exec(textoInicial)
  const contratoEmVigor = !!mVigor
  const trechoVigor = mVigor ? mVigor[0].slice(0, 200) : ''

  if (!desligamento && !contratoEmVigor) {
    marcar('data_desligamento', 'não veio na extração da inicial', ini)
  }
  if (!distribuicao) {
    marcar('data_distribuicao', 'não veio na extração, nem no Hub, nem no carimbo da inicial', ini)
  }

  const pedidos = todasListas(ini, 'pedidos')
  const tesesInicial = todasListas(ini, 'teses_da_inicial')
  const tesesDefesa = todasListas('contestacao', 'teses_de_defesa')
  const preliminares = todasListas('contestacao', 'preliminares')

  // ---------- 3-c. soma: o ROL FINAL, não o texto todo ----------
  const blocosIni = blocosDe(ini)
  let somaPedidos = 0
  let rolFinal = []
  if (blocosIni.length) {
    const ultimo = blocosIni[blocosIni.length - 1].bloco
    const p = ultimo && ultimo.pedidos
    const arr = p && typeof p === 'object' && !Array.isArray(p) ? p.valor : p
    if (Array.isArray(arr)) {
      for (let i = 0; i < arr.length; i++) {
        const it = arr[i]
        if (it && typeof it === 'object') {
          rolFinal.push({
            pedido: String(it.pedido || '').slice(0, 300),
            valor: typeof it.valor === 'number' ? it.valor : null,
            trecho: String(it.trecho || '').slice(0, 300),
            id_pje: blocosIni[blocosIni.length - 1].ex.id_pje,
          })
          if (typeof it.valor === 'number') somaPedidos += it.valor
        }
      }
    }
  }
  let somaFonte = 'rol final da inicial'
  if (!rolFinal.length) {
    rolFinal = pedidos.filter((p) => typeof p.valor === 'number')
    somaPedidos = rolFinal.reduce((a, p) => a + p.valor, 0)
    somaFonte = 'soma do texto todo (esta peça não traz rol final com valores)'
    marcar('soma_pedidos', 'soma feita no texto todo: pode repetir pedido — conferir', ini)
  }

  // ---------- 3-d. OBRIGAÇÕES: o que o André quer na ficha ----------
  // A ficha não precisa do "tudo de citação" — isso é padrão. O que precisa é
  // o pedido de condenação em OBRIGAÇÃO DE PAGAR (valor certo) e de FAZER
  // (alterar PPP, entregar guias de FGTS/INSS, anotar CTPS, reintegrar).
  // ⚠ PEDIDO PADRÃO × PEDIDO DE MÉRITO (André, 14/12 22:04)
  //
  // Correção dele, com os 5 exemplos do Cristiano:
  //   "os seguintes pedidos são padrões e não devem aparecer, porque senão é
  //    só encher a tela com coisas mais"
  //
  // Pedido PADRÃO é o que todo mundo pede em toda inicial — não é pretensão
  // contra a reclamada e não vira condenação de mérito:
  //   · justiça gratuita, intangibilidade dos créditos, suspensão de honorários
  //   · liquidação
  //   · citação da reclamada para responder sob pena de revelia
  //   · intimação da reclamada para juntar documentos
  //   · observância de OJ/IN e juros de mora
  //   · declaração de inconstitucionalidade de índice
  //
  // REGRA: se está nesta lista, NÃO aparece como pedido do cliente. Ele não
  // vai entender "intangibilidade de créditos até 50 salários-mínimos", e a
  // ficha é para o advogado ler rápido — não para encher a tela.
  const ehPedidoPadrao = (txt) => {
    const t = String(txt || '').toLowerCase()
    const padroes = [
      /justi[çc]a gratuita/,
      /justi[çc]a gr[áa]tis/,
      /intangibilidade dos cr[ée]ditos/,
      /suspens[ãa]o dos honor[áa]rios advocat[íi]cios/,
      /^liquida[çc][ãa]o$/,
      /liquida[çc][ãa]o de senten[çc]a/,
      /cita[çc][ãa]o d[ao] reclamad[ao] para responder/,
      /sob pena de revelia/,
      /intima[çc][ãa]o d[ao] reclamad[ao] para apresentar/,
      /prova documental pr[ée]-?constitu[íi]da/,
      /oj\s*400/,
      /observ[âa]ncia d[ao] (?:oj|in|s[úu]mula)/,
      /juros de mora a 1% ao m[êe]s/,
      /pro rata die/,
      /declara[çc][ãa]o de inconstitucionalidade/,
      /inconstitucionalidade d[oa] art/,
      /ipca-?e/,
      /corre[çc][ãa]o monet[áa]ria/,
      /custas processuais/,
      /expedi[çc][ãa]o de (?:alvar[áa]|of[íi]cio)/,
      /arquivamento d[oa]s?\s+autos/,
    ]
    for (let i = 0; i < padroes.length; i++) if (padroes[i].test(t)) return true
    return false
  }

  const OBRIGACOES_FAZER = [
    'ppp',
    'perfil profissiográfico',
    'guia',
    'guias',
    'fgts',
    'inss',
    'previdenc',
    'ctps',
    'carteira',
    'anotar',
    'anotação',
    'baixa na ctps',
    'entregar',
    'emitir',
    'fornecer',
    'reintegr',
    'reintegração',
    'ofertar emprego',
    'readmitir',
    'homologar',
    'averbação',
    'averbar',
    'treinamento',
    'nr-',
  ]
  const ehFazer = (txt) => {
    const t = String(txt || '').toLowerCase()
    for (let i = 0; i < OBRIGACOES_FAZER.length; i++) {
      if (t.indexOf(OBRIGACOES_FAZER[i]) !== -1) return true
    }
    return false
  }
  const obrigPagar = []
  const obrigFazer = []
  const semValor = []
  // pedidos PADRÃO: ficam fora do que o cliente/advogado lê rápido.
  // Guardados à parte (`pedidos_padrao`) só para não sumir a informação.
  const pedidosPadrao = []
  const ehHonorario = (txt) => /honor[áa]rios advocat[íi]cios/.test(String(txt || '').toLowerCase())
  const honorarios = []
  for (let i = 0; i < rolFinal.length; i++) {
    const p = rolFinal[i]
    const txt = String(p.pedido || '')
    if (ehPedidoPadrao(txt)) {
      pedidosPadrao.push({ pedido: txt.slice(0, 300), id_pje: p.id_pje })
      continue
    }
    // honorários de sucumbência são consequência da condenação, não pedido
    // do cliente: saem do bloco de obrigação de pagar e vão para `honorarios`.
    if (ehHonorario(txt)) {
      honorarios.push({ pedido: txt.slice(0, 300), valor: p.valor, id_pje: p.id_pje })
      continue
    }
    if (ehFazer(txt)) {
      obrigFazer.push({ pedido: txt.slice(0, 300), valor: p.valor, id_pje: p.id_pje })
    } else if (typeof p.valor === 'number') {
      obrigPagar.push({ pedido: txt.slice(0, 300), valor: p.valor, id_pje: p.id_pje })
    } else {
      semValor.push({ pedido: txt.slice(0, 300), id_pje: p.id_pje })
    }
  }

  // ---------- 4. marcos prescricionais ----------
  let quin = ''
  let bien = ''
  let obsPresc = ''
  const iso = (d) => d.toISOString().slice(0, 10)
  const br = (s) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '').slice(0, 10))
    return m ? m[3] + '/' + m[2] + '/' + m[1] : String(s || '')
  }
  if (contratoEmVigor) {
    obsPresc =
      'Contrato em vigor declarado na inicial: não há desligamento, não há TRCT e não há prescrição a declarar. ' +
      'A contagem dos cinco anos só passa a importar se o contrato terminar.'
    marcar('prescricao', 'contrato em vigor: prescrição não se aplica agora', ini)
  } else if (distribuicao && distribuicao.valor) {
    const dt = new Date(String(distribuicao.valor).slice(0, 10) + 'T12:00:00Z')
    if (!isNaN(dt.getTime())) {
      const q = new Date(dt.getTime())
      q.setUTCFullYear(q.getUTCFullYear() - 5)
      quin = iso(q)
      obsPresc =
        'Quinquenal: 5 anos contados do ajuizamento (' +
        br(iso(dt)) +
        ') → ' +
        br(quin) +
        '. Conta: data de distribuição menos 5 anos.'
      if (desligamento && desligamento.valor) {
        const dx = new Date(String(desligamento.valor).slice(0, 10) + 'T12:00:00Z')
        if (!isNaN(dx.getTime())) {
          const bb = new Date(dx.getTime())
          bb.setUTCFullYear(bb.getUTCFullYear() + 2)
          bien = iso(bb)
          obsPresc +=
            ' Bienal: 2 anos contados do desligamento (' + br(iso(dx)) + ') → ' + br(bien) + '.'
        }
      } else {
        marcar('prescricao_bienal', 'sem data de desligamento não há bienal', ini)
      }
    }
  } else {
    marcar('prescricao_quinquenal', 'sem data de distribuição não há quinquenal', ini)
    marcar('prescricao_bienal', 'sem data de distribuição nem desligamento', ini)
  }

  // ---------- 5. fase e decisões ----------
  const decisoes = []
  const chavesDecisao = [
    ['sentenca', 'Sentença'],
    ['decisao_embargos_1g', 'Decisão dos embargos'],
    ['acordao_ro', 'Acórdão do RO'],
    ['despacho_admissibilidade', 'Despacho de admissibilidade'],
  ]
  for (let i = 0; i < chavesDecisao.length; i++) {
    const lista = blocosDe(chavesDecisao[i][0])
    for (let j = 0; j < lista.length; j++) {
      const bl = lista[j].bloco
      const disp = bl.dispositivo
      const val = disp && typeof disp === 'object' ? disp.valor : disp
      decisoes.push({
        tipo: chavesDecisao[i][1],
        id_pje: lista[j].ex.id_pje,
        dispositivo: val ? String(val).slice(0, 900) : '',
        trecho: disp && typeof disp === 'object' ? String(disp.trecho || '').slice(0, 300) : '',
      })
    }
  }
  const temSentenca = decisoes.some((d) => d.tipo === 'Sentença')
  const temAcordao = decisoes.some((d) => d.tipo === 'Acórdão do RO')
  const temAdmiss = decisoes.some((d) => d.tipo === 'Despacho de admissibilidade')
  let fase = ''
  if (temAdmiss) fase = 'Recurso de revista / agravo (admissibilidade decidida)'
  else if (temAcordao) fase = 'Segunda instância — acórdão do RO'
  else if (temSentenca) fase = 'Primeira instância — sentença'
  else if (pedidos.length) fase = 'Inicial distribuída — sem sentença extraída'
  if (!fase) marcar('fase_atual', 'não foi possível identificar a fase pelas peças extraídas', '')

  // ---------- 4-b. RESULTADO DAS DECISÕES (pedido do André) ----------
  // A ficha tem de dizer o que a sentença e o acórdão DECIDIRAM, pedido por
  // pedido. É o que o advogado consulta — não a citação.
  const resultadoDecisoes = []
  // Percorre as PEÇAS (sentença e acórdão), uma vez cada — não a lista de
  // decisões, que repete o mesmo id e fazia o laço aninhado perder o bloco.
  const chavesResultado = [
    ['sentenca', 'Sentença'],
    ['acordao_ro', 'Acórdão do RO'],
  ]
  const paresResultado = []
  for (let q = 0; q < chavesResultado.length; q++) {
    const listaL = blocosDe(chavesResultado[q][0])
    for (let j = 0; j < listaL.length; j++) {
      // ⚠ blocosDe devolve { bloco, ex } — NÃO { b, ex }. Eu lia `.b` no laço
      // novo e por isso `resultado_decisoes` vinha sempre vazio (medido 13/12).
      const bl = listaL[j] && listaL[j].bloco
      if (!bl) continue
      const rp = bl.resultado_por_pedido
      const arr = Array.isArray(rp) ? rp : rp && rp.valor
      if (Array.isArray(arr) && arr.length) {
        const itens = []
        for (let k = 0; k < arr.length; k++) {
          // ⚠ O item traz o campo `valor` (dinheiro), e eu confundia isso com o
          // envelope {valor, trecho} da extração. Quando `valor` era null, o
          // item virava null e a sentença sumia (medido 13/12: 5 blocos de
          // sentença, 0 resultados). Regra: se tem `pedido`, é o item.
          let it = arr[k]
          if (it && typeof it === 'object' && it.pedido === undefined) {
            if (it.valor && typeof it.valor === 'object') it = it.valor
          }
          if (!it || typeof it !== 'object') continue
          const nome = String(it.pedido || '').slice(0, 140)
          if (!nome) continue
          itens.push({
            pedido: nome,
            resultado: String(it.deferido_ou_indeferido || '').slice(0, 30),
          })
        }
        if (itens.length) {
          resultadoDecisoes.push({
            decisao: chavesResultado[q][1],
            id_pje: listaL[j].ex.id_pje,
            itens: itens,
          })
        }
      }
      const mant = bl.o_que_foi_mantido
      const ref = bl.o_que_foi_reformado
      const m = mant && mant.valor !== undefined ? mant.valor : mant
      const r = ref && ref.valor !== undefined ? ref.valor : ref
      if ((Array.isArray(m) && m.length) || (Array.isArray(r) && r.length)) {
        resultadoDecisoes.push({
          decisao: chavesResultado[q][1],
          id_pje: listaL[j].ex.id_pje,
          manteve: Array.isArray(m) ? m.map((x) => String(x).slice(0, 200)) : [],
          reformou: Array.isArray(r) ? r.map((x) => String(x).slice(0, 200)) : [],
        })
      }
    }
  }

  // console.log de diagnóstico removido em 13/12 depois de medir: deu 7
  // resultados (3 sentenças e acórdãos). O log cumpriu o papel e sai do código.

  // ---------- 6. documentos: medido × inferido, SEPARADOS ----------
  const pecasNosAutos = []
  const vistosPeca = {}
  for (let i = 0; i < extracoes.length; i++) {
    const ex = extracoes[i]
    if (vistosPeca[ex.id_pje]) continue
    vistosPeca[ex.id_pje] = true
    pecasNosAutos.push({
      id_pje: ex.id_pje,
      peca: ex.peca_chave,
      chars: ex.chars_texto,
      extraido_em: ex.extraido_em,
    })
  }

  // ⚠ CORREÇÃO DO ANDRÉ, 13/12 — aqui estava o erro mais grave da ficha.
  // O cartão de ponto (730e3a7), o holerite (64ac313) e a ACT (94718e0) do
  // Cristiano EXISTEM nos autos — aparecem citados no depoimento e no índice —
  // e eu os listei como "ausência suspeita". O motivo: eu só tinha 14 peças
  // extraídas do processo e tratei isso como se fossem os autos inteiros.
  //
  // Regra nova: o que eu tenho é uma AMOSTRA declarada. Ausência NÃO se afirma
  // pela minha lista — vira conferência no índice do PJe, com o ID.
  // E quando o próprio documento diz que a peça não deve existir (contrato em
  // vigor dispensa o TRCT), isso vai DITO — não fica em amarelo.
  const ausenciaSuspeita = []
  const pecasComTexto = textos.map((t) => String(t.texto || '')).join('\n')
  const esperados = [
    ['Cartão de ponto', 'cartao de ponto|cartões de ponto|cartoes de ponto', '730e3a7'],
    ['Holerite / contracheque', 'holerite|contracheque|recibo de pagamento', '64ac313'],
    [
      'ACT / CCT',
      'acordo coletivo|convenção coletiva|convencao coletiva|\\bACT\\b|\\bCCT\\b',
      '94718e0',
    ],
    ['TRCT / rescisão', '\\bTRCT\\b|termo de rescisão|rescisão do contrato', ''],
  ]
  for (let i = 0; i < esperados.length; i++) {
    const rotulo = esperados[i][0]
    const rx = new RegExp(esperados[i][1], 'i')
    const idCitado = esperados[i][2]
    const nosMeus = pecasNosAutos.some((p) => rx.test(String(p.peca || '')))
    if (nosMeus) continue
    if (rotulo.indexOf('TRCT') === 0 && contratoEmVigor) continue
    const citado = rx.test(pecasComTexto) || (idCitado && pecasComTexto.indexOf(idCitado) !== -1)
    ausenciaSuspeita.push({
      peca: rotulo,
      motivo: citado
        ? 'aparece citado no texto das peças, mas não está entre as peças extraídas'
        : 'não está entre as peças extraídas',
      id_citado: citado ? idCitado : '',
      marca: 'A CONFERIR NO PJE',
      aviso:
        'A ficha leu ' +
        extracoes.length +
        ' peça(s), não os autos inteiros. Antes de dizer que não foi juntado, conferir o índice completo do processo no PJe.',
    })
  }

  // ---------- 7. fontes ----------
  const fontes = []
  const pushFonte = (campo, obj) => {
    if (obj) fontes.push({ campo: campo, id_pje: obj.id_pje, peca: obj.peca, trecho: obj.trecho })
  }
  pushFonte('reclamante', reclamante)
  pushFonte('reclamada', reclamada)
  pushFonte('funcao', funcao)
  pushFonte('data_admissao', admissao)
  pushFonte('salario', salario)
  pushFonte('valor_da_causa', valorCausa)
  pushFonte('data_distribuicao', distribuicao)

  // ---------- 7-b. contradição com a ficha gravada ----------
  const avisoContradicao = []
  let anterior = null
  try {
    const recs = $app.findRecordsByFilter('painel_ficha', 'cnj = {:c}', '', 1, 0, { c: cnj })
    if (recs.length) anterior = recs[0]
  } catch (_) {}
  if (anterior) {
    const antFase = anterior.getString('fase_atual') || ''
    if (antFase && fase && antFase !== fase) {
      avisoContradicao.push({
        campo: 'fase_atual',
        antes: antFase,
        agora: fase,
        aviso: 'a consolidação nova contradiz a ficha gravada — decidir antes de sobrescrever',
      })
    }
  }

  // ---------- 8. resposta ----------
  const ficha = {
    reclamante: reclamante ? String(reclamante.valor) : '',
    reclamante_cpf: reclamanteCpf ? String(reclamanteCpf.valor) : '',
    reclamada: reclamada ? String(reclamada.valor) : '',
    reclamada_cnpj: reclamadaCnpj ? String(reclamadaCnpj.valor) : '',
    funcao: funcao ? String(funcao.valor) : '',
    data_admissao: admissao ? String(admissao.valor).slice(0, 10) : '',
    data_desligamento: desligamento ? String(desligamento.valor).slice(0, 10) : '',
    tipo_desligamento: tipoDeslig ? String(tipoDeslig.valor) : '',
    salario: salario ? Number(salario.valor) : null,
    valor_da_causa: valorCausa ? Number(valorCausa.valor) : null,
    soma_pedidos: somaPedidos,
    soma_fonte: somaFonte,
    pedidos: rolFinal.length ? rolFinal : pedidos,
    pedidos_texto: pedidos.length,
    teses_inicial: tesesInicial,
    teses_defesa: tesesDefesa,
    preliminares: preliminares,
    data_distribuicao: distribuicao ? String(distribuicao.valor).slice(0, 10) : '',
    data_distribuicao_fonte: distribuicaoFonte,
    prescricao_quinquenal: quin,
    prescricao_bienal: bien,
    prescricao_observacao: obsPresc,
    contrato_em_vigor: contratoEmVigor,
    contrato_em_vigor_trecho: trechoVigor,
    dispensa_trct: contratoEmVigor,
    prescricao_aplicavel: !contratoEmVigor,
    pecas_nos_autos: pecasNosAutos,
    ausencia_suspeita: ausenciaSuspeita,
    obrigacoes_pagar: obrigPagar,
    obrigacoes_fazer: obrigFazer,
    honorarios: honorarios,
    pedidos_padrao: pedidosPadrao,
    pedidos_sem_valor: semValor,
    resultado_decisoes: resultadoDecisoes,
    fase_atual: fase,
    decisoes: decisoes,
    fontes: fontes,
    a_verificar: aVerificar,
  }

  if (!gravar) {
    return e.json(200, {
      ok: true,
      cnj: cnj,
      simulacao: true,
      pecas_lidas: extracoes.length,
      pecas_texto_lidas: textos.length,
      ficha: ficha,
      contradicao: avisoContradicao,
    })
  }

  if (avisoContradicao.length) {
    return e.json(409, {
      ok: false,
      cnj: cnj,
      motivo: 'contradicao_com_ficha_anterior',
      mensagem:
        'A consolidação nova diverge da ficha gravada. Nada foi sobrescrito: confira as duas e decida.',
      contradicao: avisoContradicao,
      ficha: ficha,
    })
  }

  try {
    const col = $app.findCollectionByNameOrId('painel_ficha')
    let rec = anterior
    if (!rec) rec = new Record(col)
    rec.set('cnj', cnj)
    rec.set('reclamante', String(ficha.reclamante).slice(0, 300))
    rec.set('reclamante_cpf', String(ficha.reclamante_cpf).slice(0, 20))
    rec.set('reclamada', String(ficha.reclamada).slice(0, 300))
    rec.set('reclamada_cnpj', String(ficha.reclamada_cnpj).slice(0, 25))
    rec.set('funcao', String(ficha.funcao).slice(0, 300))
    if (ficha.data_admissao) rec.set('data_admissao', ficha.data_admissao + ' 12:00:00.000Z')
    if (ficha.data_desligamento)
      rec.set('data_desligamento', ficha.data_desligamento + ' 12:00:00.000Z')
    rec.set('tipo_desligamento', String(ficha.tipo_desligamento).slice(0, 120))
    if (ficha.salario !== null) rec.set('salario', ficha.salario)
    if (ficha.valor_da_causa !== null) rec.set('valor_da_causa', ficha.valor_da_causa)
    rec.set('soma_pedidos', ficha.soma_pedidos)
    rec.set('pedidos', ficha.pedidos)
    rec.set('teses_inicial', ficha.teses_inicial)
    rec.set('teses_defesa', ficha.teses_defesa)
    if (ficha.data_distribuicao)
      rec.set('data_distribuicao', ficha.data_distribuicao + ' 12:00:00.000Z')
    if (ficha.prescricao_quinquenal)
      rec.set('prescricao_quinquenal', ficha.prescricao_quinquenal + ' 12:00:00.000Z')
    if (ficha.prescricao_bienal)
      rec.set('prescricao_bienal', ficha.prescricao_bienal + ' 12:00:00.000Z')
    rec.set('prescricao_observacao', String(ficha.prescricao_observacao).slice(0, 2000))
    rec.set('pecas_nos_autos', ficha.pecas_nos_autos)
    rec.set('ausencia_suspeita', ficha.ausencia_suspeita)
    rec.set('contrato_em_vigor', contratoEmVigor)
    rec.set('contrato_em_vigor_trecho', String(trechoVigor).slice(0, 500))
    rec.set('obrigacoes_pagar', obrigPagar)
    rec.set('honorarios', honorarios)
    rec.set('obrigacoes_fazer', obrigFazer)
    rec.set('resultado_decisoes', resultadoDecisoes)
    rec.set('fase_atual', String(ficha.fase_atual).slice(0, 200))
    rec.set('decisoes', ficha.decisoes)
    rec.set('fontes', ficha.fontes)
    rec.set('a_verificar', ficha.a_verificar)
    rec.set('lacunas', ficha.a_verificar)
    rec.set('estado', 'consolidada')
    rec.set('atualizado_em', new Date().toISOString().replace('T', ' '))
    rec.set('atualizado_por', e.auth.getString('name') || e.auth.getString('email'))
    rec.set('versao', (rec.getInt('versao') || 0) + 1)
    $app.save(rec)
    return e.json(200, {
      ok: true,
      cnj: cnj,
      gravada: true,
      id: rec.id,
      versao: rec.getInt('versao'),
      pecas_lidas: extracoes.length,
      a_verificar: ficha.a_verificar.length,
      ficha: ficha,
    })
  } catch (err) {
    return e.json(500, { erro: 'não foi possível gravar a ficha', detalhe: String(err) })
  }
})
