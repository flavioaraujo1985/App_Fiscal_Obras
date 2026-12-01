import { useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import ToastContainer from './components/ToastContainer';
import Dashboard from './pages/dashboard';
import Contratos from './pages/contratos';
import Medicoes from './pages/medicoes';
import MedicaoDetalhe from './pages/medicoes/MedicaoDetalhe';
import Diario from './pages/diario';
import Fotos from './pages/fotos';
import TermoFinanceiroPage from './pages/termos/TermoFinanceiroPage';

export default function App() {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <BrowserRouter>
      <div className="min-h-screen flex bg-slate-50 text-slate-900">
        <Sidebar
          mobileOpen={mobileOpen}
          onCloseMobile={() => setMobileOpen(false)}
        />

        <div className="flex-1 min-w-0 flex flex-col">
          <header className="h-14 lg:hidden bg-white border-b border-slate-200 px-4 flex items-center justify-between shrink-0">
            <span className="font-display text-base font-bold text-[#004A8F]">
              FiscalObra Pro
            </span>
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md"
            >
              Menu
            </button>
          </header>

          <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/contratos" element={<Contratos />} />
              <Route path="/medicoes" element={<Medicoes />} />
              <Route path="/medicoes/:id" element={<MedicaoDetalhe />} />
              <Route path="/diario" element={<Diario />} />
              <Route path="/fotos" element={<Fotos />} />
              <Route
                path="/apostilamento"
                element={<TermoFinanceiroPage tipo="APOSTILAMENTO" />}
              />
              <Route
                path="/repactuacao"
                element={<TermoFinanceiroPage tipo="REPACTUACAO" />}
              />
              <Route
                path="/reequilibrio"
                element={<TermoFinanceiroPage tipo="REEQUILIBRIO" />}
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>

        <ToastContainer />
      </div>
    </BrowserRouter>
  );
}
