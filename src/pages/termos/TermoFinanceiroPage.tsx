import { Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useFiscalStore } from '../../store/useFiscalStore';
import { formatCurrencyBR, formatDateBR } from '../../utils/engineering';

export type TipoTermoFinanceiro =
  | 'APOSTILAMENTO'
  | 'REPACTUACAO'
  | 'REEQUILIBRIO';

interface RegistroTermo {
  id: string;
  tipo: TipoTermoFinanceiro;
  contratoId: string;
  numeroTermo: string;
  dataRegistro: string;
  valorImpacto: number;
  fundamentacao: string;
  justificativa: string;
}

const METADADOS_TERMO: Record<
  TipoTermoFinanceiro,
  {
    titulo: string;
    subtitulo: string;
    fundamentacaoPadrao: string;
  }
> = {
  APOSTILAMENTO: {
    titulo: 'Apostilamento Contratual',
    subtitulo:
      'Registro de reajustes previstos em contrato, atualizações de dotação ou alterações administrativas sem aditamento.',
    fundamentacaoPadrao: 'Lei nº 13.303/2016 (Lei das Estatais) / RILCC',
  },
  REPACTUACAO: {
    titulo: 'Repactuação Contratual',
    subtitulo:
      'Análise de variação de custos de mão de obra e insumos decorrentes de acordo, convenção ou dissídio coletivo.',
    fundamentacaoPadrao: 'Lei nº 13.303/2016 (Lei das Estatais) / RILCC',
  },
  REEQUILIBRIO: {
    titulo: 'Reequilíbrio Econômico-Financeiro',
    subtitulo:
      'Apuração de fatos imprevisíveis ou de força maior com impacto extraordinário na equação econômico-financeira.',
    fundamentacaoPadrao: 'Lei nº 13.303/2016 (Lei das Estatais) / RILCC',
  },
};

const STORAGE_KEY = 'fiscalobra_termos_financeiros_v1';

function carregarTermos(): RegistroTermo[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RegistroTermo[]) : [];
  } catch {
    return [];
  }
}

export default function TermoFinanceiroPage({ tipo }: { tipo: TipoTermoFinanceiro }) {
  const { db, selectedContratoId, pushToast } = useFiscalStore();
  const meta = METADADOS_TERMO[tipo];

  const [registros, setRegistros] = useState<RegistroTermo[]>(carregarTermos);
  const [contratoId, setContratoId] = useState<string>(
    selectedContratoId !== 'ALL' ? selectedContratoId : db.contratos[0]?.id ?? ''
  );
  const [numeroTermo, setNumeroTermo] = useState('');
  const [dataRegistro, setDataRegistro] = useState(() => new Date().toISOString().slice(0, 10));
  const [valorImpacto, setValorImpacto] = useState('0');
  const [fundamentacao, setFundamentacao] = useState(meta.fundamentacaoPadrao);
  const [justificativa, setJustificativa] = useState('');

  const itensVisiveis = useMemo(
    () =>
      registros.filter(
        (r) =>
          r.tipo === tipo &&
          (selectedContratoId === 'ALL' || r.contratoId === selectedContratoId)
      ),
    [registros, tipo, selectedContratoId]
  );

  const salvarLista = (novaLista: RegistroTermo[]) => {
    setRegistros(novaLista);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(novaLista));
    } catch {
      // ignora erro de armazenamento
    }
  };

  const handleAdicionar = (e: React.FormEvent) => {
    e.preventDefault();
    const alvoContrato =
      selectedContratoId !== 'ALL' ? selectedContratoId : contratoId || db.contratos[0]?.id;
    if (!alvoContrato || !numeroTermo.trim()) return;

    const novo: RegistroTermo = {
      id: `termo-${Date.now()}`,
      tipo,
      contratoId: alvoContrato,
      numeroTermo: numeroTermo.trim(),
      dataRegistro,
      valorImpacto: Number(valorImpacto) || 0,
      fundamentacao: fundamentacao.trim() || meta.fundamentacaoPadrao,
      justificativa: justificativa.trim(),
    };

    salvarLista([novo, ...registros]);
    setNumeroTermo('');
    setValorImpacto('0');
    setJustificativa('');
    pushToast('success', `${meta.titulo} registrado.`);
  };

  const handleExcluir = (id: string) => {
    salvarLista(registros.filter((r) => r.id !== id));
    pushToast('info', 'Registro removido.');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">{meta.titulo}</h1>
        <p className="text-sm text-slate-500 mt-0.5">{meta.subtitulo}</p>
      </div>

      <form onSubmit={handleAdicionar} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">Novo Registro</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {selectedContratoId === 'ALL' && (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Contrato *</label>
              <select
                value={contratoId || db.contratos[0]?.id || ''}
                onChange={(e) => setContratoId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
              >
                {db.contratos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.numero} · {c.contratada}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Nº do Instrumento / Processo *</label>
            <input
              required
              value={numeroTermo}
              onChange={(e) => setNumeroTermo(e.target.value)}
              placeholder="Ex: Apostila nº 01/2026"
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Data *</label>
            <input
              required
              type="date"
              value={dataRegistro}
              onChange={(e) => setDataRegistro(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Impacto Financeiro (R$)</label>
            <input
              type="number"
              step="0.01"
              value={valorImpacto}
              onChange={(e) => setValorImpacto(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Fundamentação Legal</label>
          <input
            value={fundamentacao}
            onChange={(e) => setFundamentacao(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Justificativa Técnica</label>
          <textarea
            rows={3}
            value={justificativa}
            onChange={(e) => setJustificativa(e.target.value)}
            placeholder="Descreva os parâmetros, índices, convenção coletiva ou fatos motivadores..."
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Salvar Registro</span>
          </button>
        </div>
      </form>

      <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        {itensVisiveis.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhum registro de {meta.titulo.toLowerCase()} lançado até o momento.
          </div>
        ) : (
          itensVisiveis.map((item) => {
            const ctr = db.contratos.find((c) => c.id === item.contratoId);
            return (
              <div key={item.id} className="p-4 flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-[#004A8F]">{item.numeroTermo}</span>
                    {ctr && <span className="text-slate-600">· Contrato {ctr.numero}</span>}
                    <span className="font-mono text-slate-500">· {formatDateBR(item.dataRegistro)}</span>
                    <span className="font-mono font-semibold text-slate-900">
                      · {formatCurrencyBR(item.valorImpacto)}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500">{item.fundamentacao}</div>
                  {item.justificativa && (
                    <p className="text-sm text-slate-800 pt-1">{item.justificativa}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleExcluir(item.id)}
                  className="p-1.5 text-slate-400 hover:text-red-600 rounded shrink-0"
                  aria-label="Excluir registro"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
