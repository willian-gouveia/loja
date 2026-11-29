/**
 * utils.js - Utilitários gerais: Toast (5s topo), Criptografia SHA-256, Formatação, Relógio e Tema
 */

export function showToast(message, type = 'info') {
  try {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;

    const textSpan = document.createElement('span');
    textSpan.textContent = message;

    const closeBtn = document.createElement('button');
    closeBtn.className = 'toast-close';
    closeBtn.innerHTML = '&times;';
    closeBtn.setAttribute('aria-label', 'Fechar');
    closeBtn.onclick = () => toast.remove();

    toast.appendChild(textSpan);
    toast.appendChild(closeBtn);
    container.appendChild(toast);

    setTimeout(() => {
      if (toast && toast.parentNode) {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(-15px)';
        toast.style.transition = 'all 0.25s ease';
        setTimeout(() => toast.remove(), 260);
      }
    }, 5000);
  } catch (err) {
    console.error('Erro ao exibir toast:', err);
  }
}

export function formatCurrency(value) {
  const num = Number(value) || 0;
  return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function generateId(prefix = 'ID') {
  const rand = Math.random().toString(36).substring(2, 7).toUpperCase();
  const ts = Date.now().toString(36).toUpperCase();
  return `${prefix}-${ts}-${rand}`;
}

export function getTodayISO() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function getCurrentMonthISO() {
  return getTodayISO().slice(0, 7);
}

export function getNowTimeStr() {
  return new Date().toLocaleTimeString('pt-BR', { hour12: false });
}

export function getNowDateTimeStr() {
  return new Date().toLocaleString('pt-BR');
}

/**
 * Criptografia SHA-256 via Web Crypto API (com fallback determinístico caso file:// sem contexto seguro)
 */
export async function hashPassword(password) {
  try {
    const raw = String(password || '');
    if (window.crypto && window.crypto.subtle) {
      const encoder = new TextEncoder();
      const data = encoder.encode('VCARD_SALT_2026_' + raw);
      const hashBuffer = await window.crypto.subtle.digest('SHA-256', data);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    // Fallback hash para ambientes não-HTTPS
    let hash = 2166136261;
    const salted = 'VCARD_SALT_2026_' + raw;
    for (let i = 0; i < salted.length; i++) {
      hash ^= salted.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return 'fb_' + (hash >>> 0).toString(16).padStart(8, '0');
  } catch (err) {
    console.error('Erro na criptografia:', err);
    throw new Error('Falha ao criptografar senha.');
  }
}

/**
 * Inicializa e persiste Dark/Light Theme no localStorage
 */
export function initTheme(toggleBtnId = 'btn-theme-toggle') {
  try {
    const savedTheme = localStorage.getItem('vcard_theme') || 'dark';
    document.documentElement.setAttribute('data-theme', savedTheme);

    const btn = document.getElementById(toggleBtnId);
    if (btn) {
      const updateLabel = (theme) => {
        btn.innerHTML = theme === 'dark' ? '☀️ Light' : '🌙 Dark';
      };
      updateLabel(savedTheme);

      btn.addEventListener('click', () => {
        const current = document.documentElement.getAttribute('data-theme') || 'dark';
        const next = current === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', next);
        localStorage.setItem('vcard_theme', next);
        updateLabel(next);
        showToast(`Tema alterado para ${next === 'dark' ? 'Escuro' : 'Claro'}.`, 'info');
      });
    }
  } catch (err) {
    console.error('Erro ao inicializar tema:', err);
  }
}

/**
 * Atualiza relógio e data em tempo real no cabeçalho
 */
export function startLiveClock(elementId = 'live-clock') {
  const el = document.getElementById(elementId);
  if (!el) return;
  const tick = () => {
    const now = new Date();
    el.textContent = now.toLocaleDateString('pt-BR', {
      weekday: 'short',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    }) + ' • ' + now.toLocaleTimeString('pt-BR');
  };
  tick();
  setInterval(tick, 1000);
}

/**
 * Converte arquivo de imagem local em Data URL (Base64) via FileReader
 */
export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    try {
      if (!file) {
        resolve('');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = (error) => reject(error);
      reader.readAsDataURL(file);
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Calcula preço final com acréscimo de taxa pela fórmula: PreçoFinal = ValorOriginal / (1 - TaxaTotal)
 */
export function calculateFeeFormula(originalAmount, ratePercent) {
  const base = Number(originalAmount) || 0;
  const rate = (Number(ratePercent) || 0) / 100;
  if (rate <= 0 || rate >= 1) {
    return { finalAmount: base, feeAmount: 0 };
  }
  const finalAmount = Number((base / (1 - rate)).toFixed(2));
  const feeAmount = Number((finalAmount - base).toFixed(2));
  return { finalAmount, feeAmount };
}
