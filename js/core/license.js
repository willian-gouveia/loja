/**
 * license.js - Controle da Versão de Teste (15 dias) e Ativação Permanente
 */
import { getSettings, saveSettingsLocal, syncSettingsToSheet } from './api.js';
import { showToast } from './utils.js';

const TRIAL_DAYS = 15;

export function checkLicenseStatus() {
  try {
    const settings = getSettings();

    if (settings.isPermanentActive && settings.permanentLicenseCode) {
      return {
        status: 'permanent',
        daysRemaining: Infinity,
        expired: false
      };
    }

    const start = new Date(settings.trialStartDate || new Date().toISOString());
    const now = new Date();
    const diffMs = now.getTime() - start.getTime();
    const elapsedDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    const daysRemaining = Math.max(0, TRIAL_DAYS - elapsedDays);

    if (daysRemaining <= 0) {
      return {
        status: 'expired',
        daysRemaining: 0,
        expired: true
      };
    }

    // Nos dias 7, 5, 3 e 1 antes do vencimento, exibe toast de aviso
    const warningDays = [7, 5, 3, 1];
    if (warningDays.includes(daysRemaining)) {
      const warnKey = `vcard_trial_warn_${daysRemaining}_${new Date().toDateString()}`;
      if (!sessionStorage.getItem(warnKey)) {
        sessionStorage.setItem(warnKey, '1');
        showToast(
          `Aviso de Avaliação: Faltam ${daysRemaining} dia(s) para o vencimento da versão de teste de 15 dias.`,
          'warning'
        );
      }
    }

    return {
      status: 'trial',
      daysRemaining,
      expired: false
    };
  } catch (err) {
    console.error('Erro ao verificar licença:', err);
    return { status: 'trial', daysRemaining: 15, expired: false };
  }
}

/**
 * Gera código único de ativação permanente vinculado ao CNPJ/Marca
 */
export function generatePermanentCode() {
  const settings = getSettings();
  const base = (settings.cnpj || 'VCARD').replace(/\D/g, '') || '2026';
  const randomPart = Math.random().toString(36).substring(2, 8).toUpperCase();
  const checksum = (base.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % 997)
    .toString()
    .padStart(3, '0');
  return `PERM-${base.slice(0, 4)}-${randomPart}-${checksum}`;
}

/**
 * Valida e registra o código permanente na planilha do Google Sheets
 */
export async function activatePermanentLicense(code) {
  try {
    const cleanCode = String(code || '').trim().toUpperCase();
    if (!cleanCode.startsWith('PERM-') || cleanCode.length < 14) {
      throw new Error('Código de ativação permanente inválido. Formato esperado: PERM-XXXX-XXXXXX-XXX');
    }

    const updated = saveSettingsLocal({
      permanentLicenseCode: cleanCode,
      isPermanentActive: true
    });

    await syncSettingsToSheet(updated);
    return true;
  } catch (err) {
    console.error('Erro ao ativar licença permanente:', err);
    throw err;
  }
}

/**
 * Bloqueia a aplicação caso os 15 dias tenham expirado
 */
export function enforceLicenseGate(allowSettingsPage = false) {
  const info = checkLicenseStatus();
  if (!info.expired || allowSettingsPage) return info;

  const overlay = document.createElement('div');
  overlay.className = 'lock-screen';
  overlay.innerHTML = `
    <div class="glass-elevated modal-box" style="text-align:center; max-width:500px;">
      <div style="font-size:2.5rem; margin-bottom:10px;">🔒</div>
      <h2 class="modal-title" style="font-size:1.4rem;">Período de Teste de 15 Dias Expirado</h2>
      <p class="text-muted mt-1 mb-2">
        O período gratuito de avaliação deste sistema encerrou. Para continuar utilizando o catálogo, terminal PDV e relatórios, insira o código de uso permanente.
      </p>
      <div class="form-group" style="text-align:left;">
        <label for="lock-license-input">Código de Uso Permanente</label>
        <input type="text" id="lock-license-input" class="form-control" placeholder="PERM-0000-XXXXXX-000" />
      </div>
      <div class="flex gap-1 mt-2">
        <button id="btn-lock-activate" class="btn btn-primary btn-block">Ativar Licença Permanente</button>
        <a href="settings.html" class="btn btn-secondary">Ir para Settings</a>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  document.getElementById('btn-lock-activate')?.addEventListener('click', async () => {
    try {
      const code = document.getElementById('lock-license-input').value;
      await activatePermanentLicense(code);
      showToast('Licença permanente ativada com sucesso! Recarregando...', 'success');
      setTimeout(() => window.location.reload(), 1200);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  return info;
}
