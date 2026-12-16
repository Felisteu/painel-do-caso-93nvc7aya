// rota_resumo_montar.js — MONTA O RESUMO DO CASO a partir da extração do Acervo
//
// POST /backend/v1/painel/resumo/montar  { cnj, gravar? }
//
// Lê a extração já paga do Acervo (nada de IA nova), monta o resumo que o
// cliente/Marli lê e, se `gravar`, salva em painel_resumos.
//
// ⚠ CORREÇÕES DE 15/12/2026 — pedido expresso do André no consolidado do
// Meu Processo ("Corrija primeiro o resumo do Cristiano com o material já
// extraído"). Todas medidas contra o Cristiano antes de publicar:
//
// 1. PRELIMINARES contadas por ITEM, não por bloco. O extrator devolve um bloco
//    com um fragmento citado ("preliminares suscitadas") e ele entrava na conta:
//    o Cristiano tem 3 e o resumo dizia 4. E não se fala mais em "a serem
//    apreciadas" quando já há sentença.
// 2. CONTRATO EM VIGOR saiu dos "próximos passos". Se consta só na inicial, é
//    informação daquela peça — fica no contexto marcada e vira aviso, nunca
//    providência.
// 3. AUDIÊNCIAS: só entra a que mudou o rumo (adiada/redesignada, nomeação de
//    perito). Encerramento de rotina ("encerrada às 11h18", "nada mais") não é
//    marco. Antes o Cristiano mostrava 5 audiências, três delas rotina.
// 4. "[object Object]" em "em discussão": o extrator devolve objeto e o
//    String(objeto) ia para o texto do cliente. Agora desembrulha.
// 5. ACÓRDÃO e SENTENÇA agrupados por PEÇA. O mesmo julgamento gerava vários
//    blocos e virava 3 marcos repetidos. Regra: um fato por peça.
//
// O que NÃO mudou: a leitura do Acervo, as fontes, a gravação, a liberação para
// a Marli, o formato do texto de conversa e a autorização (Admin/Advogado).

