// temp_montar_teste.js — chama a ROTA OFICIAL do resumo e mostra o texto
//
// Testa pela rota de verdade (`/backend/v1/painel/resumo/montar`), com conta
// descartável de nível Advogado, em `gravar: false` — nada é salvo.
// É a única prova que vale: chamar a rota que o app chama.
routerAdd('POST', '/backend/v1/temp/montar-teste', (e) => {
  const chave = String(e.request.header.get('X-Teste-Key') || '')
  if (chave !== 'teste-isolamento-2026') {
    return e.json(401, { ok: false, motivo: 'chave_do_teste_obrigatoria' })
  }
  const b = (e.requestInfo() && e.requestInfo().body) || {}
  const cnj = String(b.cnj || '0000285-98.2022.5.05.0311').trim()

  const BASE = 'https://painel-do-caso-5711e.shrd01.internal.goskip.dev'
  const email = 'prova.resumo@teste.local'
  const senha = 'Prova!2026x'
  let userId = ''
  const out = {}

  try {
    // conta descartável com nível Advogado
    const users = $app.findCollectionByNameOrId('users')
    let ja = null
    try {
      ja = $app.findAuthRecordByEmail('users', email)
    } catch (_) {}
    if (ja) userId = ja.id
    else {
      const u = new Record(users)
      u.set('email', email)
      u.set('password', senha)
      u.set('passwordConfirm', senha)
      u.set('name', 'PROVA RESUMO')
      u.set('verified', true)
      // o campo de nível é o que a rota confere
      try {
        u.set('nivel', 'Advogado')
      } catch (_) {}
      $app.save(u)
      userId = u.id
    }

    const auth = $http.send({
      url: BASE + '/api/collections/users/auth-with-password',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identity: email, password: senha }),
      timeout: 25,
    })
    const tok = auth.json && auth.json.token ? auth.json.token : ''
    out.autenticou = !!tok
    if (!tok) throw new Error('sem token: ' + String(auth.statusCode))

    // ---- A ROTA, gravar: false ----
    const r = $http.send({
      url: BASE + '/backend/v1/painel/resumo/montar',
      method: 'POST',
      headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
      body: JSON.stringify({ cnj: cnj, gravar: false }),
      timeout: 120,
    })
    out.status = r.statusCode
    out.resposta = r.json || null
  } catch (err) {
    out.erro = String(err).slice(0, 250)
  }

  let apagada = false
  try {
    if (userId) {
      $app.delete($app.findRecordById('users', userId))
      apagada = true
    }
  } catch (_) {}

  out.conta_apagada = apagada
  return e.json(200, out)
})
