/// rota_permissao.js
///
/// Painel do Caso (app 89339). Fonte: usuário autenticado no próprio Painel.
///
/// REGRA JSVM: toda a lógica inline no callback — constante ou função fora do
/// callback não é vista pelo pool que executa o handler (erro já cometido nesta
/// construção: `PAINEL_APPS` no topo derrubou a integração). Cada arquivo tem
/// UMA rota, porque hook fantasma sobrevive a delete e uma rota por arquivo é
/// o que permite encerrar uma sem derrubar as outras.

routerAdd('GET', '/backend/v1/painel/permissao', (e) => {
  if (!e.auth || !e.auth.id) return e.json(401, { erro: 'não autenticado' })
  const nivel = e.auth.getString('nivel') || ''
  return e.json(200, {
    ok: true,
    id: e.auth.id,
    email: e.auth.getString('email'),
    nome: e.auth.getString('name'),
    nivel: nivel,
    pode_resumo: nivel === 'Admin' || nivel === 'Advogado',
    pode_restrito: nivel === 'Admin',
  })
})
