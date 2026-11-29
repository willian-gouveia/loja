/**
 * api.js - Camada isolada de persistência e integração com Google Sheets via Google Apps Script.
 * Quando a URL do Apps Script não está configurada em Settings, opera de forma resiliente
 * com cache local (localStorage) sem quebrar o fluxo e permitindo sincronização posterior.
 */

const STORAGE_KEYS = {
  SETTINGS: 'vcard_settings_v1',
  DB_CACHE: 'vcard_db_cache_v1'
};

export const CONFIG = {
  appsScriptUrl: 'https://script.google.com/macros/s/AKfycbySta015BF9UzWqylpTe5Nrr2xvytjE3ov1dPVVfZ3Ska4YcV0PR8NhUp59Z1PUM9QBpw/exec'
};

export async function carregarConfiguracoesPublicas() {
  if (!CONFIG.appsScriptUrl) {
    throw new Error('appsScriptUrl não configurada no api.js');
  }

  const response = await fetch(`${CONFIG.appsScriptUrl}?action=getConfig`);
  if (!response.ok) {
    throw new Error('Falha ao buscar configurações na planilha');
  }

  return await response.json();
}

// const DEFAULT_SETTINGS = {
//   brandName: 'Sua Marca',
//   cnpj: '00.000.000/0001-00',
//   email: 'w.g08@hotmail.com',
//   pix: '5521993768714',
//   phone: '5521993768714',
//   appsScriptUrl: 'https://script.google.com/macros/s/AKfycbySta015BF9UzWqylpTe5Nrr2xvytjE3ov1dPVVfZ3Ska4YcV0PR8NhUp59Z1PUM9QBpw/exec',
//   adminEmail: 'gouveiawillian21@gmail.com',
//   adminPasswordHash: '', // definido no primeiro acesso ou padrão 'admin123'
//   feePix: 0.0,
//   feeDebit: 1.50,
//   feeCreditSpot: 3.20,
//   feeCreditInstallments: {
//     '2': 4.50,
//     '3': 5.50,
//     '4': 6.50,
//     '5': 7.50,
//     '6': 8.50,
//     '10': 11.50,
//     '12': 13.50
//   },
//   returnReasons: [
//     'Produto com defeito de fabricação',
//     'Tamanho ou modelo incorreto',
//     'Arrependimento da compra (7 dias)',
//     'Avaria no transporte / embalagem',
//     'Item entregue diferente do pedido'
//   ],
//   trialStartDate: '',
//   permanentLicenseCode: '',
//   isPermanentActive: false
// };

function doGet(e) {
  const action = e.parameter.action;
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Configuracoes'); // ajuste o nome da aba
  
  if (action === 'getConfig') {
    // Exemplo supondo chave na coluna A e valor na coluna B
    const data = sheet.getDataRange().getValues();
    const config = {};
    const camposPublicos = ['brandName', 'cnpj', 'email', 'pix', 'phone'];
    
    for (let i = 1; i < data.length; i++) {
      const chave = data[i][0];
      if (camposPublicos.includes(chave)) {
        config[chave] = data[i][1];
      }
    }
    
    return ContentService
      .createTextOutput(JSON.stringify(config))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  const payload = JSON.parse(e.postData.contents);
  
  if (payload.action === 'login') {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Configuracoes');
    const data = sheet.getDataRange().getValues();
    let adminEmail = '';
    let adminPasswordHash = '';
    
    for (let i = 1; i < data.length; i++) {
      if (data[i][0] === 'adminEmail') adminEmail = data[i][1];
      if (data[i][0] === 'adminPasswordHash') adminPasswordHash = data[i][1];
    }
    
    const valido = (payload.email === adminEmail && payload.passwordHash === adminPasswordHash);
    
    return ContentService
      .createTextOutput(JSON.stringify({ autenticado: valido }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

const DEFAULT_DB = {
  Produtos: [
    {
      id: 'PROD-001',
      codigo: '1001',
      nome: 'Combo Diamante Premium',
      preco: 149.90,
      imagem: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=300&q=80',
      ativo: true
    },
    {
      id: 'PROD-002',
      codigo: '1002',
      nome: 'Kit Executivo Gold',
      preco: 299.00,
      imagem: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=300&q=80',
      ativo: true
    },
    {
      id: 'PROD-003',
      codigo: '1003',
      nome: 'Acessório Smart Pro',
      preco: 89.50,
      imagem: 'https://images.unsplash.com/photo-1526170375885-4d8ecf77b99f?auto=format&fit=crop&w=300&q=80',
      ativo: true
    }
  ],
  Clientes: [],
  Vendas: [],
  ItensVenda: [],
  Devolucoes: [],
  Sessoes: [],
  Vendedores: [],
  Configuracoes: []
};

export function getSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    if (!raw) {
      const initial = { ...DEFAULT_SETTINGS, trialStartDate: new Date().toISOString() };
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(initial));
      return initial;
    }
    const parsed = JSON.parse(raw);
    const merged = {
      ...DEFAULT_SETTINGS,
      ...parsed,
      feeCreditInstallments: {
        ...DEFAULT_SETTINGS.feeCreditInstallments,
        ...(parsed.feeCreditInstallments || {})
      }
    };
    if (!merged.trialStartDate) {
      merged.trialStartDate = new Date().toISOString();
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(merged));
    }
    return merged;
  } catch (err) {
    console.error('Erro ao ler Settings:', err);
    return { ...DEFAULT_SETTINGS, trialStartDate: new Date().toISOString() };
  }
}

export function saveSettingsLocal(newSettings) {
  try {
    const current = getSettings();
    const updated = { ...current, ...newSettings };
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(updated));
    return updated;
  } catch (err) {
    console.error('Erro ao salvar Settings localmente:', err);
    throw err;
  }
}

