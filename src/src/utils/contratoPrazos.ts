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
): { valido: boolean; mensagem?: string; maxDataIso?: string } {
  if (!dataInicioIso || !dataFimIso) {
    return {
      valido: false,
      mensagem: 'Preencha a data de início e a data de término da vigência.',
    };
  }

  const inicio = new Date(`${dataInicioIso}T00:00:00`);
  const fim = new Date(`${dataFimIso}T00:00:00`);
  const limite = obterDataMaximaCincoAnos(dataInicioIso);

  if (Number.isNaN(inicio.getTime()) || Number.isNaN(fim.getTime()) || !limite) {
    return {
      valido: false,
      mensagem: 'Data de vigência inválida.',
    };
  }

  const maxDataIso = formatarDataInput(limite);

  if (fim < inicio) {
    return {
      valido: false,
      mensagem: 'O término da vigência não pode ser antes do início da vigência.',
      maxDataIso,
    };
  }

  const fimDoDiaLimite = new Date(
    limite.getFullYear(),
    limite.getMonth(),
    limite.getDate(),
    23,
    59,
    59,
    999
  );

  if (fim > fimDoDiaLimite) {
    return {
      valido: false,
      mensagem: `O prazo de vigência não pode ultrapassar 5 anos (máximo: ${limite.toLocaleDateString('pt-BR')}).`,
      maxDataIso,
    };
  }

  return {
    valido: true,
    maxDataIso,
  };
}
