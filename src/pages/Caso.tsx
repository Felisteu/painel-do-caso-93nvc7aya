import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, Copy, FileText, Lock, Phone, Plus } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import pb from '@/lib/pocketbase/client'
import { chamar, dataBR, dataHoraBR } from '@/lib/painel'

type Prazo = {
  id: string
  tipo: string
  origem: string
  fatal: string
  executor: string
  executor_id: string
  status: string
  protocolado_em: string
  protocolo_numero: string
  protocolado_por: string
  titulo?: string
  descricao?: string
}

type Preparacao = {
  audiencia_id: string
  tarefa: string
  data: string
  dias: number
  data_audiencia: string
  tipo_audiencia: string
}

type PedidoFicha = {
  pedido: string
  valor: number | null
  trecho?: string
  id_pje?: string
}

type AVerificar = { campo: string; motivo: string; fonte?: string }

type Ficha = {
  reclamante: string
  reclamante_cpf: string
  reclamada: string
  reclamada_cnpj: string
  funcao: string
  data_admissao: string
  data_desligamento: string
  tipo_desligamento: string
  salario: number | null
  valor_da_causa: number | null
  soma_pedidos: number
  pedidos: PedidoFicha[]
  teses_inicial: PedidoFicha[]
  teses_defesa: PedidoFicha[]
  data_distribuicao: string
  data_distribuicao_fonte?: string
  prescricao_quinquenal: string
  prescricao_bienal: string
  prescricao_observacao: string
  pecas_nos_autos: { id_pje: string; peca: string; chars: number }[]
  ausencia_suspeita: { peca: string; motivo: string; marca: string; aviso: string }[]
  contrato_em_vigor?: boolean
  contrato_em_vigor_trecho?: string
  prescricao_aplicavel?: boolean
  fase_atual: string
  decisoes: { tipo: string; id_pje: string; dispositivo: string }[]
  fontes: { campo: string; id_pje: string; trecho: string }[]
  a_verificar: AVerificar[]
  versao?: number
  estado?: string
  atualizado_em?: string
}

type Caso = {
  nivel: string
  cnj: string
  cnj_formatado: string
  erro_fonte?: Record<string, string>
  limitacao?: Record<string, string>
  processo: {
    status: string
    fase: string
    vara: string
    comarca: string
    tribunal: string
    tipo_acao: string
    valor_causa: number
    distribuicao: string
  } | null
  cliente: { id: string; nome: string; telefone: string; polo: string } | null
  adverso: { id: string; nome: string; polo: string; telefone: string } | null
  adversos: { id: string; nome: string; polo: string; telefone: string }[]
  adverso_texto: string
  prazos: Prazo[]
  preparacao?: Preparacao[]
  fonte_preparacao?: string
  erro_preparacao?: string
  audiencias: {
    id: string
    tipo: string
    modalidade: string
    data_hora: string
    status: string
    executor: string
  }[]
  publicacoes: {
    id: string
    tipo: string
    data: string
    status: string
  }[]
  pecas: { id_pje: string; peca: string; ordem: number; estado: string }[]
  resumo: {
    fase_caso: string
    o_que_mudou: string
    proxima_providencia: string
    proxima_data: string
    estado: string
    atualizado_em: string
    atualizado_por: string
  } | null
  anotacoes: { id: string; tipo: string; texto: string; autor: string; criado: string }[]
  restritas: { id: string; texto: string; autor: string; criado: string }[]
}

function Copiar({ texto, rotulo }: { texto: string; rotulo: string }) {
  const [ok, setOk] = useState(false)
  if (!texto) return null
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(texto)
          setOk(true)
          setTimeout(() => setOk(false), 1500)
        } catch {
          setOk(false)
        }
      }}
      title={'Copiar ' + rotulo}
      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
    >
      <Copy size={12} />
      {ok ? 'copiado' : 'copiar'}
    </button>
  )
}

// Marca de campo sem fonte: a regra do Fernando (marcação em amarelo)
function AVerificar() {
  return <span className="bg-yellow-200 px-1 text-xs font-semibold text-black">A VERIFICAR</span>
}

function Linha({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[130px_1fr] gap-2 py-0.5 text-sm">
      <span className="text-muted-foreground">{rotulo}</span>
      <span className="min-w-0 break-words">{children}</span>
    </div>
  )
}