export function isAppsScriptConfigured() {
  const settings = getSettings();
  return Boolean(settings.appsScriptUrl && settings.appsScriptUrl.trim().startsWith('http'));
}

function getLocalDB() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DB_CACHE);
    if (!raw) {
      localStorage.setItem(STORAGE_KEYS.DB_CACHE, JSON.stringify(DEFAULT_DB));
      return JSON.parse(JSON.stringify(DEFAULT_DB));
    }
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_DB, ...parsed };
  } catch (err) {
    console.error('Erro ao acessar cache local do banco:', err);
    return JSON.parse(JSON.stringify(DEFAULT_DB));
  }
}

function saveLocalDB(db) {
  try {
    localStorage.setItem(STORAGE_KEYS.DB_CACHE, JSON.stringify(db));
  } catch (err) {
    console.error('Erro ao salvar cache local do banco:', err);
  }
}

/**
 * Comunicação genérica com o Google Apps Script Web App
 */
async function callAppsScript(action, sheet, payload = null) {
  const settings = getSettings();
  const url = (settings.appsScriptUrl || '').trim();

  if (!url) {
    return { offline: true, ok: true };
  }

  try {
    if (action === 'read') {
      const queryUrl = `${url}?action=read&sheet=${encodeURIComponent(sheet)}&t=${Date.now()}`;
      const res = await fetch(queryUrl, { method: 'GET' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } else {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, sheet, payload })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    }
  } catch (err) {
    console.error(`Falha na comunicação Apps Script (${action} -> ${sheet}):`, err);
    throw err;
  }
}

/**
 * Lê registros de uma aba (tenta Google Sheets se configurado; faz fallback/atualiza cache local)
 */
export async function fetchSheet(sheetName) {
  try {
    const db = getLocalDB();
    if (!isAppsScriptConfigured()) {
      return db[sheetName] || [];
    }

    const response = await callAppsScript('read', sheetName);
    if (response && Array.isArray(response.data)) {
      db[sheetName] = response.data;
      saveLocalDB(db);
      return response.data;
    }
    return db[sheetName] || [];
  } catch (err) {
    console.warn(`Usando cache local para ${sheetName} devido a erro de rede:`, err);
    const db = getLocalDB();
    return db[sheetName] || [];
  }
}

/**
 * Insere um registro na aba (atualiza cache local e envia para Apps Script)
 */
export async function insertRecord(sheetName, record) {
  try {
    const db = getLocalDB();
    if (!Array.isArray(db[sheetName])) db[sheetName] = [];
    db[sheetName].push(record);
    saveLocalDB(db);

    if (isAppsScriptConfigured()) {
      await callAppsScript('create', sheetName, record);
    }
    return record;
  } catch (err) {
    console.error(`Erro ao inserir em ${sheetName}:`, err);
    throw err;
  }
}

/**
 * Atualiza um registro existente pelo campo chave (padrão 'id' ou 'chave')
 */
export async function updateRecord(sheetName, keyField, keyValue, updatedFields) {
  try {
    const db = getLocalDB();
    const list = db[sheetName] || [];
    const idx = list.findIndex((item) => String(item[keyField]) === String(keyValue));
    if (idx === -1) throw new Error('Registro não encontrado para atualização.');

    list[idx] = { ...list[idx], ...updatedFields };
    db[sheetName] = list;
    saveLocalDB(db);

    if (isAppsScriptConfigured()) {
      await callAppsScript('update', sheetName, { keyField, keyValue, data: list[idx] });
    }
    return list[idx];
  } catch (err) {
    console.error(`Erro ao atualizar em ${sheetName}:`, err);
    throw err;
  }
}

/**
 * Exclui um registro pelo campo chave
 */
export async function deleteRecord(sheetName, keyField, keyValue) {
  try {
    const db = getLocalDB();
    const list = db[sheetName] || [];
    db[sheetName] = list.filter((item) => String(item[keyField]) !== String(keyValue));
    saveLocalDB(db);

    if (isAppsScriptConfigured()) {
      await callAppsScript('delete', sheetName, { keyField, keyValue });
    }
    return true;
  } catch (err) {
    console.error(`Erro ao excluir em ${sheetName}:`, err);
    throw err;
  }
}

/**
 * Sincroniza todas as configurações na aba Configuracoes do Google Sheets
 */
export async function syncSettingsToSheet(settingsObj) {
  try {
    saveSettingsLocal(settingsObj);
    if (!isAppsScriptConfigured()) return { offline: true };

    const entries = Object.entries(settingsObj).map(([chave, val]) => ({
      chave,
      valor: typeof val === 'object' ? JSON.stringify(val) : String(val)
    }));

    return await callAppsScript('sync_settings', 'Configuracoes', entries);
  } catch (err) {
    console.error('Erro ao sincronizar configurações com Google Sheets:', err);
    throw err;
  }
}
