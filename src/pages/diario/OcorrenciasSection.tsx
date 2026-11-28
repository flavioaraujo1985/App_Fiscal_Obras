import { AlertTriangle, Check, Copy, Edit3, FileWarning, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import ConfirmDialog from '../../components/ConfirmDialog';
import StatusTag from '../../components/StatusTag';
import { useFiscalStore } from '../../store/useFiscalStore';
import type {
  Criticidade,
  DiarioObra,
  Documento,
  Ocorrencia,
  TipoDocumento,
  TipoOcorrencia,
} from '../../types';

const TIPOS_DOC_CONTRATUAIS: TipoDocumento[] = [
  'CONTRATO',
  'TERMO_REFERENCIA',
  'ORDEM_SERVICO',
  'ADITIVO',
  'APOSTILAMENTO',
];

function montarNotificacaoOcorrencia(
  diario: DiarioObra,
  documentosContrato: Documento[],
  params: { tipo: TipoOcorrencia; criticidade: Criticidade; descricao: string },
  contratoNumero?: string,
  contratadaNome?: string
): string | undefined {
  const deveNotificar =
    params.tipo === 'CONTRATUAL' ||
    params.criticidade === 'ALTA' ||
    params.criticidade === 'CRITICA';

  if (!deveNotificar) return undefined;

  const docsRelevantes = documentosContrato.filter((d) =>
    TIPOS_DOC_CONTRATUAIS.includes(d.tipo)
  );

  const palavras = params.descricao
    .toLowerCase()
    .split(/[^a-zà-ú0-9]+/i)
    .filter((p) => p.length >= 4);

  const citacoes: string[] = [];

  for (const doc of docsRelevantes) {
    const listaClausulas = doc.clausulas ?? [];
    const casadas = listaClausulas.filter((cl) => {
      const baixa = cl.toLowerCase();
      return palavras.some((palavra) => baixa.includes(palavra));
    });

    const selecionadas = casadas.length > 0 ? casadas.slice(0, 3) : listaClausulas.slice(0, 2);

    if (selecionadas.length > 0) {
      citacoes.push(`[${doc.tipo} - ${doc.nome}]: ${selecionadas.join(' | ')}`);
    } else {
      citacoes.push(`[${doc.tipo} - ${doc.nome}]: Cláusulas aplicáveis do documento anexado`);
    }
  }

  const referenciaClausulas =
    citacoes.length > 0
      ? citacoes.join('\n')
      : 'Cláusulas contratuais e do Termo de Referência aplicáveis à execução e fiscalização da obra.';

  return [
    `NOTIFICAÇÃO À CONTRATADA — RDO ${diario.data}`,
    contratoNumero ? `Contrato: ${contratoNumero}` : undefined,
    contratadaNome ? `Contratada: ${contratadaNome}` : undefined,
    `Natureza da ocorrência: ${params.tipo} | Criticidade: ${params.criticidade}`,
    '',
    `Fato constatado em campo: ${params.descricao.trim()}`,
    '',
    'Dispositivos / Cláusulas contratuais e do Termo de Referência citados:',
    referenciaClausulas,
    '',
    'Determinação da Fiscalização: Regularizar imediatamente a ocorrência apontada e apresentar esclarecimentos/providências dentro do prazo previsto no contrato e no Termo de Referência, sob pena das sanções contratuais cabíveis.',
  ]
    .filter((linha) => linha !== undefined)
    .join('\n');
}

export default function OcorrenciasSection({ diario }: { diario: DiarioObra }) {
  const { db, addOcorrenciaDiario, updateDiario, pushToast } = useFiscalStore();
  const [tipo, setTipo] = useState<TipoOcorrencia>('SEGURANCA');
  const [criticidade, setCriticidade] = useState<Criticidade>('MEDIA');
  const [descricao, setDescricao] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [eTipo, setETipo] = useState<TipoOcorrencia>('SEGURANCA');
  const [eCrit, setECrit] = useState<Criticidade>('MEDIA');
  const [eDesc, setEDesc] = useState('');
  const [ocToDelete, setOcToDelete] = useState<Ocorrencia | null>(null);

  const contrato = db.contratos.find((c) => c.id === diario.contratoId);
  const docsDoContrato = db.documentos.filter((d) => d.contratoId === diario.contratoId);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!descricao.trim()) return;

    const descLimpa = descricao.trim();
    const notificacaoGerada = montarNotificacaoOcorrencia(
      diario,
      docsDoContrato,
      { tipo, criticidade, descricao: descLimpa },
      contrato?.numero,
      contrato?.contratada
    );

    await addOcorrenciaDiario(diario.id, {
      tipo,
      criticidade,
      descricao: descLimpa,
      notificacaoGerada,
    });

    if (notificacaoGerada) {
      pushToast(
        'info',
        'Notificação à contratada gerada automaticamente com base nos documentos do contrato.'
      );
    }

    setDescricao('');
  };

  const startEdit = (oc: Ocorrencia) => {
    setEditingId(oc.id);
    setETipo(oc.tipo);
    setECrit(oc.criticidade);
    setEDesc(oc.descricao);
  };

  const saveEdit = async (id: string) => {
    if (!eDesc.trim()) return;
    const descLimpa = eDesc.trim();

    await updateDiario(diario.id, {
      ocorrencias: diario.ocorrencias.map((oc) => {
        if (oc.id !== id) return oc;
        const notificacaoGerada = montarNotificacaoOcorrencia(
          diario,
          docsDoContrato,
          { tipo: eTipo, criticidade: eCrit, descricao: descLimpa },
          contrato?.numero,
          contrato?.contratada
        );
        return {
          ...oc,
          tipo: eTipo,
          criticidade: eCrit,
          descricao: descLimpa,
          notificacaoGerada,
        };
      }),
    });
    setEditingId(null);
    pushToast('success', 'Ocorrência atualizada.');
  };

  const handleRemove = async (id: string) => {
    await updateDiario(diario.id, {
      ocorrencias: diario.ocorrencias.filter((oc) => oc.id !== id),
    });
    pushToast('info', 'Ocorrência excluída do RDO.');
  };

  const copiarNotificacao = async (texto: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      pushToast('success', 'Texto da notificação copiado.');
    } catch {
      pushToast('info', 'Selecione o texto da notificação para copiar.');
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-slate-900">
          Ocorrências de Campo ({diario.ocorrencias.length})
        </h3>
        <span className="text-xs text-slate-500">
          Ocorrências de criticidade ALTA/CRÍTICA ou tipo CONTRATUAL abrem NC e geram notificação citando cláusulas.
        </span>
      </div>

      <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
        <div>
          <label className="block text-xs text-slate-500 mb-1">Tipo</label>
          <select
            value={tipo}
            onChange={(e) => setTipo(e.target.value as TipoOcorrencia)}
            className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
          >
            <option value="QUALIDADE">Qualidade</option>
            <option value="PRAZO">Prazo</option>
            <option value="SEGURANCA">Segurança</option>
            <option value="AMBIENTAL">Ambiental</option>
            <option value="CONTRATUAL">Contratual</option>
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Criticidade</label>
          <select
            value={criticidade}
            onChange={(e) => setCriticidade(e.target.value as Criticidade)}
            className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
          >
            <option value="BAIXA">Baixa</option>
            <option value="MEDIA">Média</option>
            <option value="ALTA">Alta (Gera NC)</option>
            <option value="CRITICA">Crítica (Gera NC)</option>
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs text-slate-500 mb-1">Descrição</label>
          <input
            required
            value={descricao}
            onChange={(e) => setDescricao(e.target.value)}
            placeholder="Descreva a ocorrência verificada em obra..."
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
        </div>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970]"
        >
          <Plus className="w-4 h-4" />
          <span>Registrar</span>
        </button>
      </form>

      <div className="border border-slate-200 rounded-md divide-y divide-slate-100">
        {diario.ocorrencias.length === 0 ? (
          <div className="p-4 text-sm text-slate-500 text-center">
            Nenhuma ocorrência registrada neste RDO.
          </div>
        ) : (
          diario.ocorrencias.map((oc) => {
            const isEditing = editingId === oc.id;
            return (
              <div key={oc.id} className="p-3.5 space-y-2.5">
                {isEditing ? (
                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-end">
                    <select
                      value={eTipo}
                      onChange={(e) => setETipo(e.target.value as TipoOcorrencia)}
                      className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                    >
                      <option value="QUALIDADE">Qualidade</option>
                      <option value="PRAZO">Prazo</option>
                      <option value="SEGURANCA">Segurança</option>
                      <option value="AMBIENTAL">Ambiental</option>
                      <option value="CONTRATUAL">Contratual</option>
                    </select>
                    <select
                      value={eCrit}
                      onChange={(e) => setECrit(e.target.value as Criticidade)}
                      className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                    >
                      <option value="BAIXA">Baixa</option>
                      <option value="MEDIA">Média</option>
                      <option value="ALTA">Alta</option>
                      <option value="CRITICA">Crítica</option>
                    </select>
                    <input
                      value={eDesc}
                      onChange={(e) => setEDesc(e.target.value)}
                      className="sm:col-span-2 px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => void saveEdit(oc.id)}
                        className="p-1.5 text-emerald-700 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100"
                        aria-label="Salvar ocorrência"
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
                  <>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                        <div>
                          <div className="text-sm text-slate-900">{oc.descricao}</div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            Tipo: {oc.tipo}
                            {oc.ncGeradaId && (
                              <>
                                {' · '}
                                <Link
                                  to={`/inconformidades/${oc.ncGeradaId}`}
                                  className="text-[#004A8F] font-medium hover:underline"
                                >
                                  Ver NC gerada
                                </Link>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <StatusTag
                          label={oc.criticidade}
                          tone={
                            oc.criticidade === 'CRITICA' || oc.criticidade === 'ALTA'
                              ? 'error'
                              : oc.criticidade === 'MEDIA'
                              ? 'warning'
                              : 'neutral'
                          }
                        />
                        <button
                          type="button"
                          onClick={() => startEdit(oc)}
                          className="p-1 text-slate-400 hover:text-[#004A8F] rounded"
                          aria-label="Editar ocorrência"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setOcToDelete(oc)}
                          className="p-1 text-slate-400 hover:text-red-600 rounded"
                          aria-label="Excluir ocorrência"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {oc.notificacaoGerada && (
                      <div className="ml-6 bg-amber-50/80 border border-amber-200 rounded-md p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                            <FileWarning className="w-3.5 h-3.5 text-amber-700" />
                            Notificação Automática à Contratada
                          </span>
                          <button
                            type="button"
                            onClick={() => void copiarNotificacao(oc.notificacaoGerada!)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-amber-900 bg-white border border-amber-300 rounded hover:bg-amber-100"
                          >
                            <Copy className="w-3 h-3" />
                            <span>Copiar</span>
                          </button>
                        </div>
                        <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 leading-relaxed">
                          {oc.notificacaoGerada}
                        </pre>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })
        )}
      </div>

      <ConfirmDialog
        open={Boolean(ocToDelete)}
        destructive
        title="Excluir Ocorrência"
        description={
          ocToDelete
            ? `Tem certeza que deseja excluir a ocorrência "${ocToDelete.descricao}" deste RDO?`
            : ''
        }
        confirmLabel="Excluir Ocorrência"
        onCancel={() => setOcToDelete(null)}
        onConfirm={async () => {
          if (ocToDelete) {
            await handleRemove(ocToDelete.id);
          }
          setOcToDelete(null);
        }}
      />
    </div>
  );
}
