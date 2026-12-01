import { Download, FileDown, Mail } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import AssinaturasPanel from '../../components/AssinaturasPanel';
import StatCard from '../../components/StatCard';
import {
  type FotoPdfItem,
  gerarPdfRelatorioCompiladoMedicao,
  gerarPdfRelatorioExecutivo,
  gerarPdfRelatorioFotografico,
} from '../../services/pdfGenerator';
import {
  type UsuarioContratoEmail,
  enviarRelatorioCompiladoPorEmail,
  obterEmailsFiscaisEGestor,
} from '../../services/relatorioEmailService';
import { useFiscalStore } from '../../store/useFiscalStore';
import type { AvaliacaoDesempenho } from '../../types';
import {
  calcularSaldoContrato,
  calcularScoreContratada,
  formatCurrencyBR,
  formatDateBR,
} from '../../utils/engineering';

export default function RelatoriosPage() {
  const { db, selectedContratoId, addAssinaturaEntidade, removeAssinaturaEntidade, pushToast } =
    useFiscalStore();
  const [gerando, setGerando] = useState<string | null>(null);
  const [medicaoSelecionadaId, setMedicaoSelecionadaId] = useState<string>('');

  const contratos = db.contratos.filter(
    (c) => selectedContratoId === 'ALL' || c.id === selectedContratoId
  );
  const ncs = db.naoConformidades.filter(
    (nc) => selectedContratoId === 'ALL' || nc.contratoId === selectedContratoId
  );

  const medicoesDisponiveis = useMemo(() => {
    const ctrIds = new Set(contratos.map((c) => c.id));
    return db.medicoes.filter((m) => ctrIds.has(m.contratoId));
  }, [db.medicoes, contratos]);

  useEffect(() => {
    if (medicoesDisponiveis.length === 0) {
      setMedicaoSelecionadaId('');
      return;
    }
    const existe = medicoesDisponiveis.some((m) => m.id === medicaoSelecionadaId);
    if (!existe) {
      setMedicaoSelecionadaId(medicoesDisponiveis[0].id);
    }
  }, [medicoesDisponiveis, medicaoSelecionadaId]);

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
      const ctrIds = new Set(contratos.map((c) => c.id));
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
        avaliacoes?: AvaliacaoDesempenho[];
        avaliacoesDesempenho?: AvaliacaoDesempenho[];
      };

      const avaliacoesDisponiveis: AvaliacaoDesempenho[] =
        dbExtra.avaliacoes ?? dbExtra.avaliacoesDesempenho ?? [];

      const destinatarios = obterEmailsFiscaisEGestor({
        contrato: contratoDaMedicao,
        config: db.configuracoes,
        usuariosContrato: dbExtra.usuariosContrato ?? [],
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
          `O documento consolida dados da medição, itens, memória de cálculo, parecer técnico, histórico, auditoria, observações do contrato e registros fotográficos.`,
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
              Consolida medição, memória de cálculo, parecer, avaliações, histórico, auditoria,
              observações do contrato e fotos, enviando para os e-mails cadastrados de fiscais e
              gestor.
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
