// temp_check_espelho.js — ENCERRADA em 16/12/2026.
//
// Resultado medido em produção: a Esther NÃO tem conta no Painel do Caso
// (tem_conta_local: false; total de contas continua 2). Ou seja, durante a
// janela em que o perfil dela no Hub foi 'Advogado' ela não entrou no Painel, e
// não ficou nenhum espelho com nível 'Advogado'. Depois da reversão (0257), no
// primeiro login ela nasce com nível 'Assistente'.
//
// Encerrada porque não deve ficar rota de diagnóstico aberta.
routerAdd('GET', '/backend/v1/temp/check-espelho', (e) => {
  return e.json(410, { ok: false, motivo: 'sonda_encerrada' })
})
