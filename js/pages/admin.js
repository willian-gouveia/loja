/**
 * admin.js - Terminal Checkout / PDV:
 * - Acesso restrito ao Administrador Gmail
 * - Modal obrigatório de abertura de sessão do vendedor (min 3 caracteres)
 * - Scanner QR Code com consulta atualizada na base
 * - Carrinho persistido em localStorage + desconto percentual
 * - Pagamento sem pré-seleção + fórmula de divisão PreçoFinal = ValorOriginal / (1 - TaxaTotal)
 * - Cupom térmico 320px em Courier + persistência em Vendas e ItensVenda
 */
import { getSettings, fetchSheet, insertRecord, isAppsScriptConfigured } from '../core/api.js';
import {
  getLoggedAdmin,
  loginAdmin,
  logoutAdmin,
  getActiveSellerSession,
  openSellerSession,
  closeSellerSession
} from '../core/auth.js';
import { enforceLicenseGate } from '../core/license.js';
import {
  initTheme,
  startLiveClock,
  formatCurrency,
  generateId,
  getTodayISO,
  getNowTimeStr,
  calculateFeeFormula,
  showToast
} from '../core/utils.js';

const CART_STORAGE_KEY = 'vcard_pos_cart_v1';

let catalogProducts = [];
let cart = [];
let selectedPaymentMethod = null; // Nenhuma forma vem pré-selecionada

document.addEventListener('DOMContentLoaded', async () => {
  initTheme();
  startLiveClock();
  enforceLicenseGate(false);

  renderHeaderInfo();
  bindEvents();

  // 1. Verifica autenticação Gmail do Administrador
  const admin = getLoggedAdmin();
  if (!admin) {
    document.getElementById('admin-login-modal').classList.add('active');
    return;
  }

  await initializeTerminalWorkspace();
});

function renderHeaderInfo() {
  const settings = getSettings();
  const brand = settings.brandName || 'Sua Marca';
  document.getElementById('header-brand-name').textContent = brand;
  document.getElementById('brand-initials').textContent = brand.slice(0, 2).toUpperCase();

  if (!isAppsScriptConfigured()) {
    document.getElementById('offline-warning')?.classList.remove('hidden');
  }
}

async function initializeTerminalWorkspace() {
  // 2. Verifica sessão ativa do vendedor
  const session = getActiveSellerSession();
  if (!session) {
    document.getElementById('seller-session-modal').classList.add('active');
  } else {
    updateSellerUI(session);
  }

  loadCartFromStorage();
  await loadProducts();
  renderCart();
}

function updateSellerUI(session) {
  const badge = document.getElementById('seller-badge');
  const closeBtn = document.getElementById('btn-close-seller-session');
  const timeLabel = document.getElementById('session-open-time-label');

  if (session) {
    badge.textContent = `Vendedor: ${session.vendedor}`;
    closeBtn.classList.remove('hidden');
    timeLabel.textContent = `Abertura da sessão: ${session.abertura}`;
  } else {
    badge.textContent = 'Vendedor: Não iniciado';
    closeBtn.classList.add('hidden');
    timeLabel.textContent = '';
  }
}

function loadCartFromStorage() {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    cart = raw ? JSON.parse(raw) : [];
  } catch (err) {
    cart = [];
  }
}

function saveCartToStorage() {
  try {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
  } catch (err) {
    console.error('Erro ao salvar carrinho no localStorage:', err);
  }
}

async function loadProducts() {
  try {
    const all = await fetchSheet('Produtos');
    catalogProducts = all.filter((p) => p.ativo === true || String(p.ativo).toLowerCase() === 'true');
    renderProductGrid(catalogProducts);
  } catch (err) {
    showToast('Erro ao carregar produtos: ' + err.message, 'error');
  }
}

