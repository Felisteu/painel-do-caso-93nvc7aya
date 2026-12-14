// rota_resumo_montar.js — monta o RESUMO DO CASO a partir da extração (13/12/2026)
//
// Decisão do André (13/12):
//  · o resumo fica no Menu do Processo, o advogado consulta rápido;
//  · vai para o Meu Processo, mas o CLIENTE NUNCA LÊ;
//  · quem lê para o cliente é a MARLI, que explica e, quando não sabe, chama a
//    equipe humana (Marli, Esther, André, Aislan assumem o chat).
//
// O resumo tem de ser SEGURO para o cliente ouvir: sem valor de causa, sem
// honorário, sem avaliação de risco. O que é de advogado fica na FICHA.
//
// CUSTO ZERO: monta da extração já paga, lendo campo próprio de cada peça.
// Não chama IA.
//
// ⚠ JSVM: TODA a lógica inline no callback. Função no topo não é visível.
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
  const val = (v) => {
    if (v === null || v === undefined) return ''
    if (typeof v === 'object' && !Array.isArray(v)) return v.valor === undefined ? '' : v.valor
    return v
  }
  const trecho = (v) => (v && typeof v === 'object' ? v.trecho || '' : '')
  // a extração devolve lista de strings, de {valor,trecho} ou de objetos com campo
  const txtDe = (item) => {
    if (item === null || item === undefined) return ''
    if (typeof item === 'string') return item
    if (typeof item === 'number') return String(item)
    if (typeof item === 'object') {
      const centro = item.valor !== undefined ? item.valor : item
      if (typeof centro === 'string') return centro
      if (typeof centro === 'number') return String(centro)
      if (centro && typeof centro === 'object') {
        const p = centro.pedido || centro.tese || centro.titulo || centro.descricao || ''
        const d = centro.deferido_ou_indeferido ? ' (' + centro.deferido_ou_indeferido + ')' : ''
        if (p) return String(p) + d
      }
    }
    return ''
  }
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
      const arr = Array.isArray(v) ? v : v && typeof v === 'object' ? v.valor : v
      if (Array.isArray(arr)) {
        for (let j = 0; j < arr.length; j++) {
          const t = txtDe(arr[j])
          if (t) out.push({ txt: t, id_pje: l[i].ex.id_pje })
        }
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

  // ---------- 4. o que já aconteceu, em ordem ----------
  const passos = []

  // SENTENÇA: a mesma peça traz vários blocos e nem todos são sentença de
  // mérito (há despacho de gratuidade e decisão de embargos). Só entra o que
  // tem dispositivo de julgar/condenar. Dedupe por data.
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
  const dataVista = {}
  for (let i = 0; i < sentencas.length; i++) {
    const bl = sentencas[i].b
    const disp = val(bl.dispositivo)
    if (!ehSentenca(disp)) continue
    const d = String(val(bl.data) || '').slice(0, 10)
    const chave = d || sentencas[i].ex.id_pje
    if (dataVista[chave]) continue
    dataVista[chave] = true
    // ⚠ CORRIGIDO 13/12: antes eu colava o DISPOSITIVO inteiro (320 chars de
    // "defiro o pedido de pagamento do adicional de periculosidade, com os
    // reflexos 13º salário, férias..."). O resumo é o ÚLTIMO STATUS e é lido
    // pelo cliente via Marli: aqui ele precisa de um FATO, não da transcrição.
    // O detalhe pedido por pedido já vive na ficha (resultado_decisoes).
    passos.push({
      data: d,
      fato: 'Sentença publicada — julgou os pedidos da inicial',
      id_pje: sentencas[i].ex.id_pje,
    })
  }

  // ACÓRDÃO: um bloco por acórdão; o que importa é o resultado.
  // ⚠ CORRIGIDO 13/12: o extrator devolve VÁRIOS blocos da mesma decisão
  // (um por peça de acórdão, com textos diferentes do mesmo julgamento) e eu
  // emitia um passo para cada — o cliente via o mesmo julgamento 3 vezes
  // ("manteve: Sentença confirmada" / "Sentença mantida" / "Nada a reformar").
  // Regra: o julgamento da 2ª instância é UM fato, não N. Também não transcrevo
  // o texto: o resumo diz o que aconteceu, a ficha diz o detalhe.
  const acordaos = blocosDe('acordao_ro')
  if (acordaos.length) {
    let reformou = 0
    let manteve = 0
    for (let i = 0; i < acordaos.length; i++) {
      const bl = acordaos[i].b
      const r = val(bl.o_que_foi_reformado)
      const m = val(bl.o_que_foi_mantido)
      if (r && (Array.isArray(r) ? r.length : String(r).trim())) reformou++
      if (m && (Array.isArray(m) ? m.length : String(m).trim())) manteve++
    }
    let fato = 'Julgamento do recurso ordinário (2ª instância)'
    if (reformou && !manteve) fato += ' — a decisão foi reformada em parte'
    else if (reformou && manteve)
      fato += ' — a decisão foi parcialmente mantida e parcialmente reformada'
    else fato += ' — a sentença foi mantida'
    passos.push({ data: '', fato: fato, id_pje: acordaos[0].ex.id_pje })
  }

  // DESPACHO DE ADMISSIBILIDADE
  // ⚠ O campo `admitiu_ou_negou` vem VAZIO neste despacho (medido 13/12), e eu
  // preenchia com "admitido" — invenção. A informação existe no TEXTO da peça:
  // "Mantenho a decisão agravada. Submeto o exame de admissibilidade do Agravo
  // de Instrumento ao TST... remetam-se os autos ao TST." Ou seja: havia um
  // agravo de instrumento, e é ele que vai subir. Ler o texto, não o campo.
  const textosPorPeca = {}
  for (let i = 0; i < textos.length; i++) {
    textosPorPeca[String(textos[i].id_pje || '')] = String(textos[i].texto || '')
  }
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

  // AUDIÊNCIAS
  const chavesAta = ['ata_audiencia_inicial', 'ata_audiencia_instrucao']
  const porDataAta = {}
  for (let k = 0; k < chavesAta.length; k++) {
    const atas = blocosDe(chavesAta[k])
    for (let i = 0; i < atas.length; i++) {
      const bl = atas[i].b
      const d = String(val(bl.data) || '').slice(0, 10)
      const oque = val(bl.o_que_ficou_designado)
      const enc = val(bl.encerramento)
      // ⚠ CORRIGIDO 13/12: mesma audiência gera várias atas (adiamento,
      // designação, encerramento) e eu criava um passo por ata — o cliente
      // via "Audiência de instrução" 3 vezes em 05/09/2024. Agrupo por DATA:
      // uma audiência por data. E trago a data que vem DENTRO do texto para
      // dd/mm/aaaa (o André exige dd/mm/aaaa em tudo, inclusive em texto).
      const brTexto = (t) =>
        String(t)
          // tira marcação de markdown do texto extraído ("## ENCERRADA A
          // INSTRUÇÃO" virava passo de resumo lido pelo cliente)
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
  passos.sort((a, b) => String(a.data).localeCompare(String(b.data)))
  const passosUnicos = semRepetir(passos)

  // ---------- 5. em discussão (o que o TRIBUNAL vai julgar) ----------
  // ⚠ ERRO MEU CORRIGIDO (13/12, medido): eu preenchia "em discussão" com o
  // campo `o_que_pede` do recurso ordinário — que é o PEDIDO da parte, e o
  // extrator devolve o texto do cabeçalho ("Recebimento, autuação,
  // formalidades e intimação do recorrido"). Isso não é o que está em
  // discussão; é boilerplate de processamento. O cliente lia besteira.
  //
  // O que o cliente quer saber: o que AINDA está em disputa. Isso sai do
  // choque entre o que foi pedido e o que foi decidido: o que a sentença
  // indeferiu e o cliente recorreu. Uso o `o_que_foi_reformado` do acórdão e
  // as teses que continuam vivas; nunca o cabeçalho do recurso.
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
    // fallback honesto: sem reforma identificada, diz o objeto do recurso sem
    // copiar o cabeçalho de processamento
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
      const def = []
      const ind = []
      for (let j = 0; j < arr.length; j++) {
        const it = arr[j] && arr[j].valor !== undefined ? arr[j].valor : arr[j]
        if (!it || typeof it !== 'object') continue
        const nome = String(it.pedido || '').slice(0, 80)
        if (!nome) continue
        if (
          String(it.deferido_ou_indeferido || '')
            .toLowerCase()
            .indexOf('defer') === 0
        )
          def.push(nome)
        else ind.push(nome)
      }
      if (def.length) pendente.push('Foram deferidos: ' + def.slice(0, 6).join('; ') + '.')
      if (ind.length) pendente.push('Foram indeferidos: ' + ind.slice(0, 6).join('; ') + '.')
      break
    }
  }

  // ---------- 6. fase e próximos passos prováveis ----------
  const temAdmiss = admiss.length > 0
  const temAcordao = acordaos.length > 0
  const temSentenca = sentencas.length > 0
  let fase = ''
  if (temAdmiss) fase = 'Em recurso para o TST — aguardando julgamento'
  else if (temAcordao) fase = 'Em segunda instância — o recurso ordinário já foi julgado'
  else if (temSentenca) fase = 'Em primeira instância — já houve sentença'
  else fase = 'Processo em andamento'

  const proximos = []
  if (temAdmiss) {
    const conclusao = String((leituraAdmiss[0] || {}).conclusao || '').toLowerCase()
    if (conclusao.indexOf('negad') !== -1) {
      proximos.push({
        passo: 'Aguarda-se o desfecho do processo na origem',
        base: 'o recurso foi negado na origem — conferir se houve agravo',
      })
    } else if (conclusao.indexOf('revista foi admitido') !== -1) {
      proximos.push({
        passo: 'O recurso de revista segue para julgamento no TST',
        base: 'CLT art. 896 — admitido o recurso, os autos sobem e aguardam pauta',
      })
    } else if (conclusao.indexOf('agravo') !== -1) {
      proximos.push({
        passo: 'O agravo de instrumento aguarda exame de admissibilidade e julgamento no TST',
        base: 'IN 03/93-TST — o agravo de instrumento é submetido ao TST, com contraminuta da parte contrária',
      })
    } else {
      proximos.push({
        passo: 'Aguardam-se os próximos atos do TST',
        base: 'decisão de admissibilidade publicada — o teor precisa ser conferido na peça',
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
      base: 'CLT art. 897 — recurso ordinário em 8 dias da publicação',
    })
  }
  if (contratoEmVigor) {
    proximos.push({
      passo:
        'O contrato continua em vigor — por isso não há rescisão contratual nem liberação de FGTS neste momento',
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

  // ---------- 7. texto para conversa (é o que a Marli cita) ----------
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
  if (passosUnicos.length) {
    linhas.push('O que já aconteceu:')
    for (let i = 0; i < passosUnicos.length && i < 8; i++)
      linhas.push(
        '  • ' +
          (passosUnicos[i].data ? br(passosUnicos[i].data) + ' — ' : '') +
          passosUnicos[i].fato,
      )
  }
  if (emDiscussao.length) {
    linhas.push('Em discussão:')
    for (let i = 0; i < emDiscussao.length && i < 4; i++) linhas.push('  • ' + emDiscussao[i])
  }
  if (pendente.length) {
    linhas.push('O que já foi decidido e o que falta:')
    for (let i = 0; i < pendente.length && i < 5; i++) linhas.push('  • ' + pendente[i])
  }
  linhas.push('Próximos passos prováveis:')
  for (let i = 0; i < proximos.length; i++)
    linhas.push(
      '  • ' + proximos[i].passo + (proximos[i].base ? ' (' + proximos[i].base + ')' : ''),
    )

  const resumo = {
    fase_caso: fase,
    o_que_aconteceu: passosUnicos
      .map((p) => (p.data ? br(p.data) + ' — ' : '') + p.fato)
      .join('\n'),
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
