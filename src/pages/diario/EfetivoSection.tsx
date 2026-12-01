import { Plus, Trash2, Users } from 'lucide-react';
import { useState } from 'react';
import { useFiscalStore } from '../../store/useFiscalStore';
import type { DiarioObra } from '../../types';

const FUNCOES_MAO_DE_OBRA = [
  'Pedreiro',
  'Servente',
  'Carpinteiro',
  'Armador',
  'Eletricista',
  'Encanador',
  'Operador de Veículos Pesados',
  'Topógrafo',
  'Engenheiro',
  'Encarregado',
  'Preposto',
  'Técnico de Segurança no Trabalho',
] as const;

type ItemEfetivo = DiarioObra['efetivo'][number];

export default function EfetivoSection({ diario }: { diario: DiarioObra }) {
  const { updateDiario, pushToast } = useFiscalStore();

  const [funcao, setFuncao] = useState<string>('Pedreiro');
  const [quantidade, setQuantidade] = useState<number>(1);
  const [observacao, setObservacao] = useState<string>('');

  const efetivoAtual: ItemEfetivo[] = Array.isArray(diario.efetivo) ? diario.efetivo : [];
  const totalTrabalhadores = efetivoAtual.reduce(
    (acc, item) => acc + (Number(item.quantidade) || 0),
    0
  );

  const handleAdicionar = async (e: React.FormEvent) => {
    e.preventDefault();
    const qtdLimpa = Math.max(1, Math.floor(Number(quantidade) || 1));

    const novoItem: ItemEfetivo = {
      id: `ef-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      funcao,
      quantidade: qtdLimpa,
      observacao: observacao.trim() || undefined,
    } as ItemEfetivo;

    await updateDiario(diario.id, {
      efetivo: [...efetivoAtual, novoItem],
    });

    setQuantidade(1);
    setObservacao('');
    pushToast('success', `${funcao} (${qtdLimpa}) adicionado ao efetivo.`);
  };

  const handleRemover = async (id: string) => {
    await updateDiario(diario.id, {
      efetivo: efetivoAtual.filter((item) => item.id !== id),
    });
    pushToast('info', 'Registro de mão de obra removido.');
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users className="w-5 h-5 text-[#004A8F]" />
          <h3 className="text-base font-semibold text-slate-900">Efetivo de Mão de Obra</h3>
        </div>
        <span className="text-xs font-mono font-semibold text-[#004A8F]">
          Total: {totalTrabalhadores} trabalhadores
        </span>
      </div>

      <form onSubmit={(e) => void handleAdicionar(e)} className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-7">
            <label className="block text-xs text-slate-500 mb-1">Função</label>
            <select
              value={funcao}
              onChange={(e) => setFuncao(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#004A8F]"
            >
              {FUNCOES_MAO_DE_OBRA.map((itemFuncao) => (
                <option key={itemFuncao} value={itemFuncao}>
                  {itemFuncao}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs text-slate-500 mb-1">Qtd</label>
            <input
              type="number"
              min={1}
              step={1}
              value={quantidade}
              onChange={(e) => setQuantidade(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:border-[#004A8F]"
            />
          </div>

          <div className="sm:col-span-3">
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970] transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Adicionar</span>
            </button>
          </div>
        </div>

        <div>
          <input
            type="text"
            value={observacao}
            onChange={(e) => setObservacao(e.target.value)}
            placeholder="Observação opcional (frente de serviço, turno, etc.)..."
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#004A8F]"
          />
        </div>
      </form>

      {efetivoAtual.length > 0 && (
        <div className="border-t border-slate-200 pt-3 divide-y divide-slate-100">
          {efetivoAtual.map((item) => (
            <div
              key={item.id}
              className="py-2 flex items-center justify-between gap-3 text-sm"
            >
              <div>
                <span className="font-medium text-slate-900">{item.funcao}</span>
                <span className="ml-2 font-mono text-xs text-[#004A8F]">
                  · Qtd: {item.quantidade}
                </span>
                {item.observacao && (
                  <p className="text-xs text-slate-500 mt-0.5">{item.observacao}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => void handleRemover(item.id)}
                className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                aria-label={`Remover ${item.funcao}`}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
