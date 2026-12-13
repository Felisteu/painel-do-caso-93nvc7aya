/// rota_login_hub.js
///
/// Entrada do Painel do Caso. O acesso é o do HUB — este app não tem senha
/// própria. É o mesmo padrão dos outros apps do escritório.
///
/// POST /backend/v1/painel/login-hub
///   { email, senha }  → forma normal: a pessoa digita o acesso do Hub
///   { token }         → quando já existe um token do Hub em mão
///
/// ⚠ POR QUE O LOGIN PASSA PELO SERVIDOR: o Hub público recusa POST em /api/…
/// (nginx responde 405, medido em 12/12). O navegador nunca conseguiria
/// autenticar direto. Então o front manda e-mail/senha para cá, esta rota
/// autentica no Hub pela rede interna, e devolve:
///   - `token`: sessão local deste app (é o que guarda o `nivel`);
///   - `hub_token`: o token do Hub, que o front guarda na aba e manda em
///     `X-Hub-Token` nas leituras de processo, prazo e audiência;
///   - `record`: id, e-mail, nome e nível.
///
/// O Hub é a única fonte de identidade: quem não existe lá não entra.
/// A conta local é o espelho que guarda o nível. Nível de conta nova é o MENOR
/// (Assistente) — Advogado e Admin são definidos pelo André. Exceção: se o Hub
/// já marca a pessoa como Admin (`is_admin` ou perfil Admin), ela nasce Admin
/// aqui também, para não trancar o dono fora do próprio app.
///
/// REGRA JSVM: tudo inline no callback.
routerAdd('POST', '/backend/v1/painel/login-hub', (e) => {
  const info = e.requestInfo()
  const body = (info && info.body) || {}
  const emailInformado = String(body.email || '')
    .trim()
    .toLowerCase()
  const senhaInformada = String(body.senha || body.password || '')
  const tokenInformado = String(body.token || '')
    .replace(/^Bearer\s+/i, '')
    .trim()

  if (!tokenInformado && (!emailInformado || !senhaInformada)) {
    return e.json(400, { erro: 'informe e-mail e senha do Hub' })
  }

  const HUB = (
    $secrets.get('PAINEL_HUB_URL') || 'https://hub-de-cadastros-1f843.shrd03-1.internal.goskip.dev'
  )
    .trim()
    .replace(/\/+$/, '')

  let hubRec = null
  let hubToken = ''

  // ---- 1. identidade no Hub ----
  if (tokenInformado) {
    // veio com token: confirma e pega o registro atualizado
    try {
      const r = $http.send({
        url: HUB + '/api/collections/users/auth-refresh',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokenInformado },
        body: JSON.stringify({}),
        timeout: 15,
      })
      if (r.statusCode === 200 && r.json && r.json.record) {
        hubRec = r.json.record
        hubToken = String(r.json.token || tokenInformado)
      } else if (r.statusCode === 401 || r.statusCode === 403) {
        return e.json(401, { erro: 'sessão do Hub inválida ou expirada' })
      }
    } catch (err) {
      console.log('[painel/login-hub] Hub falhou no refresh: ' + String(err))
      return e.json(503, { erro: 'não consegui falar com o Hub agora' })
    }
  } else {
    // veio com e-mail e senha: autentica no Hub, pela rede interna
    try {
      const r = $http.send({
        url: HUB + '/api/collections/users/auth-with-password',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identity: emailInformado, password: senhaInformada }),
        timeout: 20,
      })
      if (r.statusCode === 200 && r.json && r.json.token && r.json.record) {
        hubRec = r.json.record
        hubToken = String(r.json.token)
      } else if (r.statusCode === 400) {
        return e.json(401, { erro: 'e-mail ou senha do Hub não conferem' })
      } else {
        return e.json(502, { erro: 'o Hub recusou o login (HTTP ' + r.statusCode + ')' })
      }
    } catch (err) {
      console.log('[painel/login-hub] Hub falhou no login: ' + String(err))
      return e.json(503, { erro: 'não consegui falar com o Hub agora' })
    }
  }

  if (!hubRec) return e.json(401, { erro: 'sessão do Hub inválida' })

  const email = String(hubRec.email || '')
    .trim()
    .toLowerCase()
  if (!email) return e.json(400, { erro: 'registro do Hub sem e-mail' })

  const perfilHub = String(hubRec.perfil || '')
  const ehAdminHub = hubRec.is_admin === true || perfilHub === 'Admin'
  const nivelHub = ehAdminHub ? 'Admin' : perfilHub === 'Advogado' ? 'Advogado' : ''

  // ---- 2. espelho local ----
  let local = null
  try {
    local = $app.findAuthRecordByEmail('_pb_users_auth_', email)
  } catch (_) {}

  if (!local) {
    try {
      const col = $app.findCollectionByNameOrId('_pb_users_auth_')
      const u = new Record(col)
      u.setEmail(email)
      // senha aleatória: esta conta nunca entra por senha (o acesso é o do Hub).
      // O valor só existe para satisfazer a coleção de usuários.
      let senhaLocal = ''
      try {
        senhaLocal = $security.randomString(40)
      } catch (_) {
        senhaLocal = 'painel-' + email + '-' + String(Date.now())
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
    // nome em dia; e só promove a Admin se o Hub disser Admin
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

  // ---- 3. sessão local (cadeia de fallback do JSVM) ----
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
    hub_token: hubToken,
    record: {
      id: local.id,
      email: local.getString('email'),
      name: local.getString('name'),
      nivel: local.getString('nivel'),
    },
  })
})
