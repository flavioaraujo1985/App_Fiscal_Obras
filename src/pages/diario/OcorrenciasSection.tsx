import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  FileText,
  Plus,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ConfirmDialog from '../../components/ConfirmDialog';
import StatusTag from '../../components/StatusTag';
import { useFiscalStore } from '../../store/useFiscalStore';
import type {
  Contrato,
  DiarioObra,
  Documento,
  GravidadeNC,
  OcorrenciaRdo,
  TipoDocumento,
} from '../../types';
import { formatDateBR } from '../../utils/engineering';

const TIPOS_DOC_CONTRATUAIS: TipoDocumento[] = [
  'CONTRATO',
  'TERMO_REFERENCIA',
  'ORDEM_SERVICO',
  'ADITIVO',
  'APOSTILAMENTO',
];

function pareceTextoLegivel(trecho: string): boolean {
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
    .filter((p) => pareceTextoLegivel(p));

  const encontrados = partes.filter((parte) => {
    const baixa = parte.toLowerCase();
    return termos.some((termo) => baixa.includes(termo));
  });

  return Array.from(new Set(encontrados)).slice(0, 3);
}

function descreverClausulasExpressasRdo(ocorrencia: OcorrenciaRdo): string[] {
  const contexto = `${ocorrencia.tipo} ${ocorrencia.criticidade} ${ocorrencia.descricao}`.toLowerCase();
  const envolveSegurancaOuEpi =
    ocorrencia.tipo === 'SEGURANCA' ||
    /epi|seguran[cç]a|nr-|risco|acidente|prote[cç][aã]o|capacete|bota|luva|cinto/i.test(contexto);

  const clausulas: string[] = [
    '• Cláusula de Obrigações da Contratada e Conformidade da Execução: estabelece o dever da contratada de executar os serviços estritamente conforme as especificações técnicas, normas vigentes, boas práticas de engenharia e determinações da Fiscalização, corrigindo prontamente qualquer falha apontada.',
  ];

  if (envolveSegurancaOuEpi) {
    clausulas.push(
      '• Cláusula de Segurança do Trabalho, Saúde Ocupacional e Uso de EPIs: determina que a contratada forneça gratuitamente, exija o uso adequado e fiscalize a utilização de Equipamentos de Proteção Individual (EPIs) e medidas de segurança em todas as frentes de serviço, prevenindo acidentes e riscos ocupacionais.'
    );
  }

  clausulas.push(
    '• Cláusula de Prazos, Correção de Falhas e Responsabilidades: prevê a obrigação de cumprir os prazos estabelecidos para saneamento de irregularidades e apresentação de manifestação/evidências, respondendo a contratada pelos danos ou prejuízos decorrentes de falhas na execução.',
    '• Cláusula de Sanções Administrativas e Penalidades: dispõe sobre as penalidades cabíveis em caso de inexecução, atraso, descumprimento de determinações da Fiscalização ou reincidência, abrangendo advertência, multa, glosa de serviços irregulares ou não executados, retenção/bloqueio de medição ou pagamento e demais sanções legais e contratuais.'
  );

  return clausulas;
}

function montarTextoNotificacaoRdo(
  ocorrencia: OcorrenciaRdo,
  diario: DiarioObra,
  contrato: Contrato | undefined,
  documentosContrato: Documento[]
): string {
  const docsRelevantes = documentosContrato.filter((d) =>
    TIPOS_DOC_CONTRATUAIS.includes(d.tipo)
  );

  const palavrasChave = `${ocorrencia.tipo} ${ocorrencia.criticidade} ${ocorrencia.descricao}`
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

  const linhasClausulas: string[] = descreverClausulasExpressasRdo(ocorrencia);
  const linhasPrazoExtra: string[] = [];
  const linhasConsequenciaExtra: string[] = [];

  for (const doc of docsRelevantes) {
    const listaClausulas = (doc.clausulas ?? []).filter(pareceTextoLegivel);
    const textoBase = pareceTextoLegivel(doc.textoExtraido ?? '') ? doc.textoExtraido ?? '' : '';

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
        `• Referência documental [${doc.tipo} — ${doc.nome}]: documento integrante do ajuste (aplicando-se as disposições expressas acima).`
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
    'Prazo de até 5 (cinco) dias úteis — ou o prazo específico previsto no Contrato e no Termo de Referência — para correção da falha e apresentação de justificativa/comprovação à Fiscalização.',
    ...Array.from(new Set(linhasPrazoExtra)).slice(0, 3),
  ].join('\n');

  const blocoConsequencias = [
    'O não atendimento no prazo estipulado ou a reincidência sujeitará a contratada às penalidades previstas no Contrato, no Termo de Referência e na legislação aplicável (como advertência, multa contratual, glosa de serviços não executados ou irregulares, retenção/apuração de responsabilidades e demais sanções cabíveis).',
    ...Array.from(new Set(linhasConsequenciaExtra)).slice(0, 3),
  ].join('\n');

  return [
    `NOTIFICAÇÃO À CONTRATADA — RDO ${diario.data}`,
    `Contrato: ${contrato?.numero ?? 'N/I'}`,
    `Contratada: ${contrato?.contratada ?? 'N/I'}`,
    `Natureza da ocorrência: ${ocorrencia.tipo} | Criticidade: ${ocorrencia.criticidade}`,
    '',
    '1. FATO CONSTATADO EM CAMPO:',
    ocorrencia.descricao,
    '',
    '2. CLÁUSULAS DO CONTRATO E DO TERMO DE REFERÊNCIA CITADAS:',
    blocoClausulas,
    '',
    '3. PRAZO PARA PROVIDÊNCIAS E MANIFESTAÇÃO:',
    blocoPrazo,
    '',
    '4. CONSEQUÊNCIAS E SANÇÕES CABÍVEIS:',
    blocoConsequencias,
  ].join('\n');
}

