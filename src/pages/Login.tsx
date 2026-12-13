import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import pb, { guardarTokenHub, limparTokenHub } from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

/**
 * Entrada do Painel do Caso — igual aos outros apps do escritório:
 * a pessoa entra com o e-mail e a senha DO HUB. Não existe senha própria aqui.
 *
 * ⚠ O login NÃO é feito pelo navegador: o Hub público recusa POST em /api/…
 * (nginx 405). Quem autentica é o servidor deste app (`/painel/login-hub`), e
 * ele devolve duas coisas:
 *   - `token`: sessão local, que carrega o nível;
 *   - `hub_token`: o token do Hub, guardado na aba e mandado em X-Hub-Token
 *     para ler processos, prazos e audiências.
 */
export default function Login() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(false)

  async function entrar(ev: React.FormEvent) {
    ev.preventDefault()
    setErro('')
    setCarregando(true)
    try {
      const r = await pb.send('/backend/v1/painel/login-hub', {
        method: 'POST',
        body: { email: email.trim(), senha },
      })

      if (!r?.token) {
        setErro('Entrei no Hub, mas este app não liberou o acesso. Fale com o administrador.')
        return
      }
      pb.authStore.save(r.token, r.record)
      guardarTokenHub(String(r.hub_token || ''))

      if (!r.record?.nivel) {
        setErro(
          'Sua conta existe, mas ainda não tem nível definido no Painel. Peça ao administrador.',
        )
        pb.authStore.clear()
        limparTokenHub()
        return
      }
      navigate('/', { replace: true })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      // mensagem do servidor já vem em português, com o motivo
      setErro(
        msg.includes('não conferem')
          ? 'E-mail ou senha do Hub não conferem.'
          : msg || 'não foi possível entrar',
      )
    } finally {
      setCarregando(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[hsl(var(--sidebar-background))] px-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <div className="mb-2 h-9 w-9 rounded bg-[hsl(var(--sidebar-ring))]" aria-hidden />
          <CardTitle className="text-xl">Painel do Caso</CardTitle>
          <CardDescription>C&amp;R Advocacia — entre com o mesmo acesso do Hub</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={entrar} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email">E-mail</Label>
              <Input
                id="email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="senha">Senha do Hub</Label>
              <Input
                id="senha"
                type="password"
                autoComplete="current-password"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                required
              />
            </div>
            {erro && <p className="text-sm text-destructive">{erro}</p>}
            <Button type="submit" className="w-full" disabled={carregando}>
              {carregando ? 'Entrando…' : 'Entrar'}
            </Button>
            <p className="text-center text-xs text-muted-foreground">
              Não há senha separada para este app: o acesso é o do Hub de Cadastros.
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
