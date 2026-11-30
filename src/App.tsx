import React, { useState, useEffect, useCallback } from 'react';
import { 
  Header, 
  NavigationTab 
} from './components/Header';
import { LoginLicenseModal } from './components/LoginLicenseModal';
import { QuoteBuilder } from './components/QuoteBuilder';
import { QuoteList } from './components/QuoteList';
import { MaterialsManager } from './components/MaterialsManager';
import { WorkshopSettings } from './components/WorkshopSettings';
import { QuotePrintModal } from './components/QuotePrintModal';
import { 
  MaterialInsumo, 
  Quote, 
  QuoteStatus, 
  UserAccount, 
  WorkshopProfile 
} from './types';
import { 
  getCurrentUser, 
  getUserMaterials, 
  getUserQuotes, 
  getUserWorkshopProfile, 
  saveCurrentUser, 
  saveUserMaterials, 
  saveUserQuotes, 
  saveUserWorkshopProfile 
} from './utils/storage';
import {
  fetchCloudQuotes,
  upsertCloudQuote,
  syncAllLocalQuotesToCloud,
  deleteCloudQuote,
  fetchCloudWorkshopProfile,
  upsertCloudWorkshopProfile,
} from './utils/supabaseSync';
import { DEFAULT_WORKSHOP_PROFILE } from './data/defaultData';

