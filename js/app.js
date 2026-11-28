// =========================================================================
// CONFIGURAÇÃO INICIAL (Substitua pela URL do seu Apps Script após implantar)
// =========================================================================
const DEFAULT_GAS_URL = 'COLE_AQUI_SUA_URL_DO_GOOGLE_APPS_SCRIPT';

let state = {
  empresa: {
    nome: 'Sua Marca',
    telefone: '5521999999999',
    endereco: 'Endereço não configurado',
    observacoes: 'Atendimento via WhatsApp',
    descricao: 'Catálogo Digital e Pedidos Rápidos',
    cnpj: '00.000.000/0001-00',
    email: 'contato@suamarca.com',
    pix: '00.000.000/0001-00'
  },
  produtos: [],
  carrinho: []
};

// =========================================================================
// 1. RELÓGIO EM TEMPO REAL E ALTERNÂNCIA DE TEMA
// =========================================================================
function startClock() {
  const el = document.getElementById('liveClock');
  const update = () => {
    const now = new Date();
    el.textContent = now.toLocaleDateString('pt-BR') + ' ' + now.toLocaleTimeString('pt-BR');
  };
  update();
  setInterval(update, 1000);
}

function initTheme() {
  const saved = localStorage.getItem('app_theme') || 'dark';
  document.documentElement.setAttribute('data-theme', saved);
  const btn = document.getElementById('themeToggleBtn');
  btn.textContent = saved === 'dark' ? '☀️ Light' : '🌙 Dark';
  btn.onclick = () => {
    const current = document.documentElement.getAttribute('data-theme');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('app_theme', next);
    btn.textContent = next === 'dark' ? '☀️ Light' : '🌙 Dark';
  };
}

// =========================================================================
// 2. SESSÃO DO VENDEDOR (Solicita apenas uma vez até o fechamento)
// =========================================================================
function initSellerSession() {
  const seller = localStorage.getItem('active_seller_name');
  const modal = document.getElementById('sellerModal');
  const badge = document.getElementById('sellerBadge');

  if (!seller || seller.trim().length < 3) {
    modal.classList.add('active');
  } else {
    badge.textContent = `Vendedor: ${seller}`;
  }

  document.getElementById('saveSellerBtn').onclick = () => {
    const inputVal = document.getElementById('sellerNameInput').value.trim();
    const err = document.getElementById('sellerErrorMsg');
    if (inputVal.length < 3) {
      err.style.display = 'block';
      return;
    }
    err.style.display = 'none';
    localStorage.setItem('active_seller_name', inputVal);
    localStorage.setItem('session_sales_total', '0');
    localStorage.setItem('session_sales_count', '0');
    badge.textContent = `Vendedor: ${inputVal}`;
    modal.classList.remove('active');
  };

  document.getElementById('closeSessionBtn').onclick = async () => {
    const currentSeller = localStorage.getItem('active_seller_name');
    if (!currentSeller) return;
    if (!confirm(`Deseja registrar o fechamento da sessão de ${currentSeller}?`)) return;

    const totalSessao = parseFloat(localStorage.getItem('session_sales_total') || '0');
    const qtdVendas = parseInt(localStorage.getItem('session_sales_count') || '0', 10);

    await sendToGoogleSheets({
      acao: 'fechamento',
      vendedor: currentSeller,
      totalSessao,
      qtdVendas
    });

    localStorage.removeItem('active_seller_name');
    localStorage.removeItem('session_sales_total');
    localStorage.removeItem('session_sales_count');
    location.reload();
  };
}

// =========================================================================
// 3. INTEGRAÇÃO COM GOOGLE SHEETS (Leitura + Cache + Fallback)
// =========================================================================
function getApiUrl() {
  return localStorage.getItem('gas_api_url') || DEFAULT_GAS_URL;
}

