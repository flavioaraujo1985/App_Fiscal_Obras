import type { ConfiguracoesSistema, Contrato } from '../types';

export interface UsuarioContratoEmail {
  nome?: string;
  email?: string;
  papel?: string;
  contratoId?: string;
}

export function obterEmailsFiscaisEGestor(params: {
  contrato: Contrato;
  config: ConfiguracoesSistema;
  usuariosContrato?: UsuarioContratoEmail[];
}): string[] {
  const { contrato, config, usuariosContrato = [] } = params;
  const candidatos: Array<string | undefined> = [];

  for (const u of usuariosContrato) {
    if (!u.contratoId || u.contratoId === contrato.id) {
      const papel = (u.papel || '').toLowerCase();
      if (!papel || papel.includes('fiscal') || papel.includes('gestor')) {
        candidatos.push(u.email);
      }
    }
  }

  const ctrExtra = contrato as Contrato & {
    emailFiscal?: string;
    emailGestor?: string;
    emailsFiscais?: string[];
  };
  const cfgExtra = config as ConfiguracoesSistema & {
    emailFiscalPadrao?: string;
    emailGestorPadrao?: string;
  };

  candidatos.push(
    ctrExtra.emailFiscal,
    ctrExtra.emailGestor,
    ...(ctrExtra.emailsFiscais ?? []),
    cfgExtra.emailFiscalPadrao,
    cfgExtra.emailGestorPadrao
  );

  const validos = candidatos
    .map((e) => (e || '').trim().toLowerCase())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));

  return Array.from(new Set(validos));
}

export async function enviarRelatorioCompiladoPorEmail(params: {
  destinatarios: string[];
  assunto: string;
  mensagem: string;
  fileName: string;
  pdfBase64: string;
}): Promise<{ enviadoViaApi: boolean; fallbackMailto?: string }> {
  const { destinatarios, assunto, mensagem, fileName, pdfBase64 } = params;

  if (destinatarios.length === 0) {
    throw new Error('Nenhum e-mail válido encontrado para os fiscais ou gestor.');
  }

  const endpoint = (import.meta as unknown as { env?: Record<string, string> }).env
    ?.VITE_RELATORIO_EMAIL_ENDPOINT;

  if (endpoint) {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to: destinatarios,
        subject: assunto,
        text: mensagem,
        attachment: {
          filename: fileName,
          contentBase64: pdfBase64,
          contentType: 'application/pdf',
        },
      }),
    });

    if (!resp.ok) {
      const detalhe = await resp.text().catch(() => '');
      throw new Error(`Falha no envio do e-mail (${resp.status}): ${detalhe}`);
    }

    return { enviadoViaApi: true };
  }

  const mailtoUrl = `mailto:${encodeURIComponent(destinatarios.join(','))}?subject=${encodeURIComponent(
    assunto
  )}&body=${encodeURIComponent(`${mensagem}\n\nArquivo gerado: ${fileName}`)}`;

  window.open(mailtoUrl, '_blank', 'noopener,noreferrer');
  return { enviadoViaApi: false, fallbackMailto: mailtoUrl };
}
