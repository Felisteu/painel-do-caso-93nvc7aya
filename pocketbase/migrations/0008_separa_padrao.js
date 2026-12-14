/// 0008 — honorários e pedidos padrão separados (14/12/2026)
///
/// Pedido do André: a ficha não pode mostrar pedido padrão de inicial —
/// justiça gratuita, citação, liquidação, OJ/IN, juros de mora. "Senão é só
/// encher a tela com coisas mais."
///
/// Os padrões saem do bloco de obrigação de pagar. Ficam guardados, sem
/// aparecer, para não se perder informação.
/// Honorário de sucumbência também sai do bloco de pagar: é consequência da
/// condenação, não pedido do cliente.
migrate((app) => {
  const col = app.findCollectionByNameOrId('painel_ficha')
  const nomes = []
  for (let i = 0; i < col.fields.length; i++) nomes.push(col.fields[i].name)

  if (nomes.indexOf('honorarios') === -1) {
    col.fields.add(new JSONField({ name: 'honorarios', maxSize: 50000 }))
    console.log('[0008] criado: honorarios')
  }
  if (nomes.indexOf('pedidos_padrao') === -1) {
    col.fields.add(new JSONField({ name: 'pedidos_padrao', maxSize: 100000 }))
    console.log('[0008] criado: pedidos_padrao')
  }

  app.save(col)
  console.log('[0008] painel_ficha: honorários e pedidos padrão separados')
})
