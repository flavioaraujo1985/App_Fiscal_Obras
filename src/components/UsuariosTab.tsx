import {
  Edit3,
  Link2,
  Plus,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  alternarStatusVinculo,
  atualizarVinculoContrato,
  criarOuAtualizarPerfilUsuario,
  excluirPerfilUsuario,
  listarPerfisUsuario,
  listarVinculosContrato,
  removerVinculoContrato,
  vincularUsuarioAoContrato,
} from '../services/usuariosStorage';
import { useFiscalStore } from '../store/useFiscalStore';
import {
  LABEL_PAPEL_CONTRATO,
  LABEL_PERFIL_SISTEMA,
  type PapelContrato,
  type PerfilSistema,
  type PerfilUsuario,
  type VinculoContratoUsuario,
} from '../types/usuarios';
import { formatDateBR } from '../utils/engineering';
import ConfirmDialog from './ConfirmDialog';
import StatusTag from './StatusTag';

interface UsuariosTabProps {
  contratoFixoId?: string;
}

export default function UsuariosTab({ contratoFixoId }: UsuariosTabProps) {
  const { db, pushToast } = useFiscalStore();

  const [perfis, setPerfis] = useState<PerfilUsuario[]>(() => listarPerfisUsuario());
  const [vinculos, setVinculos] = useState<VinculoContratoUsuario[]>(() =>
    listarVinculosContrato()
  );

  // Filtros de usuários
  const [busca, setBusca] = useState('');
  const [filtroPerfil, setFiltroPerfil] = useState<'TODOS' | PerfilSistema>('TODOS');
  const [filtroStatus, setFiltroStatus] = useState<'TODOS' | 'ATIVOS' | 'INATIVOS'>('TODOS');

  // Formulário de usuário
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [nomeCompleto, setNomeCompleto] = useState('');
  const [email, setEmail] = useState('');
  const [perfil, setPerfil] = useState<PerfilSistema>('FISCAL');
  const [cargo, setCargo] = useState('');
  const [registroProfissional, setRegistroProfissional] = useState('');
  const [matricula, setMatricula] = useState('');
  const [lotacao, setLotacao] = useState('');
  const [portaria, setPortaria] = useState('');
  const [ativo, setAtivo] = useState(true);
  const [usuarioParaExcluir, setUsuarioParaExcluir] = useState<PerfilUsuario | null>(null);

  // Formulário de vínculo contrato <-> usuário
  const [contratoIdVinculo, setContratoIdVinculo] = useState<string>(
    contratoFixoId || db.contratos[0]?.id || ''
  );
  const [usuarioIdVinculo, setUsuarioIdVinculo] = useState<string>('');
  const [papelContrato, setPapelContrato] = useState<PapelContrato>('FISCAL_TITULAR');
  const [portariaDesignacao, setPortariaDesignacao] = useState('');
  const [dataInicioVinculo, setDataInicioVinculo] = useState('');
  const [dataFimVinculo, setDataFimVinculo] = useState('');
  const [vinculoParaExcluir, setVinculoParaExcluir] = useState<VinculoContratoUsuario | null>(
    null
  );

  // Edição de vínculo
  const [editVinculoTarget, setEditVinculoTarget] = useState<VinculoContratoUsuario | null>(null);
  const [evContratoId, setEvContratoId] = useState('');
  const [evUsuarioId, setEvUsuarioId] = useState('');
  const [evPapelContrato, setEvPapelContrato] = useState<PapelContrato>('FISCAL_TITULAR');
  const [evPortaria, setEvPortaria] = useState('');
  const [evDataInicio, setEvDataInicio] = useState('');
  const [evDataFim, setEvDataFim] = useState('');
  const [evAtivo, setEvAtivo] = useState(true);

  const limparFormularioUsuario = () => {
    setEditandoId(null);
    setNomeCompleto('');
    setEmail('');
    setPerfil('FISCAL');
    setCargo('');
    setRegistroProfissional('');
    setMatricula('');
    setLotacao('');
    setPortaria('');
    setAtivo(true);
  };

  const iniciarEdicaoUsuario = (u: PerfilUsuario) => {
    setEditandoId(u.id);
    setNomeCompleto(u.nomeCompleto);
    setEmail(u.email);
    setPerfil(u.perfil);
    setCargo(u.cargo ?? '');
    setRegistroProfissional(u.registroProfissional ?? '');
    setMatricula(u.matricula ?? '');
    setLotacao(u.lotacao ?? '');
    setPortaria(u.portaria ?? '');
    setAtivo(u.ativo);
  };

  const handleSalvarUsuario = (e: React.FormEvent) => {
    e.preventDefault();
    const res = criarOuAtualizarPerfilUsuario({
      id: editandoId ?? undefined,
      nomeCompleto,
      email,
      perfil,
      cargo,
      registroProfissional,
      matricula,
      lotacao,
      portaria: portaria.trim() || undefined,
      ativo,
    });

    if (!res.ok) {
      pushToast('error', res.erro || 'Não foi possível salvar o perfil.');
      return;
    }

    setPerfis(res.lista);
    if (!editandoId && res.perfil) {
      setUsuarioIdVinculo(res.perfil.id);
      if (res.perfil.portaria) {
        setPortariaDesignacao(res.perfil.portaria);
      }
    }
    pushToast(
      'success',
      editandoId
        ? 'Perfil de usuário atualizado com sucesso.'
        : 'Perfil de usuário cadastrado com sucesso.'
    );
    limparFormularioUsuario();
  };

  const handleConfirmarExcluirUsuario = () => {
    if (!usuarioParaExcluir) return;
    const res = excluirPerfilUsuario(usuarioParaExcluir.id);
    setUsuarioParaExcluir(null);
    if (!res.ok) {
      pushToast('error', res.erro || 'Não foi possível excluir o usuário.');
      return;
    }
    setPerfis(res.lista);
    setVinculos(listarVinculosContrato());
    if (usuarioIdVinculo === usuarioParaExcluir.id) {
      setUsuarioIdVinculo('');
    }
    pushToast('success', 'Usuário e vínculos removidos.');
  };

  const handleCriarVinculo = (e: React.FormEvent) => {
    e.preventDefault();
    const targetContratoId = contratoFixoId || contratoIdVinculo;
    const res = vincularUsuarioAoContrato({
      contratoId: targetContratoId,
      usuarioId: usuarioIdVinculo,
      papelContrato,
      portariaDesignacao,
      dataInicio: dataInicioVinculo || undefined,
      dataFim: dataFimVinculo || undefined,
      ativo: true,
    });

    if (!res.ok) {
      pushToast('error', res.erro || 'Não foi possível vincular o usuário ao contrato.');
      return;
    }

    setVinculos(res.lista);
    setPortariaDesignacao('');
    setDataInicioVinculo('');
    setDataFimVinculo('');
    pushToast('success', 'Usuário vinculado ao contrato com sucesso.');
  };

  const abrirEdicaoVinculo = (v: VinculoContratoUsuario) => {
    setEditVinculoTarget(v);
    setEvContratoId(v.contratoId);
    setEvUsuarioId(v.usuarioId);
    setEvPapelContrato(v.papelContrato);
    setEvPortaria(v.portariaDesignacao ?? '');
    setEvDataInicio(v.dataInicio ?? '');
    setEvDataFim(v.dataFim ?? '');
    setEvAtivo(v.ativo);
  };

  const handleSalvarEdicaoVinculo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editVinculoTarget) return;

    const res = atualizarVinculoContrato({
      id: editVinculoTarget.id,
      contratoId: contratoFixoId || evContratoId,
      usuarioId: evUsuarioId,
      papelContrato: evPapelContrato,
      portariaDesignacao: evPortaria || undefined,
      dataInicio: evDataInicio || undefined,
      dataFim: evDataFim || undefined,
      ativo: evAtivo,
    });

    if (!res.ok) {
      pushToast('error', res.erro || 'Não foi possível atualizar a vinculação.');
      return;
    }

    setVinculos(res.lista);
    setEditVinculoTarget(null);
    pushToast('success', 'Vinculação atualizada com sucesso.');
  };

  const handleToggleVinculo = (vinculoId: string) => {
    const atualizada = alternarStatusVinculo(vinculoId);
    setVinculos(atualizada);
    pushToast('success', 'Status do vínculo atualizado.');
  };

  const handleConfirmarRemoverVinculo = () => {
    if (!vinculoParaExcluir) return;
    const atualizada = removerVinculoContrato(vinculoParaExcluir.id);
    setVinculos(atualizada);
    setVinculoParaExcluir(null);
    pushToast('success', 'Vínculo removido.');
  };

  const perfisFiltrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return perfis.filter((u) => {
      if (filtroPerfil !== 'TODOS' && u.perfil !== filtroPerfil) return false;
      if (filtroStatus === 'ATIVOS' && !u.ativo) return false;
      if (filtroStatus === 'INATIVOS' && u.ativo) return false;
      if (!termo) return true;
      return (
        u.nomeCompleto.toLowerCase().includes(termo) ||
        u.email.toLowerCase().includes(termo) ||
        (u.cargo ?? '').toLowerCase().includes(termo) ||
        (u.matricula ?? '').toLowerCase().includes(termo) ||
        (u.lotacao ?? '').toLowerCase().includes(termo) ||
        (u.portaria ?? '').toLowerCase().includes(termo)
      );
    });
  }, [perfis, busca, filtroPerfil, filtroStatus]);

  const vinculosFiltrados = useMemo(() => {
    const filtroContrato = contratoFixoId || '';
    return vinculos.filter((v) => (!filtroContrato ? true : v.contratoId === filtroContrato));
  }, [vinculos, contratoFixoId]);

  const mapaUsuarios = useMemo(() => {
    const map = new Map<string, PerfilUsuario>();
    for (const u of perfis) map.set(u.id, u);
    return map;
  }, [perfis]);

  const mapaContratos = useMemo(() => {
    const map = new Map<string, { numero: string; contratada: string; objeto: string }>();
    for (const c of db.contratos) {
      map.set(c.id, { numero: c.numero, contratada: c.contratada, objeto: c.objeto });
    }
    return map;
  }, [db.contratos]);

  return (
    <div className="space-y-6">
      {/* Resumo rápido */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Usuários Cadastrados</div>
          <div className="text-xl font-bold font-mono text-slate-900 mt-1">{perfis.length}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Usuários Ativos</div>
          <div className="text-xl font-bold font-mono text-emerald-700 mt-1">
            {perfis.filter((u) => u.ativo).length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">
            {contratoFixoId ? 'Vínculos neste Contrato' : 'Vínculos com Contratos'}
          </div>
          <div className="text-xl font-bold font-mono text-[#004A8F] mt-1">
            {vinculosFiltrados.length}
          </div>
        </div>
      </div>

      {/* Seção 1: Cadastro / Edição de Perfil de Usuário */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-[#004A8F]" />
            <h2 className="text-base font-semibold text-slate-900">
              {editandoId ? 'Editar Perfil de Usuário' : 'Cadastrar Perfil de Usuário'}
            </h2>
          </div>
          {editandoId && (
            <button
              type="button"
              onClick={limparFormularioUsuario}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900"
            >
              <X className="w-3.5 h-3.5" />
              <span>Cancelar edição</span>
            </button>
          )}
        </div>

        <form onSubmit={handleSalvarUsuario} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Nome Completo *
            </label>
            <input
              required
              value={nomeCompleto}
              onChange={(e) => setNomeCompleto(e.target.value)}
              placeholder="Ex.: Flávio José de Araújo"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Perfil de Acesso *
            </label>
            <select
              value={perfil}
              onChange={(e) => setPerfil(e.target.value as PerfilSistema)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="ADMIN">Administrador</option>
              <option value="GESTOR">Gestor</option>
              <option value="FISCAL">Fiscal de Obra/Contrato</option>
              <option value="VISUALIZADOR">Visualizador</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              E-mail Institucional *
            </label>
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nome@instituicao.gov.br"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Cargo / Função</label>
            <input
              value={cargo}
              onChange={(e) => setCargo(e.target.value)}
              placeholder="Ex.: Técnico em Edificações / Engenheiro"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Registro Profissional (CREA / CRT)
            </label>
            <input
              value={registroProfissional}
              onChange={(e) => setRegistroProfissional(e.target.value)}
              placeholder="Ex.: CRT-RN 123456"
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Matrícula</label>
            <input
              value={matricula}
              onChange={(e) => setMatricula(e.target.value)}
              placeholder="Ex.: 001234-5"
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Unidade / Lotação
            </label>
            <input
              value={lotacao}
              onChange={(e) => setLotacao(e.target.value)}
              placeholder="Ex.: Regional Seridó / Caicó"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Portaria / Designação
            </label>
            <input
              value={portaria}
              onChange={(e) => setPortaria(e.target.value)}
              placeholder="Ex.: Portaria nº 045/2026"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>

          <div className="flex items-end pb-1 sm:col-span-3">
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={ativo}
                onChange={(e) => setAtivo(e.target.checked)}
                className="rounded border-slate-300 text-[#004A8F] focus:ring-[#004A8F]"
              />
              <span>Usuário ativo</span>
            </label>
          </div>

          <div className="sm:col-span-3 flex justify-end gap-2 pt-2 border-t border-slate-100">
            {editandoId && (
              <button
                type="button"
                onClick={limparFormularioUsuario}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
              >
                Limpar
              </button>
            )}
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970]"
            >
              <UserCheck className="w-4 h-4" />
              <span>{editandoId ? 'Salvar Alterações' : 'Cadastrar Usuário'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Seção 2: Lista de Usuários */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-slate-700" />
            <h3 className="text-sm font-semibold text-slate-900">
              Perfis Cadastrados ({perfisFiltrados.length})
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar nome, e-mail, lotação..."
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md"
              />
            </div>

            <select
              value={filtroPerfil}
              onChange={(e) => setFiltroPerfil(e.target.value as 'TODOS' | PerfilSistema)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            >
              <option value="TODOS">Todos os perfis</option>
              <option value="ADMIN">Administrador</option>
              <option value="GESTOR">Gestor</option>
              <option value="FISCAL">Fiscal</option>
              <option value="VISUALIZADOR">Visualizador</option>
            </select>

            <select
              value={filtroStatus}
              onChange={(e) =>
                setFiltroStatus(e.target.value as 'TODOS' | 'ATIVOS' | 'INATIVOS')
              }
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            >
              <option value="TODOS">Todos os status</option>
              <option value="ATIVOS">Ativos</option>
              <option value="INATIVOS">Inativos</option>
            </select>
          </div>
        </div>

        {perfisFiltrados.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-md">
            Nenhum perfil de usuário encontrado. Cadastre um usuário acima para começar.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
            {perfisFiltrados.map((u) => (
              <div
                key={u.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">{u.nomeCompleto}</span>
                    <StatusTag label={LABEL_PERFIL_SISTEMA[u.perfil]} tone="info" />
                    <StatusTag
                      label={u.ativo ? 'ATIVO' : 'INATIVO'}
                      tone={u.ativo ? 'success' : 'neutral'}
                    />
                  </div>
                  <div className="text-xs text-slate-600">
                    {u.email}
                    {u.cargo ? ` · ${u.cargo}` : ''}
                    {u.registroProfissional ? ` · ${u.registroProfissional}` : ''}
                    {u.matricula ? ` · Mat. ${u.matricula}` : ''}
                    {u.lotacao ? ` · ${u.lotacao}` : ''}
                    {u.portaria ? ` · ${u.portaria}` : ''}
                  </div>
                </div>

                <div className="flex items-center gap-1 self-start sm:self-center">
                  <button
                    type="button"
                    onClick={() => iniciarEdicaoUsuario(u)}
                    className="p-1.5 text-slate-400 hover:text-[#004A8F] rounded"
                    aria-label="Editar usuário"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setUsuarioParaExcluir(u)}
                    className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                    aria-label="Excluir usuário"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Seção 3: Vincular Usuários a Contratos */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Link2 className="w-4 h-4 text-[#00897B]" />
          <h3 className="text-base font-semibold text-slate-900">
            Vincular Usuário a Contrato
          </h3>
        </div>

        <form onSubmit={handleCriarVinculo} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {!contratoFixoId && (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Contrato *</label>
              <select
                required
                value={contratoIdVinculo}
                onChange={(e) => setContratoIdVinculo(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
              >
                <option value="">Selecione um contrato...</option>
                {db.contratos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.numero} — {c.contratada}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Usuário *</label>
            <select
              required
              value={usuarioIdVinculo}
              onChange={(e) => {
                const novoId = e.target.value;
                setUsuarioIdVinculo(novoId);
                const perfilSelecionado = mapaUsuarios.get(novoId);
                if (perfilSelecionado?.portaria && !portariaDesignacao.trim()) {
                  setPortariaDesignacao(perfilSelecionado.portaria);
                }
              }}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="">Selecione um usuário...</option>
              {perfis
                .filter((u) => u.ativo)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nomeCompleto} ({LABEL_PERFIL_SISTEMA[u.perfil]})
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Papel no Contrato *
            </label>
            <select
              value={papelContrato}
              onChange={(e) => setPapelContrato(e.target.value as PapelContrato)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="FISCAL_TITULAR">Fiscal Titular</option>
              <option value="FISCAL_SUBSTITUTO">Fiscal Substituto</option>
              <option value="GESTOR_CONTRATO">Gestor do Contrato</option>
              <option value="VISUALIZADOR">Visualizador</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Portaria / Designação
            </label>
            <input
              value={portariaDesignacao}
              onChange={(e) => setPortariaDesignacao(e.target.value)}
              placeholder="Ex.: Portaria nº 045/2026"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Início do Vínculo
            </label>
            <input
              type="date"
              value={dataInicioVinculo}
              onChange={(e) => setDataInicioVinculo(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Fim do Vínculo</label>
            <input
              type="date"
              value={dataFimVinculo}
              onChange={(e) => setDataFimVinculo(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
            />
          </div>

          <div className="sm:col-span-3 flex justify-end">
            <button
              type="submit"
              disabled={perfis.filter((u) => u.ativo).length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#00897B] rounded-md hover:bg-[#007367] disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>Vincular ao Contrato</span>
            </button>
          </div>
        </form>

        {/* Lista de vínculos */}
        <div className="pt-2">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
            Vínculos Registrados ({vinculosFiltrados.length})
          </h4>
          {vinculosFiltrados.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-md">
              Nenhum vínculo usuário–contrato registrado ainda.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
              {vinculosFiltrados.map((v) => {
                const usr = mapaUsuarios.get(v.usuarioId);
                const ctr = mapaContratos.get(v.contratoId);
                return (
                  <div
                    key={v.id}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">
                          {usr ? usr.nomeCompleto : 'Usuário não encontrado'}
                        </span>
                        <StatusTag label={LABEL_PAPEL_CONTRATO[v.papelContrato]} tone="info" />
                        <StatusTag
                          label={v.ativo ? 'VÍNCULO ATIVO' : 'INATIVO'}
                          tone={v.ativo ? 'success' : 'neutral'}
                        />
                      </div>
                      <div className="text-xs text-slate-600">
                        Contrato:{' '}
                        <span className="font-mono font-medium text-slate-800">
                          {ctr ? `${ctr.numero} (${ctr.contratada})` : v.contratoId}
                        </span>
                        {v.portariaDesignacao ? ` · ${v.portariaDesignacao}` : ''}
                        {v.dataInicio || v.dataFim
                          ? ` · Vigência: ${v.dataInicio ? formatDateBR(v.dataInicio) : '—'} a ${
                              v.dataFim ? formatDateBR(v.dataFim) : '—'
                            }`
                          : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 self-start sm:self-center">
                      <button
                        type="button"
                        onClick={() => abrirEdicaoVinculo(v)}
                        className="p-1.5 text-slate-400 hover:text-[#004A8F] rounded"
                        aria-label="Editar vinculação"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleVinculo(v.id)}
                        className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                      >
                        {v.ativo ? 'Inativar' : 'Ativar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setVinculoParaExcluir(v)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                        aria-label="Remover vínculo"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Modal de Edição de Vinculação */}
      {editVinculoTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-xl w-full p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h2 className="text-base font-bold text-slate-900">
                Editar Vinculação de Contrato
              </h2>
              <button
                type="button"
                onClick={() => setEditVinculoTarget(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSalvarEdicaoVinculo} className="space-y-4">
              {!contratoFixoId && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Contrato *
                  </label>
                  <select
                    required
                    value={evContratoId}
                    onChange={(e) => setEvContratoId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                  >
                    {db.contratos.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.numero} — {c.contratada}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Usuário *
                  </label>
                  <select
                    required
                    value={evUsuarioId}
                    onChange={(e) => setEvUsuarioId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                  >
                    {perfis.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.nomeCompleto} ({LABEL_PERFIL_SISTEMA[u.perfil]})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Papel no Contrato *
                  </label>
                  <select
                    value={evPapelContrato}
                    onChange={(e) => setEvPapelContrato(e.target.value as PapelContrato)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                  >
                    <option value="FISCAL_TITULAR">Fiscal Titular</option>
                    <option value="FISCAL_SUBSTITUTO">Fiscal Substituto</option>
                    <option value="GESTOR_CONTRATO">Gestor do Contrato</option>
                    <option value="VISUALIZADOR">Visualizador</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Portaria / Designação
                </label>
                <input
                  value={evPortaria}
                  onChange={(e) => setEvPortaria(e.target.value)}
                  placeholder="Ex.: Portaria nº 045/2026"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Início do Vínculo
                  </label>
                  <input
                    type="date"
                    value={evDataInicio}
                    onChange={(e) => setEvDataInicio(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Fim do Vínculo
                  </label>
                  <input
                    type="date"
                    value={evDataFim}
                    onChange={(e) => setEvDataFim(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              <div>
                <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={evAtivo}
                    onChange={(e) => setEvAtivo(e.target.checked)}
                    className="rounded border-slate-300 text-[#004A8F] focus:ring-[#004A8F]"
                  />
                  <span>Vínculo ativo</span>
                </label>
              </div>

              <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditVinculoTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-[#004A8F] rounded-md hover:bg-[#003970]"
                >
                  Salvar Alterações
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(usuarioParaExcluir)}
        destructive
        title="Excluir Perfil de Usuário"
        description={
          usuarioParaExcluir
            ? `Deseja excluir o perfil de ${usuarioParaExcluir.nomeCompleto} (${usuarioParaExcluir.email})? Os vínculos deste usuário com contratos também serão removidos.`
            : ''
        }
        confirmLabel="Excluir Usuário"
        onCancel={() => setUsuarioParaExcluir(null)}
        onConfirm={handleConfirmarExcluirUsuario}
      />

      <ConfirmDialog
        open={Boolean(vinculoParaExcluir)}
        destructive
        title="Remover Vínculo com Contrato"
        description="Deseja remover este vínculo entre o usuário e o contrato?"
        confirmLabel="Remover Vínculo"
        onCancel={() => setVinculoParaExcluir(null)}
        onConfirm={handleConfirmarRemoverVinculo}
      />
    </div>
  );
}
