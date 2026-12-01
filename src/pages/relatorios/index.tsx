import { Download, FileDown, Mail } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import AssinaturasPanel from '../../components/AssinaturasPanel';
import StatCard from '../../components/StatCard';
import {
  type FotoPdfItem,
  gerarPdfAvaliacaoDesempenho,
  gerarPdfFichaContrato,
  gerarPdfGefispag,
  gerarPdfNotificacaoNC,
  gerarPdfRdo,
  gerarPdfRelatorioCompiladoMedicao,
  gerarPdfRelatorioExecutivo,
  gerarPdfRelatorioFotografico,
  gerarPdfTermoRecebimento,
} from '../../services/pdfGenerator';
import {
  type UsuarioContratoEmail,
  enviarRelatorioCompiladoPorEmail,
  obterEmailsFiscaisEGestor,
} from '../../services/relatorioEmailService';
import { listarPerfisUsuario, listarVinculosContrato } from '../../services/usuariosStorage';
import { useFiscalStore } from '../../store/useFiscalStore';
import type { AvaliacaoDesempenho } from '../../types';
import {
  calcularSaldoContrato,
  calcularScoreContratada,
  formatCurrencyBR,
  formatDateBR,
} from '../../utils/engineering';

interface AvaliacaoComContexto extends AvaliacaoDesempenho {
  id: string;
  contratoId: string;
  medicaoNumero?: number;
  competencia?: string;
}

