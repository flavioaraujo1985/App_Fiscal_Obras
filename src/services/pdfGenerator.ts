import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { PDFDocument } from 'pdf-lib';
import type {
  Aditivo,
  AssinaturaEletronica,
  AvaliacaoDesempenho,
  ConfiguracoesSistema,
  Contrato,
  DiarioObra,
  FiscalDatabase,
  Garantia,
  Medicao,
  NaoConformidade,
  ProcessoPagamentoGEFISPAG,
  TermoRecebimento,
} from '../types';
import {
  type RegistroParalisacao,
  adicionarDiasIso,
  calcularResumoParalisacoes,
} from '../utils/contratoPrazos';
import {
  calcularAvaliacaoDesempenho,
  calcularSaldoContrato,
  calcularScoreContratada,
  formatCurrencyBR,
  formatDateBR,
  formatNumberBR,
  toRomanNumeral,
} from '../utils/engineering';
import { formatDateTimeBR } from '../utils/signature';
import { deviceStorage, extractLocalFileId, isLocalFileUrl } from './deviceStorage';

export interface FotoPdfItem {
  id: string;
  url: string;
  categoria: string;
  descricao: string;
  dataHora: string;
  latitude: number;
  longitude: number;
  origem?: string;
  contratoNumero?: string;
}

export interface RelatorioCompiladoMedicaoParams {
  db: FiscalDatabase;
  contrato: Contrato;
  medicao: Medicao;
  aditivos?: Aditivo[];
  avaliacoes?: AvaliacaoDesempenho[];
  ncs?: NaoConformidade[];
  diarios?: DiarioObra[];
  processosGefispag?: ProcessoPagamentoGEFISPAG[];
  recebimentos?: TermoRecebimento[];
  paralisacoes?: RegistroParalisacao[];
  destinatariosEmails: string[];
}

export interface RelatorioCompiladoMedicaoResultado {
  blob: Blob;
  base64: string;
  fileName: string;
  destinatarios: string[];
}

interface DocumentoEvidenciaPdfItem {
  id: string;
  tipoRotulo: string;
  descricao: string;
  data: string;
  referenciaArquivo: string;
  localFileId?: string;
  nomeArquivo?: string;
}

interface PontoMapaFoto {
  indice: number;
  rotulo: string;
  latitude: number;
  longitude: number;
  categoria: string;
  descricao: string;
  dataHora: string;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Falha ao converter PDF para base64'));
    reader.readAsDataURL(blob);
  });
}

function temCoordenadasValidas(lat: number, lng: number): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    (lat !== 0 || lng !== 0)
  );
}

function latLngToWorldPixel(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const tileSize = 256;
  const scale = tileSize * Math.pow(2, zoom);
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const x = ((lng + 180) / 360) * scale;
  const rad = (clampedLat * Math.PI) / 180;
  const y =
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * scale;
  return { x, y };
}

function worldPixelToLatLng(x: number, y: number, zoom: number): { lat: number; lng: number } {
  const tileSize = 256;
  const scale = tileSize * Math.pow(2, zoom);
  const lng = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lat, lng };
}

function escolherZoomOsm(
  minLat: number,
  maxLat: number,
  minLng: number,
  maxLng: number,
  targetW: number,
  targetH: number
): number {
  const safeMinLat = Math.max(-85.05112878, Math.min(85.05112878, minLat));
  const safeMaxLat = Math.max(-85.05112878, Math.min(85.05112878, maxLat));

  for (let z = 18; z >= 10; z -= 1) {
    const p1 = latLngToWorldPixel(safeMaxLat, minLng, z);
    const p2 = latLngToWorldPixel(safeMinLat, maxLng, z);
    const spanX = Math.abs(p2.x - p1.x);
    const spanY = Math.abs(p2.y - p1.y);
    if (spanX <= targetW * 0.65 && spanY <= targetH * 0.65) {
      return z;
    }
  }
  return 16;
}

function carregarTileOsm(z: number, x: number, y: number): Promise<HTMLImageElement | null> {
  const maxTile = Math.pow(2, z);
  const wrappedX = ((x % maxTile) + maxTile) % maxTile;
  if (y < 0 || y >= maxTile) return Promise.resolve(null);

  const subDomains = ['a', 'b', 'c'];
  const sub = subDomains[Math.abs(wrappedX + y) % subDomains.length];
  const url = `https://${sub}.tile.openstreetmap.org/${z}/${wrappedX}/${y}.png`;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => {
      resolve(null);
    }, 3500);

    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

