/**
 * reports.js - Geração de PDFs (Relatório Diário, Relatório Mensal e Etiquetas A4 3x4)
 * e exportação CSV via jsPDF + AutoTable e QRCodeJS
 */
import { getSettings } from './api.js';
import { formatCurrency, getNowDateTimeStr, showToast } from './utils.js';

function ensureJsPDF() {
  if (!window.jspdf || !window.jspdf.jsPDF) {
    throw new Error('Biblioteca jsPDF não carregada. Verifique a conexão com a CDN.');
  }
  return window.jspdf.jsPDF;
}

/**
 * Monta cabeçalho padrão da empresa nos relatórios PDF
 */
function renderCompanyHeader(doc, title, periodLabel, sessionInfo) {
  const settings = getSettings();
  doc.setFillColor(24, 27, 36);
  doc.rect(0, 0, 210, 38, 'F');

  doc.setTextColor(245, 197, 24);
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.text(settings.brandName || 'Sua Marca', 14, 14);

  doc.setTextColor(240, 240, 240);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`CNPJ: ${settings.cnpj} | Tel: ${settings.phone} | E-mail: ${settings.email}`, 14, 21);
  doc.text(`PIX: ${settings.pix}`, 14, 26);

  doc.setTextColor(245, 197, 24);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text(`${title} (${periodLabel})`, 14, 34);

  doc.setTextColor(40, 40, 40);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  const vendedor = sessionInfo?.vendedor || 'Todos / Geral';
  const abertura = sessionInfo?.abertura || '-';
  const fechamento = sessionInfo?.fechamento || 'Em andamento / N/A';
  doc.text(
    `Emitido em: ${getNowDateTimeStr()} | Vendedor: ${vendedor} | Abertura: ${abertura} | Fechamento: ${fechamento}`,
    14,
    45
  );
}

/**
 * Gera Relatório PDF Diário ou Mensal
 */
