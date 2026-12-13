// rota_resumo_montar.js — monta o RESUMO DO CASO a partir da extração (13/12/2026)
//
// Decisão do André (13/12):
//  · o resumo fica no Menu do Processo, o advogado consulta rápido;
//  · vai para o Meu Processo, mas o CLIENTE NUNCA LÊ;
//  · quem lê para o cliente é a MARLI.
//
// O resumo tem de ser SEGURO para o cliente ouvir: sem valor, honorário, tese
// íntima ou avaliação de risco. O que é de advogado fica na FICHA (painel_ficha).
//
// CUSTO ZERO: monta da extração já paga, lendo campo próprio de cada peça
// (fatos_principais, dispositivo, o_que_foi_reformado, o_que_ficou_designado).
// Não chama IA.
//
// ⚠ JSVM: TODA a lógica inline no callback. Função no topo NÃO é visível —
// o build acusou isso em 13/12 (hook scoping error). Por isso: uma rota só.
//
// POST /backend/v1/painel/resumo/montar  { cnj, gravar }
//
// ⚠ Uma rota por arquivo (defeito conhecido de handler órfão).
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

  // ---------- 2. utilidades (inline) ----------
  const blocosDe = (chave) => {
    const out = []
    for (let i = 0; i < ex.length; i++) {
      if (ex[i].peca_chave !== chave) continue
      const arr = (ex[i].dados || {}).partes || []
      for (let j = 0; j < arr.length; j++) out.push({ b: arr[j], ex: ex[i] })
    }
    return out
  }
  const val = (v) => {
    if (v === null || v === undefined) return ''
    if (typeof v === 'object' && !Array.isArray(v)) return v.valor === undefined ? '' : v.valor
    return v
  }
  const trecho = (v) => (v && typeof v === 'object' ? v.trecho || '' : '')
  const primeiro = (chave, campo) => {
    const l = blocosDe(chave)
    for (let i = 0; i < l.length; i++) {
      const v = l[i].b[campo]
      const x = val(v)
      if (x !== '' && x !== null) return { valor: x, trecho: trecho(v), id_pje: l[i].ex.id_pje }
    }
    return null
  }
  const todos = (chave, campo) => {
    const out = []
    const l = blocosDe(chave)
    for (let i = 0; i < l.length; i++) {
      const v = l[i].b[campo]
      const arr = Array.isArray(v) ? v : val(v)
      if (Array.isArray(arr)) {
        for (let j = 0; j < arr.length; j++)
          out.push({ txt: String(arr[j] || ''), id_pje: l[i].ex.id_pje })
      } else if (typeof arr === 'string' && arr) {
        out.push({ txt: arr, id_pje: l[i].ex.id_pje })
      }
    }
    return out
  }
  const br = (s) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''))
    return m ? m[3] + '/' + m[2] + '/' + m[1] : String(s || '')
  }

  const fontes = []
  const addFonte = (campo, obj) => {
    if (obj && obj.id_pje)
      fontes.push({
        campo: campo,
        id_pje: obj.id_pje,
        trecho: String(obj.trecho || '').slice(0, 300),
      })
  }
  const avisos = []

  // ---------- 3. partes, contrato e narrativa ----------
  const ini = 'peticao_inicial'
  const bIni = blocosDe(ini)
  let reclamante = ''
  let reclamada = ''
  if (bIni.length) {
    const r = bIni[0].b
    if (r.reclamante && r.reclamante.nome) reclamante = String(r.reclamante.nome.valor || '')
    if (r.reclamada && r.reclamada.nome) reclamada = String(r.reclamada.nome.valor || '')
  }
  const funcao = primeiro(ini, 'funcao')
  const admissao = primeiro(ini, 'data_admissao')
  const desligamento = primeiro(ini, 'data_desligamento')
  const fatos = primeiro(ini, 'fatos_principais')
  addFonte('fatos', fatos)

  const textoIni = textos
    .filter((t) => String(t.peca_chave || '') === ini)
    .map((t) => String(t.texto || ''))
    .join('\n')
  const mVigor =
    /contrato de trabalho [^.]{0,80}(?:se encontra|permanece|est[áa]|continua) em (?:vigor|curso)/i.exec(
      textoIni,
    )
  const contratoEmVigor = !!mVigor

  // ---------- 4. o que aconteceu, em ordem ----------
  const passos = []
  const sentencas = blocosDe('sentenca')
  for (let i = 0; i < sentencas.length; i++) {
    const b = sentencas[i].b
    const d = val(b.data)
    const disp = val(b.dispositivo)
    if (d || disp) {
      passos.push({
        data: String(d || '').slice(0, 10),
        fato: 'Sentença' + (disp ? ': ' + String(disp).slice(0, 260) : ''),
        id_pje: sentencas[i].ex.id_pje,
      })
    }
  }
  const acordaos = blocosDe('acordao_ro')
  for (let i = 0; i < acordaos.length; i++) {
    const b = acordaos[i].b
    const mant = val(b.o_que_foi_mantido)
    const ref = val(b.o_que_foi_reformado)
    passos.push({
      data: '',
      fato:
        'Acórdão do recurso ordinário' +
        (ref ? ' — reformou: ' + String(ref).slice(0, 200) : '') +
        (mant ? ' — manteve: ' + String(mant).slice(0, 160) : ''),
      id_pje: acordaos[i].ex.id_pje,
    })
  }
  const admiss = blocosDe('despacho_admissibilidade')
  for (let i = 0; i < admiss.length; i++) {
    const b = admiss[i].b
    passos.push({
      data: String(val(b.data) || '').slice(0, 10),
      fato:
        'Despacho de admissibilidade — ' +
        String(val(b.admitiu_ou_negou) || 'decidido').slice(0, 60) +
        (val(b.o_que_determina) ? ': ' + String(val(b.o_que_determina)).slice(0, 160) : ''),
      id_pje: admiss[i].ex.id_pje,
    })
  }
  const atas = blocosDe('ata_audiencia_inicial')
  for (let i = 0; i < atas.length; i++) {
    const b = atas[i].b
    passos.push({
      data: String(val(b.data) || '').slice(0, 10),
      fato:
        'Audiência inicial' +
        (val(b.o_que_ficou_designado)
          ? ' — ' + String(val(b.o_que_ficou_designado)).slice(0, 160)
          : ''),
      id_pje: atas[i].ex.id_pje,
    })
  }
  passos.sort((a, b) => String(a.data).localeCompare(String(b.data)))

  // ---------- 5. em discussão e pendente ----------
  const emDiscussao = []
  const pedeRO = todos('recurso_ordinario', 'o_que_pede')
  for (let i = 0; i < pedeRO.length; i++) emDiscussao.push(String(pedeRO[i].txt).slice(0, 300))
  const tesesRec = todos('recurso_ordinario', 'teses_do_recurso')
  for (let i = 0; i < tesesRec.length && emDiscussao.length < 8; i++)
    emDiscussao.push(String(tesesRec[i].txt).slice(0, 220))
  addFonte('em_discussao', pedeRO[0])

  const pendente = []
  const preliminares = todos('contestacao', 'preliminares')
  if (preliminares.length) {
    pendente.push(
      'A defesa apresentou ' +
        preliminares.length +
        ' questão(ões) preliminar(es) a serem apreciadas.',
    )
  }
  for (let i = 0; i < sentencas.length; i++) {
    const rp = sentencas[i].b.resultado_por_pedido
    const arr = Array.isArray(rp) ? rp : val(rp)
    if (Array.isArray(arr) && arr.length) {
      pendente.push(
        'A sentença apreciou ' + arr.length + ' pedido(s); o restante segue o curso do recurso.',
      )
      break
    }
  }

  // ---------- 6. fase e próximos passos prováveis ----------
  const temAdmiss = admiss.length > 0
  const temAcordao = acordaos.length > 0
  const temSentenca = sentencas.length > 0
  let fase = ''
  if (temAdmiss) fase = 'Em recurso para o TST — a admissibilidade já foi decidida'
  else if (temAcordao) fase = 'Em segunda instância — o recurso ordinário já foi julgado'
  else if (temSentenca) fase = 'Em primeira instância — já houve sentença'
  else fase = 'Processo em andamento'

  const proximos = []
  if (temAdmiss) {
    const admitiu = String(val(admiss[0].b.admitiu_ou_negou) || '').toLowerCase()
    if (admitiu.indexOf('neg') !== -1 || admitiu.indexOf('não') !== -1) {
      proximos.push({
        passo: 'Aguarda-se o agravo de instrumento ou o trânsito do processo',
        base: 'CLT art. 896 § 5º — negada a admissibilidade, cabe agravo de instrumento no prazo de 8 dias',
      })
    } else {
      proximos.push({
        passo: 'O recurso segue para julgamento no TST',
        base: 'CLT art. 896 — admitido o recurso, os autos sobem e aguardam pauta',
      })
    }
  } else if (temAcordao) {
    proximos.push({
      passo: 'Aguardam-se embargos de declaração ou recurso de revista',
      base: 'CLT art. 895 e art. 896 — prazo de 8 dias',
    })
  } else if (temSentenca) {
    proximos.push({
      passo: 'Aguardam-se embargos de declaração ou recurso ordinário',
      base: 'CLT art. 897 — recurso ordinário em 8 dias da publicação da sentença',
    })
  }
  if (contratoEmVigor) {
    proximos.push({
      passo:
        'O contrato continua em vigor — não há, por isso, rescisão contratual nem liberação de FGTS neste momento',
      base: 'a própria petição inicial declara que o contrato se encontra em vigor',
    })
  }
  if (!proximos.length) proximos.push({ passo: 'O processo segue o curso normal', base: '' })

  if (!contratoEmVigor && !desligamento) {
    avisos.push({
      campo: 'contrato',
      aviso:
        'A inicial não declara contrato em vigor nem traz data de desligamento — conferir a narrativa antes de liberar.',
    })
  }

  // ---------- 7. texto para conversa ----------
  const linhas = []
  linhas.push('Em que pé está: ' + fase + '.')
  if (reclamante && reclamada) linhas.push('Partes: ' + reclamante + ' × ' + reclamada + '.')
  if (funcao || admissao) {
    linhas.push(
      'Contrato: ' +
        (funcao ? String(funcao.valor) : 'função não informada') +
        (admissao ? ', desde ' + br(String(admissao.valor)) : '') +
        (contratoEmVigor ? ', ainda em vigor' : '') +
        '.',
    )
  }
  if (fatos && String(fatos.valor))
    linhas.push('O que motivou a ação: ' + String(fatos.valor).slice(0, 500))
  if (passos.length) {
    linhas.push('O que já aconteceu:')
    for (let i = 0; i < passos.length && i < 8; i++)
      linhas.push('  • ' + (passos[i].data ? br(passos[i].data) + ' — ' : '') + passos[i].fato)
  }
  if (emDiscussao.length) {
    linhas.push('Em discussão:')
    for (let i = 0; i < emDiscussao.length && i < 5; i++) linhas.push('  • ' + emDiscussao[i])
  }
  if (pendente.length) {
    linhas.push('Ainda pendente:')
    for (let i = 0; i < pendente.length && i < 5; i++) linhas.push('  • ' + pendente[i])
  }
  linhas.push('Próximos passos prováveis:')
  for (let i = 0; i < proximos.length; i++)
    linhas.push(
      '  • ' + proximos[i].passo + (proximos[i].base ? ' (' + proximos[i].base + ')' : ''),
    )

  const resumo = {
    fase_caso: fase,
    o_que_aconteceu: passos.map((p) => (p.data ? br(p.data) + ' — ' : '') + p.fato).join('\n'),
    em_discussao: emDiscussao.join('\n'),
    o_que_pendente: pendente.join('\n'),
    proxima_providencia: proximos.length ? proximos[0].passo : '',
    proxima_data: '',
    proximos_passos: proximos,
    resumo_conversa: linhas.join('\n'),
    fontes: fontes,
    avisos: avisos,
    pecas_lidas: ex.length,
    contrato_em_vigor: contratoEmVigor,
  }

  if (!gravar) return e.json(200, { ok: true, cnj: cnj, simulacao: true, resumo: resumo })

  try {
    const col = $app.findCollectionByNameOrId('painel_resumos')
    let rec = null
    const achados = $app.findRecordsByFilter('painel_resumos', 'cnj = {:c}', '', 1, 0, { c: cnj })
    if (achados.length) rec = achados[0]
    if (!rec) rec = new Record(col)
    rec.set('cnj', cnj)
    rec.set('fase_caso', String(fase).slice(0, 300))
    rec.set('o_que_aconteceu', resumo.o_que_aconteceu.slice(0, 8000))
    rec.set('em_discussao', resumo.em_discussao.slice(0, 8000))
    rec.set('o_que_pendente', resumo.o_que_pendente.slice(0, 8000))
    rec.set('proxima_providencia', String(resumo.proxima_providencia).slice(0, 500))
    rec.set('proximos_passos', proximos)
    rec.set('resumo_conversa', resumo.resumo_conversa.slice(0, 20000))
    rec.set('fontes', fontes)
    rec.set('estado', 'montado')
    rec.set('atualizado_em', new Date().toISOString().replace('T', ' '))
    rec.set('atualizado_por', e.auth.getString('name') || e.auth.getString('email'))
    rec.set('versao', (rec.getInt('versao') || 0) + 1)
    $app.save(rec)
    return e.json(200, {
      ok: true,
      cnj: cnj,
      gravado: true,
      id: rec.id,
      versao: rec.getInt('versao'),
      avisos: avisos.length,
      resumo: resumo,
    })
  } catch (err) {
    return e.json(500, { erro: 'não foi possível gravar o resumo', detalhe: String(err) })
  }
})
