// temp_prova_usuarios.js — ENCERRADA em 16/12/2026.
//
// Mediu o espelho de contas do Painel do Caso (produção). Resultado: só 2 contas
// — andre@ceradvocacia.com.br (nivel Admin) e teste.painel@example.test
// (nivel Assistente). A Esther NÃO tem conta no Painel ainda; ela nasce no
// primeiro login, pelo /painel/login-hub, e o nível inicial sairia 'Assistente'
// porque o perfil dela no Hub é 'Assistente Administrativo', não 'Advogado'.
//
// Encerrada porque a rota não exigia autenticação.
routerAdd('GET', '/backend/v1/temp/prova-usuarios', (e) => {
  return e.json(410, { ok: false, motivo: 'sonda_encerrada' })
})