const dinheiro = (v: number) =>
  v ? v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '—'

const ABERTO = (p: Prazo) => p.status !== 'Protocolado' && p.status !== 'Cancelado'

export default function Caso() {
  const navigate = useNavigate()
  const params = new URLSearchParams(window.location.search)
  const cnj = (params.get('cnj') || '').replace(/\D/g, '')
  const aba = params.get('aba') || 'visao'

  const [caso, setCaso] = useState<Caso | null>(null)
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(true)

  const [abrirAnot, setAbrirAnot] = useState(false)
  const [tipoAnot, setTipoAnot] = useState('Fato informado')
  const [textoAnot, setTextoAnot] = useState('')
  const [salvando, setSalvando] = useState(false)

  const [textoRestrito, setTextoRestrito] = useState('')
  const [salvandoRestrito, setSalvandoRestrito] = useState(false)

  // ---- Ficha Jurídica (13/12) ----
  const [ficha, setFicha] = useState<Ficha | null>(null)
  const [erroFicha, setErroFicha] = useState('')
  const [carregandoFicha, setCarregandoFicha] = useState(false)
  const [consolidando, setConsolidando] = useState(false)
  const [contradicao, setContradicao] = useState<
    { campo: string; antes: string; agora: string; aviso: string }[] | null
  >(null)

  async function carregarFicha() {
    setCarregandoFicha(true)
    setErroFicha('')
    try {
      const r = await chamar<{ ok: boolean; ficha: Ficha | null }>(
        '/backend/v1/painel/ficha?cnj=' + cnj,
      )
      setFicha(r.ficha)
    } catch (e) {
      setErroFicha(e instanceof Error ? e.message : String(e))
    } finally {
      setCarregandoFicha(false)
    }
  }

  async function consolidar() {
    setConsolidando(true)
    setErroFicha('')
    setContradicao(null)
    try {
      const r = await chamar<{ ok: boolean; ficha?: Ficha; contradicao?: any[] }>(
        '/backend/v1/painel/ficha',
        { metodo: 'POST', corpo: { cnj, gravar: true } },
      )
      if (r.ficha) setFicha(r.ficha)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setErroFicha(msg)
    } finally {
      setConsolidando(false)
    }
  }

  async function recarregar() {
    setCarregando(true)
    setErro('')
    try {
      setCaso(await chamar<Caso>('/backend/v1/painel/caso?cnj=' + cnj))
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    if (!pb.authStore.isValid) {
      navigate('/login', { replace: true })
      return
    }
    if (cnj.length !== 20) {
      setErro('Escolha um processo na busca para abrir o caso.')
      setCarregando(false)
      return
    }
    recarregar()
    // a ficha vem junto: a aba não pode abrir vazia esperando um clique
    carregarFicha()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cnj, navigate])

  async function salvarAnotacao() {
    if (textoAnot.trim().length < 3) return
    setSalvando(true)
    try {
      await chamar('/backend/v1/painel/anotacao', {
        metodo: 'POST',
        corpo: { cnj, tipo: tipoAnot, texto: textoAnot.trim() },
      })
      setTextoAnot('')
      setAbrirAnot(false)
      await recarregar()
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    } finally {
      setSalvando(false)
    }
  }

  async function salvarRestrito() {
    if (textoRestrito.trim().length < 3) return
    setSalvandoRestrito(true)
    try {
      await chamar('/backend/v1/painel/restrito', {
        metodo: 'POST',
        corpo: { cnj, texto: textoRestrito.trim() },
      })
      setTextoRestrito('')
      await recarregar()
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    } finally {
      setSalvandoRestrito(false)
    }
  }

  if (carregando) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-10 text-sm text-muted-foreground">
        Abrindo o caso…
      </div>
    )
  }

  if (erro || !caso) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-10">
        <div className="flex items-start gap-2 rounded-md border border-[hsl(var(--chart-3))]/40 bg-[hsl(var(--chart-3))]/10 p-4">
          <AlertTriangle size={18} className="mt-0.5 shrink-0 text-[hsl(var(--chart-3))]" />
          <div>
            <p className="font-medium">Não foi possível abrir este caso.</p>
            <p className="text-sm text-muted-foreground">{erro || 'Processo não encontrado.'}</p>
            <Button variant="link" className="px-0" onClick={() => navigate('/buscar')}>
              Voltar para a busca
            </Button>
          </div>
        </div>
      </div>
    )
  }

  const hoje = new Date().toISOString().slice(0, 10)

  // PRAZO: só o fatal. Um em aberto = o mais próximo; sem nenhum em aberto =
  // o último protocolado, com a data de protocolo e quem protocolou.
  const abertos = caso.prazos
    .filter(ABERTO)
    .slice()
    .sort((a, b) => String(a.fatal).localeCompare(String(b.fatal)))
  const proximoPrazo = abertos[0] || null
  const ultimoProtocolado = caso.prazos
    .filter((p) => p.status === 'Protocolado')
    .slice()
    .sort((a, b) => String(b.protocolado_em).localeCompare(String(a.protocolado_em)))[0]

  const proximaAud = caso.audiencias
    .filter((a) => a.data_hora.slice(0, 10) >= hoje)
    .slice()
    .sort((a, b) => a.data_hora.localeCompare(b.data_hora))[0]

  const errosDeFonte = Object.entries(caso.erro_fonte || {}).filter(([, v]) => !!v)

  const linhaDoTempo = [
    ...caso.audiencias.map((a) => ({
      data: a.data_hora.slice(0, 10),
      tipo: 'Audiência',
      titulo: (a.tipo || 'Audiência') + ' · ' + dataHoraBR(a.data_hora),
      detalhe: a.modalidade,
    })),
    ...caso.prazos.map((p) => ({
      data: p.protocolado_em ? p.protocolado_em.slice(0, 10) : p.fatal,
      tipo: p.status === 'Protocolado' ? 'Protocolo' : 'Prazo fatal',
      titulo:
        (p.status === 'Protocolado' ? 'Protocolado em ' : 'Prazo fatal em ') +
        dataBR(p.protocolado_em ? p.protocolado_em.slice(0, 10) : p.fatal),
      detalhe:
        (p.executor || 'sem executor') +
        (p.status ? ' · ' + p.status : '') +
        (p.protocolado_por && p.protocolado_por !== p.executor ? ' por ' + p.protocolado_por : ''),
    })),
    ...caso.anotacoes.map((a) => ({
      data: a.criado.slice(0, 10),
      tipo: 'Anotação',
      titulo: a.tipo,
      detalhe: a.texto.slice(0, 160),
    })),
  ].sort((a, b) => String(b.data).localeCompare(String(a.data)))

  return (
    <div className="mx-auto max-w-5xl px-4 py-6">
      {/* ---------- cabeçalho: cliente × adverso, CNJ e o tipo da ação ---------- */}
      <div className="mb-4">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="text-xl font-semibold tracking-tight">
            {caso.cliente?.nome || 'Cliente não vinculado'}
            {caso.adverso_texto && (
              <span className="font-normal text-muted-foreground"> × {caso.adverso_texto}</span>
            )}
          </h1>
          <Badge variant="outline">{caso.processo?.status || 'sem status'}</Badge>
          {caso.processo?.fase && <Badge variant="secondary">{caso.processo.fase}</Badge>}
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span className="flex items-center gap-1">
            <span className="font-mono">{caso.cnj_formatado}</span>
            <Copiar texto={caso.cnj_formatado} rotulo="CNJ" />
          </span>
          {/* tipo da ação logo depois do CNJ */}
          {caso.processo?.tipo_acao && (
            <span className="font-medium text-foreground">{caso.processo.tipo_acao}</span>
          )}
          <span>
            {caso.processo?.vara || 'vara não informada'}
            {caso.processo?.comarca ? ' · ' + caso.processo.comarca : ''}
            {caso.processo?.tribunal ? ' · ' + caso.processo.tribunal : ''}
          </span>
          {caso.cliente?.telefone ? (
            <span className="flex items-center gap-1">
              <Phone size={13} /> {caso.cliente.telefone}
              <Copiar texto={caso.cliente.telefone} rotulo="telefone" />
            </span>
          ) : (
            <span className="text-xs italic">telefone não cadastrado no Hub</span>
          )}
        </div>
      </div>

      {errosDeFonte.length > 0 && (
        <div className="mb-4 flex items-start gap-2 rounded-md border border-[hsl(var(--chart-3))]/40 bg-[hsl(var(--chart-3))]/10 p-3 text-sm">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-[hsl(var(--chart-3))]" />
          <div>
            <p className="font-medium">Parte do caso não pôde ser lida.</p>
            <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
              {errosDeFonte.map(([fonte, msg]) => (
                <li key={fonte}>
                  <span className="font-medium">{fonte}</span>: {msg}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* ---------- os dois destaques ---------- */}
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <Card>
          <CardContent className="py-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {proximoPrazo ? 'Prazo fatal em aberto' : 'Último prazo protocolado'}
            </p>
            {proximoPrazo ? (
              <div className="mt-1 space-y-0.5">
                <p className="text-sm">
                  vence em{' '}
                  <span className="text-base font-semibold">{dataBR(proximoPrazo.fatal)}</span>
                </p>
                <p className="text-sm">
                  <span className="text-muted-foreground">Executor: </span>
                  {proximoPrazo.executor || '—'}
                </p>
                {proximoPrazo.tipo && (
                  <p className="text-xs text-muted-foreground">{proximoPrazo.tipo}</p>
                )}
              </div>
            ) : ultimoProtocolado ? (
              <div className="mt-1 space-y-0.5">
                <p className="flex items-center gap-1 text-sm">
                  <CheckCircle2 size={14} className="text-[hsl(var(--chart-2))]" />
                  <span className="font-semibold">
                    {dataBR(ultimoProtocolado.protocolado_em.slice(0, 10)) || '—'}
                  </span>
                  <span className="text-xs text-muted-foreground">· data do protocolo</span>
                </p>
                <p className="text-sm">
                  <span className="text-muted-foreground">Executor: </span>
                  {ultimoProtocolado.protocolado_por || ultimoProtocolado.executor || '—'}
                </p>
                <p className="text-xs text-muted-foreground">
                  prazo fatal era {dataBR(ultimoProtocolado.fatal)}
                </p>
              </div>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">
                Nenhum prazo fatal registrado neste processo.
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="py-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Próxima audiência
            </p>
            {proximaAud ? (
              <div className="mt-1 space-y-0.5">
                <p className="text-sm font-medium">
                  {proximaAud.tipo || 'Audiência'}
                  {proximaAud.modalidade ? ' · ' + proximaAud.modalidade : ''}
                </p>
                <p className="text-base font-semibold">{dataHoraBR(proximaAud.data_hora)}</p>
                {proximaAud.executor && (
                  <p className="text-sm">
                    <span className="text-muted-foreground">Executor: </span>
                    {proximaAud.executor}
                  </p>
                )}
              </div>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">Nenhuma audiência marcada.</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* ---------- abas do MESMO caso, dentro da página ---------- */}
      <Tabs value={aba} onValueChange={(v) => navigate('/caso?cnj=' + cnj + '&aba=' + v)}>
        <TabsList className="flex-wrap">
          <TabsTrigger value="visao">Visão do caso</TabsTrigger>
          <TabsTrigger value="ficha">Ficha jurídica</TabsTrigger>
          <TabsTrigger value="resumo">Resumo</TabsTrigger>
          <TabsTrigger value="linha">Linha do tempo</TabsTrigger>
          <TabsTrigger value="pecas">Peças</TabsTrigger>
          {caso.nivel === 'Admin' && (
            <TabsTrigger value="restrito">
              <Lock size={13} className="mr-1" /> Restrito
            </TabsTrigger>
          )}
        </TabsList>

        {/* ===== FICHA JURÍDICA — os 9 campos do Expert Fernando Rolla ===== */}
        <TabsContent value="ficha" className="mt-4 space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <div>
                <CardTitle className="text-base">Ficha jurídica do caso</CardTitle>
                <p className="text-xs text-muted-foreground">
                  Montada do que já foi extraído no Acervo — sem reler peça e sem gastar leitura.
                  Campo sem fonte aparece como{' '}
                  <span className="bg-yellow-200 px-1 text-black">A VERIFICAR</span>.
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={carregarFicha}
                  disabled={carregandoFicha}
                >
                  {carregandoFicha ? 'Lendo…' : 'Ler ficha'}
                </Button>
                <Button size="sm" onClick={consolidar} disabled={consolidando}>
                  {consolidando ? 'Consolidando…' : 'Consolidar do Acervo'}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="pt-0">
              {erroFicha && (
                <div className="mb-3 rounded-md border border-[hsl(var(--chart-3))]/40 bg-[hsl(var(--chart-3))]/10 p-3 text-xs">
                  <p className="font-medium">Não consegui consolidar.</p>
                  <p className="mt-0.5 text-muted-foreground">{erroFicha}</p>
                </div>
              )}
              {!ficha && !erroFicha && (
                <p className="py-3 text-sm text-muted-foreground">
                  Nenhuma ficha gravada para este CNJ. Use “Consolidar do Acervo” para montar a
                  partir das peças já extraídas.
                </p>
              )}
              {ficha && (
                <div className="space-y-4 text-sm">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Partes e contrato
                    </p>
                    <Linha rotulo="Reclamante">
                      {ficha.reclamante || <AVerificar />}
                      {ficha.reclamante_cpf && (
                        <span className="ml-2 text-xs text-muted-foreground">
                          CPF {ficha.reclamante_cpf}
                        </span>
                      )}
                    </Linha>
                    <Linha rotulo="Reclamada">
                      {ficha.reclamada || <AVerificar />}
                      {ficha.reclamada_cnpj && (
                        <span className="ml-2 text-xs text-muted-foreground">
                          CNPJ {ficha.reclamada_cnpj}
                        </span>
                      )}
                    </Linha>
                    <Linha rotulo="Função">{ficha.funcao || <AVerificar />}</Linha>
                    <Linha rotulo="Admissão">{dataBR(ficha.data_admissao) || <AVerificar />}</Linha>
                    <Linha rotulo="Desligamento">
                      {dataBR(ficha.data_desligamento) ||
                        (ficha.contrato_em_vigor ? (
                          <span className="text-muted-foreground">
                            não houve — contrato em vigor
                          </span>
                        ) : (
                          <AVerificar />
                        ))}
                      {ficha.tipo_desligamento ? ' · ' + ficha.tipo_desligamento : ''}
                    </Linha>
                    <Linha rotulo="Salário">
                      {ficha.salario !== null ? dinheiro(ficha.salario) : <AVerificar />}
                    </Linha>
                  </div>

                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Pedidos ({ficha.pedidos.length})
                    </p>
                    <ul className="mt-1 space-y-1">
                      {ficha.pedidos.map((p, i) => (
                        <li key={i} className="flex items-start justify-between gap-3">
                          <span className="text-sm leading-snug">
                            {p.pedido}
                            {p.id_pje && (
                              <span className="ml-1 font-mono text-[10px] text-muted-foreground">
                                {p.id_pje}
                              </span>
                            )}
                          </span>
                          <span className="shrink-0 text-xs font-semibold tabular-nums">
                            {p.valor !== null ? (
                              dinheiro(p.valor)
                            ) : (
                              <span className="text-muted-foreground">liquidação</span>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-2 text-xs text-muted-foreground">
                      Soma dos pedidos com valor declarado:{' '}
                      <strong>{dinheiro(ficha.soma_pedidos)}</strong>
                      {ficha.valor_da_causa !== null && (
                        <>
                          {' '}
                          · valor da causa: <strong>{dinheiro(ficha.valor_da_causa)}</strong>
                        </>
                      )}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Prescrição
                    </p>
                    {ficha.contrato_em_vigor && (
                      <div className="mt-1 rounded-md border border-green-300 bg-green-50 p-2 text-xs text-green-900">
                        <p className="font-semibold">
                          Contrato em vigor — não há prescrição a declarar
                        </p>
                        <p className="mt-0.5">
                          A própria inicial diz: “{ficha.contrato_em_vigor_trecho}”. Sem
                          desligamento não há TRCT nem prazo prescricional em curso.
                        </p>
                      </div>
                    )}
                    {ficha.prescricao_observacao ? (
                      <p className="mt-1 text-xs leading-relaxed">{ficha.prescricao_observacao}</p>
                    ) : (
                      <p className="mt-1">
                        <AVerificar /> sem data de distribuição ou desligamento
                      </p>
                    )}
                  </div>

                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Peças nos autos ({ficha.pecas_nos_autos.length}) — medido
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                      {ficha.pecas_nos_autos.map((p) => p.id_pje + ' ' + p.peca).join(' · ')}
                    </p>
                  </div>

                  {ficha.ausencia_suspeita.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Ausência suspeita — inferido, não afirmado
                      </p>
                      <ul className="mt-1 space-y-1">
                        {ficha.ausencia_suspeita.map((a, i) => (
                          <li key={i} className="text-xs text-muted-foreground">
                            <span className="bg-yellow-200 px-1 font-semibold text-black">
                              {a.marca}
                            </span>{' '}
                            {a.peca} — {a.aviso}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Fase e decisões
                    </p>
                    <Linha rotulo="Fase">{ficha.fase_atual || <AVerificar />}</Linha>
                    {ficha.decisoes.map((d, i) => (
                      <p key={i} className="mt-1 text-xs">
                        <strong>{d.tipo}</strong>{' '}
                        <span className="font-mono text-muted-foreground">{d.id_pje}</span>
                        {d.dispositivo ? ' — ' + d.dispositivo.slice(0, 220) : ''}
                      </p>
                    ))}
                  </div>

                  {ficha.a_verificar.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        A verificar ({ficha.a_verificar.length})
                      </p>
                      <ul className="mt-1 space-y-1">
                        {ficha.a_verificar.map((a, i) => (
                          <li key={i} className="text-xs">
                            <span className="bg-yellow-200 px-1 font-semibold text-black">
                              A VERIFICAR
                            </span>{' '}
                            <strong>{a.campo}</strong> — {a.motivo}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <p className="text-[11px] text-muted-foreground">
                    Versão {ficha.versao ?? 1}
                    {ficha.atualizado_em ? ' · ' + dataHoraBR(ficha.atualizado_em) : ''}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="visao" className="mt-4 space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Os dados do processo</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <Linha rotulo="CNJ">
                <span className="font-mono">{caso.cnj_formatado}</span>
              </Linha>
              <Linha rotulo="Tipo da ação">{caso.processo?.tipo_acao || '—'}</Linha>
              <Linha rotulo="Cliente">
                {caso.cliente?.nome || 'não vinculado'}
                {caso.cliente?.polo ? ' (' + caso.cliente.polo + ')' : ''}
              </Linha>
              <Linha rotulo="Adverso">
                {caso.adversos.length === 0 ? (
                  <span className="text-muted-foreground">não cadastrado no Hub</span>
                ) : (
                  caso.adversos.map((a) => a.nome + (a.polo ? ' (' + a.polo + ')' : '')).join(', ')
                )}
              </Linha>
              <Linha rotulo="Vara / comarca">
                {(caso.processo?.vara || '—') +
                  (caso.processo?.comarca ? ' · ' + caso.processo.comarca : '')}
              </Linha>
              <Linha rotulo="Tribunal">{caso.processo?.tribunal || '—'}</Linha>
              <Linha rotulo="Fase">{caso.processo?.fase || '—'}</Linha>
              <Linha rotulo="Valor da causa">{dinheiro(caso.processo?.valor_causa || 0)}</Linha>
              <Linha rotulo="Distribuição">
                {dataBR(caso.processo?.distribuicao || '') || '—'}
              </Linha>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Prazos fatais ({caso.prazos.length})</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              {caso.prazos.length === 0 ? (
                <p className="py-4 text-sm text-muted-foreground">
                  Nenhum prazo fatal registrado para este CNJ.
                </p>
              ) : (
                <ul className="divide-y text-sm">
                  {caso.prazos.map((p) => (
                    <li key={p.id} className="py-2">
                      {/* mesmo conteúdo do evento no Google: título, dia fatal,
                          executor — e o status do protocolo quando houver. */}
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                        <span className="text-sm font-semibold tabular-nums">
                          {dataBR(p.fatal) || '—'}
                        </span>
                        <Badge
                          variant={p.status === 'Protocolado' ? 'secondary' : 'outline'}
                          className="text-[10px]"
                        >
                          {p.status || 'em aberto'}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-sm leading-snug">{p.titulo || p.tipo || 'Prazo'}</p>
                      <p className="text-xs text-muted-foreground">
                        {p.executor || 'sem executor'}
                        {p.status === 'Protocolado' && p.protocolado_em
                          ? ' · protocolado em ' +
                            dataBR(p.protocolado_em.slice(0, 10)) +
                            (p.protocolado_por ? ' por ' + p.protocolado_por : '')
                          : ''}
                      </p>
                      {p.descricao && (
                        <details className="mt-1">
                          <summary className="cursor-pointer text-[11px] text-primary hover:underline">
                            ver a descrição do evento
                          </summary>
                          <pre className="mt-1 whitespace-pre-wrap rounded bg-muted/60 p-2 text-[11px] leading-relaxed text-muted-foreground">
                            {p.descricao}
                          </pre>
                        </details>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {/* PREPARAÇÃO DA AUDIÊNCIA — é da Esther (coluna do meio do Portal da
              Assistente), não é prazo. Aqui é só leitura: quem marca é ela, lá.
              Decisão do André 13/12 (caminho A). */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">
                Preparação da audiência ({caso.preparacao?.length || 0})
              </CardTitle>
              <p className="text-xs text-muted-foreground">
                Tarefas da assistente na régua da audiência. Ela marca como feita no portal dela —
                aqui é só acompanhamento.
              </p>
            </CardHeader>
            <CardContent className="pt-0">
              {caso.erro_preparacao ? (
                <p className="py-2 text-xs text-muted-foreground">
                  Não consegui ler a régua: {caso.erro_preparacao}. Isto não significa que não há
                  tarefa.
                </p>
              ) : (caso.preparacao?.length || 0) === 0 ? (
                <p className="py-2 text-sm text-muted-foreground">
                  Nenhuma tarefa de preparação pendente para este processo.
                </p>
              ) : (
                <ul className="divide-y text-sm">
                  {caso.preparacao!.map((p, i) => (
                    <li key={p.audiencia_id + i} className="flex items-baseline gap-3 py-2">
                      <span className="w-24 shrink-0 text-xs font-semibold tabular-nums">
                        {dataBR(p.data)}
                      </span>
                      <span className="text-sm leading-snug">{p.tarefa}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Audiências ({caso.audiencias.length})</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              {caso.audiencias.length === 0 ? (
                <p className="py-4 text-sm text-muted-foreground">Nenhuma audiência registrada.</p>
              ) : (
                <ul className="divide-y text-sm">
                  {caso.audiencias.map((a) => (
                    <li key={a.id} className="py-2">
                      <p className="font-medium">
                        {a.tipo || 'Audiência'} · {dataHoraBR(a.data_hora)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {a.modalidade || 'modalidade não informada'} · {a.status}
                        {a.executor ? ' · ' + a.executor : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="resumo" className="mt-4 space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">Resumo do caso</CardTitle>
                {caso.resumo && (
                  <span className="text-xs text-muted-foreground">
                    atualizado {dataHoraBR(caso.resumo.atualizado_em) || '—'}
                    {caso.resumo.atualizado_por ? ' por ' + caso.resumo.atualizado_por : ''}
                  </span>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {!caso.resumo ? (
                <p className="text-muted-foreground">
                  Ainda não há resumo para este caso. O resumo é escrito aqui no Painel, a partir
                  das peças do Acervo e das fontes do caso — não é copiado de lugar nenhum.
                </p>
              ) : (
                <>
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                      Fase do caso
                    </p>
                    <p>{caso.resumo.fase_caso || '—'}</p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                      O que mudou
                    </p>
                    <p>{caso.resumo.o_que_mudou || '—'}</p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                      Próxima providência
                    </p>
                    <p>
                      {caso.resumo.proxima_providencia || '—'}
                      {caso.resumo.proxima_data ? ' · ' + dataBR(caso.resumo.proxima_data) : ''}
                    </p>
                  </div>
                </>
              )}

              {caso.nivel !== 'Assistente' && (
                <>
                  <Button size="sm" variant="outline" onClick={() => setAbrirAnot(true)}>
                    <Plus size={14} className="mr-1" /> Adicionar ao resumo
                  </Button>

                  {caso.anotacoes.length > 0 && (
                    <div className="space-y-2 border-t pt-3">
                      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                        Lançado no resumo ({caso.anotacoes.length})
                      </p>
                      {caso.anotacoes.map((a) => (
                        <div
                          key={a.id}
                          className="rounded border-l-2 border-primary/40 bg-muted/40 p-2"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="outline" className="text-[10px]">
                              {a.tipo}
                            </Badge>
                            <span className="text-[11px] text-muted-foreground">
                              {a.autor} · {dataHoraBR(a.criado)}
                            </span>
                          </div>
                          <p className="mt-1 text-sm">{a.texto}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="linha" className="mt-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Linha do tempo</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              {linhaDoTempo.length === 0 ? (
                <p className="py-4 text-sm text-muted-foreground">
                  Nenhum marco registrado para este caso.
                </p>
              ) : (
                <ul className="divide-y text-sm">
                  {linhaDoTempo.map((e, i) => (
                    <li key={i} className="flex gap-3 py-2">
                      <span className="w-[86px] shrink-0 text-xs tabular-nums text-muted-foreground">
                        {dataBR(e.data) || '—'}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="secondary" className="text-[10px]">
                            {e.tipo}
                          </Badge>
                          <span className="truncate font-medium">{e.titulo}</span>
                        </div>
                        {e.detalhe && <p className="text-xs text-muted-foreground">{e.detalhe}</p>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="pecas" className="mt-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Peças no Acervo ({caso.pecas.length})</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              {caso.pecas.length === 0 ? (
                <p className="py-4 text-sm text-muted-foreground">
                  As peças vivem no Acervo e ainda não estão ligadas a este Painel.
                </p>
              ) : (
                <ul className="divide-y text-sm">
                  {[...caso.pecas]
                    .sort((a, b) => a.ordem - b.ordem)
                    .map((p) => (
                      <li key={p.id_pje} className="flex items-center gap-3 py-2">
                        <FileText size={15} className="shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate">{p.peca || 'Peça'}</span>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {p.id_pje}
                        </span>
                        <Badge variant="outline" className="text-[10px]">
                          {p.estado || '—'}
                        </Badge>
                      </li>
                    ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {caso.nivel === 'Admin' && (
          <TabsContent value="restrito" className="mt-4">
            <Card className="border-[hsl(var(--chart-3))]/40">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Lock size={15} className="text-[hsl(var(--chart-3))]" />
                  Observações restritas
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  Só o administrador vê este bloco. Ele não aparece para advogado nem para
                  assistente, e uma sessão de outro nível não recebe este conteúdo do servidor.
                </p>
                <Textarea
                  value={textoRestrito}
                  onChange={(e) => setTextoRestrito(e.target.value)}
                  placeholder="Anotação interna do administrador sobre este caso"
                  rows={3}
                />
                <Button
                  size="sm"
                  onClick={salvarRestrito}
                  disabled={salvandoRestrito || textoRestrito.trim().length < 3}
                >
                  {salvandoRestrito ? 'Salvando…' : 'Salvar observação restrita'}
                </Button>
                {caso.restritas.length > 0 && (
                  <ul className="space-y-2 border-t pt-3">
                    {caso.restritas.map((r) => (
                      <li key={r.id} className="rounded bg-muted/50 p-2 text-sm">
                        <p>{r.texto}</p>
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          {r.autor} · {dataHoraBR(r.criado)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>

      <Dialog open={abrirAnot} onOpenChange={setAbrirAnot}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Adicionar ao resumo</DialogTitle>
            <DialogDescription>
              Entra no resumo interno deste CNJ com autor e data. Não altera prazo nem baixa tarefa.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Tipo</Label>
              <Select value={tipoAnot} onValueChange={setTipoAnot}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Fato informado">Fato informado</SelectItem>
                  <SelectItem value="Preferência do cliente">Preferência do cliente</SelectItem>
                  <SelectItem value="Decisão confirmada">Decisão confirmada</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Texto</Label>
              <Textarea
                value={textoAnot}
                onChange={(e) => setTextoAnot(e.target.value)}
                placeholder='Ex.: "Cliente informou não ter testemunhas"'
                rows={4}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAbrirAnot(false)}>
              Cancelar
            </Button>
            <Button onClick={salvarAnotacao} disabled={salvando || textoAnot.trim().length < 3}>
              {salvando ? 'Salvando…' : 'Salvar no resumo'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