function renderProductGrid(list) {
  const container = document.getElementById('pos-product-list');
  container.innerHTML = '';

  if (!list.length) {
    container.innerHTML = `<p class="text-muted">Nenhum produto ativo cadastrado.</p>`;
    return;
  }

  list.forEach((prod, idx) => {
    const card = document.createElement('div');
    card.className = 'pos-item-card glass';
    card.innerHTML = `
      <div class="pos-item-top">
        <div style="min-width:0;">
          <div class="product-code">CÓD: ${prod.codigo || prod.id}</div>
          <div style="font-weight:700; font-size:0.95rem;">${prod.nome}</div>
          <div style="font-weight:800; color:var(--accent-primary); margin-top:4px;">
            ${formatCurrency(prod.preco)}
          </div>
        </div>
        <div class="qr-box" id="pos-qr-${idx}" style="width:62px; height:62px;" title="Clique para escanear QR"></div>
      </div>
      <button class="btn btn-primary btn-sm btn-block btn-add-pos" data-id="${prod.id}">
        + Adicionar ao Carrinho
      </button>
    `;
    container.appendChild(card);

    const qrEl = document.getElementById(`pos-qr-${idx}`);
    if (qrEl && typeof window.QRCode !== 'undefined') {
      const payload = JSON.stringify({ id: prod.id, slot: idx + 1 });
      new window.QRCode(qrEl, {
        text: payload,
        width: 50,
        height: 50,
        correctLevel: window.QRCode.CorrectLevel.M
      });
      qrEl.addEventListener('click', () => handleQrScanPayload(payload));
    }
  });

  container.querySelectorAll('.btn-add-pos').forEach((btn) => {
    btn.addEventListener('click', () => addProductToCartById(btn.dataset.id));
  });
}

/**
 * Leitura de QR Code: lê o id, consulta os dados atualizados (nome, preço) na planilha e adiciona ao carrinho
 */
async function handleQrScanPayload(rawPayload) {
  try {
    const parsed = typeof rawPayload === 'string' ? JSON.parse(rawPayload) : rawPayload;
    if (!parsed || !parsed.id) {
      throw new Error('Payload QR inválido. Esperado {"id":..., "slot":...}');
    }

    // Consulta base atualizada
    const freshProducts = await fetchSheet('Produtos');
    const product = freshProducts.find((p) => String(p.id) === String(parsed.id));
    if (!product) {
      throw new Error(`Produto ID "${parsed.id}" não encontrado na planilha.`);
    }
    if (!(product.ativo === true || String(product.ativo).toLowerCase() === 'true')) {
      throw new Error(`Produto "${product.nome}" está desativado.`);
    }

    addProductObjectToCart(product);
    showToast(`Scanner QR: ${product.nome} (${formatCurrency(product.preco)}) adicionado!`, 'success');
  } catch (err) {
    showToast('Falha na leitura do QR Code: ' + err.message, 'error');
  }
}

async function addProductToCartById(id) {
  const freshProducts = await fetchSheet('Produtos');
  const product = freshProducts.find((p) => String(p.id) === String(id));
  if (!product) {
    showToast('Produto não encontrado.', 'error');
    return;
  }
  addProductObjectToCart(product);
}

function addProductObjectToCart(product) {
  const existing = cart.find((item) => String(item.id) === String(product.id));
  if (existing) {
    existing.quantidade += 1;
    existing.preco_unitario = Number(product.preco);
    existing.nome = product.nome;
  } else {
    cart.push({
      id: product.id,
      codigo: product.codigo || product.id,
      nome: product.nome,
      preco_unitario: Number(product.preco),
      quantidade: 1
    });
  }
  saveCartToStorage();
  renderCart();
}

function getCartCalculations() {
  const subtotal = cart.reduce((acc, item) => acc + item.preco_unitario * item.quantidade, 0);
  const discountPct = Math.min(100, Math.max(0, Number(document.getElementById('cart-discount-percent')?.value || 0)));
  const discountValue = Number(((subtotal * discountPct) / 100).toFixed(2));
  const netTotal = Math.max(0, Number((subtotal - discountValue).toFixed(2)));
  return { subtotal, discountPct, discountValue, netTotal };
}

