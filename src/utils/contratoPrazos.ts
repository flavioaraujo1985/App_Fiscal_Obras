export interface AnexoParalisacao {
  id: string;
  nome: string;
  url: string; // Ex.: local://abc123
  tamanhoBytes?: number;
  tipoMime?: string;
}

export interface RegistroParalisacao {
  id: string;
  contratoId: string;
  tipo: 'PARALISACAO' | 'REINICIO';
  data: string; // Formato AAAA-MM-DD
  motivo: string;
  anexo?: AnexoParalisacao;
  criadoEm: string;
}

export interface ResumoParalisacoes {
  diasParalisados: number;
  emParalisacaoAtualmente: boolean;
  ultimaDataEvento: string | null;
}

export function obterDataMaximaCincoAnos(dataInicioIso: string): Date | null {
  if (!dataInicioIso) return null;
  const partes = dataInicioIso.split('-').map(Number);
  if (partes.length !== 3) return null;
  const [ano, mes, dia] = partes;
  if (!ano || !mes || !dia) return null;
  const limite = new Date(ano + 5, mes - 1, dia);
  if (limite.getMonth() !== mes - 1) {
    limite.setDate(0);
  }
  return limite;
}

export function formatarDataInput(data: Date): string {
  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, '0');
  const dia = String(data.getDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

export function validarVigenciaAteCincoAnos(
  dataInicioIso: string,
  dataFimIso: string
): {
  valido: boolean;
  maxDataIso: string;
  mensagem?: string;
} {
  const maxDate = obterDataMaximaCincoAnos(dataInicioIso);
  if (!maxDate) {
    return { valido: true, maxDataIso: '' };
  }

  const maxDataIso = formatarDataInput(maxDate);
  if (dataFimIso && dataFimIso > maxDataIso) {
    const [ano, mes, dia] = maxDataIso.split('-');
    return {
      valido: false,
      maxDataIso,
      mensagem: `A vigência máxima permitida é de 5 anos a partir do início (até ${dia}/${mes}/${ano}).`,
    };
  }

  return { valido: true, maxDataIso };
}

function parseDataIsoUtc(dataIso: string): number | null {
  if (!dataIso) return null;
  const partes = dataIso.split('-').map(Number);
  if (partes.length !== 3) return null;
  const [ano, mes, dia] = partes;
  if (!ano || !mes || !dia) return null;
  const ms = Date.UTC(ano, mes - 1, dia);
  return Number.isNaN(ms) ? null : ms;
}

export function calcularResumoParalisacoes(
  registros: RegistroParalisacao[],
  dataReferenciaIso = formatarDataInput(new Date())
): ResumoParalisacoes {
  if (!Array.isArray(registros) || registros.length === 0) {
    return {
      diasParalisados: 0,
      emParalisacaoAtualmente: false,
      ultimaDataEvento: null,
    };
  }

  const ordenados = [...registros].sort((a, b) => {
    const cmp = a.data.localeCompare(b.data);
    if (cmp !== 0) return cmp;
    return a.criadoEm.localeCompare(b.criadoEm);
  });

  const msPorDia = 1000 * 60 * 60 * 24;
  let totalDias = 0;
  let inicioParalisacaoMs: number | null = null;

  for (const ev of ordenados) {
    const evMs = parseDataIsoUtc(ev.data);
    if (evMs === null) continue;

    if (ev.tipo === 'PARALISACAO') {
      if (inicioParalisacaoMs === null) {
        inicioParalisacaoMs = evMs;
      }
    } else if (ev.tipo === 'REINICIO') {
      if (inicioParalisacaoMs !== null && evMs >= inicioParalisacaoMs) {
        totalDias += Math.round((evMs - inicioParalisacaoMs) / msPorDia);
        inicioParalisacaoMs = null;
      }
    }
  }

  const emParalisacaoAtualmente = inicioParalisacaoMs !== null;
  if (inicioParalisacaoMs !== null) {
    const refMs = parseDataIsoUtc(dataReferenciaIso) ?? Date.now();
    if (refMs >= inicioParalisacaoMs) {
      totalDias += Math.round((refMs - inicioParalisacaoMs) / msPorDia);
    }
  }

  return {
    diasParalisados: totalDias,
    emParalisacaoAtualmente,
    ultimaDataEvento: ordenados[ordenados.length - 1]?.data ?? null,
  };
}

export function adicionarDiasIso(dataIso: string, diasExtras: number): string {
  const baseMs = parseDataIsoUtc(dataIso);
  if (baseMs === null) return dataIso;
  const msPorDia = 1000 * 60 * 60 * 24;
  const novaData = new Date(baseMs + diasExtras * msPorDia);
  return formatarDataInput(novaData);
}

export function derivarStatusContratoPorParalisacoes<T extends string>(
  registros: RegistroParalisacao[],
  statusAtual: T,
  statusAtivo: T = 'ATIVO' as T,
  statusSuspenso: T = 'SUSPENSO' as T
): T {
  if (!Array.isArray(registros) || registros.length === 0) {
    return statusAtual === statusSuspenso ? statusAtivo : statusAtual;
  }

  const ordenados = [...registros].sort((a, b) => {
    const cmp = (a.data || '').localeCompare(b.data || '');
    if (cmp !== 0) return cmp;
    return (a.criadoEm || '').localeCompare(b.criadoEm || '');
  });

  const ultimoEvento = ordenados[ordenados.length - 1];
  if (ultimoEvento?.tipo === 'PARALISACAO') {
    return statusSuspenso;
  }
  if (ultimoEvento?.tipo === 'REINICIO') {
    return statusAtual === statusSuspenso ? statusAtivo : statusAtual;
  }

  return statusAtual;
}
