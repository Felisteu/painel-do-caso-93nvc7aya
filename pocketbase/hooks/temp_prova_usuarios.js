// temp_prova_usuarios.js — SONDA TEMPORÁRIA (16/12/2026), encerrada assim que lida.
//
// Mede o que o Painel do Caso tem hoje como espelho local de contas: e-mail e
// nível. Só isso — nenhum dado de processo, nenhum cliente, nenhuma credencial.
// Serve para responder se a Esther consegue entrar no Painel e o que ela leria.
routerAdd('GET', '/backend/v1/temp/prova-usuarios', (e) => {
  const out = []
  try {
    const us = $app.findRecordsByFilter('_pb_users_auth_', '', 'email', 200, 0)
    for (const u of us) {
      out.push({ email: u.getString('email'), nivel: u.getString('nivel') })
    }
  } catch (err) {
    return e.json(500, { ok: false, erro: String(err) })
  }
  return e.json(200, { ok: true, total: out.length, usuarios: out })
})
