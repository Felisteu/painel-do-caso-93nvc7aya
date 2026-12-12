/* Main App — rotas do Painel do Caso */
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from '@/components/ui/toaster'
import { Toaster as Sonner } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import pb from '@/lib/pocketbase/client'
import Layout from './components/Layout'
import Index from './pages/Index'
import Buscar from './pages/Buscar'
import Caso from './pages/Caso'
import Login from './pages/Login'
import NotFound from './pages/NotFound'

function Protegida({ children }: { children: React.ReactNode }) {
  if (!pb.authStore.isValid) return <Navigate to="/login" replace />
  return <>{children}</>
}

const App = () => (
  <BrowserRouter>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route
          element={
            <Protegida>
              <Layout />
            </Protegida>
          }
        >
          <Route path="/" element={<Index />} />
          <Route path="/buscar" element={<Buscar />} />
          <Route path="/caso" element={<Caso />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </TooltipProvider>
  </BrowserRouter>
)

export default App
