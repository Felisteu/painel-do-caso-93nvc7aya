// rota_pedidos.js — 17/12/2026
//
// PEDIDOS DO CASO e RESULTADO POR PEDIDO (Painel do Caso, 89339)
//
// Decisões do André de 17/12 implementadas aqui:
//
//  1) O RESULTADO NÃO PAGA NADA. Ele DEFINE QUAL REGRA DE HONORÁRIO SE APLICA.
//     O pagamento do perito dispara no Financeiro (C&R $), por recebimento de
//     valores — outro app, fora do escopo desta rota.
//
//  2) HERANÇA: "se a última decisão estiver mantendo a anterior, fica a
//     anterior". O resultado efetivo é o da ÚLTIMA linha, na ordem
//     laudo → sentença → acórdão → TST, cuja `decisao` NÃO seja
//     'Confirmado (manteve)', 'Não objeto' nem 'Pendente'. Quem só confirmou
//     fica registrado e NÃO muda o efetivo.
//
//  3) RESULTADO É POR PEDIDO, não por processo.
//
//  4) Nasce 'A definir' em `exige_pericia` e 'Pedido na inicial' em `status`.
//
// ⚠ O QUE ESTA ROTA NÃO FAZ, DE PROPÓSITO:
//   Ela NÃO decide qual regra de honorário vale e NÃO grava
//   `regra_honorario_aplicada`. As regras moram em `honorarios_parametros` na
//   Gestão de Perícias (58892) — outro backend — e são cruzadas por CATEGORIA
//   (Engenharia/Médica/Contábil) × CONDIÇÃO. O Painel não tem esse parâmetro
//   nem credencial para o 58892; qualquer nome de regra escrito aqui seria
//   INVENTADO. A rota devolve o resultado efetivo e declara que a regra é
//   resolvida em Perícias.
//
// ⚠ REGRA JSVM: toda a lógica inline no callback, e autenticação por `e.auth`
//   (padrão que já funciona nas outras rotas deste app).

routerAdd('GET', '/backend/v1/painel/pedidos', (e) => {
  if (!e.auth || !e.auth.id) return e.json(401, { erro: 'não autenticado' })

  // ⚠ REGRA DA HERANÇA EM CÓDIGO (decisão do André, 17/12).
  // 'Confirmado (manteve)' e 'Não objeto' NÃO mudam o resultado efetivo.
  const calcularEfetivo = (linhas) => {
    const ordem = { Laudo: 1, Sentença: 2, Acórdão: 3, TST: 4 }
    const arr = linhas.slice().sort(function (a, b) {
      return (ordem[a.instancia] || 99) - (ordem[b.instancia] || 99)
    })
    let efetivo = ''
    for (let i = 0; i < arr.length; i++) {
      const d = String(arr[i].decisao || '')
      if (d === 'Confirmado (manteve)' || d === 'Não objeto' || d === 'Pendente') continue
      const res = String(arr[i].resultado || '')
      if (res) efetivo = res
    }
    return efetivo
  }

  const cnj = String(e.requestInfo().query.cnj || '').replace(/[^0-9]/g, '')
  if (!cnj) return e.json(400, { erro: 'Informe o CNJ.' })

  const pedidos = []
  try {
    const regs = $app.findRecordsByFilter('painel_pedidos', 'cnj = {:cnj}', 'created', 200, 0, {
      cnj: cnj,
    })
    for (let i = 0; i < regs.length; i++) {
      const r = regs[i]
      pedidos.push({
        id: r.id,
        cnj: r.getString('cnj'),
        nome: r.getString('nome'),
        causa_de_pedir: r.getString('causa_de_pedir'),
        tipo: r.getString('tipo'),
        valor: r.get('valor'),
        exige_pericia: r.getString('exige_pericia'),
        status: r.getString('status'),
        data_designada: r.getString('data_designada'),
        pericia_id: r.getString('pericia_id'),
        resultado_efetivo: r.getString('resultado_efetivo') || 'Pendente',
        regra_honorario_aplicada: r.getString('regra_honorario_aplicada'),
        origem: r.getString('origem'),
        a_verificar: r.getBool('a_verificar'),
        observacoes: r.getString('observacoes'),
        resultados: [],
      })
    }
  } catch (err) {
    return e.json(503, { erro: 'Não consegui ler os pedidos agora.' })
  }

  for (let i = 0; i < pedidos.length; i++) {
    const p = pedidos[i]
    const linhas = []
    try {
      const rr = $app.findRecordsByFilter(
        'painel_pedido_resultados',
        'pedido_id = {:pid}',
        'created',
        100,
        0,
        { pid: p.id },
      )
      for (let j = 0; j < rr.length; j++) {
        const x = rr[j]
        linhas.push({
          id: x.id,
          instancia: x.getString('instancia'),
          decisao: x.getString('decisao'),
          resultado: x.getString('resultado'),
          detalhe: x.getString('detalhe'),
          data_decisao: x.getString('data_decisao'),
          origem: x.getString('origem'),
          autor: x.getString('autor'),
        })
      }
    } catch (_) {}
    p.resultados = linhas
    p.resultado_efetivo = calcularEfetivo(linhas) || p.resultado_efetivo
  }

  return e.json(200, {
    ok: true,
    cnj: cnj,
    pedidos: pedidos,
    regra_honorario: 'resolvida na Gestão de Perícias (58892), por categoria × condição',
  })
})

