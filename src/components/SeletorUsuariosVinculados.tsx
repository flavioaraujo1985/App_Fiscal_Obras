import { useMemo } from 'react';
import { listarPerfisUsuario, listarVinculosContrato } from '../services/usuariosStorage';
import {
  LABEL_PAPEL_CONTRATO,
  LABEL_PERFIL_SISTEMA,
  type PerfilUsuario,
} from '../types/usuarios';

export interface OpcaoUsuarioContrato {
  usuario: PerfilUsuario;
  papelContrato?: string;
  registroProfissional?: string;
  cargo?: string;
  vinculadoAoContrato: boolean;
}

interface SeletorUsuariosVinculadosProps {
  contratoId: string;
  valorSelecionado?: string;
  onSelecionarUsuario: (opcao: OpcaoUsuarioContrato | null) => void;
  rotulo?: string;
  placeholder?: string;
}

export default function SeletorUsuariosVinculados({
  contratoId,
  valorSelecionado = '',
  onSelecionarUsuario,
  rotulo = 'Selecionar usuário cadastrado / vinculado',
  placeholder = 'Escolha um usuário na lista...',
}: SeletorUsuariosVinculadosProps) {
  const opcoes = useMemo<OpcaoUsuarioContrato[]>(() => {
    const perfis = listarPerfisUsuario().filter((u) => u.ativo);
    const vinculos = listarVinculosContrato().filter(
      (v) => v.contratoId === contratoId && v.ativo
    );

    const mapaVinculoPorUsuario = new Map<string, string>();
    for (const v of vinculos) {
      const labelPapel =
        LABEL_PAPEL_CONTRATO[v.papelContrato as keyof typeof LABEL_PAPEL_CONTRATO] ??
        v.papelContrato;
      mapaVinculoPorUsuario.set(v.usuarioId, labelPapel);
    }

    const lista: OpcaoUsuarioContrato[] = perfis.map((u) => {
      const papel = mapaVinculoPorUsuario.get(u.id);
      return {
        usuario: u,
        papelContrato: papel,
        registroProfissional: u.registroProfissional?.trim() || '',
        cargo: u.cargo?.trim() || '',
        vinculadoAoContrato: Boolean(papel),
      };
    });

    return lista.sort((a, b) => {
      if (a.vinculadoAoContrato === b.vinculadoAoContrato) {
        return a.usuario.nomeCompleto.localeCompare(b.usuario.nomeCompleto);
      }
      return a.vinculadoAoContrato ? -1 : 1;
    });
  }, [contratoId]);

  return (
    <div className="space-y-1">
      <label className="block text-xs font-medium text-slate-600">{rotulo}</label>
      <select
        value={valorSelecionado}
        onChange={(e) => {
          const escolhido = opcoes.find((op) => op.usuario.id === e.target.value) ?? null;
          onSelecionarUsuario(escolhido);
        }}
        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#004A8F]/30 focus:border-[#004A8F]"
      >
        <option value="">{placeholder}</option>
        {opcoes.map((op) => {
          const tag = op.vinculadoAoContrato
            ? `Vinculado: ${op.papelContrato}`
            : LABEL_PERFIL_SISTEMA[op.usuario.perfil];
          const regInfo = op.registroProfissional ? ` · ${op.registroProfissional}` : '';
          return (
            <option key={op.usuario.id} value={op.usuario.id}>
              {op.usuario.nomeCompleto} — {tag}
              {regInfo}
            </option>
          );
        })}
      </select>
    </div>
  );
}
