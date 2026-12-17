// temp_teste_pedidos.js — SONDA TEMPORÁRIA DE TESTE (17/12/2026)
// Cria um pedido sintético (CNJ fictício 00000000000000000000) e testa a regra
// da herança ponta a ponta sobre o que está GRAVADO no banco.
// Apaga tudo no fim. Será removida após o teste.
routerAdd('POST', '/backend/v1/temp-teste-pedidos', (e) => {
  const chaveEsperada = $secrets.get('PORTAL_DIAG_KEY') || ''
  const chaveRecebida = String(e.requestInfo().query.chave || '')
  if (!chaveEsperada || chaveRecebida !== chaveEsperada) {
    return e.json(401, { erro: 'nao autorizado' })
  }

  const CNJ = '00000000000000000000'
  const log = []
  const achado = function () {
    const r = $app.findRecordsByFilter('painel_pedidos', 'cnj = {:c}', '', 1, 0, { c: CNJ })
    return r.length ? r[0] : null
  }

  try {
    const antigos = $app.findRecordsByFilter('painel_pedidos', 'cnj = {:c}', '', 50, 0, { c: CNJ })
    for (let i = 0; i < antigos.length; i++) {
      const res = $app.findRecordsByFilter(
        'painel_pedido_resultados',
        'pedido_id = {:p}',
        '',
        50,
        0,
        { p: antigos[i].id },
      )
      for (let j = 0; j < res.length; j++) $app.delete(res[j])
      $app.delete(antigos[i])
    }
    log.push('limpeza ok')
  } catch (err) {
    log.push('limpeza: ' + String(err))
  }

  let pedido = null
  try {
    const col = $app.findCollectionByNameOrId('painel_pedidos')
    pedido = new Record(col)
    pedido.set('cnj', CNJ)
    pedido.set('nome', 'PEDIDO DE TESTE — nao usar')
    pedido.set('exige_pericia', 'A definir')
    pedido.set('status', 'Pedido na inicial')
    pedido.set('origem', 'Manual')
    pedido.set('resultado_efetivo', 'Pendente')
    $app.save(pedido)
    log.push('pedido criado: ' + pedido.id)
  } catch (err) {
    return e.json(500, { erro: 'criar pedido falhou', detalhe: String(err), log: log })
  }

  const calcularEfetivo = function (linhas) {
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
    return efetivo || 'Pendente'
  }

  const passo = function (instancia, decisao, resultado, rotulo) {
    try {
      const col = $app.findCollectionByNameOrId('painel_pedido_resultados')
      const rec = new Record(col)
      rec.set('pedido_id', pedido.id)
      rec.set('cnj', CNJ)
      rec.set('instancia', instancia)
      rec.set('decisao', decisao)
      if (resultado) rec.set('resultado', resultado)
      rec.set('origem', 'Manual')
      rec.set('autor', 'sonda-de-teste')
      $app.save(rec)
    } catch (err) {
      log.push(rotulo + ' ERRO ao gravar: ' + String(err))
      return null
    }
    const todas = $app.findRecordsByFilter(
      'painel_pedido_resultados',
      'pedido_id = {:p}',
      'created',
      100,
      0,
      { p: pedido.id },
    )
    const linhas = []
    for (let i = 0; i < todas.length; i++) {
      linhas.push({
        instancia: todas[i].getString('instancia'),
        decisao: todas[i].getString('decisao'),
        resultado: todas[i].getString('resultado'),
      })
    }
    const ef = calcularEfetivo(linhas)
    log.push(rotulo + ' -> efetivo: ' + ef + ' (' + linhas.length + ' linha(s))')
    return ef
  }

  const r1 = passo('Laudo', 'Alterado', 'Favorável', 'A) laudo favoravel')
  const r2 = passo('Sentença', 'Confirmado (manteve)', 'Favorável', 'B) sentenca MANTEVE')
  const r3 = passo('Acórdão', 'Alterado', 'Desfavorável', 'C) acordao ALTEROU')
  const r4 = passo('TST', 'Confirmado (manteve)', 'Desfavorável', 'D) TST MANTEVE')

  const ok =
    r1 === 'Favorável' && r2 === 'Favorável' && r3 === 'Desfavorável' && r4 === 'Desfavorável'

  let apagado = false
  try {
    const res = $app.findRecordsByFilter(
      'painel_pedido_resultados',
      'pedido_id = {:p}',
      '',
      100,
      0,
      { p: pedido.id },
    )
    for (let j = 0; j < res.length; j++) $app.delete(res[j])
    $app.delete(pedido)
    apagado = achado() === null
  } catch (err) {
    log.push('limpeza final: ' + String(err))
  }

  return e.json(200, {
    ok: ok,
    regra_da_heranca: ok ? 'CORRETA' : 'ERRADA',
    apos_laudo: r1,
    apos_sentenca_manteve: r2,
    apos_acordao_alterou: r3,
    apos_tst_manteve: r4,
    pedido_de_teste_apagado: apagado,
    log: log,
  })
})
