import { ArrowLeft, ClipboardCheck, Edit3, FileDown, HardHat, Plus, Trash2 } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ConfirmDialog from '../../components/ConfirmDialog';
import SeletorUsuariosVinculados, {
  type OpcaoUsuarioContrato,
} from '../../components/SeletorUsuariosVinculados';
import StatCard from '../../components/StatCard';
import StatusTag from '../../components/StatusTag';
import { gerarPdfAvaliacaoDesempenho } from '../../services/pdfGenerator';
import { useFiscalStore } from '../../store/useFiscalStore';
import type { AvaliacaoDesempenho, Contrato, Medicao } from '../../types';
import {
  calcularAvaliacaoDesempenho,
  criarItensAvaliacaoPadrao,
  formatCurrencyBR,
  formatDateBR,
  formatNumberBR,
} from '../../utils/engineering';
import AvaliacaoDesempenhoTab from '../medicoes/AvaliacaoDesempenhoTab';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class AvaliacaoErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Erro inesperado ao renderizar as avaliações.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Erro na página de Avaliações de Desempenho:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="bg-white border border-red-200 rounded-lg p-6 space-y-3">
          <div className="text-sm font-bold text-red-800">
            {this.props.fallbackTitle || 'Falha ao exibir Avaliações de Desempenho'}
          </div>
          <p className="text-xs text-red-700 font-mono break-words">{this.state.errorMessage}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, errorMessage: '' })}
            className="px-3 py-1.5 text-xs font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970]"
          >
            Tentar novamente
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function calcularResumoSeguro(avaliacao: AvaliacaoDesempenho, medicaoValor: number) {
  try {
    const normalizada: AvaliacaoDesempenho = {
      ...avaliacao,
      metaMinima: typeof avaliacao.metaMinima === 'number' ? avaliacao.metaMinima : 0.8,
      fatorMaximo: typeof avaliacao.fatorMaximo === 'number' ? avaliacao.fatorMaximo : 1.0,
      itens:
        Array.isArray(avaliacao.itens) && avaliacao.itens.length > 0
          ? avaliacao.itens
          : criarItensAvaliacaoPadrao(),
    };
    const res = calcularAvaliacaoDesempenho(normalizada);
    return {
      nma: Number.isFinite(res?.nma) ? res.nma : 0,
      maa: Number.isFinite(res?.maa) ? res.maa : 0,
      metaMinima: Number.isFinite(res?.metaMinima) ? res.metaMinima : 0.8,
      fatorPagamento: Number.isFinite(res?.fatorPagamento) ? res.fatorPagamento : 1.0,
      valorApurado: Number.isFinite(res?.valorApurado) ? res.valorApurado : medicaoValor || 0,
    };
  } catch {
    return {
      nma: typeof avaliacao?.nma === 'number' ? avaliacao.nma : 0,
      maa: typeof avaliacao?.maa === 'number' ? avaliacao.maa : 0,
      metaMinima: typeof avaliacao?.metaMinima === 'number' ? avaliacao.metaMinima : 0.8,
      fatorPagamento:
        typeof avaliacao?.fatorPagamento === 'number' ? avaliacao.fatorPagamento : 1.0,
      valorApurado:
        typeof avaliacao?.valorApurado === 'number' ? avaliacao.valorApurado : medicaoValor || 0,
    };
  }
}

