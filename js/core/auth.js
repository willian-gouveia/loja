/**
 * auth.js - Controle de acesso de Clientes (Catálogo) e Administrador (Gmail/Senha + Sessão Vendedor)
 */
import { getSettings, saveSettingsLocal, fetchSheet, insertRecord } from './api.js';
import { hashPassword, generateId, getNowDateTimeStr, showToast } from './utils.js';

const CLIENT_SESSION_KEY = 'vcard_logged_client';
const ADMIN_SESSION_KEY = 'vcard_logged_admin';
const SELLER_SESSION_KEY = 'vcard_active_seller_session';

/* ==========================================================================
   AUTENTICAÇÃO DE CLIENTES (INDEX.HTML)
   ========================================================================== */
export function getLoggedClient() {
  try {
    const raw = localStorage.getItem(CLIENT_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    return null;
  }
}

export function logoutClient() {
  localStorage.removeItem(CLIENT_SESSION_KEY);
}

export async function registerClient({ nome, telefone, endereco, observacoes, senha }) {
  try {
    if (!nome || !telefone || !endereco || !senha) {
      throw new Error('Preencha todos os campos obrigatórios.');
    }
    const cleanPhone = telefone.replace(/\D/g, '');
    if (cleanPhone.length < 10) {
      throw new Error('Informe um telefone/WhatsApp válido com DDD.');
    }

    const clientes = await fetchSheet('Clientes');
    const exists = clientes.find((c) => String(c.telefone || '').replace(/\D/g, '') === cleanPhone);
    if (exists) {
      throw new Error('Já existe um cliente cadastrado com este telefone.');
    }

    const senhaHash = await hashPassword(senha);
    const novoCliente = {
      id: generateId('CLI'),
      codigo: 'C' + Math.floor(1000 + Math.random() * 9000),
      nome: nome.trim(),
      telefone: cleanPhone,
      endereco: endereco.trim(),
      observacoes: (observacoes || '').trim(),
      senha_hash: senhaHash
    };

    await insertRecord('Clientes', novoCliente);
    const safeSession = { ...novoCliente };
    delete safeSession.senha_hash;
    localStorage.setItem(CLIENT_SESSION_KEY, JSON.stringify(safeSession));
    return safeSession;
  } catch (err) {
    console.error('Erro no cadastro do cliente:', err);
    throw err;
  }
}

export async function loginClient(telefone, senha) {
  try {
    const cleanPhone = String(telefone || '').replace(/\D/g, '');
    const senhaHash = await hashPassword(senha);
    const clientes = await fetchSheet('Clientes');

    const found = clientes.find(
      (c) => String(c.telefone || '').replace(/\D/g, '') === cleanPhone && c.senha_hash === senhaHash
    );

    if (!found) {
      throw new Error('Telefone ou senha inválidos. Caso não tenha conta, faça seu cadastro.');
    }

    const safeSession = { ...found };
    delete safeSession.senha_hash;
    localStorage.setItem(CLIENT_SESSION_KEY, JSON.stringify(safeSession));
    return safeSession;
  } catch (err) {
    console.error('Erro no login do cliente:', err);
    throw err;
  }
}

/* ==========================================================================
   AUTENTICAÇÃO DO ADMINISTRADOR (ADMIN.HTML / MANAGE.HTML / SETTINGS.HTML)
   ========================================================================== */
export function getLoggedAdmin() {
  try {
    const raw = sessionStorage.getItem(ADMIN_SESSION_KEY) || localStorage.getItem(ADMIN_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    return null;
  }
}

export async function loginAdmin(email, password, rememberGmail = true) {
  try {
    const settings = getSettings();
    const inputEmail = String(email || '').trim().toLowerCase();

    if (!inputEmail.endsWith('@gmail.com') && inputEmail !== settings.adminEmail.toLowerCase()) {
      throw new Error('Somente a conta Gmail do administrador autorizada pode acessar.');
    }

    // Se ainda não há hash salvo, define 'admin123' como senha inicial padrão
    let expectedHash = settings.adminPasswordHash;
    if (!expectedHash) {
      expectedHash = await hashPassword('admin123');
      saveSettingsLocal({ adminPasswordHash: expectedHash, adminEmail: inputEmail || settings.adminEmail });
    }

    const currentSettings = getSettings();
    if (inputEmail !== currentSettings.adminEmail.toLowerCase()) {
      throw new Error('Conta Gmail não autorizada como administradora do sistema.');
    }

    const inputHash = await hashPassword(password);
    if (inputHash !== expectedHash) {
      throw new Error('Senha do administrador incorreta.');
    }

    const adminObj = {
      email: inputEmail,
      loggedAt: getNowDateTimeStr(),
      gmailAutoAuth: rememberGmail
    };

    sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminObj));
    if (rememberGmail) {
      localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminObj));
    }
    return adminObj;
  } catch (err) {
    console.error('Erro no login administrativo:', err);
    throw err;
  }
}

export function logoutAdmin() {
  sessionStorage.removeItem(ADMIN_SESSION_KEY);
  localStorage.removeItem(ADMIN_SESSION_KEY);
}

/* ==========================================================================
   SESSÃO DO VENDEDOR NO TERMINAL (ABERTURA / FECHAMENTO)
   ========================================================================== */
export function getActiveSellerSession() {
  try {
    const raw = localStorage.getItem(SELLER_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    return null;
  }
}

export async function openSellerSession(sellerName) {
  try {
    const cleanName = String(sellerName || '').trim();
    if (cleanName.length < 3) {
      throw new Error('O nome do vendedor deve ter no mínimo 3 caracteres.');
    }

    // Verifica ou cria registro na aba Vendedores
    const vendedores = await fetchSheet('Vendedores');
    let vendedor = vendedores.find((v) => v.nome.toLowerCase() === cleanName.toLowerCase());
    if (!vendedor) {
      vendedor = { id: generateId('VEND'), nome: cleanName };
      await insertRecord('Vendedores', vendedor);
    }

    const sessionData = {
      id: generateId('SES'),
      vendedor_id: vendedor.id,
      vendedor: vendedor.nome,
      abertura: getNowDateTimeStr(),
      aberturaISO: new Date().toISOString(),
      fechamento: ''
    };

    await insertRecord('Sessoes', sessionData);
    localStorage.setItem(SELLER_SESSION_KEY, JSON.stringify(sessionData));
    return sessionData;
  } catch (err) {
    console.error('Erro ao abrir sessão do vendedor:', err);
    throw err;
  }
}

export async function closeSellerSession() {
  try {
    const session = getActiveSellerSession();
    if (!session) return null;

    const fechamentoStr = getNowDateTimeStr();
    const { updateRecord } = await import('./api.js');
    await updateRecord('Sessoes', 'id', session.id, { fechamento: fechamentoStr });

    localStorage.removeItem(SELLER_SESSION_KEY);
    showToast(`Sessão de ${session.vendedor} encerrada às ${fechamentoStr}.`, 'info');
    return { ...session, fechamento: fechamentoStr };
  } catch (err) {
    console.error('Erro ao fechar sessão do vendedor:', err);
    localStorage.removeItem(SELLER_SESSION_KEY);
    return null;
  }
}
