import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Quote, WorkshopProfile, DamagePhoto, QuoteItem } from '../types';
import { formatCurrencyBRL } from './calculator';

export interface GeneratePdfResult {
  pdf: jsPDF;
  blob: Blob;
  file: File;
  dataUrl: string;
}

export interface PdfGenerationOptions {
  photosList?: DamagePhoto[];
  photoLayout?: '2_per_page' | '4_per_page' | '6_per_page';
  photoFit?: 'contain' | 'cover';
}

interface ProcessedImage {
  dataUrl: string;
  width: number;
  height: number;
}

async function prepareImageForPdf(src: string, maxDim = 900): Promise<ProcessedImage | null> {
  if (!src) return null;

  return new Promise((resolve) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }

    const timeout = window.setTimeout(() => resolve(null), 5000);

    img.onload = () => {
      window.clearTimeout(timeout);
      try {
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
        if (!ctx) {
          resolve(null);
          return;
        }

        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);

        resolve({
          dataUrl: canvas.toDataURL('image/jpeg', 0.82),
          width: w,
          height: h,
        });
      } catch {
        resolve(null);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timeout);
      resolve(null);
    };

    img.src = src;
  });
}

function getItensComMargemEmbutida(quote: Quote): QuoteItem[] {
  const somaItens = quote.itens.reduce((acc, it) => acc + (it.valorTotalItem || 0), 0);
  const subtotalEsperado =
    (quote.subtotalMaoDeObra || 0) +
    (quote.subtotalInsumosFracionados || 0) +
    (quote.subtotalPecasReposicao || 0) +
    (quote.valorLucro || 0);

  if (somaItens > 0 && Math.abs(somaItens - subtotalEsperado) > 0.05 && subtotalEsperado > somaItens) {
    const fator = subtotalEsperado / somaItens;
    return quote.itens.map((it) => ({
      ...it,
      valorTotalItem: Math.round(it.valorTotalItem * fator * 100) / 100,
    }));
  }

  return quote.itens;
}

function cleanPhotoDescription(desc: string, index: number): string {
  if (!desc || /whatsapp image/i.test(desc)) {
    return `Registro Fotográfico de Vistoria #${index + 1}`;
  }
  return desc;
}

