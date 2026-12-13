/// 0003_usuario_admin_inicial.js — 12/12/2026
///
/// Cria o usuário do André neste app, como Admin. O app é novo e a coleção de
/// usuários nasceu com cadastro público, que a 0002 fechou — sem esta migração
/// não há ninguém para entrar e conceder os outros acessos.
///
/// A senha vem de SEGREDO, nunca do código: `PAINEL_ADMIN_PASSWORD`. Se o
/// segredo não existir, a migração ABORTA em vez de gravar uma senha padrão
/// (padrão já usado na 0186 do Hub).
///
/// Os demais usuários (advogado, assistente) são criados depois, com o nível
/// que o André definir — não invente nível para ninguém.
migrate(
  (app) => {
    const senha = $secrets.get('PAINEL_ADMIN_PASSWORD') || ''
    if (!senha) {
      throw new Error('Segredo PAINEL_ADMIN_PASSWORD ausente — migração abortada.')
    }
    const email = 'andre@ceradvocacia.com.br'
    try {
      const u = app.findAuthRecordByEmail('_pb_users_auth_', email)
      u.setPassword(senha)
      u.set('name', 'André Renault')
      u.set('nivel', 'Admin')
      u.setVerified(true)
      app.save(u)
    } catch (_) {
      const col = app.findCollectionByNameOrId('_pb_users_auth_')
      const u = new Record(col)
      u.setEmail(email)
      u.setPassword(senha)
      u.setVerified(true)
      u.set('name', 'André Renault')
      u.set('nivel', 'Admin')
      app.save(u)
    }
  },
  (app) => {
    try {
      const u = app.findAuthRecordByEmail('_pb_users_auth_', 'andre@ceradvocacia.com.br')
      app.delete(u)
    } catch (_) {}
  },
)
