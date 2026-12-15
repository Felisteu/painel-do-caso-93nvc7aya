// temp_montar_teste.js — chama a ROTA OFICIAL do resumo exatamente como o app
//
// O app manda DOIS headers:
//   Authorization: Bearer <token local do Painel>   (pelo SDK)
//   X-Hub-Token: <token do Hub guardado em sessionStorage>
// A rota usa `e.auth` (token local) para autorizar e `X-Hub-Token` para ler o Acervo.
// Meu primeiro teste mandou só Authorization — por isso o Acervo respondeu 401.
// Este replica o comportamento real.
//
// gravar:false. Nada é salvo.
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
  const out = { passos: [] }
  let userId = ''

  try {
    // 1. conta descartável nível Advogado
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
    out.passos.push('1. conta criada')

    const auth = $http.send({
      url: BASE + '/api/collections/users/auth-with-password',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identity: email, password: senha }),
      timeout: 25,
    })
    const tok = auth.json && auth.json.token ? auth.json.token : ''
    out.passos.push('2. autenticou: ' + !!tok)
    if (!tok) throw new Error('sem token: ' + String(auth.statusCode))

    // 2. token do HUB — é o que a rota repassa ao Acervo.
    //    A conta de serviço do Hub é lida dos secrets do próprio app.
    const HUB = String($secrets.get('HUB_URL') || '').replace(/\/+$/, '')
    let hubTok = ''
    const hubEmail = String($secrets.get('HUB_SERVICE_EMAIL') || '')
    const hubPass = String($secrets.get('HUB_SERVICE_PASSWORD') || '')
    if (HUB && hubEmail && hubPass) {
      const ha = $http.send({
        url: HUB + '/api/collections/users/auth-with-password',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identity: hubEmail, password: hubPass }),
        timeout: 25,
      })
      if (ha.json && ha.json.token) hubTok = ha.json.token
    }
    out.tem_hub_token = !!hubTok
    out.passos.push('3. hub token: ' + !!hubTok)

    // 3. A ROTA, com os dois headers
    const r = $http.send({
      url: BASE + '/backend/v1/painel/resumo/montar',
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + tok,
        'X-Hub-Token': hubTok,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ cnj: cnj, gravar: false }),
      timeout: 150,
    })
    out.status = r.statusCode
    out.resposta = r.json || null
    out.passos.push('4. rota respondeu ' + r.statusCode)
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
