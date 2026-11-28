import { ArrowLeft, Copy, Edit, FileDown, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import AssinaturasPanel from '../../components/AssinaturasPanel';
import ConfirmDialog from '../../components/ConfirmDialog';
import StatusTag from '../../components/StatusTag';
import { gerarPdfNotificacaoNC } from '../../services/pdfGenerator';
import { useFiscalStore } from '../../store/useFiscalStore';
import type {
  Contrato,
  Documento,
  GravidadeNC,
  NaoConformidade,
  OrigemNC,
  StatusNC,
  TipoDocumento,
} from '../../types';
import { formatDateBR, prazoNcStatus } from '../../utils/engineering';
import EvidenciasSection from './Evidencias';
import HistoricoSection from './Historico';
import PlanoAcaoSection from './PlanoAcao';

const TIPOS_DOC_CONTRATUAIS: TipoDocumento[] = [
  'CONTRATO',
  'TERMO_REFERENCIA',
  'ORDEM_SERVICO',
  'ADITIVO',
  'APOSTILAMENTO',
];

function trechoLegivel(trecho: string): boolean {
  const limpo = trecho.trim();
  if (limpo.length < 20) return false;
  if (/[|~{}\[\]^`\\=<>_*#@$%&]/.test(limpo)) return false;
  const palavras = limpo.match(/[A-Za-zÀ-ÿ]{3,}/g) ?? [];
  if (palavras.length < 4) return false;
  const letrasEEspacos = (limpo.match(/[A-Za-zÀ-ÿ\s]/g) ?? []).length;
  if (letrasEEspacos / limpo.length < 0.82) return false;

  const palavrasComunsPt =
    /\b(de|da|do|das|dos|para|com|por|em|que|ao|aos|na|no|nas|nos|se|ou|e|as|os|um|uma|clausula|cláusula|contrato|contratada|contratante|prazo|servicos|serviços|obra|obras|obrigacoes|obrigações|multa|sancoes|sanções|artigo|item|execucao|execução|fiscalizacao|fiscalização|pagamento|descumprimento|termo|referencia|referência|epi|seguranca|segurança)\b/i;

  return palavrasComunsPt.test(limpo);
}

function extrairTrechosPorTermos(texto: string, termos: string[]): string[] {
  if (!texto.trim()) return [];
  const partes = texto
    .split(/(?:\r?\n)+|(?<=[.!?])\s+/)
    .map((p) => p.trim())
    .filter((p) => trechoLegivel(p));

  const encontrados = partes.filter((parte) => {
    const baixa = parte.toLowerCase();
    return termos.some((termo) => baixa.includes(termo));
  });

  return Array.from(new Set(encontrados)).slice(0, 3);
}

function descreverClausulasExpressas(nc: NaoConformidade): string[] {
  const contexto = `${nc.titulo} ${nc.descricao} ${nc.origem}`.toLowerCase();
  const envolveSegurancaOuEpi =
    /epi|seguran[cç]a|nr-|risco|acidente|prote[cç][aã]o|capacete|bota|luva|cinto/i.test(contexto);

  const clausulasDescritas: string[] = [
    '• Cláusula de Obrigações da Contratada e Conformidade da Execução: estabelece o dever da contratada de executar o objeto com qualidade técnica, observando as normas técnicas aplicáveis, as especificações do Termo de Referência e as determinações da Fiscalização, corrigindo prontamente qualquer falha apontada.',
  ];

  if (envolveSegurancaOuEpi) {
    clausulasDescritas.push(
      '• Cláusula de Segurança do Trabalho, Saúde Ocupacional e Uso de EPIs: determina que a contratada forneça gratuitamente, exija o uso adequado e fiscalize a utilização de Equipamentos de Proteção Individual (EPIs) e medidas de segurança em todas as frentes de serviço, prevenindo acidentes e riscos ocupacionais.'
    );
  }

  clausulasDescritas.push(
    '• Cláusula de Prazos, Correção de Falhas e Responsabilidades: prevê a obrigação de cumprir os prazos estabelecidos para saneamento de irregularidades e apresentação de manifestação/evidências, respondendo a contratada pelos danos ou prejuízos decorrentes de falhas na execução.',
    '• Cláusula de Sanções Administrativas e Penalidades: dispõe sobre as penalidades cabíveis em caso de inexecução, atraso, descumprimento de determinações da Fiscalização ou reincidência, abrangendo advertência, multa, glosa de serviços irregulares ou não executados, retenção/bloqueio de medição ou pagamento e demais sanções legais e contratuais.'
  );

  return clausulasDescritas;
}

function montarTextoNotificacaoCompleta(
  nc: NaoConformidade,
  contrato: Contrato,
  documentosContrato: Documento[]
): string {
  const docsRelevantes = documentosContrato.filter((d) =>
    TIPOS_DOC_CONTRATUAIS.includes(d.tipo)
  );

  const palavrasChave = `${nc.titulo} ${nc.descricao}`
    .toLowerCase()
    .split(/[^a-zà-ú0-9]+/i)
    .filter((p) => p.length >= 4);

  const termosPrazo = ['prazo', 'dias', 'horas', 'imediato', 'imediatamente', 'úteis', 'corridos'];
  const termosConsequencia = [
    'multa',
    'sanção',
    'sanções',
    'penalidade',
    'penalidades',
    'rescisão',
    'suspensão',
    'glosa',
    'advertência',
    'retenção',
    'impedimento',
  ];

  const linhasClausulas: string[] = descreverClausulasExpressas(nc);
  const linhasPrazoExtra: string[] = [];
  const linhasConsequenciaExtra: string[] = [];

  for (const doc of docsRelevantes) {
    const listaClausulas = (doc.clausulas ?? []).filter(trechoLegivel);
    const textoBase = trechoLegivel(doc.textoExtraido ?? '') ? doc.textoExtraido ?? '' : '';

    const casadas = listaClausulas.filter((cl) => {
      const baixa = cl.toLowerCase();
      return palavrasChave.some((palavra) => baixa.includes(palavra));
    });

    const selecionadas = casadas.length > 0 ? casadas.slice(0, 2) : listaClausulas.slice(0, 2);

    if (selecionadas.length > 0) {
      linhasClausulas.push(
        `• Trecho extraído de [${doc.tipo} — ${doc.nome}]: ${selecionadas.join(' ; ')}`
      );
    } else {
      linhasClausulas.push(
        `• Referência documental [${doc.tipo} — ${doc.nome}]: documento integrante do ajuste (sem texto legível extraído automaticamente do arquivo, aplicando-se as disposições expressas acima).`
      );
    }

    for (const p of extrairTrechosPorTermos(textoBase, termosPrazo)) {
      linhasPrazoExtra.push(`• [${doc.tipo} — ${doc.nome}]: ${p}`);
    }

    for (const c of extrairTrechosPorTermos(textoBase, termosConsequencia)) {
      linhasConsequenciaExtra.push(`• [${doc.tipo} — ${doc.nome}]: ${c}`);
    }
  }

  const blocoClausulas = linhasClausulas.join('\n');

  const blocoPrazo = [
    `Prazo limite fixado nesta notificação: ${formatDateBR(nc.dataLimite)} (providências corretivas imediatas e apresentação de evidências/manifestação formal).`,
    ...Array.from(new Set(linhasPrazoExtra)).slice(0, 3),
  ].join('\n');

  const blocoConsequencias = [
    'O descumprimento no prazo estipulado, a inexecução parcial/total ou a reincidência sujeitará a contratada às sanções previstas no Contrato, no Termo de Referência e na legislação aplicável, incluindo advertência, multa contratual, glosa de serviços irregulares ou não executados, retenção/bloqueio de medição ou pagamento e demais penalidades cabíveis.',
    ...Array.from(new Set(linhasConsequenciaExtra)).slice(0, 3),
  ].join('\n');

  return [
    `NOTIFICAÇÃO DE NÃO CONFORMIDADE · ${nc.codigo} — ${nc.titulo}`,
    `Contrato nº ${contrato.numero} | Contratada: ${contrato.contratada} (CNPJ ${contrato.cnpj})`,
    `Origem: ${nc.origem} | Gravidade: ${nc.gravidade}${nc.reincidente ? ' | REINCIDENTE' : ''}`,
    '',
    '1. FATO CONSTATADO:',
    nc.descricao,
    '',
    '2. CLÁUSULAS DO CONTRATO E DO TERMO DE REFERÊNCIA CITADAS:',
    blocoClausulas,
    '',
    '3. PRAZO PARA CORREÇÃO E MANIFESTAÇÃO:',
    blocoPrazo,
    '',
    '4. CONSEQUÊNCIAS E SANÇÕES CABÍVEIS:',
    blocoConsequencias,
  ].join('\n');
}

export default function NcDetalhe() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const {
    db,
    updateNaoConformidade,
    deleteNaoConformidade,
    updateNcStatus,
    addAssinaturaEntidade,
    removeAssinaturaEntidade,
    pushToast,
  } = useFiscalStore();
  const [tab, setTab] = useState<'NOTIFICACAO' | 'PLANO' | 'EVIDENCIAS' | 'HISTORICO'>('NOTIFICACAO');
  const [gerandoPdf, setGerandoPdf] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [editTitulo, setEditTitulo] = useState('');
  const [editDescricao, setEditDescricao] = useState('');
  const [editOrigem, setEditOrigem] = useState<OrigemNC>('VISTORIA');
  const [editGravidade, setEditGravidade] = useState<GravidadeNC>('MEDIA');
  const [editDataLimite, setEditDataLimite] = useState('');
  const [editReincidente, setEditReincidente] = useState(false);

  const nc = db.naoConformidades.find((n) => n.id === id);
  const contrato = nc ? db.contratos.find((c) => c.id === nc.contratoId) : undefined;

  if (!nc || !contrato) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
        <p className="text-sm font-semibold text-slate-900">Não conformidade não encontrada.</p>
        <button
          type="button"
          onClick={() => navigate('/inconformidades')}
          className="mt-4 px-4 py-2 text-xs font-medium text-white bg-[#004A8F] rounded-md"
        >
          Voltar para Inconformidades
        </button>
      </div>
    );
  }

  const docsContrato = db.documentos.filter((d) => d.contratoId === contrato.id);
  const textoNotificacaoAutomatico = montarTextoNotificacaoCompleta(nc, contrato, docsContrato);
  const prazo = prazoNcStatus(nc);

  const openEditModal = () => {
    setEditTitulo(nc.titulo);
    setEditDescricao(nc.descricao);
    setEditOrigem(nc.origem);
    setEditGravidade(nc.gravidade);
    setEditDataLimite(nc.dataLimite);
    setEditReincidente(nc.reincidente);
    setEditOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTitulo.trim() || !editDescricao.trim()) return;
    await updateNaoConformidade(nc.id, {
      titulo: editTitulo.trim(),
      descricao: editDescricao.trim(),
      origem: editOrigem,
      gravidade: editGravidade,
      dataLimite: editDataLimite,
      reincidente: editReincidente,
      textoNotificacao: textoNotificacaoAutomatico,
    });
    setEditOpen(false);
  };

  const avancar = async (status: StatusNC, msg: string) => {
    await updateNcStatus(nc.id, status, msg);
  };

  const copiarTextoNotificacao = async () => {
    try {
      await navigator.clipboard.writeText(textoNotificacaoAutomatico);
      pushToast('success', 'Texto completo da notificação copiado.');
    } catch {
      pushToast('info', 'Selecione o texto da notificação para copiar.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={() => navigate('/inconformidades')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 mb-2 no-print"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Não Conformidades</span>
          </button>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-slate-900 font-mono">{nc.codigo}</h1>
            <StatusTag
              label={nc.gravidade}
              tone={
                nc.gravidade === 'CRITICA' || nc.gravidade === 'ALTA'
                  ? 'error'
                  : nc.gravidade === 'MEDIA'
                  ? 'warning'
                  : 'neutral'
              }
            />
            <StatusTag label={prazo.label} tone={prazo.tone} />
            <StatusTag
              label={nc.status.replace('_', ' ')}
              tone={nc.status === 'ENCERRADA' ? 'success' : 'info'}
            />
          </div>
          <p className="text-base font-medium text-slate-800 mt-1">{nc.titulo}</p>
          <div className="text-xs text-slate-500 mt-0.5">
            Contrato {contrato.numero} · {contrato.contratada} · Aberta em{' '}
            {formatDateBR(nc.dataRegistro)} · Limite {formatDateBR(nc.dataLimite)}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print">
          <button
            type="button"
            onClick={openEditModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Edit className="w-3.5 h-3.5" />
            <span>Editar NC</span>
          </button>
          <button
            type="button"
            onClick={() => setDeleteOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-white border border-red-300 rounded-md hover:bg-red-50 whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Excluir</span>
          </button>
          <button
            type="button"
            disabled={gerandoPdf}
            onClick={async () => {
              setGerandoPdf(true);
              try {
                const ncComTexto: NaoConformidade = {
                  ...nc,
                  textoNotificacao: textoNotificacaoAutomatico,
                };
                await gerarPdfNotificacaoNC({
                  nc: ncComTexto,
                  contrato,
                  config: db.configuracoes,
                });
                pushToast('success', 'Notificação exportada em PDF e salva no dispositivo.');
              } finally {
                setGerandoPdf(false);
              }
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <FileDown className="w-4 h-4" />
            <span>{gerandoPdf ? 'Gerando...' : 'Baixar Notificação (PDF)'}</span>
          </button>
        </div>
      </div>

      {/* Workflow buttons */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="text-xs font-medium text-slate-600">
          Fluxo: ABERTA → EM TRATAMENTO → CORRIGIDA → VALIDADA → ENCERRADA
        </div>
        <div className="flex flex-wrap gap-2">
          {nc.status === 'ABERTA' && (
            <button
              type="button"
              onClick={() =>
                avancar('EM_TRATAMENTO', 'Notificação formal emitida à contratada.')
              }
              className="px-3 py-1.5 text-xs font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970]"
            >
              Emitir Notificação (Em Tratamento)
            </button>
          )}
          {(nc.status === 'ABERTA' || nc.status === 'EM_TRATAMENTO') && (
            <button
              type="button"
              onClick={() =>
                avancar('CORRIGIDA', 'Contratada informou conclusão da correção em campo.')
              }
              className="px-3 py-1.5 text-xs font-medium text-white bg-[#00897B] rounded-md hover:bg-[#007367]"
            >
              Informar Correção
            </button>
          )}
          {nc.status === 'CORRIGIDA' && (
            <button
              type="button"
              onClick={() =>
                avancar('VALIDADA', 'Fiscal vistoriou e validou a correção executada.')
              }
              className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800"
            >
              Validar Correção
            </button>
          )}
          {(nc.status === 'VALIDADA' || nc.status === 'CORRIGIDA') && (
            <button
              type="button"
              onClick={() => avancar('ENCERRADA', 'Não conformidade encerrada formalmente.')}
              className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-800 rounded-md hover:bg-emerald-900"
            >
              Encerrar NC
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-slate-200 overflow-x-auto no-print">
        <div className="flex items-center gap-1 min-w-max">
          {[
            { key: 'NOTIFICACAO' as const, label: 'Notificação Formal' },
            { key: 'PLANO' as const, label: 'Plano de Ação (5W2H)' },
            { key: 'EVIDENCIAS' as const, label: `Evidências (${nc.evidencias.length})` },
            { key: 'HISTORICO' as const, label: `Histórico (${nc.historico.length})` },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                tab === t.key
                  ? 'border-[#004A8F] text-[#004A8F]'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'NOTIFICACAO' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <div className="text-xs font-mono font-semibold text-[#004A8F]">
                  NOTIFICAÇÃO DE NÃO CONFORMIDADE · {nc.codigo}
                </div>
                <h2 className="text-lg font-bold text-slate-900 mt-1">{nc.titulo}</h2>
              </div>
              <button
                type="button"
                onClick={() => void copiarTextoNotificacao()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#004A8F] bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copiar Texto</span>
              </button>
            </div>

            <pre className="whitespace-pre-wrap font-sans text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-md p-4 leading-relaxed">
              {textoNotificacaoAutomatico}
            </pre>

            <div className="pt-4 border-t border-slate-200 text-xs text-slate-600">
              <div className="font-semibold text-slate-900">{contrato.fiscal}</div>
              <div>Fiscal do Contrato · {db.configuracoes.creaFiscal}</div>
            </div>
          </div>

          <AssinaturasPanel
            titulo="Campos de Assinatura Física da Notificação"
            documentoRef={`NC-${nc.codigo}`}
            assinaturas={nc.assinaturas ?? []}
            presets={[
              {
                label: 'Fiscal',
                nome: contrato.fiscal,
                cargo: 'Fiscal do Contrato',
                registro: db.configuracoes.creaFiscal,
              },
              {
                label: 'Contratada (Ciência)',
                nome: contrato.contratada,
                cargo: 'Representante da Contratada',
                registro: contrato.cnpj,
              },
            ]}
            onAdd={(sig) => addAssinaturaEntidade('NC', nc.id, sig)}
            onRemove={(sigId) => removeAssinaturaEntidade('NC', nc.id, sigId)}
          />
        </div>
      )}

      {tab === 'PLANO' && <PlanoAcaoSection nc={nc} />}
      {tab === 'EVIDENCIAS' && <EvidenciasSection nc={nc} />}
      {tab === 'HISTORICO' && <HistoricoSection nc={nc} />}

      {editOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 no-print"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveEdit}
            className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 shadow-lg space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                Editar Não Conformidade ({nc.codigo})
              </h3>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Título *</label>
                <input
                  required
                  value={editTitulo}
                  onChange={(e) => setEditTitulo(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Origem</label>
                  <select
                    value={editOrigem}
                    onChange={(e) => setEditOrigem(e.target.value as OrigemNC)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                  >
                    {(['RDO', 'MEDICAO', 'AUDITORIA', 'VISTORIA', 'SEGURANCA', 'AMBIENTAL', 'DENUNCIA'] as const).map(
                      (o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      )
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Gravidade</label>
                  <select
                    value={editGravidade}
                    onChange={(e) => setEditGravidade(e.target.value as GravidadeNC)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                  >
                    {(['BAIXA', 'MEDIA', 'ALTA', 'CRITICA'] as const).map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Data Limite</label>
                  <input
                    required
                    type="date"
                    value={editDataLimite}
                    onChange={(e) => setEditDataLimite(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Descrição *</label>
                <textarea
                  required
                  rows={3}
                  value={editDescricao}
                  onChange={(e) => setEditDescricao(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editReincidente}
                  onChange={(e) => setEditReincidente(e.target.checked)}
                />
                <span>Ocorrência reincidente</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970]"
              >
                Salvar Alterações
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={deleteOpen}
        destructive
        title="Excluir Não Conformidade"
        description={`Deseja excluir permanentemente a Não Conformidade "${nc.codigo} — ${nc.titulo}" e suas evidências anexadas?`}
        confirmLabel="Excluir NC"
        onCancel={() => setDeleteOpen(false)}
        onConfirm={async () => {
          setDeleteOpen(false);
          await deleteNaoConformidade(nc.id);
          navigate('/inconformidades');
        }}
      />
    </div>
  );
}
