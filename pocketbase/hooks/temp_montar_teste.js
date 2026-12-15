// temp_montar_teste.js — ENCERRADA em 15/12/2026.
//
// Testou a rota oficial do resumo com conta descartável, replicando os dois
// headers que o app manda (Authorization do Painel + X-Hub-Token do Hub).
// Foi ela que mostrou o "[object Object]" e os marcos repetidos.
routerAdd('POST', '/backend/v1/temp/montar-teste', (e) => {
  return e.json(410, { ok: false, motivo: 'sonda_encerrada' })
})
