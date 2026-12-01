import type {
  PapelContrato,
  PerfilSistema,
  PerfilUsuario,
  VinculoContratoUsuario,
} from '../types/usuarios';

const KEY_PERFIS = 'fiscalobra_perfis_usuario_v1';
const KEY_VINCULOS = 'fiscalobra_contrato_usuarios_v1';

export type PerfilUsuarioComSecundario = PerfilUsuario & {
  emailSecundario?: string;
};

function gerarId(prefixo: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefixo}-${crypto.randomUUID()}`;
  }
  return `${prefixo}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function listarPerfisUsuario(): PerfilUsuarioComSecundario[] {
  try {
    const raw = localStorage.getItem(KEY_PERFIS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PerfilUsuarioComSecundario[]) : [];
  } catch {
    return [];
  }
}

export function salvarPerfisUsuario(perfis: PerfilUsuarioComSecundario[]): void {
  try {
    localStorage.setItem(KEY_PERFIS, JSON.stringify(perfis));
  } catch {
    // Ignora erro de cota do localStorage
  }
}

export function criarOuAtualizarPerfilUsuario(dados: {
  id?: string;
  nomeCompleto: string;
  email: string;
  emailSecundario?: string;
  perfil: PerfilSistema;
  cargo?: string;
  registroProfissional?: string;
  matricula?: string;
  lotacao?: string;
  portaria?: string;
  ativo: boolean;
}): {
  ok: boolean;
  erro?: string;
  perfil?: PerfilUsuarioComSecundario;
  lista: PerfilUsuarioComSecundario[];
} {
  const nomeLimpo = dados.nomeCompleto.trim();
  const emailLimpo = dados.email.trim().toLowerCase();
  const emailSecundarioLimpo = dados.emailSecundario?.trim().toLowerCase() || undefined;
  const portariaLimpa = dados.portaria?.trim() || undefined;

  if (!nomeLimpo || !emailLimpo) {
    return {
      ok: false,
      erro: 'Preencha o nome completo e o e-mail do usuário.',
      lista: listarPerfisUsuario(),
    };
  }

  const atual = listarPerfisUsuario();
  const emailDuplicado = atual.find(
    (u) =>
      (u.email.trim().toLowerCase() === emailLimpo ||
        (u.emailSecundario && u.emailSecundario.trim().toLowerCase() === emailLimpo)) &&
      u.id !== dados.id
  );
  if (emailDuplicado) {
    return {
      ok: false,
      erro: `Já existe um usuário cadastrado com o e-mail ${emailLimpo}.`,
      lista: atual,
    };
  }

  if (dados.id) {
    const adminsAtivos = atual.filter((u) => u.perfil === 'ADMIN' && u.ativo);
    const alvoEraAdminAtivo = adminsAtivos.some((u) => u.id === dados.id);
    const continuaAdminAtivo = dados.perfil === 'ADMIN' && dados.ativo;
    if (alvoEraAdminAtivo && !continuaAdminAtivo && adminsAtivos.length === 1) {
      return {
        ok: false,
        erro: 'É obrigatório manter ao menos um Administrador ativo no sistema.',
        lista: atual,
      };
    }
  }

  const agora = new Date().toISOString();

  if (dados.id) {
    const existente = atual.find((u) => u.id === dados.id);
    if (!existente) {
      return {
        ok: false,
        erro: 'Perfil de usuário não encontrado.',
        lista: atual,
      };
    }

    const atualizadoItem: PerfilUsuarioComSecundario = {
      ...existente,
      nomeCompleto: nomeLimpo,
      email: emailLimpo,
      emailSecundario: emailSecundarioLimpo,
      perfil: dados.perfil,
      cargo: dados.cargo?.trim() || undefined,
      registroProfissional: dados.registroProfissional?.trim() || undefined,
      matricula: dados.matricula?.trim() || undefined,
      lotacao: dados.lotacao?.trim() || undefined,
      portaria: portariaLimpa,
      ativo: dados.ativo,
      atualizadoEm: agora,
    };

    const novaLista = atual.map((u) => (u.id === dados.id ? atualizadoItem : u));
    salvarPerfisUsuario(novaLista);

    if (portariaLimpa) {
      const vinculosAtuais = listarVinculosContrato();
      const vinculosAtualizados = vinculosAtuais.map((v) =>
        v.usuarioId === atualizadoItem.id && v.ativo
          ? { ...v, portariaDesignacao: v.portariaDesignacao || portariaLimpa }
          : v
      );
      salvarVinculosContrato(vinculosAtualizados);
    }

    return { ok: true, perfil: atualizadoItem, lista: novaLista };
  }

  const novoItem: PerfilUsuarioComSecundario = {
    id: gerarId('usr'),
    nomeCompleto: nomeLimpo,
    email: emailLimpo,
    emailSecundario: emailSecundarioLimpo,
    perfil: dados.perfil,
    cargo: dados.cargo?.trim() || undefined,
    registroProfissional: dados.registroProfissional?.trim() || undefined,
    matricula: dados.matricula?.trim() || undefined,
    lotacao: dados.lotacao?.trim() || undefined,
    portaria: portariaLimpa,
    ativo: dados.ativo,
    criadoEm: agora,
    atualizadoEm: agora,
  };

  const novaLista = [novoItem, ...atual];
  salvarPerfisUsuario(novaLista);
  return { ok: true, perfil: novoItem, lista: novaLista };
}

