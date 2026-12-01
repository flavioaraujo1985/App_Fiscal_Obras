import type { ConfiguracoesSistema, Contrato } from '../types';

export interface UsuarioContratoEmail {
  id?: string;
  nome?: string;
  email?: string;
  emailSecundario?: string;
  emailAlternativo?: string;
  emailOutlook?: string;
  emailGmail?: string;
  emails?: string[];
  papel?: string;
  funcao?: string;
  perfil?: string;
  contratoId?: string;
  contrato_id?: string;
}

const REGEX_EMAIL_SIMPLES = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function extrairEmailsDeValor(valor: unknown, destino: string[]): void {
  if (!valor) return;

  if (Array.isArray(valor)) {
    for (const item of valor) {
      extrairEmailsDeValor(item, destino);
    }
    return;
  }

  if (typeof valor === 'string') {
    const partes = valor
      .split(/[\s,;|\n\r]+/g)
      .map((p) => p.trim().toLowerCase())
      .filter(Boolean);
    for (const parte of partes) {
      const limpo = parte.replace(/^[<("']+|[>)"']+$/g, '');
      if (REGEX_EMAIL_SIMPLES.test(limpo)) {
        destino.push(limpo);
      }
    }
    return;
  }

  if (typeof valor === 'object') {
    const obj = valor as Record<string, unknown>;
    for (const [chave, val] of Object.entries(obj)) {
      if (
        chave.toLowerCase().includes('email') ||
        chave.toLowerCase().includes('mail') ||
        Array.isArray(val)
      ) {
        extrairEmailsDeValor(val, destino);
      }
    }
  }
}

export function obterEmailsFiscaisEGestor(params: {
  contrato: Contrato;
  config: ConfiguracoesSistema;
  usuariosContrato?: UsuarioContratoEmail[];
}): string[] {
  const { contrato, config, usuariosContrato = [] } = params;
  const encontrados: string[] = [];

  for (const u of usuariosContrato) {
    const uRec = u as unknown as Record<string, unknown>;
    const vinculoContrato = u.contratoId ?? (uRec.contrato_id as string | undefined);

    if (vinculoContrato && vinculoContrato !== contrato.id) {
      continue;
    }

    const papelTexto = String(
      u.papel ?? u.funcao ?? u.perfil ?? uRec.role ?? ''
    ).toLowerCase();

    const ehFiscalOuGestorOuSemPapel =
      !papelTexto ||
      papelTexto.includes('fiscal') ||
      papelTexto.includes('gestor') ||
      papelTexto.includes('equipe') ||
      papelTexto.includes('suplente') ||
      papelTexto.includes('usuario') ||
      papelTexto.includes('usuário');

    if (!ehFiscalOuGestorOuSemPapel) {
      continue;
    }

    extrairEmailsDeValor(u.email, encontrados);
    extrairEmailsDeValor(u.emailSecundario, encontrados);
    extrairEmailsDeValor(u.emailAlternativo, encontrados);
    extrairEmailsDeValor(u.emailOutlook, encontrados);
    extrairEmailsDeValor(u.emailGmail, encontrados);
    extrairEmailsDeValor(u.emails, encontrados);
    extrairEmailsDeValor(uRec.email_principal, encontrados);
    extrairEmailsDeValor(uRec.email_secundario, encontrados);
    extrairEmailsDeValor(uRec.email_outlook, encontrados);
    extrairEmailsDeValor(uRec.email_gmail, encontrados);
    extrairEmailsDeValor(uRec.emails, encontrados);
  }

  extrairEmailsDeValor(contrato, encontrados);
  extrairEmailsDeValor(config, encontrados);

  return Array.from(new Set(encontrados));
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