export default function App() {
  // Authentication & Lifetime License state
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(() => getCurrentUser());
  
  // Navigation
  const [activeTab, setActiveTab] = useState<NavigationTab>('novo_orcamento');
  
  // Workshop profile (White-label)
  const [workshop, setWorkshop] = useState<WorkshopProfile>(DEFAULT_WORKSHOP_PROFILE);
  
  // Materials and Insumos
  const [materials, setMaterials] = useState<MaterialInsumo[]>([]);
  
  // Quotes list
  const [quotes, setQuotes] = useState<Quote[]>([]);
  
  // Active editing / printing states
  const [editingQuote, setEditingQuote] = useState<Quote | null>(null);
  const [printingQuote, setPrintingQuote] = useState<Quote | null>(null);

  // Cloud sync status
  const [syncStatus, setSyncStatus] = useState<'syncing' | 'online' | 'offline'>('syncing');

  // Função reutilizável de sincronização com a nuvem
  const syncWithCloud = useCallback(async () => {
    if (!currentUser) return;
    const email = currentUser.email;
    const localQuotes = getUserQuotes(email);
    const localProfile = getUserWorkshopProfile(email);

    setSyncStatus('syncing');

    const cloudQuotes = await fetchCloudQuotes();
    if (cloudQuotes !== null) {
      const cloudMap = new Map<string, Quote>();
      cloudQuotes.forEach((q) => cloudMap.set(q.id, q));

      // Se existir algum orçamento salvo localmente que ainda não subiu para a nuvem, envia agora
      const unsyncedLocal = localQuotes.filter((lq) => !cloudMap.has(lq.id));
      if (unsyncedLocal.length > 0) {
        unsyncedLocal.forEach((uq) => cloudMap.set(uq.id, uq));
        await syncAllLocalQuotesToCloud(unsyncedLocal);
      }

      const mergedQuotes = Array.from(cloudMap.values()).sort(
        (a, b) => new Date(b.dataCriacao).getTime() - new Date(a.dataCriacao).getTime()
      );

      setQuotes(mergedQuotes);
      saveUserQuotes(email, mergedQuotes);
      setSyncStatus('online');
    } else {
      setSyncStatus('offline');
    }

    const cloudProfile = await fetchCloudWorkshopProfile();
    if (cloudProfile) {
      setWorkshop(cloudProfile);
      saveUserWorkshopProfile(email, cloudProfile);
    } else if (localProfile && localProfile.chavePix) {
      await upsertCloudWorkshopProfile(localProfile);
    }
  }, [currentUser]);

  // Carrega dados locais imediatamente, sincroniza com a nuvem e mantém atualizado
  useEffect(() => {
    if (!currentUser) return;

    const email = currentUser.email;
    setWorkshop(getUserWorkshopProfile(email));
    setMaterials(getUserMaterials(email));
    setQuotes(getUserQuotes(email));

    syncWithCloud();

    // Atualiza automaticamente a cada 15 segundos e ao voltar para a aba/app
    const interval = window.setInterval(syncWithCloud, 15000);
    const handleFocus = () => syncWithCloud();
    window.addEventListener('focus', handleFocus);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', handleFocus);
    };
  }, [currentUser, syncWithCloud]);

  // Handle Login & Activation success
  const handleLoginSuccess = (user: UserAccount) => {
    setCurrentUser(user);
  };

  // Handle Logout
  const handleLogout = () => {
    if (window.confirm('Deseja sair da sua conta Fleet Auto Pro?')) {
      saveCurrentUser(null);
      setCurrentUser(null);
    }
  };

  // Handle Save / Update Quote
  const handleSaveQuote = async (quote: Quote, navigateToList: boolean = false) => {
    const userEmail = currentUser?.email || 'admin@fleetautopro.com.br';
    
    const existingIndex = quotes.findIndex((q) => q.id === quote.id);
    let updatedQuotes: Quote[];

    if (existingIndex >= 0) {
      updatedQuotes = [...quotes];
      updatedQuotes[existingIndex] = quote;
    } else {
      updatedQuotes = [quote, ...quotes];
    }

    setQuotes(updatedQuotes);
    saveUserQuotes(userEmail, updatedQuotes);
    setEditingQuote(null);

    if (navigateToList) {
      setActiveTab('orcamentos_salvos');
    }

    setSyncStatus('syncing');
    const ok = await upsertCloudQuote(quote);
    setSyncStatus(ok ? 'online' : 'offline');
  };

  // Handle Edit Quote
  const handleEditQuote = (quote: Quote) => {
    setEditingQuote(quote);
    setActiveTab('novo_orcamento');
  };

  // Handle Delete Quote
  const handleDeleteQuote = async (id: string) => {
    if (!currentUser) return;
    const updatedQuotes = quotes.filter((q) => q.id !== id);
    setQuotes(updatedQuotes);
    saveUserQuotes(currentUser.email, updatedQuotes);

    setSyncStatus('syncing');
    const ok = await deleteCloudQuote(id);
    setSyncStatus(ok ? 'online' : 'offline');
  };

  // Handle Update Quote Status
  const handleUpdateStatus = async (id: string, newStatus: QuoteStatus) => {
    if (!currentUser) return;
    let changedQuote: Quote | null = null;

    const updatedQuotes = quotes.map((q) => {
      if (q.id === id) {
        changedQuote = { ...q, status: newStatus };
        return changedQuote;
      }
      return q;
    });

    setQuotes(updatedQuotes);
    saveUserQuotes(currentUser.email, updatedQuotes);

    if (changedQuote) {
      setSyncStatus('syncing');
      const ok = await upsertCloudQuote(changedQuote);
      setSyncStatus(ok ? 'online' : 'offline');
    }
  };

  // Handle Save Workshop Profile
  const handleSaveWorkshopProfile = async (newProfile: WorkshopProfile) => {
    if (!currentUser) return;
    setWorkshop(newProfile);
    saveUserWorkshopProfile(currentUser.email, newProfile);

    setSyncStatus('syncing');
    const ok = await upsertCloudWorkshopProfile(newProfile);
    setSyncStatus(ok ? 'online' : 'offline');
  };

  // Handle Save Materials Table
  const handleSaveMaterials = (newMaterials: MaterialInsumo[]) => {
    if (!currentUser) return;
    setMaterials(newMaterials);
    saveUserMaterials(currentUser.email, newMaterials);
  };

  return (
    <div className="min-h-screen bg-[#0A0A0C] text-slate-100 font-sans selection:bg-[#0066FF] selection:text-white flex flex-col">
      {/* Login & License Activation Modal if not logged in */}
      {!currentUser && (
        <LoginLicenseModal
          currentUser={currentUser}
          onLoginSuccess={handleLoginSuccess}
        />
      )}

      {/* Main App Layout */}
      {currentUser && (
        <>
          {/* Header & Tabs */}
          <Header
            activeTab={activeTab}
            onSelectTab={(tab) => {
              setActiveTab(tab);
              if (tab !== 'novo_orcamento') {
                setEditingQuote(null);
              }
            }}
            currentUser={currentUser}
            workshop={workshop}
            savedQuotesCount={quotes.length}
            onLogout={handleLogout}
          />

          {/* Barra de Status da Nuvem (Sincronização entre Gestores) */}
          <div className="bg-[#0F172A] border-b border-[#1E3349] px-4 py-1.5">
            <div className="max-w-7xl mx-auto flex items-center justify-between text-[11px]">
              <div className="flex items-center gap-2">
                <span
                  className={`w-2 h-2 rounded-full ${
                    syncStatus === 'online'
                      ? 'bg-emerald-400'
                      : syncStatus === 'syncing'
                      ? 'bg-amber-400 animate-pulse'
                      : 'bg-red-400'
                  }`}
                />
                <span className="text-slate-300 font-medium">
                  {syncStatus === 'online'
                    ? 'Nuvem conectada • Orçamentos sincronizados entre aparelhos'
                    : syncStatus === 'syncing'
                    ? 'Sincronizando dados com a nuvem...'
                    : 'Sem conexão com a nuvem (verifique a internet ou tabelas do Supabase)'}
                </span>
              </div>
              <button
                type="button"
                onClick={syncWithCloud}
                className="text-blue-400 hover:text-blue-300 font-bold underline cursor-pointer"
              >
                Atualizar agora
              </button>
            </div>
          </div>

          {/* Main Viewport Container */}
          <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-6">
            {activeTab === 'novo_orcamento' && (
              <QuoteBuilder
                workshop={workshop}
                materials={materials}
                onSaveQuote={handleSaveQuote}
                onOpenPrintModal={(quote) => setPrintingQuote(quote)}
                editingQuote={editingQuote}
                onCancelEdit={() => setEditingQuote(null)}
                onNavigateToList={() => setActiveTab('orcamentos_salvos')}
              />
            )}

            {activeTab === 'orcamentos_salvos' && (
              <QuoteList
                quotes={quotes}
                workshop={workshop}
                onEditQuote={handleEditQuote}
                onDeleteQuote={handleDeleteQuote}
                onUpdateStatus={handleUpdateStatus}
                onOpenPrintModal={(quote) => setPrintingQuote(quote)}
                onNewQuoteClick={() => {
                  setEditingQuote(null);
                  setActiveTab('novo_orcamento');
                }}
              />
            )}

            {activeTab === 'insumos' && (
              <MaterialsManager
                materials={materials}
                onSaveMaterials={handleSaveMaterials}
              />
            )}

            {activeTab === 'configuracoes' && (
              <WorkshopSettings
                workshop={workshop}
                currentUser={currentUser}
                onSaveProfile={handleSaveWorkshopProfile}
              />
            )}
          </main>

          {/* Printable Document Modal */}
          {printingQuote && (
            <QuotePrintModal
              quote={printingQuote}
              workshop={workshop}
              onClose={() => setPrintingQuote(null)}
              onUpdateQuote={(updatedQuote) => {
                handleSaveQuote(updatedQuote);
                setPrintingQuote(updatedQuote);
              }}
            />
          )}
        </>
      )}
    </div>
  );
}