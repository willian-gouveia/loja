/**
 * index.js - Lógica do Catálogo Digital vCard, QR Codes compactos, Autenticação de Clientes e Pedido WhatsApp
 */
import { getSettings, fetchSheet, isAppsScriptConfigured } from '../core/api.js';
import { getLoggedClient, loginClient, registerClient, logoutClient } from '../core/auth.js';
import { enforceLicenseGate } from '../core/license.js';
import { initTheme, startLiveClock, formatCurrency, showToast } from '../core/utils.js';

let allProducts = [];
let waCart = []; // Carrinho de pedido rápido do cliente no catálogo

document.addEventListener('DOMContentLoaded', async () => {
  initTheme();
  startLiveClock();
  enforceLicenseGate(false);

  renderBrandHeader();
  updateClientHeaderUI();
  bindEvents();
  await loadCatalog();
});

function renderBrandHeader() {
  const settings = getSettings();
  const brand = settings.brandName || 'Sua Marca';
  document.getElementById('header-brand-name').textContent = brand;
  document.getElementById('vcard-title').textContent = brand;
  document.getElementById('brand-initials').textContent = brand.slice(0, 2).toUpperCase();
  document.getElementById('vcard-cnpj').textContent = `CNPJ: ${settings.cnpj}`;
  document.getElementById('vcard-phone').textContent = `WhatsApp: ${settings.phone}`;
  document.getElementById('vcard-email').textContent = `E-mail: ${settings.email}`;
  document.getElementById('vcard-pix').textContent = `PIX: ${settings.pix}`;

  if (!isAppsScriptConfigured()) {
    document.getElementById('offline-warning')?.classList.remove('hidden');
  }
}

function updateClientHeaderUI() {
  const area = document.getElementById('client-status-area');
  const client = getLoggedClient();
  if (!area) return;

  if (client) {
    area.innerHTML = `
      <span class="badge badge-success">Olá, ${client.nome.split(' ')[0]}</span>
      <button id="btn-client-logout" class="btn btn-secondary btn-sm">Sair</button>
    `;
    document.getElementById('btn-client-logout')?.addEventListener('click', () => {
      logoutClient();
      waCart = [];
      updateWaCartBar();
      updateClientHeaderUI();
      showToast('Você saiu da sua conta de cliente.', 'info');
    });
  } else {
    area.innerHTML = `<span class="badge badge-danger">Visitante (Faça login para pedir)</span>`;
  }
}

async function loadCatalog() {
  try {
    const products = await fetchSheet('Produtos');
    // Somente produtos ativos aparecem na vitrine pública
    allProducts = products.filter((p) => p.ativo === true || String(p.ativo).toLowerCase() === 'true');
    renderProducts(allProducts);
  } catch (err) {
    showToast('Erro ao carregar catálogo: ' + err.message, 'error');
  }
}

function renderProducts(list) {
  const grid = document.getElementById('catalog-grid');
  grid.innerHTML = '';

  if (!list.length) {
    grid.innerHTML = `<div class="glass" style="padding:24px; grid-column:1/-1; text-align:center;">
      Nenhum produto ativo encontrado na vitrine.
    </div>`;
    return;
  }

  list.forEach((prod, idx) => {
    const card = document.createElement('article');
    card.className = 'product-card glass';

    const imgSrc =
      prod.imagem ||
      'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=300&q=80';

    card.innerHTML = `
      <div class="product-card-top">
        <img src="${imgSrc}" alt="${prod.nome}" class="product-thumb" />
        <div class="product-details">
          <div class="product-code">CÓD: ${prod.codigo || prod.id}</div>
          <h3 class="product-name">${prod.nome}</h3>
          <div class="product-price">${formatCurrency(prod.preco)}</div>
        </div>
        <div class="qr-box" id="qr-prod-${idx}" title="QR Code do produto (clique para simular leitura)"></div>
      </div>
      <div class="product-card-actions">
        <button class="btn btn-secondary btn-sm btn-add-wa" data-id="${prod.id}">+ Adicionar</button>
        <button class="btn btn-whatsapp btn-sm btn-direct-wa" data-id="${prod.id}">📲 Pedir no WhatsApp</button>
      </div>
    `;

    grid.appendChild(card);

    // Gera QR Code real com payload compacto exclusivamente {"id":..., "slot":...}
    const qrContainer = document.getElementById(`qr-prod-${idx}`);
    if (qrContainer && typeof window.QRCode !== 'undefined') {
      const payload = JSON.stringify({ id: prod.id, slot: idx + 1 });
      new window.QRCode(qrContainer, {
        text: payload,
        width: 64,
        height: 64,
        correctLevel: window.QRCode.CorrectLevel.M
      });
      qrContainer.addEventListener('click', () => {
        showToast(`QR Code lido: ${payload} (${prod.nome})`, 'info');
      });
    }
  });

  // Eventos dos botões nos cards
  grid.querySelectorAll('.btn-add-wa').forEach((btn) => {
    btn.addEventListener('click', () => handleClientOrderAction(btn.dataset.id, false));
  });

  // grid.querySelectorAll('.btn-direct-wa').forEach((btn) => {
  //   btn.addEventListener('click', () => handleClientOrderAction(btn.dataset.id, true));
  // });

  grid.querySelectorAll(".btn-direct-wa").forEach((btn) => {
  btn.addEventListener("click", () => {
    const client = getLoggedClient();
      if (!client) {
        openAuthModal("login");
        return;
      }
      if (!waCart.length) return;
      sendWhatsAppOrder(client, waCart);
    });
    
  });
  
}

