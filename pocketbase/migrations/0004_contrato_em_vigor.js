/// 0004 — guardar o que a NARRATIVA da inicial diz (13/12/2026)
///
/// DEFEITO MEDIDO: a rota calculava `contrato_em_vigor` e devolvia na resposta,
/// mas não gravava — e `painel_ficha` não tinha o campo. Resultado: logo depois,
/// ao abrir a ficha, o campo voltava vazio e a tela mostrava "Desligamento:
/// A VERIFICAR" num processo em que a inicial diz, com todas as letras, que o
/// contrato está em vigor.
///
/// Lição: dado calculado que não é gravado desaparece no primeiro recarregamento.
/// O que a tela mostra tem de estar no registro, não só na resposta.
migrate((app) => {
  const col = app.findCollectionByNameOrId('painel_ficha')
  const add = (nome, tipo) => {
    try {
      col.fields.getByName(nome)
    } catch (_) {
      if (tipo === 'bool') col.fields.add(new BoolField({ name: nome }))
      else col.fields.add(new TextField({ name: nome, max: 500 }))
      console.log('[0004] campo criado: ' + nome)
    }
  }
  add('contrato_em_vigor', 'bool')
  add('contrato_em_vigor_trecho', 'text')
  app.save(col)
  console.log('[0004] painel_ficha guarda o contrato em vigor')
})
