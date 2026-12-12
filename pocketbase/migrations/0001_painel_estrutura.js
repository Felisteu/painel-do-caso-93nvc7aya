/// 0001_painel_estrutura.js — 12/12/2026
///
/// Estrutura do Painel do Caso (app novo, separado do Hub e do 50473).
///
/// DECISÕES DO ANDRÉ (12/12, respondidas no HTML de decisões):
/// 1. Todos os usuários veem todos os processos — o desenho de "Meus processos"
///    por vínculo de advogado saiu do escopo. Sem filtro por responsável.
/// 2. Cliente NÃO usa este app: o que o cliente vê é o Meu Processo, alimentado
///    a partir daqui. Então os níveis aqui são Admin, Advogado e Assistente.
///    "Observações Restritas" é campo que SÓ ADMINISTRADOR vê.
/// 3. A lista de documentos do Acervo no Hub foi fechada (migração 0252 do Hub).
///
/// O QUE MORA AQUI (e não no Hub): o RESUMO OFICIAL do caso, as ANOTAÇÕES
/// manuais (fato informado / preferência do cliente / decisão confirmada) e as
/// OBSERVAÇÕES RESTRITAS. O Hub continua dono de cliente, processo, adverso e
/// telefone; o Painel lê de lá e não copia.
migrate(
  (app) => {
    // ---------- nível de acesso no próprio usuário do Painel ----------
    const users = app.findCollectionByNameOrId('_pb_users_auth_')
    if (!users.fields.getByName('nivel')) {
      users.fields.add(
        new SelectField({
          name: 'nivel',
          maxSelect: 1,
          values: ['Admin', 'Advogado', 'Assistente'],
          required: false,
        }),
      )
    }
    // ninguém muda o próprio nível pela API (`nivel` é o único campo de
    // permissão que existe nesta coleção — `perfil` não existe aqui, e citá-lo
    // numa regra derruba a migração inteira)
    users.updateRule = 'id = @request.auth.id && @request.body.nivel:changed = false'
    app.save(users)

    // ---------- resumo oficial do caso ----------
    const resumo = new Collection({
      name: 'painel_resumos',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule:
        "@request.auth.id != '' && (@request.auth.nivel = 'Admin' || @request.auth.nivel = 'Advogado')",
      updateRule:
        "@request.auth.id != '' && (@request.auth.nivel = 'Admin' || @request.auth.nivel = 'Advogado')",
      deleteRule: "@request.auth.nivel = 'Admin'",
      fields: [
        { name: 'cnj', type: 'text', max: 30, required: true },
        { name: 'fase_caso', type: 'text', max: 300 },
        { name: 'o_que_mudou', type: 'text', max: 2000 },
        { name: 'proxima_providencia', type: 'text', max: 500 },
        { name: 'proxima_data', type: 'date' },
        { name: 'em_discussao', type: 'text', max: 8000 },
        { name: 'o_que_aconteceu', type: 'text', max: 8000 },
        { name: 'o_que_pendente', type: 'text', max: 8000 },
        { name: 'fontes', type: 'json', maxSize: 200000 },
        { name: 'estado', type: 'text', max: 30 },
        { name: 'atualizado_em', type: 'date' },
        { name: 'atualizado_por', type: 'text', max: 120 },
        { name: 'versao', type: 'number', onlyInt: true },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_painel_resumo_cnj ON painel_resumos (cnj)'],
    })
    app.save(resumo)

    // ---------- anotações manuais (os três tipos) ----------
    const anot = new Collection({
      name: 'painel_anotacoes',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule:
        "@request.auth.id != '' && (@request.auth.nivel = 'Admin' || @request.auth.nivel = 'Advogado')",
      // anotação não se edita: corrige-se com outra. Sem update para ninguém.
      updateRule: null,
      deleteRule: "@request.auth.nivel = 'Admin'",
      fields: [
        { name: 'cnj', type: 'text', max: 30, required: true },
        {
          name: 'tipo',
          type: 'select',
          maxSelect: 1,
          required: true,
          values: ['Fato informado', 'Preferência do cliente', 'Decisão confirmada'],
        },
        { name: 'texto', type: 'text', max: 4000, required: true },
        { name: 'autor_email', type: 'text', max: 200 },
        { name: 'autor_nome', type: 'text', max: 200 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_painel_anot_cnj ON painel_anotacoes (cnj)',
        'CREATE INDEX idx_painel_anot_tipo ON painel_anotacoes (tipo)',
      ],
    })
    app.save(anot)

    // ---------- OBSERVAÇÕES RESTRITAS: só Admin lê e só Admin escreve ----------
    const restrito = new Collection({
      name: 'painel_restrito',
      type: 'base',
      listRule: "@request.auth.nivel = 'Admin'",
      viewRule: "@request.auth.nivel = 'Admin'",
      createRule: "@request.auth.nivel = 'Admin'",
      updateRule: "@request.auth.nivel = 'Admin'",
      deleteRule: "@request.auth.nivel = 'Admin'",
      fields: [
        { name: 'cnj', type: 'text', max: 30, required: true },
        { name: 'texto', type: 'text', max: 8000, required: true },
        { name: 'autor_email', type: 'text', max: 200 },
        { name: 'autor_nome', type: 'text', max: 200 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE INDEX idx_painel_restrito_cnj ON painel_restrito (cnj)'],
    })
    app.save(restrito)

    // ---------- linha do tempo (marcos consolidados) ----------
    const linha = new Collection({
      name: 'painel_linha_tempo',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.nivel = 'Admin'",
      fields: [
        { name: 'cnj', type: 'text', max: 30, required: true },
        { name: 'data', type: 'date', required: true },
        {
          name: 'tipo',
          type: 'select',
          maxSelect: 1,
          required: true,
          values: ['Publicação', 'Audiência', 'Prazo', 'Peça', 'Anotação', 'Outro'],
        },
        { name: 'titulo', type: 'text', max: 400, required: true },
        { name: 'detalhe', type: 'text', max: 4000 },
        { name: 'origem_app', type: 'text', max: 40 },
        { name: 'origem_id', type: 'text', max: 60 },
        { name: 'origem_url', type: 'text', max: 500 },
        { name: 'grupo', type: 'text', max: 60 },
        { name: 'chave_unica', type: 'text', max: 120, required: true },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_painel_linha_chave ON painel_linha_tempo (chave_unica)',
        'CREATE INDEX idx_painel_linha_cnj ON painel_linha_tempo (cnj)',
        'CREATE INDEX idx_painel_linha_data ON painel_linha_tempo (data)',
      ],
    })
    app.save(linha)
  },
  (app) => {
    const nomes = ['painel_linha_tempo', 'painel_restrito', 'painel_anotacoes', 'painel_resumos']
    for (let i = 0; i < nomes.length; i++) {
      try {
        app.delete(app.findCollectionByNameOrId(nomes[i]))
      } catch (_) {}
    }
  },
)
