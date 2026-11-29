/**
 * products.js - Página independente de CRUD de Produtos (com Ativar/Desativar, URL ou Base64 via FileReader)
 */
import { getSettings, fetchSheet, insertRecord, updateRecord, deleteRecord } from '../core/api.js';
import { getLoggedAdmin } from '../core/auth.js';
import { enforceLicenseGate } from '../core/license.js';
import { initTheme, startLiveClock, formatCurrency, generateId, fileToBase64, showToast } from '../core/utils.js';

let products = [];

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

  await renderList();
  bindEvents();

  // Verifica se veio ?edit=ID da página manage.html
  const params = new URLSearchParams(window.location.search);
  const editId = params.get('edit');
  if (editId) {
    startEdit(editId);
  }
});

async function renderList() {
  products = await fetchSheet('Produtos');
  const tbody = document.getElementById('products-crud-tbody');
  tbody.innerHTML = '';

  products.forEach((p) => {
    const isActive = p.ativo === true || String(p.ativo).toLowerCase() === 'true';
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>
        <img src="${p.imagem || 'https://via.placeholder.com/48'}" alt="" style="width:44px;height:44px;border-radius:8px;object-fit:cover;" />
      </td>
      <td>
        <div class="product-code">${p.codigo || p.id}</div>
        <strong>${p.nome}</strong>
        <div><span class="badge ${isActive ? 'badge-success' : 'badge-danger'}">${isActive ? 'Ativo' : 'Desativado'}</span></div>
      </td>
      <td>${formatCurrency(p.preco)}</td>
      <td>
        <div class="flex gap-1 flex-wrap">
          <button class="btn btn-warning btn-sm btn-toggle" data-id="${p.id}">
            ${isActive ? 'Desativar' : 'Ativar'}
          </button>
          <button class="btn btn-secondary btn-sm btn-edit" data-id="${p.id}">Editar</button>
          <button class="btn btn-danger btn-sm btn-del" data-id="${p.id}">Deletar</button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });

  tbody.querySelectorAll('.btn-toggle').forEach((btn) =>
    btn.addEventListener('click', async () => {
      try {
        const item = products.find((x) => String(x.id) === String(btn.dataset.id));
        const active = item.ativo === true || String(item.ativo).toLowerCase() === 'true';
        await updateRecord('Produtos', 'id', item.id, { ativo: !active });
        await renderList();
        showToast(`Status de "${item.nome}" atualizado.`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    })
  );

  tbody.querySelectorAll('.btn-edit').forEach((btn) =>
    btn.addEventListener('click', () => startEdit(btn.dataset.id))
  );

  tbody.querySelectorAll('.btn-del').forEach((btn) =>
    btn.addEventListener('click', async () => {
      try {
        await deleteRecord('Produtos', 'id', btn.dataset.id);
        await renderList();
        showToast('Produto excluído.', 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    })
  );
}

function startEdit(id) {
  const item = products.find((p) => String(p.id) === String(id));
  if (!item) return;

  document.getElementById('prod-form-title').textContent = `Editar Produto: ${item.nome}`;
  document.getElementById('prod-id').value = item.id;
  document.getElementById('prod-code').value = item.codigo || '';
  document.getElementById('prod-name').value = item.nome || '';
  document.getElementById('prod-price').value = Number(item.preco || 0);
  document.getElementById('prod-img-url').value = item.imagem && !item.imagem.startsWith('data:') ? item.imagem : '';
  document.getElementById('prod-active').checked = item.ativo === true || String(item.ativo).toLowerCase() === 'true';
  document.getElementById('btn-cancel-edit').classList.remove('hidden');
}

function resetForm() {
  document.getElementById('form-product-crud').reset();
  document.getElementById('prod-id').value = '';
  document.getElementById('prod-form-title').textContent = 'Cadastrar Novo Produto';
  document.getElementById('btn-cancel-edit').classList.add('hidden');
}

function bindEvents() {
  document.getElementById('btn-cancel-edit')?.addEventListener('click', resetForm);

  document.getElementById('form-product-crud')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const id = document.getElementById('prod-id').value;
      const fileInput = document.getElementById('prod-img-file');
      const urlInput = document.getElementById('prod-img-url').value.trim();

      let imageFinal = urlInput;
      if (fileInput.files && fileInput.files[0]) {
        imageFinal = await fileToBase64(fileInput.files[0]);
      } else if (id && !urlInput) {
        const existing = products.find((p) => String(p.id) === String(id));
        imageFinal = existing?.imagem || '';
      }

      const payload = {
        codigo: document.getElementById('prod-code').value.trim(),
        nome: document.getElementById('prod-name').value.trim(),
        preco: Number(document.getElementById('prod-price').value),
        imagem: imageFinal,
        ativo: document.getElementById('prod-active').checked
      };

      if (id) {
        await updateRecord('Produtos', 'id', id, payload);
        showToast('Produto atualizado com sucesso!', 'success');
      } else {
        await insertRecord('Produtos', { id: generateId('PROD'), ...payload });
        showToast('Produto cadastrado com sucesso!', 'success');
      }

      resetForm();
      await renderList();
    } catch (err) {
      showToast('Erro ao salvar produto: ' + err.message, 'error');
    }
  });
}