export function generateSalesReportPDF({
  type = 'daily', // 'daily' | 'monthly'
  periodLabel,
  vendas = [],
  itensVenda = [],
  devolucoes = [],
  produtos = [],
  vendedores = [],
  sessionInfo = null
}) {
  try {
    const jsPDF = ensureJsPDF();
    const doc = new jsPDF('p', 'mm', 'a4');

    const title = type === 'daily' ? 'RELATÓRIO DE VENDAS DIÁRIO' : 'RELATÓRIO DE VENDAS MENSAL';
    renderCompanyHeader(doc, title, periodLabel, sessionInfo);

    // Mapas auxiliares
    const prodMap = new Map(produtos.map((p) => [String(p.id), p]));
    const vendMap = new Map(vendedores.map((v) => [String(v.id), v.nome]));
    const vendaIds = new Set(vendas.map((v) => String(v.id)));
    const filteredItens = itensVenda.filter((it) => vendaIds.has(String(it.venda_id)));
    const itemIds = new Set(filteredItens.map((it) => String(it.id)));
    const filteredDevs = devolucoes.filter((d) => itemIds.has(String(d.venda_item_id)));

    // Totais consolidados
    const totalBruto = vendas.reduce((s, v) => s + Number(v.subtotal || 0), 0);
    const totalDescontos = vendas.reduce((s, v) => s + Number(v.desconto || 0), 0);
    const totalAcrescimos = vendas.reduce((s, v) => s + Number(v.acrescimo || 0), 0);
    const totalLiquidoVendas = vendas.reduce((s, v) => s + Number(v.total || 0), 0);

    const itemPriceMap = new Map(filteredItens.map((it) => [String(it.id), Number(it.preco_unitario || 0)]));
    const totalDevolvidoValor = filteredDevs.reduce((s, d) => {
      const unit = itemPriceMap.get(String(d.venda_item_id)) || 0;
      return s + unit * Number(d.quantidade || 0);
    }, 0);

    // Resumo Financeiro
    doc.autoTable({
      startY: 50,
      head: [['Indicador Financeiro', 'Valor']],
      body: [
        ['Quantidade de Vendas', String(vendas.length)],
        ['Subtotal Bruto', formatCurrency(totalBruto)],
        ['Total de Descontos Concedidos', `- ${formatCurrency(totalDescontos)}`],
        ['Total de Acréscimos de Taxas (Cartão/PIX)', `+ ${formatCurrency(totalAcrescimos)}`],
        ['Total Devoluções no Período', `- ${formatCurrency(totalDevolvidoValor)}`],
        ['Saldo Líquido Final', formatCurrency(totalLiquidoVendas - totalDevolvidoValor)]
      ],
      theme: 'grid',
      headStyles: { fillColor: [24, 27, 36], textColor: [245, 197, 24] }
    });

    // Ranking de Produtos Mais Vendidos por Forma de Pagamento
    const vendaPayMap = new Map(vendas.map((v) => [String(v.id), v.forma_pagamento || 'Não informado']));
    const rankMap = new Map();

    filteredItens.forEach((it) => {
      const forma = vendaPayMap.get(String(it.venda_id)) || 'Outros';
      const prod = prodMap.get(String(it.produto_id));
      const prodName = prod ? prod.nome : it.produto_id;
      const key = `${forma}__${prodName}`;
      const prev = rankMap.get(key) || { forma, prodName, qtd: 0, total: 0 };
      prev.qtd += Number(it.quantidade || 0);
      prev.total += Number(it.quantidade || 0) * Number(it.preco_unitario || 0);
      rankMap.set(key, prev);
    });

    const rankRows = Array.from(rankMap.values())
      .sort((a, b) => b.qtd - a.qtd)
      .map((r, idx) => [`#${idx + 1}`, r.forma, r.prodName, String(r.qtd), formatCurrency(r.total)]);

    doc.autoTable({
      startY: doc.lastAutoTable.finalY + 8,
      head: [['Pos.', 'Forma de Pagamento', 'Produto Mais Vendido', 'Qtd.', 'Faturamento']],
      body: rankRows.length ? rankRows : [['-', '-', 'Nenhuma venda registrada no período', '0', 'R$ 0,00']],
      theme: 'striped',
      headStyles: { fillColor: [24, 27, 36], textColor: [245, 197, 24] }
    });

    // No relatório mensal, inclui ranking de vendedores que mais venderam
    if (type === 'monthly') {
      const sellerStats = new Map();
      vendas.forEach((v) => {
        const sName = vendMap.get(String(v.vendedor_id)) || v.vendedor_nome || v.vendedor_id || 'N/A';
        const prev = sellerStats.get(sName) || { nome: sName, qtdVendas: 0, total: 0 };
        prev.qtdVendas += 1;
        prev.total += Number(v.total || 0);
        sellerStats.set(sName, prev);
      });

      const sellerRows = Array.from(sellerStats.values())
        .sort((a, b) => b.total - a.total)
        .map((s, idx) => [`#${idx + 1}`, s.nome, String(s.qtdVendas), formatCurrency(s.total)]);

      doc.autoTable({
        startY: doc.lastAutoTable.finalY + 8,
        head: [['Ranking', 'Vendedor', 'Vendas Realizadas', 'Total Vendido']],
        body: sellerRows.length ? sellerRows : [['-', 'Nenhum vendedor no período', '0', 'R$ 0,00']],
        theme: 'grid',
        headStyles: { fillColor: [24, 27, 36], textColor: [245, 197, 24] }
      });
    }

    // Tabela detalhada de Vendas
    const salesRows = vendas.map((v) => [
      v.id,
      `${v.data} ${v.hora}`,
      vendMap.get(String(v.vendedor_id)) || v.vendedor_id,
      v.forma_pagamento,
      formatCurrency(v.acrescimo),
      formatCurrency(v.total)
    ]);

    doc.autoTable({
      startY: doc.lastAutoTable.finalY + 8,
      head: [['ID Venda', 'Data/Hora', 'Vendedor', 'Pagamento', 'Acréscimo Taxa', 'Total']],
      body: salesRows.length ? salesRows : [['-', '-', 'Sem registros', '-', '-', '-']],
      theme: 'striped',
      styles: { fontSize: 8 },
      headStyles: { fillColor: [24, 27, 36], textColor: [245, 197, 24] }
    });

    const filename = `relatorio_${type === 'daily' ? 'diario' : 'mensal'}_${periodLabel}.pdf`;
    doc.save(filename);
    showToast(`Relatório ${filename} gerado com sucesso!`, 'success');
  } catch (err) {
    console.error('Erro ao gerar relatório PDF:', err);
    showToast('Falha ao gerar PDF: ' + err.message, 'error');
  }
}

/**
 * Exportação CSV das vendas mensais
 */
