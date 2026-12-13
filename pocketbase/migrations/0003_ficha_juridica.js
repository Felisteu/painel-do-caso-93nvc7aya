/// 0003 — Ficha Jurídica do caso + liberação explícita ao Meu Processo (13/12/2026)
///
/// Decisões do André em 13/12:
///  - A ficha mora no PAINEL (uma por CNJ). A extração por peça continua no Acervo.
///  - Os campos são os 9 da FICHA do Expert Fernando Rolla.
///  - Admin e Advogado veem e editam a ficha.
///  - O Meu Processo NÃO lê a ficha: lê só `painel_publicacao`, lista explícita.
///  - "Documentos juntados × não juntados" NUNCA vira uma frase só: o que está
///    nos autos é medido; a ausência é inferida e vai marcada como A VERIFICAR.
///
/// ⚠ Os campos `*_fonte` guardam o lastro (ID do PJe + trecho). Campo sem fonte
/// não é fato: vira A VERIFICAR na tela. Essa é a regra que impede invenção.
migrate((app) => {
  const NOW = '@request.auth.id != ""'
  const PODE = `@request.auth.id != "" && (@request.auth.nivel = "Admin" || @request.auth.nivel = "Advogado")`

  // ─────────────── painel_ficha: a Ficha Jurídica do caso ───────────────
  const ficha = new Collection({
    name: 'painel_ficha',
    type: 'base',
    listRule: NOW,
    viewRule: NOW,
    createRule: PODE,
    updateRule: PODE,
    deleteRule: '@request.auth.nivel = "Admin"',
    fields: [
      { name: 'cnj', type: 'text', required: true, max: 30 },

      // 1. Partes e dados do contrato
      { name: 'reclamante', type: 'text', max: 300 },
      { name: 'reclamante_cpf', type: 'text', max: 20 },
      { name: 'reclamada', type: 'text', max: 300 },
      { name: 'reclamada_cnpj', type: 'text', max: 25 },
      { name: 'funcao', type: 'text', max: 300 },
      { name: 'data_admissao', type: 'date' },
      { name: 'data_desligamento', type: 'date' },
      { name: 'tipo_desligamento', type: 'text', max: 120 },
      { name: 'salario', type: 'number' },

      // 2. Pedidos e valores (um por linha; valor separado do pedido)
      { name: 'pedidos', type: 'json', maxSize: 500000 },
      { name: 'valor_da_causa', type: 'number' },
      { name: 'soma_pedidos', type: 'number' },

      // 3. Teses
      { name: 'teses_inicial', type: 'json', maxSize: 300000 },
      { name: 'teses_defesa', type: 'json', maxSize: 300000 },

      // 4. Lacunas e fragilidades
      { name: 'lacunas', type: 'json', maxSize: 300000 },

      // 5. Marcos prescricionais (calculados, com a conta visível)
      { name: 'data_distribuicao', type: 'date' },
      { name: 'prescricao_quinquenal', type: 'date' },
      { name: 'prescricao_bienal', type: 'date' },
      { name: 'prescricao_observacao', type: 'text', max: 2000 },

      // 6. Documentos: DUAS listas, nunca uma frase
      { name: 'pecas_nos_autos', type: 'json', maxSize: 300000 },
      { name: 'ausencia_suspeita', type: 'json', maxSize: 300000 },

      // 7. Fase e decisões
      { name: 'fase_atual', type: 'text', max: 200 },
      { name: 'decisoes', type: 'json', maxSize: 500000 },
      { name: 'resultado_atual', type: 'text', max: 4000 },

      // 8. Lastro: de onde veio cada bloco
      { name: 'fontes', type: 'json', maxSize: 300000 },
      { name: 'a_verificar', type: 'json', maxSize: 200000 },

      { name: 'estado', type: 'text', max: 30 },
      { name: 'atualizado_em', type: 'date' },
      { name: 'atualizado_por', type: 'text', max: 200 },
      { name: 'versao', type: 'number', onlyInt: true },

      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
  })
  ficha.addIndex('idx_painel_ficha_cnj', true, 'cnj', '')
  app.save(ficha)

  // ─────────────── painel_publicacao: o que o Meu Processo pode ler ───────────────
  // Lista explícita, campo por campo. O Meu Processo NÃO tem permissão de ler a
  // ficha: expor é um ato, não um vazamento por descuido.
  const pub = new Collection({
    name: 'painel_publicacao',
    type: 'base',
    listRule: NOW,
    viewRule: NOW,
    createRule: PODE,
    updateRule: PODE,
    deleteRule: '@request.auth.nivel = "Admin"',
    fields: [
      { name: 'cnj', type: 'text', required: true, max: 30 },
      { name: 'campo', type: 'text', required: true, max: 120 },
      { name: 'valor', type: 'text', max: 8000 },
      { name: 'liberado_por', type: 'text', max: 200 },
      { name: 'liberado_em', type: 'date' },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
  })
  pub.addIndex('idx_painel_pub_cnj', false, 'cnj', '')
  app.save(pub)

  console.log('[0003] painel_ficha e painel_publicacao criadas')
})