async function loadDataFromSheets() {
  const banner = document.getElementById('statusBanner');
  const apiUrl = getApiUrl();
  const localSettings = JSON.parse(localStorage.getItem('brand_settings') || 'null');

  try {
    if (!apiUrl || apiUrl.includes('COLE_AQUI')) {
      throw new Error('URL do Apps Script não configurada.');
    }
    const res = await fetch(apiUrl);
    const data = await res.json();
    if (data.status !== 'ok') throw new Error(data.message);

    state.empresa = { ...state.empresa, ...data.empresa, ...(localSettings || {}) };
    state.produtos = data.produtos || [];

    localStorage.setItem('cached_sheets_data', JSON.stringify({
      empresa: state.empresa,
      produtos: state.produtos
    }));
    banner.style.display = 'none';
  } catch (err) {
    const cached = JSON.parse(localStorage.getItem('cached_sheets_data') || 'null');
    if (cached) {
      state.empresa = { ...cached.empresa, ...(localSettings || {}) };
      state.produtos = cached.produtos || [];
      banner.textContent = '⚠️ Modo offline/cache: exibindo dados salvos localmente.';
      banner.style.display = 'block';
    } else {
      if (localSettings) state.empresa = { ...state.empresa, ...localSettings };
      state.produtos = [
        { codigo: 'EX01', nome: 'Produto Exemplo 1', preco: 29.90, descricao: 'Configure sua planilha em ⚙️' },
        { codigo: 'EX02', nome: 'Produto Exemplo 2', preco: 49.90, descricao: 'Item demonstrativo' }
      ];
      banner.textContent = 'ℹ️ Conecte a URL da planilha em Configurações para sincronizar seu catálogo real.';
      banner.style.display = 'block';
    }
  }

  renderBrandAndVCard();
  renderCatalog(state.produtos);
  populateQuickAddDatalist();
}

