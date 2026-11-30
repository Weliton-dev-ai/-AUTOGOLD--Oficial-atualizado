import { Quote, WorkshopProfile } from '../types';

const SUPABASE_URL = 'https://fvawliuegvzvypuymjtw.supabase.co';
const SUPABASE_KEY = 'sb_publishable_MO6-MzbwGITIC4pi2SgQSQ_o4NtQ1th';

const headers: Record<string, string> = {
  apikey: SUPABASE_KEY,
  'Content-Type': 'application/json',
  Prefer: 'resolution=merge-duplicates,return=representation',
};

// =========================================================================
// ORÇAMENTOS (Sincronização em Tempo Real entre Gestores / Aparelhos)
// =========================================================================

export async function fetchCloudQuotes(): Promise<Quote[] | null> {
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/orcamentos?select=dados&order=created_at.desc`,
      {
        method: 'GET',
        headers,
        cache: 'no-store',
      }
    );
    if (!res.ok) {
      console.error('Erro Supabase GET orcamentos:', res.status, await res.text());
      return null;
    }
    const rows: Array<{ dados: Quote }> = await res.json();
    return rows.map((r) => r.dados).filter(Boolean);
  } catch (err) {
    console.error('Falha de rede GET orcamentos:', err);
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
    if (!res.ok) {
      console.error('Erro Supabase POST orcamentos:', res.status, await res.text());
      return false;
    }
    return true;
  } catch (err) {
    console.error('Falha de rede POST orcamentos:', err);
    return false;
  }
}

export async function syncAllLocalQuotesToCloud(quotes: Quote[]): Promise<boolean> {
  if (!quotes || quotes.length === 0) return true;
  try {
    const payload = quotes.map((q) => ({
      id: q.id,
      numero: q.numero,
      status: q.status || 'pendente',
      dados: q,
      updated_at: new Date().toISOString(),
    }));

    const res = await fetch(`${SUPABASE_URL}/rest/v1/orcamentos`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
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
      {
        method: 'GET',
        headers,
        cache: 'no-store',
      }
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