routerAdd('POST', '/backend/v1/painel/pedidos/resultado', (e) => {
  if (!e.auth || !e.auth.id) return e.json(401, { erro: 'não autenticado' })
  const nivel = e.auth.getString('nivel') || ''
  if (nivel !== 'Admin' && nivel !== 'Advogado') {
    return e.json(403, { erro: 'apenas Admin ou Advogado registra resultado' })
  }

  const calcularEfetivo = (linhas) => {
    const ordem = { Laudo: 1, Sentença: 2, Acórdão: 3, TST: 4 }
    const arr = linhas.slice().sort(function (a, b) {
      return (ordem[a.instancia] || 99) - (ordem[b.instancia] || 99)
    })
    let efetivo = ''
    for (let i = 0; i < arr.length; i++) {
      const d = String(arr[i].decisao || '')
      if (d === 'Confirmado (manteve)' || d === 'Não objeto' || d === 'Pendente') continue
      const res = String(arr[i].resultado || '')
      if (res) efetivo = res
    }
    return efetivo
  }

  const info = e.requestInfo()
  const b = (info && info.body) || {}
  const pedidoId = String(b.pedido_id || '')
  const instancia = String(b.instancia || '')
  const decisao = String(b.decisao || '')
  const resultado = String(b.resultado || '')

  const INSTANCIAS = ['Laudo', 'Sentença', 'Acórdão', 'TST']
  const DECISOES = ['Confirmado (manteve)', 'Alterado', 'Não objeto', 'Pendente']
  if (!pedidoId) return e.json(400, { erro: 'Informe o pedido.' })
  if (INSTANCIAS.indexOf(instancia) === -1) return e.json(400, { erro: 'Instância inválida.' })
  if (DECISOES.indexOf(decisao) === -1) return e.json(400, { erro: 'Decisão inválida.' })

  // ⚠ 'Alterado' exige dizer PARA QUÊ: sem isso o efetivo ficaria vazio e o
  // pedido pareceria sem resultado — o mesmo defeito que já apareceu no
  // resumo ("sentença sem dizer o que decidiu").
  if (decisao === 'Alterado' && !resultado)
    return e.json(400, { erro: 'Ao marcar "Alterado", informe o novo resultado.' })

  let pedido = null
  try {
    pedido = $app.findRecordById('painel_pedidos', pedidoId)
  } catch (err) {
    return e.json(404, { erro: 'Pedido não encontrado.' })
  }

  try {
    const col = $app.findCollectionByNameOrId('painel_pedido_resultados')
    const rec = new Record(col)
    rec.set('pedido_id', pedidoId)
    rec.set('cnj', pedido.getString('cnj'))
    rec.set('instancia', instancia)
    rec.set('decisao', decisao)
    if (resultado) rec.set('resultado', resultado)
    rec.set('detalhe', String(b.detalhe || '').slice(0, 4000))
    if (b.data_decisao) rec.set('data_decisao', String(b.data_decisao) + ' 12:00:00.000Z')
    rec.set('origem', 'Manual')
    rec.set('autor', e.auth.getString('name') || e.auth.getString('email'))
    $app.save(rec)

    // ⚠ recalculado SEMPRE a partir das linhas gravadas — nunca "aplicando" o
    // resultado novo direto, senão 'Confirmado' passaria a mudar o efetivo,
    // que é exatamente o que a regra dele proíbe.
    const todas = $app.findRecordsByFilter(
      'painel_pedido_resultados',
      'pedido_id = {:pid}',
      'created',
      100,
      0,
      { pid: pedidoId },
    )
    const linhas = []
    for (let i = 0; i < todas.length; i++) {
      linhas.push({
        instancia: todas[i].getString('instancia'),
        decisao: todas[i].getString('decisao'),
        resultado: todas[i].getString('resultado'),
      })
    }
    const efetivo = calcularEfetivo(linhas)
    if (efetivo && efetivo !== pedido.getString('resultado_efetivo')) {
      pedido.set('resultado_efetivo', efetivo)
      $app.save(pedido)
    }

    return e.json(200, {
      ok: true,
      id: rec.id,
      resultado_efetivo: efetivo || pedido.getString('resultado_efetivo') || 'Pendente',
      pagamento: 'nao_gerado_neste_app',
      regra_honorario: 'resolvida na Gestão de Perícias (58892), por categoria × condição',
      nota: 'O resultado define qual regra de honorário se aplica. O pagamento do perito dispara no Financeiro, pelo recebimento de valores.',
    })
  } catch (err) {
    return e.json(500, {
      erro: 'não foi possível registrar o resultado',
      detalhe: String(err),
    })
  }
})
