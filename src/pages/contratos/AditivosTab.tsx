import { Check, Edit3, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import ConfirmDialog from '../../components/ConfirmDialog';
import StatusTag from '../../components/StatusTag';
import { useFiscalStore } from '../../store/useFiscalStore';
import type { Aditivo, Contrato, TipoAditivo } from '../../types';
import { formatCurrencyBR, formatDateBR } from '../../utils/engineering';

export default function AditivosTab({ contrato }: { contrato: Contrato }) {
  const { db, addAditivo, updateAditivo, deleteAditivo } = useFiscalStore();
  const aditivos = db.aditivos.filter((a) => a.contratoId === contrato.id);

  const [tipo, setTipo] = useState<TipoAditivo>('VALOR');
  const [valor, setValor] = useState('0');
  const [dias, setDias] = useState('0');
  const [dataAssinatura, setDataAssinatura] = useState('2026-11-21');
  const [justificativa, setJustificativa] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [eTipo, setETipo] = useState<TipoAditivo>('VALOR');
  const [eValor, setEValor] = useState('0');
  const [eDias, setEDias] = useState('0');
  const [eData, setEData] = useState('');
  const [eJust, setEJust] = useState('');
  const [aditivoToDelete, setAditivoToDelete] = useState<Aditivo | null>(null);

  const totalValor = aditivos
    .filter((a) => a.tipo === 'VALOR')
    .reduce((acc, a) => acc + a.valor, 0);
  const percentualAcrescimo =
    contrato.valorInicial > 0 ? (totalValor / contrato.valorInicial) * 100 : 0;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!justificativa.trim()) return;
    await addAditivo({
      contratoId: contrato.id,
      tipo,
      valor: tipo === 'VALOR' || tipo === 'MISTO' ? Number(valor) || 0 : 0,
      dias: tipo === 'PRAZO' || tipo === 'MISTO' ? Number(dias) || 0 : 0,
      dataAssinatura,
      justificativa: justificativa.trim(),
    });
    setValor('0');
    setDias('0');
    setJustificativa('');
  };

  const startEdit = (a: Aditivo) => {
    setEditingId(a.id);
    setETipo(a.tipo);
    setEValor(String(a.valor));
    setEDias(String(a.dias));
    setEData(a.dataAssinatura);
    setEJust(a.justificativa);
  };

  const handleSaveEdit = async (id: string) => {
    if (!eJust.trim()) return;
    await updateAditivo(id, {
      tipo: eTipo,
      valor: eTipo === 'VALOR' || eTipo === 'MISTO' ? Number(eValor) || 0 : 0,
      dias: eTipo === 'PRAZO' || eTipo === 'MISTO' ? Number(eDias) || 0 : 0,
      dataAssinatura: eData,
      justificativa: eJust.trim(),
    });
    setEditingId(null);
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Valor Aditivado Acumulado</div>
          <div className="text-xl font-bold font-mono text-slate-900 mt-1">
            {formatCurrencyBR(totalValor)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">% Acréscimo / Supressão</div>
          <div
            className={`text-xl font-bold font-mono mt-1 ${
              percentualAcrescimo > 25 ? 'text-red-600' : 'text-[#004A8F]'
            }`}
          >
            {percentualAcrescimo.toFixed(2)}%
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Limite legal obras: 25% (50% reforma)</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Total de Termos Aditivos</div>
          <div className="text-xl font-bold font-mono text-slate-900 mt-1">{aditivos.length}</div>
        </div>
      </div>

      <form onSubmit={handleAdd} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Tipo de Aditivo</label>
            <select
              value={tipo}
              onChange={(e) => setTipo(e.target.value as TipoAditivo)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="VALOR">Valor (R$)</option>
              <option value="PRAZO">Prazo (Dias)</option>
              <option value="MISTO">Misto (Valor e Prazo)</option>
            </select>
          </div>
          {(tipo === 'VALOR' || tipo === 'MISTO') && (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Valor (R$)</label>
              <input
                type="number"
                step="0.01"
                value={valor}
                onChange={(e) => setValor(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </div>
          )}
          {(tipo === 'PRAZO' || tipo === 'MISTO') && (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Dias de Prazo</label>
              <input
                type="number"
                value={dias}
                onChange={(e) => setDias(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Data Assinatura</label>
            <input
              type="date"
              value={dataAssinatura}
              onChange={(e) => setDataAssinatura(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 items-end">
          <div className="flex-1 w-full">
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Justificativa Técnica / Legal
            </label>
            <input
              required
              value={justificativa}
              onChange={(e) => setJustificativa(e.target.value)}
              placeholder="Ex: Adequação de quantitativos de rede coletora em trecho de solo rochoso"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970] whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Registrar Aditivo</span>
          </button>
        </div>
      </form>

      <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
        {aditivos.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhum termo aditivo registrado para este contrato.
          </div>
        ) : (
          aditivos.map((a) => {
            const isEditing = editingId === a.id;
            return (
              <div key={a.id} className="p-4">
                {isEditing ? (
                  <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 items-end">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Tipo</label>
                      <select
                        value={eTipo}
                        onChange={(e) => setETipo(e.target.value as TipoAditivo)}
                        className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded"
                      >
                        <option value="VALOR">VALOR</option>
                        <option value="PRAZO">PRAZO</option>
                        <option value="MISTO">MISTO</option>
                      </select>
                    </div>
                    {(eTipo === 'VALOR' || eTipo === 'MISTO') && (
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          Valor (R$)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={eValor}
                          onChange={(e) => setEValor(e.target.value)}
                          className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded"
                        />
                      </div>
                    )}
                    {(eTipo === 'PRAZO' || eTipo === 'MISTO') && (
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          Dias
                        </label>
                        <input
                          type="number"
                          value={eDias}
                          onChange={(e) => setEDias(e.target.value)}
                          className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Data</label>
                      <input
                        type="date"
                        value={eData}
                        onChange={(e) => setEData(e.target.value)}
                        className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Justificativa
                      </label>
                      <input
                        value={eJust}
                        onChange={(e) => setEJust(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-1.5 sm:col-span-6">
                      <button
                        type="button"
                        onClick={() => void handleSaveEdit(a.id)}
                        className="p-1.5 text-emerald-700 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100"
                        aria-label="Salvar aditivo"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="p-1.5 text-slate-500 bg-slate-50 border border-slate-200 rounded hover:bg-slate-100"
                        aria-label="Cancelar"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <StatusTag label={a.tipo} tone="info" />
                        <span className="text-xs font-mono text-slate-500">
                          Assinado em {formatDateBR(a.dataAssinatura)}
                        </span>
                      </div>
                      <p className="text-sm text-slate-800">{a.justificativa}</p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right font-mono text-xs">
                        {a.valor !== 0 && (
                          <div className="font-bold text-slate-900">{formatCurrencyBR(a.valor)}</div>
                        )}
                        {a.dias !== 0 && <div className="text-[#004A8F]">+{a.dias} dias</div>}
                      </div>
                      <button
                        type="button"
                        onClick={() => startEdit(a)}
                        className="p-1.5 text-slate-400 hover:text-[#004A8F] rounded"
                        aria-label="Editar aditivo"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setAditivoToDelete(a)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                        aria-label="Excluir aditivo"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <ConfirmDialog
        open={Boolean(aditivoToDelete)}
        destructive
        title="Excluir Termo Aditivo"
        description={
          aditivoToDelete
            ? `Tem certeza que deseja excluir o termo aditivo "${aditivoToDelete.justificativa}"?`
            : ''
        }
        confirmLabel="Excluir Aditivo"
        onCancel={() => setAditivoToDelete(null)}
        onConfirm={async () => {
          if (aditivoToDelete) {
            await deleteAditivo(aditivoToDelete.id);
          }
          setAditivoToDelete(null);
        }}
      />
    </div>
  );
}
