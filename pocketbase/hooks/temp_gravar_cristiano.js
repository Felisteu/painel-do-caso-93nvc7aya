// temp_gravar_cristiano.js — grava o resumo CORRIGIDO do Cristiano (15/12/2026)
//
// Autorização: consolidado de 15/12, seção 3 — "Corrija primeiro o resumo do
// Cristiano com o material já extraído."
//
// Chama a ROTA OFICIAL com gravar:true, como o app faria, e devolve o que foi
// gravado para conferência. Uma vez por processo.
routerAdd('POST', '/backend/v1/temp/gravar-cristiano', (e) => {
  const chave = String(e.request.header.get('X-Teste-Key') || '')
  if (chave !== 'teste-isolamento-2026') {
    return e.json(401, { ok: false, motivo: 'chave_do_teste_obrigatoria' })
  }
  const b = (e.requestInfo() && e.requestInfo().body) || {}
  const cnj = String(b.cnj || '0000285-98.2022.5.05.0311').trim()
  const hubTok = String(b.hub_token || '').trim()
  const gravar = b.gravar === true

  const BASE = 'https://painel-do-caso-5711e.shrd01.internal.goskip.dev'
  const email = 'prova.gravar@teste.local'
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
      u.set('name', b.autor || 'Correção de conteúdo 15/12 (Sistemas)')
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
    if (!tok) throw new Error('sem token local')

    const r = $http.send({
      url: BASE + '/backend/v1/painel/resumo/montar',
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + tok,
        'X-Hub-Token': hubTok,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ cnj: cnj, gravar: gravar }),
      timeout: 150,
    })
    out.status = r.statusCode
    const resumo = (r.json || {}).resumo || {}
    out.registro_id = resumo.registro_id || ''
    out.gravou = !!resumo.registro_id
    out.estado = resumo.avisos && resumo.avisos.length ? 'a_verificar' : 'atualizado'
    out.resumo = {
      fase_caso: resumo.fase_caso,
      o_que_aconteceu: resumo.o_que_aconteceu,
      em_discussao: resumo.em_discussao,
      o_que_pendente: resumo.o_que_pendente,
      proxima_providencia: resumo.proxima_providencia,
    }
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
