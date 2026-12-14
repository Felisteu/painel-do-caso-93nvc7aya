/// protege_interno.js — REGRA ÚNICA DE ACESSO INTERNO (14/12/2026)
///
/// Autorização do André (14/12): "o acesso interno deve respeitar o perfil e a
/// autorização sobre o processo".
///
/// O DEFEITO QUE ESTE ARQUIVO CORRIGE: as rotas internas do Painel aceitavam
/// duas coisas como "autenticado":
///   (a) sessão local do app — correto;
///   (b) um token do HUB que o Hub confirmasse — ERRADO.
///
/// Como TODO cliente do portal tem token do Hub (é a identidade dele), a
/// alínea (b) deixava o cliente entrar como se fosse advogado. O nível do
/// Painel ('Admin'/'Advogado') também não era checado: a rota /painel/ficha
/// olhava `nivel`, mas /painel/publicacao e /painel/caso só olhavam "tem
/// sessão".
///
/// REGRA NOVA, uma só, usada por todas as rotas internas:
///   · sessão LOCAL do app, com nível Admin ou Advogado → pode ler;
///   · qualquer outra coisa → 401/403.
///   · token do Hub NÃO é mais aceito como identidade interna. Ele serve para
///     o Painel LER o Hub (X-Hub-Token), não para entrar no Painel.
///
/// REGRA JSVM: função no topo não é vista por outros hooks. Por isso a regra
/// vem como rota: as outras rotas chamam e recebem sim/não.
///
/// GET /backend/v1/painel/acesso?cnj=...
///   header: Authorization da sessão local do app
///   → { ok, nivel, pode_ler, motivo }
routerAdd('GET', '/backend/v1/painel/acesso', (e) => {
  if (!e.auth || !e.auth.id) {
    return e.json(401, { ok: false, pode_ler: false, motivo: 'sem sessão do Painel' })
  }
  const nivel = String(e.auth.getString('nivel') || '')
  const email = String(e.auth.getString('email') || '')
  const pode = nivel === 'Admin' || nivel === 'Advogado'
  return e.json(200, {
    ok: true,
    id: e.auth.id,
    email: email,
    nivel: nivel,
    pode_ler: pode,
    motivo: pode ? '' : 'nível ' + (nivel || 'sem nível') + ' não lê conteúdo de processo',
  })
})
