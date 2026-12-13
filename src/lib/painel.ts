import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import pb, { tokenHub, limparTokenHub } from '@/lib/pocketbase/client'

/** Quem está logado e o que pode fazer neste app.
 *  O nível vem do SERVIDOR; a tela só usa para esconder o que já está barrado lá. */
export type Permissao = {
  id: string
  email: string
  nome: string
  nivel: 'Admin' | 'Advogado' | 'Assistente' | ''
  pode_resumo: boolean
  pode_restrito: boolean
}

export function usePermissao() {
  const [permissao, setPermissao] = useState<Permissao | null>(null)
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(true)

  useEffect(() => {
    let vivo = true
    ;(async () => {
      if (!pb.authStore.isValid) {
        setCarregando(false)
        setErro('sem-sessao')
        return
      }
      try {
        const r = await pb.send('/backend/v1/painel/permissao', { method: 'GET' })
        if (!vivo) return
        setPermissao(r as Permissao)
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e)
        if (vivo) setErro(msg)
      } finally {
        if (vivo) setCarregando(false)
      }
    })()
    return () => {
      vivo = false
    }
  }, [])

  return { permissao, erro, carregando }
}

/** Chamada JSON às rotas do Painel.
 *  Sempre manda o token do Hub em X-Hub-Token: é por ele que a rota lê o Hub.
 *  Devolve o corpo ou lança com a mensagem do servidor. */
export async function chamar<T>(
  caminho: string,
  opcoes?: { metodo?: string; corpo?: unknown },
): Promise<T> {
  try {
    return (await pb.send(caminho, {
      method: opcoes?.metodo || 'GET',
      body: opcoes?.corpo,
      headers: { 'X-Hub-Token': tokenHub() },
    })) as T
  } catch (e: unknown) {
    // O PocketBase embrulha o erro do hook em `message`; o nosso vem em `erro`.
    const qualquer = e as { response?: { erro?: string; message?: string }; message?: string }
    const msg =
      qualquer?.response?.erro ||
      qualquer?.response?.message ||
      qualquer?.message ||
      'falha ao chamar o servidor'
    throw new Error(msg)
  }
}

export function nivelRotulo(nivel: string) {
  if (nivel === 'Admin') return 'Administrador'
  if (nivel === 'Advogado') return 'Advogado'
  if (nivel === 'Assistente') return 'Assistente'
  return 'Sem nível'
}

export function sair() {
  pb.authStore.clear()
  limparTokenHub()
  window.location.href = '/login'
}

export function useSessaoObrigatoria() {
  const navigate = useNavigate()
  useEffect(() => {
    if (!pb.authStore.isValid) navigate('/login', { replace: true })
  }, [navigate])
}
