// temp_check_espelho.js — SONDA TEMPORÁRIA (16/12/2026), encerrada assim que lida.
//
// PERGUNTA: a Esther ficou com um "espelho" de conta no Painel durante a janela
// em que o perfil dela no Hub era 'Advogado'? Se ficou, esse espelho guarda
// nivel 'Advogado' — e o login só PROMOVE (nunca rebaixa), então ela seguiria
// lendo/alterando o resumo mesmo depois da reversão.
//
// Devolve SÓ: se existe conta local com o e-mail dela, qual nível, e o TOTAL de
// contas do Painel. Nenhum outro e-mail, nenhum dado de processo.
//
// Exige X-Prova-Key; sem ela, 401.
routerAdd('GET', '/backend/v1/temp/check-espelho', (e) => {
  const chave = String(e.request.header.get('X-Prova-Key') || '')
  if (chave !== 'prova-espelho-16dez') {
    return e.json(401, { ok: false, motivo: 'chave_obrigatoria' })
  }
  let existe = false
  let nivel = ''
  let total = -1
  try {
    total = $app.findRecordsByFilter('_pb_users_auth_', '', 'email', 100, 0).length
  } catch (_) {}
  try {
    const u = $app.findAuthRecordByEmail('_pb_users_auth_', 'esther@ceradvocacia.com.br')
    existe = true
    nivel = String(u.getString('nivel') || '')
  } catch (_) {
    existe = false
  }
  return e.json(200, { ok: true, tem_conta_local: existe, nivel_local: nivel, total_contas: total })
})