export async function generateQuotePdf(
  quote: Quote,
  workshop: WorkshopProfile,
  filename: string = 'Orcamento.pdf',
  options?: PdfGenerationOptions
): Promise<GeneratePdfResult> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 12;
  const contentWidth = pageWidth - margin * 2; // 186mm

  const activePhotos = options?.photosList ?? quote.fotosAvarias ?? [];
  const [logoImg, ...processedPhotos] = await Promise.all([
    workshop.logotipoUrl ? prepareImageForPdf(workshop.logotipoUrl, 400) : Promise.resolve(null),
    ...activePhotos.map((foto) => prepareImageForPdf(foto.url, 950)),
  ]);

  // =========================================================================
  // CABEÇALHO OFICIAL (MAIS ALTO E LEGÍVEL)
  // =========================================================================
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 40, 'F');
  doc.setFillColor(212, 175, 55);
  doc.rect(0, 40, pageWidth, 1.5, 'F');

  let leftTextX = margin;

  if (logoImg) {
    const maxLogoH = 22;
    const maxLogoW = 40;
    const ratio = Math.min(maxLogoW / logoImg.width, maxLogoH / logoImg.height);
    const drawW = logoImg.width * ratio;
    const drawH = logoImg.height * ratio;
    doc.addImage(logoImg.dataUrl, 'JPEG', margin, 9 + (maxLogoH - drawH) / 2, drawW, drawH);
    leftTextX = margin + drawW + 4;
  } else {
    doc.setFillColor(30, 41, 59);
    doc.setDrawColor(212, 175, 55);
    doc.roundedRect(margin, 9, 18, 22, 2, 2, 'FD');
    doc.setTextColor(250, 204, 21);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('FAP', margin + 9, 22, { align: 'center' });
    leftTextX = margin + 22;
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15.5);
  doc.text((workshop.nomeOficina || 'FLEET AUTO PRO').toUpperCase(), leftTextX, 15.5);

  doc.setTextColor(250, 204, 21);
  doc.setFontSize(9);
  doc.text('GESTÃO AUTOMOTIVA • FUNILARIA & PINTURA', leftTextX, 21.5);

  if (workshop.razaoSocial) {
    doc.setTextColor(203, 213, 225);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(workshop.razaoSocial, leftTextX, 27.5);
  }

  const rightX = pageWidth - margin;
  doc.setTextColor(241, 245, 249);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  let rightY = 12.5;

  if (workshop.cnpj) {
    doc.text(`CNPJ: ${workshop.cnpj}`, rightX, rightY, { align: 'right' });
    rightY += 5.2;
  }
  const enderecoCompleto = [workshop.endereco, workshop.cidadeUf].filter(Boolean).join(' - ');
  if (enderecoCompleto) {
    const endLines = doc.splitTextToSize(enderecoCompleto, 80);
    doc.text(endLines, rightX, rightY, { align: 'right' });
    rightY += endLines.length * 4.8;
  }
  const contatos = [
    workshop.telefoneWhatsApp ? `WhatsApp: ${workshop.telefoneWhatsApp}` : '',
    workshop.telefoneFixo ? `Fixo: ${workshop.telefoneFixo}` : '',
  ]
    .filter(Boolean)
    .join(' | ');
  if (contatos) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(250, 204, 21);
    doc.text(contatos, rightX, rightY + 0.5, { align: 'right' });
  }

  // =========================================================================
  // DADOS DO CLIENTE / VEÍCULO & ORÇAMENTO OFICIAL (FONTES 10PT - 13PT)
  // =========================================================================
  const cursorY = 46;
  const leftColW = 116;
  const rightColW = 66;
  const rightColX = margin + leftColW + 4;

  // Box Cliente
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, cursorY, leftColW, 22, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('DADOS DO CLIENTE', margin + 3.5, cursorY + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(30, 41, 59);
  doc.text(`Nome: ${quote.cliente.nome || 'Não informado'}`, margin + 3.5, cursorY + 12.5);
  const telDoc = [
    `Tel/WhatsApp: ${quote.cliente.telefone || 'Não informado'}`,
    quote.cliente.documento ? `CPF/CNPJ: ${quote.cliente.documento}` : '',
  ]
    .filter(Boolean)
    .join('  •  ');
  doc.setFontSize(9.5);
  doc.text(telDoc, margin + 3.5, cursorY + 18.5);

  // Box Veículo
  const vehY = cursorY + 24.5;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, vehY, leftColW, 20, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('IDENTIFICAÇÃO DO VEÍCULO', margin + 3.5, vehY + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(30, 41, 59);
  const modeloCompleto = `${quote.veiculo.marca ? quote.veiculo.marca + ' ' : ''}${quote.veiculo.modelo || 'Veículo'}${
    quote.veiculo.ano ? ` (${quote.veiculo.ano})` : ''
  }`;
  doc.text(`Veículo: ${modeloCompleto}`, margin + 3.5, vehY + 12.2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(`Placa: ${quote.veiculo.placa || 'A DEFINIR'}`, margin + 3.5, vehY + 17.5);
  if (quote.veiculo.cor) {
    doc.setFont('helvetica', 'normal');
    doc.text(`Cor: ${quote.veiculo.cor}`, margin + 58, vehY + 17.5);
  }

  // Box Número e Datas do Orçamento (Direita - altura total 44.5mm)
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(148, 163, 184);
  doc.roundedRect(rightColX, cursorY, rightColW, 44.5, 2, 2, 'FD');

  const tipoLabel =
    quote.tipoOrcamento === 'polimento_estetica'
      ? 'POLIMENTO & ESTÉTICA'
      : quote.tipoOrcamento === 'misto'
      ? 'FUNILARIA & POLIMENTO'
      : 'FUNILARIA E PINTURA';

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(tipoLabel, rightColX + rightColW / 2, cursorY + 7, { align: 'center' });

  doc.setFontSize(13.5);
  doc.setTextColor(15, 23, 42);
  doc.text(quote.numero, rightColX + rightColW / 2, cursorY + 15, { align: 'center' });

  doc.setDrawColor(203, 213, 225);
  doc.line(rightColX + 4, cursorY + 18.5, rightColX + rightColW - 4, cursorY + 18.5);

  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'normal');
  doc.text(`Emissão: ${new Date(quote.dataCriacao).toLocaleDateString('pt-BR')}`, rightColX + 4.5, cursorY + 25.5);
  doc.text(`Validade: ${new Date(quote.dataValidade).toLocaleDateString('pt-BR')}`, rightColX + 4.5, cursorY + 32.5);
  doc.setFont('helvetica', 'bold');
  doc.text(`Prazo: ${quote.prazoExecucaoDias} dias úteis`, rightColX + 4.5, cursorY + 39.5);

  // =========================================================================
  // TABELA DE SERVIÇOS (FONTE 10.5PT PARA LEITURA FÁCIL NO CELULAR)
  // =========================================================================
  const itensExibidos = getItensComMargemEmbutida(quote);
  const totalServicosExibido = itensExibidos.reduce((acc, it) => acc + (it.valorTotalItem || 0), 0);
  const valorTotalFinal = Math.max(0, Math.round((totalServicosExibido - (quote.desconto || 0)) * 100) / 100);
  const sinal50Final = Math.round((valorTotalFinal / 2) * 100) / 100;
  const restante50Final = Math.round((valorTotalFinal - sinal50Final) * 100) / 100;

  const tableBody = itensExibidos.map((item, idx) => {
    const isPolishing = item.pecaId.startsWith('polimento_') || item.pecaId.startsWith('addon_');
    const categoria = isPolishing
      ? 'Polimento & Estética'
      : item.avaria === 'retoque_rapido'
      ? 'Retoque Rápido'
      : 'Funilaria & Pintura';

    const descPeca = item.observacoes ? `${item.nomePeca}\nObs: ${item.observacoes}` : item.nomePeca;

    return [String(idx + 1), descPeca, categoria, formatCurrencyBRL(item.valorTotalItem)];
  });

  autoTable(doc, {
    startY: vehY + 24,
    margin: { left: margin, right: margin },
    head: [['#', 'PEÇA / SERVIÇO / DESCRIÇÃO', 'DISCRIMINAÇÃO', 'PREÇO (R$)']],
    body: tableBody,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 10.5,
      cellPadding: 3.5,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.25,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 9.5,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 11 },
      1: { halign: 'left', cellWidth: 101 },
      2: { halign: 'center', cellWidth: 40, fontStyle: 'bold', textColor: [30, 64, 175], fontSize: 9.5 },
      3: { halign: 'right', cellWidth: 34, fontStyle: 'bold', fontSize: 10.5 },
    },
  });

  // =========================================================================
  // BLOCO FINANCEIRO, GARANTIA E ASSINATURAS (FONTES GRANDES E CLARAS)
  // =========================================================================
  let finalY = (doc as any).lastAutoTable?.finalY ? (doc as any).lastAutoTable.finalY + 7 : 165;

  if (finalY + 100 > pageHeight - margin) {
    doc.addPage();
    finalY = margin + 4;
  }

  const pixBoxW = 108;
  const totalBoxW = 74;
  const totalBoxX = margin + pixBoxW + 4;
  const boxHeight = 50;

  // Caixa Esquerda: Sinal 50% Pix
  doc.setFillColor(15, 23, 42);
  doc.setDrawColor(30, 41, 59);
  doc.roundedRect(margin, finalY, pixBoxW, boxHeight, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(250, 204, 21);
  doc.text('CONDIÇÃO DE ENTRADA: SINAL DE 50% NO PIX', margin + 4, finalY + 6.5);

  // Sub-box Sinal 50%
  doc.setFillColor(6, 78, 59);
  doc.roundedRect(margin + 4, finalY + 9.5, 48.5, 16, 1.5, 1.5, 'F');
  doc.setFontSize(8);
  doc.setTextColor(167, 243, 208);
  doc.text('SINAL ENTRADA (50%):', margin + 6, finalY + 15);
  doc.setFontSize(12);
  doc.setTextColor(255, 255, 255);
  doc.text(formatCurrencyBRL(sinal50Final), margin + 6, finalY + 22.5);

  // Sub-box Saldo 50%
  doc.setFillColor(30, 41, 59);
  doc.roundedRect(margin + 55.5, finalY + 9.5, 48.5, 16, 1.5, 1.5, 'F');
  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text('SALDO ENTREGA (50%):', margin + 57.5, finalY + 15);
  doc.setFontSize(12);
  doc.setTextColor(248, 250, 252);
  doc.text(formatCurrencyBRL(restante50Final), margin + 57.5, finalY + 22.5);

  // Chave Pix e Favorecido
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.text(`Chave Pix (${workshop.tipoChavePix}):`, margin + 4, finalY + 32);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(250, 204, 21);
  doc.text(workshop.chavePix || 'Não cadastrada', margin + pixBoxW - 4, finalY + 32, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text('Favorecido / Titular:', margin + 4, finalY + 38.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(255, 255, 255);
  doc.text(workshop.titularPix || workshop.nomeOficina, margin + pixBoxW - 4, finalY + 38.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(148, 163, 184);
  doc.text('* Execução iniciada mediante confirmação do sinal de 50%.', margin + 4, finalY + 46);

  // Caixa Direita: Resumo de Valores
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(totalBoxX, finalY, totalBoxW, boxHeight, 2, 2, 'FD');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Total Serviços:', totalBoxX + 4, finalY + 8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(formatCurrencyBRL(totalServicosExibido), totalBoxX + totalBoxW - 4, finalY + 8, { align: 'right' });

  if (quote.desconto > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(5, 150, 105);
    doc.text('Desconto:', totalBoxX + 4, finalY + 14.5);
    doc.text(`-${formatCurrencyBRL(quote.desconto)}`, totalBoxX + totalBoxW - 4, finalY + 14.5, { align: 'right' });
  }

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.line(totalBoxX + 4, finalY + 19, totalBoxX + totalBoxW - 4, finalY + 19);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('VALOR TOTAL:', totalBoxX + 4, finalY + 26.5);
  doc.setFontSize(13.5);
  doc.text(formatCurrencyBRL(valorTotalFinal), totalBoxX + totalBoxW - 4, finalY + 26.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  const garantiaResumo = doc.splitTextToSize(`Garantia: ${workshop.textoGarantia || '12 meses'}`, totalBoxW - 8);
  doc.text(garantiaResumo.slice(0, 3), totalBoxX + 4, finalY + 34);

  // Observações Gerais e Assinaturas
  let signY = finalY + boxHeight + 6;
  if (quote.observacoesGerais) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 41, 59);
    doc.text('Observações Gerais e Termos:', margin, signY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    const obsLines = doc.splitTextToSize(quote.observacoesGerais, contentWidth);
    doc.text(obsLines.slice(0, 3), margin, signY + 5);
    signY += obsLines.slice(0, 3).length * 4.5 + 7;
  } else {
    signY += 7;
  }

  const lineW = 80;
  const lineY = signY + 12;
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  doc.line(margin, lineY, margin + lineW, lineY);
  doc.line(pageWidth - margin - lineW, lineY, pageWidth - margin, lineY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(workshop.nomeOficina || 'FLEET AUTO PRO', margin + lineW / 2, lineY + 5, { align: 'center' });
  doc.text(quote.cliente.nome || 'Cliente', pageWidth - margin - lineW / 2, lineY + 5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Responsável Técnico / Funilaria & Pintura', margin + lineW / 2, lineY + 10, { align: 'center' });
  doc.text('Aceite do Cliente e Aprovação do Orçamento', pageWidth - margin - lineW / 2, lineY + 10, { align: 'center' });

  // =========================================================================
  // LAUDO FOTOGRÁFICO DE VISTORIA (LEGENDAS MAIORES E MAIS NÍTIDAS)
  // =========================================================================
  if (activePhotos.length > 0) {
    const layout = options?.photoLayout || '4_per_page';
    const fitMode = options?.photoFit || 'contain';
    const perPage = layout === '2_per_page' ? 2 : layout === '6_per_page' ? 6 : 4;
    const totalPhotoPages = Math.ceil(activePhotos.length / perPage);

    for (let p = 0; p < totalPhotoPages; p++) {
      doc.addPage();

      doc.setFillColor(15, 23, 42);
      doc.rect(0, 0, pageWidth, 25, 'F');
      doc.setFillColor(212, 175, 55);
      doc.rect(0, 25, pageWidth, 1.2, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11.5);
      doc.setTextColor(250, 204, 21);
      doc.text('FLEET AUTO PRO', margin, 10.5);

      doc.setTextColor(255, 255, 255);
      doc.text('• LAUDO FOTOGRÁFICO DE REGISTRO DE AVARIAS', margin + 39, 10.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(226, 232, 240);
      doc.text(
        `Orçamento: ${quote.numero}  •  Veículo: ${modeloCompleto} (${quote.veiculo.placa || 'A DEFINIR'})`,
        margin,
        19
      );

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(250, 204, 21);
      doc.text(`Anexo ${p + 1} de ${totalPhotoPages}`, pageWidth - margin, 15, { align: 'right' });

      const startIdx = p * perPage;
      const pageItems = activePhotos.slice(startIdx, startIdx + perPage);

      const cols = 2;
      const rows = perPage / 2;
      const gapX = 6;
      const gapY = 6;
      const cardW = (contentWidth - gapX) / cols;
      const availH = pageHeight - 31 - 15;
      const cardH = (availH - gapY * (rows - 1)) / rows;
      const imgAreaH = cardH - 18;

      pageItems.forEach((foto, idx) => {
        const globalIndex = startIdx + idx;
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const cardX = margin + col * (cardW + gapX);
        const cardY = 30 + row * (cardH + gapY);

        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(203, 213, 225);
        doc.roundedRect(cardX, cardY, cardW, cardH, 2, 2, 'FD');

        doc.setFillColor(15, 23, 42);
        doc.rect(cardX + 0.5, cardY + 0.5, cardW - 1, imgAreaH, 'F');

        const procImg = processedPhotos[globalIndex];
        if (procImg) {
          const boxW = cardW - 1;
          const boxH = imgAreaH;

          if (fitMode === 'cover') {
            doc.addImage(procImg.dataUrl, 'JPEG', cardX + 0.5, cardY + 0.5, boxW, boxH);
          } else {
            const ratio = Math.min(boxW / procImg.width, boxH / procImg.height);
            const drawW = procImg.width * ratio;
            const drawH = procImg.height * ratio;
            const offsetX = cardX + 0.5 + (boxW - drawW) / 2;
            const offsetY = cardY + 0.5 + (boxH - drawH) / 2;
            doc.addImage(procImg.dataUrl, 'JPEG', offsetX, offsetY, drawW, drawH);
          }
        } else {
          doc.setTextColor(148, 163, 184);
          doc.setFontSize(9.5);
          doc.text('Imagem indisponível', cardX + cardW / 2, cardY + imgAreaH / 2, { align: 'center' });
        }

        doc.setFillColor(15, 23, 42);
        doc.roundedRect(cardX + 3, cardY + 3, 21, 6.5, 1, 1, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(250, 204, 21);
        doc.text(`Foto #${globalIndex + 1}`, cardX + 13.5, cardY + 7.5, { align: 'center' });

        const textY = cardY + imgAreaH + 6;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(15, 23, 42);
        const tituloFoto = cleanPhotoDescription(foto.descricao, globalIndex);
        doc.text(tituloFoto.slice(0, 42), cardX + 3.5, textY);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(71, 85, 105);
        doc.text(`Registro: ${foto.dataHora || ''}`, cardX + 3.5, textY + 6.5);

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(29, 78, 216);
        doc.text('FLEET AUTO PRO', cardX + cardW - 3.5, textY + 6.5, { align: 'right' });
      });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `FLEET AUTO PRO • Laudo fotográfico emitido por ${workshop.nomeOficina || 'Fleet Auto Pro'}`,
        margin,
        pageHeight - 6
      );
      doc.setFont('helvetica', 'bold');
      doc.text(quote.numero, pageWidth - margin, pageHeight - 6, { align: 'right' });
    }
  }

  const blob = doc.output('blob');
  const file = new File([blob], filename, { type: 'application/pdf' });
  const dataUrl = URL.createObjectURL(blob);

  return { pdf: doc, blob, file, dataUrl };
}

export async function downloadQuotePdf(
  quote: Quote,
  workshop: WorkshopProfile,
  filename: string = 'Orcamento.pdf',
  options?: PdfGenerationOptions
): Promise<void> {
  const { pdf } = await generateQuotePdf(quote, workshop, filename, options);
  pdf.save(filename);
}

export async function sharePdfOrWhatsApp(
  quote: Quote,
  workshop: WorkshopProfile,
  filename: string,
  whatsappNumber: string,
  textMessage: string,
  options?: PdfGenerationOptions
): Promise<{ method: 'share' | 'download_and_redirect'; success: boolean }> {
  const { file, pdf } = await generateQuotePdf(quote, workshop, filename, options);

  if (
    typeof navigator !== 'undefined' &&
    navigator.canShare &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        files: [file],
        title: filename,
        text: textMessage,
      });
      return { method: 'share', success: true };
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return { method: 'share', success: false };
      }
    }
  }

  pdf.save(filename);

  const cleanNumber = (whatsappNumber || '').replace(/\D/g, '');
  const encodedText = encodeURIComponent(
    `${textMessage}\n\n📎 *O arquivo PDF oficial do orçamento (${filename}) foi baixado no seu dispositivo.*`
  );

  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const whatsappUrl = isMobile
    ? `https://api.whatsapp.com/send?phone=${cleanNumber}&text=${encodedText}`
    : `https://web.whatsapp.com/send?phone=${cleanNumber}&text=${encodedText}`;

  window.open(whatsappUrl, '_blank');

  return { method: 'download_and_redirect', success: true };
}