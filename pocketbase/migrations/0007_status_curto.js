/// 0007 — resumo no aplicativo é só o ÚLTIMO STATUS (13/12/2026)
///
/// Correção do André:
///  · "O Resumo que está no APP é só o último status do processo" — é DIFERENTE
///    do texto longo que a Marli usa;
///  · a parte curta é a principal; o resto fica para quando o cliente perguntar.
///
/// Então o registro guarda dois níveis:
///   · `status_curto` — duas ou três linhas, é o que a tela do advogado mostra;
///   · `resumo_conversa` — o histórico completo que a Marli cita ao responder.
migrate((app) => {
  const col = app.findCollectionByNameOrId('painel_resumos')
  const nomes = []
  for (let i = 0; i < col.fields.length; i++) nomes.push(col.fields[i].name)

  if (nomes.indexOf('status_curto') === -1) {
    col.fields.add(new TextField({ name: 'status_curto', max: 2000 }))
    console.log('[0007] criado: status_curto')
  }
  if (nomes.indexOf('ultimo_ato') === -1) {
    col.fields.add(new TextField({ name: 'ultimo_ato', max: 400 }))
    console.log('[0007] criado: ultimo_ato')
  }
  if (nomes.indexOf('ultimo_ato_em') === -1) {
    col.fields.add(new TextField({ name: 'ultimo_ato_em', max: 20 }))
    console.log('[0007] criado: ultimo_ato_em')
  }

  app.save(col)
  console.log('[0007] painel_resumos: status curto separado do histórico')
})