function AvaliacoesDesempenhoConteudo() {
  const navigate = useNavigate();
  const { db, selectedContratoId, deleteAvaliacaoDesempenho, pushToast } = useFiscalStore();
  const [medicaoEditandoId, setMedicaoEditandoId] = useState<string | null>(null);
  const [gerandoPdfId, setGerandoPdfId] = useState<string | null>(null);
  const [medicaoParaExcluir, setMedicaoParaExcluir] = useState<Medicao | null>(null);
  const [avaliadorSelecionadoId, setAvaliadorSelecionadoId] = useState('');
  const [avaliadorSelecionado, setAvaliadorSelecionado] =
    useState<OpcaoUsuarioContrato | null>(null);
  const [medicaoParaNovaAvaliacaoId, setMedicaoParaNovaAvaliacaoId] = useState('');

  const contratos = Array.isArray(db?.contratos) ? db.contratos : [];
  const medicoes = Array.isArray(db?.medicoes) ? db.medicoes : [];

  const contratosFiltrados = useMemo(
    () =>
      contratos.filter(
        (c) => !selectedContratoId || selectedContratoId === 'ALL' || c.id === selectedContratoId
      ),
    [contratos, selectedContratoId]
  );

  const contratoReferenciaId = useMemo(() => {
    if (selectedContratoId && selectedContratoId !== 'ALL') return selectedContratoId;
    return contratosFiltrados[0]?.id ?? '';
  }, [selectedContratoId, contratosFiltrados]);

  const medicoesOrdenadas = useMemo(() => {
    const ctrIds = new Set(contratosFiltrados.map((c) => c.id));
    return medicoes
      .filter((m) => Boolean(m) && ctrIds.has(m.contratoId))
      .sort((a, b) => {
        const compA = String(a?.competencia ?? '');
        const compB = String(b?.competencia ?? '');
        const cmpComp = compB.localeCompare(compA);
        if (cmpComp !== 0) return cmpComp;
        return (Number(b?.numero) || 0) - (Number(a?.numero) || 0);
      });
  }, [medicoes, contratosFiltrados]);

  useEffect(() => {
    if (medicoesOrdenadas.length === 0) {
      setMedicaoParaNovaAvaliacaoId('');
      return;
    }
    const semAvaliacao = medicoesOrdenadas.find((m) => !m.avaliacaoDesempenho);
    const escolhida = semAvaliacao ?? medicoesOrdenadas[0];
    setMedicaoParaNovaAvaliacaoId((prev) =>
      prev && medicoesOrdenadas.some((m) => m.id === prev) ? prev : escolhida.id
    );
  }, [medicoesOrdenadas]);

  const avaliacoesComContexto = useMemo(() => {
    return medicoesOrdenadas
      .filter((m) => Boolean(m.avaliacaoDesempenho))
      .map((medicao) => {
        const contrato = contratos.find((c) => c.id === medicao.contratoId) ?? null;
        const avaliacao = medicao.avaliacaoDesempenho as AvaliacaoDesempenho;
        const resumo = calcularResumoSeguro(avaliacao, Number(medicao.valor) || 0);
        return { medicao, contrato, avaliacao, resumo };
      });
  }, [medicoesOrdenadas, contratos]);

  const indicadoresGerais = useMemo(() => {
    const total = avaliacoesComContexto.length;
    if (total === 0) {
      return { total: 0, mediaNma: 0, mediaMaa: 0, conformeNma: 0 };
    }
    const somaNma = avaliacoesComContexto.reduce((acc, item) => acc + item.resumo.nma, 0);
    const somaMaa = avaliacoesComContexto.reduce((acc, item) => acc + item.resumo.maa, 0);
    const conformeNma = avaliacoesComContexto.filter(
      (item) => item.resumo.nma >= item.resumo.metaMinima
    ).length;

    return {
      total,
      mediaNma: somaNma / total,
      mediaMaa: somaMaa / total,
      conformeNma,
    };
  }, [avaliacoesComContexto]);

  const medicaoEmEdicao = useMemo(
    () => medicoesOrdenadas.find((m) => m.id === medicaoEditandoId) ?? null,
    [medicoesOrdenadas, medicaoEditandoId]
  );

  const contratoEmEdicao = useMemo(() => {
    if (!medicaoEmEdicao) return null;
    return contratos.find((c) => c.id === medicaoEmEdicao.contratoId) ?? null;
  }, [medicaoEmEdicao, contratos]);

  const handleIniciarNovaAvaliacao = () => {
    if (medicoesOrdenadas.length === 0) {
      pushToast('warning', 'Cadastre uma medição antes de incluir uma avaliação de desempenho.');
      navigate('/medicoes');
      return;
    }
    const alvoId = medicaoParaNovaAvaliacaoId || medicoesOrdenadas[0].id;
    setMedicaoEditandoId(alvoId);
  };

  const handleGerarPdf = async (medicao: Medicao, contrato: Contrato) => {
    const avaliacaoBase =
      medicao.avaliacaoDesempenho ??
      ({
        id: `aval-${medicao.id}`,
        medicaoId: medicao.id,
        contratoId: contrato.id,
        competencia: medicao.competencia,
        metaMinima: 0.8,
        fatorMaximo: 1.0,
        nma: 0,
        maa: 0,
        fatorPagamento: 1.0,
        valorApurado: medicao.valor,
        itens: criarItensAvaliacaoPadrao(),
        atualizadoEm: new Date().toISOString(),
      } satisfies AvaliacaoDesempenho);

    const avaliacaoCalculada = calcularAvaliacaoDesempenho(avaliacaoBase);
    setGerandoPdfId(medicao.id);
    try {
      await gerarPdfAvaliacaoDesempenho({
        medicao,
        contrato,
        avaliacao: avaliacaoCalculada,
        config: db.configuracoes,
      });
      pushToast('success', `PDF da Avaliação de Desempenho (BM #${medicao.numero}) gerado.`);
    } finally {
      setGerandoPdfId(null);
    }
  };

  const usuarioInfo = avaliadorSelecionado?.usuario;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={() => navigate('/medicoes')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 mb-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Voltar para Medições</span>
          </button>
          <h1 className="text-2xl font-bold text-slate-900">Avaliações de Desempenho</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Acompanhamento de NMA, MAA, fator redutor/bonificador e emissão de relatórios de
            desempenho.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {medicoesOrdenadas.length > 0 && (
            <select
              value={medicaoParaNovaAvaliacaoId}
              onChange={(e) => setMedicaoParaNovaAvaliacaoId(e.target.value)}
              aria-label="Selecionar medição para avaliar"
              className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-md text-slate-800"
            >
              {medicoesOrdenadas.map((m) => (
                <option key={m.id} value={m.id}>
                  BM nº {String(m.numero ?? 0).padStart(2, '0')} · {m.competencia || '—'}
                  {m.avaliacaoDesempenho ? ' (Avaliada)' : ' (Pendente)'}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={handleIniciarNovaAvaliacao}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#004A8F] rounded-md hover:bg-[#003970]"
          >
            <Plus className="w-4 h-4" />
            <span>Nova Avaliação</span>
          </button>
        </div>
      </div>

      {contratoReferenciaId && (
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
          <SeletorUsuariosVinculados
            contratoId={contratoReferenciaId}
            valorSelecionado={avaliadorSelecionadoId}
            rotulo="Usuário cadastrado / vinculado (avaliador / fiscal)"
            onSelecionarUsuario={(op) => {
              setAvaliadorSelecionadoId(op?.usuario?.id ?? '');
              setAvaliadorSelecionado(op ?? null);
            }}
          />
          {usuarioInfo?.nomeCompleto && (
            <div className="text-xs text-slate-600">
              Avaliador: <strong>{usuarioInfo.nomeCompleto}</strong>
              {usuarioInfo.cargo ? ` · Cargo: ${usuarioInfo.cargo}` : ''}
              {usuarioInfo.registroProfissional
                ? ` · Registro Profissional: ${usuarioInfo.registroProfissional}`
                : ' · Registro Profissional não informado'}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Avaliações Registradas"
          value={String(indicadoresGerais.total)}
          subtitle={`Em ${medicoesOrdenadas.length} medição(ões)`}
        />
        <StatCard
          title="NMA Médio"
          value={formatNumberBR(indicadoresGerais.mediaNma, 2)}
          subtitle="Meta mínima padrão: 0,80"
          tone={indicadoresGerais.mediaNma >= 0.8 ? 'success' : 'warning'}
        />
        <StatCard
          title="MAA Médio"
          value={formatNumberBR(indicadoresGerais.mediaMaa, 2)}
          subtitle="Média de atingimento acumulado"
        />
        <StatCard
          title="Dentro da Meta NMA"
          value={`${indicadoresGerais.conformeNma}/${indicadoresGerais.total}`}
          subtitle="Avaliações com NMA >= 0,80"
        />
      </div>

      {medicaoEmEdicao && contratoEmEdicao && (
        <div className="bg-white border border-[#004A8F]/30 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Editando Avaliação — BM nº {medicaoEmEdicao.numero} ({medicaoEmEdicao.competencia})
              </h2>
              <p className="text-xs text-slate-500">
                Contrato {contratoEmEdicao.numero} · {contratoEmEdicao.contratada}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMedicaoEditandoId(null)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200"
            >
              Fechar Editor
            </button>
          </div>

          <AvaliacaoErrorBoundary fallbackTitle="Erro no editor de Avaliação de Desempenho">
            <AvaliacaoDesempenhoTab
              medicao={medicaoEmEdicao}
              contrato={contratoEmEdicao}
              avaliadorSelecionado={avaliadorSelecionado}
            />
          </AvaliacaoErrorBoundary>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4 text-[#004A8F]" />
            <h2 className="text-sm font-semibold text-slate-900">
              Histórico de Avaliações de Desempenho ({avaliacoesComContexto.length})
            </h2>
          </div>
        </div>

        {avaliacoesComContexto.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <HardHat className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-medium text-slate-700">
              Nenhuma avaliação de desempenho lançada ainda.
            </p>
            <p className="text-xs text-slate-500">
              Clique em <strong>Nova Avaliação</strong> para preencher ou calcular a avaliação da
              medição selecionada.
            </p>
            <button
              type="button"
              onClick={handleIniciarNovaAvaliacao}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#004A8F] rounded-md hover:bg-[#003970]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Incluir Avaliação Agora</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {avaliacoesComContexto.map(({ medicao, contrato, resumo }) => {
              const atingiuMeta = resumo.nma >= resumo.metaMinima;
              return (
                <div
                  key={medicao.id}
                  className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        BM nº {medicao.numero} · Competência {medicao.competencia || '—'}
                      </span>
                      {contrato && (
                        <span className="text-xs font-mono text-[#004A8F]">
                          Contrato {contrato.numero}
                        </span>
                      )}
                      <StatusTag
                        label={atingiuMeta ? 'META ATINGIDA' : 'ABAIXO DA META'}
                        tone={atingiuMeta ? 'success' : 'warning'}
                      />
                    </div>
                    <div className="text-xs text-slate-500">
                      {contrato ? `${contrato.contratada} · ` : ''}
                      Período:{' '}
                      {medicao.dataInicio ? formatDateBR(medicao.dataInicio) : '—'} a{' '}
                      {medicao.dataFim ? formatDateBR(medicao.dataFim) : '—'}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 shrink-0">
                    <div className="text-right font-mono tabular-nums text-xs">
                      <div className="text-slate-700 font-semibold">
                        NMA {formatNumberBR(resumo.nma, 2)} · MAA {formatNumberBR(resumo.maa, 2)}
                      </div>
                      <div className="text-slate-500">
                        Fator {formatNumberBR(resumo.fatorPagamento, 2)} · Apurado:{' '}
                        {formatCurrencyBR(resumo.valorApurado)}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setMedicaoEditandoId(medicao.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Editar</span>
                      </button>

                      {contrato && (
                        <button
                          type="button"
                          disabled={gerandoPdfId === medicao.id}
                          onClick={() => void handleGerarPdf(medicao, contrato)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970] disabled:opacity-50"
                        >
                          <FileDown className="w-3.5 h-3.5" />
                          <span>{gerandoPdfId === medicao.id ? 'Gerando...' : 'PDF'}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setMedicaoParaExcluir(medicao)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-md"
                        aria-label="Excluir avaliação de desempenho"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(medicaoParaExcluir)}
        destructive
        title="Excluir Avaliação de Desempenho"
        description={
          medicaoParaExcluir
            ? `Deseja remover a avaliação de desempenho vinculada ao Boletim de Medição nº ${medicaoParaExcluir.numero} (${medicaoParaExcluir.competencia})?`
            : ''
        }
        confirmLabel="Excluir Avaliação"
        onCancel={() => setMedicaoParaExcluir(null)}
        onConfirm={async () => {
          if (medicaoParaExcluir) {
            await deleteAvaliacaoDesempenho(medicaoParaExcluir.id);
            pushToast('success', 'Avaliação de desempenho removida.');
          }
          setMedicaoParaExcluir(null);
        }}
      />
    </div>
  );
}

export default function AvaliacoesDesempenhoPage() {
  return (
    <AvaliacaoErrorBoundary>
      <AvaliacoesDesempenhoConteudo />
    </AvaliacaoErrorBoundary>
  );
}
