import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AlertTriangle, CalendarDays, FileWarning, ListChecks, Search } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import pb from '@/lib/pocketbase/client'
import { chamar, dataBR, dataHoraBR } from '@/lib/painel'

type Linha = {
  cnj: string
  parte: string
  quando: string
  motivo: string
  tipo: string
  origem: string
  executor?: string
  descricao?: string
}

type Tarefa = {
  id: string
  titulo: string
  cnj: string
  cnj_fmt: string
  parte: string
  responsavel: string
  quando: string
  origem: string
  observacao: string
  atrasada: boolean
}

type Dashboard = {
  prazos: Linha[]
  audiencias: Linha[]
  tarefas: Tarefa[]
  totais: { prazos: number; audiencias: number; tarefas: number }
  erro_fonte: Record<string, string>
  erro_tarefas: string
  fonte_prazos?: 'prazos' | 'eventos'
  erro_prazos?: string
  limitacao?: Record<string, string>
}

function Bloco({
  titulo,
  icone,
  linhas,
  vazio,
  erroFonte,
  limitacaoFonte,
  tom,
}: {
  titulo: string
  icone: React.ReactNode
  linhas: Linha[]
  vazio: string
  erroFonte?: string
  limitacaoFonte?: string
  tom: 'ambar' | 'marinho' | 'verde'
}) {
  const navigate = useNavigate()
  const cor =
    tom === 'ambar'
      ? 'text-[hsl(var(--chart-3))]'
      : tom === 'verde'
        ? 'text-[hsl(var(--chart-2))]'
        : 'text-primary'

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <span className={cor}>{icone}</span>
          {titulo}
          <Badge variant="secondary" className="ml-auto font-normal">
            {linhas.length}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-0">
        {erroFonte ? (
          <div className="rounded-md border border-[hsl(var(--chart-3))]/40 bg-[hsl(var(--chart-3))]/10 p-3 text-xs">
            <p className="font-medium">Não consegui ler esta fonte.</p>
            <p className="mt-0.5 text-muted-foreground">{erroFonte}</p>
            <p className="mt-1 text-muted-foreground">
              Isto não significa que não há nada — significa que o número não foi lido.
            </p>
          </div>
        ) : linhas.length === 0 ? (
          <div className="py-4 text-center text-sm text-muted-foreground">
            <p>{vazio}</p>
            {limitacaoFonte && (
              <p className="mt-1 text-xs text-muted-foreground/80">{limitacaoFonte}</p>
            )}
          </div>
        ) : (
          <ul className="divide-y">
            {linhas.map((l, i) => (
              <li key={l.tipo + l.origem + i} className="py-2.5">
                <button
                  onClick={() => navigate('/caso?cnj=' + l.cnj)}
                  className="flex w-full flex-col gap-0.5 text-left hover:bg-accent/50"
                >
                  {/* O conteúdo abaixo é o MESMO do evento no Google Agenda:
                      título = {sigla do executor}-{tipo}-{cliente}; dia = vencimento
                      fatal; descrição = Processo/Cliente/Adverso/Tipo/Tribunal. */}
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-mono text-xs font-semibold tabular-nums">
                      {dataBR(l.quando)}
                    </span>
                    {l.executor && (
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {l.executor}
                      </span>
                    )}
                  </div>
                  <span className="text-sm font-medium leading-snug">{l.motivo}</span>
                  {l.parte && l.parte !== l.motivo && (
                    <span className="text-[11px] text-muted-foreground">{l.parte}</span>
                  )}
                  {l.cnj && (
                    <span className="font-mono text-[11px] text-muted-foreground/80">{l.cnj}</span>
                  )}
                </button>
                {l.descricao && (
                  <details className="mt-1">
                    <summary className="cursor-pointer text-[11px] text-primary hover:underline">
                      ver a descrição do evento
                    </summary>
                    <pre className="mt-1 whitespace-pre-wrap rounded bg-muted/60 p-2 text-[11px] leading-relaxed text-muted-foreground">
                      {l.descricao}
                    </pre>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

/** Tarefas em aberto — as mesmas do Portal do Advogado e do Portal da Assistente.
 *  Vêm da rota de tarefas do Hub com o token do usuário: sócio/admin vê a
 *  carteira inteira, os demais veem as suas. Não é lista nova nem cópia. */
function BlocoTarefas({ tarefas, erro }: { tarefas: Tarefa[]; erro: string }) {
  const navigate = useNavigate()
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <span className="text-[hsl(var(--chart-4))]">
            <ListChecks size={18} />
          </span>
          Tarefas em aberto
          <Badge variant="secondary" className="ml-auto font-normal">
            {tarefas.length}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-0">
        {erro ? (
          <div className="rounded-md border border-[hsl(var(--chart-3))]/40 bg-[hsl(var(--chart-3))]/10 p-3 text-xs">
            <p className="font-medium">Não consegui ler as tarefas.</p>
            <p className="mt-0.5 text-muted-foreground">{erro}</p>
          </div>
        ) : tarefas.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Nenhuma tarefa em aberto.
          </p>
        ) : (
          <ul className="divide-y">
            {tarefas.map((t) => (
              <li key={t.id}>
                <button
                  onClick={() => (t.cnj ? navigate('/caso?cnj=' + t.cnj) : undefined)}
                  className={
                    'flex w-full flex-col gap-0.5 py-2.5 text-left ' +
                    (t.cnj ? 'hover:bg-accent/50' : 'cursor-default')
                  }
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="truncate text-sm font-medium">{t.titulo}</span>
                    <span
                      className={
                        'shrink-0 text-xs tabular-nums ' +
                        (t.atrasada ? 'font-semibold text-destructive' : 'text-muted-foreground')
                      }
                    >
                      {dataBR(t.quando) || 'sem data'}
                    </span>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {t.responsavel || 'sem responsável'}
                    {t.parte ? ' · ' + t.parte : ''}
                  </span>
                  {t.cnj_fmt && (
                    <span className="font-mono text-[11px] text-muted-foreground/80">
                      {t.cnj_fmt}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

export default function Dashboard() {
  const navigate = useNavigate()
  const [dados, setDados] = useState<Dashboard | null>(null)
  const [erro, setErro] = useState('')
  const [termo, setTermo] = useState('')

  useEffect(() => {
    if (!pb.authStore.isValid) {
      navigate('/login', { replace: true })
      return
    }
    ;(async () => {
      try {
        setDados(await chamar<Dashboard>('/backend/v1/painel/dashboard'))
      } catch (e) {
        setErro(e instanceof Error ? e.message : String(e))
      }
    })()
  }, [navigate])

  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      <div className="mb-5">
        <h1 className="text-2xl font-semibold tracking-tight">O que pede atenção</h1>
        <p className="text-sm text-muted-foreground">
          Todos os processos do escritório. Clique numa linha para abrir o caso.
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (termo.trim().length >= 3) navigate('/buscar?q=' + encodeURIComponent(termo.trim()))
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
            placeholder="CNJ (com ou sem máscara), nome do cliente ou do adverso"
            className="pl-9"
          />
        </div>
        <Button type="submit" disabled={termo.trim().length < 3}>
          Buscar
        </Button>
      </form>

      {erro && (
        <div className="mb-4 flex items-start gap-2 rounded-md border border-[hsl(var(--chart-3))]/40 bg-[hsl(var(--chart-3))]/10 p-3 text-sm">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-[hsl(var(--chart-3))]" />
          <div>
            <p className="font-medium">Não foi possível montar o painel.</p>
            <p className="text-muted-foreground">{erro}</p>
          </div>
        </div>
      )}

      {!dados && !erro && (
        <div className="grid gap-4 md:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Card key={i} className="h-64 animate-pulse bg-muted/40" />
          ))}
        </div>
      )}

      {dados && (
        <div className="space-y-4">
          {Object.values(dados.erro_fonte || {}).some(Boolean) && (
            <div className="flex items-start gap-2 rounded-md border border-[hsl(var(--chart-3))]/40 bg-[hsl(var(--chart-3))]/10 p-3 text-sm">
              <AlertTriangle size={16} className="mt-0.5 shrink-0 text-[hsl(var(--chart-3))]" />
              <div>
                <p className="font-medium">Há fonte sem leitura agora.</p>
                <p className="text-xs text-muted-foreground">
                  Cada bloco abaixo diz qual é. Nenhum número aqui foi inventado.
                </p>
              </div>
            </div>
          )}
          <div className="grid gap-4 md:grid-cols-3">
            <Bloco
              titulo="Prazos fatais próximos"
              icone={<FileWarning size={18} />}
              linhas={dados.prazos}
              vazio="Nenhum prazo fatal vencendo nos próximos 30 dias."
              erroFonte={dados.erro_prazos || dados.erro_fonte?.prazos}
              tom="ambar"
            />
            <Bloco
              titulo="Audiências"
              icone={<CalendarDays size={18} />}
              linhas={dados.audiencias}
              vazio="Nenhuma audiência marcada nos próximos 60 dias."
              erroFonte={dados.erro_fonte?.audiencias}
              tom="marinho"
            />
            <BlocoTarefas tarefas={dados.tarefas || []} erro={dados.erro_tarefas || ''} />
          </div>
        </div>
      )}

      <p className="mt-6 text-xs text-muted-foreground">
        Prazos fatais e audiências vêm dos eventos da Gestão de Prazos e da Gestão de Audiências no
        Hub; tarefas vêm da mesma lista usada pelo Portal do Advogado e pelo Portal da Assistente;
        partes e telefone, do Hub de Cadastros. Esta tela só lê as fontes e não altera nada nelas.
        Prazo interno não entra aqui. Ver{' '}
        <Link to="/buscar" className="text-primary hover:underline">
          busca de processos
        </Link>
        .
      </p>
    </div>
  )
}
