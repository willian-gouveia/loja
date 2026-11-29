/**
 * settings.js - Configuração da Marca, CNPJ, PIX, URL do Apps Script, Taxas e Licença Permanente
 */
import { getSettings, syncSettingsToSheet } from '../core/api.js';
import { getLoggedAdmin } from '../core/auth.js';
import { checkLicenseStatus, generatePermanentCode, activatePermanentLicense } from '../core/license.js';
import { initTheme, startLiveClock, hashPassword, showToast } from '../core/utils.js';

document.addEventListener('DOMContentLoaded', () => {
  initTheme();
  startLiveClock();

  if (!getLoggedAdmin()) {
    showToast('Acesso restrito ao administrador. Redirecionando para login...', 'warning');
    setTimeout(() => (window.location.href = 'admin.html'), 1200);
    return;
  }

  populateForm();
  bindEvents();
});

function populateForm() {
  const s = getSettings();
  document.getElementById('header-brand-name').textContent = s.brandName;
  document.getElementById('brand-initials').textContent = (s.brandName || 'SM').slice(0, 2).toUpperCase();

  document.getElementById('set-brand').value = s.brandName || '';
  document.getElementById('set-cnpj').value = s.cnpj || '';
  document.getElementById('set-phone').value = s.phone || '';
  document.getElementById('set-email').value = s.email || '';
  document.getElementById('set-pix').value = s.pix || '';
  document.getElementById('set-apps-script-url').value = s.appsScriptUrl || '';
  document.getElementById('set-admin-email').value = s.adminEmail || 'admin@gmail.com';

  document.getElementById('set-fee-pix').value = s.feePix ?? 0.99;
  document.getElementById('set-fee-debit').value = s.feeDebit ?? 1.50;
  document.getElementById('set-fee-credit-spot').value = s.feeCreditSpot ?? 3.20;

  const grid = document.getElementById('installments-rates-grid');
  grid.innerHTML = '';
  Object.entries(s.feeCreditInstallments || {}).forEach(([parc, val]) => {
    grid.innerHTML += `
      <div class="form-group" style="margin-bottom:6px;">
        <label>${parc}x (%)</label>
        <input type="number" class="form-control inst-rate-input" data-parc="${parc}" step="0.01" value="${val}" />
      </div>
    `;
  });

  document.getElementById('set-return-reasons').value = (s.returnReasons || []).join('\n');
  document.getElementById('set-perm-code').value = s.permanentLicenseCode || '';

  const lic = checkLicenseStatus();
  const licBox = document.getElementById('license-status-box');
  if (lic.status === 'permanent') {
    licBox.innerHTML = `<span class="badge badge-success">Licença Permanente Ativa</span>`;
  } else if (lic.expired) {
    licBox.innerHTML = `<span class="badge badge-danger">Trial de 15 dias Expirado</span>`;
  } else {
    licBox.innerHTML = `<span class="badge badge-accent">Versão de Teste: ${lic.daysRemaining} dia(s) restante(s)</span>`;
  }
}

function bindEvents() {
  document.getElementById('btn-generate-perm-code')?.addEventListener('click', () => {
    const code = generatePermanentCode();
    document.getElementById('set-perm-code').value = code;
    showToast('Código permanente gerado! Clique em "Registrar na Planilha" para ativar.', 'info');
  });

  document.getElementById('btn-activate-perm-code')?.addEventListener('click', async () => {
    try {
      const code = document.getElementById('set-perm-code').value;
      await activatePermanentLicense(code);
      populateForm();
      showToast('Código permanente registrado na planilha Google Sheets e ativado!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('form-settings')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const current = getSettings();
      const instRates = {};
      document.querySelectorAll('.inst-rate-input').forEach((inp) => {
        instRates[inp.dataset.parc] = Number(inp.value || 0);
      });

      const reasons = document
        .getElementById('set-return-reasons')
        .value.split('\n')
        .map((r) => r.trim())
        .filter(Boolean);

      const newPass = document.getElementById('set-admin-pass').value;
      const adminPasswordHash = newPass ? await hashPassword(newPass) : current.adminPasswordHash;

      const updated = {
        ...current,
        brandName: document.getElementById('set-brand').value.trim(),
        cnpj: document.getElementById('set-cnpj').value.trim(),
        phone: document.getElementById('set-phone').value.trim(),
        email: document.getElementById('set-email').value.trim(),
        pix: document.getElementById('set-pix').value.trim(),
        appsScriptUrl: document.getElementById('set-apps-script-url').value.trim(),
        adminEmail: document.getElementById('set-admin-email').value.trim(),
        adminPasswordHash,
        feePix: Number(document.getElementById('set-fee-pix').value || 0),
        feeDebit: Number(document.getElementById('set-fee-debit').value || 0),
        feeCreditSpot: Number(document.getElementById('set-fee-credit-spot').value || 0),
        feeCreditInstallments: instRates,
        returnReasons: reasons
      };

      await syncSettingsToSheet(updated);
      populateForm();
      showToast('Configurações salvas e sincronizadas com sucesso!', 'success');
    } catch (err) {
      showToast('Erro ao salvar configurações: ' + err.message, 'error');
    }
  });
}