routerAdd('POST', '/backend/v1/painel/resumo/montar', (e) => {
  if (!e.auth || !e.auth.id) return e.json(401, { erro: 'não autenticado' })
  const nivel = e.auth.getString('nivel') || ''
  if (nivel !== 'Admin' && nivel !== 'Advogado') {
    return e.json(403, { erro: 'só advogado monta o resumo' })
  }
  const b = (e.requestInfo() && e.requestInfo().body) || {}
  const cnj = String(b.cnj || '').trim()
  const gravar = b.gravar === true
  if (!cnj) return e.json(400, { erro: 'cnj obrigatório' })

  const hubTok = String(e.request.header.get('X-Hub-Token') || '')
    .replace(/^Bearer\s+/i, '')
    .trim()

  // ---------- 1. a extração, do Acervo ----------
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
    else return e.json(502, { erro: 'o Acervo respondeu ' + r.statusCode })
  } catch (err) {
    return e.json(502, { erro: 'falha ao ler o Acervo: ' + String(err) })
  }

  const ex = leitura.extracoes || []
  const textos = leitura.textos || []
  if (!ex.length) {
    return e.json(200, {
      ok: true,
      cnj: cnj,
      sem_extracao: true,
      mensagem: 'Nenhuma peça extraída. Sem peça não há resumo — e não se inventa.',
    })
  }

  // ---------- 2. utilidades ----------
  const blocosDe = (chave) => {
    const out = []
    for (let i = 0; i < ex.length; i++) {
      if (ex[i].peca_chave !== chave) continue
      const arr = (ex[i].dados || {}).partes || []
      for (let j = 0; j < arr.length; j++) out.push({ b: arr[j], ex: ex[i] })
    }
    return out
  }
  const val = (campo) => {
    if (!campo || typeof campo !== 'object') return campo
    if (campo.valor !== undefined) return campo.valor
    return campo
  }
  const todos = (chave, campo) => {
    const out = []
    const bs = blocosDe(chave)
    for (let i = 0; i < bs.length; i++) {
      const v = val(bs[i].b[campo])
      if (v === null || v === undefined || v === '') continue
      out.push({ txt: v, id_pje: bs[i].ex.id_pje })
    }
    return out
  }
  const textosPorPeca = {}
  for (let i = 0; i < textos.length; i++) textosPorPeca[textos[i].id_pje] = textos[i].texto || ''

  const fontes = []
  const addFonte = (campo, item) => {
    if (!item) return
    fontes.push({ campo: campo, id_pje: item.id_pje, trecho: String(item.txt || '').slice(0, 120) })
  }
  const avisos = []
  const brData = (iso) => {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/)
    if (!m) return String(iso || '')
    return m[3] + '/' + m[2] + '/' + m[1]
  }
  const brTexto = (t) =>
    String(t)
      .replace(/^\s*#{1,6}\s*/gm, '')
      .replace(/\*\*/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/(\d{4})-(\d{2})-(\d{2})T[\d:]+/g, (_, a, m, dd) => dd + '/' + m + '/' + a)
      .replace(/(\d{4})-(\d{2})-(\d{2})/g, (_, a, m, dd) => dd + '/' + m + '/' + a)

  // ---------- 3. partes, contrato e narrativa ----------
  const ini = blocosDe('peticao_inicial')
  let reclamante = ''
  let reclamada = ''
  let funcao = ''
  let admissao = ''
  let desligamento = ''
  let vara = ''
  let comarca = ''
  let dataDistrib = ''
  let fatos = ''
  const partesObj = ini.length ? ini[0].b.partes : null
  if (partesObj) {
    const r1 = val(partesObj.reclamante)
    if (r1 && typeof r1 === 'object') reclamante = String(r1.nome || '').trim()
    else if (r1) reclamante = String(r1).trim()
    const r2 = val(partesObj.reclamada)
    if (r2 && typeof r2 === 'object') reclamada = String(r2.nome || '').trim()
    else if (r2) reclamada = String(r2).trim()
  }
  for (let i = 0; i < ini.length; i++) {
    if (!funcao) funcao = String(val(ini[i].b.funcao) || '').trim()
    if (!admissao) admissao = String(val(ini[i].b.data_admissao) || '').trim()
    if (!desligamento) desligamento = String(val(ini[i].b.data_desligamento) || '').trim()
    if (!vara) vara = String(val(ini[i].b.vara) || '').trim()
    if (!comarca) comarca = String(val(ini[i].b.comarca) || '').trim()
    if (!dataDistrib) dataDistrib = String(val(ini[i].b.data_de_distribuicao) || '').trim()
    if (!fatos) fatos = String(val(ini[i].b.fatos_principais) || '').trim()
  }
  addFonte(
    'partes',
    ini.length ? { txt: reclamante + ' × ' + reclamada, id_pje: ini[0].ex.id_pje } : null,
  )
  addFonte('fatos', todos('peticao_inicial', 'fatos_principais')[0])

  // contrato em vigor: SÓ como declaração da inicial (não é fato de hoje)
  const textoIni = textosPorPeca[ini.length ? ini[0].ex.id_pje : ''] || ''
  const mVigor =
    /contrato de trabalho [^.]{0,80}(?:se encontra|permanece|est[áa]|continua) em (?:vigor|curso)/i.exec(
      textoIni,
    ) || /contrato .{0,40}(?:em vigor|vigente)/i.exec(textoIni)
  const contratoEmVigor = !!mVigor

  // ---------- 4. linha do tempo (o que aconteceu) ----------
  const passos = []
  if (dataDistrib) {
    passos.push({
      data: dataDistrib.slice(0, 10),
      fato: 'Ação ajuizada' + (vara ? ' na ' + vara : '') + (comarca ? ' — ' + comarca : ''),
      id_pje: ini.length ? ini[0].ex.id_pje : '',
    })
  }

  const semRepetir = (lista) => {
    const vistos = {}
    const out = []
    for (let i = 0; i < lista.length; i++) {
      const k = String(lista[i].txt || lista[i].fato || '')
        .trim()
        .toLowerCase()
        .slice(0, 90)
      if (!k || vistos[k]) continue
      vistos[k] = true
      out.push(lista[i])
    }
    return out
  }
  const sentencas = blocosDe('sentenca')
  const ehSentenca = (t) => {
    const s = String(t || '').toLowerCase()
    if (!s) return false
    return (
      s.indexOf('julgo') !== -1 ||
      s.indexOf('condeno') !== -1 ||
      s.indexOf('acolho') !== -1 ||
      s.indexOf('defiro o pedido') !== -1 ||
      s.indexOf('ante o exposto') !== -1 ||
      s.indexOf('resolvo') !== -1
    )
  }
  // ⚠ 15/12: a mesma sentença gera vários blocos (um por trecho do PDF). Como
  // muitos não têm data, cada bloco virava um marco e o cliente via "Sentença
  // publicada" 3 vezes. Agrupa por PEÇA: uma sentença = um marco.
  const sentPorPeca = {}
  for (let i = 0; i < sentencas.length; i++) {
    const idp = String(sentencas[i].ex.id_pje || '')
    const disp = val(sentencas[i].b.dispositivo)
    if (!ehSentenca(disp)) continue
    const tam = String(disp || '').length
    if (!sentPorPeca[idp] || tam > String(sentPorPeca[idp].disp || '').length) {
      sentPorPeca[idp] = { b: sentencas[i].b, ex: sentencas[i].ex, disp: disp }
    }
  }
  const idsSent = Object.keys(sentPorPeca)
  const sentencasUnicas = []
  for (let i = 0; i < idsSent.length; i++) sentencasUnicas.push(sentPorPeca[idsSent[i]])
  // ⚠ 15/12 (2ª correção, a partir do Ludival): a sentença entrava como
  // "julgou os pedidos da inicial" — o cliente lia que houve sentença e não
  // sabia o RESULTADO, que é a única coisa que ele quer saber. O extrator já
  // traz `resultado_por_pedido` (deferido/indeferido + valor); agora isso vira
  // o fato. A sentença DOS EMBARGOS é reconhecida pelo nome da peça e não se
  // confunde com a sentença de mérito.
  // ⚠ 15/12 (3ª correção, a partir do Cristiano): a peça rotulada `sentenca`
  // mistura SENTENÇA DE MÉRITO e SENTENÇA DOS EMBARGOS. No Cristiano a
  // "Sentença.pdf" (16 pg) é o mérito de 22/10/2024 e a "Sentença.pdf" (3 pg)
  // de 16/11/2024 é a decisão dos embargos — as duas com a mesma chave, e as
  // duas viravam "deferiu FGTS" ou "deferiu periculosidade" conforme o bloco
  // escolhido. Agora o resultado é juntado de TODOS os blocos da peça e o tipo
  // é decidido pelo texto do dispositivo.
  const proveitoDaSentenca = (blocos) => {
    const def = []
    const ind = []
    let total = 0
    const vistosD = {}
    const vistosI = {}
    let textoDisp = ''
    for (let z = 0; z < blocos.length; z++) {
      const bl = blocos[z]
      const dv = String(val(bl.dispositivo) || '')
      if (dv.length > textoDisp.length) textoDisp = dv
      const arr = val(bl.resultado_por_pedido)
      const itens = Array.isArray(arr) ? arr : arr ? [arr] : []
      for (let i = 0; i < itens.length; i++) {
        const it = itens[i]
        if (!it || typeof it !== 'object') continue
        const r = String(val(it.deferido_ou_indeferido) || '').toLowerCase()
        const p = String(val(it.pedido) || '').trim()
        const v = Number(val(it.valor) || 0)
        if (!p) continue
        const k = p.toLowerCase().slice(0, 60)
        if (r.indexOf('def') === 0 || r.indexOf('proced') === 0) {
          if (vistosD[k]) continue
          vistosD[k] = true
          def.push(p + (v ? ' (R$ ' + v.toFixed(2) + ')' : ''))
          total += v
        } else if (r.indexOf('inde') === 0 || r.indexOf('improced') === 0) {
          if (vistosI[k]) continue
          vistosI[k] = true
          ind.push(p)
        }
      }
    }
    return { def: def, ind: ind, total: total, texto: textoDisp }
  }
  const ehEmbargosTexto = (t) =>
    /embargos de declara[cç][aã]o|conhe[cç]o dos embargos|sanando.{0,40}v[ií]cios/i.test(
      String(t || ''),
    )
  const dataVista = {}
  for (let i = 0; i < sentencasUnicas.length; i++) {
    const ex = sentencasUnicas[i].ex
    const blocosDaPeca = []
    for (let z = 0; z < sentencas.length; z++) {
      if (String(sentencas[z].ex.id_pje || '') !== String(ex.id_pje || '')) continue
      blocosDaPeca.push(sentencas[z].b)
    }
    // data mais confiável: a do bloco que tem data de assinatura/publicação
    let d = ''
    for (let z = 0; z < blocosDaPeca.length; z++) {
      const dd = String(val(blocosDaPeca[z].data) || '').slice(0, 10)
      if (dd && dd.length === 10) {
        if (!d || dd > d) d = dd
      }
    }
    const chave = d || ex.id_pje
    if (dataVista[chave]) continue
    dataVista[chave] = true
    const rp = proveitoDaSentenca(blocosDaPeca)
    const nomePeca = String(ex.nome_arquivo || '').toLowerCase()
    const ehEmbargos =
      nomePeca.indexOf('embargos') !== -1 ||
      ehEmbargosTexto(rp.texto) ||
      ehEmbargosTexto(String(val(sentencasUnicas[i].b.dispositivo) || ''))
    let fato
    if (ehEmbargos) {
      fato = 'Decisão dos embargos de declaração publicada'
      if (rp.def.length) fato += ' — acolheu em parte: ' + rp.def.slice(0, 2).join('; ')
      else if (rp.ind.length) fato += ' — rejeitou: ' + rp.ind.slice(0, 2).join('; ')
    } else {
      fato = 'Sentença de mérito publicada'
      if (rp.def.length) {
        fato += ' — deferiu: ' + rp.def.slice(0, 4).join('; ')
        if (rp.total) fato += ' — valores somando R$ ' + rp.total.toFixed(2)
        if (rp.ind.length) fato += ' — indeferiu: ' + rp.ind.slice(0, 2).join('; ')
      } else if (rp.ind.length) {
        fato += ' — indeferiu: ' + rp.ind.slice(0, 3).join('; ')
      } else {
        fato += ' — o resultado precisa ser conferido na peça'
      }
    }
    passos.push({ data: d, fato: fato, id_pje: ex.id_pje })
  }

  // ACÓRDÃO: um marco por PEÇA, não por bloco.
  const acordaos = blocosDe('acordao_ro')
  if (acordaos.length) {
    const porAcPeca = {}
    for (let i = 0; i < acordaos.length; i++) {
      const idp = String(acordaos[i].ex.id_pje || '')
      if (!porAcPeca[idp]) porAcPeca[idp] = []
      porAcPeca[idp].push(acordaos[i].b)
    }
    const idsAc = Object.keys(porAcPeca)
    for (let a = 0; a < idsAc.length; a++) {
      const blocosAc = porAcPeca[idsAc[a]]
      let reformou = 0
      let manteve = 0
      let dispAc = ''
      for (let i = 0; i < blocosAc.length; i++) {
        const bl = blocosAc[i]
        const r = val(bl.o_que_foi_reformado)
        const m = val(bl.o_que_foi_mantido)
        if (r && (Array.isArray(r) ? r.length : String(r).trim())) reformou++
        if (m && (Array.isArray(m) ? m.length : String(m).trim())) manteve++
        const d = String(val(bl.dispositivo) || '').trim()
        if (d.length > dispAc.length) dispAc = d
      }
      let fato = 'Julgamento do recurso ordinário (2ª instância)'
      if (/negar provimento|negou provimento/i.test(dispAc))
        fato += ' — recurso negado, sentença mantida'
      else if (/prover|provido/i.test(dispAc)) fato += ' — recurso provido'
      else if (reformou && !manteve) fato += ' — a decisão foi reformada'
      else if (reformou && manteve) fato += ' — parcialmente mantida e parcialmente reformada'
      else fato += ' — a sentença foi mantida'
      // ⚠ 15/12: o acórdão não tem campo `data` na extração, mas o TEXTO da peça
      // traz a sessão ("Sessão Ordinária realizada em 7 de outubro de 2026").
      // Sem data o marco ia para o topo da linha do tempo e o cliente lia o
      // julgamento ANTES da sentença. Extrai a data do texto da peça.
      let dataAc = ''
      const txtAc = textosPorPeca[idsAc[a]] || ''
      const mAc =
        /Sess[ãa]o Ordin[áa]ria realizada em (\d{1,2}) de ([a-zç]+) de (\d{4})/i.exec(txtAc) ||
        /(\d{1,2}) de ([a-zç]+) de (\d{4})/i.exec(txtAc) ||
        /(\d{1,2})\s+DE\s+([A-ZÇ]+)\s+DO\s+ANO\s+DE\s+(\d{4})/i.exec(txtAc)
      if (mAc) {
        const MESES = {
          janeiro: '01',
          fevereiro: '02',
          março: '03',
          marco: '03',
          abril: '04',
          maio: '05',
          junho: '06',
          julho: '07',
          agosto: '08',
          setembro: '09',
          outubro: '10',
          novembro: '11',
          dezembro: '12',
        }
        const mes = MESES[String(mAc[2]).toLowerCase()] || ''
        if (mes) dataAc = mAc[3] + '-' + mes + '-' + String(mAc[1]).padStart(2, '0')
      }
      passos.push({ data: dataAc, fato: fato, id_pje: idsAc[a] })
    }
  }

  // DESPACHO DE ADMISSIBILIDADE
  const admiss = blocosDe('despacho_admissibilidade')
  const leituraAdmiss = []
  for (let i = 0; i < admiss.length; i++) {
    const bl = admiss[i].b
    const idp = admiss[i].ex.id_pje
    const txt = textosPorPeca[idp] || ''
    let conclusao = String(val(bl.admitiu_ou_negou) || '').trim()
    if (!conclusao) {
      if (/submeto o exame de admissibilidade/i.test(txt) || /remetam-se os autos ao/i.test(txt)) {
        conclusao = 'o agravo de instrumento subiu para o TST'
      } else if (/nego seguimento|não admito|nao admito/i.test(txt)) {
        conclusao = 'o recurso foi negado na origem'
      } else if (/admito o recurso/i.test(txt)) {
        conclusao = 'o recurso de revista foi admitido'
      } else {
        conclusao = 'decisão publicada — o teor precisa ser conferido na peça'
      }
    }
    leituraAdmiss.push({
      conclusao: conclusao,
      data: String(val(bl.data) || '').slice(0, 10),
      id_pje: idp,
    })
    passos.push({
      data: String(val(bl.data) || '').slice(0, 10),
      fato: 'Decisão sobre subir ao TST — ' + conclusao,
      id_pje: idp,
    })
  }

  // AUDIÊNCIAS — só as que mudaram o rumo
  const chavesAta = ['ata_audiencia_inicial', 'ata_audiencia_instrucao']
  const porDataAta = {}
  for (let k = 0; k < chavesAta.length; k++) {
    const atas = blocosDe(chavesAta[k])
    for (let i = 0; i < atas.length; i++) {
      const bl = atas[i].b
      const d = String(val(bl.data) || '').slice(0, 10)
      const oque = val(bl.o_que_ficou_designado)
      const enc = val(bl.encerramento)
      const txtAta = (String(oque || '') + ' ' + String(enc || '')).toLowerCase()
      const ehAdiada = /adia|redesigna|nova data|remarcad/.test(txtAta)
      const ehPerito = /nomea[çc][ãa]o de perit|nomeou perit|peritos?:/.test(txtAta)
      const ehRotina = /encerrad|nada mais/.test(txtAta)
      if (!ehAdiada && !ehPerito && ehRotina) continue
      if (!ehAdiada && !ehPerito && !oque && !enc) continue
      const rotulo =
        chavesAta[k] === 'ata_audiencia_inicial' ? 'Audiência inicial' : 'Audiência de instrução'
      const detalhe = (oque ? brTexto(oque) : '') || (enc ? brTexto(enc) : '')
      if (d && porDataAta[d]) continue
      if (d) porDataAta[d] = true
      passos.push({
        data: d,
        fato: rotulo + (detalhe ? ' — ' + detalhe.slice(0, 140) : ''),
        id_pje: atas[i].ex.id_pje,
      })
    }
  }
  // Sem data = vai para o FIM, nunca para o começo: o cliente lia o julgamento
  // antes da sentença porque a string vazia ordenava primeiro.
  passos.sort((a, b2) => {
    const da = String(a.data || '')
    const db = String(b2.data || '')
    if (!da && !db) return 0
    if (!da) return 1
    if (!db) return -1
    return da.localeCompare(db)
  })
  const passosUnicos = semRepetir(passos)

  // ---------- 5. em discussão ----------
  const emDiscussao = []
  const vistoDisc = {}
  // ⚠ 15/12 (4ª correção, a partir do Ludival): o campo `o_que_o_trt_respondeu`
  // e o `o_que_foi_reformado` trazem a FRASE DO DISPOSITIVO ("Nego provimento",
  // "Recursos não providos"), não o ASSUNTO da discussão. O assunto está em
  // `teses_do_recurso` / `teses_de_defesa` / `o_que_foi_mantido`. Se a frase
  // começa com verbo de julgamento, ela não é assunto — serve para a linha do
  // tempo, não para "em discussão".
  const ehFraseDeDispositivo = (t) =>
    /^(nego|negar|nego-lhe|dou|dar|conhe[cç]o|rejeito|acolho|julgo|recursos? (n[ãa]o )?provid|provimento|n[ãa]o provid|negar-lhes|em negar)/i.test(
      String(t || '').trim(),
    )
  const porDisc = (txt) => {
    // objeto virava "[object Object]" no texto do cliente. Desembrulha.
    let bruto = txt
    if (bruto && typeof bruto === 'object' && !Array.isArray(bruto)) {
      bruto = bruto.valor !== undefined ? bruto.valor : bruto.texto || bruto.pedido || ''
    }
    if (Array.isArray(bruto)) {
      for (let z = 0; z < bruto.length; z++) porDisc(bruto[z])
      return
    }
    const t = String(bruto || '').trim()
    if (t.length < 12) return
    if (t === '[object Object]') return
    // "Nada a reformar" e afins não são assunto em discussão — são ausência dele.
    if (/^nada a reformar|^sem reforma|^nada a (decidir|prover)/i.test(t)) return
    // frase de dispositivo: fala do RESULTADO, não do assunto
    if (ehFraseDeDispositivo(t)) return
    // ⚠ 6ª correção (Cristiano, 15/12): "Artigo 5º, incisos XXXV..." não é
    // assunto — é fundamento legal. O cliente não entende e não é o que está
    // em discussão. Tema é o FATO em disputa ("nulidade do laudo pericial",
    // "adicional de periculosidade", "horas extras").
    if (
      /^(art\.?\s*\d|artigos?\s+\d|incisos?\b|par[áa]grafo|§|leis?\s+n|s[úu]mulas?\b|ojs?\s+\d|temas?\s+\d|orienta[çc][õo]es? jurisprudencia)/i.test(
        t,
      )
    )
      return
    const k = t.toLowerCase().slice(0, 70)
    if (vistoDisc[k]) return
    vistoDisc[k] = true
    emDiscussao.push(t.slice(0, 240))
  }
  const refAc = todos('acordao_ro', 'o_que_foi_reformado')
  for (let i = 0; i < refAc.length && emDiscussao.length < 4; i++) porDisc(refAc[i].txt)
  if (refAc.length) addFonte('em_discussao', refAc[0])

  // ⚠ 15/12 (5ª correção, Ludival): sem acórdão do RO — só dos embargos — a
  // frase do embargos fala de UM ponto e vem como parágrafo longo. O assunto
  // real do recurso está em `teses_do_recurso`, que entra ANTES do embargos.
  if (!emDiscussao.length) {
    const tesesRec = todos('recurso_ordinario', 'teses_do_recurso')
    for (let i = 0; i < tesesRec.length && emDiscussao.length < 4; i++) porDisc(tesesRec[i].txt)
    if (tesesRec.length) addFonte('em_discussao', tesesRec[0])
  }

  if (!emDiscussao.length) {
    const refEmb = todos('acordao_embargos_trt', 'o_que_o_trt_respondeu')
    for (let i = 0; i < refEmb.length && emDiscussao.length < 4; i++) porDisc(refEmb[i].txt)
    if (refEmb.length) addFonte('em_discussao', refEmb[0])
  }

  if (!emDiscussao.length) {
    const ro = todos('recurso_ordinario', 'o_que_pede')
    for (let i = 0; i < ro.length && emDiscussao.length < 2; i++) {
      // ⚠ NÃO passar por String() antes: `txt` pode ser objeto ou lista, e
      // String(objeto) vira "[object Object]" — era exatamente o que o cliente
      // lia. O porDisc já sabe desembrulhar; aqui só filtramos o boilerplate.
      const bruto = ro[i].txt
      const comoTexto =
        typeof bruto === 'string'
          ? bruto
          : Array.isArray(bruto)
            ? bruto
                .map((x) =>
                  x && typeof x === 'object' ? String(x.valor || x.pedido || '') : String(x || ''),
                )
                .join(' ')
            : bruto && typeof bruto === 'object'
              ? String(bruto.valor || bruto.pedido || bruto.texto || '')
              : ''
      if (
        /recebimento|autua[çc][ãa]o|formalidades|intima[çc][ãa]o do recorrido|juntada das custas/i.test(
          comoTexto,
        )
      )
        continue
      porDisc(bruto)
    }
  }
  // ---------- 6. pendente ----------
  const pendente = []
  // PRELIMINARES contadas por ITEM (fragmento citado não conta).
  const preliminaresItens = []
  const vistosPrel = {}
  const colherPrel = (v) => {
    const arr = Array.isArray(v) ? v : v ? [v] : []
    for (let i = 0; i < arr.length; i++) {
      const t = String(arr[i] || '').trim()
      if (t.length < 18) continue
      if (/^preliminares? suscitadas?$/i.test(t)) continue
      const k = t.toLowerCase().slice(0, 60)
      if (vistosPrel[k]) continue
      vistosPrel[k] = true
      preliminaresItens.push(t.slice(0, 200))
    }
  }
  const blocosPrel = todos('contestacao', 'preliminares')
  for (let i = 0; i < blocosPrel.length; i++) colherPrel(blocosPrel[i].txt)
  if (preliminaresItens.length && !sentencasUnicas.length) {
    pendente.push(
      'A defesa apresentou ' +
        preliminaresItens.length +
        ' questão(ões) preliminar(es) que ainda serão apreciadas.',
    )
    addFonte('preliminares', blocosPrel[0])
  }
  if (emDiscussao.length) {
    pendente.push('Em discussão no recurso: ' + emDiscussao.slice(0, 2).join('; ') + '.')
  }

  // ---------- 7. próximos passos ----------
  // acordaosTodos declarado AQUI: era usado abaixo antes de existir, o que dava
  // "Cannot access a variable before initialization" e derrubava a rota inteira
  // no Ludival (que tem acórdão). O Cristiano não quebrava porque não chega
  // nesse ramo.
  const acordaosTodos = acordaos.length + blocosDe('acordao_embargos_trt').length
  const proximos = []
  for (let i = 0; i < leituraAdmiss.length; i++) {
    const c = String(leituraAdmiss[i].conclusao || '').toLowerCase()
    if (c.indexOf('subiu para o tst') !== -1) {
      proximos.push({
        passo: 'O agravo de instrumento aguarda exame de admissibilidade e julgamento no TST',
        base: 'IN 03/93-TST — o agravo de instrumento é submetido ao TST, com contraminuta da parte contrária',
      })
      break
    }
    if (c.indexOf('negado na origem') !== -1) {
      proximos.push({
        passo: 'O recurso foi negado na origem; cabe conferir se houve agravo',
        base: 'decisão de admissibilidade',
      })
      break
    }
  }
  if (!proximos.length && acordaos.length) {
    proximos.push({
      passo: 'Aguardam-se embargos de declaração ou recurso de revista',
      base: 'CLT art. 895 e art. 896 — prazo de 8 dias',
    })
  }
  // ⚠ 15/12 (Ludival): se JÁ HÁ ACÓRDÃO, não se promete "aguardam-se embargos
  // ou recurso ordinário" — isso é erro de fato. O RO já foi julgado.
  if (!proximos.length && acordaosTodos) {
    proximos.push({
      passo:
        'O acórdão já foi publicado; cabe conferir se haverá recurso de revista ao TST (prazo de 8 dias)',
      base: 'CLT art. 896 — recurso de revista; art. 895, §1º — embargos ao TST',
    })
  }
  if (!proximos.length && sentencasUnicas.length) {
    proximos.push({
      passo: 'Aguardam-se embargos de declaração ou recurso ordinário',
      base: 'CLT art. 897 — recurso ordinário em 8 dias da publicação',
    })
  }
  if (contratoEmVigor) {
    avisos.push({
      campo: 'contrato',
      aviso:
        'A inicial declara contrato em vigor. É informação daquela peça, não fato verificado hoje — não tratar como próximo passo.',
    })
  }
  if (!proximos.length) proximos.push({ passo: 'O processo segue o curso normal', base: '' })

  // ---------- 8. fase ----------
  // ⚠ 15/12 (Ludival): a ordem estava errada. O processo tinha acórdão dos
  // embargos e aparecia como "Sentença publicada" — a sentença é de julho e o
  // TRT já julgou em outubro. A fase tem que refletir o ato MAIS RECENTE, não
  // o mais forte: acórdão > sentença. E o acórdão dos embargos conta como
  // acórdão.
  let fase = 'Em andamento'
  const ultimaAdmiss = leituraAdmiss.length ? leituraAdmiss[leituraAdmiss.length - 1] : null
  if (ultimaAdmiss && /subiu para o TST/i.test(ultimaAdmiss.conclusao)) {
    fase = 'Em recurso para o TST — aguardando julgamento'
  } else if (acordaosTodos) {
    fase = 'Julgado em 2ª instância — em fase de recurso'
  } else if (sentencasUnicas.length) {
    fase = 'Sentença publicada — aguardando recurso'
  }

  // ---------- 9. texto para conversa (é o que a Marli cita) ----------
  const linhas = []
  linhas.push('Em que pé está: ' + fase + '.')
  if (reclamante && reclamada) linhas.push('Partes: ' + reclamante + ' × ' + reclamada + '.')
  if (funcao || admissao) {
    linhas.push(
      'Contrato: ' +
        (funcao || 'função não informada') +
        (admissao ? ', desde ' + admissao : '') +
        (desligamento ? ', desligamento em ' + desligamento : '') +
        (contratoEmVigor ? ' (a inicial declara contrato em vigor)' : '') +
        '.',
    )
  }
  if (fatos) linhas.push('O que motivou a ação: ' + String(fatos).slice(0, 400))
  if (passosUnicos.length) {
    linhas.push('O que já aconteceu:')
    for (let i = 0; i < passosUnicos.length; i++) {
      const p = passosUnicos[i]
      linhas.push('  • ' + (p.data ? brData(p.data) + ' — ' : '') + p.fato)
    }
  }
  if (emDiscussao.length) {
    linhas.push('Em discussão:')
    for (let i = 0; i < emDiscussao.length; i++) linhas.push('  • ' + emDiscussao[i])
  }
  if (pendente.length) {
    linhas.push('O que falta:')
    for (let i = 0; i < pendente.length; i++) linhas.push('  • ' + pendente[i])
  }
  if (proximos.length) {
    linhas.push('Próximos passos prováveis:')
    for (let i = 0; i < proximos.length; i++) {
      linhas.push(
        '  • ' + proximos[i].passo + (proximos[i].base ? ' (' + proximos[i].base + ')' : ''),
      )
    }
  }

  const resumo = {
    cnj: cnj,
    fase_caso: fase,
    status_curto: linhas[0] + (emDiscussao.length ? ' Em discussão: ' + emDiscussao[0] + '.' : ''),
    o_que_aconteceu: passosUnicos
      .map((p) => (p.data ? brData(p.data) + ' — ' : '') + p.fato)
      .join('\n'),
    em_discussao: emDiscussao.join('\n'),
    o_que_pendente: pendente.join('\n'),
    proxima_providencia: proximos.length ? proximos[0].passo : '',
    proximos_passos: proximos,
    resumo_conversa: linhas.join('\n'),
    fontes: fontes,
    avisos: avisos,
    contrato_em_vigor: contratoEmVigor,
    sem_extracao: false,
  }

  // ---------- 10. grava ----------
  if (gravar) {
    try {
      const col = $app.findCollectionByNameOrId('painel_resumos')
      let rec = null
      try {
        rec = $app.findFirstRecordByData('painel_resumos', 'cnj', cnj)
      } catch (_) {}
      if (!rec) rec = new Record(col)
      rec.set('cnj', cnj)
      rec.set('fase_caso', resumo.fase_caso)
      rec.set('status_curto', resumo.status_curto)
      rec.set('o_que_aconteceu', resumo.o_que_aconteceu)
      rec.set('em_discussao', resumo.em_discussao)
      rec.set('o_que_pendente', resumo.o_que_pendente)
      rec.set('proxima_providencia', resumo.proxima_providencia)
      rec.set('proximos_passos', resumo.proximos_passos)
      rec.set('resumo_conversa', resumo.resumo_conversa)
      rec.set('fontes', resumo.fontes)
      // ⚠ 15/12: o aviso de "contrato em vigor" NÃO é defeito de dados — é a
      // inicial declarando contrato vigente, o que é normal. Só vira
      // `a_verificar` quando há falta REAL de base.
      const faltaBaseReal = avisos.some(function (a) {
        return a && a.campo !== 'contrato'
      })
      rec.set('estado', faltaBaseReal ? 'a_verificar' : 'atualizado')
      rec.set('atualizado_por', String(e.auth.getString('name') || e.auth.id))
      rec.set('atualizado_em', new Date().toISOString())
      $app.save(rec)
      resumo.registro_id = rec.id
    } catch (err) {
      return e.json(500, { erro: 'não foi possível gravar o resumo', detalhe: String(err) })
    }
  }

  return e.json(200, { ok: true, resumo: resumo })
})