export default function RelatoriosPage() {
  const { db, selectedContratoId, addAssinaturaEntidade, removeAssinaturaEntidade, pushToast } =
    useFiscalStore();
  const [gerando, setGerando] = useState<string | null>(null);
  const [medicaoSelecionadaId, setMedicaoSelecionadaId] = useState<string>('');

  const [rdoSelecionadoId, setRdoSelecionadoId] = useState<string>('');
  const [ncSelecionadaId, setNcSelecionadaId] = useState<string>('');
  const [gefispagSelecionadoId, setGefispagSelecionadoId] = useState<string>('');
  const [termoSelecionadoId, setTermoSelecionadoId] = useState<string>('');
  const [fichaContratoId, setFichaContratoId] = useState<string>('');
  const [avaliacaoSelecionadaId, setAvaliacaoSelecionadaId] = useState<string>('');

  const contratos = db.contratos.filter(
    (c) => selectedContratoId === 'ALL' || c.id === selectedContratoId
  );
  const ctrIds = useMemo(() => new Set(contratos.map((c) => c.id)), [contratos]);

  const ncs = db.naoConformidades.filter(
    (nc) => selectedContratoId === 'ALL' || nc.contratoId === selectedContratoId
  );

  const diariosDisponiveis = useMemo(
    () => (db.diarios ?? []).filter((d) => ctrIds.has(d.contratoId)),
    [db.diarios, ctrIds]
  );

  const processosGefispag = useMemo(
    () => (db.processosGefispag ?? []).filter((p) => ctrIds.has(p.contratoId)),
    [db.processosGefispag, ctrIds]
  );

  const termosRecebimento = useMemo(
    () => (db.recebimentos ?? []).filter((t) => ctrIds.has(t.contratoId)),
    [db.recebimentos, ctrIds]
  );

  const medicoesDisponiveis = useMemo(
    () => db.medicoes.filter((m) => ctrIds.has(m.contratoId)),
    [db.medicoes, ctrIds]
  );

  const avaliacoesDisponiveis = useMemo<AvaliacaoComContexto[]>(() => {
    const lista: AvaliacaoComContexto[] = [];
    for (const m of medicoesDisponiveis) {
      if (m.avaliacaoDesempenho) {
        lista.push({
          ...m.avaliacaoDesempenho,
          id: `av-${m.id}`,
          contratoId: m.contratoId,
          medicaoId: m.avaliacaoDesempenho.medicaoId || m.id,
          medicaoNumero: m.numero,
          competencia: m.competencia,
        });
      }
    }
    return lista;
  }, [medicoesDisponiveis]);

  useEffect(() => {
    if (medicoesDisponiveis.length === 0) {
      setMedicaoSelecionadaId('');
      return;
    }
    if (!medicoesDisponiveis.some((m) => m.id === medicaoSelecionadaId)) {
      setMedicaoSelecionadaId(medicoesDisponiveis[0].id);
    }
  }, [medicoesDisponiveis, medicaoSelecionadaId]);

  useEffect(() => {
    if (diariosDisponiveis.length === 0) {
      setRdoSelecionadoId('');
    } else if (!diariosDisponiveis.some((d) => d.id === rdoSelecionadoId)) {
      setRdoSelecionadoId(diariosDisponiveis[0].id);
    }
  }, [diariosDisponiveis, rdoSelecionadoId]);

  useEffect(() => {
    if (ncs.length === 0) {
      setNcSelecionadaId('');
    } else if (!ncs.some((n) => n.id === ncSelecionadaId)) {
      setNcSelecionadaId(ncs[0].id);
    }
  }, [ncs, ncSelecionadaId]);

  useEffect(() => {
    if (processosGefispag.length === 0) {
      setGefispagSelecionadoId('');
    } else if (!processosGefispag.some((p) => p.id === gefispagSelecionadoId)) {
      setGefispagSelecionadoId(processosGefispag[0].id);
    }
  }, [processosGefispag, gefispagSelecionadoId]);

  useEffect(() => {
    if (termosRecebimento.length === 0) {
      setTermoSelecionadoId('');
    } else if (!termosRecebimento.some((t) => t.id === termoSelecionadoId)) {
      setTermoSelecionadoId(termosRecebimento[0].id);
    }
  }, [termosRecebimento, termoSelecionadoId]);

  useEffect(() => {
    if (contratos.length === 0) {
      setFichaContratoId('');
    } else if (!contratos.some((c) => c.id === fichaContratoId)) {
      setFichaContratoId(contratos[0].id);
    }
  }, [contratos, fichaContratoId]);

  useEffect(() => {
    if (avaliacoesDisponiveis.length === 0) {
      setAvaliacaoSelecionadaId('');
    } else if (!avaliacoesDisponiveis.some((a) => a.id === avaliacaoSelecionadaId)) {
      setAvaliacaoSelecionadaId(avaliacoesDisponiveis[0].id);
    }
  }, [avaliacoesDisponiveis, avaliacaoSelecionadaId]);

  const medicaoAtiva = useMemo(
    () =>
      medicoesDisponiveis.find((m) => m.id === medicaoSelecionadaId) ??
      medicoesDisponiveis[0] ??
      null,
    [medicoesDisponiveis, medicaoSelecionadaId]
  );

  const contratoDaMedicao = useMemo(() => {
    if (!medicaoAtiva) return null;
    return db.contratos.find((c) => c.id === medicaoAtiva.contratoId) ?? null;
  }, [db.contratos, medicaoAtiva]);

  const abertas = ncs.filter((n) => n.status === 'ABERTA').length;
  const emTratamento = ncs.filter((n) => n.status === 'EM_TRATAMENTO').length;
  const encerradas = ncs.filter((n) => n.status === 'ENCERRADA').length;
  const criticas = ncs.filter((n) => n.gravidade === 'CRITICA' && n.status !== 'ENCERRADA').length;
  const score = calcularScoreContratada(ncs);

  const exportarPdf = async (tipo: 'CONSOLIDADO' | 'MEDICOES' | 'NCS' | 'AUDITORIA') => {
    setGerando(tipo);
    try {
      await gerarPdfRelatorioExecutivo({ db, contratos, ncs, tipo });
      pushToast('success', 'Relatório PDF gerado e salvo no dispositivo.');
    } finally {
      setGerando(null);
    }
  };

  const exportarPdfFotografico = async () => {
    setGerando('FOTOGRAFICO');
    try {
      const getCtrNum = (id: string) => db.contratos.find((c) => c.id === id)?.numero ?? id;
      const fotos: FotoPdfItem[] = [];
      for (const m of db.medicoes) {
        if (!ctrIds.has(m.contratoId)) continue;
        for (const f of m.fotos) {
          fotos.push({
            id: f.id,
            url: f.url,
            categoria: f.categoria,
            descricao: f.observacao,
            dataHora: f.dataHora,
            latitude: f.latitude,
            longitude: f.longitude,
            origem: `Medição nº ${m.numero} (${m.competencia})`,
            contratoNumero: getCtrNum(f.contratoId),
          });
        }
      }
      for (const d of db.diarios) {
        if (!ctrIds.has(d.contratoId)) continue;
        for (const f of d.fotos) {
          fotos.push({
            id: f.id,
            url: f.url,
            categoria: f.categoria,
            descricao: f.descricao,
            dataHora: f.dataHora,
            latitude: f.latitude,
            longitude: f.longitude,
            origem: `RDO ${formatDateBR(d.data)}`,
            contratoNumero: getCtrNum(f.contratoId),
          });
        }
      }

      await gerarPdfRelatorioFotografico({
        titulo: 'RELATÓRIO FOTOGRÁFICO CONSOLIDADO DE OBRAS',
        subtitulo: `Fiscalização de Obras · ${contratos.length} contrato(s) incluído(s)`,
        config: db.configuracoes,
        resumoInfo: [
          ['Contratos Abrangidos', contratos.map((c) => c.numero).join(', ') || 'Nenhum'],
          ['Fiscal Responsável', `${db.configuracoes.fiscalPadrao} (${db.configuracoes.creaFiscal})`],
          ['Gestor Responsável', db.configuracoes.gestorPadrao],
        ],
        fotos,
        assinaturas: db.assinaturasRelatorios ?? [],
        fileName: `relatorio-fotografico-geral-${new Date().toISOString().slice(0, 10)}.pdf`,
      });
      pushToast('success', 'Relatório Fotográfico em PDF gerado e salvo no dispositivo.');
    } finally {
      setGerando(null);
    }
  };

  const gerarEEnviarCompiladoMedicao = async () => {
    if (!contratoDaMedicao || !medicaoAtiva) {
      pushToast('error', 'Selecione uma medição válida para gerar o relatório compilado.');
      return;
    }

    setGerando('COMPILADO_MEDICAO');
    try {
      const dbExtra = db as typeof db & {
        usuariosContrato?: UsuarioContratoEmail[];
      };

      const perfisStorage = listarPerfisUsuario().filter((p) => p.ativo !== false);
      const vinculosStorage = listarVinculosContrato().filter(
        (v) => v.ativo !== false && v.contratoId === contratoDaMedicao.id
      );

      const usuariosVinculados: UsuarioContratoEmail[] =
        vinculosStorage.length > 0
          ? vinculosStorage.map((v) => {
              const perfil = perfisStorage.find((p) => p.id === v.usuarioId);
              return {
                nome: perfil?.nomeCompleto,
                email: perfil?.email,
                emailSecundario: perfil?.emailSecundario,
                papel: v.papelContrato || perfil?.perfil,
                contratoId: v.contratoId,
              };
            })
          : perfisStorage.map((p) => ({
              nome: p.nomeCompleto,
              email: p.email,
              emailSecundario: p.emailSecundario,
              papel: p.perfil,
              contratoId: contratoDaMedicao.id,
            }));

      const destinatarios = obterEmailsFiscaisEGestor({
        contrato: contratoDaMedicao,
        config: db.configuracoes,
        usuariosContrato: [...(dbExtra.usuariosContrato ?? []), ...usuariosVinculados],
      });

      const medicaoCompleta = {
        ...medicaoAtiva,
        fotos: Array.isArray(medicaoAtiva.fotos) ? medicaoAtiva.fotos : [],
      };

      const gerado = await gerarPdfRelatorioCompiladoMedicao({
        db,
        contrato: contratoDaMedicao,
        medicao: medicaoCompleta,
        aditivos: db.aditivos,
        avaliacoes: avaliacoesDisponiveis,
        ncs: db.naoConformidades,
        diarios: db.diarios,
        processosGefispag: db.processosGefispag,
        recebimentos: db.recebimentos,
        destinatariosEmails: destinatarios,
      });

      const numStr = medicaoAtiva.numero.toString().padStart(2, '0');
      const envio = await enviarRelatorioCompiladoPorEmail({
        destinatarios,
        assunto: `Relatório Compilado - Medição Nº ${numStr} (${medicaoAtiva.competencia}) | Contrato ${contratoDaMedicao.numero}`,
        mensagem: [
          `Prezados(as),`,
          ``,
          `Segue o relatório compilado referente à Medição Nº ${numStr} (competência ${medicaoAtiva.competencia}) do Contrato ${contratoDaMedicao.numero} — ${contratoDaMedicao.contratada}.`,
          `O documento consolida dados da medição, itens, memória de cálculo, parecer técnico, avaliações, RDOs, NCs, GEFISPAG, termos de recebimento, histórico, auditoria, observações do contrato e registros fotográficos.`,
        ].join('\n'),
        fileName: gerado.fileName,
        pdfBase64: gerado.base64,
      });

      if (envio.enviadoViaApi) {
        pushToast(
          'success',
          `Relatório compilado gerado e enviado para: ${destinatarios.join(', ')}`
        );
      } else if (destinatarios.length > 0) {
        pushToast(
          'success',
          `PDF compilado salvo. Cliente de e-mail aberto para: ${destinatarios.join(', ')}`
        );
      } else {
        pushToast(
          'info',
          'PDF compilado salvo, mas não há e-mails cadastrados de fiscais ou gestor.'
        );
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Erro ao gerar ou enviar o relatório compilado.'
      );
    } finally {
      setGerando(null);
    }
  };

  const gerarPdfRdoSelecionado = async () => {
    const diario = diariosDisponiveis.find((d) => d.id === rdoSelecionadoId);
    if (!diario) {
      pushToast('error', 'Selecione um Diário de Obra (RDO) válido.');
      return;
    }
    const contrato = db.contratos.find((c) => c.id === diario.contratoId);
    if (!contrato) {
      pushToast('error', 'Contrato do RDO não encontrado.');
      return;
    }

    setGerando('RDO');
    try {
      await gerarPdfRdo({ diario, contrato, config: db.configuracoes });
      pushToast('success', 'PDF do Diário de Obra (RDO) gerado e salvo.');
    } finally {
      setGerando(null);
    }
  };

  const gerarPdfNcSelecionada = async () => {
    const nc = ncs.find((n) => n.id === ncSelecionadaId);
    if (!nc) {
      pushToast('error', 'Selecione uma Não Conformidade válida.');
      return;
    }
    const contrato = db.contratos.find((c) => c.id === nc.contratoId);
    if (!contrato) {
      pushToast('error', 'Contrato da Não Conformidade não encontrado.');
      return;
    }

    setGerando('NC_ITEM');
    try {
      await gerarPdfNotificacaoNC({ nc, contrato, config: db.configuracoes });
      pushToast('success', `PDF da Notificação ${nc.codigo} gerado e salvo.`);
    } finally {
      setGerando(null);
    }
  };

  const gerarPdfGefispagSelecionado = async () => {
    const processo = processosGefispag.find((p) => p.id === gefispagSelecionadoId);
    if (!processo) {
      pushToast('error', 'Selecione um processo GEFISPAG válido.');
      return;
    }
    const contrato = db.contratos.find((c) => c.id === processo.contratoId);
    if (!contrato) {
      pushToast('error', 'Contrato do processo GEFISPAG não encontrado.');
      return;
    }
    const medicao = db.medicoes.find((m) => m.id === processo.medicaoId);

    setGerando('GEFISPAG');
    try {
      await gerarPdfGefispag({ processo, contrato, medicao, config: db.configuracoes });
      pushToast('success', `PDF do processo ${processo.numeroProcesso} gerado e salvo.`);
    } finally {
      setGerando(null);
    }
  };

  const gerarPdfTermoSelecionado = async () => {
    const termo = termosRecebimento.find((t) => t.id === termoSelecionadoId);
    if (!termo) {
      pushToast('error', 'Selecione um Termo de Recebimento válido.');
      return;
    }
    const contrato = db.contratos.find((c) => c.id === termo.contratoId);
    if (!contrato) {
      pushToast('error', 'Contrato do Termo de Recebimento não encontrado.');
      return;
    }

    setGerando('TERMO');
    try {
      await gerarPdfTermoRecebimento({ termo, contrato, config: db.configuracoes });
      pushToast('success', `PDF do Termo ${termo.numero} gerado e salvo.`);
    } finally {
      setGerando(null);
    }
  };

  const gerarPdfFichaSelecionada = async () => {
    const contrato = contratos.find((c) => c.id === fichaContratoId) ?? contratos[0];
    if (!contrato) {
      pushToast('error', 'Selecione um contrato válido para gerar a ficha.');
      return;
    }

    setGerando('FICHA_CONTRATO');
    try {
      await gerarPdfFichaContrato({
        contrato,
        aditivos: db.aditivos.filter((a) => a.contratoId === contrato.id),
        garantias: (db.garantias ?? []).filter((g) => g.contratoId === contrato.id),
        medicoes: db.medicoes.filter((m) => m.contratoId === contrato.id),
        ncs: db.naoConformidades.filter((n) => n.contratoId === contrato.id),
        config: db.configuracoes,
      });
      pushToast('success', `Ficha do Contrato ${contrato.numero} gerada e salva.`);
    } finally {
      setGerando(null);
    }
  };

  const gerarPdfAvaliacaoSelecionada = async () => {
    const avaliacao = avaliacoesDisponiveis.find((a) => a.id === avaliacaoSelecionadaId);
    if (!avaliacao) {
      pushToast('error', 'Selecione uma Avaliação de Desempenho válida.');
      return;
    }
    const contrato = db.contratos.find((c) => c.id === avaliacao.contratoId);
    if (!contrato) {
      pushToast('error', 'Contrato da avaliação não encontrado.');
      return;
    }
    const medicao =
      db.medicoes.find((m) => m.id === avaliacao.medicaoId) ??
      db.medicoes.find((m) => m.contratoId === contrato.id) ??
      db.medicoes[0];
    if (!medicao) {
      pushToast('error', 'Nenhuma medição vinculada encontrada para gerar a avaliação.');
      return;
    }

    setGerando('AVALIACAO');
    try {
      await gerarPdfAvaliacaoDesempenho({
        avaliacao,
        medicao,
        contrato,
        aditivos: db.aditivos,
        config: db.configuracoes,
      });
      pushToast('success', 'PDF da Avaliação de Desempenho gerado e salvo.');
    } finally {
      setGerando(null);
    }
  };

  const exportarCsvContratos = () => {
    const header = [
      'Numero',
      'Processo',
      'Contratada',
      'Status',
      'ValorInicial',
      'ValorAtual',
      'Executado',
      'Saldo',
      'Inicio',
      'Termino',
    ];
    const lines = contratos.map((c) => {
      const s = calcularSaldoContrato(c, db.aditivos, db.medicoes);
      return [
        c.numero,
        c.processo,
        `"${c.contratada}"`,
        c.status,
        s.valorInicial.toFixed(2),
        s.valorAtual.toFixed(2),
        s.executado.toFixed(2),
        s.saldo.toFixed(2),
        c.dataInicio,
        c.dataFim,
      ].join(';');
    });
    const csv = [header.join(';'), ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'fiscalobra-relatorio-contratos.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Relatórios Gerenciais & Auditoria
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Geração direta de arquivos PDF e planilhas CSV salvos localmente no dispositivo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print">
          <button
            type="button"
            onClick={exportarCsvContratos}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
          >
            <Download className="w-4 h-4" />
            <span>CSV Contratos</span>
          </button>
          <button
            type="button"
            disabled={gerando !== null}
            onClick={() => void exportarPdf('CONSOLIDADO')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970] disabled:opacity-50"
          >
            <FileDown className="w-4 h-4" />
            <span>{gerando === 'CONSOLIDADO' ? 'Gerando...' : 'PDF Contratos'}</span>
          </button>
          <button
            type="button"
            disabled={gerando !== null}
            onClick={() => void exportarPdf('MEDICOES')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#00897B] rounded-md hover:bg-[#007367] disabled:opacity-50"
          >
            <FileDown className="w-4 h-4" />
            <span>{gerando === 'MEDICOES' ? 'Gerando...' : 'PDF Medições'}</span>
          </button>
          <button
            type="button"
            disabled={gerando !== null}
            onClick={() => void exportarPdf('NCS')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50"
          >
            <FileDown className="w-4 h-4" />
            <span>{gerando === 'NCS' ? 'Gerando...' : 'PDF NCs'}</span>
          </button>
          <button
            type="button"
            disabled={gerando !== null}
            onClick={() => void exportarPdf('AUDITORIA')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50"
          >
            <FileDown className="w-4 h-4" />
            <span>{gerando === 'AUDITORIA' ? 'Gerando...' : 'PDF Auditoria'}</span>
          </button>
          <button
            type="button"
            disabled={gerando !== null}
            onClick={() => void exportarPdfFotografico()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970] disabled:opacity-50"
          >
            <FileDown className="w-4 h-4" />
            <span>{gerando === 'FOTOGRAFICO' ? 'Gerando...' : 'PDF Fotográfico'}</span>
          </button>
        </div>
      </div>

      {/* Relatório Compilado da Medição com Envio por E-mail */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Relatório Compilado da Medição (PDF + Envio aos Fiscais e Gestor)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Consolida medição, memória de cálculo, parecer, avaliações, RDOs, NCs, GEFISPAG,
              termos de recebimento, histórico, auditoria, observações do contrato e fotos,
              enviando para os e-mails cadastrados de fiscais e gestor.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <select
              value={medicaoAtiva?.id ?? ''}
              onChange={(e) => setMedicaoSelecionadaId(e.target.value)}
              disabled={medicoesDisponiveis.length === 0 || gerando !== null}
              aria-label="Selecionar medição para relatório compilado"
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#004A8F]"
            >
              {medicoesDisponiveis.length === 0 ? (
                <option value="">Nenhuma medição disponível</option>
              ) : (
                medicoesDisponiveis.map((m) => {
                  const ctr = db.contratos.find((c) => c.id === m.contratoId);
                  return (
                    <option key={m.id} value={m.id}>
                      {ctr ? `Ctr ${ctr.numero} · ` : ''}Medição Nº {m.numero} ({m.competencia})
                    </option>
                  );
                })
              )}
            </select>

            <button
              type="button"
              disabled={gerando !== null || !medicaoAtiva || !contratoDaMedicao}
              onClick={() => void gerarEEnviarCompiladoMedicao()}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970] disabled:opacity-50"
            >
              <Mail className="w-4 h-4" />
              <span>
                {gerando === 'COMPILADO_MEDICAO'
                  ? 'Gerando e enviando...'
                  : 'Gerar e Enviar Compilado'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Demais Relatórios e Documentos em PDF */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 no-print">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Outros Relatórios e Documentos (RDO, Fotográfico, NCs, GEFISPAG, Termos e Fichas)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Selecione o registro desejado e gere o respectivo PDF técnico-administrativo.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* Diário de Obras (RDO) */}
          <div className="border border-slate-200 rounded-md p-3.5 space-y-2.5 bg-slate-50/50">
            <div className="text-xs font-semibold text-slate-800">Diário de Obras (RDO)</div>
            <select
              value={rdoSelecionadoId}
              onChange={(e) => setRdoSelecionadoId(e.target.value)}
              disabled={diariosDisponiveis.length === 0 || gerando !== null}
              aria-label="Selecionar RDO"
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            >
              {diariosDisponiveis.length === 0 ? (
                <option value="">Nenhum RDO disponível</option>
              ) : (
                diariosDisponiveis.map((d) => {
                  const ctr = db.contratos.find((c) => c.id === d.contratoId);
                  return (
                    <option key={d.id} value={d.id}>
                      {ctr ? `${ctr.numero} · ` : ''}RDO {formatDateBR(d.data)}
                    </option>
                  );
                })
              )}
            </select>
            <button
              type="button"
              disabled={gerando !== null || diariosDisponiveis.length === 0}
              onClick={() => void gerarPdfRdoSelecionado()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970] disabled:opacity-50"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{gerando === 'RDO' ? 'Gerando...' : 'Gerar PDF RDO'}</span>
            </button>
          </div>

          {/* Notificação de Não Conformidade */}
          <div className="border border-slate-200 rounded-md p-3.5 space-y-2.5 bg-slate-50/50">
            <div className="text-xs font-semibold text-slate-800">Notificação de NC</div>
            <select
              value={ncSelecionadaId}
              onChange={(e) => setNcSelecionadaId(e.target.value)}
              disabled={ncs.length === 0 || gerando !== null}
              aria-label="Selecionar Não Conformidade"
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            >
              {ncs.length === 0 ? (
                <option value="">Nenhuma NC disponível</option>
              ) : (
                ncs.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.codigo} — {n.titulo}
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              disabled={gerando !== null || ncs.length === 0}
              onClick={() => void gerarPdfNcSelecionada()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#00897B] rounded-md hover:bg-[#007367] disabled:opacity-50"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{gerando === 'NC_ITEM' ? 'Gerando...' : 'Gerar PDF NC'}</span>
            </button>
          </div>

          {/* Processo GEFISPAG */}
          <div className="border border-slate-200 rounded-md p-3.5 space-y-2.5 bg-slate-50/50">
            <div className="text-xs font-semibold text-slate-800">Processo GEFISPAG</div>
            <select
              value={gefispagSelecionadoId}
              onChange={(e) => setGefispagSelecionadoId(e.target.value)}
              disabled={processosGefispag.length === 0 || gerando !== null}
              aria-label="Selecionar Processo GEFISPAG"
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            >
              {processosGefispag.length === 0 ? (
                <option value="">Nenhum processo disponível</option>
              ) : (
                processosGefispag.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.numeroProcesso} · NF {p.notaFiscal}
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              disabled={gerando !== null || processosGefispag.length === 0}
              onClick={() => void gerarPdfGefispagSelecionado()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970] disabled:opacity-50"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{gerando === 'GEFISPAG' ? 'Gerando...' : 'Gerar PDF GEFISPAG'}</span>
            </button>
          </div>

          {/* Termo de Recebimento */}
          <div className="border border-slate-200 rounded-md p-3.5 space-y-2.5 bg-slate-50/50">
            <div className="text-xs font-semibold text-slate-800">Termo de Recebimento</div>
            <select
              value={termoSelecionadoId}
              onChange={(e) => setTermoSelecionadoId(e.target.value)}
              disabled={termosRecebimento.length === 0 || gerando !== null}
              aria-label="Selecionar Termo de Recebimento"
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            >
              {termosRecebimento.length === 0 ? (
                <option value="">Nenhum termo disponível</option>
              ) : (
                termosRecebimento.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.numero} ({t.tipo})
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              disabled={gerando !== null || termosRecebimento.length === 0}
              onClick={() => void gerarPdfTermoSelecionado()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#00897B] rounded-md hover:bg-[#007367] disabled:opacity-50"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{gerando === 'TERMO' ? 'Gerando...' : 'Gerar PDF Termo'}</span>
            </button>
          </div>

          {/* Ficha do Contrato */}
          <div className="border border-slate-200 rounded-md p-3.5 space-y-2.5 bg-slate-50/50">
            <div className="text-xs font-semibold text-slate-800">Ficha do Contrato</div>
            <select
              value={fichaContratoId}
              onChange={(e) => setFichaContratoId(e.target.value)}
              disabled={contratos.length === 0 || gerando !== null}
              aria-label="Selecionar Contrato para Ficha"
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            >
              {contratos.length === 0 ? (
                <option value="">Nenhum contrato disponível</option>
              ) : (
                contratos.map((c) => (
                  <option key={c.id} value={c.id}>
                    Contrato {c.numero} — {c.contratada}
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              disabled={gerando !== null || contratos.length === 0}
              onClick={() => void gerarPdfFichaSelecionada()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970] disabled:opacity-50"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{gerando === 'FICHA_CONTRATO' ? 'Gerando...' : 'Gerar Ficha PDF'}</span>
            </button>
          </div>

          {/* Avaliação de Desempenho */}
          <div className="border border-slate-200 rounded-md p-3.5 space-y-2.5 bg-slate-50/50">
            <div className="text-xs font-semibold text-slate-800">Avaliação de Desempenho</div>
            <select
              value={avaliacaoSelecionadaId}
              onChange={(e) => setAvaliacaoSelecionadaId(e.target.value)}
              disabled={avaliacoesDisponiveis.length === 0 || gerando !== null}
              aria-label="Selecionar Avaliação de Desempenho"
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            >
              {avaliacoesDisponiveis.length === 0 ? (
                <option value="">Nenhuma avaliação disponível</option>
              ) : (
                avaliacoesDisponiveis.map((av) => {
                  const ctr = db.contratos.find((c) => c.id === av.contratoId);
                  const medLabel = av.medicaoNumero ? `Medição Nº ${av.medicaoNumero}` : 'Medição';
                  const dataLabel = av.atualizadoEm ? ` · ${formatDateBR(av.atualizadoEm)}` : '';
                  return (
                    <option key={av.id} value={av.id}>
                      {ctr ? `Ctr ${ctr.numero} · ` : ''}
                      {medLabel}
                      {dataLabel}
                    </option>
                  );
                })
              )}
            </select>
            <button
              type="button"
              disabled={gerando !== null || avaliacoesDisponiveis.length === 0}
              onClick={() => void gerarPdfAvaliacaoSelecionada()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#00897B] rounded-md hover:bg-[#007367] disabled:opacity-50"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{gerando === 'AVALIACAO' ? 'Gerando...' : 'Gerar PDF Avaliação'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Relatório Consolidado de Contratos */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">
          Posição Físico-Financeira dos Contratos
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2">Contrato</th>
                <th className="px-3 py-2">Contratada</th>
                <th className="px-3 py-2 text-right">Valor Atual</th>
                <th className="px-3 py-2 text-right">Executado</th>
                <th className="px-3 py-2 text-right">Saldo</th>
                <th className="px-3 py-2 text-right">% Exec.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {contratos.map((c) => {
                const s = calcularSaldoContrato(c, db.aditivos, db.medicoes);
                return (
                  <tr key={c.id} className="h-10">
                    <td className="px-3 py-2 font-mono font-semibold text-[#004A8F]">{c.numero}</td>
                    <td className="px-3 py-2 text-slate-900">{c.contratada}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {formatCurrencyBR(s.valorAtual)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700 font-medium">
                      {formatCurrencyBR(s.executado)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {formatCurrencyBR(s.saldo)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold">
                      {s.percentual.toFixed(1)}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Relatório de Não Conformidades */}
      <div className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">
          Relatório Consolidado de Não Conformidades
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <StatCard title="Abertas" value={String(abertas)} />
          <StatCard title="Em Tratamento" value={String(emTratamento)} />
          <StatCard title="Encerradas" value={String(encerradas)} tone="success" />
          <StatCard title="Críticas Ativas" value={String(criticas)} tone={criticas > 0 ? 'danger' : 'success'} />
          <StatCard title="Score Contratada" value={`${score}/100`} />
        </div>
      </div>

      {/* Auditoria Geral */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <h2 className="text-base font-semibold text-slate-900">
          Log de Auditoria de Atos Administrativos ({db.auditoria.length})
        </h2>
        <div className="divide-y divide-slate-100 text-xs">
          {db.auditoria.map((a) => (
            <div key={a.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="text-slate-700">
                <span className="font-mono text-slate-500 mr-2">{formatDateBR(a.data)}</span>
                <span className="font-semibold text-slate-900 mr-2">{a.usuario}</span>
                <span>{a.detalhes}</span>
              </div>
              <span className="font-mono text-slate-500 shrink-0">
                {a.entidade} · {a.acao}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Campos de Assinatura Física nos Relatórios */}
      <AssinaturasPanel
        titulo="Campos de Assinatura Física nos Relatórios"
        documentoRef="RELATORIO-GERENCIAL-FISCALOBRA"
        assinaturas={db.assinaturasRelatorios ?? []}
        presets={[
          {
            label: 'Fiscal Padrão',
            nome: db.configuracoes.fiscalPadrao,
            cargo: 'Fiscal do Contrato',
            registro: db.configuracoes.creaFiscal,
          },
          {
            label: 'Gestor Padrão',
            nome: db.configuracoes.gestorPadrao,
            cargo: 'Gestor do Contrato',
          },
        ]}
        onAdd={(sig) => addAssinaturaEntidade('RELATORIO', 'global', sig)}
        onRemove={(sigId) => removeAssinaturaEntidade('RELATORIO', 'global', sigId)}
      />
    </div>
  );
}
