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
 * O que acontece ao entrar:
 *  1. autentica no Hub e guarda o token do Hub (é o que permite ler processos);
 *  2. troca esse token por uma sessão local, para o app saber o nível;
 *  3. o nível vem do banco deste app, não da tela.
 */
const HUB = 'https://hub-de-cadastros-1f843.goskip.app'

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
      // 1. autentica no Hub
      let tokenHub = ''
      try {
        const r = await fetch(HUB + '/api/collections/users/auth-with-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identity: email.trim(), password: senha }),
        })
        const d = await r.json()
        if (r.status !== 200 || !d.token) {
          setErro('E-mail ou senha do Hub não conferem.')
          return
        }
        tokenHub = d.token
      } catch {
        setErro('Não consegui falar com o Hub agora. Tente de novo em instantes.')
        return
      }

      // 2. troca o token do Hub por uma sessão local (define o nível)
      const r2 = await pb.send('/backend/v1/painel/login-hub', {
        method: 'POST',
        body: { token: tokenHub },
      })
      if (!r2?.token) {
        setErro('Entrei no Hub, mas este app não liberou o acesso. Fale com o administrador.')
        return
      }
      pb.authStore.save(r2.token, r2.record)
      guardarTokenHub(tokenHub)
      if (!r2.record?.nivel) {
        setErro(
          'Sua conta existe, mas ainda não tem nível definido no Painel. Peça ao administrador.',
        )
        pb.authStore.clear()
        limparTokenHub()
        return
      }
      navigate('/', { replace: true })
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'não foi possível entrar')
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
