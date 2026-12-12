import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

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
      await pb.collection('users').authWithPassword(email.trim(), senha)
      // O nível de acesso é conferido no servidor; aqui só evitamos mandar
      // para a tela uma sessão sem nível, que não veria nada.
      const p = await pb.send('/backend/v1/painel/permissao', { method: 'GET' })
      if (!p?.nivel) {
        setErro(
          'Sua conta existe, mas ainda não tem nível de acesso no Painel. Peça ao administrador.',
        )
        pb.authStore.clear()
        return
      }
      navigate('/', { replace: true })
    } catch {
      setErro('E-mail ou senha não conferem.')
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
          <CardDescription>C&amp;R Advocacia</CardDescription>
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
              <Label htmlFor="senha">Senha</Label>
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
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