function gerarProximoCodigoNcLocal(ncs: Array<{ codigo: string }>): string {
  const ano = new Date().getFullYear();
  const prefixo = `NC-${ano}-`;
  let maiorSeq = 0;

  for (const item of ncs ?? []) {
    if (item?.codigo?.startsWith(prefixo)) {
      const num = Number.parseInt(item.codigo.slice(prefixo.length), 10);
      if (!Number.isNaN(num) && num > maiorSeq) {
        maiorSeq = num;
      }
    }
  }

  return `${prefixo}${String(maiorSeq + 1).padStart(4, '0')}`;
}

function mapGravidade(criticidade: OcorrenciaRdo['criticidade']): GravidadeNC {
  if (criticidade === 'CRITICA') return 'CRITICA';
  if (criticidade === 'ALTA') return 'ALTA';
  if (criticidade === 'MEDIA') return 'MEDIA';
  return 'BAIXA';
}

function exigeNotificacaoAutomatica(criticidade: OcorrenciaRdo['criticidade']): boolean {
  return criticidade === 'ALTA' || criticidade === 'CRITICA';
}

export default function OcorrenciasSection(props: {
  diario?: DiarioObra;
  rdo?: DiarioObra;
  contrato?: Contrato;
  locked?: boolean;
  readOnly?: boolean;
}) {
  const { db, updateDiario, addNaoConformidade, pushToast } = useFiscalStore();
  const navigate = useNavigate();

  const diarioAtual = props.diario ?? props.rdo;
  const locked = Boolean(props.locked ?? props.readOnly);

  const [tipo, setTipo] = useState<OcorrenciaRdo['tipo']>('SEGURANCA');
  const [criticidade, setCriticidade] = useState<OcorrenciaRdo['criticidade']>('ALTA');
  const [descricao, setDescricao] = useState('');

  const [editandoOc, setEditandoOc] = useState<OcorrenciaRdo | null>(null);
  const [editTipo, setEditTipo] = useState<OcorrenciaRdo['tipo']>('SEGURANCA');
  const [editCriticidade, setEditCriticidade] = useState<OcorrenciaRdo['criticidade']>('ALTA');
  const [editDescricao, setEditDescricao] = useState('');

  const [notificacaoModal, setNotificacaoModal] = useState<{
    ocorrencia: OcorrenciaRdo;
    texto: string;
  } | null>(null);
  const [ocorrenciaParaExcluir, setOcorrenciaParaExcluir] = useState<OcorrenciaRdo | null>(null);

  if (!diarioAtual) {
    return null;
  }

  const contratoAtual =
    props.contrato ??
    (db.contratos ?? []).find((c) => c.id === diarioAtual.contratoId);

  const docsContrato = contratoAtual
    ? (db.documentos ?? []).filter((d) => d.contratoId === contratoAtual.id)
    : [];

  const ocorrenciasLista = diarioAtual.ocorrencias ?? [];

  const abrirEdicao = (oc: OcorrenciaRdo) => {
    setEditandoOc(oc);
    setEditTipo(oc.tipo);
    setEditCriticidade(oc.criticidade);
    setEditDescricao(oc.descricao);
  };

  const handleSalvarEdicao = async (e: React.FormEvent) => {
    e.preventDefault();
    if (locked || !editandoOc || !editDescricao.trim()) return;

    const atualizadaItem: OcorrenciaRdo = {
      ...editandoOc,
      tipo: editTipo,
      criticidade: editCriticidade,
      descricao: editDescricao.trim(),
    };

    const novaLista = ocorrenciasLista.map((item) =>
      item.id === editandoOc.id ? atualizadaItem : item
    );

    await updateDiario(diarioAtual.id, {
      ocorrencias: novaLista,
    });

    setEditandoOc(null);
    pushToast('success', 'Ocorrência atualizada no RDO.');
  };

  const criarNotificacaoENcParaOcorrencia = async (
    oc: OcorrenciaRdo,
    listaBase: OcorrenciaRdo[]
  ) => {
    const textoNotificacao = montarTextoNotificacaoRdo(
      oc,
      diarioAtual,
      contratoAtual,
      docsContrato
    );

    let ncIdVinculada = oc.ncId;
    if (!oc.gerouNc) {
      const dataLimite = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);
      const criada = await addNaoConformidade({
        codigo: gerarProximoCodigoNcLocal(db.naoConformidades ?? []),
        contratoId: diarioAtual.contratoId,
        titulo: `${oc.tipo} — ${oc.descricao.slice(0, 80)}`,
        origem: 'RDO',
        gravidade: mapGravidade(oc.criticidade),
        status: 'ABERTA',
        dataRegistro: diarioAtual.data,
        dataLimite,
        descricao: oc.descricao,
        textoNotificacao,
        reincidente: false,
        evidencias: [],
        historico: [
          {
            id: `h-${Date.now()}`,
            data: diarioAtual.data,
            usuario: db.configuracoes?.fiscalPadrao ?? 'Fiscal',
            descricao: `NC gerada automaticamente por ocorrência ${oc.criticidade} no RDO de ${formatDateBR(diarioAtual.data)}.`,
          },
        ],
      });
      ncIdVinculada = criada.id;

      await updateDiario(diarioAtual.id, {
        ocorrencias: listaBase.map((item) =>
          item.id === oc.id ? { ...item, gerouNc: true, ncId: criada.id } : item
        ),
      });
    }

    setNotificacaoModal({
      ocorrencia: { ...oc, gerouNc: true, ncId: ncIdVinculada },
      texto: textoNotificacao,
    });
  };

  const handleAddOcorrencia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (locked || !descricao.trim()) return;

    const automatica = exigeNotificacaoAutomatica(criticidade);
    const nova: OcorrenciaRdo = {
      id: `oc-${Date.now()}`,
      tipo,
      criticidade,
      descricao: descricao.trim(),
      gerouNc: false,
    };

    const atualizada = [...ocorrenciasLista, nova];
    await updateDiario(diarioAtual.id, {
      ocorrencias: atualizada,
    });
    setDescricao('');

    if (automatica) {
      await criarNotificacaoENcParaOcorrencia(nova, atualizada);
      pushToast(
        'success',
        `Ocorrência ${criticidade} registrada: notificação e NC geradas automaticamente.`
      );
    } else {
      pushToast('success', 'Ocorrência registrada no RDO.');
    }
  };

  const handleRemoverOcorrencia = async (ocId: string) => {
    if (locked) return;
    await updateDiario(diarioAtual.id, {
      ocorrencias: ocorrenciasLista.filter((o) => o.id !== ocId),
    });
    setOcorrenciaParaExcluir(null);
    pushToast('info', 'Ocorrência removida do RDO.');
  };

  const handleGerarNotificacaoENc = async (oc: OcorrenciaRdo) => {
    await criarNotificacaoENcParaOcorrencia(oc, ocorrenciasLista);
  };

  return (
    <div className="space-y-4">
      {!locked && (
        <form
          onSubmit={handleAddOcorrencia}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Tipo</label>
              <select
                value={tipo}
                onChange={(e) => setTipo(e.target.value as OcorrenciaRdo['tipo'])}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
              >
                <option value="SEGURANCA">SEGURANCA</option>
                <option value="CHUVA">CHUVA</option>
                <option value="FALTA_MATERIAL">FALTA_MATERIAL</option>
                <option value="EQUIPAMENTO">EQUIPAMENTO</option>
                <option value="INTERFERENCIA">INTERFERENCIA</option>
                <option value="OUTROS">OUTROS</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Criticidade</label>
              <select
                value={criticidade}
                onChange={(e) =>
                  setCriticidade(e.target.value as OcorrenciaRdo['criticidade'])
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
              >
                <option value="BAIXA">BAIXA</option>
                <option value="MEDIA">MEDIA</option>
                <option value="ALTA">ALTA</option>
                <option value="CRITICA">CRITICA</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Descrição da Ocorrência
              </label>
              <input
                required
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
                placeholder="Ex: Empregados sem EPI na frente de serviço..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-500">
              {exigeNotificacaoAutomatica(criticidade)
                ? 'Criticidade ALTA/CRITICA: gera notificação e NC automaticamente ao registrar.'
                : 'Criticidade BAIXA/MEDIA: registra no RDO e permite gerar notificação quando necessário.'}
            </span>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Registrar Ocorrência</span>
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
        {ocorrenciasLista.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhuma ocorrência registrada neste RDO.
          </div>
        ) : (
          ocorrenciasLista.map((oc) => (
            <div
              key={oc.id}
              className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span className="text-xs font-semibold text-slate-700">{oc.tipo}</span>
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
                  {oc.gerouNc && <StatusTag label="NC GERADA" tone="info" />}
                </div>
                <p className="text-sm text-slate-800">{oc.descricao}</p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleGerarNotificacaoENc(oc)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970]"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>{oc.gerouNc ? 'Ver Notificação / NC' : 'Notificar e Gerar NC'}</span>
                </button>
                {!locked && (
                  <>
                    <button
                      type="button"
                      onClick={() => abrirEdicao(oc)}
                      className="p-1.5 text-slate-400 hover:text-[#004A8F] rounded"
                      aria-label="Editar ocorrência"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setOcorrenciaParaExcluir(oc)}
                      className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                      aria-label="Excluir ocorrência"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {editandoOc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSalvarEdicao}
            className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 shadow-lg space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">Editar Ocorrência do RDO</h3>
              <button
                type="button"
                onClick={() => setEditandoOc(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Tipo</label>
                <select
                  value={editTipo}
                  onChange={(e) => setEditTipo(e.target.value as OcorrenciaRdo['tipo'])}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                >
                  <option value="SEGURANCA">SEGURANCA</option>
                  <option value="CHUVA">CHUVA</option>
                  <option value="FALTA_MATERIAL">FALTA_MATERIAL</option>
                  <option value="EQUIPAMENTO">EQUIPAMENTO</option>
                  <option value="INTERFERENCIA">INTERFERENCIA</option>
                  <option value="OUTROS">OUTROS</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Criticidade
                </label>
                <select
                  value={editCriticidade}
                  onChange={(e) =>
                    setEditCriticidade(e.target.value as OcorrenciaRdo['criticidade'])
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                >
                  <option value="BAIXA">BAIXA</option>
                  <option value="MEDIA">MEDIA</option>
                  <option value="ALTA">ALTA</option>
                  <option value="CRITICA">CRITICA</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Descrição da Ocorrência *
              </label>
              <textarea
                required
                rows={3}
                value={editDescricao}
                onChange={(e) => setEditDescricao(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setEditandoOc(null)}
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

      {notificacaoModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full p-6 shadow-lg space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#004A8F]" />
                <h3 className="text-base font-semibold text-slate-900">
                  Notificação Gerada — RDO {formatDateBR(diarioAtual.data)}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setNotificacaoModal(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <pre className="whitespace-pre-wrap font-sans text-xs sm:text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-md p-4 leading-relaxed">
              {notificacaoModal.texto}
            </pre>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
              <div className="inline-flex items-center gap-1.5 text-xs text-emerald-700 font-medium">
                <CheckCircle2 className="w-4 h-4" />
                <span>Não conformidade vinculada ao contrato.</span>
              </div>
              <div className="flex items-center gap-2">
                {notificacaoModal.ocorrencia.ncId && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = notificacaoModal.ocorrencia.ncId;
                      setNotificacaoModal(null);
                      navigate(`/inconformidades/${targetId}`);
                    }}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-[#00897B] rounded-md hover:bg-[#007367]"
                  >
                    Abrir NC para PDF
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setNotificacaoModal(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(ocorrenciaParaExcluir)}
        destructive
        title="Excluir Ocorrência"
        description="Deseja remover esta ocorrência do registro do RDO?"
        confirmLabel="Excluir"
        onCancel={() => setOcorrenciaParaExcluir(null)}
        onConfirm={async () => {
          if (ocorrenciaParaExcluir) {
            await handleRemoverOcorrencia(ocorrenciaParaExcluir.id);
          }
        }}
      />
    </div>
  );
}
