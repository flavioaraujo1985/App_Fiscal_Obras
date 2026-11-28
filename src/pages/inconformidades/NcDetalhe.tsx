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
  if (limpo.length < 15) return false;
  const simbolos = limpo.replace(/[A-Za-zÀ-ÿ0-9\s.,;:/()-ºª°§–—%-]/g, '').length;
  if (simbolos > 2) return false;
  const palavras = limpo.match(/[A-Za-zÀ-ÿ]{3,}/g) ?? [];
  return palavras.length >= 3;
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

  const linhasClausulas: string[] = [];
  const linhasPrazoExtra: string[] = [];
  const linhasConsequenciaExtra: string[] = [];

  for (const doc of docsRelevantes) {
    const listaClausulas = (doc.clausulas ?? []).filter(trechoLegivel);
    const textoBase = trechoLegivel(doc.textoExtraido ?? '') ? doc.textoExtraido ?? '' : '';

    const casadas = listaClausulas.filter((cl) => {
      const baixa = cl.toLowerCase();
      return palavrasChave.some((palavra) => baixa.includes(palavra));
    });

    const selecionadas = casadas.length > 0 ? casadas.slice(0, 3) : listaClausulas.slice(0, 3);

    if (selecionadas.length > 0) {
      linhasClausulas.push(`• [${doc.tipo} — ${doc.nome}]: ${selecionadas.join(' ; ')}`);
    } else {
      linhasClausulas.push(
        `• [${doc.tipo} — ${doc.nome}]: Cláusulas aplicáveis a obrigações da contratada, prazos e sanções constantes no documento anexado.`
      );
    }

    for (const p of extrairTrechosPorTermos(textoBase, termosPrazo)) {
      linhasPrazoExtra.push(`• [${doc.tipo} — ${doc.nome}]: ${p}`);
    }

    for (const c of extrairTrechosPorTermos(textoBase, termosConsequencia)) {
      linhasConsequenciaExtra.push(`• [${doc.tipo} — ${doc.nome}]: ${c}`);
    }
  }

  const blocoClausulas =
    linhasClausulas.length > 0
      ? linhasClausulas.join('\n')
      : '• Cláusulas do Contrato e do Termo de Referência referentes às obrigações da contratada e à conformidade da execução.';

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
              label
