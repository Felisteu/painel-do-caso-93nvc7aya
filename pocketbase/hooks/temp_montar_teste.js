// temp_montar_teste.js — chama a ROTA OFICIAL do resumo como o app faria
//
// O app manda:
//   Authorization: Bearer <token local do Painel>
//   X-Hub-Token:   <token do Hub do usuário logado, em sessionStorage>
//
// Esta sonda replica: conta descartável para o Authorization, e o token de Hub
// recebido no corpo (o André/Esther têm sessão real; eu não tenho).
// gravar:false — nada é salvo.
routerAdd('POST', '/backend/v1/temp/montar-teste', (e) => {
  const chave = String(e.request.header.get('X-Teste-Key') || '')
  if (chave !== 'teste-isolamento-2026') {
    return e.json(401, { ok: false, motivo: 'chave_do_teste_obrigatoria' })
  }
  const b = (e.requestInfo() && e.requestInfo().body) || {}
  const cnj = String(b.cnj || '0000285-98.2022.5.05.0311').trim()
  const hubTokExterno = String(b.hub_token || '').trim()

  const BASE = 'https://painel-do-caso-5711e.shrd01.internal.goskip.dev'
  const email = 'prova.resumo@teste.local'
  const senha = 'Prova!2026x'
  const out = { passos: [] }
  let userId = ''

  try {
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
    out.passos.push('2. autenticou: ' + !!tok)
    if (!tok) throw new Error('sem token local')

    const r = $http.send({
      url: BASE + '/backend/v1/painel/resumo/montar',
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + tok,
        'X-Hub-Token': hubTokExterno,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ cnj: cnj, gravar: false }),
      timeout: 150,
    })
    out.status = r.statusCode
    out.resposta = r.json || null
    out.passos.push('3. rota respondeu ' + r.statusCode)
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
