import { useState } from 'react';
import AssinaturasPanel from '../../components/AssinaturasPanel';
import { useFiscalStore } from '../../store/useFiscalStore';
import type {
  AssinaturaEletronica,
  Medicao,
  ParecerFiscalMedicao,
} from '../../types';
import { formatDateBR } from '../../utils/engineering';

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

export default function ParecerFiscal({ medicao }: { medicao: Medicao }) {
  const {
    db,
    updateMedicao,
    addAssinaturaEntidade,
    removeAssinaturaEntidade,
    pushToast,
  } = useFiscalStore();
  const contrato = db.contratos.find((c) => c.id === medicao.contratoId);

  const [texto, setTexto] = useState(
    medicao.parecerFiscal?.texto ??
      'Após vistoria realizada em campo foi constatada a execução dos serviços compatíveis com os quantitativos apresentados nesta medição. Recomenda-se aprovação.'
  );
  const [conclusao, setConclusao] = useState<ParecerFiscalMedicao['conclusao']>(
    medicao.parecerFiscal?.conclusao ?? 'FAVORAVEL'
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const parecer: ParecerFiscalMedicao = {
      medicaoId: medicao.id,
      texto: texto.trim(),
      conclusao,
      data: new Date().toISOString().slice(0, 10),
      fiscal: db.configuracoes.fiscalPadrao,
    };
    await updateMedicao(
      medicao.id,
      { parecerFiscal: parecer },
      `Parecer técnico emitido para Medição nº ${medicao.numero}.`
    );
    pushToast('success', 'Parecer técnico do fiscal salvo.');
  };

  const handlePuxarAssinaturasVinculadas = async () => {
    const vinculos = lerArrayStorage<VinculoContratoStorage>('fiscalobra_contrato_usuarios_v1');
    const perfis = lerArrayStorage<PerfilUsuarioStorage>('fiscalobra_perfis_usuario_v1');

    const vinculosDoContrato = vinculos.filter((v) => {
      const vContratoId = v.contratoId ?? v.contrato_id;
      return vContratoId === medicao.contratoId && v.ativo !== false;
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
          ? `Nenhum vínculo ativo encontrado para o contrato ${medicao.contratoId}.`
          : 'As assinaturas vinculadas deste contrato já constam na medição.'
      );
      return;
    }

    for (const sig of novas) {
      await addAssinaturaEntidade('MEDICAO', medicao.id, sig);
    }

    pushToast(
      'success',
      `${novas.length} assinatura(s) vinculada(s) adicionada(s).`
    );
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Parecer Técnico do Fiscal</h3>
            <p className="text-xs text-slate-500">
              Responsável Técnico: {db.configuracoes.fiscalPadrao} · {db.configuracoes.creaFiscal}
            </p>
          </div>
          {medicao.parecerFiscal && (
            <span className="text-xs font-mono text-slate-500">
              Última atualização: {formatDateBR(medicao.parecerFiscal.data)}
            </span>
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Conclusão Técnica</label>
          <select
            value={conclusao}
            onChange={(e) => setConclusao(e.target.value as ParecerFiscalMedicao['conclusao'])}
            className="w-full sm:w-80 px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
          >
            <option value="FAVORAVEL">Favorável à Aprovação Integral</option>
            <option value="FAVORAVEL_COM_RESSALVAS">Favorável com Ressalvas</option>
            <option value="DESFAVORAVEL">Desfavorável (Devolver para Correção)</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Texto do Parecer</label>
          <textarea
            required
            rows={5}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md leading-relaxed"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="px-4 py-2 text-sm font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970]"
          >
            Salvar Parecer Técnico
          </button>
        </div>
      </form>

      <AssinaturasPanel
        titulo="Assinaturas do Parecer Técnico"
        documentoRef={`PAR-${medicao.id}-${contrato?.numero ?? medicao.contratoId}`}
        assinaturas={medicao.assinaturas ?? []}
        presets={
          contrato
            ? [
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
              ]
            : []
        }
        onAdd={(sig) => addAssinaturaEntidade('MEDICAO', medicao.id, sig)}
        onRemove={(sigId) => removeAssinaturaEntidade('MEDICAO', medicao.id, sigId)}
        onPullLinked={handlePuxarAssinaturasVinculadas}
      />
    </div>
  );
}
