/**
 * manage.js - Painel de Gestão: links para CRUDs, Relatórios PDF Diário/Mensal, CSV e Etiquetas A4 3x4
 */
import { getSettings, fetchSheet, updateRecord, deleteRecord } from '../core/api.js';
import { getLoggedAdmin, getActiveSellerSession } from '../core/auth.js';
import { enforceLicenseGate } from '../core/license.js';
import {
  generateSalesReportPDF,
  exportMonthlySalesCSV,
  generateProductLabelsPDF
} from '../core/reports.js';
import {
  initTheme,
  startLiveClock,
  formatCurrency,
  getTodayISO,
  getCurrentMonthISO,
  showToast
} from '../core/utils.js';

let produtos = [];

document.addEventListener('DOMContentLoaded', async () => {
  initTheme();
  startLiveClock();
  enforceLicenseGate(false);

  if (!getLoggedAdmin()) {
    window.location.href = 'admin.html';
    return;
  }

  const s = getSettings();
  document.getElementById('header-brand-name').textContent = s.brandName;
  document.getElementById('brand-initials').textContent = (s.brandName || 'SM').slice(0, 2).toUpperCase();

  document.getElementById('report-date-input').value = getTodayISO();
  document.getElementById('report-month-input').value = getCurrentMonthISO();

  await loadProductsTable();
  bindEvents();
});

async function loadProductsTable() {
  produtos = await fetchSheet('Produtos');
  const tbody = document.getElementById('manage-products-tbody');
  tbody.innerHTML = '';

  produtos.forEach((p) => {
    const isActive = p.ativo === true || String(p.ativo).toLowerCase() === 'true';
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><code>${p.codigo || p.id}</code></td>
      <td>${p.nome}</td>
      <td>${formatCurrency(p.preco)}</td>
      <td>
        <span class="badge ${isActive ? 'badge-success' : 'badge-danger'}">
          ${isActive ? 'Ativo' : 'Desativado'}
        </span>
      </td>
      <td>
        <div class="flex gap-1 flex-wrap">
          <button class="btn btn-warning btn-sm btn-toggle-active" data-id="${p.id}">
            ${isActive ? 'Desativar' : 'Ativar'}
          </button>
          <a href="products.html?edit=${encodeURIComponent(p.id)}" class="btn btn-secondary btn-sm">Editar</a>
          <button class="btn btn-danger btn-sm btn-del-prod" data-id="${p.id}">Deletar</button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });

  tbody.querySelectorAll('.btn-toggle-active').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const prod = produtos.find((x) => String(x.id) === String(btn.dataset.id));
        const currentActive = prod.ativo === true || String(prod.ativo).toLowerCase() === 'true';
        await updateRecord('Produtos', 'id', prod.id, { ativo: !currentActive });
        await loadProductsTable();
        showToast(`Produto "${prod.nome}" ${!currentActive ? 'ativado' : 'desativado'}.`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  tbody.querySelectorAll('.btn-del-prod').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await deleteRecord('Produtos', 'id', btn.dataset.id);
        await loadProductsTable();
        showToast('Produto excluído com sucesso.', 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function bindEvents() {
  document.getElementById('btn-pdf-daily')?.addEventListener('click', async () => {
    const dateVal = document.getElementById('report-date-input').value || getTodayISO();
    const [vendas, itensVenda, devolucoes, prods, vendedores] = await Promise.all([
      fetchSheet('Vendas'),
      fetchSheet('ItensVenda'),
      fetchSheet('Devolucoes'),
      fetchSheet('Produtos'),
      fetchSheet('Vendedores')
    ]);
    const filteredVendas = vendas.filter((v) => String(v.data) === dateVal);
    generateSalesReportPDF({
      type: 'daily',
      periodLabel: dateVal,
      vendas: filteredVendas,
      itensVenda,
      devolucoes,
      produtos: prods,
      vendedores,
      sessionInfo: getActiveSellerSession()
    });
  });

  document.getElementById('btn-pdf-monthly')?.addEventListener('click', async () => {
    const monthVal = document.getElementById('report-month-input').value || getCurrentMonthISO();
    const [vendas, itensVenda, devolucoes, prods, vendedores] = await Promise.all([
      fetchSheet('Vendas'),
      fetchSheet('ItensVenda'),
      fetchSheet('Devolucoes'),
      fetchSheet('Produtos'),
      fetchSheet('Vendedores')
    ]);
    const filteredVendas = vendas.filter((v) => String(v.data || '').startsWith(monthVal));
    generateSalesReportPDF({
      type: 'monthly',
      periodLabel: monthVal,
      vendas: filteredVendas,
      itensVenda,
      devolucoes,
      produtos: prods,
      vendedores,
      sessionInfo: getActiveSellerSession()
    });
  });

  document.getElementById('btn-csv-monthly')?.addEventListener('click', async () => {
    const monthVal = document.getElementById('report-month-input').value || getCurrentMonthISO();
    const [vendas, vendedores] = await Promise.all([fetchSheet('Vendas'), fetchSheet('Vendedores')]);
    const filteredVendas = vendas.filter((v) => String(v.data || '').startsWith(monthVal));
    exportMonthlySalesCSV(monthVal, filteredVendas, vendedores);
  });

  document.getElementById('btn-pdf-labels')?.addEventListener('click', async () => {
    const prods = await fetchSheet('Produtos');
    await generateProductLabelsPDF(prods);
  });
}
