/// rota_anotacao.js
///
/// Painel do Caso (app 89339). Fonte: banco do Painel.
///
/// DECISÃO DO ANDRÉ (12/12): anotação entra no resumo COM autor e data e não
/// altera prazo nem baixa tarefa. Três tipos obrigatórios: Fato informado,
/// Preferência do cliente, Decisão confirmada.
///
/// REGRA JSVM: toda a lógica inline no callback.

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