async function sendToGoogleSheets(payload) {
  const apiUrl = getApiUrl();
  if (!apiUrl || apiUrl.includes('COLE_AQUI')) return;
  try {
    await fetch(apiUrl, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
  } catch (e) {
    console.warn('Falha ao enviar para planilha:', e);
  }
}

// =========================================================================
// 4. CARTÃO DIGITAL & DOWNLOAD .VCF
// =========================================================================
function renderBrandAndVCard() {
  const emp = state.empresa;
  document.getElementById('headerBrandName').textContent = emp.nome;
  document.getElementById('cardName').textContent = emp.nome;
  document.getElementById('brandInitials').textContent = emp.nome.substring(0, 2).toUpperCase();
  document.getElementById('cardDescription').textContent = emp.descricao || '';
  document.getElementById('cardPhone').textContent = `📞 +${emp.telefone}`;
  document.getElementById('cardAddress').textContent = `📍 ${emp.endereco}`;
  document.getElementById('cardObs').textContent = `📝 ${emp.observacoes}`;
  document.getElementById('cardPix').textContent = `💠 PIX: ${emp.pix || emp.telefone}`;
}

document.getElementById('downloadVcfBtn').onclick = () => {
  const emp = state.empresa;
  const vcard = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN:${emp.nome}`,
    `ORG:${emp.nome}`,
    `TEL;TYPE=CELL,VOICE:+${emp.telefone}`,
    `EMAIL;TYPE=PREF,INTERNET:${emp.email || ''}`,
    `ADR;TYPE=WORK:;;${emp.endereco};;;;`,
    `NOTE:${emp.observacoes} | CNPJ: ${emp.cnpj || ''} | PIX: ${emp.pix || ''}`,
    'END:VCARD'
  ].join('\r\n');

  const blob = new Blob([vcard], { type: 'text/vcard;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${emp.nome.replace(/\s+/g, '_')}.vcf`;
  link.click();
};

// =========================================================================
// 5. CATÁLOGO, BUSCA RÁPIDA E CARRINHO
// =========================================================================
function formatBRL(val) {
  return Number(val).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function renderCatalog(list) {
  const grid = document.getElementById('productsGrid');
  grid.innerHTML = '';
  list.forEach(prod => {
    const card = document.createElement('div');
    card.className = 'product-card';
    card.innerHTML = `
      <div>
        <span class="product-code">#${prod.codigo}</span>
        <h4 style="margin: 4px 0;">${prod.nome}</h4>
        <p style="font-size: 0.8rem; color: var(--text-secondary);">${prod.descricao || ''}</p>
      </div>
      <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px;">
        <span class="product-price">${formatBRL(prod.preco)}</span>
        <button class="btn btn-accent" style="padding: 6px 12px;">+ Adicionar</button>
      </div>
    `;
    card.querySelector('button').onclick = () => addToCart(prod);
    grid.appendChild(card);
  });
}

document.getElementById('catalogSearchInput').oninput = (e) => {
  const q = e.target.value.toLowerCase().trim();
  const filtered = state.produtos.filter(p =>
    p.nome.toLowerCase().includes(q) || p.codigo.toLowerCase().includes(q)
  );
  renderCatalog(filtered);
};

function populateQuickAddDatalist() {
  const dl = document.getElementById('productsDatalist');
  dl.innerHTML = '';
  state.produtos.forEach(p => {
    const opt = document.createElement('option');
    opt.value = `${p.codigo} - ${p.nome}`;
    dl.appendChild(opt);
  });
}

document.getElementById('quickAddBtn').onclick = () => {
  const input = document.getElementById('quickAddInput');
  const term = input.value.toLowerCase().trim();
  if (!term) return;

  const found = state.produtos.find(p =>
    `${p.codigo} - ${p.nome}`.toLowerCase() === term ||
    p.codigo.toLowerCase() === term ||
    p.nome.toLowerCase().includes(term)
  );

  if (found) {
    addToCart(found);
    input.value = '';
  } else {
    alert('Produto não encontrado pelo código ou nome.');
  }
};

function addToCart(prod) {
  const existing = state.carrinho.find(item => item.codigo === prod.codigo);
  if (existing) {
    existing.qtd += 1;
  } else {
    state.carrinho.push({ ...prod, qtd: 1 });
  }
  renderCart();
}

function removeFromCart(codigo) {
  state.carrinho = state.carrinho.filter(item => item.codigo !== codigo);
  renderCart();
}

function getCartTotal() {
  return state.carrinho.reduce((sum, item) => sum + (item.preco * item.qtd), 0);
}

function renderCart() {
  const container = document.getElementById('cartItemsContainer');
  const totalEl = document.getElementById('cartTotalDisplay');

  if (state.carrinho.length === 0) {
    container.innerHTML = '<p style="color: var(--text-secondary); text-align: center; margin-top: 40px;">Carrinho vazio</p>';
    totalEl.textContent = 'R$ 0,00';
    return;
  }

  container.innerHTML = '';
  state.carrinho.forEach(item => {
    const row = document.createElement('div');
    row.className = 'cart-item';
    row.innerHTML = `
      <div style="flex:1;">
        <div style="font-weight:600; font-size:0.9rem;">${item.nome}</div>
        <small style="color:var(--text-secondary);">${item.qtd}x ${formatBRL(item.preco)} = <strong>${formatBRL(item.qtd * item.preco)}</strong></small>
      </div>
      <button class="btn btn-danger" style="padding: 6px 10px;" title="Remover item">🗑️</button>
    `;
    row.querySelector('button').onclick = () => removeFromCart(item.codigo);
    container.appendChild(row);
  });

  totalEl.textContent = formatBRL(getCartTotal());
}

// =========================================================================
// 6. PAGAMENTO EM DINHEIRO, TROCO E CUPOM TÉRMICO (320px)
// =========================================================================
document.getElementById('openPaymentModalBtn').onclick = () => {
  if (state.carrinho.length === 0) return alert('Adicione itens ao carrinho primeiro.');
  const total = getCartTotal();
  document.getElementById('modalTotalValue').textContent = formatBRL(total);
  document.getElementById('cashReceivedInput').value = total.toFixed(2);
  document.getElementById('changeValueDisplay').textContent = 'R$ 0,00';
  document.getElementById('paymentModal').classList.add('active');
};

document.getElementById('cashReceivedInput').oninput = (e) => {
  const total = getCartTotal();
  const received = parseFloat(e.target.value) || 0;
  const change = Math.max(0, received - total);
  document.getElementById('changeValueDisplay').textContent = formatBRL(change);
};

document.getElementById('cancelPaymentBtn').onclick = () => {
  document.getElementById('paymentModal').classList.remove('active');
};

document.getElementById('confirmSaleBtn').onclick = async () => {
  const total = getCartTotal();
  const received = parseFloat(document.getElementById('cashReceivedInput').value) || total;
  if (received < total) return alert('O valor recebido é menor que o total da venda.');

  const change = received - total;
  const seller = localStorage.getItem('active_seller_name') || 'Vendedor';
  const customer = document.getElementById('customerNameInput').value.trim() || 'Consumidor';
  const itemsSummary = state.carrinho.map(i => `${i.qtd}x ${i.nome}`).join(', ');

  await sendToGoogleSheets({
    vendedor: seller,
    cliente: customer,
    itens: itemsSummary,
    total: total,
    pagamento: `Dinheiro (Troco: ${formatBRL(change)})`,
    status: 'Pago'
  });

  const prevTotal = parseFloat(localStorage.getItem('session_sales_total') || '0');
  const prevCount = parseInt(localStorage.getItem('session_sales_count') || '0', 10);
  localStorage.setItem('session_sales_total', String(prevTotal + total));
  localStorage.setItem('session_sales_count', String(prevCount + 1));

  const now = new Date();
  const emp = state.empresa;
  const itemsHtml = state.carrinho.map(i => `
    <div class="receipt-row">
      <span>${i.qtd}x ${i.nome.substring(0, 18)}</span>
      <span>${formatBRL(i.qtd * i.preco)}</span>
    </div>
  `).join('');

  document.getElementById('thermalReceiptArea').innerHTML = `
    <div class="receipt-center">
      <strong style="font-size:14px;">${emp.nome.toUpperCase()}</strong><br/>
      ${emp.cnpj ? `CNPJ: ${emp.cnpj}<br/>` : ''}
      ${emp.endereco ? `${emp.endereco}<br/>` : ''}
      ${emp.email ? `${emp.email}<br/>` : ''}
      Tel/PIX: ${emp.pix || emp.telefone}
    </div>
    <div class="receipt-divider"></div>
    <div>
      Data: ${now.toLocaleDateString('pt-BR')} ${now.toLocaleTimeString('pt-BR')}<br/>
      Vendedor: ${seller}<br/>
      Cliente: ${customer}
    </div>
    <div class="receipt-divider"></div>
    <div><strong>ITENS DO PEDIDO</strong></div>
    ${itemsHtml}
    <div class="receipt-divider"></div>
    <div class="receipt-row receipt-total">
      <span>TOTAL</span>
      <span>${formatBRL(total)}</span>
    </div>
    <div class="receipt-row">
      <span>Valor Recebido:</span>
      <span>${formatBRL(received)}</span>
    </div>
    <div class="receipt-row">
      <span>Troco:</span>
      <span>${formatBRL(change)}</span>
    </div>
    <div class="receipt-divider"></div>
    <div class="receipt-center">
      Obrigado pela preferência!<br/>
      Documento sem valor fiscal
    </div>
  `;

  document.getElementById('paymentModal').classList.remove('active');
  document.getElementById('receiptModal').classList.add('active');
};

document.getElementById('closeReceiptBtn').onclick = () => {
  state.carrinho = [];
  document.getElementById('customerNameInput').value = '';
  renderCart();
  document.getElementById('receiptModal').classList.remove('active');
};

// =========================================================================
// 7. PEDIDO VIA WHATSAPP (wa.me)
// =========================================================================
document.getElementById('sendWhatsAppBtn').onclick = async () => {
  if (state.carrinho.length === 0) return alert('Adicione itens ao carrinho primeiro.');

  const emp = state.empresa;
  const seller = localStorage.getItem('active_seller_name') || 'Atendimento';
  const customer = document.getElementById('customerNameInput').value.trim() || 'Cliente';
  const total = getCartTotal();
  const itemsList = state.carrinho.map(i => `• ${i.qtd}x ${i.nome} (${formatBRL(i.qtd * i.preco)})`).join('\n');

  await sendToGoogleSheets({
    vendedor: seller,
    cliente: customer,
    itens: state.carrinho.map(i => `${i.qtd}x ${i.nome}`).join(', '),
    total: total,
    pagamento: 'WhatsApp',
    status: 'Enviado WhatsApp'
  });

  const msg = encodeURIComponent(
    `*NOVO PEDIDO - ${emp.nome.toUpperCase()}*\n` +
    `*Cliente:* ${customer}\n` +
    `*Vendedor:* ${seller}\n\n` +
    `*Itens:*\n${itemsList}\n\n` +
    `*Total:* ${formatBRL(total)}\n` +
    `*Chave PIX:* ${emp.pix || emp.telefone}`
  );

  window.open(`https://wa.me/${emp.telefone}?text=${msg}`, '_blank');
};

// =========================================================================
// 8. GERAÇÃO DE ETIQUETAS COM QR CODE EM FOLHA A4 (3 COLUNAS x 4 LINHAS)
// =========================================================================
document.getElementById('generateLabelsPdfBtn').onclick = () => {
  if (state.produtos.length === 0) return alert('Nenhum produto disponível para gerar etiquetas.');

  const emp = state.empresa;
  const seller = localStorage.getItem('active_seller_name') || 'N/A';
  const printWin = window.open('', '_blank');

  const labelsHtml = state.produtos.map(p => {
    const qrPayload = encodeURIComponent(`${p.codigo} | ${p.nome} | ${formatBRL(p.preco)}`);
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=110x110&data=${qrPayload}`;
    return `
      <div class="label-card">
        <div class="label-brand">${emp.nome}</div>
        <img src="${qrUrl}" alt="QR ${p.codigo}" />
        <div class="label-code">CÓD: ${p.codigo}</div>
        <div class="label-name">${p.nome}</div>
        <div class="label-price">${formatBRL(p.preco)}</div>
      </div>
    `;
  }).join('');

  printWin.document.write(`
    <!DOCTYPE html>
    <html lang="pt-BR">
    <head>
      <meta charset="UTF-8" />
      <title>Etiquetas QR Code - ${emp.nome}</title>
      <style>
        @page { size: A4 portrait; margin: 10mm; }
        body { font-family: Arial, sans-serif; margin: 0; padding: 0; }
        .report-header {
          text-align: center;
          font-size: 11px;
          margin-bottom: 8px;
          border-bottom: 1px solid #ccc;
          padding-bottom: 4px;
        }
        .grid-a4 {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          grid-auto-rows: 62mm;
          gap: 6mm;
          justify-items: center;
          align-items: center;
        }
        .label-card {
          width: 100%;
          height: 100%;
          border: 1px dashed #666;
          border-radius: 6px;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          text-align: center;
          padding: 6px;
          box-sizing: border-box;
          page-break-inside: avoid;
        }
        .label-brand { font-size: 9px; color: #555; text-transform: uppercase; }
        .label-card img { width: 85px; height: 85px; margin: 4px 0; }
        .label-code { font-size: 11px; font-weight: bold; }
        .label-name { font-size: 12px; font-weight: 600; margin: 2px 0; max-height: 28px; overflow: hidden; }
        .label-price { font-size: 14px; font-weight: 900; }
      </style>
    </head>
    <body>
      <div class="report-header">
        <strong>${emp.nome}</strong> ${emp.cnpj ? `| CNPJ: ${emp.cnpj}` : ''} | Emitido por: ${seller}
      </div>
      <div class="grid-a4">${labelsHtml}</div>
      <script>
        window.onload = () => { setTimeout(() => window.print(), 600); };
      </script>
    </body>
    </html>
  `);
  printWin.document.close();
};

// Inicialização
startClock();
initTheme();
initSellerSession();
loadDataFromSheets();
