import UsuariosTab from '../components/UsuariosTab';

export default function Usuarios() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Usuários e Vínculos com Contratos
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Cadastre perfis de acesso, registre dados profissionais e vincule usuários aos contratos.
        </p>
      </div>

      <UsuariosTab />
    </div>
  );
}
