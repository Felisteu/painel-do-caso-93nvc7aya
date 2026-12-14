/// 0009 — FECHA A LEITURA AMPLA DAS COLEÇÕES DO PAINEL (14/12/2026)
///
/// Autorização do André (14/12 22:47): "corrigir e publicar em produção somente
/// a correção de acesso do Painel do Caso descrita no seu parecer. Feche a
/// leitura ampla da ficha, do resumo e dos dados liberados."
///
/// O QUE ESTAVA ERRADO (medido em produção):
///   painel_ficha      listRule: @request.auth.id != ''
///   painel_resumos    listRule: @request.auth.id != ''
///   painel_publicacao listRule: @request.auth.id != ''
///   painel_anotacoes  listRule: @request.auth.id != ''
///
/// `@request.auth.id != ''` significa "qualquer pessoa autenticada", sem
/// filtro de CNJ, de vínculo ou de perfil. Toda conta criada pelo login do Hub
/// (rota_login_hub cria espelho local para qualquer usuário do Hub) caía nessa
/// regra. Verificado: com um token de sessão do app, a leitura devolvia a ficha
/// inteira — nome das partes e valor da causa.
///
/// O QUE FICA DAQUI EM DIANTE:
///   · NINGUÉM lê essas coleções direto pela API. Nem Admin.
///   · A leitura passa a ser SÓ pelas rotas do servidor, que já validam
///     sessão + perfil (Admin/Advogado), e que passam a validar também o
///     VÍNCULO do CNJ com o cliente quando quem pede é o portal.
///   · Escrita direta também fecha: as rotas do Painel usam $app.save, que não
///     passa por regra de coleção.
///
/// POR QUE FECHAR PARA TODOS, inclusive Admin: a API do PocketBase não tem
/// como receber o CNJ da URL nas regras de listagem de forma confiável por
/// perfil. Deixar o Admin ler direto manteria a porta aberta para o caso de
/// uma conta indevida nascer Admin (o login promove a Admin quem o Hub marcar
/// como Admin). O caminho legítimo de leitura são as rotas — e elas continuam
/// funcionando para Admin e Advogado, como antes.
migrate((app) => {
  const alvos = [
    'painel_ficha',
    'painel_resumos',
    'painel_publicacao',
    'painel_anotacoes',
    'painel_linha_tempo',
  ]

  for (let i = 0; i < alvos.length; i++) {
    const nome = alvos[i]
    let col = null
    try {
      col = app.findCollectionByNameOrId(nome)
    } catch (_) {
      console.log('[0009] coleção ausente, ignorada: ' + nome)
      continue
    }
    // null em regra = ninguém, por nenhuma via. É o mais seguro.
    col.listRule = null
    col.viewRule = null
    col.createRule = null
    col.updateRule = null
    // deleteRule segue null — apagar só por rota/superuser
    app.save(col)
    console.log('[0009] fechada: ' + nome)
  }

  // painel_restrito já estava Admin-only e NÃO é lido por ninguém além da rota
  // /painel/restrito (que exige Admin). Fechar também, para não depender de
  // `nivel` que pode ser promovido pelo login.
  try {
    const r = app.findCollectionByNameOrId('painel_restrito')
    r.listRule = null
    r.viewRule = null
    r.createRule = null
    r.updateRule = null
    app.save(r)
    console.log('[0009] fechada: painel_restrito')
  } catch (_) {}

  console.log('[0009] leitura ampla encerrada: só pelas rotas do servidor')
})
