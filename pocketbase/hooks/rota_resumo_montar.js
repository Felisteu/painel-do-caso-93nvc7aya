// rota_resumo_montar.js — MONTA O RESUMO DO CASO a partir da extração do Acervo
//
// POST /backend/v1/painel/resumo/montar  { cnj, gravar? }
//
// Lê a extração já paga do Acervo (nada de IA nova aqui), monta o resumo que o
// cliente/Marli lê e, se `gravar`, salva em painel_resumos.
//
// ⚠ TRÊS CORREÇÕES DE CONTEÚDO — 15/12/2026, pedido expresso do André no
// consolidado do Meu Processo ("Corrija primeiro o resumo do Cristiano com o
// material já extraído"):
//
// 1. PRELIMINARES — contava BLOCOS que traziam o campo, e o extrator devolve um
//    bloco cujo valor é um fragmento citado ("preliminares suscitadas"). O
//    Cristiano tem 3 preliminares e o resumo dizia "4". Pior: dizia "a serem
//    apreciadas" mesmo depois de a sentença já ter julgado. Agora conta ITENS de
//    cada lista, ignora fragmento solto, e só fala em apreciação futura quando
//    não há sentença.
//
// 2. CONTRATO EM VIGOR — entrava em `proximos_passos` como se fosse providência.
//    Se consta só na inicial, é informação daquela peça, não fato de hoje.
//    Agora fica no contexto, marcado, e nunca como próximo passo.
//
// 3. AUDIÊNCIAS — entravam TODAS: o Cristiano mostrava 5, incluindo uma adiada
//    em 2022 e três "encerrada às 11h18". Agora só entra a que mudou o rumo
//    (adiada/redesignada, nomeação de perito) e o encerramento da instrução
//    como um marco único; rotina não vira linha.
//
// O que NÃO mudou: a leitura do Acervo, as fontes, a gravação, a liberação para
// a Marli e o formato do texto de conversa.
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

  // ---------- 3. partes, contrato e narrativa ----------
  const ini = blocosDe('peticao_inicial')
  let reclamante = ''
  let reclamada = ''
  let funcao = ''
  let admissao = ''
  let desligamento = ''
  let valorCausa = ''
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
    if (!valorCausa) valorCausa = String(val(ini[i].b.valor_da_causa) || '').trim()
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

  const semRepetir = (arr) => {
    const visto = {}
    const out = []
    for (let i = 0; i < arr.length; i++) {
      const k = String(arr[i].fato || '')
        .toLowerCase()
        .slice(0, 60)
      if (visto[k]) continue
      visto[k] = true
      out.push(arr[i])
    }
    return out
  }

  // SENTENÇAS — o que a sentença decidiu é marco de primeira ordem
  const sentencas = blocosDe('sentenca')
  for (let i = 0; i < sentencas.length; i++) {
    const bl = sentencas[i].b
    const disp = String(val(bl.dispositivo) || '').trim()
    const dataS = String(val(bl.data) || '').slice(0, 10)
    // resultado resumido: quantos pedidos deferidos e indeferidos
    const rp = val(bl.resultado_por_pedido)
    const arr = Array.isArray(rp) ? rp : []
    let def = 0
    let ind = 0
    const deferidos = []
    for (let j = 0; j < arr.length; j++) {
      const it = arr[j] && arr[j].valor !== undefined ? arr[j].valor : arr[j]
      if (!it || typeof it !== 'object') continue
      const nome = String(it.pedido || '').slice(0, 70)
      if (!nome) continue
      if (
        String(it.deferido_ou_indeferido || '')
          .toLowerCase()
          .indexOf('defer') === 0
      ) {
        def++
        if (deferidos.length < 2) deferidos.push(nome)
      } else ind++
    }
    let fato = 'Sentença publicada'
    if (def || ind) {
      fato += ' — ' + def + ' pedido(s) deferido(s) e ' + ind + ' indeferido(s)'
      if (deferidos.length) fato += '. Deferido: ' + deferidos.join('; ')
    } else if (disp) {
      fato += ' — ' + disp.slice(0, 140)
    }
    passos.push({ data: dataS, fato: fato, id_pje: sentencas[i].ex.id_pje })
  }

  // ACÓRDÃO do RO — o que aconteceu com o recurso
  const acordaos = blocosDe('acordao_ro')
  for (let i = 0; i < acordaos.length; i++) {
    const bl = acordaos[i].b
    const disp = String(val(bl.dispositivo) || '').trim()
    const mant = val(bl.o_que_foi_mantido)
    const reform = val(bl.o_que_foi_reformado)
    const nReform = Array.isArray(reform) ? reform.length : reform ? 1 : 0
    let fato = 'Julgamento do recurso ordinário'
    if (/negar provimento|negou provimento/i.test(disp))
      fato += ' — recurso negado, sentença mantida'
    else if (/prover|provido/i.test(disp)) fato += ' — recurso provido'
    else if (nReform) fato += ' — ' + nReform + ' ponto(s) reformado(s)'
    else if (mant) fato += ' — ' + String(Array.isArray(mant) ? mant[0] : mant).slice(0, 100)
    passos.push({
      data: String(val(bl.data) || '').slice(0, 10),
      fato: fato,
      id_pje: acordaos[i].ex.id_pje,
    })
  }

  // ADMISSIBILIDADE / subida ao TST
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

      // ⚠ SÓ ENTRA A AUDIÊNCIA QUE MUDOU O RUMO (15/12/2026).
      // "Uma audiência passada entra se tiver mudado o rumo do caso."
      //   - adiada/redesignada -> entra (e mostra a nova data)
      //   - nomeação de perito -> entra
      //   - "encerrada às HH:MM" sozinha -> rotina, NÃO entra
      const txtAta = (String(oque || '') + ' ' + String(enc || '')).toLowerCase()
      const ehAdiada = /adia|redesigna|nova data|remarcad/.test(txtAta)
      const ehPerito = /nomea[çc][ãa]o de perit|nomeou|perito/.test(txtAta)
      const ehEncerramentoRotina =
        /encerrada?\s*(a[sc]|em)?\s*\d{1,2}h/.test(txtAta) ||
        /nada mais|encerrada a instru/.test(txtAta)
      if (!ehAdiada && !ehPerito && ehEncerramentoRotina) {
        continue
      }

      const brTexto = (t) =>
        String(t)
          .replace(/^\s*#{1,6}\s*/gm, '')
          .replace(/\*\*/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .replace(/(\d{4})-(\d{2})-(\d{2})T[\d:]+/g, (_, a, m, dd) => dd + '/' + m + '/' + a)
          .replace(/(\d{4})-(\d{2})-(\d{2})/g, (_, a, m, dd) => dd + '/' + m + '/' + a)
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
  passos.sort((a, b2) => String(a.data).localeCompare(String(b2.data)))
  const passosUnicos = semRepetir(passos)

  // ---------- 5. em discussão ----------
  const emDiscussao = []
  const vistoDisc = {}
  const porDisc = (txt) => {
    const t = String(txt || '').trim()
    if (t.length < 12) return
    const k = t.toLowerCase().slice(0, 70)
    if (vistoDisc[k]) return
    vistoDisc[k] = true
    emDiscussao.push(t.slice(0, 240))
  }
  const refAc = todos('acordao_ro', 'o_que_foi_reformado')
  for (let i = 0; i < refAc.length && emDiscussao.length < 4; i++) {
    const v = refAc[i].txt
    if (Array.isArray(v)) for (let j = 0; j < v.length && emDiscussao.length < 4; j++) porDisc(v[j])
    else porDisc(v)
  }
  addFonte('em_discussao', refAc[0])
  if (!emDiscussao.length) {
    const ro = todos('recurso_ordinario', 'o_que_pede')
    for (let i = 0; i < ro.length && emDiscussao.length < 2; i++) {
      const t = String(ro[i].txt || '').trim()
      if (t.length < 12) continue
      if (
        /recebimento|autua[çc][ãa]o|formalidades|intima[çc][ãa]o do recorrido|juntada das custas/i.test(
          t,
        )
      )
        continue
      porDisc(t)
    }
  }

  // ---------- 6. pendente ----------
  const pendente = []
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
  if (preliminaresItens.length && !sentencas.length) {
    pendente.push(
      'A defesa apresentou ' +
        preliminaresItens.length +
        ' questão(ões) preliminar(es) que ainda serão apreciadas.',
    )
    addFonte('preliminares', blocosPrel[0])
  }

  // o que a sentença deixou pendente: pedidos indeferidos que subiram
  if (emDiscussao.length) {
    pendente.push('Em discussão no recurso: ' + emDiscussao.slice(0, 2).join('; ') + '.')
  }

  // ---------- 7. próximos passos ----------
  const proximos = []
  if (leituraAdmiss.length) {
    const ult = leituraAdmiss[leituraAdmiss.length - 1]
    if (/subiu para o TST/i.test(ult.conclusao)) {
      proximos.push({
        passo: 'O agravo de instrumento aguarda exame de admissibilidade e julgamento no TST',
        base: 'IN 03/93-TST — o agravo de instrumento é submetido ao TST, com contraminuta da parte contrária',
      })
    } else if (/negado na origem/i.test(ult.conclusao)) {
      proximos.push({
        passo: 'O recurso foi negado na origem; cabe conferir se houve agravo',
        base: 'decisão de admissibilidade',
      })
    }
  } else if (acordaos.length) {
    proximos.push({
      passo: 'Aguardam-se embargos de declaração ou recurso de revista',
      base: 'CLT art. 895 e art. 896 — prazo de 8 dias',
    })
  } else if (sentencas.length) {
    proximos.push({
      passo: 'Aguardam-se embargos de declaração ou recurso ordinário',
      base: 'CLT art. 897 — recurso ordinário em 8 dias da publicação',
    })
  }
  // ⚠ contrato em vigor NÃO é próximo passo (15/12/2026). É informação da
  // inicial; fica no contexto. Aqui só sai aviso para quem revisa.
  if (contratoEmVigor) {
    avisos.push({
      campo: 'contrato',
      aviso:
        'A inicial declara contrato em vigor. É informação daquela peça, não fato verificado hoje — não tratar como próximo passo.',
    })
  }
  if (!proximos.length) {
    proximos.push({ passo: 'O processo segue o curso normal', base: '' })
  }

  // ---------- 8. fase ----------
  let fase = 'Em andamento'
  if (
    leituraAdmiss.length &&
    /subiu para o TST/i.test(leituraAdmiss[leituraAdmiss.length - 1].conclusao)
  ) {
    fase = 'Em recurso para o TST — aguardando julgamento'
  } else if (acordaos.length) {
    fase = 'Em fase de recurso'
  } else if (sentencas.length) {
    fase = 'Sentença publicada'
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
  if (fatos) linhas.push('O que motivou a ação: ' + fatos.slice(0, 400))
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

  function brData(iso) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/)
    if (!m) return String(iso || '')
    return m[3] + '/' + m[2] + '/' + m[1]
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
      rec.set('estado', avisos.length ? 'a_verificar' : 'atualizado')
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
