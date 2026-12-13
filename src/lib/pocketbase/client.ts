import PocketBase from 'pocketbase'

const pb = new PocketBase(import.meta.env.VITE_POCKETBASE_URL)
pb.autoCancellation(false)

/**
 * O Hub é a fonte de identidade de todo o ecossistema. Guardamos aqui o token
 * do Hub do usuário, para mandar em X-Hub-Token nas leituras — é por ele que o
 * Painel lê processos, clientes, prazos e audiências, sem nenhum segredo.
 * Fica só na memória da aba (sessionStorage): fechar o navegador desloga.
 */
const CHAVE = 'painel_hub_token'

export function guardarTokenHub(token: string) {
  try {
    sessionStorage.setItem(CHAVE, token)
  } catch {
    /* aba sem storage: segue sem cache */
  }
}

export function tokenHub(): string {
  try {
    return sessionStorage.getItem(CHAVE) || ''
  } catch {
    return ''
  }
}

export function limparTokenHub() {
  try {
    sessionStorage.removeItem(CHAVE)
  } catch {
    /* nada */
  }
}

export default pb
