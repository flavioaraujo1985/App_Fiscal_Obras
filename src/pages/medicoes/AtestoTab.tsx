import { FileCheck2, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import AssinaturasPanel from '../../components/AssinaturasPanel';
import { useFiscalStore } from '../../store/useFiscalStore';
import type { AssinaturaEletronica, Contrato, Medicao } from '../../types';
import { formatDateBR } from '../../utils/engineering';

interface PerfilUsuarioStorage {
  id: string;
  nomeCompleto?: string;
  cargo?: string;
  registroProfissional?: string;
  matricula?: string;
  lotacao?: string;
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

export interface AtestoMedicao {
  medicaoId: string;
  unidadeGestora: string;
  documentoFiscal: string;
  periodoReferencia: string;
  processoGefispag: string;
  referenciaProcesso: string;
  textoAtesto: string;
  atualizadoEm: string;
}

type MedicaoComAtesto = Medicao & { atesto?: AtestoMedicao };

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

function montarTextoPadraoAtesto({
  contrato,
  documentoFiscal,
  periodoReferencia,
  processoGefispag,
}: {
  contrato: Contrato;
  documentoFiscal: string;
  periodoReferencia: string;
  processoGefispag: string;
}): string {
  const cnpjTexto = contrato.cnpj ? `, inscrito sob o CNPJ ${contrato.cnpj}` : '';
  const gefispagTexto = processoGefispag ? ` - GEFISPAG ${processoGefispag}` : '';

  return [
    `ATESTO, sob pena de responsabilidade, que o MATERIAL/SERVIÇO/EXECUÇÃO DA OBRA constante nos documentos FISCAL/RECIBO/FATURA de N° ${documentoFiscal} foram RECEBIDOS/PRESTADOS no período de ${periodoReferencia}, em conformidade com o objeto estabelecido no CONTRATO de N° ${contrato.numero} e nas condições de quantidade, de qualidade e de valor especificadas e, que o CONTRATADO, ${contrato.contratada}${cnpjTexto}, cumpriu regularmente suas obrigações contratuais e demais requisitos preconizados na documentação vinculada ao instrumento, no Regulamento Interno de Licitações, Contratos e Convênios da CAERN - RILCC e na legislação pertinente, notadamente a Lei 13.303 de 30/06/2016, por fim, DECLARO ter verificado os documentos comprobatórios elencados no CHECKLIST DE GESTÃO/FISCALIZAÇÃO PARA FINS DE PAGAMENTO${gefispagTexto} e apensados a este processo.`,
    '',
    'Nos termos do Art. 201 do Regulamento Interno de Licitações, Contratos e Convênios da CAERN - RILCC É competência do Gestor ou fiscal da CAERN, dentre outras:',
    'I - provocar a instauração de processo administrativo com o objetivo de apurar responsabilidade ou prejuízo resultante de erro ou vício na execução do contrato ou de promover alteração contratual, especialmente no caso de solução adotada em projeto inadequado, desatualizado tecnologicamente ou inapropriado ao local específico;',
    'II - identificar a necessidade de modificar ou adequar a forma de execução do objeto contratado;',
    'III - atestar a plena execução do objeto contratado;',
    'IV - exigir do contratado comprovação mensal do cumprimento das obrigações trabalhistas, incluindo salários e demais encargos de natureza trabalhista previstos na CLT ou em convenções, dissídios ou acordos coletivos de trabalho, fiscais, tributárias e previdenciárias, das normas de segurança e medicina do trabalho, assim como da legislação e demais normas de proteção ao meio ambiente.',
  ].join('\n');
}

export default function AtestoTab({
  medicao,
  contrato,
}: {
  medicao: Medicao;
  contrato: Contrato;
}) {
  const {
    db,
    updateMedicao,
    addAssinaturaEntidade,
    removeAssinaturaEntidade,
    pushToast,
  } = useFiscalStore();

  const medicaoExt = medicao as MedicaoComAtesto;
  const processoGefispagVinculado = db.processosGefispag.find((p) => p.medicaoId === medicao.id);

  const [unidadeGestora, setUnidadeGestora] = useState(
    medicaoExt.atesto?.unidadeGestora ?? 'UNIDADE DE OPERAÇÃO E MANUTENÇÃO DE ESGOTOS - RSE'
  );
  const [documentoFiscal, setDocumentoFiscal] = useState(
    medicaoExt.atesto?.documentoFiscal ?? medicao.notaFiscal?.numero ?? ''
  );
  const [periodoReferencia, setPeriodoReferencia] = useState(
    medicaoExt.atesto?.periodoReferencia ?? medicao.competencia
  );
  const [processoGefispag, setProcessoGefispag] = useState(
    medicaoExt.atesto?.processoGefispag ?? processoGefispagVinculado?.numeroProcesso ?? ''
  );
  const [referenciaProcesso, setReferenciaProcesso] = useState(
    medicaoExt.atesto?.referenciaProcesso ?? contrato.processo ?? ''
  );
  const [textoAtesto, setTextoAtesto] = useState(
    medicaoExt.atesto?.textoAtesto ??
      montarTextoPadraoAtesto({
        contrato,
        documentoFiscal: medicao.notaFiscal?.numero ?? 'A INFORMAR',
        periodoReferencia: medicao.competencia,
        processoGefispag: processoGefispagVinculado?.numeroProcesso ?? '',
      })
  );

  const handleRestaurarModelo = () => {
    setTextoAtesto(
      montarTextoPadraoAtesto({
        contrato,
        documentoFiscal: documentoFiscal.trim() || medicao.notaFiscal?.numero || 'A INFORMAR',
        periodoReferencia: periodoReferencia.trim() || medicao.competencia,
        processoGefispag: processoGefispag.trim(),
      })
    );
    pushToast('info', 'Texto padrão CAERN / RILCC restaurado.');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const dadosAtesto: AtestoMedicao = {
      medicaoId: medicao.id,
      unidadeGestora: unidadeGestora.trim(),
      documentoFiscal: documentoFiscal.trim(),
      periodoReferencia: periodoReferencia.trim(),
      processoGefispag: processoGefispag.trim(),
      referenciaProcesso: referenciaProcesso.trim(),
      textoAtesto: textoAtesto.trim(),
      atualizadoEm: new Date().toISOString().slice(0, 10),
    };

    await updateMedicao(
      medicao.id,
      { atesto: dadosAtesto } as Partial<Medicao>,
      `Atesto de gestão e fiscalização salvo para Medição nº ${medicao.numero}.`
    );
    pushToast('success', 'ATESTO salvo na medição.');
  };

  const handlePuxarAssinaturasVinculadas = async () => {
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
          : 'As assinaturas vinculadas deste contrato já constam na medição.'
      );
      return;
    }

    for (const sig of novas) {
      await addAssinaturaEntidade('MEDICAO', medicao.id, sig);
    }

    pushToast(
      'success',
      `${novas.length} assinatura(s) vinculada(s) adicionada(s) ao atesto.`
    );
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-start gap-2.5">
            <FileCheck2 className="w-5 h-5 text-[#004A8F] mt-0.5 shrink-0" />
            <div>
              <div className="text-[11px] font-mono uppercase text-slate-500">
                COMPANHIA DE ÁGUAS E ESGOTOS DO RIO GRANDE DO NORTE — CAERN
              </div>
              <h3 className="text-base font-bold text-slate-900">
                ATESTO - GESTÃO E FISCALIZAÇÃO
              </h3>
              <p className="text-xs text-slate-500">
                Contrato {contrato.numero} · Boletim nº {medicao.numero.toString().padStart(2, '0')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {medicaoExt.atesto?.atualizadoEm && (
              <span className="text-xs font-mono text-slate-500">
                Atualizado: {formatDateBR(medicaoExt.atesto.atualizadoEm)}
              </span>
            )}
            <button
              type="button"
              onClick={handleRestaurarModelo}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded-md hover:bg-slate-100"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restaurar Modelo</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Unidade Gestora / Fiscalização
            </label>
            <input
              value={unidadeGestora}
              onChange={(e) => setUnidadeGestora(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Nº Nota Fiscal / Fatura / Recibo
            </label>
            <input
              value={documentoFiscal}
              onChange={(e) => setDocumentoFiscal(e.target.value)}
              placeholder="Ex: 45428056"
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Período / Competência
            </label>
            <input
              value={periodoReferencia}
              onChange={(e) => setPeriodoReferencia(e.target.value)}
              placeholder="Ex: 11/2026"
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Nº Processo GEFISPAG
            </label>
            <input
              value={processoGefispag}
              onChange={(e) => setProcessoGefispag(e.target.value)}
              placeholder="Ex: 45446351"
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Referência do Processo / SEI
            </label>
            <input
              value={referenciaProcesso}
              onChange={(e) => setReferenciaProcesso(e.target.value)}
              placeholder="Ex: Processo nº 03210185.000234/2022-17"
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">
            Texto do Atesto (Padrão CAERN / Art. 201 RILCC)
          </label>
          <textarea
            required
            rows={12}
            value={textoAtesto}
            onChange={(e) => setTextoAtesto(e.target.value)}
            className="w-full px-3.5 py-2.5 text-xs sm:text-sm border border-slate-300 rounded-md leading-relaxed"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="px-4 py-2 text-sm font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970]"
          >
            Salvar ATESTO
          </button>
        </div>
      </form>

      <AssinaturasPanel
        titulo="Signatários do ATESTO — Gestão e Fiscalização"
        documentoRef={`ATESTO-${medicao.id}-${contrato.numero}`}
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
        onPullLinked={handlePuxarAssinaturasVinculadas}
      />
    </div>
  );
}
