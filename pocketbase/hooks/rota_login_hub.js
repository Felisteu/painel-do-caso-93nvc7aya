/// rota_login_hub.js
///
/// Entrada do Painel do Caso — PADRÃO DOS OUTROS APPS: o usuário entra com o
/// token do HUB, não com uma senha local deste app.
///
/// POST /backend/v1/painel/login-hub  { token }
///
/// 1. Valida o token no Hub (`auth-refresh`) e obtém o registro de lá.
/// 2. Acha (ou cria) o usuário de MESMO e-mail aqui, e emite um token local.
/// 3. Devolve token local + record com o `nivel`.
///
/// O Hub é a única fonte de identidade. Este app não tem senha própria: quem
/// não existe no Hub não entra. A conta local é só o espelho que guarda o
/// `nivel` — e o nível de um usuário novo é o MENOR (Assistente), nunca Admin,
/// porque quem define Advogado/Admin é o André pelo banco.
///
/// Nível CRUZADO com o do Hub: se o Hub marca a pessoa como Admin
/// (`is_admin` ou perfil Admin), ela nasce Admin aqui também — evita trancar o
/// dono fora do próprio app.
///
/// REGRA JSVM: tudo inline no callback.
routerAdd('POST', '/backend/v1/painel/login-hub', (e) => {
  const info = e.requestInfo()
  const body = (info && info.body) || {}
  const token = String(body.token || '')
    .replace(/^Bearer\s+/i, '')
    .trim()
  if (!token) return e.json(400, { erro: 'token obrigatório' })

  const HUB = (
    $secrets.get('PAINEL_HUB_URL') || 'https://hub-de-cadastros-1f843.shrd03-1.internal.goskip.dev'
  )
    .trim()
    .replace(/\/+$/, '')

  // ---- 1. valida no Hub ----
  let hubRec = null
  try {
    const r = $http.send({
      url: HUB + '/api/collections/users/auth-refresh',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({}),
      timeout: 15,
    })
    if (r.statusCode === 200 && r.json && r.json.record) hubRec = r.json.record
    else if (r.statusCode === 401 || r.statusCode === 403) {
      return e.json(401, { erro: 'sessão do Hub inválida ou expirada' })
    }
  } catch (err) {
    console.log('[painel/login-hub] Hub falhou: ' + String(err))
    return e.json(503, { erro: 'não consegui falar com o Hub agora' })
  }
  if (!hubRec) return e.json(401, { erro: 'sessão do Hub inválida' })

  const email = String(hubRec.email || '')
    .trim()
    .toLowerCase()
  if (!email) return e.json(400, { erro: 'registro do Hub sem e-mail' })

  // nível que o Hub indica, se indicar
  const perfilHub = String(hubRec.perfil || '')
  const ehAdminHub = hubRec.is_admin === true || perfilHub === 'Admin'
  const nivelHub = ehAdminHub ? 'Admin' : perfilHub === 'Advogado' ? 'Advogado' : ''

  // ---- 2. acha ou cria o espelho local ----
  let local = null
  try {
    local = $app.findAuthRecordByEmail('_pb_users_auth_', email)
  } catch (_) {}

  if (!local) {
    try {
      const col = $app.findCollectionByNameOrId('_pb_users_auth_')
      const u = new Record(col)
      u.setEmail(email)
      // senha local aleatória: esta conta nunca entra por senha (o login é pelo
      // Hub), então o valor existe só para satisfazer a coleção de usuários.
      let senhaLocal = ''
      try {
        senhaLocal = $security.randomString(40)
      } catch (_) {
        senhaLocal = 'painel-' + local.id + '-' + String(Date.now())
      }
      u.setPassword(senhaLocal)
      u.setVerified(true)
      u.set('name', String(hubRec.name || hubRec.nome_completo || email))
      u.set('nivel', nivelHub || 'Assistente')
      $app.save(u)
      local = u
      console.log(
        '[painel/login-hub] espelho criado p/ ' + email + ' nivel=' + u.getString('nivel'),
      )
    } catch (err) {
      console.log('[painel/login-hub] falha ao criar espelho: ' + String(err))
      return e.json(500, { erro: 'não foi possível preparar o acesso' })
    }
  } else {
    // mantém o nome em dia; NÃO sobe nível de ninguém automaticamente.
    // Só promove a Admin se o Hub disser Admin e o local ainda não for.
    let mudou = false
    const nomeHub = String(hubRec.name || hubRec.nome_completo || '')
    if (nomeHub && local.getString('name') !== nomeHub) {
      local.set('name', nomeHub)
      mudou = true
    }
    if (ehAdminHub && local.getString('nivel') !== 'Admin') {
      local.set('nivel', 'Admin')
      mudou = true
    }
    if (mudou) {
      try {
        $app.save(local)
      } catch (err) {
        console.log('[painel/login-hub] falha ao atualizar espelho: ' + String(err))
      }
    }
  }

  // ---- 3. token local (cadeia de fallback do JSVM) ----
  let localToken = ''
  try {
    const imp = $app.impersonate('_pb_users_auth_', local.id, 300)
    localToken = (imp && imp.authStore && imp.authStore.token) || ''
  } catch (_) {}
  if (!localToken) {
    try {
      localToken = local.newAuthToken()
    } catch (_) {}
  }
  if (!localToken) {
    try {
      localToken = $app.newAuthtoken(local)
    } catch (_) {}
  }
  if (!localToken) {
    try {
      localToken = local.freshAuthToken()
    } catch (_) {}
  }
  if (!localToken) return e.json(503, { erro: 'não foi possível emitir a sessão' })

  return e.json(200, {
    ok: true,
    token: localToken,
    record: {
      id: local.id,
      email: local.getString('email'),
      name: local.getString('name'),
      nivel: local.getString('nivel'),
    },
  })
})
