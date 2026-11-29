/**
 * clients.js - Página independente de CRUD de Clientes
 */
import { getSettings, fetchSheet, insertRecord, updateRecord, deleteRecord } from '../core/api.js';
import { getLoggedAdmin } from '../core/auth.js';
import { enforceLicenseGate } from '../core/license.js';
import { initTheme, startLiveClock, generateId, hashPassword, showToast } from '../core/utils.js';

let clients = [];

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
});

async function renderList() {
  clients = await fetchSheet('Clientes');
  const tbody = document.getElementById('clients-crud-tbody');
  tbody.innerHTML = '';

  clients.forEach((c) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><code>${c.codigo || c.id}</code></td>
      <td>
        <strong>${c.nome}</strong>
        <div class="text-muted" style="font-size:0.82rem;">${c.telefone || '-'}</div>
      </td>
      <td style="font-size:0.85rem;">${c.endereco || '-'}</td>
      <td>
        <div class="flex gap-1">
          <button class="btn btn-secondary btn-sm btn-edit" data-id="${c.id}">Editar</button>
          <button class="btn btn-danger btn-sm btn-del" data-id="${c.id}">Deletar</button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });

  tbody.querySelectorAll('.btn-edit').forEach((btn) =>
    btn.addEventListener('click', () => {
      const item = clients.find((x) => String(x.id) === String(btn.dataset.id));
      if (!item) return;
      document.getElementById('cli-form-title').textContent = `Editar Cliente: ${item.nome}`;
      document.getElementById('cli-id').value = item.id;
      document.getElementById('cli-code').value = item.codigo || '';
      document.getElementById('cli-phone').value = item.telefone || '';
      document.getElementById('cli-name').value = item.nome || '';
      document.getElementById('cli-address').value = item.endereco || '';
      document.getElementById('cli-notes').value = item.observacoes || '';
      document.getElementById('cli-pass').value = '';
      document.getElementById('btn-cli-cancel').classList.remove('hidden');
    })
  );

  tbody.querySelectorAll('.btn-del').forEach((btn) =>
    btn.addEventListener('click', async () => {
      try {
        await deleteRecord('Clientes', 'id', btn.dataset.id);
        await renderList();
        showToast('Cliente excluído.', 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    })
  );
}

function resetForm() {
  document.getElementById('form-client-crud').reset();
  document.getElementById('cli-id').value = '';
  document.getElementById('cli-form-title').textContent = 'Cadastrar Novo Cliente';
  document.getElementById('btn-cli-cancel').classList.add('hidden');
}

function bindEvents() {
  document.getElementById('btn-cli-cancel')?.addEventListener('click', resetForm);

  document.getElementById('form-client-crud')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const id = document.getElementById('cli-id').value;
      const rawPass = document.getElementById('cli-pass').value;

      const payload = {
        codigo: document.getElementById('cli-code').value.trim(),
        telefone: document.getElementById('cli-phone').value.replace(/\D/g, ''),
        nome: document.getElementById('cli-name').value.trim(),
        endereco: document.getElementById('cli-address').value.trim(),
        observacoes: document.getElementById('cli-notes').value.trim()
      };

      if (rawPass) {
        payload.senha_hash = await hashPassword(rawPass);
      } else if (!id) {
        throw new Error('Informe uma senha inicial para o novo cliente.');
      }

      if (id) {
        await updateRecord('Clientes', 'id', id, payload);
        showToast('Cliente atualizado com sucesso!', 'success');
      } else {
        await insertRecord('Clientes', { id: generateId('CLI'), ...payload });
        showToast('Cliente cadastrado com sucesso!', 'success');
      }

      resetForm();
      await renderList();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}