function renderCart() {
  const listEl = document.getElementById('cart-items-list');
  const payBtn = document.getElementById('btn-open-payment-modal');
  const counterEl = document.getElementById('cart-items-counter');

  const totalUnits = cart.reduce((acc, it) => acc + it.quantidade, 0);
  counterEl.textContent = `${totalUnits} ${totalUnits === 1 ? 'item' : 'itens'}`;

  if (!cart.length) {
    listEl.innerHTML = `<p class="text-muted" style="text-align:center; padding:24px 0;">Carrinho vazio. Escaneie ou clique em um produto.</p>`;
    payBtn.disabled = true;
  } else {
    payBtn.disabled = false;
    listEl.innerHTML = '';
    cart.forEach((item, index) => {
      const row = document.createElement('div');
      row.className = 'cart-row';
      row.innerHTML = `
        <div class="cart-row-info">
          <div style="font-weight:700; font-size:0.9rem;">${item.nome}</div>
          <div style="font-size:0.8rem; color:var(--text-secondary);">
            ${item.quantidade}x ${formatCurrency(item.preco_unitario)} =
            <strong style="color:var(--accent-primary);">${formatCurrency(item.quantidade * item.preco_unitario)}</strong>
          </div>
        </div>
        <div class="cart-qty-controls">
          <button class="btn btn-secondary btn-sm btn-dec" data-idx="${index}">-</button>
          <span style="min-width:20px; text-align:center; font-weight:700;">${item.quantidade}</span>
          <button class="btn btn-secondary btn-sm btn-inc" data-idx="${index}">+</button>
          <button class="btn btn-danger btn-sm btn-del" data-idx="${index}" title="Remover item">🗑️</button>
        </div>
      `;
      listEl.appendChild(row);
    });

    listEl.querySelectorAll('.btn-dec').forEach((b) =>
      b.addEventListener('click', () => {
        const idx = Number(b.dataset.idx);
        if (cart[idx].quantidade > 1) {
          cart[idx].quantidade -= 1;
        } else {
          cart.splice(idx, 1);
        }
        saveCartToStorage();
        renderCart();
      })
    );

    listEl.querySelectorAll('.btn-inc').forEach((b) =>
      b.addEventListener('click', () => {
        const idx = Number(b.dataset.idx);
        cart[idx].quantidade += 1;
        saveCartToStorage();
        renderCart();
      })
    );

    listEl.querySelectorAll('.btn-del').forEach((b) =>
      b.addEventListener('click', () => {
        const idx = Number(b.dataset.idx);
        const removed = cart.splice(idx, 1)[0];
        saveCartToStorage();
        renderCart();
        showToast(`Item "${removed.nome}" removido do carrinho.`, 'info');
      })
    );
  }

  const { subtotal, discountValue, netTotal } = getCartCalculations();
  document.getElementById('cart-subtotal').textContent = formatCurrency(subtotal);
  document.getElementById('cart-discount-value').textContent = `- ${formatCurrency(discountValue)}`;
  document.getElementById('cart-total').textContent = formatCurrency(netTotal);
}

/* ==========================================================================
   MODAL DE PAGAMENTO (SEM PRÉ-SELEÇÃO E COM FÓRMULA DE DIVISÃO)
   ========================================================================== */
