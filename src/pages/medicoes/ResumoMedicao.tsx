import {
  CheckCircle2,
  Edit3,
  FileDown,
  FileText,
  RotateCcw,
  Save,
  Send,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AssinaturasPanel from '../../components/AssinaturasPanel';
import StatusTag from '../../components/StatusTag';
import { medicaoService } from '../../services/medicao.service';
import { gerarPdfBoletimMedicao } from '../../services/pdfGenerator';
import { useFiscalStore } from '../../store/useFiscalStore';
import type {
  AssinaturaEletronica,
  Contrato,
  Medicao,
  NotaFiscalMedicao,
} from '../../types';
import { formatCurrencyBR, formatDateBR } from '../../utils/engineering';

interface PerfilUsuarioStorage {
  id: string;
  nomeCompleto?: string;
  cargo?: string;
  registroProfissional?: string;
  matricula?: string;
  portaria?: string;
  ativo?: boolean;
}

interface VinculoContratoStorage {
  id: string;
  contratoId?: string;
  contrato_id?: string;
  usuarioId?: string;
  usuario_id?: string;
  papelContrato?: string;
  papel_contrato?: string;
  portariaDesignacao?: string;
  portaria?: string;
  ativo?: boolean;
}

export interface NotaFiscalRegistro extends NotaFiscalMedicao {
  id: string;
  serie?: string;
  chaveAcesso?: string;
  arquivoNome?: string;
}

type MedicaoComNotas = Medicao & {
  notasFiscaisDetalhadas?: NotaFiscalRegistro[];
  notasFiscaisExtras?: string[];
  notasFiscais?: string[];
};

function lerArrayStorage<T>(chave: string): T[] {
  try {
    const raw = localStorage.getItem(chave);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function parseNotasTexto(raw?: string | string[]): string[] {
  if (!raw) return [];
  const lista = Array.isArray(raw) ? raw : [raw];
  return Array.from(
    new Set(
      lista
        .flatMap((item) => String(item).split(/[,;\n]+/))
        .map((n) => n.trim())
        .filter(Boolean)
    )
  );
}

function parseValorMoeda(valorTexto: string, fallback: number): number {
  const limpo = valorTexto.replace(/\s+/g, '').replace(/\./g, '').replace(',', '.');
  const num = Number(limpo);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

function formatarValorInput(valor?: number): string {
  if (typeof valor !== 'number' || Number.isNaN(valor)) return '';
  return valor.toFixed(2).replace('.', ',');
}

function formatarPapelContrato(papel?: string, cargoFallback?: string): string {
  switch (papel) {
    case 'FISCAL_TITULAR':
      return 'Fiscal Titular do Contrato';
    case 'FISCAL_SUBSTITUTO':
      return 'Fiscal Substituto do Contrato';
    case 'GESTOR_CONTRATO':
      return 'Gestor do Contrato';
    case 'VISUALIZADOR':
      return 'Visualizador';
    default:
      return cargoFallback || 'Fiscal do Contrato';
  }
}

export default function ResumoMedicao({
  medicao,
  contrato,
  onIrParaItens,
}: {
  medicao: Medicao;
  contrato: Contrato;
  onIrParaItens?: () => void;
}) {
  const navigate = useNavigate();
  const {
    db,
    updateMedicao,
    changeStatusMedicao,
    criarProcessoGefispag,
    saveNotaFiscalMedicao,
    removeNotaFiscalMedicao,
    addAssinaturaEntidade,
    removeAssinaturaEntidade,
    pushToast,
  } = useFiscalStore();

  const medicaoExt = medicao as MedicaoComNotas;

  const montarListaInicialNfs = (): NotaFiscalRegistro[] => {
    if (Array.isArray(medicaoExt.notasFiscaisDetalhadas) && medicaoExt.notasFiscaisDetalhadas.length > 0) {
      return medicaoExt.notasFiscaisDetalhadas;
    }

    const base: NotaFiscalRegistro[] = [];
    if (medicao.notaFiscal?.numero) {
      base.push({
        id: `nf-init-${medicao.id}-0`,
        numero: medicao.notaFiscal.numero,
        serie: '001',
        dataEmissao: medicao.notaFiscal.dataEmissao || new Date().toISOString().slice(0, 10),
        valor: medicao.notaFiscal.valor ?? medicao.valor,
        emitente: medicao.notaFiscal.emitente || contrato.contratada,
      });
    }

    const extras = parseNotasTexto(medicaoExt.notasFiscaisExtras ?? medicaoExt.notasFiscais ?? []);
    for (const numExtra of extras) {
      if (!base.some((item) => item.numero === numExtra)) {
        base.push({
          id: `nf-ext-${medicao.id}-${numExtra}`,
          numero: numExtra,
          serie: '001',
          dataEmissao: medicao.dataFim || new Date().toISOString().slice(0, 10),
          valor: medicao.valor,
          emitente: contrato.contratada,
        });
      }
    }

    return base;
  };

  const [listaNfs, setListaNfs] = useState<NotaFiscalRegistro[]>(montarListaInicialNfs);
  const [editandoNfId, setEditandoNfId] = useState<string | null>(null);

  const [nfNumero, setNfNumero] = useState('');
  const [nfSerie, setNfSerie] = useState('001');
  const [nfDataEmissao, setNfDataEmissao] = useState(
    medicao.dataFim || new Date().toISOString().slice(0, 10)
  );
  const [nfValorTexto, setNfValorTexto] = useState(formatarValorInput(medicao.valor));
  const [nfChaveAcesso, setNfChaveAcesso] = useState('');
  const [nfArquivoNome, setNfArquivoNome] = useState('');

  const [notaFiscalEnvio, setNotaFiscalEnvio] = useState(
    medicao.notaFiscal?.numero ?? ''
  );
  const [gerandoPdf, setGerandoPdf] = useState(false);
  const [puxandoAssinaturas, setPuxandoAssinaturas] = useState(false);

  useEffect(() => {
    setListaNfs(montarListaInicialNfs());
  }, [medicao.id, medicao.notaFiscal, medicaoExt.notasFiscaisDetalhadas, medicaoExt.notasFiscaisExtras]);

  useEffect(() => {
    if (listaNfs.length > 0 && !notaFiscalEnvio) {
      setNotaFiscalEnvio(listaNfs[0].numero);
    }
  }, [listaNfs, notaFiscalEnvio]);

  const resetarCamposNf = () => {
    setEditandoNfId(null);
    setNfNumero('');
    setNfSerie('001');
    setNfDataEmissao(medicao.dataFim || new Date().toISOString().slice(0, 10));
    setNfValorTexto(formatarValorInput(medicao.valor));
    setNfChaveAcesso('');
    setNfArquivoNome('');
  };

  const sincronizarListaNfs = async (novaLista: NotaFiscalRegistro[], mensagem?: string) => {
    setListaNfs(novaLista);
    const numeros = novaLista.map((n) => n.numero.trim()).filter(Boolean);
    const primeira = novaLista[0];

    if (primeira) {
      const nfPrincipal: NotaFiscalMedicao = {
        numero: primeira.numero,
        dataEmissao: primeira.dataEmissao,
        valor: primeira.valor,
        emitente: primeira.emitente || contrato.contratada,
      };
      await saveNotaFiscalMedicao(medicao.id, nfPrincipal);
      setNotaFiscalEnvio(primeira.numero);
    } else {
      await removeNotaFiscalMedicao(medicao.id);
      setNotaFiscalEnvio('');
    }

    await updateMedicao(
      medicao.id,
      {
        notasFiscaisDetalhadas: novaLista,
        notasFiscaisExtras: numeros,
        notasFiscais: numeros,
      } as Partial<Medicao>,
      mensagem
    );
  };

  const handleSalvarOuAdicionarNf = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeroLimpo = nfNumero.trim();
    if (!numeroLimpo) {
      pushToast('info', 'Informe o Nº da Nota Fiscal.');
      return;
    }

    const valorConvertido = parseValorMoeda(nfValorTexto, medicao.valor);
    const dataLimpa = nfDataEmissao || new Date().toISOString().slice(0, 10);
    const serieLimpa = nfSerie.trim() || '001';
    const chaveLimpa = nfChaveAcesso.trim() || undefined;

    if (editandoNfId) {
      const atualizada = listaNfs.map((item) =>
        item.id === editandoNfId
          ? {
              ...item,
              numero: numeroLimpo,
              serie: serieLimpa,
              dataEmissao: dataLimpa,
              valor: valorConvertido,
              emitente: contrato.contratada,
              chaveAcesso: chaveLimpa,
              arquivoNome: nfArquivoNome || item.arquivoNome,
            }
          : item
      );
      await sincronizarListaNfs(
        atualizada,
        `Nota Fiscal ${numeroLimpo} atualizada na medição.`
      );
      pushToast('success', `NF ${numeroLimpo} atualizada.`);
    } else {
      const novaNf: NotaFiscalRegistro = {
        id: `nf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        numero: numeroLimpo,
        serie: serieLimpa,
        dataEmissao: dataLimpa,
        valor: valorConvertido,
        emitente: contrato.contratada,
        chaveAcesso: chaveLimpa,
        arquivoNome: nfArquivoNome || undefined,
      };
      const atualizada = [...listaNfs, novaNf];
      await sincronizarListaNfs(
        atualizada,
        `Nota Fiscal ${numeroLimpo} adicionada à medição.`
      );
      pushToast('success', `NF ${numeroLimpo} adicionada. Campos prontos para nova NF.`);
    }

    resetarCamposNf();
  };

  const handleEditarNf = (nf: NotaFiscalRegistro) => {
    setEditandoNfId(nf.id);
    setNfNumero(nf.numero);
    setNfSerie(nf.serie || '001');
    setNfDataEmissao(nf.dataEmissao || medicao.dataFim || new Date().toISOString().slice(0, 10));
    setNfValorTexto(formatarValorInput(nf.valor));
    setNfChaveAcesso(nf.chaveAcesso || '');
    setNfArquivoNome(nf.arquivoNome || '');
  };

  const handleExcluirNf = async (nf: NotaFiscalRegistro) => {
    const filtrada = listaNfs.filter((item) => item.id !== nf.id);
    if (editandoNfId === nf.id) {
      resetarCamposNf();
    }
    await sincronizarListaNfs(
      filtrada,
      `Nota Fiscal ${nf.numero} removida da medição.`
    );
    pushToast('info', `NF ${nf.numero} excluída.`);
  };

  const ncsContrato = db.naoConformidades.filter((nc) => nc.contratoId === contrato.id);
  const garantiasContrato = db.garantias.filter((g) => g.contratoId === contrato.id);
  const totalExecutadoContrato = db.medicoes
    .filter((m) => m.contratoId === contrato.id && m.status !== 'REJEITADA' && m.status !== 'RASCUNHO')
    .reduce((acc, m) => acc + m.valor, 0);

  const req = medicaoService.verificarRequisitosAprovacao({
    contrato,
    garantias: garantiasContrato,
    ncs: ncsContrato,
    medicao,
    totalExecutadoContrato,
  });

  const acumuladoPercent = medicaoService.percentualAcumuladoContrato(contrato, db.medicoes);
  const processoExistente = db.processosGefispag.find((p) => p.medicaoId === medicao.id);

  const numerosCadastrados = listaNfs.map((n) => n.numero).filter(Boolean);

  const handleGerarPdf = async () => {
    setGerandoPdf(true);
    try {
      await gerarPdfBoletimMedicao({
        medicao,
        contrato,
        config: db.configuracoes,
        acumuladoPercent,
      });
      pushToast('success', 'Boletim de Medição exportado em PDF e salvo no dispositivo.');
    } finally {
      setGerandoPdf(false);
    }
  };

  const handleEnviarPagamento = async () => {
    if (processoExistente) {
      navigate('/gefispag');
      return;
    }
    const numeroNf =
      numerosCadastrados.length > 0
        ? numerosCadastrados.join(', ')
        : notaFiscalEnvio.trim() || medicao.notaFiscal?.numero || 'NF-e Pendente';
    await criarProcessoGefispag(medicao.id, numeroNf, medicao.notaFiscal);
    navigate('/gefispag');
  };

  const handlePuxarAssinaturasVinculadas = async () => {
    setPuxandoAssinaturas(true);
    try {
      const vinculos = lerArrayStorage<VinculoContratoStorage>('fiscalobra_contrato_usuarios_v1');
      const perfis = lerArrayStorage<PerfilUsuarioStorage>('fiscalobra_perfis_usuario_v1');

      const vinculosDoContrato = vinculos.filter((v) => {
        const vContratoId = v.contratoId ?? v.contrato_id;
        return vContratoId === contrato.id && v.ativo !== false;
      });

      const candidatos: AssinaturaEletronica[] = vinculosDoContrato.map((v, idx) => {
        const vUsuarioId = v.usuarioId ?? v.usuario_id;
        const perfil = perfis.find((p) => p.id === vUsuarioId);
        const papel = v.papelContrato ?? v.papel_contrato;
        const cargoBase = formatarPapelContrato(papel, perfil?.cargo);
        const portaria = v.portariaDesignacao ?? v.portaria ?? perfil?.portaria;
        const cargoFinal = portaria ? `${cargoBase} · Portaria ${portaria}` : cargoBase;
        const registroFinal = perfil?.registroProfissional || perfil?.matricula || undefined;
        const nomeFinal = perfil?.nomeCompleto?.trim() || vUsuarioId || 'Responsável Vinculado';

        return {
          id: `sig-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          nome: nomeFinal,
          cargo: cargoFinal,
          registro: registroFinal,
          dataHora: new Date().toISOString(),
        };
      });

      const atuais = medicao.assinaturas ?? [];
      const novas = candidatos.filter((cand) => {
        const chaveCand = `${cand.nome}|${cand.cargo}|${cand.registro ?? ''}`.toLowerCase();
        return !atuais.some((at) => {
          const chaveAt = `${at.nome}|${at.cargo}|${at.registro ?? ''}`.toLowerCase();
          return chaveCand === chaveAt;
        });
      });

      if (novas.length === 0) {
        pushToast(
          'info',
          vinculosDoContrato.length === 0
            ? `Nenhum vínculo ativo encontrado para o contrato ${contrato.id}.`
            : 'As assinaturas vinculadas deste contrato já constam no boletim.'
        );
        return;
      }

      for (const sig of novas) {
        await addAssinaturaEntidade('MEDICAO', medicao.id, sig);
      }

      pushToast(
        'success',
        `${novas.length} assinatura(s) vinculada(s) adicionada(s) ao boletim.`
      );
    } finally {
      setPuxandoAssinaturas(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <div className="text-xs font-semibold text-[#004A8F] font-mono">
              BOLETIM DE MEDIÇÃO Nº {medicao.numero.toString().padStart(2, '0')}
            </div>
            <h2 className="text-xl font-bold text-slate-900 mt-1">
              Contrato {contrato.numero} — {contrato.contratada}
            </h2>
            <div className="text-xs text-slate-500 mt-1 font-mono">
              Período: {formatDateBR(medicao.dataInicio)} a {formatDateBR(medicao.dataFim)} ·
              Competência: {medicao.competencia} · Fiscal: {contrato.fiscal}
              {numerosCadastrados.length > 0 ? ` · NFs: ${numerosCadastrados.join(', ')}` : ''}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <StatusTag
              label={medicao.status.replace('_', ' ')}
              tone={
                medicao.status === 'PAGA' || medicao.status === 'APROVADA'
                  ? 'success'
                  : medicao.status === 'REJEITADA'
                  ? 'error'
                  : 'info'
              }
            />
            <button
              type="button"
              disabled={gerandoPdf}
              onClick={() => void handleGerarPdf()}
              className="no-print inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970] disabled:opacity-50"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{gerandoPdf ? 'Gerando...' : 'Gerar PDF'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-sm">
          <div>
            <div className="text-xs text-slate-500">Valor desta Medição</div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
              {formatCurrencyBR(medicao.valor)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">% sobre Contrato</div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
              {medicao.percentual.toFixed(2)}%
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Percentual Acumulado</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#004A8F] mt-0.5">
              {acumuladoPercent.toFixed(1)}%
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Itens / Memórias / Fotos</div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
              {medicao.itensMedidos.filter((i) => i.quantidadeMedida > 0).length} ·{' '}
              {medicao.memoriasCalculo.length} · {medicao.fotos.length}
            </div>
          </div>
        </div>
      </div>

      {/* Cadastro e Lista de Notas Fiscais da Contratada */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Notas Fiscais da Contratada
            </h3>
            <p className="text-xs text-slate-500">
              Emitente: {contrato.contratada} · Preencha e clique em Salvar Nota Fiscal para adicionar à medição.
            </p>
          </div>
          <span className="text-xs font-mono font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
            {listaNfs.length} NF(s) cadastrada(s)
          </span>
        </div>

        <form onSubmit={(e) => void handleSalvarOuAdicionarNf(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Nº da Nota Fiscal *
              </label>
              <input
                required
                value={nfNumero}
                onChange={(e) => setNfNumero(e.target.value)}
                placeholder="Ex: 465247"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Série
              </label>
              <input
                value={nfSerie}
                onChange={(e) => setNfSerie(e.target.value)}
                placeholder="001"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Data de Emissão *
              </label>
              <input
                required
                type="date"
                value={nfDataEmissao}
                onChange={(e) => setNfDataEmissao(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Valor da NF (R$) *
              </label>
              <input
                required
                value={nfValorTexto}
                onChange={(e) => setNfValorTexto(e.target.value)}
                placeholder="3600,25"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Arquivo NF (PDF / Foto)
              </label>
              <label className="flex items-center justify-center gap-1.5 w-full px-3 py-2 text-xs font-mono text-slate-600 bg-slate-50 border border-dashed border-slate-300 rounded-md cursor-pointer hover:bg-slate-100 truncate">
                <FileText className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span className="truncate">{nfArquivoNome || 'Selecionar arquivo'}</span>
                <input
                  type="file"
                  accept=".pdf,image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    setNfArquivoNome(file ? file.name : '');
                  }}
                />
              </label>
            </div>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
            <div className="flex-1">
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Chave de Acesso NF-e / Código de Autenticidade NFS-e
              </label>
              <input
                value={nfChaveAcesso}
                onChange={(e) => setNfChaveAcesso(e.target.value)}
                placeholder="Ex: 2526 1108 4219 0000 0144 5500 1000 4191 0512 3456 7890"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {editandoNfId && (
                <button
                  type="button"
                  onClick={resetarCamposNf}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-300 rounded-md hover:bg-slate-200"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Cancelar Edição</span>
                </button>
              )}
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970]"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{editandoNfId ? 'Atualizar Nota Fiscal' : 'Salvar Nota Fiscal'}</span>
              </button>
            </div>
          </div>
        </form>

        {/* Lista de NFs Cadastradas */}
        {listaNfs.length > 0 && (
          <div className="border-t border-slate-200 pt-4 space-y-2">
            <div className="text-xs font-semibold text-slate-700">
              Notas Fiscais Inseridas nesta Medição
            </div>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
              {listaNfs.map((nf) => (
                <div
                  key={nf.id}
                  className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white hover:bg-slate-50/70"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                      <span className="font-bold text-slate-900">NF {nf.numero}</span>
                      {nf.serie && <span className="text-slate-500">· Série {nf.serie}</span>}
                      {nf.dataEmissao && (
                        <span className="text-slate-500">· {formatDateBR(nf.dataEmissao)}</span>
                      )}
                      {typeof nf.valor === 'number' && (
                        <span className="font-semibold text-[#004A8F]">
                          · {formatCurrencyBR(nf.valor)}
                        </span>
                      )}
                    </div>
                    {(nf.chaveAcesso || nf.arquivoNome) && (
                      <div className="text-[11px] font-mono text-slate-500">
                        {nf.chaveAcesso ? `Chave: ${nf.chaveAcesso}` : ''}
                        {nf.chaveAcesso && nf.arquivoNome ? ' · ' : ''}
                        {nf.arquivoNome ? `Arquivo: ${nf.arquivoNome}` : ''}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 no-print">
                    <button
                      type="button"
                      onClick={() => handleEditarNf(nf)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#004A8F] bg-blue-50 border border-blue-200 rounded hover:bg-blue-100"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Editar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExcluirNf(nf)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded hover:bg-red-100"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Excluir</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <h3 className="text-base font-semibold text-slate-900">
          Validações Automáticas para Aprovação e Pagamento
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm">
          {[
            { ok: req.vigenciaOk, label: 'Vigência do Contrato Ativa' },
            { ok: req.saldoOk, label: 'Saldo Contratual Suficiente' },
            { ok: req.garantiaOk, label: 'Garantia Contratual Vigente' },
            { ok: req.ncsMedirOk, label: 'Sem NC Crítica Bloqueante' },
            { ok: req.ncsPagarOk, label: 'Pendências de NCs Sanadas p/ Pagamento' },
            { ok: req.itensOk, label: 'Quantitativos Lançados na Planilha' },
          ].map((check) => (
            <div
              key={check.label}
              className={`p-3 rounded-md border flex items-center gap-2.5 ${
                check.ok
                  ? 'bg-emerald-50/50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50/60 border-red-200 text-red-900'
              }`}
            >
              {check.ok ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <XCircle className="w-4 h-4 text-red-600 shrink-0" />
              )}
              <span className="text-xs font-medium">{check.label}</span>
            </div>
          ))}
        </div>

        <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4 no-print">
          <div className="flex flex-wrap items-center gap-2">
            {(medicao.status === 'RASCUNHO' || medicao.status === 'EM_ANALISE') && onIrParaItens && (
              <button
                type="button"
                onClick={onIrParaItens}
                className="px-4 py-2 text-xs font-medium text-[#004A8F] bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 whitespace-nowrap shrink-0"
              >
                Inserir / Editar Itens
              </button>
            )}
            {medicao.status === 'RASCUNHO' && (
              <button
                type="button"
                onClick={() => changeStatusMedicao(medicao.id, 'EM_ANALISE')}
                className="px-4 py-2 text-xs font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970]"
              >
                Enviar para Análise
              </button>
            )}
            {medicao.status === 'EM_ANALISE' && (
              <>
                <button
                  type="button"
                  disabled={!req.aptoAprovar}
                  onClick={() => changeStatusMedicao(medicao.id, 'APROVADA')}
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-40"
                >
                  Aprovar Medição
                </button>
                <button
                  type="button"
                  onClick={() => changeStatusMedicao(medicao.id, 'REJEITADA')}
                  className="px-4 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100"
                >
                  Rejeitar
                </button>
              </>
            )}
          </div>

          {medicao.status === 'APROVADA' && !processoExistente && (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={notaFiscalEnvio}
                onChange={(e) => setNotaFiscalEnvio(e.target.value)}
                placeholder="Nº Nota Fiscal"
                className="px-3 py-2 text-xs font-mono border border-slate-300 rounded-md w-44"
              />
              <button
                type="button"
                onClick={handleEnviarPagamento}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#00897B] rounded-md hover:bg-[#007367]"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Enviar para Pagamento (GEFISPAG)</span>
              </button>
            </div>
          )}

          {processoExistente && (
            <button
              type="button"
              onClick={() => navigate('/gefispag')}
              className="px-4 py-2 text-xs font-medium text-[#004A8F] bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100"
            >
              Ver Processo {processoExistente.numeroProcesso} no GEFISPAG
            </button>
          )}
        </div>
      </div>

      {/* Campos de Assinatura Física do Boletim */}
      <div className="space-y-2">
        <div className="flex justify-end no-print">
          <button
            type="button"
            disabled={puxandoAssinaturas}
            onClick={() => void handlePuxarAssinaturasVinculadas()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#004A8F] bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 disabled:opacity-50"
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>
              {puxandoAssinaturas ? 'Puxando...' : 'Puxar Assinaturas Vinculadas'}
            </span>
          </button>
        </div>

        <AssinaturasPanel
          titulo="Campos de Assinatura Física do Boletim"
          documentoRef={`MED-${medicao.id}-${contrato.numero}`}
          assinaturas={medicao.assinaturas ?? []}
          presets={[
            {
              label: 'Fiscal',
              nome: contrato.fiscal,
              cargo: 'Fiscal do Contrato',
              registro: db.configuracoes.creaFiscal,
            },
            {
              label: 'Gestor',
              nome: contrato.gestor,
              cargo: 'Gestor do Contrato',
            },
            {
              label: 'Contratada',
              nome: contrato.contratada,
              cargo: 'Representante da Contratada',
              registro: contrato.cnpj,
            },
          ]}
          onAdd={(sig) => addAssinaturaEntidade('MEDICAO', medicao.id, sig)}
          onRemove={(sigId) => removeAssinaturaEntidade('MEDICAO', medicao.id, sigId)}
        />
      </div>
    </div>
  );
}
