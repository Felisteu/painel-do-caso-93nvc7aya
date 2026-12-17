/// 0011_painel_pedidos.js — 17/12/2026
///
/// POR QUE ESTA MIGRAÇÃO EXISTE
///
/// O André decidiu (17/12) que a coleção de PEDIDOS nasce no Painel do Caso:
/// o cliente vê só o Meu Processo, e o Painel gera o insumo que alimenta o
/// Meu Processo. Pedido é conteúdo de caso, não cadastro de pessoa — por isso
/// não vai para o Hub.
///
/// ⚠ O QUE JÁ EXISTIA E NÃO SERVE PARA ISTO (medido 17/12):
///   `painel_ficha.pedidos` é JSON e `painel_ficha.resultado_decisoes` guarda
///   resultado por pedido — mas AMBOS são RECALCULADOS e SOBRESCRITOS pela
///   rota de extração (`rota_ficha.js`) a cada execução: ela faz
///   `rec.set('pedidos', ...)` e `rec.set('resultado_decisoes', ...)` por cima
///   do registro existente. Ou seja, qualquer marcação HUMANA ("confirmado",
///   "alterado", qual regra de honorário vale) seria DESTRUÍDA na extração
///   seguinte. Além disso JSON não se consulta com filtro, não tem status e
///   não aceita perícia complementar. Por isso pedido vira coleção de verdade,
///   e a extração passa a PREENCHER a coleção em vez de sobrescrever JSON.
///
/// REGRAS DE NEGÓCIO DO ANDRÉ (17/12) REFLETIDAS AQUI:
///   1. O resultado NÃO dispara pagamento. Ele DEFINE QUAL REGRA DE HONORÁRIO
///      se aplica. O pagamento do perito dispara no Financeiro (C&R $) por
///      recebimento de valores — fora deste app.
///   2. Se a última decisão MANTÉM a anterior, FICA A ANTERIOR. Cada resultado
///      é uma LINHA por instância, e `decisao` pode ser 'Confirmado (manteve)'.
///      O resultado efetivo é a última linha que NÃO seja 'Confirmado'. Quem
///      só confirmou não muda o resultado efetivo.
///   3. O resultado é POR PEDIDO, não por processo.
///   4. Pedido PADRÃO (o que toda inicial pede) fica separado e não polui a
///      tela do cliente.
///
/// ⚠ VÍNCULO COM PERÍCIA É POR TEXTO, NÃO POR RELAÇÃO:
///   a Gestão de Perícias (58892) é OUTRO backend. PocketBase não faz relation
///   entre bancos diferentes. Então `pericia_id` aqui é texto com o id do
///   registro de lá, e o vínculo inverso é feito no 58892.
migrate((app) => {
  const AUTENTICADO = '@request.auth.id != ""'
  const EDITA =
    '@request.auth.id != "" && (@request.auth.nivel = "Admin" || @request.auth.nivel = "Advogado")'

  // ───────────────────────── pedidos do processo ─────────────────────────
  const pedidos = new Collection({
    name: 'painel_pedidos',
    type: 'base',
    listRule: AUTENTICADO,
    viewRule: AUTENTICADO,
    createRule: EDITA,
    updateRule: EDITA,
    deleteRule: '@request.auth.nivel = "Admin"',
    fields: [
      { name: 'cnj', type: 'text', required: true, max: 30 },
      // o pedido como aparece na inicial
      { name: 'nome', type: 'text', required: true, max: 300 },
      // ⚠ é ESTE campo que o agente lê para decidir se o fundamento exige
      // perícia. O pedido genérico de "provas oral, documental e pericial" no
      // fim da inicial NUNCA serve de indício (decisão do André, 16/12).
      { name: 'causa_de_pedir', type: 'text', max: 4000 },
      {
        name: 'tipo',
        type: 'select',
        maxSelect: 1,
        values: ['Mérito', 'Obrigação de pagar', 'Obrigação de fazer', 'Padrão'],
      },
      { name: 'valor', type: 'number' },
      // 'A definir' é o estado inicial padrão (decisão do André, 16/12)
      {
        name: 'exige_pericia',
        type: 'select',
        maxSelect: 1,
        values: ['A definir', 'Sim', 'Não'],
      },
      // status acompanha SÓ a fase de perícia deste pedido
      {
        name: 'status',
        type: 'select',
        maxSelect: 1,
        values: [
          'Pedido na inicial',
          'Designada',
          'Agendada',
          'Realizada',
          'Aguardando laudo',
          'Aguardando esclarecimentos',
          'Concluída',
        ],
      },
      // remarcação NÃO cria status novo: muda a data com histórico (16/12)
      { name: 'data_designada', type: 'date' },
      // id do registro em pericias (58892) — outro backend, por isso texto
      { name: 'pericia_id', type: 'text', max: 60 },
      // resultado efetivo materializado para leitura rápida; a fonte da
      // verdade são as linhas de painel_pedido_resultados
      {
        name: 'resultado_efetivo',
        type: 'select',
        maxSelect: 1,
        values: ['Pendente', 'Favorável', 'Parcialmente favorável', 'Desfavorável', 'Inconclusiva'],
      },
      { name: 'regra_honorario_aplicada', type: 'text', max: 120 },
      { name: 'origem', type: 'select', maxSelect: 1, values: ['Extração', 'Manual'] },
      { name: 'id_pje', type: 'text', max: 60 },
      { name: 'fonte_trecho', type: 'text', max: 2000 },
      { name: 'a_verificar', type: 'bool' },
      { name: 'observacoes', type: 'text', max: 4000 },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
  })
  pedidos.addIndex('idx_painel_pedidos_cnj', false, 'cnj', '')
  pedidos.addIndex('idx_painel_pedidos_status', false, 'status', '')
  pedidos.addIndex('idx_painel_pedidos_pericia', false, 'pericia_id', '')
  app.save(pedidos)

  // ⚠ o id só existe depois de salvar: buscar a coleção de novo garante que a
  // relação abaixo aponte para o id real, e não para um campo vazio.
  const pedidosId = app.findCollectionByNameOrId('painel_pedidos').id
  if (!pedidosId) throw new Error('[0011] painel_pedidos salvou sem id — abortando')

  // ──────────────── resultado do pedido, por instância ────────────────
  const resultados = new Collection({
    name: 'painel_pedido_resultados',
    type: 'base',
    listRule: AUTENTICADO,
    viewRule: AUTENTICADO,
    createRule: EDITA,
    updateRule: EDITA,
    deleteRule: '@request.auth.nivel = "Admin"',
    fields: [
      {
        name: 'pedido_id',
        type: 'relation',
        required: true,
        maxSelect: 1,
        collectionId: pedidosId,
        cascadeDelete: true,
      },
      // denormalizado para consultar por processo sem passar pelo vínculo
      { name: 'cnj', type: 'text', max: 30 },
      {
        name: 'instancia',
        type: 'select',
        required: true,
        maxSelect: 1,
        values: ['Laudo', 'Sentença', 'Acórdão', 'TST'],
      },
      // ⚠ 'Confirmado (manteve)' realiza a regra 2: a linha existe para
      // registro, mas o resultado efetivo continua sendo o anterior.
      {
        name: 'decisao',
        type: 'select',
        required: true,
        maxSelect: 1,
        values: ['Confirmado (manteve)', 'Alterado', 'Não objeto', 'Pendente'],
      },
      {
        name: 'resultado',
        type: 'select',
        maxSelect: 1,
        values: [
          'Favorável',
          'Parcialmente favorável',
          'Desfavorável',
          'Inconclusiva',
          'Não se aplica',
        ],
      },
      // o que mudou, quando 'Alterado'
      { name: 'detalhe', type: 'text', max: 4000 },
      { name: 'data_decisao', type: 'date' },
      { name: 'id_pje', type: 'text', max: 60 },
      { name: 'origem', type: 'select', maxSelect: 1, values: ['Extração', 'Manual'] },
      { name: 'autor', type: 'text', max: 200 },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
  })
  resultados.addIndex('idx_painel_result_pedido', false, 'pedido_id', '')
  resultados.addIndex('idx_painel_result_cnj', false, 'cnj', '')
  app.save(resultados)

  console.log('[0011] painel_pedidos e painel_pedido_resultados criadas (vazias)')
})
