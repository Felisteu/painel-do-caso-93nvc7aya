// temp_estado_resumo.js — ENCERRADA em 15/12/2026.
//
// Leu o estado dos resumos para responder ao André se o do Cristiano estava na
// versão final. Resultado (v9, atualizado 14/12 00:13 por André Renault):
//
//   preenchido: fase_caso, status_curto, o_que_aconteceu, em_discussao,
//               o_que_pendente, proxima_providencia, resumo_conversa,
//               proximos_passos, fontes
//   VAZIO:      ultimo_ato, ultimo_ato_em, o_que_mudou, proxima_data
//   sem marca "A VERIFICAR" nem "A CONFERIR"
//   liberado_marli = true, sigiloso = false
//   linha do tempo do painel: 0 registros
//
// Somente leitura. Nada foi montado, gravado ou apagado.
routerAdd('POST', '/backend/v1/temp/estado-resumo', (e) => {
  return e.json(410, { ok: false, motivo: 'sonda_encerrada' })
})