function openPaymentModal() {
  const session = getActiveSellerSession();
  if (!session) {
    document.getElementById('seller-session-modal').classList.add('active');
    showToast('Inicie a sessão do vendedor antes de finalizar uma venda.', 'warning');
    return;
  }

  selectedPaymentMethod = null; // Garante nenhuma forma pré-selecionada
  document.querySelectorAll('.pay-option-btn').forEach((btn) => btn.classList.remove('selected'));
  document.getElementById('pay-details-dinheiro').classList.add('hidden');
  document.getElementById('pay-details-credito').classList.add('hidden');
  document.getElementById('btn-confirm-sale').disabled = true;

  // Popula parcelas configuradas em Settings
  const settings = getSettings();
  const select = document.getElementById('credit-installments-select');
  select.innerHTML = `<option value="1">1x À Vista (${settings.feeCreditSpot}%)</option>`;
  Object.entries(settings.feeCreditInstallments || {}).forEach(([parc, rate]) => {
    select.innerHTML += `<option value="${parc}">${parc}x Parcelado (${rate}%)</option>`;
  });

  const { netTotal } = getCartCalculations();
  document.getElementById('pay-base-amount').textContent = formatCurrency(netTotal);
  document.getElementById('cash-received-input').value = netTotal.toFixed(2);

  recalculatePaymentPreview();
  document.getElementById('payment-modal').classList.add('active');
}

function getActivePaymentRate() {
  const settings = getSettings();
  if (!selectedPaymentMethod || selectedPaymentMethod === 'Dinheiro') return 0;
  if (selectedPaymentMethod === 'PIX') return Number(settings.feePix || 0);
  if (selectedPaymentMethod === 'Debito') return Number(settings.feeDebit || 0);
  if (selectedPaymentMethod === 'Credito') {
    const parc = document.getElementById('credit-installments-select').value;
    if (parc === '1') return Number(settings.feeCreditSpot || 0);
    return Number(settings.feeCreditInstallments?.[parc] || 0);
  }
  return 0;
}

function recalculatePaymentPreview() {
  const { netTotal } = getCartCalculations();
  const rate = getActivePaymentRate();
  const { finalAmount, feeAmount } = calculateFeeFormula(netTotal, rate);

  document.getElementById('pay-rate-display').textContent = `${rate.toFixed(2)}%`;
  document.getElementById('pay-fee-amount-display').textContent = formatCurrency(feeAmount);
  document.getElementById('pay-final-total-display').textContent = formatCurrency(finalAmount);

  if (selectedPaymentMethod === 'Dinheiro') {
    const received = Number(document.getElementById('cash-received-input').value || 0);
    const change = Math.max(0, received - finalAmount);
    document.getElementById('cash-change-display').textContent = formatCurrency(change);
    document.getElementById('btn-confirm-sale').disabled = received < finalAmount;
  } else if (selectedPaymentMethod) {
    document.getElementById('btn-confirm-sale').disabled = false;
  } else {
    document.getElementById('btn-confirm-sale').disabled = true;
  }

  return { rate, finalAmount, feeAmount };
}

async function finalizeSale() {
  try {
    if (!selectedPaymentMethod) {
      showToast('Selecione uma forma de pagamento antes de confirmar.', 'warning');
      return;
    }

    const session = getActiveSellerSession();
    const { subtotal, discountValue, netTotal } = getCartCalculations();
    const { finalAmount, feeAmount } = recalculatePaymentPreview();

    let paymentLabel = selectedPaymentMethod;
    if (selectedPaymentMethod === 'Credito') {
      const parc = document.getElementById('credit-installments-select').value;
      paymentLabel = parc === '1' ? 'Crédito à Vista' : `Crédito ${parc}x`;
    } else if (selectedPaymentMethod === 'Debito') {
      paymentLabel = 'Cartão Débito';
    }

    const vendaId = generateId('VND');
    const dataHoje = getTodayISO();
    const horaAgora = getNowTimeStr();

    const vendaRecord = {
      id: vendaId,
      data: dataHoje,
      hora: horaAgora,
      vendedor_id: session.vendedor_id,
      vendedor_nome: session.vendedor,
      forma_pagamento: paymentLabel,
      subtotal,
      desconto: discountValue,
      acrescimo: feeAmount,
      total: finalAmount
    };

    await insertRecord('Vendas', vendaRecord);

    const savedItems = [];
    for (const item of cart) {
      const itemRecord = {
        id: generateId('ITV'),
        venda_id: vendaId,
        produto_id: item.id,
        produto_nome: item.nome,
        quantidade: item.quantidade,
        preco_unitario: item.preco_unitario
      };
      await insertRecord('ItensVenda', itemRecord);
      savedItems.push(itemRecord);
    }

    document.getElementById('payment-modal').classList.remove('active');
    renderThermalReceipt(vendaRecord, savedItems, netTotal);
    showToast('Venda registrada com sucesso!', 'success');
  } catch (err) {
    showToast('Erro ao finalizar venda: ' + err.message, 'error');
  }
}

