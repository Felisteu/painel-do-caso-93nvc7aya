/// 0002_fecha_cadastro_e_nivel.js — 12/12/2026
///
/// DEFEITO ACHADO NO PRÓPRIO APP, no dia da construção: a coleção `users` nasceu
/// com `createRule: ""` — ou seja, QUALQUER pessoa, sem login, criava usuário,
/// e escolhia o próprio `nivel`. Testado: um POST anônimo criou um usuário com
/// `nivel: "Assistente"` e ele entrou normalmente. Nível é a única coisa que
/// separa advogado de assistente neste app, então cadastro aberto anula a
/// permissão inteira.
///
/// REGRA NOVA:
///   - cadastro público: FECHADO (createRule = null);
///   - quem administra cria os usuários e define o nível;
///   - `listRule`/`viewRule` continuam `id = @request.auth.id`: cada um vê só o
///     próprio registro. O nível que o app usa vem do token, não de uma consulta
///     à lista, então fechar a lista não quebra a tela.
///   - `updateRule`: o próprio usuário edita o perfil, mas NÃO o nível.
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('_pb_users_auth_')
    users.createRule = null
    users.listRule = 'id = @request.auth.id'
    users.viewRule = 'id = @request.auth.id'
    users.updateRule = 'id = @request.auth.id && @request.body.nivel:changed = false'
    users.deleteRule = null
    app.save(users)
  },
  (app) => {
    // volta ao estado do template (cadastro aberto) — só para reverter com consciência
    const users = app.findCollectionByNameOrId('_pb_users_auth_')
    users.createRule = ''
    users.updateRule = 'id = @request.auth.id'
    app.save(users)
  },
)