function handleClientOrderAction(productId, sendImmediately = false) {
  // const client = getLoggedClient();
  // if (!client) {
  //   showToast('Apenas clientes cadastrados e logados podem efetuar pedidos. Faça login ou cadastre-se.', 'warning');
  //   openAuthModal('login');
  //   return;
  // }

  const product = allProducts.find((p) => String(p.id) === String(productId));
  if (!product) {
    showToast('Produto não encontrado.', 'error');
    return;
  }

  if (sendImmediately) {
    sendWhatsAppOrder(client, [{ product, qty: 1 }]);
    return;
  }

  const existing = waCart.find((item) => String(item.product.id) === String(product.id));
  if (existing) {
    existing.qty += 1;
  } else {
    waCart.push({ product, qty: 1 });
  }
  updateWaCartBar();
  showToast(`"${product.nome}" adicionado ao pedido WhatsApp!`, 'success');
}

function updateWaCartBar() {
  const bar = document.getElementById('wa-order-bar');
  if (!waCart.length) {
    bar.classList.add('hidden');
    return;
  }
  bar.classList.remove('hidden');
  const count = waCart.reduce((acc, it) => acc + it.qty, 0);
  const total = waCart.reduce((acc, it) => acc + it.qty * Number(it.product.preco || 0), 0);
  document.getElementById('wa-cart-count').textContent = String(count);
  document.getElementById('wa-cart-total').textContent = formatCurrency(total);
}

function sendWhatsAppOrder(client, items) {
  try {
    const settings = getSettings();
    const storePhone = String(settings.phone || '').replace(/\D/g, '');
    if (!storePhone) {
      showToast('Telefone WhatsApp da loja não configurado em Settings.', 'error');
      return;
    }

    let total = 0;
    const itemLines = items.map((it) => {
      const sub = it.qty * Number(it.product.preco || 0);
      total += sub;
      return `• ${it.qty}x ${it.product.nome} (Cód: ${it.product.codigo || it.product.id}) - ${formatCurrency(sub)}`;
    });

    const message = [
      `*NOVO PEDIDO VIA CATÁLOGO DIGITAL*`,
      `*Loja:* ${settings.brandName}`,
      `--------------------------------`,
      `*Cliente:* ${client.nome}`,
      `*Telefone:* ${client.telefone}`,
      `*Endereço:* ${client.endereco}`,
      client.observacoes ? `*Obs:* ${client.observacoes}` : '',
      `--------------------------------`,
      `*ITENS DO PEDIDO:*`,
      ...itemLines,
      `--------------------------------`,
      `*TOTAL ESTIMADO:* ${formatCurrency(total)}`,
      `*Chave PIX da Loja:* ${settings.pix}`
    ]
      .filter(Boolean)
      .join('\n');

    const waUrl = `https://wa.me/${storePhone}?text=${encodeURIComponent(message)}`;
    window.open(waUrl, '_blank');
  } catch (err) {
    showToast('Erro ao abrir WhatsApp: ' + err.message, 'error');
  }
}