/* ==========================================================================
   CUPOM ESTILO IMPRESSORA TÉRMICA (320PX, COURIER, LINHAS PONTILHADAS)
   ========================================================================== */
function renderThermalReceipt(venda, items, netBeforeFee) {
  const settings = getSettings();
  const receiptEl = document.getElementById('thermal-receipt-print');

  const itemsHtml = items
    .map(
      (it) => `
      <tr>
        <td colspan="2">${it.produto_nome}</td>
      </tr>
      <tr>
        <td>${it.quantidade} x ${formatCurrency(it.preco_unitario)}</td>
        <td class="right">${formatCurrency(it.quantidade * it.preco_unitario)}</td>
      </tr>
    `
    )
    .join('');

  let cashLines = '';
  if (venda.forma_pagamento === 'Dinheiro') {
    const received = Number(document.getElementById('cash-received-input').value || venda.total);
    const change = Math.max(0, received - venda.total);
    cashLines = `
      <tr><td>Valor Recebido:</td><td class="right">${formatCurrency(received)}</td></tr>
      <tr><td>Troco:</td><td class="right">${formatCurrency(change)}</td></tr>
    `;
  }

  receiptEl.innerHTML = `
    <div class="center bold" style="font-size:14px;">${settings.brandName}</div>
    <div class="center">CNPJ: ${settings.cnpj}</div>
    <div class="center">Tel: ${settings.phone}</div>
    <div class="center">${settings.email}</div>
    <div class="dashed"></div>
    <div class="center bold">COMPROVANTE DE VENDA</div>
    <div>Pedido: ${venda.id}</div>
    <div>Data: ${venda.data} ${venda.hora}</div>
    <div>Vendedor: ${venda.vendedor_nome}</div>
    <div class="dashed"></div>
    <table>
      ${itemsHtml}
    </table>
    <div class="dashed"></div>
    <table>
      <tr><td>Subtotal:</td><td class="right">${formatCurrency(venda.subtotal)}</td></tr>
      <tr><td>Desconto:</td><td class="right">- ${formatCurrency(venda.desconto)}</td></tr>
      <tr><td>Líquido Base:</td><td class="right">${formatCurrency(netBeforeFee)}</td></tr>
      <tr><td>Acréscimo Taxa:</td><td class="right">+ ${formatCurrency(venda.acrescimo)}</td></tr>
    </table>
    <div class="dashed"></div>
    <div class="receipt-total flex justify-between">
      <span>TOTAL PAGO:</span>
      <span>${formatCurrency(venda.total)}</span>
    </div>
    <table>
      <tr><td>Pagamento:</td><td class="right bold">${venda.forma_pagamento}</td></tr>
      ${cashLines}
    </table>
    <div class="dashed"></div>
    <div class="center">PIX: ${settings.pix}</div>
    <div class="center mt-1">Obrigado pela preferência!</div>
  `;

  document.getElementById('receipt-modal').classList.add('active');
}

