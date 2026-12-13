import { ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Outlet } from 'react-router-dom'
import { LayoutDashboard, LogOut, Search, Users } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { nivelRotulo, sair } from '@/lib/painel'

function Item({
  to,
  icone,
  children,
  ativo,
}: {
  to: string
  icone: ReactNode
  children: ReactNode
  ativo: boolean
}) {
  return (
    <Link
      to={to}
      className={
        'flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors ' +
        (ativo
          ? 'bg-[hsl(var(--sidebar-accent))] text-[hsl(var(--sidebar-accent-foreground))] font-medium'
          : 'text-[hsl(var(--sidebar-foreground))]/80 hover:bg-[hsl(var(--sidebar-accent))]/60 hover:text-[hsl(var(--sidebar-accent-foreground))]')
      }
    >
      {icone}
      <span>{children}</span>
    </Link>
  )
}

/**
 * Navegação lateral = SÓ o que é página independente: o painel geral e a busca.
 *
 * ⚠ DECISÃO DO ANDRÉ (13/12): "Visão do caso" e "Linha do tempo" SAÍRAM daqui.
 * Elas são abas do MESMO caso — dentro da página do processo. No menu lateral a
 * referência do caso se perdia ao trocar de uma para a outra. Regra: no menu
 * lateral só entra o que não depende de um caso escolhido.
 */
export default function Layout() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const logado = pb.authStore.isValid
  const usuario = pb.authStore.record as unknown as {
    name?: string
    email?: string
    nivel?: string
  }

  if (!logado) return <Outlet />

  return (
    <div className="flex min-h-screen bg-background">
      <aside className="hidden w-60 shrink-0 flex-col bg-[hsl(var(--sidebar-background))] md:flex">
        <div className="border-b border-[hsl(var(--sidebar-border))] px-4 py-5">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded bg-[hsl(var(--sidebar-ring))]" aria-hidden />
            <div>
              <p className="text-sm font-semibold leading-tight text-white">Painel do Caso</p>
              <p className="text-[11px] text-[hsl(var(--sidebar-foreground))]/60">
                C&amp;R Advocacia
              </p>
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          <Item to="/" icone={<LayoutDashboard size={17} />} ativo={pathname === '/'}>
            Dashboard
          </Item>
          <Item to="/buscar" icone={<Search size={17} />} ativo={pathname.startsWith('/buscar')}>
            Buscar processos
          </Item>
        </nav>

        <div className="border-t border-[hsl(var(--sidebar-border))] p-3">
          <div className="mb-2 flex items-center gap-2 px-2">
            <Users size={15} className="text-[hsl(var(--sidebar-foreground))]/50" />
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-white">
                {usuario?.name || usuario?.email || 'Usuário'}
              </p>
              <p className="text-[11px] text-[hsl(var(--sidebar-foreground))]/60">
                {nivelRotulo(usuario?.nivel || '')}
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              sair()
              navigate('/login')
            }}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs text-[hsl(var(--sidebar-foreground))]/70 hover:bg-[hsl(var(--sidebar-accent))] hover:text-white"
          >
            <LogOut size={14} /> Sair
          </button>
        </div>
      </aside>

      <main className="min-w-0 flex-1">
        <div className="border-b border-border bg-white px-4 py-3 md:hidden">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-primary">Painel do Caso</span>
            <div className="flex gap-3 text-xs">
              <Link to="/" className="text-muted-foreground">
                Início
              </Link>
              <Link to="/buscar" className="text-muted-foreground">
                Buscar
              </Link>
            </div>
          </div>
        </div>
        <Outlet />
      </main>
    </div>
  )
}