export function exportMonthlySalesCSV(periodLabel, vendas = [], vendedores = []) {
  try {
    const vendMap = new Map(vendedores.map((v) => [String(v.id), v.nome]));
    const headers = ['ID', 'Data', 'Hora', 'Vendedor', 'Forma_Pagamento', 'Subtotal', 'Desconto', 'Acrescimo_Taxa', 'Total'];
    const lines = [headers.join(';')];

    vendas.forEach((v) => {
      const row = [
        v.id,
        v.data,
        v.hora,
        `"${(vendMap.get(String(v.vendedor_id)) || v.vendedor_id || '').replace(/"/g, '""')}"`,
        `"${(v.forma_pagamento || '').replace(/"/g, '""')}"`,
        Number(v.subtotal || 0).toFixed(2).replace('.', ','),
        Number(v.desconto || 0).toFixed(2).replace('.', ','),
        Number(v.acrescimo || 0).toFixed(2).replace('.', ','),
        Number(v.total || 0).toFixed(2).replace('.', ',')
      ];
      lines.push(row.join(';'));
    });

    const csvContent = '\uFEFF' + lines.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `vendas_mensal_${periodLabel}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast(`Arquivo CSV vendas_mensal_${periodLabel}.csv exportado!`, 'success');
  } catch (err) {
    console.error('Erro ao exportar CSV:', err);
    showToast('Erro ao exportar CSV: ' + err.message, 'error');
  }
}

/**
 * Gera PDF de Etiquetas A4 com 3 colunas e 4 linhas centralizadas (12 etiquetas por folha)
 * Contendo: Nome, Código, Valor e QR Code real (payload compacto {"id":..., "slot":...})
 */
export async function generateProductLabelsPDF(produtos = []) {
  try {
    if (!produtos.length) {
      showToast('Nenhum produto disponível para gerar etiquetas.', 'warning');
      return;
    }
    if (typeof window.QRCode === 'undefined') {
      throw new Error('Biblioteca qrcodejs não encontrada.');
    }

    const jsPDF = ensureJsPDF();
    const doc = new jsPDF('p', 'mm', 'a4'); // 210mm x 297mm

    const cols = 3;
    const rows = 4;
    const perPage = cols * rows;

    const marginX = 12;
    const marginY = 14;
    const gapX = 4;
    const gapY = 4;

    const labelW = (210 - marginX * 2 - gapX * (cols - 1)) / cols; // ~59.3mm
    const labelH = (297 - marginY * 2 - gapY * (rows - 1)) / rows; // ~64.2mm

    for (let i = 0; i < produtos.length; i++) {
      if (i > 0 && i % perPage === 0) {
        doc.addPage();
      }

      const prod = produtos[i];
      const indexOnPage = i % perPage;
      const col = indexOnPage % cols;
      const row = Math.floor(indexOnPage / cols);

      const x = marginX + col * (labelW + gapX);
      const y = marginY + row * (labelH + gapY);

      // Moldura da etiqueta
      doc.setDrawColor(180, 180, 180);
      doc.setLineWidth(0.3);
      doc.roundedRect(x, y, labelW, labelH, 2, 2);

      // Gera QR Code temporário em memória
      const tempDiv = document.createElement('div');
      const payload = JSON.stringify({ id: prod.id, slot: indexOnPage + 1 });
      new window.QRCode(tempDiv, {
        text: payload,
        width: 128,
        height: 128,
        correctLevel: window.QRCode.CorrectLevel.M
      });

      const canvas = tempDiv.querySelector('canvas');
      const imgData = canvas ? canvas.toDataURL('image/png') : '';

      const centerX = x + labelW / 2;

      // Nome do produto (centralizado)
      doc.setTextColor(20, 20, 20);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      const cleanName = String(prod.nome || '').slice(0, 26);
      doc.text(cleanName, centerX, y + 7, { align: 'center' });

      // Código
      doc.setFont('courier', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(90, 90, 90);
      doc.text(`CÓD: ${prod.codigo || prod.id}`, centerX, y + 12, { align: 'center' });

      // QR Code centralizado
      if (imgData) {
        const qrSize = 32;
        doc.addImage(imgData, 'PNG', centerX - qrSize / 2, y + 15, qrSize, qrSize);
      }

      // Valor centralizado
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(0, 0, 0);
      doc.text(formatCurrency(prod.preco), centerX, y + 55, { align: 'center' });
    }

    doc.save('etiquetas_produtos_A4_3x4.pdf');
    showToast('PDF de etiquetas A4 (3x4) gerado com sucesso!', 'success');
  } catch (err) {
    console.error('Erro ao gerar etiquetas PDF:', err);
    showToast('Erro ao gerar etiquetas: ' + err.message, 'error');
  }
}