export function excluirPerfilUsuario(usuarioId: string): {
  ok: boolean;
  erro?: string;
  lista: PerfilUsuarioComSecundario[];
} {
  const atual = listarPerfisUsuario();
  const alvo = atual.find((u) => u.id === usuarioId);
  if (!alvo) {
    return { ok: false, erro: 'Usuário não encontrado.', lista: atual };
  }

  const adminsAtivos = atual.filter((u) => u.perfil === 'ADMIN' && u.ativo);
  if (alvo.perfil === 'ADMIN' && alvo.ativo && adminsAtivos.length === 1) {
    return {
      ok: false,
      erro: 'Não é possível excluir o único Administrador ativo do sistema.',
      lista: atual,
    };
  }

  const novaLista = atual.filter((u) => u.id !== usuarioId);
  salvarPerfisUsuario(novaLista);

  const vinculosAtuais = listarVinculosContrato();
  const vinculosRestantes = vinculosAtuais.filter((v) => v.usuarioId !== usuarioId);
  salvarVinculosContrato(vinculosRestantes);

  return { ok: true, lista: novaLista };
}

export function listarVinculosContrato(): VinculoContratoUsuario[] {
  try {
    const raw = localStorage.getItem(KEY_VINCULOS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as VinculoContratoUsuario[]) : [];
  } catch {
    return [];
  }
}

export function salvarVinculosContrato(vinculos: VinculoContratoUsuario[]): void {
  try {
    localStorage.setItem(KEY_VINCULOS, JSON.stringify(vinculos));
  } catch {
    // Ignora erro de cota do localStorage
  }
}

export function vincularUsuarioAoContrato(dados: {
  contratoId: string;
  usuarioId: string;
  papelContrato: PapelContrato;
  portariaDesignacao?: string;
  dataInicio?: string;
  dataFim?: string;
  ativo?: boolean;
}): { ok: boolean; erro?: string; vinculo?: VinculoContratoUsuario; lista: VinculoContratoUsuario[] } {
  const atual = listarVinculosContrato();

  if (!dados.contratoId || !dados.usuarioId) {
    return {
      ok: false,
      erro: 'Selecione o contrato e o usuário para criar o vínculo.',
      lista: atual,
    };
  }

  const duplicadoAtivo = atual.find(
    (v) =>
      v.contratoId === dados.contratoId &&
      v.usuarioId === dados.usuarioId &&
      v.papelContrato === dados.papelContrato &&
      v.ativo
  );
  if (duplicadoAtivo) {
    return {
      ok: false,
      erro: 'Este usuário já possui vínculo ativo com este papel neste contrato.',
      lista: atual,
    };
  }

  const perfilDoUsuario = listarPerfisUsuario().find((u) => u.id === dados.usuarioId);
  const portariaFinal =
    dados.portariaDesignacao?.trim() || perfilDoUsuario?.portaria?.trim() || undefined;

  const novoVinculo: VinculoContratoUsuario = {
    id: gerarId('vinc'),
    contratoId: dados.contratoId,
    usuarioId: dados.usuarioId,
    papelContrato: dados.papelContrato,
    portariaDesignacao: portariaFinal,
    dataInicio: dados.dataInicio || undefined,
    dataFim: dados.dataFim || undefined,
    ativo: dados.ativo ?? true,
    criadoEm: new Date().toISOString(),
  };

  const novaLista = [novoVinculo, ...atual];
  salvarVinculosContrato(novaLista);
  return { ok: true, vinculo: novoVinculo, lista: novaLista };
}

export function atualizarVinculoContrato(dados: {
  id: string;
  contratoId: string;
  usuarioId: string;
  papelContrato: PapelContrato;
  portariaDesignacao?: string;
  dataInicio?: string;
  dataFim?: string;
  ativo: boolean;
}): { ok: boolean; erro?: string; vinculo?: VinculoContratoUsuario; lista: VinculoContratoUsuario[] } {
  const atual = listarVinculosContrato();

  if (!dados.contratoId || !dados.usuarioId) {
    return {
      ok: false,
      erro: 'Selecione o contrato e o usuário.',
      lista: atual,
    };
  }

  const existente = atual.find((v) => v.id === dados.id);
  if (!existente) {
    return {
      ok: false,
      erro: 'Vínculo não encontrado.',
      lista: atual,
    };
  }

  const duplicadoAtivo = atual.find(
    (v) =>
      v.id !== dados.id &&
      v.contratoId === dados.contratoId &&
      v.usuarioId === dados.usuarioId &&
      v.papelContrato === dados.papelContrato &&
      v.ativo
  );
  if (duplicadoAtivo) {
    return {
      ok: false,
      erro: 'Já existe outro vínculo ativo com este mesmo usuário e papel neste contrato.',
      lista: atual,
    };
  }

  const atualizadoItem: VinculoContratoUsuario = {
    ...existente,
    contratoId: dados.contratoId,
    usuarioId: dados.usuarioId,
    papelContrato: dados.papelContrato,
    portariaDesignacao: dados.portariaDesignacao?.trim() || undefined,
    dataInicio: dados.dataInicio || undefined,
    dataFim: dados.dataFim || undefined,
    ativo: dados.ativo,
  };

  const novaLista = atual.map((v) => (v.id === dados.id ? atualizadoItem : v));
  salvarVinculosContrato(novaLista);
  return { ok: true, vinculo: atualizadoItem, lista: novaLista };
}

export function alternarStatusVinculo(vinculoId: string): VinculoContratoUsuario[] {
  const atual = listarVinculosContrato();
  const novaLista = atual.map((v) =>
    v.id === vinculoId ? { ...v, ativo: !v.ativo } : v
  );
  salvarVinculosContrato(novaLista);
  return novaLista;
}

export function removerVinculoContrato(vinculoId: string): VinculoContratoUsuario[] {
  const atual = listarVinculosContrato();
  const novaLista = atual.filter((v) => v.id !== vinculoId);
  salvarVinculosContrato(novaLista);
  return novaLista;
}
