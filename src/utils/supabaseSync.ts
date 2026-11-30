import { Quote, WorkshopProfile } from '../types';

const SUPABASE_URL = 'https://fvawliuegvzvypuymjtw.supabase.co';
const SUPABASE_KEY = 'sb_publishable_MO6-MzbwGITIC4pi2SgQSQ_o4NtQ1th';

const headers: Record<string, string> = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  'Content-Type': 'application/json',
  Prefer: 'resolution=merge-duplicates,return=representation',
};

// =========================================================================
// ORÇAMENTOS (Sincronização Notebook <-> Celular)
// =========================================================================

export async function fetchCloudQuotes(): Promise<Quote[] | null> {
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/orcamentos?select=dados&order=created_at.desc`,
      { method: 'GET', headers }
    );
    if (!res.ok) return null;
    const rows: Array<{ dados: Quote }> = await res.json();
    return rows.map((r) => r.dados).filter(Boolean);
  } catch {
    return null;
  }
}

export async function upsertCloudQuote(quote: Quote): Promise<boolean> {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/orcamentos`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        id: quote.id,
        numero: quote.numero,
        status: quote.status || 'pendente',
        dados: quote,
        updated_at: new Date().toISOString(),
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function syncAllLocalQuotesToCloud(quotes: Quote[]): Promise<void> {
  if (!quotes || quotes.length === 0) return;
  try {
    const payload = quotes.map((q) => ({
      id: q.id,
      numero: q.numero,
      status: q.status || 'pendente',
      dados: q,
      updated_at: new Date().toISOString(),
    }));

    await fetch(`${SUPABASE_URL}/rest/v1/orcamentos`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
  } catch {
    // Falha silenciosa se estiver offline
  }
}

export async function deleteCloudQuote(id: string): Promise<boolean> {
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/orcamentos?id=eq.${encodeURIComponent(id)}`,
      { method: 'DELETE', headers }
    );
    return res.ok;
  } catch {
    return false;
  }
}

// =========================================================================
// CONFIGURAÇÕES DA OFICINA (Chave Pix, Logo, CNPJ, Garantia)
// =========================================================================

export async function fetchCloudWorkshopProfile(): Promise<WorkshopProfile | null> {
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/configuracoes_oficina?id=eq.default&select=dados`,
      { method: 'GET', headers }
    );
    if (!res.ok) return null;
    const rows: Array<{ dados: WorkshopProfile }> = await res.json();
    return rows[0]?.dados || null;
  } catch {
    return null;
  }
}

export async function upsertCloudWorkshopProfile(profile: WorkshopProfile): Promise<boolean> {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/configuracoes_oficina`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        id: 'default',
        dados: profile,
        updated_at: new Date().toISOString(),
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}