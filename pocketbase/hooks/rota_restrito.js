/// rota_restrito.js
///
/// Painel do Caso (app 89339). Fonte: banco do Painel, só Admin.
///
/// REGRA JSVM: toda a lógica inline no callback — constante ou função fora do
/// callback não é vista pelo pool que executa o handler. Cada arquivo tem UMA
/// rota, porque hook fantasma sobrevive a delete.

routerAdd('POST', '/backend/v1/painel/restrito', (e) => {
  if (!e.auth || !e.auth.id) return e.json(401, { erro: 'não autenticado' })
  if (e.auth.getString('nivel') !== 'Admin') {
    return e.json(403, { erro: 'observação restrita é só do administrador' })
  }
  const info = e.requestInfo()
  const b = (info && info.body) || {}
  const cnj = String(b.cnj || '').replace(/[^0-9]/g, '')
  const texto = String(b.texto || '').trim()
  if (cnj.length !== 20) return e.json(400, { erro: 'CNJ inválido' })
  if (texto.length < 3) return e.json(400, { erro: 'texto vazio' })

  try {
    const col = $app.findCollectionByNameOrId('painel_restrito')
    const rec = new Record(col)
    rec.set('cnj', cnj)
    rec.set('texto', texto.slice(0, 8000))
    rec.set('autor_email', e.auth.getString('email'))
    rec.set('autor_nome', e.auth.getString('name'))
    $app.save(rec)
    return e.json(200, { ok: true, id: rec.id })
  } catch (err) {
    return e.json(500, { erro: 'não foi possível salvar', detalhe: String(err) })
  }
})
