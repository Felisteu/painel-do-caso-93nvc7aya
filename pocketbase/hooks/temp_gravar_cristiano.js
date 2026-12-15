// temp_gravar_cristiano.js — ENCERRADA em 15/12/2026.
//
// Gravou o resumo corrigido do Cristiano pela rota oficial (gravar:true),
// com autoria "Correção de conteúdo 15/12 (Sistemas)".
//
// ANTES (v9, gravado em 14/12 00:13):
//   "A defesa apresentou 4 questão(ões) preliminar(es) a serem apreciadas"
//     -> o processo tem 3 (a 4ª era um fragmento citado) e a sentença JÁ as julgou
//   "O contrato continua em vigor..." nos PRÓXIMOS PASSOS (é premissa da inicial)
//   8 marcos, 5 deles audiência de rotina ("encerrada às 11h18")
//   "[object Object]" em "em discussão"
//   "Julgamento do recurso ordinário" 3× e "Sentença publicada" 3×
//
// DEPOIS:
//   5 marcos: sentença, acórdão, audiência adiada, nomeação de peritos, subida ao TST
//   "em discussão": nulidade do laudo pericial / realização de nova perícia
//   "próximos passos": só o agravo aguardando o TST
//   estado: atualizado (o aviso de contrato em vigor não é falta de base)
routerAdd('POST', '/backend/v1/temp/gravar-cristiano', (e) => {
  return e.json(410, { ok: false, motivo: 'sonda_encerrada' })
})
