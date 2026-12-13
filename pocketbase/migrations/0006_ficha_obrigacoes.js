/// 0006 — a ficha do advogado: obrigações e resultado das decisões (13/12/2026)
///
/// Correção do André (13/12):
///  · a FICHA não precisa do "tudo de citação" — isso é padrão, não ajuda;
///  · o que precisa constar são **os pedidos de condenação em obrigação de
///    PAGAR e de FAZER** (alterar PPP, entregar guias de FGTS e INSS, etc.);
///  · e **o resultado das decisões** — sentença e acórdão;
///  · a Ficha serve ao ADVOGADO, não ao resumo.
migrate((app) => {
  const col = app.findCollectionByNameOrId('painel_ficha')
  const nomes = []
  for (let i = 0; i < col.fields.length; i++) nomes.push(col.fields[i].name)

  if (nomes.indexOf('obrigacoes_pagar') === -1) {
    col.fields.add(new JSONField({ name: 'obrigacoes_pagar', maxSize: 200000 }))
    console.log('[0006] criado: obrigacoes_pagar')
  }
  if (nomes.indexOf('obrigacoes_fazer') === -1) {
    col.fields.add(new JSONField({ name: 'obrigacoes_fazer', maxSize: 200000 }))
    console.log('[0006] criado: obrigacoes_fazer')
  }
  if (nomes.indexOf('resultado_decisoes') === -1) {
    col.fields.add(new JSONField({ name: 'resultado_decisoes', maxSize: 300000 }))
    console.log('[0006] criado: resultado_decisoes')
  }

  app.save(col)
  console.log('[0006] painel_ficha: obrigações e resultado das decisões')
})
