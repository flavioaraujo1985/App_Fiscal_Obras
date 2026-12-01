import { DownloadCloud, FileCheck2, Plus, RotateCcw, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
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
  documentosFiscais?: string[];
  periodoReferencia: string;
  processoGefispag: string;
  referenciaProcesso: string;
  textoAtesto: string;
  atualizadoEm: string;
}

type NotaFiscalItem =
  | string
  | {
      numero?: string;
      chave?: string;
      medicaoId?: string;
      medicao_id?: string;
    };

type MedicaoComAtesto = Medicao & {
  atesto?: AtestoMedicao;
  notasFiscais?: NotaFiscalItem[];
  notaFiscais?: NotaFiscalItem[];
  nfList?: NotaFiscalItem[];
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

function ehPapelFiscalOuGestor(papel?: string, cargo?: string): boolean {
  const papelNorm = (papel ?? '').trim().toUpperCase();
  if (
    papelNorm === 'FISCAL_TITULAR' ||
    papelNorm === 'FISCAL_SUBSTITUTO' ||
    papelNorm === 'GESTOR_CONTRATO' ||
    papelNorm.includes('FISCAL') ||
    papelNorm.includes('GESTOR')
  ) {
    return true;
  }
  if (!papelNorm) {
    const cargoNorm = (cargo ?? '').toLowerCase();
    return cargoNorm.includes('fiscal') || cargoNorm.includes('gestor');
  }
  return false;
}

function formatarPapelContrato(papel?: string, cargoFallback?: string): string {
  switch (papel) {
    case 'FISCAL_TITULAR':
      return 'Fiscal Titular do Contrato';
    case 'FISCAL_SUBSTITUTO':
      return 'Fiscal Substituto do Contrato';
    case 'GESTOR_CONTRATO':
      return 'Gestor do Contrato';
    default:
      return cargoFallback || 'Fiscal do Contrato';
  }
}

function parseListaNotas(textoOuLista?: unknown): string[] {
  if (!textoOuLista) return [];

  if (Array.isArray(textoOuLista)) {
    return Array.from(
      new Set(
        textoOuLista.flatMap((item) => {
          if (typeof item === 'string') return parseListaNotas(item);
          if (item && typeof item === 'object') {
            const obj = item as { numero?: unknown; chave?: unknown };
            return parseListaNotas(obj.numero ?? obj.chave ?? '');
          }
          return [];
        })
      )
    );
  }

  if (typeof textoOuLista === 'object') {
    const obj = textoOuLista as { numero?: unknown; chave?: unknown };
    return parseListaNotas(obj.numero ?? obj.chave ?? '');
  }

  return Array.from(
    new Set(
      String(textoOuLista)
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
}

function extrairNotasDoResumoMedicao(medicao: MedicaoComAtesto): string[] {
  const encontradas: string[] = [];

  const adicionar = (valor: unknown) => {
    for (const n of parseListaNotas(valor)) {
      if (!encontradas.includes(n)) {
        encontradas.push(n);
      }
    }
  };

  adicionar(medicao.notaFiscal?.numero);
  adicionar(medicao.notaFiscal);
  adicionar(medicao.notasFiscais);
  adicionar(medicao.notaFiscais);
  adicionar(medicao.nfList);

  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const chave = localStorage.key(i);
      if (!chave) continue;
      const lower = chave.toLowerCase();
      if (!lower.includes('nota') && !lower.includes('nf') && !lower.includes('fiscalobra')) {
        continue;
      }
      const bruto = localStorage.getItem(chave);
      if (!bruto || !bruto.includes(medicao.id)) continue;

      const parsed = JSON.parse(bruto);
      if (Array.isArray(parsed)) {
        for (const entry of parsed) {
          if (
            entry &&
            typeof entry === 'object' &&
            ((entry as { medicaoId?: string; medicao_id?: string }).medicaoId === medicao.id ||
              (entry as { medicaoId?: string; medicao_id?: string }).medicao_id === medicao.id)
          ) {
            adicionar(entry);
            adicionar((entry as { numero?: unknown; notas?: unknown; notasFiscais?: unknown }).numero);
            adicionar((entry as { notas?: unknown }).notas);
            adicionar((entry as { notasFiscais?: unknown }).notasFiscais);
          }
        }
      } else if (parsed && typeof parsed === 'object') {
        const porMedicao = (parsed as Record<string, unknown>)[medicao.id];
        if (porMedicao) {
          adicionar(porMedicao);
        }
      }
    }
  } catch {
    // Ignora entradas não-JSON ou inacessíveis no storage
  }

  return encontradas;
}

function formatarNumerosAposPrefixo(notas: string[]): string {
  if (notas.length === 0) return 'de N° A INFORMAR';
  if (notas.length === 1) return `de N° ${notas[0]}`;
  if (notas.length === 2) return `de N°s ${notas[0]} e ${notas[1]}`;
  const iniciais = notas.slice(0, -1).join(', ');
  const ultima = notas[notas.length - 1];
  return `de N°s ${iniciais} e ${ultima}`;
}

function montarTextoPadraoAtesto({
  contrato,
  notasFiscais,
  periodoReferencia,
  processoGefispag,
}: {
  contrato: Contrato;
  notasFiscais: string[];
  periodoReferencia: string;
  processoGefispag: string;
}): string {
  const cnpjTexto = contrato.cnpj ? `, inscrito sob o CNPJ ${contrato.cnpj}` : '';
  const gefispagTexto = processoGefispag ? ` - GEFISPAG ${processoGefispag}` : '';
  const complementoNumero = formatarNumerosAposPrefixo(notasFiscais);

  return [
    `ATESTO, sob pena de responsabilidade, que o MATERIAL/SERVIÇO/EXECUÇÃO DA OBRA constante nos documentos FISCAL/RECIBO/FATURA ${complementoNumero} foram RECEBIDOS/PRESTADOS no período de ${periodoReferencia}, em conformidade com o objeto estabelecido no CONTRATO de N° ${contrato.numero} e nas condições de quantidade, de qualidade e de valor especificadas e, que o CONTRATADO, ${contrato.contratada}${cnpjTexto}, cumpriu regularmente suas obrigações contratuais e demais requisitos preconizados na documentação vinculada ao instrumento, no Regulamento Interno de Licitações, Contratos e Convênios da CAERN - RILCC e na legislação pertinente, notadamente a Lei 13.303 de 30/06/2016, por fim, DECLARO ter verificado os documentos comprobatórios elencados no CHECKLIST DE GESTÃO/FISCALIZAÇÃO PARA FINS DE PAGAMENTO${gefispagTexto} e apensados a este processo.`,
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
  const notasDoResumo = extrairNotasDoResumoMedicao(medicaoExt);

  const notasIniciais = (() => {
    const daLista = parseListaNotas(medicaoExt.atesto?.documentosFiscais);
    if (daLista.length > 0) return daLista;
    const doCampo = parseListaNotas(medicaoExt.atesto?.documentoFiscal);
    if (doCampo.length > 0) return doCampo;
    return notasDoResumo;
  })();

  const [unidadeGestora, setUnidadeGestora] = useState(
    medicaoExt.atesto?.unidadeGestora ?? 'UNIDADE DE OPERAÇÃO E MANUTENÇÃO DE ESGOTOS - RSE'
  );
  const [notasFiscais, setNotasFiscais] = useState<string[]>(notasIniciais);
  const [novaNotaInput, setNovaNotaInput] = useState('');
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
        notasFiscais: notasIniciais,
        periodoReferencia: medicao.competencia,
        processoGefispag: processoGefispagVinculado?.numeroProcesso ?? '',
      })
  );

  const signatariosVinculados = useMemo(() => {
    const vinculos = lerArrayStorage<VinculoContratoStorage>('fiscalobra_contrato_usuarios_v1');
    const perfis = lerArrayStorage<PerfilUsuarioStorage>('fiscalobra_perfis_usuario_v1');

    return vinculos
      .filter((v) => {
        const vContratoId = v.contratoId ?? v.contrato_id;
        const papel = v.papelContrato ?? v.papel_contrato;
        const perfil = perfis.find((p) => p.id === (v.usuarioId ?? v.usuario_id));
        return (
          vContratoId === contrato.id &&
          v.ativo !== false &&
          ehPapelFiscalOuGestor(papel, perfil?.cargo)
        );
      })
      .map((v) => {
        const vUsuarioId = v.usuarioId ?? v.usuario_id;
        const perfil = perfis.find((p) => p.id === vUsuarioId);
        const papel = v.papelContrato ?? v.papel_contrato;
        const cargoBase = formatarPapelContrato(papel, perfil?.cargo);
        const portaria = v.portariaDesignacao ?? v.portaria ?? perfil?.portaria;
        const cargoFinal = portaria ? `${cargoBase} · Portaria ${portaria}` : cargoBase;
        const registroFinal = perfil?.registroProfissional || perfil?.matricula || undefined;
        const nomeFinal = perfil?.nomeCompleto?.trim() || vUsuarioId || 'Responsável Vinculado';

        return {
          id: v.id,
          nome: nomeFinal,
          cargo: cargoFinal,
          registro: registroFinal,
          papel,
        };
      });
  }, [contrato.id]);

  const presetsAtesto = useMemo(
    () =>
      signatariosVinculados.map((s, idx) => {
        const ehGestor =
          (s.papel ?? '').toUpperCase() === 'GESTOR_CONTRATO' ||
          (s.papel ?? '').toUpperCase().includes('GESTOR');
        const ehSubstituto = (s.papel ?? '').toUpperCase() === 'FISCAL_SUBSTITUTO';
        return {
          label: ehGestor
            ? 'Gestor'
            : ehSubstituto
            ? 'Fiscal Substituto'
            : signatariosVinculados.length > 1
            ? `Fiscal ${idx + 1}`
            : 'Fiscal',
          nome: s.nome,
          cargo: s.cargo,
          registro: s.registro,
        };
      }),
    [signatariosVinculados]
  );

  const assinaturasAtesto = useMemo(() => {
    const atuais = medicao.assinaturas ?? [];
    if (signatariosVinculados.length === 0) return [];
    return atuais.filter((at) => {
      const nomeAt = at.nome.trim().toLowerCase();
      return signatariosVinculados.some((s) => s.nome.trim().toLowerCase() === nomeAt);
    });
  }, [medicao.assinaturas, signatariosVinculados]);

  useEffect(() => {
    if (notasFiscais.length === 0 && notasDoResumo.length > 0) {
      setNotasFiscais(notasDoResumo);
    }
  }, [notasFiscais.length, notasDoResumo]);

  const handlePuxarNotasDoResumo = () => {
    const encontradas = extrairNotasDoResumoMedicao(medicaoExt);
    if (encontradas.length === 0) {
      pushToast(
        'info',
        'Nenhuma NF encontrada na aba Resumo/NF para esta medição.'
      );
      return;
    }

    const combinadas = Array.from(new Set([...notasFiscais, ...encontradas]));
    setNotasFiscais(combinadas);
    pushToast(
      'success',
      `${encontradas.length} NF(s) localizada(s) na aba Resumo/NF.`
    );
  };

  const adicionarNotasDoInput = (valorBruto?: string) => {
    const fonte = valorBruto ?? novaNotaInput;
    const adicionadas = parseListaNotas(fonte);
    if (adicionadas.length === 0) return;

    const atualizadas = Array.from(new Set([...notasFiscais, ...adicionadas]));
    setNotasFiscais(atualizadas);
    if (valorBruto === undefined) {
      setNovaNotaInput('');
    }
  };

  const removerNotaFiscal = (notaAlvo: string) => {
    setNotasFiscais((prev) => prev.filter((n) => n !== notaAlvo));
  };

  const handleRestaurarModelo = () => {
    const pendentesNoInput = parseListaNotas(novaNotaInput);
    const notasEfetivas = Array.from(new Set([...notasFiscais, ...pendentesNoInput]));
    setTextoAtesto(
      montarTextoPadraoAtesto({
        contrato,
        notasFiscais: notasEfetivas,
        periodoReferencia: periodoReferencia.trim() || medicao.competencia,
        processoGefispag: processoGefispag.trim(),
      })
    );
    pushToast('info', 'Texto padrão CAERN / RILCC restaurado com as notas fiscais.');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const pendentesNoInput = parseListaNotas(novaNotaInput);
    const notasFinais = Array.from(new Set([...notasFiscais, ...pendentesNoInput]));
    if (pendentesNoInput.length > 0) {
      setNotasFiscais(notasFinais);
      setNovaNotaInput('');
    }

    const documentoFiscalConsolidado = notasFinais.join(', ');

    const dadosAtesto: AtestoMedicao = {
      medicaoId: medicao.id,
      unidadeGestora: unidadeGestora.trim(),
      documentoFiscal: documentoFiscalConsolidado,
      documentosFiscais: notasFinais,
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
    const candidatos: AssinaturaEletronica[] = signatariosVinculados.map((s, idx) => ({
      id: `sig-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      nome: s.nome,
      cargo: s.cargo,
      registro: s.registro,
      dataHora: new Date().toISOString(),
    }));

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
        signatariosVinculados.length === 0
          ? `Nenhum vínculo ativo de fiscal ou gestor encontrado para o contrato ${contrato.id}.`
          : 'As assinaturas dos fiscais e gestor vinculados já constam na medição.'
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

          <div className="flex flex-wrap items-center gap-2">
            {medicaoExt.atesto?.atualizadoEm && (
              <span className="text-xs font-mono text-slate-500">
                Atualizado: {formatDateBR(medicaoExt.atesto.atualizadoEm)}
              </span>
            )}
            <button
              type="button"
              onClick={handlePuxarNotasDoResumo}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#004A8F] bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100"
            >
              <DownloadCloud className="w-3.5 h-3.5" />
              <span>Puxar NFs do Resumo</span>
            </button>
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
              Nºs Notas Fiscais / Faturas / Recibos
            </label>
            <div className="flex items-center gap-1.5">
              <input
                value={novaNotaInput}
                onChange={(e) => setNovaNotaInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    adicionarNotasDoInput();
                  }
                }}
                placeholder="Ex: 45428056, 45428099"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
              <button
                type="button"
                onClick={() => adicionarNotasDoInput()}
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-[#004A8F] bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 shrink-0"
                title="Adicionar nota fiscal"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
            {notasFiscais.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {notasFiscais.map((nota) => (
                  <span
                    key={nota}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono bg-slate-100 text-slate-800 border border-slate-300 rounded"
                  >
                    <span>{nota}</span>
                    <button
                      type="button"
                      onClick={() => removerNotaFiscal(nota)}
                      className="text-slate-500 hover:text-red-600"
                      aria-label={`Remover nota ${nota}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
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
        assinaturas={assinaturasAtesto}
        presets={presetsAtesto}
        onAdd={(sig) => addAssinaturaEntidade('MEDICAO', medicao.id, sig)}
        onRemove={(sigId) => removeAssinaturaEntidade('MEDICAO', medicao.id, sigId)}
        onPullLinked={handlePuxarAssinaturasVinculadas}
      />
    </div>
  );
}
