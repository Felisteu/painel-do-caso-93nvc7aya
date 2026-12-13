/// 0006 — o resumo precisa de campos para conversar com o cliente (13/12/2026)
///
/// Decisão do André (13/12):
///  · o resumo fica no Menu do Processo para o advogado consultar;
///  · o resumo vai para o Meu Processo, mas **o cliente nunca lê**;
///  · quem lê para o cliente é a **Marli**, a agente do chat.
///
/// Consequência: o resumo deixa de ser texto de tela e passa a ser **base de
/// conhecimento de uma agente que conversa**. Isso exige três campos que a
/// coleção não tinha:
///   · `proximos_passos` — os andamentos prováveis, cada um com a base jurídica,
///     porque a Marli vai explicar ao cliente o que costuma acontecer;
///   · `resumo_conversa` — o texto em blocos curtos, é o que ela cita;
///   · `liberado_marli` — **liberação explícita**. Nada chega ao cliente sem um
///     ato humano; resumo não liberado não é usado pela Marli;
///   · `sigiloso` — quando marcado, a Marli não usa nem liberado.
migrate((app) => {
  const col = app.findCollectionByNameOrId('painel_resumos')
  const nomes = []
  for (let i = 0; i < col.fields.length; i++) nomes.push(col.fields[i].name)

  if (nomes.indexOf('proximos_passos') === -1) {
    col.fields.add(new JSONField({ name: 'proximos_passos', maxSize: 200000 }))
    console.log('[0006] criado: proximos_passos')
  }
  if (nomes.indexOf('resumo_conversa') === -1) {
    col.fields.add(new TextField({ name: 'resumo_conversa', max: 20000 }))
    console.log('[0006] criado: resumo_conversa')
  }
  if (nomes.indexOf('liberado_marli') === -1) {
    col.fields.add(new BoolField({ name: 'liberado_marli' }))
    console.log('[0006] criado: liberado_marli')
  }
  if (nomes.indexOf('sigiloso') === -1) {
    col.fields.add(new BoolField({ name: 'sigiloso' }))
    console.log('[0006] criado: sigiloso')
  }
  if (nomes.indexOf('liberado_por') === -1) {
    col.fields.add(new TextField({ name: 'liberado_por', max: 120 }))
    console.log('[0006] criado: liberado_por')
  }
  if (nomes.indexOf('liberado_em') === -1) {
    col.fields.add(new DateField({ name: 'liberado_em' }))
    console.log('[0006] criado: liberado_em')
  }

  app.save(col)
  console.log('[0006] painel_resumos pronta para a Marli')
})
