export async function gerarPdfNotificacaoNC(params: {
  nc: NaoConformidade;
  contrato: Contrato;
  config: ConfiguracoesSistema;
}): Promise<void> {
  const { nc, contrato, config } = params;
  const doc = new jsPDF();

  let y = addHeader(
    doc,
    config,
    `NOTIFICAÇÃO DE NÃO CONFORMIDADE — ${nc.codigo}`,
    `Contrato ${contrato.numero} · ${contrato.contratada} (CNPJ ${contrato.cnpj})`
  );

  autoTable(doc, {
    startY: y + 2,
    theme: 'grid',
    styles: { fontSize: 9, cellPadding: 3 },
    body: [
      ['Título', nc.titulo],
      ['Origem / Gravidade', `${nc.origem} · Gravidade: ${nc.gravidade} · Status: ${nc.status}`],
      ['Abertura / Prazo Limite', `${formatDateBR(nc.dataRegistro)} · Limite: ${formatDateBR(nc.dataLimite)}`],
      ['Descrição Técnica', nc.descricao],
    ],
  });

  y = getLastTableY(doc, y + 40) + 8;

  const textoNotificacao =
    nc.textoNotificacao?.trim() ||
    [
      `Fato constatado: ${nc.descricao}`,
      `Cláusulas do Contrato e do Termo de Referência (Cláusula [nº a conferir no Contrato] / Item [nº a conferir no TR]): disposições aplicáveis às obrigações da contratada, execução dos serviços, prazos e sanções previstas no Contrato nº ${contrato.numero} e no Termo de Referência.`,
      `Prazo para correção e manifestação: até ${formatDateBR(nc.dataLimite)}.`,
      `Consequências e sanções cabíveis: o não atendimento no prazo estipulado ou a reincidência sujeitará a contratada às sanções contratuais previstas (advertência, multa, glosa, retenção/bloqueio e demais penalidades cabíveis).`,
    ].join('\n\n');

  const maxTextWidth = 176;
  const lineHeight = 4.2;
  const paragrafos = textoNotificacao.split('\n');
  const blocosJustificados: Array<{ linhas: string[]; altura: number }> = [];
  let totalLinhas = 0;

  for (const p of paragrafos) {
    if (!p.trim()) {
      blocosJustificados.push({ linhas: [''], altura: lineHeight * 0.8 });
      totalLinhas += 0.8;
    } else {
      const wrapped: string[] = doc.splitTextToSize(p, maxTextWidth);
      const alturaBloco = wrapped.length * lineHeight;
      blocosJustificados.push({ linhas: wrapped, altura: alturaBloco });
      totalLinhas += wrapped.length;
    }
  }

  const notifBoxH = Math.max(24, totalLinhas * lineHeight + 12);

  if (y + notifBoxH > 272) {
    doc.addPage();
    y = 20;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(0, 74, 143);
  doc.text('Notificação Formal — Cláusulas, Prazo e Consequências', 14, y);
  y += 4;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(14, y, 182, notifBoxH, 2, 2, 'FD');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);

  let cursorY = y + 6.5;
  for (const bloco of blocosJustificados) {
    if (bloco.linhas.length === 1 && bloco.linhas[0] === '') {
      cursorY += bloco.altura;
      continue;
    }

    for (let i = 0; i < bloco.linhas.length; i += 1) {
      const linhaAtual = bloco.linhas[i];
      const ehUltimaLinhaDoParagrafo = i === bloco.linhas.length - 1;
      const linhaCurta = linhaAtual.trim().split(/\s+/).length < 4;

      if (ehUltimaLinhaDoParagrafo || linhaCurta) {
        doc.text(linhaAtual, 17, cursorY, { align: 'left' });
      } else {
        doc.text(linhaAtual, 17, cursorY, { align: 'justify', maxWidth: maxTextWidth });
      }
      cursorY += lineHeight;
    }
  }

  y += notifBoxH + 8;

  if (nc.planoAcao) {
    if (y > 235) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('Plano de Ação Corretiva (5W2H)', 14, y);
    autoTable(doc, {
      startY: y + 3,
      theme: 'grid',
      styles: { fontSize: 8.5 },
      body: [
        ['O que (What)', nc.planoAcao.what],
        ['Por que (Why)', nc.planoAcao.why],
        ['Onde (Where)', nc.planoAcao.where],
        ['Quando (When)', nc.planoAcao.when],
        ['Quem (Who)', nc.planoAcao.who],
        ['Como (How)', nc.planoAcao.how],
        ['Quanto (How Much)', nc.planoAcao.howMuch],
      ],
    });
    y = getLastTableY(doc, y + 40) + 8;
  }

  if (y > 235) {
    doc.addPage();
    y = 20;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('Histórico de Tramitação', 14, y);
  autoTable(doc, {
    startY: y + 3,
    theme: 'striped',
    styles: { fontSize: 8.5 },
    headStyles: { fillColor: [0, 74, 143], textColor: [255, 255, 255] },
    head: [['Data', 'Responsável', 'Evento']],
    body: nc.historico.map((h) => [formatDateBR(h.data), h.usuario, h.descricao]),
  });

  y = getLastTableY(doc, y + 25);

  drawCamposAssinaturaFisica(
    doc,
    y,
    nc.assinaturas ?? [],
    [
      { nome: contrato.fiscal, cargo: 'Fiscal Notificante', registro: config.creaFiscal },
      { nome: contrato.contratada, cargo: 'Ciência da Contratada', registro: contrato.cnpj },
    ]
  );

  await saveAndDownloadPdf(doc, `notificacao-${nc.codigo}.pdf`);
}