async function gerarImagemMapaPontosGps(
  fotos: FotoPdfItem[]
): Promise<{ dataUrl: string; pontos: PontoMapaFoto[] } | null> {
  const pontos: PontoMapaFoto[] = [];
  fotos.forEach((f, idx) => {
    const lat = Number(f.latitude);
    const lng = Number(f.longitude);
    if (temCoordenadasValidas(lat, lng)) {
      const numeroStr = (idx + 1).toString().padStart(2, '0');
      pontos.push({
        indice: idx + 1,
        rotulo: numeroStr,
        latitude: lat,
        longitude: lng,
        categoria: f.categoria,
        descricao: f.descricao,
        dataHora: f.dataHora,
      });
    }
  });

  if (pontos.length === 0) return null;

  const width = 1200;
  const height = 560;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const padLeft = 82;
  const padRight = 28;
  const padTop = 44;
  const padBottom = 56;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  let minLat = pontos[0].latitude;
  let maxLat = pontos[0].latitude;
  let minLng = pontos[0].longitude;
  let maxLng = pontos[0].longitude;

  for (const p of pontos) {
    if (p.latitude < minLat) minLat = p.latitude;
    if (p.latitude > maxLat) maxLat = p.latitude;
    if (p.longitude < minLng) minLng = p.longitude;
    if (p.longitude > maxLng) maxLng = p.longitude;
  }

  const minSpan = 0.002;
  const spanLat = Math.max(maxLat - minLat, minSpan);
  const spanLng = Math.max(maxLng - minLng, minSpan);
  const midLat = (minLat + maxLat) / 2;
  const midLng = (minLng + maxLng) / 2;

  const zoom = escolherZoomOsm(
    midLat - spanLat / 2,
    midLat + spanLat / 2,
    midLng - spanLng / 2,
    midLng + spanLng / 2,
    plotW,
    plotH
  );

  const centerWorld = latLngToWorldPixel(midLat, midLng, zoom);
  const ptWorldCoords = pontos.map((p) => latLngToWorldPixel(p.latitude, p.longitude, zoom));

  let minWX = ptWorldCoords[0].x;
  let maxWX = ptWorldCoords[0].x;
  let minWY = ptWorldCoords[0].y;
  let maxWY = ptWorldCoords[0].y;

  for (const pw of ptWorldCoords) {
    if (pw.x < minWX) minWX = pw.x;
    if (pw.x > maxWX) maxWX = pw.x;
    if (pw.y < minWY) minWY = pw.y;
    if (pw.y > maxWY) maxWY = pw.y;
  }

  const minWorldSpan = 260;
  const dataSpanW = Math.max(maxWX - minWX, minWorldSpan) * 1.45;
  const dataSpanH = Math.max(maxWY - minWY, minWorldSpan) * 1.45;

  const pxPerWorld = Math.min(plotW / dataSpanW, plotH / dataSpanH);
  const visibleWorldW = plotW / pxPerWorld;
  const visibleWorldH = plotH / pxPerWorld;

  const topLeftWorld = {
    x: centerWorld.x - visibleWorldW / 2,
    y: centerWorld.y - visibleWorldH / 2,
  };
  const bottomRightWorld = {
    x: centerWorld.x + visibleWorldW / 2,
    y: centerWorld.y + visibleWorldH / 2,
  };

  const boundTopLeft = worldPixelToLatLng(topLeftWorld.x, topLeftWorld.y, zoom);
  const boundBottomRight = worldPixelToLatLng(bottomRightWorld.x, bottomRightWorld.y, zoom);

  const toCanvasFromWorld = (wx: number, wy: number) => ({
    x: padLeft + (wx - topLeftWorld.x) * pxPerWorld,
    y: padTop + (wy - topLeftWorld.y) * pxPerWorld,
  });

  const toCanvasFromLatLng = (lat: number, lng: number) => {
    const pw = latLngToWorldPixel(lat, lng, zoom);
    return toCanvasFromWorld(pw.x, pw.y);
  };

  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.beginPath();
  ctx.rect(padLeft, padTop, plotW, plotH);
  ctx.clip();

  ctx.fillStyle = '#E5E7EB';
  ctx.fillRect(padLeft, padTop, plotW, plotH);

  const tileSize = 256;
  const minTileX = Math.floor(topLeftWorld.x / tileSize);
  const maxTileX = Math.floor(bottomRightWorld.x / tileSize);
  const minTileY = Math.floor(topLeftWorld.y / tileSize);
  const maxTileY = Math.floor(bottomRightWorld.y / tileSize);

  const tileTasks: Array<{ tx: number; ty: number; promise: Promise<HTMLImageElement | null> }> = [];
  for (let ty = minTileY; ty <= maxTileY; ty += 1) {
    for (let tx = minTileX; tx <= maxTileX; tx += 1) {
      tileTasks.push({
        tx,
        ty,
        promise: carregarTileOsm(zoom, tx, ty),
      });
    }
  }

  let tilesCarregados = 0;
  const tileResults = await Promise.all(tileTasks.map((t) => t.promise));

  tileTasks.forEach((task, idx) => {
    const img = tileResults[idx];
    const wStartX = task.tx * tileSize;
    const wStartY = task.ty * tileSize;
    const cPos = toCanvasFromWorld(wStartX, wStartY);
    const cW = tileSize * pxPerWorld;
    const cH = tileSize * pxPerWorld;

    if (img) {
      tilesCarregados += 1;
      ctx.drawImage(img, cPos.x, cPos.y, cW + 0.6, cH + 0.6);
    } else {
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(cPos.x, cPos.y, cW, cH);
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1;
      ctx.strokeRect(cPos.x, cPos.y, cW, cH);
    }
  });

  if (tilesCarregados === 0) {
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(padLeft, padTop, plotW, plotH);
  }

  ctx.restore();

  const linhasGrade = 5;
  ctx.font = '600 12.5px monospace';
  ctx.textBaseline = 'middle';

  for (let i = 0; i <= linhasGrade; i += 1) {
    const frac = i / linhasGrade;
    const gy = padTop + frac * plotH;
    const wy = topLeftWorld.y + frac * visibleWorldH;
    const latVal = worldPixelToLatLng(centerWorld.x, wy, zoom).lat;

    ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padLeft, gy);
    ctx.lineTo(padLeft + plotW, gy);
    ctx.stroke();

    ctx.fillStyle = '#334155';
    ctx.textAlign = 'right';
    ctx.fillText(latVal.toFixed(5), padLeft - 8, gy);
  }

  ctx.textBaseline = 'top';
  for (let j = 0; j <= linhasGrade; j += 1) {
    const frac = j / linhasGrade;
    const gx = padLeft + frac * plotW;
    const wx = topLeftWorld.x + frac * visibleWorldW;
    const lngVal = worldPixelToLatLng(wx, centerWorld.y, zoom).lng;

    ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(gx, padTop);
    ctx.lineTo(gx, padTop + plotH);
    ctx.stroke();

    ctx.fillStyle = '#334155';
    ctx.textAlign = 'center';
    ctx.fillText(lngVal.toFixed(5), gx, padTop + plotH + 8);
  }

  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(padLeft, padTop, plotW, plotH);

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `MAPA OPENSTREETMAP · ${pontos.length} PONTO(S) GEORREFERENCIADO(S) (Z${zoom})`,
    padLeft,
    20
  );

  const metrosPorPixel =
    (156543.03392 * Math.cos((midLat * Math.PI) / 180)) / (Math.pow(2, zoom) * pxPerWorld);
  const escalaAlvoMetros = [20, 50, 100, 200, 500, 1000, 2000].reduce((prev, curr) => {
    const pxCurr = curr / Math.max(metrosPorPixel, 0.001);
    const pxPrev = prev / Math.max(metrosPorPixel, 0.001);
    return Math.abs(pxCurr - 140) < Math.abs(pxPrev - 140) ? curr : prev;
  });
  const escalaLarguraPx = Math.max(40, Math.min(260, escalaAlvoMetros / Math.max(metrosPorPixel, 0.001)));
  const scaleBarX = padLeft + 14;
  const scaleBarY = padTop + plotH - 18;

  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.fillRect(scaleBarX - 6, scaleBarY - 18, escalaLarguraPx + 12, 24);
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(scaleBarX, scaleBarY - 5);
  ctx.lineTo(scaleBarX, scaleBarY);
  ctx.lineTo(scaleBarX + escalaLarguraPx, scaleBarY);
  ctx.lineTo(scaleBarX + escalaLarguraPx, scaleBarY - 5);
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 11.5px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  const rotuloEscala =
    escalaAlvoMetros >= 1000 ? `${escalaAlvoMetros / 1000} km` : `${escalaAlvoMetros} m`;
  ctx.fillText(rotuloEscala, scaleBarX + escalaLarguraPx / 2, scaleBarY - 2);

  const northX = padLeft + plotW - 24;
  const northY = padTop + 26;
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(northX, northY, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#004A8F';
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', northX, northY - 2);
  ctx.beginPath();
  ctx.moveTo(northX, northY - 12);
  ctx.lineTo(northX - 4, northY - 6);
  ctx.lineTo(northX + 4, northY - 6);
  ctx.closePath();
  ctx.fill();

  if (pontos.length > 1) {
    ctx.strokeStyle = '#004A8F';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    pontos.forEach((p, idx) => {
      const pos = toCanvasFromLatLng(p.latitude, p.longitude);
      if (idx === 0) ctx.moveTo(pos.x, pos.y);
      else ctx.lineTo(pos.x, pos.y);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }

  pontos.forEach((p, idx) => {
    const pos = toCanvasFromLatLng(p.latitude, p.longitude);
    const radius = 15;

    ctx.fillStyle = 'rgba(0, 74, 143, 0.22)';
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, radius + 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#004A8F';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(p.rotulo, pos.x, pos.y + 0.5);

    const labelText = `F${p.rotulo}`;
    const offsetX = idx % 2 === 0 ? 19 : -19;
    const offsetY = idx % 2 === 0 ? -14 : 16;

    ctx.font = 'bold 12px monospace';
    ctx.textAlign = offsetX > 0 ? 'left' : 'right';
    const textW = ctx.measureText(labelText).width;
    const boxX = offsetX > 0 ? pos.x + offsetX - 2 : pos.x + offsetX - textW - 2;
    const boxY = pos.y + offsetY - 7;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.fillRect(boxX, boxY, textW + 4, 14);

    ctx.fillStyle = '#0F172A';
    ctx.fillText(labelText, pos.x + offsetX, pos.y + offsetY);
  });

  ctx.fillStyle = '#475569';
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `© OpenStreetMap contributors · WGS84 (${boundBottomRight.lat.toFixed(4)}..${boundTopLeft.lat.toFixed(4)}, ${boundTopLeft.lng.toFixed(4)}..${boundBottomRight.lng.toFixed(4)})`,
    padLeft,
    height - 14
  );

  return {
    dataUrl: canvas.toDataURL('image/png'),
    pontos,
  };
}

async function drawMapaPontosGpsBlock(
  doc: jsPDF,
  startY: number,
  fotos: FotoPdfItem[],
  maxContentY = 278
): Promise<number> {
  const mapa = await gerarImagemMapaPontosGps(fotos);
  if (!mapa) return startY;

  let y = startY + 8;
  const imgX = 14;
  const imgW = 182;
  const imgH = (imgW * 560) / 1200;

  if (y + imgH + 10 > maxContentY) {
    doc.addPage();
    y = 20;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(0, 74, 143);
  doc.text(
    `MAPA OPENSTREETMAP · PONTOS GEORREFERENCIADOS (${mapa.pontos.length} ponto(s))`,
    14,
    y
  );
  y += 4;

  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(imgX, y, imgW, imgH, 2, 2, 'S');
  doc.addImage(mapa.dataUrl, 'PNG', imgX + 0.5, y + 0.5, imgW - 1, imgH - 1);

  return y + imgH + 4;
}

function ordenarParalisacoesPdf(lista: RegistroParalisacao[]): RegistroParalisacao[] {
  return [...lista].sort((a, b) => {
    const cmpData = (a.data || '').localeCompare(b.data || '');
    if (cmpData !== 0) return cmpData;
    return (a.criadoEm || '').localeCompare(b.criadoEm || '');
  });
}

function obterParalisacoesContratoLocal(contratoId: string): RegistroParalisacao[] {
  try {
    const raw = localStorage.getItem('fiscalobra_paralisacoes_v1');
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Record<string, RegistroParalisacao[]>;
    const lista = Array.isArray(parsed[contratoId]) ? parsed[contratoId] : [];
    return ordenarParalisacoesPdf(lista);
  } catch {
    return [];
  }
}

function formatarLinhaContratadaPdf(
  contratada?: string,
  cnpj?: string,
  rotuloDocumento = 'CNPJ'
): string {
  const nomeLimpo = (contratada || '').trim();
  const docLimpo = (cnpj || '').trim();

  if (!nomeLimpo && !docLimpo) {
    return 'Empresa Contratada';
  }
  if (!docLimpo) {
    return nomeLimpo;
  }
  if (!nomeLimpo) {
    return `${rotuloDocumento}: ${docLimpo}`;
  }
  if (nomeLimpo.toLowerCase() === docLimpo.toLowerCase()) {
    return nomeLimpo;
  }
  return `${nomeLimpo} — ${rotuloDocumento}: ${docLimpo}`;
}

async function loadImageForPdf(
  url: string
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  if (!url) return null;
  let objectUrlToRevoke: string | null = null;
  try {
    let resolvedSrc = url;
    if (isLocalFileUrl(url)) {
      const stored = await deviceStorage.getFile(extractLocalFileId(url));
      if (!stored) return null;
      objectUrlToRevoke = URL.createObjectURL(stored.blob);
      resolvedSrc = objectUrlToRevoke;
    }

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Falha ao carregar imagem'));
      el.src = resolvedSrc;
    });

    const maxDim = 1100;
    let w = img.naturalWidth || img.width || 800;
    let h = img.naturalHeight || img.height || 600;
    if (w > maxDim || h > maxDim) {
      const ratio = Math.min(maxDim / w, maxDim / h);
      w = Math.round(w * ratio);
      h = Math.round(h * ratio);
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    return {
      dataUrl: canvas.toDataURL('image/jpeg', 0.85),
      width: w,
      height: h,
    };
  } catch {
    return null;
  } finally {
    if (objectUrlToRevoke) {
      URL.revokeObjectURL(objectUrlToRevoke);
    }
  }
}

async function drawFotosBlock(
  doc: jsPDF,
  startY: number,
  fotos: FotoPdfItem[],
  tituloSecao = 'REGISTRO FOTOGRÁFICO GEORREFERENCIADO',
  maxContentY = 276
): Promise<number> {
  if (fotos.length === 0) return startY;

  let y = startY + 8;
  if (y > maxContentY - 70) {
    doc.addPage();
    y = 20;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(0, 74, 143);
  doc.text(`${tituloSecao} (${fotos.length} registro(s))`, 14, y);
  y += 5;

  const cardW = 182;
  const imgBoxW = 78;
  const imgBoxH = 56;

  for (let idx = 0; idx < fotos.length; idx += 1) {
    const f = fotos[idx];
    const descLines = doc.splitTextToSize(f.descricao || 'Sem observação registrada.', 92);
    const dynamicH = Math.max(66, 38 + descLines.length * 4 + 6);

    if (y + dynamicH > maxContentY) {
      doc.addPage();
      y = 20;
    }

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(14, y, cardW, dynamicH, 2, 2, 'FD');

    doc.setFillColor(226, 232, 240);
    doc.rect(14, y, cardW, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    const headerLabel = `FOTO ${(idx + 1).toString().padStart(2, '0')} · ${f.categoria}${f.contratoNumero ? ` · Contrato ${f.contratoNumero}` : ''}`;
    doc.text(headerLabel, 17, y + 4.8);

    doc.setFont('courier', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(formatDateTimeBR(f.dataHora), 193, y + 4.8, { align: 'right' });

    const imgX = 17;
    const imgY = y + 10;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.rect(imgX, imgY, imgBoxW, imgBoxH, 'FD');

    const loaded = await loadImageForPdf(f.url);
    if (loaded) {
      const scale = Math.min((imgBoxW - 2) / loaded.width, (imgBoxH - 2) / loaded.height);
      const drawW = loaded.width * scale;
      const drawH = loaded.height * scale;
      const offsetX = imgX + (imgBoxW - drawW) / 2;
      const offsetY = imgY + (imgBoxH - drawH) / 2;
      doc.addImage(loaded.dataUrl, 'JPEG', offsetX, offsetY, drawW, drawH);
    } else {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.5);
      doc.setTextColor(148, 163, 184);
      doc.text('Imagem não disponível', imgX + imgBoxW / 2, imgY + imgBoxH / 2, {
        align: 'center',
      });
    }

    const infoX = 100;
    let infoY = y + 13;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text('ORIGEM / ETAPA:', infoX, infoY);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(`${f.origem ?? 'Vistoria de Campo'} · ${f.categoria}`, infoX, infoY + 4);
    infoY += 9;

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(71, 85, 105);
    doc.text('DATA / HORA E COORDENADAS GPS:', infoX, infoY);
    doc.setFont('courier', 'normal');
    doc.setTextColor(15, 23, 42);
    const coordsText =
      f.latitude || f.longitude
        ? `${f.latitude.toFixed(5)}, ${f.longitude.toFixed(5)}`
        : 'GPS não informado';
    doc.text(`${formatDateTimeBR(f.dataHora)} · ${coordsText}`, infoX, infoY + 4);
    infoY += 9;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text('DESCRIÇÃO / OBSERVAÇÃO TÉCNICA:', infoX, infoY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(descLines, infoX, infoY + 4);

    y += dynamicH + 5;
  }

  return y;
}

function getLastTableY(doc: jsPDF, fallback = 60): number {
  const withAuto = doc as jsPDF & { lastAutoTable?: { finalY?: number } };
  return withAuto.lastAutoTable?.finalY ?? fallback;
}

function addHeader(
  doc: jsPDF,
  config: ConfiguracoesSistema,
  titulo: string,
  subtitulo: string
): number {
  doc.setFillColor(0, 74, 143);
  doc.rect(0, 0, 210, 24, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('FiscalObra Pro', 14, 10);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`${config.orgaoNome} · ${config.cidadeUf}`, 14, 16);
  doc.text(config.secretaria, 14, 20.5);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(titulo, 14, 34);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  const splitSub = doc.splitTextToSize(subtitulo, 182);
  doc.text(splitSub, 14, 40);

  return 42 + splitSub.length * 4.5;
}

function calcularAlturaParagrafosJustificados(
  doc: jsPDF,
  texto: string,
  maxWidth: number,
  lineHeight: number
): number {
  let totalAltura = 0;
  const paragrafos = texto.split(/\n+/);

  for (const paragrafo of paragrafos) {
    const limpo = paragrafo.trim();
    if (!limpo) continue;
    const linhas = doc.splitTextToSize(limpo, maxWidth) as string[];
    totalAltura += linhas.length * lineHeight + lineHeight * 0.45;
  }

  return totalAltura;
}

function desenharParagrafosJustificados(
  doc: jsPDF,
  texto: string,
  x: number,
  startY: number,
  maxWidth: number,
  lineHeight: number
): number {
  let cursorY = startY;
  const paragrafos = texto.split(/\n+/);

  for (const paragrafo of paragrafos) {
    const limpo = paragrafo.trim().replace(/\s+/g, ' ');
    if (!limpo) continue;

    const linhas = doc.splitTextToSize(limpo, maxWidth) as string[];
    const ehCabecalhoOuTitulo =
      /^(NOTIFICAÇÃO|Contrato nº|Origem:|1\. FATO|2\. CLÁUSULAS|3\. PRAZO|4\. CONSEQUÊNCIAS)/i.test(
        limpo
      ) && linhas.length <= 2;

    if (ehCabecalhoOuTitulo || linhas.length === 1) {
      doc.text(limpo, x, cursorY, { align: 'left', maxWidth });
      cursorY += linhas.length * lineHeight + lineHeight * 0.45;
      continue;
    }

    doc.text(limpo, x, cursorY, {
      align: 'justify',
      maxWidth,
      lineHeightFactor: lineHeight / 3.5277,
    });

    cursorY += linhas.length * lineHeight + lineHeight * 0.45;
  }

  return cursorY;
}

function enriquecerTextoNotificacaoComClausulas(
  textoBase: string,
  nc: NaoConformidade,
  contrato: Contrato
): string {
  const jaTemReferenciaClausulaItem =
    /Cláusula\s*\[[^\]]+\]\s*\/\s*Item\s*\[[^\]]+\]/i.test(textoBase);

  if (jaTemReferenciaClausulaItem) {
    return textoBase;
  }

  const contexto = `${nc.titulo} ${nc.descricao} ${nc.origem}`.toLowerCase();
  const envolveSegurancaOuEpi =
    /epi|seguran[cç]a|nr-|risco|acidente|prote[cç][aã]o|capacete|bota|luva|cinto|biológic/i.test(
      contexto
    );

  const clausulas: string[] = [
    '• Cláusula [Nº a confirmar no Contrato] / Item [Nº a confirmar no TR] — Obrigações da Contratada e Conformidade da Execução: estabelece o dever da contratada de executar o objeto com qualidade técnica, observando as normas técnicas aplicáveis, as especificações do Termo de Referência e as determinações da Fiscalização, corrigindo prontamente qualquer falha apontada.',
  ];

  if (envolveSegurancaOuEpi) {
    clausulas.push(
      '• Cláusula [Nº a confirmar no Contrato] / Item [Nº a confirmar no TR] — Segurança do Trabalho, Saúde Ocupacional e Uso de EPIs: determina que a contratada forneça gratuitamente, exija o uso adequado e fiscalize a utilização de Equipamentos de Proteção Individual (EPIs) e medidas de segurança em todas as frentes de serviço, prevenindo acidentes e riscos ocupacionais.'
    );
  }

  clausulas.push(
    '• Cláusula [Nº a confirmar no Contrato] / Item [Nº a confirmar no TR] — Prazos, Correção de Falhas e Responsabilidades: prevê a obrigação de cumprir os prazos estabelecidos para saneamento de irregularidades e apresentação de manifestação/evidências, respondendo a contratada pelos danos ou prejuízos decorrentes de falhas na execução.',
    '• Cláusula [Nº a confirmar no Contrato] / Item [Nº a confirmar no TR] — Sanções Administrativas e Penalidades: dispõe sobre as penalidades cabíveis em caso de inexecução, atraso, descumprimento de determinações da Fiscalização ou reincidência, abrangendo advertência, multa, glosa de serviços irregulares ou não executados, retenção/bloqueio de medição ou pagamento e demais sanções legais e contratuais.'
  );

  if (textoBase.trim()) {
    return [
      textoBase.trim(),
      '',
      'REFERÊNCIA DE CLÁUSULAS E ITENS DO CONTRATO E DO TERMO DE REFERÊNCIA:',
      ...clausulas,
    ].join('\n');
  }

  return [
    `NOTIFICAÇÃO DE NÃO CONFORMIDADE · ${nc.codigo} — ${nc.titulo}`,
    `Contrato nº ${contrato.numero} | Contratada: ${formatarLinhaContratadaPdf(contrato.contratada, contrato.cnpj)}`,
    `Origem: ${nc.origem} | Gravidade: ${nc.gravidade}${nc.reincidente ? ' | REINCIDENTE' : ''}`,
    '',
    '1. FATO CONSTATADO:',
    nc.descricao,
    '',
    '2. CLÁUSULAS DO CONTRATO E DO TERMO DE REFERÊNCIA CITADAS:',
    ...clausulas,
    '',
    '3. PRAZO PARA CORREÇÃO E MANIFESTAÇÃO:',
    `Prazo limite fixado nesta notificação: ${formatDateBR(nc.dataLimite)} (providências corretivas imediatas e apresentação de evidências/manifestação formal).`,
    '',
    '4. CONSEQUÊNCIAS E SANÇÕES CABÍVEIS:',
    'O descumprimento no prazo estipulado, a inexecução parcial/total ou a reincidência sujeitará a contratada às sanções previstas no Contrato, no Termo de Referência e na legislação aplicável, incluindo advertência, multa contratual, glosa de serviços irregulares ou não executados, retenção/bloqueio de medição ou pagamento e demais penalidades cabíveis.',
  ].join('\n');
}

function extrairFotosEvidenciaNc(nc: NaoConformidade, contrato: Contrato): FotoPdfItem[] {
  const evidencias = Array.isArray(nc.evidencias) ? nc.evidencias : [];
  const fotos: FotoPdfItem[] = [];

  for (let i = 0; i < evidencias.length; i += 1) {
    const ev = evidencias[i] as unknown as Record<string, unknown>;
    const tipoStr = String(ev.tipo ?? ev.categoria ?? '').toUpperCase();
    const urlCandidate = String(
      ev.url ?? ev.imagemUrl ?? ev.fotoUrl ?? ev.arquivoUrl ?? ev.previewUrl ?? ''
    ).trim();

    const ehTipoFotoExplicito =
      tipoStr === 'FOTO' ||
      tipoStr === 'IMAGEM' ||
      tipoStr.includes('FOTO') ||
      tipoStr.includes('IMAGEM');

    const ehUrlImagem =
      /^data:image\/|^blob:|^https?:\/\/.*\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(urlCandidate);

    const pareceImagem =
      Boolean(urlCandidate) &&
      !urlCandidate.startsWith('#') &&
      (ehTipoFotoExplicito || ehUrlImagem);

    if (!pareceImagem) continue;

    fotos.push({
      id: String(ev.id ?? `ev-foto-${i}`),
      url: urlCandidate,
      categoria: String(ev.categoria ?? ev.tipo ?? 'FOTO'),
      descricao: String(
        ev.descricao ?? ev.observacao ?? ev.titulo ?? `Evidência fotográfica da ${nc.codigo}.`
      ),
      dataHora: String(ev.dataHora ?? ev.data ?? nc.dataRegistro ?? new Date().toISOString()),
      latitude: Number(ev.latitude ?? 0) || 0,
      longitude: Number(ev.longitude ?? 0) || 0,
      origem: `Notificação ${nc.codigo}`,
      contratoNumero: contrato.numero,
    });
  }

  return fotos;
}

async function extrairDocumentosEvidenciaNc(
  nc: NaoConformidade
): Promise<DocumentoEvidenciaPdfItem[]> {
  const evidencias = Array.isArray(nc.evidencias) ? nc.evidencias : [];
  const docs: DocumentoEvidenciaPdfItem[] = [];

  for (let i = 0; i < evidencias.length; i += 1) {
    const ev = evidencias[i] as unknown as Record<string, unknown>;
    const tipoStr = String(ev.tipo ?? 'OUTROS').toUpperCase();
    const personalizado = String(ev.tipoPersonalizado ?? '').trim();
    const urlCandidate = String(
      ev.url ?? ev.arquivoUrl ?? ev.imagemUrl ?? ev.fotoUrl ?? ''
    ).trim();
    const idDireto = String(
      ev.arquivoId ?? ev.fileId ?? ev.localFileId ?? ev.storageId ?? ''
    ).trim();

    const ehTipoFotoExplicito =
      tipoStr === 'FOTO' ||
      tipoStr === 'IMAGEM' ||
      tipoStr.includes('FOTO') ||
      tipoStr.includes('IMAGEM');

    const ehUrlImagem =
      /^data:image\/|^blob:|^https?:\/\/.*\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(urlCandidate);

    if (ehTipoFotoExplicito || ehUrlImagem) continue;

    let tipoRotulo = tipoStr;
    if (tipoStr === 'OUTROS' && personalizado) {
      tipoRotulo =
        personalizado.toUpperCase() === 'DOCUMENTO'
          ? 'DOCUMENTO'
          : `OUTROS (${personalizado.toUpperCase()})`;
    }

    const extraidoUrl = isLocalFileUrl(urlCandidate) ? extractLocalFileId(urlCandidate) : '';
    const localId = extraidoUrl || idDireto;

    let referenciaArquivo = localId
      ? `Arquivo local (${localId})`
      : urlCandidate && !urlCandidate.startsWith('#')
        ? urlCandidate
        : 'Registro sem arquivo anexado';

    let nomeArquivo: string | undefined;

    if (localId) {
      try {
        const stored = await deviceStorage.getFile(localId);
        if (stored) {
          nomeArquivo = stored.name || localId;
          const kb = (stored.blob.size / 1024).toFixed(1);
          referenciaArquivo = `${nomeArquivo} (${kb} KB)`;
        }
      } catch {
        // Mantém referência local padrão
      }
    }

    docs.push({
      id: String(ev.id ?? `ev-doc-${i}`),
      tipoRotulo,
      descricao: String(ev.descricao ?? ev.observacao ?? ev.titulo ?? 'Documento anexado').trim(),
      data: String(ev.data ?? ev.dataHora ?? nc.dataRegistro ?? ''),
      referenciaArquivo,
      localFileId: localId || undefined,
      nomeArquivo,
    });
  }

  return docs;
}

function drawDocumentosBlock(
  doc: jsPDF,
  startY: number,
  documentos: DocumentoEvidenciaPdfItem[]
): number {
  if (documentos.length === 0) return startY;

  let y = startY + 8;
  if (y > 230) {
    doc.addPage();
    y = 20;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(0, 74, 143);
  doc.text(`DOCUMENTOS E ANEXOS DA NÃO CONFORMIDADE (${documentos.length} item(ns))`, 14, y);

  autoTable(doc, {
    startY: y + 3,
    theme: 'grid',
    styles: { fontSize: 8.2, cellPadding: 2.4 },
    headStyles: { fillColor: [0, 74, 143], textColor: [255, 255, 255] },
    head: [['Tipo / Anexo', 'Descrição', 'Data', 'Arquivo / Referência']],
    body: documentos.map((d, idx) => [
      `ANEXO ${(idx + 1).toString().padStart(2, '0')} · ${d.tipoRotulo}`,
      d.descricao || '—',
      d.data ? formatDateBR(d.data) : '—',
      d.referenciaArquivo,
    ]),
  });

  return getLastTableY(doc, y + 24) + 8;
}

async function mesclarPdfComAnexos(
  basePdfBytes: ArrayBuffer | Uint8Array,
  documentos: DocumentoEvidenciaPdfItem[]
): Promise<Uint8Array> {
  const mergedPdf = await PDFDocument.load(basePdfBytes);

  for (let i = 0; i < documentos.length; i += 1) {
    const docItem = documentos[i];
    if (!docItem.localFileId) continue;

    try {
      const stored = await deviceStorage.getFile(docItem.localFileId);
      if (!stored) continue;

      const mime = (stored.blob.type || '').toLowerCase();
      const nomeLower = (stored.name || '').toLowerCase();
      const isPdf = mime.includes('pdf') || nomeLower.endsWith('.pdf');
      const isPng = mime.includes('png') || nomeLower.endsWith('.png');
      const isJpg = mime.includes('jpeg') || mime.includes('jpg') || /\.jpe?g$/i.test(nomeLower);

      if (isPdf) {
        const anexoBytes = await stored.blob.arrayBuffer();
        const anexoPdf = await PDFDocument.load(anexoBytes, { ignoreEncryption: true });
        const copiedPages = await mergedPdf.copyPages(anexoPdf, anexoPdf.getPageIndices());
        for (const page of copiedPages) {
          mergedPdf.addPage(page);
        }
      } else if (isPng || isJpg) {
        const imgBytes = new Uint8Array(await stored.blob.arrayBuffer());
        const embeddedImg = isPng
          ? await mergedPdf.embedPng(imgBytes)
          : await mergedPdf.embedJpg(imgBytes);
        const page = mergedPdf.addPage([595.28, 841.89]);
        const margin = 36;
        const maxW = page.getWidth() - margin * 2;
        const maxH = page.getHeight() - margin * 2;
        const scale = Math.min(maxW / embeddedImg.width, maxH / embeddedImg.height);
        const drawW = embeddedImg.width * scale;
        const drawH = embeddedImg.height * scale;
        page.drawImage(embeddedImg, {
          x: (page.getWidth() - drawW) / 2,
          y: (page.getHeight() - drawH) / 2,
          width: drawW,
          height: drawH,
        });
      }
    } catch (err) {
      console.warn('Falha ao mesclar anexo no PDF da notificação:', docItem.localFileId, err);
    }
  }

  return mergedPdf.save();
}

function dispararDownloadBytes(bytes: Uint8Array, fileName: string): void {
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

interface SignerField {
  nome: string;
  cargo: string;
  registro?: string;
}

function drawAssinaturasEmTodasAsPaginas(
  doc: jsPDF,
  assinaturas: AssinaturaEletronica[],
  fallbackSigners: SignerField[]
): void {
  const signers: SignerField[] =
    assinaturas.length > 0
      ? assinaturas.map((a) => ({ nome: a.nome, cargo: a.cargo, registro: a.registro }))
      : fallbackSigners;

  const pageCount = doc.getNumberOfPages();
  const cols = Math.min(Math.max(signers.length, 1), 2);
  const gap = 6;
  const usableW = 182;
  const cardW = cols === 1 ? usableW : (usableW - gap) / 2;
  const cardH = 22;
  const footerTopY = 260;

  for (let p = 1; p <= pageCount; p += 1) {
    doc.setPage(p);

    doc.setFillColor(255, 255, 255);
    doc.rect(12, footerTopY - 2, 186, 35, 'F');

    doc.setDrawColor(203, 213, 225);
    doc.line(14, footerTopY, 196, footerTopY);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(0, 74, 143);
    doc.text('ASSINATURAS', 14, footerTopY + 4);

    const yCards = footerTopY + 5.5;
    for (let idx = 0; idx < Math.min(signers.length, 2); idx += 1) {
      const s = signers[idx];
      const x = 14 + idx * (cardW + gap);

      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(x, yCards, cardW, cardH, 1.5, 1.5, 'D');

      doc.setDrawColor(100, 116, 139);
      doc.line(x + 5, yCards + 11.5, x + cardW - 5, yCards + 11.5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(15, 23, 42);
      const nomeText = doc.splitTextToSize(s.nome, cardW - 8)[0] ?? s.nome;
      doc.text(nomeText, x + cardW / 2, yCards + 15.2, { align: 'center' });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(71, 85, 105);
      const registroLimpo = (s.registro || '').trim();
      const nomeLimpo = (s.nome || '').trim();
      const mostrarRegistro =
        registroLimpo && registroLimpo.toLowerCase() !== nomeLimpo.toLowerCase();
      const desc = mostrarRegistro ? `${s.cargo} · ${registroLimpo}` : s.cargo;
      const descText = doc.splitTextToSize(desc, cardW - 8)[0] ?? desc;
      doc.text(descText, x + cardW / 2, yCards + 19.3, { align: 'center' });
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(`FiscalObra Pro · Página ${p} de ${pageCount}`, 14, 290);
  }
}

function drawCamposAssinaturaFisica(
  doc: jsPDF,
  startY: number,
  assinaturas: AssinaturaEletronica[],
  fallbackSigners: SignerField[]
): void {
  const signers: SignerField[] =
    assinaturas.length > 0
      ? assinaturas.map((a) => ({ nome: a.nome, cargo: a.cargo, registro: a.registro }))
      : fallbackSigners;

  let y = startY + 10;
  if (y > 232) {
    doc.addPage();
    y = 20;
  }

  doc.setDrawColor(203, 213, 225);
  doc.line(14, y, 196, y);
  y += 6;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 74, 143);
  doc.text('ASSINATURAS', 14, y);
  y += 5;

  const cardW = signers.length === 1 ? 120 : 88;
  const cardH = 30;

  for (let idx = 0; idx < signers.length; idx += 1) {
    const col = signers.length === 1 ? 0 : idx % 2;
    if (col === 0 && y + cardH > 275) {
      doc.addPage();
      y = 20;
    }

    const x = col === 0 ? 14 : 108;
    const s = signers[idx];

    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, cardW, cardH, 1.5, 1.5, 'D');

    doc.setDrawColor(100, 116, 139);
    doc.line(x + 6, y + 17, x + cardW - 6, y + 17);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    const nomeText = doc.splitTextToSize(s.nome, cardW - 10)[0] ?? s.nome;
    doc.text(nomeText, x + cardW / 2, y + 22, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    const registroLimpo = (s.registro || '').trim();
    const nomeLimpo = (s.nome || '').trim();
    const mostrarRegistro =
      registroLimpo && registroLimpo.toLowerCase() !== nomeLimpo.toLowerCase();
    const desc = mostrarRegistro ? `${s.cargo} · ${registroLimpo}` : s.cargo;
    const descText = doc.splitTextToSize(desc, cardW - 10)[0] ?? desc;
    doc.text(descText, x + cardW / 2, y + 26.5, { align: 'center' });

    if (col === 1 || idx === signers.length - 1 || signers.length === 1) {
      y += cardH + 5;
    }
  }

  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(`FiscalObra Pro · Página ${p} de ${pageCount}`, 14, 290);
  }
}

async function saveAndDownloadPdf(doc: jsPDF, fileName: string): Promise<void> {
  const blob = doc.output('blob');
  try {
    await deviceStorage.saveFileToDevice(blob, fileName);
  } catch {
    // Non-fatal if device file index fails; download still proceeds
  }
  doc.save(fileName);
}

export async function gerarPdfBoletimMedicao(params: {
  medicao: Medicao;
  contrato: Contrato;
  config: ConfiguracoesSistema;
  acumuladoPercent: number;
}): Promise<void> {
  const { medicao, contrato, config, acumuladoPercent } = params;
  const doc = new jsPDF();
  const numStr = medicao.numero.toString().padStart(2, '0');

  let y = addHeader(
    doc,
    config,
    `BOLETIM DE MEDIÇÃO Nº ${numStr} — Competência ${medicao.competencia}`,
    `Contrato ${contrato.numero} · ${formatarLinhaContratadaPdf(contrato.contratada, contrato.cnpj)}`
  );

  const resumoRows: string[][] = [
    ['Objeto', contrato.objeto],
    [
      'Período / Status',
      `${formatDateBR(medicao.dataInicio)} a ${formatDateBR(medicao.dataFim)} · Status: ${medicao.status}`,
    ],
    [
      'Valor Medido / % Contrato',
      `${formatCurrencyBR(medicao.valor)} (${medicao.percentual.toFixed(2)}%) · Acumulado: ${acumuladoPercent.toFixed(1)}%`,
    ],
    ['Fiscal / Gestor', `${contrato.fiscal} (${config.creaFiscal}) · Gestor: ${contrato.gestor}`],
  ];

  if (medicao.notaFiscal?.numero) {
    const nf = medicao.notaFiscal;
    resumoRows.push([
      'Nota Fiscal da Contratada',
      `${nf.numero}${nf.serie ? ` (Série ${nf.serie})` : ''} · Emissão ${formatDateBR(nf.dataEmissao)} · Valor ${formatCurrencyBR(nf.valor)}${nf.chaveAcesso ? ` · Chave: ${nf.chaveAcesso}` : ''}`,
    ]);
  }

  autoTable(doc, {
    startY: y + 2,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42] },
    body: resumoRows,
  });

  y = getLastTableY(doc, y + 30) + 6;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Planilha de Itens Medidos', 14, y);

  autoTable(doc, {
    startY: y + 3,
    theme: 'striped',
    styles: { fontSize: 8, cellPadding: 2.2 },
    headStyles: { fillColor: [0, 74, 143], textColor: [255, 255, 255] },
    head: [['Código', 'Descrição', 'Unid', 'Saldo Ant.', 'Qtd Medida', 'Saldo Atual', 'Unitário', 'Valor Medido']],
    body:
      medicao.itensMedidos.length > 0
        ? medicao.itensMedidos.map((i) => [
            i.codigo,
            i.descricao,
            i.unidade,
            formatNumberBR(i.saldoAnterior),
            formatNumberBR(i.quantidadeMedida),
            formatNumberBR(i.saldoAtual),
            formatCurrencyBR(i.precoUnitario),
            formatCurrencyBR(i.valorMedido),
          ])
        : [['—', 'Nenhum item lançado nesta medição', '—', '—', '—', '—', '—', 'R$ 0,00']],
    foot: [['', '', '', '', '', '', 'TOTAL', formatCurrencyBR(medicao.valor)]],
    footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
  });

  y = getLastTableY(doc, y + 30) + 8;

  if (medicao.memoriasCalculo.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('Memória de Cálculo', 14, y);

    autoTable(doc, {
      startY: y + 3,
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 2.2 },
      headStyles: { fillColor: [0, 137, 123], textColor: [255, 255, 255] },
      head: [['Serviço', 'Local', 'Fórmula', 'Resultado']],
      body: medicao.memoriasCalculo.map((mc) => [
        mc.descricao,
        mc.local,
        mc.formula,
        `${formatNumberBR(mc.valor)} ${mc.unidade}`,
      ]),
    });
    y = getLastTableY(doc, y + 24) + 8;
  }

  if (medicao.parecerFiscal) {
    if (y > 240) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Parecer Técnico do Fiscal', 14, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const lines = doc.splitTextToSize(medicao.parecerFiscal.texto, 182);
    doc.text(lines, 14, y + 6);
    y += 10 + lines.length * 4.5;
    doc.setFontSize(8.5);
    doc.text(
      `Conclusão: ${medicao.parecerFiscal.conclusao} · Emitido por ${medicao.parecerFiscal.fiscal} em ${formatDateBR(medicao.parecerFiscal.data)}`,
      14,
      y
    );
    y += 4;
  }

  if (medicao.fotos.length > 0) {
    y = await drawFotosBlock(
      doc,
      y,
      medicao.fotos.map((f) => ({
        id: f.id,
        url: f.url,
        categoria: f.categoria,
        descricao: f.observacao,
        dataHora: f.dataHora,
        latitude: f.latitude,
        longitude: f.longitude,
        origem: `Medição nº ${numStr}`,
        contratoNumero: contrato.numero,
      })),
      'ANEXO FOTOGRÁFICO DA MEDIÇÃO'
    );
  }

  drawCamposAssinaturaFisica(
    doc,
    y,
    medicao.assinaturas ?? [],
    [
      { nome: contrato.fiscal, cargo: 'Fiscal do Contrato', registro: config.creaFiscal },
      { nome: contrato.gestor, cargo: 'Gestor do Contrato' },
      { nome: contrato.contratada, cargo: 'Contratada', registro: contrato.cnpj },
    ]
  );

  await saveAndDownloadPdf(doc, `boletim-medicao-${numStr}-${contrato.numero}.pdf`);
}

export async function gerarPdfRdo(params: {
  diario: DiarioObra;
  contrato: Contrato;
  config: ConfiguracoesSistema;
}): Promise<void> {
  const { diario, contrato, config } = params;
  const doc = new jsPDF();

  let y = addHeader(
    doc,
    config,
    `RELATÓRIO DIÁRIO DE OBRA (RDO) — ${formatDateBR(diario.data)}`,
    `Contrato ${contrato.numero} · ${contrato.contratada} · Status: ${diario.status}`
  );

  autoTable(doc, {
    startY: y + 2,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    body: [
      [
        'Condições Climáticas',
        `${diario.clima.temperatura}°C · Umidade ${diario.clima.umidade}% · Vento ${diario.clima.velocidadeVento} km/h · ${diario.clima.chuva ? 'Com chuva' : 'Sem chuva'}`,
      ],
      ['Observação Climática', diario.clima.observacao],
      ['Relato Geral', diario.observacoes],
    ],
  });

  y = getLastTableY(doc, y + 25) + 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('Efetivo e Equipamentos', 14, y);

  autoTable(doc, {
    startY: y + 3,
    theme: 'striped',
    styles: { fontSize: 8.5 },
    headStyles: { fillColor: [0, 74, 143], textColor: [255, 255, 255] },
    head: [['Categoria / Equipamento', 'Tipo', 'Quantidade / Situação']],
    body: [
      ...diario.efetivo.map((e) => [e.categoria, 'Mão de Obra', `${e.quantidade} trabalhador(es)`]),
      ...diario.equipamentos.map((eq) => [
        eq.descricao,
        'Equipamento',
        `${eq.quantidade} un · ${eq.operacional ? 'Operacional' : 'Em Manutenção'}`,
      ]),
    ],
  });

  y = getLastTableY(doc, y + 25) + 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('Atividades Executadas e Ocorrências', 14, y);

  autoTable(doc, {
    startY: y + 3,
    theme: 'grid',
    styles: { fontSize: 8.5 },
    headStyles: { fillColor: [0, 137, 123], textColor: [255, 255, 255] },
    head: [['Registro', 'Local / Tipo', 'Avanço / Criticidade']],
    body: [
      ...diario.atividades.map((a) => [a.descricao, a.local, `${a.percentual}% concluído`]),
      ...diario.ocorrencias.map((o) => [o.descricao, `Ocorrência (${o.tipo})`, o.criticidade]),
    ],
  });

  y = getLastTableY(doc, y + 25);

  if (diario.fotos.length > 0) {
    y = await drawFotosBlock(
      doc,
      y,
      diario.fotos.map((f) => ({
        id: f.id,
        url: f.url,
        categoria: f.categoria,
        descricao: f.descricao,
        dataHora: f.dataHora,
        latitude: f.latitude,
        longitude: f.longitude,
        origem: `RDO ${formatDateBR(diario.data)}`,
        contratoNumero: contrato.numero,
      })),
      'ANEXO FOTOGRÁFICO DO RDO'
    );
  }

  const assinaturasRdo: AssinaturaEletronica[] = diario.assinaturas.map((a) => ({
    id: a.id,
    nome: a.nome,
    cargo: a.cargo,
    registro: a.registro,
    dataHora: a.dataHora,
    hash: a.hash ?? '',
  }));

  drawCamposAssinaturaFisica(
    doc,
    y,
    assinaturasRdo,
    [
      { nome: contrato.fiscal, cargo: 'Fiscal do Contrato', registro: config.creaFiscal },
      { nome: contrato.contratada, cargo: 'Engenheiro Residente / Contratada' },
    ]
  );

  await saveAndDownloadPdf(doc, `rdo-${diario.data}-${contrato.numero}.pdf`);
}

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
    `Contrato ${contrato.numero} · ${formatarLinhaContratadaPdf(contrato.contratada, contrato.cnpj)}`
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

  const textoNotificacao = enriquecerTextoNotificacaoComClausulas(
    nc.textoNotificacao?.trim() ?? '',
    nc,
    contrato
  );

  const maxTextWidth = 176;
  const lineHeight = 4.3;
  const alturaTexto = calcularAlturaParagrafosJustificados(doc, textoNotificacao, maxTextWidth, lineHeight);
  const notifBoxH = Math.max(28, alturaTexto + 12);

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

  desenharParagrafosJustificados(doc, textoNotificacao, 17, y + 6.5, maxTextWidth, lineHeight);
  y += notifBoxH + 8;

  const fotosEvidencia = extrairFotosEvidenciaNc(nc, contrato);
  if (fotosEvidencia.length > 0) {
    y = await drawFotosBlock(
      doc,
      y,
      fotosEvidencia,
      'EVIDÊNCIAS FOTOGRÁFICAS DA NÃO CONFORMIDADE'
    );
  }

  const documentosEvidencia = await extrairDocumentosEvidenciaNc(nc);
  if (documentosEvidencia.length > 0) {
    y = drawDocumentosBlock(doc, y, documentosEvidencia);
  }

  if (nc.planoAcao) {
    if (y > 235) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(0, 74, 143);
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
  doc.setTextColor(0, 74, 143);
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

  const fileName = `notificacao-${nc.codigo}.pdf`;
  const baseBytes = doc.output('arraybuffer');
  const finalBytes = await mesclarPdfComAnexos(baseBytes, documentosEvidencia);

  try {
    await deviceStorage.saveFileToDevice(new Blob([finalBytes], { type: 'application/pdf' }), fileName);
  } catch {
    // Non-fatal if device file index fails
  }

  dispararDownloadBytes(finalBytes, fileName);
}

export async function gerarPdfGefispag(params: {
  processo: ProcessoPagamentoGEFISPAG;
  contrato: Contrato;
  medicao?: Medicao;
  config: ConfiguracoesSistema;
}): Promise<void> {
  const { processo, contrato, medicao, config } = params;
  const doc = new jsPDF();

  let y = addHeader(
    doc,
    config,
    `PROCESSO DE PAGAMENTO ${processo.numeroProcesso}`,
    `Contrato ${contrato.numero} · ${contrato.contratada} · NF ${processo.notaFiscal}`
  );

  const nf = processo.notaFiscalInfo ?? medicao?.notaFiscal;
  const nfDesc = nf
    ? `${nf.numero}${nf.serie ? ` (Série ${nf.serie})` : ''} · Emissão ${formatDateBR(nf.dataEmissao)} · Valor ${formatCurrencyBR(nf.valor)}${nf.chaveAcesso ? ` · Chave: ${nf.chaveAcesso}` : ''}`
    : processo.notaFiscal;

  autoTable(doc, {
    startY: y + 2,
    theme: 'grid',
    styles: { fontSize: 9, cellPadding: 2.8 },
    body: [
      ['Medição / Competência', `Medição nº ${medicao?.numero ?? '—'} · ${processo.competencia}`],
      ['Nota Fiscal da Contratada', nfDesc],
      ['Etapa Atual / Autuação', `${processo.statusWorkflow} · Autuado em ${formatDateBR(processo.dataAutuacao)}`],
      ['Valor Bruto', formatCurrencyBR(processo.valorBruto)],
      [
        'Retenções (INSS / ISS / IRRF)',
        `INSS: ${formatCurrencyBR(processo.retencoes.inss)} · ISS: ${formatCurrencyBR(processo.retencoes.iss)} · IRRF: ${formatCurrencyBR(processo.retencoes.irrf)}`,
      ],
      ['Valor Líquido a Pagar', formatCurrencyBR(processo.valorLiquido)],
    ],
  });

  y = getLastTableY(doc, y + 40) + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('Checklist Documental e Certidões', 14, y);

  autoTable(doc, {
    startY: y + 3,
    theme: 'striped',
    styles: { fontSize: 8 },
    headStyles: { fillColor: [0, 74, 143], textColor: [255, 255, 255] },
    head: [['Item / Certidão', 'Detalhe', 'Situação']],
    body: [
      ...processo.checklistDocumental.map((c) => [
        c.label,
        c.observacao ?? 'Checklist documental',
        c.conferido ? 'CONFERIDO' : 'PENDENTE',
      ]),
      ...processo.certidoes.map((cert) => [
        cert.nome,
        `${cert.orgao} · Validade ${formatDateBR(cert.validade)}`,
        cert.regular ? 'REGULAR' : 'IRREGULAR',
      ]),
    ],
  });

  y = getLastTableY(doc, y + 40) + 8;
  if (y > 235) {
    doc.addPage();
    y = 20;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Pareceres', 14, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const pFiscal = doc.splitTextToSize(
    `Parecer Fiscal (${processo.parecerFiscalAprovado ? 'Atestado' : 'Pendente'}): ${processo.parecerFiscal || '—'}`,
    182
  );
  doc.text(pFiscal, 14, y + 5);
  const y2 = y + 7 + pFiscal.length * 4;
  const pGestor = doc.splitTextToSize(
    `Parecer Gestor (${processo.parecerGestorAprovado ? 'Autorizado' : 'Pendente'}): ${processo.parecerGestor || '—'}`,
    182
  );
  doc.text(pGestor, 14, y2);
  const endParecerY = y2 + pGestor.length * 4;

  drawCamposAssinaturaFisica(
    doc,
    endParecerY,
    processo.assinaturas ?? [],
    [
      { nome: contrato.fiscal, cargo: 'Fiscal Atestante', registro: config.creaFiscal },
      { nome: contrato.gestor, cargo: 'Gestor Autorizador' },
      { nome: contrato.contratada, cargo: 'Contratada / Emissor NF', registro: contrato.cnpj },
    ]
  );

  await saveAndDownloadPdf(doc, `gefispag-${processo.numeroProcesso.replace(/\//g, '-')}.pdf`);
}

export async function gerarPdfTermoRecebimento(params: {
  termo: TermoRecebimento;
  contrato: Contrato;
  config: ConfiguracoesSistema;
}): Promise<void> {
  const { termo, contrato, config } = params;
  const doc = new jsPDF();

  let y = addHeader(
    doc,
    config,
    `TERMO DE RECEBIMENTO ${termo.tipo === 'PROVISORIO' ? 'PROVISÓRIO' : 'DEFINITIVO'} — ${termo.numero}`,
    `Art. 194 do RILCC · Contrato ${contrato.numero}`
  );

  autoTable(doc, {
    startY: y + 4,
    theme: 'grid',
    styles: { fontSize: 9, cellPadding: 3 },
    body: [
      ['Empresa Contratada', formatarLinhaContratadaPdf(contrato.contratada, contrato.cnpj)],
      ['Objeto', contrato.objeto],
      ['Data de Emissão / Status', `${formatDateBR(termo.dataEmissao)} · ${termo.status}`],
      ['Fiscal Responsável', termo.fiscalResponsavel],
      ['Gestor Responsável', termo.gestorResponsavel],
    ],
  });

  y = getLastTableY(doc, y + 40) + 8;

  const textoObservacoes = termo.observacoes?.trim() || 'Sem parecer ou observações registradas.';
  const maxTextWidth = 176;
  const lineHeight = 4.4;
  const alturaTexto = calcularAlturaParagrafosJustificados(
    doc,
    textoObservacoes,
    maxTextWidth,
    lineHeight
  );
  const boxH = Math.max(30, alturaTexto + 12);

  if (y + boxH > 240) {
    doc.addPage();
    y = 20;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(0, 74, 143);
  doc.text('Parecer & Observações', 14, y);
  y += 4;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(14, y, 182, boxH, 2, 2, 'FD');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(15, 23, 42);

  desenharParagrafosJustificados(doc, textoObservacoes, 17, y + 6.5, maxTextWidth, lineHeight);
  y += boxH;

  drawCamposAssinaturaFisica(
    doc,
    y,
    termo.assinaturas ?? [],
    [
      { nome: termo.fiscalResponsavel, cargo: 'Fiscal Responsável', registro: config.creaFiscal },
      { nome: termo.gestorResponsavel, cargo: 'Gestor Responsável' },
    ]
  );

  await saveAndDownloadPdf(doc, `termo-${termo.numero.replace(/\//g, '-')}.pdf`);
}

export async function gerarPdfFichaContrato(params: {
  contrato: Contrato;
  aditivos: Aditivo[];
  garantias: Garantia[];
  medicoes: Medicao[];
  ncs: NaoConformidade[];
  config: ConfiguracoesSistema;
  prazoExecucaoDias?: number;
  paralisacoes?: RegistroParalisacao[];
}): Promise<void> {
  const { contrato, aditivos, garantias, medicoes, ncs, config } = params;
  const doc = new jsPDF();
  const saldo = calcularSaldoContrato(contrato, aditivos, medicoes);

  const prazoDias =
    params.prazoExecucaoDias ??
    (contrato as unknown as { prazoExecucaoDias?: number }).prazoExecucaoDias;
  const eventosParalisacao = ordenarParalisacoesPdf(
    params.paralisacoes ?? obterParalisacoesContratoLocal(contrato.id)
  );
  const resumoParalisacoes = calcularResumoParalisacoes(eventosParalisacao);
  const diasParalisados = resumoParalisacoes.diasParalisados;
  const dataTerminoProjetada =
    diasParalisados > 0
      ? adicionarDiasIso(contrato.dataFim, diasParalisados)
      : contrato.dataFim;
  const statusTerminoProjetado =
    diasParalisados > 0
      ? `${formatDateBR(dataTerminoProjetada)} (${diasParalisados} dia(s) paralisado(s)${resumoParalisacoes.emParalisacaoAtualmente ? ' · em paralisação aberta' : ''})`
      : `Sem acréscimo (0 dia(s) paralisado(s))`;

  let y = addHeader(
    doc,
    config,
    `FICHA DO CONTRATO Nº ${contrato.numero}`,
    `${formatarLinhaContratadaPdf(contrato.contratada, contrato.cnpj)} · Processo ${contrato.processo} · ${contrato.municipio}`
  );

  const fichaRows: string[][] = [
    ['Objeto', contrato.objeto],
    [
      'Vigência / Status',
      `${formatDateBR(contrato.dataInicio)} a ${formatDateBR(contrato.dataFim)} · ${contrato.status}`,
    ],
    ['Dias Paralisados Acumulados', `${diasParalisados} dia(s)`],
    ['Término Projetado', statusTerminoProjetado],
  ];

  if (prazoDias && prazoDias > 0) {
    fichaRows.push(['Prazo de Execução', `${prazoDias} dias`]);
  }

  fichaRows.push(
    ['Fiscal / Gestor', `${contrato.fiscal} · ${contrato.gestor}`],
    [
      'Valor Inicial / Aditivos',
      `${formatCurrencyBR(saldo.valorInicial)} / ${formatCurrencyBR(saldo.totalAditivosValor)}`,
    ],
    [
      'Valor Atual / Executado / Saldo',
      `${formatCurrencyBR(saldo.valorAtual)} / ${formatCurrencyBR(saldo.executado)} (${saldo.percentual.toFixed(1)}%) / ${formatCurrencyBR(saldo.saldo)}`,
    ]
  );

  autoTable(doc, {
    startY: y + 2,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    body: fichaRows,
  });

  y = getLastTableY(doc, y + 36) + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Resumo: ${medicoes.length} Medição(ões) · ${aditivos.length} Aditivo(s) · ${garantias.length} Garantia(s) · ${ncs.length} NC(s) · ${eventosParalisacao.length} Paralisação(ões)/Reinício(s) · ${diasParalisados}d paralisados`,
    14,
    y
  );

  if (eventosParalisacao.length > 0) {
    autoTable(doc, {
      startY: y + 4,
      theme: 'striped',
      styles: { fontSize: 8 },
      headStyles: { fillColor: [0, 74, 143], textColor: [255, 255, 255] },
      head: [['Tipo', 'Data', 'Motivo / Justificativa', 'Comprovante']],
      body: eventosParalisacao.map((ev) => [
        ev.tipo === 'PARALISACAO' ? 'PARALISAÇÃO' : 'REINÍCIO',
        ev.data ? formatDateBR(ev.data) : '—',
        ev.motivo || '—',
        ev.anexo?.nome ?? 'Sem anexo',
      ]),
    });
    y = getLastTableY(doc, y + 26);
  }

  if (medicoes.length > 0) {
    autoTable(doc, {
      startY: y + 5,
      theme: 'striped',
      styles: { fontSize: 8 },
      headStyles: { fillColor: [0, 74, 143], textColor: [255, 255, 255] },
      head: [['Medição', 'Competência', 'Nota Fiscal', 'Valor', '%', 'Status']],
      body: medicoes.map((m) => [
        `Nº ${m.numero}`,
        m.competencia,
        m.notaFiscal?.numero ?? '—',
        formatCurrencyBR(m.valor),
        `${m.percentual.toFixed(2)}%`,
        m.status,
      ]),
    });
    y = getLastTableY(doc, y + 30);
  }

  drawCamposAssinaturaFisica(
    doc,
    y,
    contrato.assinaturas ?? [],
    [
      { nome: contrato.fiscal, cargo: 'Fiscal do Contrato', registro: config.creaFiscal },
      { nome: contrato.gestor, cargo: 'Gestor do Contrato' },
      { nome: contrato.contratada, cargo: 'Empresa Contratada', registro: contrato.cnpj },
    ]
  );

  await saveAndDownloadPdf(doc, `ficha-contrato-${contrato.numero}.pdf`);
}

export async function gerarPdfRelatorioExecutivo(params: {
  db: FiscalDatabase;
  contratos: Contrato[];
  ncs: NaoConformidade[];
  tipo: 'CONSOLIDADO' | 'MEDICOES' | 'NCS' | 'AUDITORIA';
}): Promise<void> {
  const { db, contratos, ncs, tipo } = params;
  const doc = new jsPDF();

  const titles: Record<typeof tipo, string> = {
    CONSOLIDADO: 'RELATÓRIO EXECUTIVO DE CONTRATOS',
    MEDICOES: 'RELATÓRIO CONSOLIDADO DE MEDIÇÕES',
    NCS: 'RELATÓRIO DE NÃO CONFORMIDADES',
    AUDITORIA: 'RELATÓRIO DE AUDITORIA ADMINISTRATIVA',
  };

  const y = addHeader(
    doc,
    db.configuracoes,
    titles[tipo],
    `Emitido em ${new Date().toLocaleDateString('pt-BR')} · Fiscal Padrão: ${db.configuracoes.fiscalPadrao}`
  );

  if (tipo === 'CONSOLIDADO') {
    autoTable(doc, {
      startY: y + 3,
      theme: 'striped',
      styles: { fontSize: 8 },
      headStyles: { fillColor: [0, 74, 143], textColor: [255, 255, 255] },
      head: [['Contrato', 'Empresa', 'Valor Atual', 'Executado', 'Saldo', '% Exec.']],
      body: contratos.map((c) => {
        const s = calcularSaldoContrato(c, db.aditivos, db.medicoes);
        return [
          c.numero,
          c.contratada,
          formatCurrencyBR(s.valorAtual),
          formatCurrencyBR(s.executado),
          formatCurrencyBR(s.saldo),
          `${s.percentual.toFixed(1)}%`,
        ];
      }),
    });
  } else if (tipo === 'MEDICOES') {
    const ctrIds = new Set(contratos.map((c) => c.id));
    const meds = db.medicoes.filter((m) => ctrIds.has(m.contratoId));
    autoTable(doc, {
      startY: y + 3,
      theme: 'striped',
      styles: { fontSize: 8 },
      headStyles: { fillColor: [0, 74, 143], textColor: [255, 255, 255] },
      head: [['Boletim', 'Contrato', 'Competência', 'Nota Fiscal', 'Valor', 'Status']],
      body: meds.map((m) => {
        const ctr = db.contratos.find((c) => c.id === m.contratoId);
        return [
          `Nº ${m.numero}`,
          ctr?.numero ?? m.contratoId,
          m.competencia,
          m.notaFiscal?.numero ?? '—',
          formatCurrencyBR(m.valor),
          m.status,
        ];
      }),
    });
  } else if (tipo === 'NCS') {
    const score = calcularScoreContratada(ncs);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(
      `Abertas: ${ncs.filter((n) => n.status === 'ABERTA').length} · Em Tratamento: ${ncs.filter((n) => n.status === 'EM_TRATAMENTO').length} · Encerradas: ${ncs.filter((n) => n.status === 'ENCERRADA').length} · Score Contratada: ${score}/100`,
      14,
      y + 3
    );
    autoTable(doc, {
      startY: y + 8,
      theme: 'striped',
      styles: { fontSize: 8 },
      headStyles: { fillColor: [0, 74, 143], textColor: [255, 255, 255] },
      head: [['Código', 'Contrato', 'Título', 'Gravidade', 'Prazo', 'Status']],
      body: ncs.map((n) => {
        const ctr = db.contratos.find((c) => c.id === n.contratoId);
        return [
          n.codigo,
          ctr?.numero ?? n.contratoId,
          n.titulo,
          n.gravidade,
          formatDateBR(n.dataLimite),
          n.status,
        ];
      }),
    });
  } else {
    autoTable(doc, {
      startY: y + 3,
      theme: 'striped',
      styles: { fontSize: 8 },
      headStyles: { fillColor: [0, 74, 143], textColor: [255, 255, 255] },
      head: [['Data', 'Usuário', 'Entidade', 'Ação', 'Detalhes']],
      body: db.auditoria.map((a) => [
        formatDateBR(a.data),
        a.usuario,
        a.entidade,
        a.acao,
        a.detalhes,
      ]),
    });
  }

  const lastY = getLastTableY(doc, y + 30);
  drawCamposAssinaturaFisica(
    doc,
    lastY,
    db.assinaturasRelatorios ?? [],
    [
      {
        nome: db.configuracoes.fiscalPadrao,
        cargo: 'Fiscal Responsável',
        registro: db.configuracoes.creaFiscal,
      },
      { nome: db.configuracoes.gestorPadrao, cargo: 'Gestor de Contratos' },
    ]
  );

  await saveAndDownloadPdf(
    doc,
    `relatorio-${tipo.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.pdf`
  );
}

export async function gerarPdfRelatorioFotografico(params: {
  titulo: string;
  subtitulo: string;
  config: ConfiguracoesSistema;
  resumoInfo: Array<[string, string]>;
  fotos: FotoPdfItem[];
  assinaturas?: AssinaturaEletronica[];
  fallbackSigners?: SignerField[];
  fileName: string;
}): Promise<void> {
  const {
    titulo,
    subtitulo,
    config,
    resumoInfo,
    fotos,
    assinaturas = [],
    fallbackSigners = [],
    fileName,
  } = params;

  const maxContentY = 252;
  const doc = new jsPDF();
  let y = addHeader(doc, config, titulo, subtitulo);

  autoTable(doc, {
    startY: y + 2,
    margin: { bottom: 297 - maxContentY },
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    body: [
      ...resumoInfo,
      ['Total de Registros Fotográficos', `${fotos.length} imagem(ns) georreferenciada(s)`],
      ['Data de Emissão do Relatório', formatDateTimeBR(new Date().toISOString())],
    ],
  });

  y = getLastTableY(doc, y + 32);

  if (fotos.length === 0) {
    y += 10;
    if (y > maxContentY) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Nenhuma fotografia registrada para os critérios selecionados.', 14, y);
  } else {
    y = await drawMapaPontosGpsBlock(doc, y, fotos, maxContentY);
    await drawFotosBlock(doc, y, fotos, 'REGISTROS FOTOGRÁFICOS DETALHADOS', maxContentY);
  }

  drawAssinaturasEmTodasAsPaginas(
    doc,
    assinaturas,
    fallbackSigners.length > 0
      ? fallbackSigners
      : [
          {
            nome: config.fiscalPadrao,
            cargo: 'Fiscal Responsável',
            registro: config.creaFiscal,
          },
          { nome: config.gestorPadrao, cargo: 'Gestor de Contratos' },
        ]
  );

  await saveAndDownloadPdf(doc, fileName);
}

export async function gerarPdfAvaliacaoDesempenho(params: {
  avaliacao: AvaliacaoDesempenho;
  medicao: Medicao;
  contrato: Contrato;
  aditivos: Aditivo[];
  config: ConfiguracoesSistema;
}): Promise<void> {
  const { avaliacao, medicao, contrato, aditivos, config } = params;
  const doc = new jsPDF();

  const navy: [number, number, number] = [27, 54, 93];
  const headerIce: [number, number, number] = [220, 230, 241];
  const borderDark: [number, number, number] = [30, 41, 59];

  const calc = calcularAvaliacaoDesempenho(avaliacao.itens, avaliacao.mediaAnterior);
  const numAvaliacaoStr = medicao.numero.toString().padStart(2, '0');
  const dataAvaliacaoStr = formatDateBR(medicao.dataFim);

  const aditivosContrato = aditivos
    .filter((a) => a.contratoId === contrato.id)
    .sort((a, b) => a.numero - b.numero);
  const ultimoAditivo = aditivosContrato[aditivosContrato.length - 1];
  const numeroAditivoStr = ultimoAditivo
    ? `${toRomanNumeral(ultimoAditivo.numero)} TERMO ADITIVO`
    : '—';
  const valorAditivos = aditivosContrato
    .filter((a) => a.tipo === 'VALOR')
    .reduce((acc, a) => acc + a.valor, 0);

  const marginX = 10;
  const totalW = 190;
  let y = 10;

  const leftW = 34;
  const rightW = 44;
  const centerW = totalW - leftW - rightW;
  const bannerH = 20;

  doc.setDrawColor(...borderDark);
  doc.setLineWidth(0.3);

  doc.setFillColor(255, 255, 255);
  doc.rect(marginX, y, leftW, bannerH, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...navy);
  const orgLines = doc.splitTextToSize(config.orgaoNome || 'FiscalObra', leftW - 4);
  doc.text(orgLines.slice(0, 3), marginX + leftW / 2, y + 8, { align: 'center' });

  doc.setFillColor(...navy);
  doc.rect(marginX + leftW, y, centerW, bannerH, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(255, 255, 255);
  doc.text('AVALIAÇÃO DE DESEMPENHO DE', marginX + leftW + centerW / 2, y + 8.5, {
    align: 'center',
  });
  doc.text('PRESTADORES DE SERVIÇOS', marginX + leftW + centerW / 2, y + 14.5, {
    align: 'center',
  });

  const numColW = 19;
  const dateColW = rightW - numColW;
  const rightX = marginX + leftW + centerW;
  doc.setFillColor(...headerIce);
  doc.rect(rightX, y, numColW, 6, 'FD');
  doc.rect(rightX + numColW, y, dateColW, 6, 'FD');
  doc.setFillColor(255, 255, 255);
  doc.rect(rightX, y + 6, numColW, bannerH - 6, 'FD');
  doc.rect(rightX + numColW, y + 6, dateColW, bannerH - 6, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...navy);
  doc.text('Nº:', rightX + numColW / 2, y + 4.2, { align: 'center' });
  doc.text('Data:', rightX + numColW + dateColW / 2, y + 4.2, { align: 'center' });

  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(numAvaliacaoStr, rightX + numColW / 2, y + 14.5, { align: 'center' });
  doc.setFontSize(8.5);
  doc.text(dataAvaliacaoStr, rightX + numColW + dateColW / 2, y + 14.5, { align: 'center' });

  y += bannerH + 2;

  const labelStyle = {
    fillColor: headerIce,
    textColor: navy,
    fontStyle: 'bold' as const,
    fontSize: 7.2,
    cellPadding: { top: 1.4, right: 1.8, bottom: 1.4, left: 1.8 },
  };
  const valStyle = {
    fillColor: [255, 255, 255] as [number, number, number],
    textColor: [15, 23, 42] as [number, number, number],
    fontStyle: 'bold' as const,
    fontSize: 7.5,
    cellPadding: { top: 1.4, right: 1.8, bottom: 1.4, left: 1.8 },
  };

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    tableWidth: totalW,
    theme: 'grid',
    styles: {
      lineColor: borderDark,
      lineWidth: 0.25,
      valign: 'middle',
      overflow: 'linebreak',
    },
    columnStyles: {
      0: { cellWidth: 28 },
      1: { cellWidth: 26 },
      2: { cellWidth: 20 },
      3: { cellWidth: 24 },
      4: { cellWidth: 20 },
      5: { cellWidth: 24 },
      6: { cellWidth: 18 },
      7: { cellWidth: 30 },
    },
    body: [
      [
        { content: 'DIRETORIA:', styles: labelStyle },
        { content: avaliacao.diretoria || '—', styles: valStyle },
        { content: 'REGIONAL:', styles: labelStyle },
        { content: avaliacao.regional || '—', styles: valStyle },
        { content: 'GERÊNCIA:', styles: labelStyle },
        { content: avaliacao.gerencia || '—', styles: valStyle },
        { content: 'UNID.:', styles: labelStyle },
        { content: avaliacao.unidade || '—', styles: valStyle },
      ],
      [
        { content: 'Razão social:', styles: labelStyle },
        { content: contrato.contratada, colSpan: 4, styles: valStyle },
        { content: 'CNPJ:', styles: labelStyle },
        { content: contrato.cnpj, colSpan: 2, styles: { ...valStyle, halign: 'center' } },
      ],
      [
        { content: 'Endereço:', styles: labelStyle },
        { content: avaliacao.endereco || '—', colSpan: 4, styles: valStyle },
        { content: 'BAIRRO:', styles: labelStyle },
        { content: avaliacao.bairro || '—', colSpan: 2, styles: valStyle },
      ],
      [
        { content: 'Cidade:', styles: labelStyle },
        { content: avaliacao.cidade || contrato.municipio || '—', colSpan: 2, styles: valStyle },
        { content: 'CEP:', styles: labelStyle },
        { content: avaliacao.cep || '—', styles: { ...valStyle, halign: 'center' } },
        { content: 'Telefone:', styles: labelStyle },
        { content: avaliacao.telefone || '—', colSpan: 2, styles: { ...valStyle, halign: 'center' } },
      ],
      [
        { content: 'Nº Contrato / AES:', styles: labelStyle },
        { content: contrato.numero, colSpan: 2, styles: valStyle },
        { content: 'Valor R$:', styles: labelStyle },
        { content: formatNumberBR(contrato.valorInicial), colSpan: 2, styles: { ...valStyle, halign: 'right' } },
        { content: 'Início da obra:', styles: { ...labelStyle, halign: 'center' } },
        { content: 'Término da obra:', styles: { ...labelStyle, halign: 'center' } },
      ],
      [
        { content: 'Nº Aditivo:', styles: labelStyle },
        { content: numeroAditivoStr, colSpan: 2, styles: valStyle },
        { content: 'Valor R$:', styles: labelStyle },
        {
          content: aditivosContrato.length > 0 ? formatNumberBR(valorAditivos) : '0,00',
          colSpan: 2,
          styles: { ...valStyle, halign: 'right' },
        },
        { content: formatDateBR(contrato.dataInicio), styles: { ...valStyle, halign: 'center' } },
        { content: formatDateBR(contrato.dataFim), styles: { ...valStyle, halign: 'center' } },
      ],
      [
        { content: 'Nº Boletim Med.:', styles: labelStyle },
        { content: String(medicao.numero), colSpan: 2, styles: { ...valStyle, halign: 'center' } },
        { content: 'Valor R$:', styles: labelStyle },
        {
          content: formatNumberBR(medicao.valor),
          colSpan: 2,
          styles: { ...valStyle, halign: 'right' },
        },
        { content: 'Objeto do Contrato ou AES:', colSpan: 2, styles: labelStyle },
      ],
      [
        {
          content: contrato.objeto,
          colSpan: 8,
          styles: {
            ...valStyle,
            fontStyle: 'normal',
            fontSize: 7.5,
            cellPadding: { top: 2.2, right: 2.2, bottom: 2.5, left: 2.2 },
          },
        },
      ],
    ],
  });

  y = getLastTableY(doc, y + 50) + 2.5;

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    tableWidth: totalW,
    theme: 'grid',
    styles: {
      lineColor: borderDark,
      lineWidth: 0.25,
      fontSize: 7.8,
      textColor: [15, 23, 42],
      valign: 'middle',
      cellPadding: { top: 1.8, right: 2, bottom: 1.8, left: 2 },
    },
    headStyles: {
      fillColor: navy,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
    },
    columnStyles: {
      0: { cellWidth: 72, halign: 'left' },
      1: { cellWidth: 18, halign: 'center', fontStyle: 'bold' },
      2: { cellWidth: 25, halign: 'center' },
      3: { cellWidth: 25, halign: 'center' },
      4: { cellWidth: 25, halign: 'center' },
      5: { cellWidth: 25, halign: 'right', fontStyle: 'bold' },
    },
    head: [
      [
        { content: 'TÓPICOS / OBRA', rowSpan: 2, styles: { valign: 'middle', halign: 'center' } },
        { content: 'Peso', styles: { fontSize: 7.5 } },
        { content: 'BOM', styles: { fontSize: 8 } },
        { content: 'REGULAR', styles: { fontSize: 8 } },
        { content: 'RUIM', styles: { fontSize: 8 } },
        { content: 'Nota', styles: { fontSize: 8 } },
      ],
      [
        { content: String(calc.somaPesos), styles: { fontSize: 7.5 } },
        { content: '75', styles: { fontSize: 7.5 } },
        { content: '50', styles: { fontSize: 7.5 } },
        { content: '0', styles: { fontSize: 7.5 } },
        { content: '(B+R+Ru)×Peso', styles: { fontSize: 6.5 } },
      ],
    ],
    body: calc.itensCalculados.map((it) => {
      const bomTxt =
        it.bom !== 0 || it.conceitoSelecionado === 'BOM'
          ? formatNumberBR(it.bom, it.bom % 1 === 0 ? 0 : 2)
          : '';
      const regTxt =
        it.regular !== 0 || it.conceitoSelecionado === 'REGULAR'
          ? formatNumberBR(it.regular, it.regular % 1 === 0 ? 0 : 2)
          : '';
      const ruimTxt =
        it.ruim !== 0 || it.conceitoSelecionado === 'RUIM'
          ? formatNumberBR(it.ruim, it.ruim % 1 === 0 ? 0 : 2)
          : '';
      return [
        it.titulo,
        String(it.peso),
        bomTxt,
        regTxt,
        ruimTxt,
        formatNumberBR(it.notaFinal),
      ];
    }),
  });

  y = getLastTableY(doc, y + 48) + 2;

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    tableWidth: totalW,
    theme: 'grid',
    styles: {
      lineColor: borderDark,
      lineWidth: 0.25,
      halign: 'center',
      valign: 'middle',
      cellPadding: { top: 1.6, right: 2, bottom: 1.6, left: 2 },
    },
    columnStyles: {
      0: { cellWidth: 63.34 },
      1: { cellWidth: 63.33 },
      2: { cellWidth: 63.33 },
    },
    body: [
      [
        { content: 'Média Anterior (MA)', styles: { ...labelStyle, halign: 'center' } },
        { content: 'Nota Média no Período (NMA)', styles: { ...labelStyle, halign: 'center' } },
        { content: 'Média Atual Acumulada (MAA)', styles: { ...labelStyle, halign: 'center' } },
      ],
      [
        {
          content: avaliacao.mediaAnterior !== null ? formatNumberBR(avaliacao.mediaAnterior) : '—',
          styles: { ...valStyle, halign: 'center', fontSize: 9.5 },
        },
        {
          content: formatNumberBR(calc.nma),
          styles: { ...valStyle, halign: 'center', fontSize: 9.5 },
        },
        {
          content: formatNumberBR(calc.maa),
          styles: { ...valStyle, halign: 'center', fontSize: 9.5 },
        },
      ],
    ],
  });

  y = getLastTableY(doc, y + 14) + 2;

  const complianceH = 9;
  doc.setDrawColor(...borderDark);
  doc.setFillColor(255, 255, 255);
  doc.rect(marginX, y, totalW, complianceH, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('Quanto ao contrato: Deixou de cumprir alguma cláusula do contrato?', marginX + 2.5, y + 5.8);

  const simX = marginX + 124;
  doc.setFontSize(8);
  doc.text('Sim*', simX, y + 5.8);
  doc.rect(simX + 9, y + 2, 7, 5, 'D');
  if (avaliacao.descumpriuClausula) {
    doc.setFont('helvetica', 'bold');
    doc.text('X', simX + 12.5, y + 5.8, { align: 'center' });
  }

  const naoX = marginX + 156;
  doc.text('Não', naoX, y + 5.8);
  doc.rect(naoX + 9, y + 2, 7, 5, 'D');
  if (!avaliacao.descumpriuClausula) {
    doc.setFont('helvetica', 'bold');
    doc.text('X', naoX + 12.5, y + 5.8, { align: 'center' });
  }

  y += complianceH;

  doc.setFillColor(...headerIce);
  doc.rect(marginX, y, totalW, 5.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...navy);
  doc.text('OBSERVAÇÕES:', marginX + 2.5, y + 4);
  y += 5.5;

  const obsText = avaliacao.observacoes?.trim() || 'Sem observações adicionais registradas.';
  const obsLines = doc.splitTextToSize(obsText, totalW - 6);
  const obsBoxH = Math.max(24, obsLines.length * 4 + 10);

  if (y + obsBoxH + 46 > 286) {
    doc.addPage();
    y = 14;
  }

  doc.setFillColor(255, 255, 255);
  doc.rect(marginX, y, totalW, obsBoxH, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text(obsLines, marginX + 2.5, y + 4.8);

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(6.8);
  doc.setTextColor(71, 85, 105);
  doc.text('* Informar no campo de observações.', marginX + 2.5, y + obsBoxH - 2);
  y += obsBoxH + 2;

  const sigHeaderH = 6;
  const sigBodyH = 34;
  const colWidths = [52, 52, 52, 34];
  const avList = [
    avaliacao.avaliadores[0] ?? {
      papel: 'Fiscal avaliador 01',
      nome: contrato.fiscal,
      cargoRegistro: config.creaFiscal || 'Fiscal do Contrato',
      matricula: '',
      portaria: '',
    },
    avaliacao.avaliadores[1] ?? {
      papel: 'Fiscal avaliador 02',
      nome: '',
      cargoRegistro: '',
      matricula: '',
      portaria: '',
    },
    avaliacao.avaliadores[2] ?? {
      papel: 'Gestor avaliador 03',
      nome: contrato.gestor,
      cargoRegistro: 'Gestor do Contrato',
      matricula: '',
      portaria: '',
    },
  ];

  let curX = marginX;
  for (let i = 0; i < 4; i += 1) {
    const w = colWidths[i];
    doc.setFillColor(...headerIce);
    doc.rect(curX, y, w, sigHeaderH, 'FD');
    doc.setFillColor(255, 255, 255);
    doc.rect(curX, y + sigHeaderH, w, sigBodyH, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...navy);
    const title = i < 3 ? `${avList[i].papel}:` : 'Data:';
    doc.text(title, curX + w / 2, y + 4.2, { align: 'center' });

    if (i < 3) {
      const av = avList[i];
      doc.setDrawColor(100, 116, 139);
      doc.line(curX + 4, y + sigHeaderH + 14, curX + w - 4, y + sigHeaderH + 14);

      doc.setFont('helvetica', 'bolditalic');
      doc.setFontSize(7.3);
      doc.setTextColor(15, 23, 42);
      if (av.nome.trim()) {
        const nomeWrapped = doc.splitTextToSize(av.nome, w - 4);
        doc.text(nomeWrapped[0] ?? av.nome, curX + w / 2, y + sigHeaderH + 18.5, {
          align: 'center',
        });
      }

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(51, 65, 85);
      let lineY = y + sigHeaderH + 22.5;
      if (av.cargoRegistro.trim()) {
        const cr = doc.splitTextToSize(av.cargoRegistro, w - 4);
        doc.text(cr[0] ?? av.cargoRegistro, curX + w / 2, lineY, { align: 'center' });
        lineY += 3.3;
      }
      if (av.matricula.trim()) {
        doc.text(`Matrícula ${av.matricula}`, curX + w / 2, lineY, { align: 'center' });
        lineY += 3.3;
      }
      if (av.portaria.trim()) {
        const pt = doc.splitTextToSize(av.portaria, w - 4);
        doc.text(pt[0] ?? av.portaria, curX + w / 2, lineY, { align: 'center' });
      }
    } else {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);
      doc.text(dataAvaliacaoStr, curX + w / 2, y + sigHeaderH + 18, { align: 'center' });
    }

    curX += w;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `FiscalObra Pro · Avaliação de Desempenho nº ${numAvaliacaoStr} · Boletim de Medição ${medicao.numero}`,
    marginX,
    291
  );

  await saveAndDownloadPdf(
    doc,
    `avaliacao-desempenho-bm-${numAvaliacaoStr}-${contrato.numero}.pdf`
  );
}

export async function gerarPdfRelatorioCompiladoMedicao(
  params: RelatorioCompiladoMedicaoParams
): Promise<RelatorioCompiladoMedicaoResultado> {
  const {
    db,
    contrato,
    medicao,
    aditivos = db.aditivos ?? [],
    avaliacoes = [],
    ncs = db.naoConformidades ?? [],
    diarios = db.diarios ?? [],
    processosGefispag = db.processosGefispag ?? [],
    recebimentos = db.recebimentos ?? [],
    paralisacoes,
    destinatariosEmails,
  } = params;

  const config = db.configuracoes;
  const doc = new jsPDF();
  const numStr = medicao.numero.toString().padStart(2, '0');
  const saldo = calcularSaldoContrato(contrato, aditivos, db.medicoes ?? [medicao]);

  const eventosParalisacao = ordenarParalisacoesPdf(
    paralisacoes ?? obterParalisacoesContratoLocal(contrato.id)
  );
  const resumoParalisacoes = calcularResumoParalisacoes(eventosParalisacao);
  const diasParalisados = resumoParalisacoes.diasParalisados;
  const terminoProjetado =
    diasParalisados > 0
      ? formatDateBR(adicionarDiasIso(contrato.dataFim, diasParalisados))
      : formatDateBR(contrato.dataFim);

  let y = addHeader(
    doc,
    config,
    `RELATÓRIO ÚNICO COMPILADO — MEDIÇÃO Nº ${numStr} (${medicao.competencia})`,
    `Contrato ${contrato.numero} · ${formatarLinhaContratadaPdf(contrato.contratada, contrato.cnpj)} · Destinatários: ${destinatariosEmails.join(', ') || 'Não informados'}`
  );

  autoTable(doc, {
    startY: y + 2,
    theme: 'grid',
    styles: { fontSize: 8.3, cellPadding: 2.3 },
    body: [
      ['Objeto do Contrato', contrato.objeto],
      ['Município / Processo', `${contrato.municipio} · Processo ${contrato.processo}`],
      [
        'Vigência / Término Projetado',
        `${formatDateBR(contrato.dataInicio)} a ${formatDateBR(contrato.dataFim)} · Projetado: ${terminoProjetado} (${diasParalisados}d paralisados)`,
      ],
      [
        'Financeiro do Contrato',
        `Inicial: ${formatCurrencyBR(saldo.valorInicial)} · Aditivos: ${formatCurrencyBR(saldo.totalAditivosValor)} · Atual: ${formatCurrencyBR(saldo.valorAtual)} · Executado: ${formatCurrencyBR(saldo.executado)} (${saldo.percentual.toFixed(1)}%) · Saldo: ${formatCurrencyBR(saldo.saldo)}`,
      ],
      [
        'Dados da Medição',
        `Nº ${numStr} · Período ${formatDateBR(medicao.dataInicio)} a ${formatDateBR(medicao.dataFim)} · Valor: ${formatCurrencyBR(medicao.valor)} (${medicao.percentual.toFixed(2)}%) · Status: ${medicao.status}`,
      ],
      [
        'Nota Fiscal',
        medicao.notaFiscal?.numero
          ? `${medicao.notaFiscal.numero}${medicao.notaFiscal.serie ? ` (Série ${medicao.notaFiscal.serie})` : ''} · Emissão ${formatDateBR(medicao.notaFiscal.dataEmissao)} · ${formatCurrencyBR(medicao.notaFiscal.valor)}`
          : 'Não vinculada',
      ],
      ['Fiscal / Gestor', `${contrato.fiscal} (${config.creaFiscal}) · Gestor: ${contrato.gestor}`],
    ],
  });

  y = getLastTableY(doc, y + 40) + 7;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 74, 143);
  doc.text('1. Itens Medidos na Competência', 14, y);

  autoTable(doc, {
    startY: y + 3,
    theme: 'striped',
    styles: { fontSize: 7.8, cellPadding: 2 },
    headStyles: { fillColor: [0, 74, 143], textColor: [255, 255, 255] },
    head: [['Código', 'Descrição', 'Unid', 'Qtd Medida', 'Unitário', 'Valor Medido']],
    body:
      medicao.itensMedidos.length > 0
        ? medicao.itensMedidos.map((item) => [
            item.codigo,
            item.descricao,
            item.unidade,
            formatNumberBR(item.quantidadeMedida),
            formatCurrencyBR(item.precoUnitario),
            formatCurrencyBR(item.valorMedido),
          ])
        : [['—', 'Nenhum item registrado nesta medição', '—', '—', '—', 'R$ 0,00']],
    foot: [['', '', '', '', 'TOTAL', formatCurrencyBR(medicao.valor)]],
    footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
  });

  y = getLastTableY(doc, y + 25) + 7;

  if (medicao.memoriasCalculo.length > 0) {
    if (y > 235) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 74, 143);
    doc.text('2. Memória de Cálculo', 14, y);

    autoTable(doc, {
      startY: y + 3,
      theme: 'grid',
      styles: { fontSize: 7.8, cellPadding: 2 },
      headStyles: { fillColor: [0, 137, 123], textColor: [255, 255, 255] },
      head: [['Serviço', 'Local', 'Fórmula', 'Resultado']],
      body: medicao.memoriasCalculo.map((mc) => [
        mc.descricao,
        mc.local,
        mc.formula,
        `${formatNumberBR(mc.valor)} ${mc.unidade}`,
      ]),
    });

    y = getLastTableY(doc, y + 22) + 7;
  }

  if (medicao.parecerFiscal) {
    if (y > 235) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 74, 143);
    doc.text('3. Parecer Técnico do Fiscal', 14, y);
    y += 4;

    const textoParecer = `${medicao.parecerFiscal.texto}\nConclusão: ${medicao.parecerFiscal.conclusao} · Fiscal: ${medicao.parecerFiscal.fiscal} · Data: ${formatDateBR(medicao.parecerFiscal.data)}`;
    const alturaParecer = calcularAlturaParagrafosJustificados(doc, textoParecer, 176, 4.2);
    const boxParecerH = Math.max(20, alturaParecer + 10);

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(14, y, 182, boxParecerH, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    desenharParagrafosJustificados(doc, textoParecer, 17, y + 6, 176, 4.2);
    y += boxParecerH + 7;
  }

  const avaliacoesRelacionadas: AvaliacaoDesempenho[] = [
    ...avaliacoes.filter(
      (av) =>
        av.medicaoId === medicao.id ||
        (av as AvaliacaoDesempenho & { contratoId?: string }).contratoId === contrato.id
    ),
    ...(medicao.avaliacaoDesempenho ? [medicao.avaliacaoDesempenho] : []),
  ].filter(
    (av, index, arr) =>
      arr.findIndex(
        (item) =>
          item.medicaoId === av.medicaoId &&
          item.atualizadoEm === av.atualizadoEm &&
          item.nma === av.nma
      ) === index
  );

  if (avaliacoesRelacionadas.length > 0) {
    if (y > 235) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 74, 143);
    doc.text('4. Avaliações de Desempenho Registradas', 14, y);

    autoTable(doc, {
      startY: y + 3,
      theme: 'striped',
      styles: { fontSize: 7.8, cellPadding: 2 },
      headStyles: { fillColor: [27, 54, 93], textColor: [255, 255, 255] },
      head: [['Atualizado em', 'NMA / MAA', 'Descumpriu Cláusula', 'Observações']],
      body: avaliacoesRelacionadas.map((av) => [
        av.atualizadoEm ? formatDateBR(av.atualizadoEm) : '—',
        `${formatNumberBR(av.nma)} / ${formatNumberBR(av.maa)}`,
        av.descumpriuClausula ? 'Sim' : 'Não',
        av.observacoes || '—',
      ]),
    });

    y = getLastTableY(doc, y + 22) + 7;
  }

  const diariosContrato = diarios
    .filter((d) => d.contratoId === contrato.id)
    .sort((a, b) => (a.data || '').localeCompare(b.data || ''));

  if (diariosContrato.length > 0) {
    if (y > 235) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 74, 143);
    doc.text(`5. Diários de Obra (RDOs) do Contrato (${diariosContrato.length})`, 14, y);

    autoTable(doc, {
      startY: y + 3,
      theme: 'striped',
      styles: { fontSize: 7.8, cellPadding: 2 },
      headStyles: { fillColor: [0, 74, 143], textColor: [255, 255, 255] },
      head: [['Data RDO', 'Status', 'Paralisado', 'Atividades / Relato']],
      body: diariosContrato.map((d) => {
        const resumoAtividades =
          d.atividades.length > 0
            ? d.atividades.map((a) => `${a.descricao} (${a.percentual}%)`).join('; ')
            : d.observacoes || '—';
        return [
          formatDateBR(d.data),
          d.status,
          d.paralisado ? 'Sim' : 'Não',
          resumoAtividades,
        ];
      }),
    });

    y = getLastTableY(doc, y + 22) + 7;
  }

  const ncsContrato = ncs.filter((n) => n.contratoId === contrato.id);
  if (ncsContrato.length > 0) {
    if (y > 235) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 74, 143);
    doc.text(`6. Não Conformidades do Contrato (${ncsContrato.length})`, 14, y);

    autoTable(doc, {
      startY: y + 3,
      theme: 'striped',
      styles: { fontSize: 7.8, cellPadding: 2 },
      headStyles: { fillColor: [185, 28, 28], textColor: [255, 255, 255] },
      head: [['Código', 'Título / Descrição', 'Gravidade', 'Prazo', 'Status']],
      body: ncsContrato.map((n) => [
        n.codigo,
        `${n.titulo}${n.descricao ? ` — ${n.descricao}` : ''}`,
        n.gravidade,
        formatDateBR(n.dataLimite),
        n.status,
      ]),
    });

    y = getLastTableY(doc, y + 22) + 7;
  }

  const processosContrato = processosGefispag.filter((p) => p.contratoId === contrato.id);
  if (processosContrato.length > 0) {
    if (y > 235) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 74, 143);
    doc.text(`7. Processos GEFISPAG do Contrato (${processosContrato.length})`, 14, y);

    autoTable(doc, {
      startY: y + 3,
      theme: 'grid',
      styles: { fontSize: 7.8, cellPadding: 2 },
      headStyles: { fillColor: [0, 137, 123], textColor: [255, 255, 255] },
      head: [['Processo / NF', 'Competência', 'Bruto / Líquido', 'Etapa']],
      body: processosContrato.map((p) => [
        `${p.numeroProcesso} · NF ${p.notaFiscal}`,
        p.competencia,
        `${formatCurrencyBR(p.valorBruto)} / ${formatCurrencyBR(p.valorLiquido)}`,
        p.statusWorkflow,
      ]),
    });

    y = getLastTableY(doc, y + 22) + 7;
  }

  const termosContrato = recebimentos.filter((t) => t.contratoId === contrato.id);
  if (termosContrato.length > 0) {
    if (y > 235) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 74, 143);
    doc.text(`8. Termos de Recebimento do Contrato (${termosContrato.length})`, 14, y);

    autoTable(doc, {
      startY: y + 3,
      theme: 'striped',
      styles: { fontSize: 7.8, cellPadding: 2 },
      headStyles: { fillColor: [27, 54, 93], textColor: [255, 255, 255] },
      head: [['Número / Tipo', 'Emissão', 'Responsáveis', 'Status / Observações']],
      body: termosContrato.map((t) => [
        `${t.numero} (${t.tipo === 'PROVISORIO' ? 'Provisório' : 'Definitivo'})`,
        formatDateBR(t.dataEmissao),
        `Fiscal: ${t.fiscalResponsavel} · Gestor: ${t.gestorResponsavel}`,
        `${t.status}${t.observacoes ? ` — ${t.observacoes}` : ''}`,
      ]),
    });

    y = getLastTableY(doc, y + 22) + 7;
  }

  const linhasHistorico: string[][] = [];
  if (medicao.parecerFiscal) {
    linhasHistorico.push([
      formatDateBR(medicao.parecerFiscal.data),
      medicao.parecerFiscal.fiscal,
      `Parecer da Medição Nº ${numStr}: ${medicao.parecerFiscal.conclusao}`,
    ]);
  }
  for (const ev of eventosParalisacao) {
    linhasHistorico.push([
      ev.data ? formatDateBR(ev.data) : '—',
      'Fiscalização / Gestão',
      `${ev.tipo === 'PARALISACAO' ? 'Paralisação' : 'Reinício'} — ${ev.motivo || 'Sem motivo informado'}`,
    ]);
  }
  for (const nc of ncsContrato) {
    for (const h of nc.historico ?? []) {
      linhasHistorico.push([
        formatDateBR(h.data),
        h.usuario,
        `[${nc.codigo}] ${h.descricao}`,
      ]);
    }
  }

  if (linhasHistorico.length > 0) {
    if (y > 235) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 74, 143);
    doc.text('9. Histórico de Tramitação e Ocorrências', 14, y);

    autoTable(doc, {
      startY: y + 3,
      theme: 'striped',
      styles: { fontSize: 7.8, cellPadding: 2 },
      headStyles: { fillColor: [0, 74, 143], textColor: [255, 255, 255] },
      head: [['Data', 'Responsável', 'Evento']],
      body: linhasHistorico,
    });

    y = getLastTableY(doc, y + 22) + 7;
  }

  const logsAuditoria = (db.auditoria ?? []).filter((a) => {
    const alvo = `${a.entidade} ${a.detalhes}`.toLowerCase();
    return (
      alvo.includes(contrato.numero.toLowerCase()) ||
      alvo.includes(contrato.id.toLowerCase()) ||
      alvo.includes(medicao.id.toLowerCase()) ||
      alvo.includes(`medição ${medicao.numero}`) ||
      alvo.includes(`medicao ${medicao.numero}`)
    );
  });

  if (logsAuditoria.length > 0) {
    if (y > 235) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 74, 143);
    doc.text('10. Registros de Auditoria Administrativa', 14, y);

    autoTable(doc, {
      startY: y + 3,
      theme: 'grid',
      styles: { fontSize: 7.8, cellPadding: 2 },
      headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255] },
      head: [['Data', 'Usuário', 'Entidade', 'Ação', 'Detalhes']],
      body: logsAuditoria.map((a) => [
        formatDateBR(a.data),
        a.usuario,
        a.entidade,
        a.acao,
        a.detalhes,
      ]),
    });

    y = getLastTableY(doc, y + 22) + 7;
  }

  const obsContrato =
    (contrato as Contrato & { observacoes?: string }).observacoes?.trim() ||
    'Sem observações adicionais registradas no contrato.';
  if (y > 235) {
    doc.addPage();
    y = 20;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 74, 143);
  doc.text('11. Observações do Contrato', 14, y);
  y += 4;

  const alturaObs = calcularAlturaParagrafosJustificados(doc, obsContrato, 176, 4.2);
  const boxObsH = Math.max(20, alturaObs + 10);
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(14, y, 182, boxObsH, 2, 2, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  desenharParagrafosJustificados(doc, obsContrato, 17, y + 6, 176, 4.2);
  y += boxObsH;

  const fotosCompiladas: FotoPdfItem[] = [
    ...(Array.isArray(medicao.fotos) ? medicao.fotos : []).map((f) => ({
      id: f.id,
      url: f.url,
      categoria: f.categoria,
      descricao: f.observacao,
      dataHora: f.dataHora,
      latitude: f.latitude,
      longitude: f.longitude,
      origem: `Medição Nº ${numStr}`,
      contratoNumero: contrato.numero,
    })),
    ...diariosContrato.flatMap((d) =>
      (Array.isArray(d.fotos) ? d.fotos : []).map((f) => ({
        id: f.id,
        url: f.url,
        categoria: f.categoria,
        descricao: f.descricao,
        dataHora: f.dataHora,
        latitude: f.latitude,
        longitude: f.longitude,
        origem: `RDO ${formatDateBR(d.data)}`,
        contratoNumero: contrato.numero,
      }))
    ),
    ...ncsContrato.flatMap((ncItem) => extrairFotosEvidenciaNc(ncItem, contrato)),
  ];

  if (fotosCompiladas.length > 0) {
    y = await drawMapaPontosGpsBlock(doc, y, fotosCompiladas, 256);
    y = await drawFotosBlock(
      doc,
      y,
      fotosCompiladas,
      '12. REGISTRO FOTOGRÁFICO CONSOLIDADO (MEDIÇÃO, RDOs E NCs)',
      256
    );
  }

  drawCamposAssinaturaFisica(
    doc,
    y,
    medicao.assinaturas ?? [],
    [
      { nome: contrato.fiscal, cargo: 'Fiscal do Contrato', registro: config.creaFiscal },
      { nome: contrato.gestor, cargo: 'Gestor do Contrato' },
    ]
  );

  const fileName = `relatorio-compilado-medicao-${numStr}-${contrato.numero}.pdf`;
  const blob = doc.output('blob');
  try {
    await deviceStorage.saveFileToDevice(blob, fileName);
  } catch {
    // Ignora falha de índice local
  }
  doc.save(fileName);

  const base64 = await blobToBase64(blob);
  return {
    blob,
    base64,
    fileName,
    destinatarios: destinatariosEmails,
  };
}
