// temp_ler_resumo.js — ENCERRADA em 15/12/2026. Somente leitura; serviu para
// conferir campo a campo o resumo gravado do Cristiano depois da correção.
routerAdd('POST', '/backend/v1/temp/ler-resumo', (e) => {
  return e.json(410, { ok: false, motivo: 'sonda_encerrada' })
})