function downloadVCardFile() {
  try {
    const s = getSettings();
    const vcf = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `FN:${s.brandName}`,
      `ORG:${s.brandName}`,
      `TEL;TYPE=WORK,VOICE:+${String(s.phone).replace(/\D/g, '')}`,
      `EMAIL:${s.email}`,
      `NOTE:CNPJ ${s.cnpj} | PIX ${s.pix}`,
      'END:VCARD'
    ].join('\n');

    const blob = new Blob([vcf], { type: 'text/vcard;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(s.brandName || 'contato').replace(/\s+/g, '_')}.vcf`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Arquivo de contato vCard (.vcf) baixado!', 'success');
  } catch (err) {
    showToast('Erro ao gerar arquivo vCard.', 'error');
  }
}

function openAuthModal(tab = 'login') {
  const modal = document.getElementById('auth-modal');
  modal.classList.add('active');
  switchAuthTab(tab);
}

function switchAuthTab(tab) {
  const loginForm = document.getElementById('form-client-login');
  const regForm = document.getElementById('form-client-register');
  const tabLogin = document.getElementById('tab-login');
  const tabReg = document.getElementById('tab-register');

  if (tab === 'login') {
    loginForm.classList.remove('hidden');
    regForm.classList.add('hidden');
    tabLogin.className = 'btn btn-primary btn-block';
    tabReg.className = 'btn btn-secondary btn-block';
  } else {
    loginForm.classList.add('hidden');
    regForm.classList.remove('hidden');
    tabLogin.className = 'btn btn-secondary btn-block';
    tabReg.className = 'btn btn-primary btn-block';
  }
}

function bindEvents() {
  document.getElementById('catalog-search')?.addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    const filtered = allProducts.filter(
      (p) =>
        String(p.nome || '').toLowerCase().includes(q) ||
        String(p.codigo || p.id || '').toLowerCase().includes(q)
    );
    renderProducts(filtered);
  });

  document.getElementById('btn-refresh-catalog')?.addEventListener('click', async () => {
    await loadCatalog();
    showToast('Vitrine sincronizada com sucesso!', 'info');
  });

  document.getElementById('btn-save-vcard')?.addEventListener('click', downloadVCardFile);
  document.getElementById('btn-open-auth-modal')?.addEventListener('click', () => openAuthModal('login'));
  document.getElementById('btn-close-auth-modal')?.addEventListener('click', () => {
    document.getElementById('auth-modal').classList.remove('active');
  });

  document.getElementById('tab-login')?.addEventListener('click', () => switchAuthTab('login'));
  document.getElementById('tab-register')?.addEventListener('click', () => switchAuthTab('register'));

  // Submissão Login Cliente
  document.getElementById('form-client-login')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const phone = document.getElementById('login-phone').value;
      const pass = document.getElementById('login-pass').value;
      const client = await loginClient(phone, pass);
      document.getElementById('auth-modal').classList.remove('active');
      updateClientHeaderUI();
      showToast(`Bem-vindo(a), ${client.nome}! Agora você pode realizar pedidos.`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Submissão Cadastro Cliente
  document.getElementById('form-client-register')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const client = await registerClient({
        nome: document.getElementById('reg-name').value,
        telefone: document.getElementById('reg-phone').value,
        endereco: document.getElementById('reg-address').value,
        observacoes: document.getElementById('reg-notes').value,
        senha: document.getElementById('reg-pass').value
      });
      document.getElementById('auth-modal').classList.remove('active');
      updateClientHeaderUI();
      showToast(`Cadastro realizado com sucesso! Bem-vindo(a), ${client.nome}.`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Barra flutuante WhatsApp
  document.getElementById('btn-clear-wa-cart')?.addEventListener('click', () => {
    waCart = [];
    updateWaCartBar();
    showToast('Carrinho WhatsApp limpo.', 'info');
  });

  document.getElementById('btn-send-wa-order')?.addEventListener('click', () => {
    const client = getLoggedClient();
    if (!client) {
      openAuthModal('login');
      return;
    }
    if (!waCart.length) return;
    sendWhatsAppOrder(client, waCart);
  });
}
