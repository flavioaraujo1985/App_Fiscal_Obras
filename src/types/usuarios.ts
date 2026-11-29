export type PerfilSistema = 'ADMIN' | 'GESTOR' | 'FISCAL' | 'VISUALIZADOR';

export type PapelContrato =
  | 'FISCAL_TITULAR'
  | 'FISCAL_SUBSTITUTO'
  | 'GESTOR_CONTRATO'
  | 'VISUALIZADOR';

export interface PerfilUsuario {
  id: string;
  nomeCompleto: string;
  email: string;
  perfil: PerfilSistema;
  cargo?: string;
  registroProfissional?: string;
  matricula?: string;
  lotacao?: string;
  portaria?: string;
  ativo: boolean;
  criadoEm: string;
  atualizadoEm: string;
}

export interface VinculoContratoUsuario {
  id: string;
  contratoId: string;
  usuarioId: string;
  papelContrato: PapelContrato;
  portariaDesignacao?: string;
  dataInicio?: string;
  dataFim?: string;
  ativo: boolean;
  criadoEm: string;
}

export const LABEL_PERFIL_SISTEMA: Record<PerfilSistema, string> = {
  ADMIN: 'Administrador',
  GESTOR: 'Gestor',
  FISCAL: 'Fiscal de Obra/Contrato',
  VISUALIZADOR: 'Visualizador',
};

export const LABEL_PAPEL_CONTRATO: Record<PapelContrato, string> = {
  FISCAL_TITULAR: 'Fiscal Titular',
  FISCAL_SUBSTITUTO: 'Fiscal Substituto',
  GESTOR_CONTRATO: 'Gestor do Contrato',
  VISUALIZADOR: 'Visualizador',
};