function bindEvents() {
  // Login Admin Gmail
  document.getElementById('form-admin-login')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const email = document.getElementById('admin-email-input').value;
      const pass = document.getElementById('admin-pass-input').value;
      const remember = document.getElementById('admin-remember-gmail').checked;
      await loginAdmin(email, pass, remember);
      document.getElementById('admin-login-modal').classList.remove('active');
      showToast('Acesso administrativo autorizado!', 'success');
      await initializeTerminalWorkspace();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('btn-admin-logout')?.addEventListener('click', () => {
    logoutAdmin();
    window.location.reload();
  });

  // Abertura de Sessão do Vendedor
  document.getElementById('form-seller-session')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const name = document.getElementById('seller-name-input').value;
      const session = await openSellerSession(name);
      document.getElementById('seller-session-modal').classList.remove('active');
      updateSellerUI(session);
      showToast(`Sessão iniciada para ${session.vendedor}.`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Fechamento de Sessão do Vendedor
  document.getElementById('btn-close-seller-session')?.addEventListener('click', async () => {
    await closeSellerSession();
    updateSellerUI(null);
    document.getElementById('seller-name-input').value = '';
    document.getElementById('seller-session-modal').classList.add('active');
  });

  // Busca por código ou nome (filtra e Enter adiciona direto se houver correspondência exata)
  const searchInput = document.getElementById('pos-search-input');
  searchInput?.addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    const filtered = catalogProducts.filter(
      (p) =>
        String(p.nome || '').toLowerCase().includes(q) ||
        String(p.codigo || p.id || '').toLowerCase().includes(q)
    );
    renderProductGrid(filtered);
  });

  searchInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const q = searchInput.value.trim().toLowerCase();
      if (!q) return;
      const exact = catalogProducts.find(
        (p) => String(p.codigo || '').toLowerCase() === q || String(p.id || '').toLowerCase() === q
      );
      const match =
        exact ||
        catalogProducts.find((p) => String(p.nome || '').toLowerCase().includes(q));
      if (match) {
        addProductObjectToCart(match);
        searchInput.value = '';
        renderProductGrid(catalogProducts);
        showToast(`"${match.nome}" adicionado ao carrinho.`, 'success');
      } else {
        showToast('Nenhum produto encontrado para este código ou nome.', 'warning');
      }
    }
  });

  // Simulador de leitor óptico QR Code
  document.getElementById('btn-simulate-qr-input')?.addEventListener('click', () => {
    const first = catalogProducts[0];
    if (!first) {
      showToast('Nenhum produto cadastrado para simular leitura.', 'warning');
      return;
    }
    const samplePayload = JSON.stringify({ id: first.id, slot: 1 });
    handleQrScanPayload(samplePayload);
  });

  document.getElementById('cart-discount-percent')?.addEventListener('input', renderCart);
  document.getElementById('btn-open-payment-modal')?.addEventListener('click', openPaymentModal);
  document.getElementById('btn-close-payment-modal')?.addEventListener('click', () => {
    document.getElementById('payment-modal').classList.remove('active');
  });

  // Seleção explícita de forma de pagamento
  document.querySelectorAll('.pay-option-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.pay-option-btn').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
      selectedPaymentMethod = btn.dataset.method;

      document.getElementById('pay-details-dinheiro').classList.toggle('hidden', selectedPaymentMethod !== 'Dinheiro');
      document.getElementById('pay-details-credito').classList.toggle('hidden', selectedPaymentMethod !== 'Credito');

      recalculatePaymentPreview();
    });
  });

  document.getElementById('cash-received-input')?.addEventListener('input', recalculatePaymentPreview);
  document.getElementById('credit-installments-select')?.addEventListener('change', recalculatePaymentPreview);
  document.getElementById('btn-confirm-sale')?.addEventListener('click', finalizeSale);

  // Botões do Cupom Térmico
  document.getElementById('btn-print-receipt')?.addEventListener('click', () => window.print());
  document.getElementById('btn-close-receipt')?.addEventListener('click', () => {
    cart = [];
    saveCartToStorage();
    document.getElementById('cart-discount-percent').value = '0';
    renderCart();
    document.getElementById('receipt-modal').classList.remove('active');
    showToast('Carrinho limpo! Pronto para a próxima venda.', 'info');
  });
}
