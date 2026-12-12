import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Search, Archive, FolderOpen } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import pb from '@/lib/pocketbase/client'
import { chamar } from '@/lib/painel'

type Item = {
  cnj: string
  cliente: string
  adverso: string
  vara: string
  tribunal: string
  status: string
  arquivado: boolean
}

type Resultado = {
  termo: string
  ativos: Item[]
  arquivados: Item[]
  totais: { ativos: number; arquivados: number }
}

function Lista({ itens, titulo, vazio }: { itens: Item[]; titulo: string; vazio: string }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          {titulo === 'Arquivados' ? <Archive size={17} /> : <FolderOpen size={17} />}
          {titulo}
          <Badge variant="secondary" className="ml-auto font-normal">
            {itens.length}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-0">
        {itens.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{vazio}</p>
        ) : (
          <ul className="divide-y">
            {itens.map((i) => (
              <li key={i.cnj}>
                <Link
                  to={'/caso?cnj=' + i.cnj.replace(/\D/g, '')}
                  className="block py-2.5 hover:bg-accent/50"
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-sm font-medium">
                      {i.cliente || 'Cliente não vinculado'}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">{i.status}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {i.adverso ? '× ' + i.adverso : 'sem adverso cadastrado'}
                  </p>
                  <p className="text-[11px] text-muted-foreground/80">
                    <span className="font-mono">{i.cnj}</span>
                    {i.vara ? ' · ' + i.vara : ''}
                    {i.tribunal ? ' · ' + i.tribunal : ''}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

export default function Buscar() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const inicial = params.get('q') || ''
  const [termo, setTermo] = useState(inicial)
  const [res, setRes] = useState<Resultado | null>(null)
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(false)

  useEffect(() => {
    if (!pb.authStore.isValid) {
      navigate('/login', { replace: true })
      return
    }
    const q = params.get('q') || ''
    if (q.trim().length < 3) return
    setCarregando(true)
    setErro('')
    ;(async () => {
      try {
        setRes(
          await chamar<Resultado>('/backend/v1/painel/busca?q=' + encodeURIComponent(q.trim())),
        )
      } catch (e) {
        setErro(e instanceof Error ? e.message : String(e))
      } finally {
        setCarregando(false)
      }
    })()
  }, [params, navigate])

  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Buscar processos</h1>
      <p className="mb-4 text-sm text-muted-foreground">
        Aceita CNJ com ou sem máscara, nome do cliente e nome do adverso — em qualquer polo.
      </p>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (termo.trim().length >= 3) setParams({ q: termo.trim() })
        }}
        className="mb-6 flex gap-2"
      >
        <div className="relative flex-1">
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            size={16}
          />
          <Input
            value={termo}
            onChange={(e) => setTermo(e.target.value)}
            placeholder="Ex.: 0000285-98.2022.5.05.0311, Cristiano, Servitec"
            className="pl-9"
          />
        </div>
        <Button type="submit" disabled={termo.trim().length < 3}>
          Buscar
        </Button>
      </form>

      {carregando && <p className="text-sm text-muted-foreground">Buscando…</p>}
      {erro && <p className="text-sm text-destructive">{erro}</p>}

      {res && !carregando && (
        <div className="space-y-6">
          <Lista itens={res.ativos} titulo="Ativos" vazio="Nenhum processo ativo encontrado." />
          <Lista
            itens={res.arquivados}
            titulo="Arquivados"
            vazio="Nenhum processo arquivado encontrado."
          />
          {res.ativos.length === 0 && res.arquivados.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Nada encontrado para “{res.termo}”. Tente parte do nome ou só os dígitos do CNJ.
            </p>
          )}
        </div>
      )}
    </div>
  )
}
