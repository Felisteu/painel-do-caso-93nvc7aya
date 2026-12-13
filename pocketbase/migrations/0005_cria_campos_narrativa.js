/// 0005 — cria de verdade os campos da narrativa (13/12/2026)
///
/// DEFEITO MEDIDO: a 0004 foi marcada como aplicada e **não criou nada**.
/// A causa é o meu `try { col.fields.getByName(nome) } catch {}` — `getByName`
/// NÃO lança quando o campo não existe, devolve nulo. O `try` passava, o
/// `catch` nunca rodava e o campo nunca era criado. Build verde, migração
/// "applied", campo ausente.
///
/// Lição: em migração, não usar try/catch para descobrir existência de campo.
/// Percorrer a lista e comparar pelo nome.
migrate((app) => {
  const col = app.findCollectionByNameOrId('painel_ficha')
  const nomes = []
  for (let i = 0; i < col.fields.length; i++) nomes.push(col.fields[i].name)

  if (nomes.indexOf('contrato_em_vigor') === -1) {
    col.fields.add(new BoolField({ name: 'contrato_em_vigor' }))
    console.log('[0005] criado: contrato_em_vigor')
  } else {
    console.log('[0005] já existia: contrato_em_vigor')
  }

  if (nomes.indexOf('contrato_em_vigor_trecho') === -1) {
    col.fields.add(new TextField({ name: 'contrato_em_vigor_trecho', max: 500 }))
    console.log('[0005] criado: contrato_em_vigor_trecho')
  } else {
    console.log('[0005] já existia: contrato_em_vigor_trecho')
  }

  app.save(col)
  console.log('[0005] painel_ficha salva — campos conferidos na lista')
})
