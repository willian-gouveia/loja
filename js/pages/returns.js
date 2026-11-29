/**
 * returns.js - CRUD de Devoluções Parciais:
 * - Seleciona venda e item específico
 * - Permite devolver até o saldo não devolvido
 * - Motivo escolhido em lista pré-definida de Settings
 * - Abate quantidade do item vendido e atualiza histórico e relatórios
 */
import { getSettings, fetchSheet, insertRecord, updateRecord, deleteRecord } from '../core/api.js';
import { getLoggedAdmin } from '../core/auth.js';
import { enforceLicenseGate } from '../core/license.js';
import { initTheme, startLiveClock, generateId, getTodayISO, formatCurrency, showToast } from '../core/utils.js';

let vendas = [];
let itensVenda = [];
let devolucoes = [];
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

  loadPredefinedReasons();
  await refreshAllData();
  bindEvents();
});

function loadPredefinedReasons() {
  const s = getSettings();
  const select = document.getElementById('ret-reason-select');
  select.innerHTML = '';
  (s.returnReasons || []).forEach((reason) => {
    const opt = document.createElement('option');
    opt.value = reason;
    opt.textContent = reason;
    select.appendChild(opt);
  });
}

async function refreshAllData() {
  [vendas, itensVenda, devolucoes, produtos] = await Promise.all([
    fetchSheet('Vendas'),
    fetchSheet('ItensVenda'),
    fetchSheet('Devolucoes'),
    fetchSheet('Produtos')
  ]);

  populateSalesSelect();
  renderReturnsTable();
}

function populateSalesSelect() {
  const saleSelect = document.getElementById('ret-sale-select');
  saleSelect.innerHTML = '<option value="">-- Escolha uma venda --</option>';

  vendas
    .slice()
    .reverse()
    .forEach((v) => {
      const opt = document.createElement('option');
      opt.value = v.id;
      opt.textContent = `${v.id} | ${v.data} ${v.hora} | Total: ${formatCurrency(v.total)}`;
      saleSelect.appendChild(opt);
    });

  populateItemsForSelectedSale();
}

function populateItemsForSelectedSale() {
  const saleId = document.getElementById('ret-sale-select').value;
  const itemSelect = document.getElementById('ret-item-select');
  itemSelect.innerHTML = '';

  const prodMap = new Map(produtos.map((p) => [String(p.id), p.nome]));
  const items = itensVenda.filter((it) => String(it.venda_id) === String(saleId));

  if (!items.length) {
    itemSelect.innerHTML = '<option value="">Selecione uma venda com itens</option>';
    return;
  }

  items.forEach((it) => {
    const alreadyReturned = devolucoes
      .filter((d) => String(d.venda_item_id) === String(it.id))
      .reduce((acc, d) => acc + Number(d.quantidade || 0), 0);

    // O saldo disponível considera a quantidade restante no item vendido
    const remainingQty = Number(it.quantidade || 0);
    const name = it.produto_nome || prodMap.get(String(it.produto_id)) || it.produto_id;

    const opt = document.createElement('option');
    opt.value = it.id;
    opt.dataset.max = remainingQty;
    opt.textContent = `${name} (Saldo ativo: ${remainingQty} un. | Já devolvido: ${alreadyReturned} un.)`;
    itemSelect.appendChild(opt);
  });

  updateMaxQtyConstraint();
}

function updateMaxQtyConstraint() {
  const itemSelect = document.getElementById('ret-item-select');
  const selectedOpt = itemSelect.options[itemSelect.selectedIndex];
  const maxQty = Number(selectedOpt?.dataset?.max || 0);
  const qtyInput = document.getElementById('ret-qty-input');
  qtyInput.max = maxQty;
  qtyInput.value = maxQty > 0 ? 1 : 0;
}

function renderReturnsTable() {
  const tbody = document.getElementById('returns-crud-tbody');
  tbody.innerHTML = '';

  const itemMap = new Map(itensVenda.map((it) => [String(it.id), it]));

  devolucoes
    .slice()
    .reverse()
    .forEach((dev) => {
      const it = itemMap.get(String(dev.venda_item_id));
      const label = it ? `${it.produto_nome || it.produto_id} (${it.venda_id})` : dev.venda_item_id;

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${dev.data}</td>
        <td>${label}</td>
        <td><strong>${dev.quantidade}</strong></td>
        <td style="font-size:0.84rem;">${dev.motivo}</td>
        <td>
          <button class="btn btn-danger btn-sm btn-del-ret" data-id="${dev.id}">Estornar</button>
        </td>
      `;
      tbody.appendChild(tr);
    });

  tbody.querySelectorAll('.btn-del-ret').forEach((btn) =>
    btn.addEventListener('click', async () => {
      try {
        const dev = devolucoes.find((d) => String(d.id) === String(btn.dataset.id));
        if (dev) {
          // Restaura saldo no item vendido ao estornar a devolução
          const it = itensVenda.find((x) => String(x.id) === String(dev.venda_item_id));
          if (it) {
            await updateRecord('ItensVenda', 'id', it.id, {
              quantidade: Number(it.quantidade || 0) + Number(dev.quantidade || 0)
            });
          }
          await deleteRecord('Devolucoes', 'id', dev.id);
          await refreshAllData();
          showToast('Devolução estornada e saldo do item restaurado.', 'info');
        }
      } catch (err) {
        showToast(err.message, 'error');
      }
    })
  );
}

function bindEvents() {
  document.getElementById('ret-sale-select')?.addEventListener('change', populateItemsForSelectedSale);
  document.getElementById('ret-item-select')?.addEventListener('change', updateMaxQtyConstraint);

  document.getElementById('form-return-crud')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const itemId = document.getElementById('ret-item-select').value;
      const qtyToReturn = Number(document.getElementById('ret-qty-input').value || 0);
      const motivo = document.getElementById('ret-reason-select').value;

      const itemObj = itensVenda.find((it) => String(it.id) === String(itemId));
      if (!itemObj) {
        throw new Error('Selecione um item vendido válido.');
      }

      const available = Number(itemObj.quantidade || 0);
      if (qtyToReturn <= 0 || qtyToReturn > available) {
        throw new Error(`Quantidade inválida. Saldo máximo disponível para devolução: ${available}.`);
      }

      // 1. Registra a devolução na aba Devolucoes
      const returnRecord = {
        id: generateId('DEV'),
        venda_item_id: itemObj.id,
        quantidade: qtyToReturn,
        motivo,
        data: getTodayISO()
      };
      await insertRecord('Devolucoes', returnRecord);

      // 2. Abate a quantidade devolvida do item vendido correspondente
      const newQty = available - qtyToReturn;
      await updateRecord('ItensVenda', 'id', itemObj.id, { quantidade: newQty });

      // 3. Atualiza o total líquido da venda correspondente no histórico
      const vendaObj = vendas.find((v) => String(v.id) === String(itemObj.venda_id));
      if (vendaObj) {
        const valorAbatido = qtyToReturn * Number(itemObj.preco_unitario || 0);
        const novoTotalVenda = Math.max(0, Number((Number(vendaObj.total || 0) - valorAbatido).toFixed(2)));
        await updateRecord('Vendas', 'id', vendaObj.id, { total: novoTotalVenda });
      }

      await refreshAllData();
      showToast(`Devolução de ${qtyToReturn} unidade(s) registrada e abatida com sucesso!`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}
