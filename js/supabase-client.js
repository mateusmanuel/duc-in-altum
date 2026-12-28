/* ==========================================================================
   Duc in Altum — Cliente Supabase (Autenticação + Sincronização Postgres)
   ========================================================================== */

(function () {
  'use strict';

  const SUPABASE_URL = 'https://fwifmupjltosbsizxrgy.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_q7H5zup9Y5syJJQz0grYWA_1jYmzIi7';

  const CLOUD_CACHE_KEY = 'duc_in_altum_cloud_cache_v1';
  const PENDING_QUEUE_KEY = 'duc_in_altum_pending_sync_v1';

  let client = null;
  let statusListeners = [];
  let currentSyncStatus = { state: 'local', message: 'Modo local' };

  function initClient() {
    if (client) return client;
    if (window.supabase && typeof window.supabase.createClient === 'function') {
      client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      });
    }
    return client;
  }

  function isAvailable() {
    return Boolean(initClient());
  }

  function setSyncStatus(state, message) {
    currentSyncStatus = { state, message };
    statusListeners.forEach((fn) => {
      try {
        fn(currentSyncStatus);
      } catch (_) {}
    });
  }

  function onSyncStatusChange(fn) {
    statusListeners.push(fn);
    fn(currentSyncStatus);
  }

  /* ---------------------- Cache Local & Fila Offline ---------------------- */

  function saveCloudCache(userId, userData) {
    try {
      const cache = JSON.parse(localStorage.getItem(CLOUD_CACHE_KEY) || '{}');
      cache[userId] = { savedAt: Date.now(), data: userData };
      localStorage.setItem(CLOUD_CACHE_KEY, JSON.stringify(cache));
    } catch (_) {}
  }

  function loadCloudCache(userId) {
    try {
      const cache = JSON.parse(localStorage.getItem(CLOUD_CACHE_KEY) || '{}');
      return cache[userId]?.data || null;
    } catch (_) {
      return null;
    }
  }

  function loadPendingQueue() {
    try {
      const raw = JSON.parse(localStorage.getItem(PENDING_QUEUE_KEY) || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch (_) {
      return [];
    }
  }

  function savePendingQueue(queue) {
    try {
      localStorage.setItem(PENDING_QUEUE_KEY, JSON.stringify(queue));
    } catch (_) {}
  }

  function enqueuePendingOp(op) {
    const queue = loadPendingQueue();
    // Deduplica operações no mesmo alvo para manter a fila enxuta
    const deduped = queue.filter((item) => {
      if (item.userId !== op.userId || item.type !== op.type) return true;
      if (op.type === 'entry' && item.dateKey === op.dateKey) return false;
      if (op.type === 'profile') return false;
      if ((op.type === 'practice_upsert' || op.type === 'practice_delete') && item.slug === op.slug) return false;
      return true;
    });
    deduped.push({ ...op, queuedAt: Date.now() });
    savePendingQueue(deduped);
  }

  /* ---------------------- Autenticação ---------------------- */

  async function getSession() {
    const sb = initClient();
    if (!sb) return null;
    const { data, error } = await sb.auth.getSession();
    if (error) {
      console.warn('Erro ao recuperar sessão:', error.message);
      return null;
    }
    return data.session || null;
  }

  function onAuthStateChange(callback) {
    const sb = initClient();
    if (!sb) return { data: { subscription: { unsubscribe: () => {} } } };
    return sb.auth.onAuthStateChange((event, session) => {
      callback(event, session);
    });
  }

  async function signUp(email, password, displayName) {
    const sb = initClient();
    if (!sb) throw new Error('Biblioteca Supabase não carregada.');
    const { data, error } = await sb.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: { display_name: (displayName || '').trim() || 'Peregrino' }
      }
    });
    if (error) throw error;
    return data;
  }

  async function signIn(email, password) {
    const sb = initClient();
    if (!sb) throw new Error('Biblioteca Supabase não carregada.');
    const { data, error } = await sb.auth.signInWithPassword({
      email: email.trim(),
      password
    });
    if (error) throw error;
    return data;
  }

  async function signOut() {
    const sb = initClient();
    if (!sb) return;
    const { error } = await sb.auth.signOut();
    if (error) throw error;
    setSyncStatus('local', 'Modo local');
  }

  async function sendPasswordReset(email) {
    const sb = initClient();
    if (!sb) throw new Error('Biblioteca Supabase não carregada.');
    const { error } = await sb.auth.resetPasswordForEmail(email.trim());
    if (error) throw error;
  }

  /* ---------------------- Operações no Banco Postgres ---------------------- */

  function practiceRowToLocal(row) {
    return {
      id: row.slug,
      dbId: row.id,
      name: row.name,
      shortName: row.short_name,
      description: row.description || '',
      color: row.color || '#C59B38',
      icon: row.icon || 'star',
      sortOrder: row.sort_order ?? 0
    };
  }

  function practiceLocalToRow(userId, practice, sortOrder) {
    return {
      user_id: userId,
      slug: practice.id,
      name: practice.name,
      short_name: practice.shortName || (practice.name.length > 18 ? practice.name.slice(0, 17) + '…' : practice.name),
      description: practice.description || '',
      color: practice.color || '#C59B38',
      icon: practice.icon || 'star',
      sort_order: sortOrder,
      is_active: true
    };
  }

  async function executeSingleOp(op) {
    const sb = initClient();
    if (!sb) throw new Error('Cliente indisponível');

    if (op.type === 'profile') {
      const { error } = await sb
        .from('profiles')
        .upsert({ id: op.userId, ...op.patch }, { onConflict: 'id' });
      if (error) throw error;
    } else if (op.type === 'practice_upsert') {
      const { error } = await sb
        .from('practices')
        .upsert(op.row, { onConflict: 'user_id,slug' });
      if (error) throw error;
    } else if (op.type === 'practice_delete') {
      const { error } = await sb
        .from('practices')
        .delete()
        .eq('user_id', op.userId)
        .eq('slug', op.slug);
      if (error) throw error;
    } else if (op.type === 'entry') {
      const completed = Array.isArray(op.entry.completed) ? op.entry.completed : [];
      const note = typeof op.entry.note === 'string' ? op.entry.note : '';
      if (completed.length === 0 && !note.trim()) {
        const { error } = await sb
          .from('daily_entries')
          .delete()
          .eq('user_id', op.userId)
          .eq('entry_date', op.dateKey);
        if (error) throw error;
      } else {
        const { error } = await sb
          .from('daily_entries')
          .upsert(
            {
              user_id: op.userId,
              entry_date: op.dateKey,
              completed_slugs: completed,
              note
            },
            { onConflict: 'user_id,entry_date' }
          );
        if (error) throw error;
      }
    }
  }

  async function flushPendingQueue(userId) {
    const queue = loadPendingQueue();
    const mine = queue.filter((op) => op.userId === userId);
    if (!mine.length) return { flushed: 0, remaining: 0 };

    setSyncStatus('syncing', 'Sincronizando pendências...');
    const remaining = queue.filter((op) => op.userId !== userId);
    let flushed = 0;

    for (let i = 0; i < mine.length; i++) {
      try {
        await executeSingleOp(mine[i]);
        flushed++;
      } catch (err) {
        console.warn('Falha ao enviar item pendente:', err);
        remaining.push(...mine.slice(i));
        savePendingQueue(remaining);
        setSyncStatus('offline', `Offline (${mine.length - i} pendente${mine.length - i > 1 ? 's' : ''})`);
        return { flushed, remaining: mine.length - i };
      }
    }

    savePendingQueue(remaining);
    setSyncStatus('synced', 'Salvo na nuvem');
    return { flushed, remaining: 0 };
  }

  async function runOrQueueOp(op, updatedUserSnapshot) {
    if (updatedUserSnapshot) {
      saveCloudCache(op.userId, updatedUserSnapshot);
    }
    setSyncStatus('syncing', 'Salvando na nuvem...');
    try {
      await executeSingleOp(op);
      // Aproveita para tentar descarregar fila pendente anterior
      const pending = loadPendingQueue().filter((q) => q.userId === op.userId);
      if (pending.length) {
        await flushPendingQueue(op.userId);
      } else {
        setSyncStatus('synced', 'Salvo na nuvem');
      }
      return true;
    } catch (err) {
      console.warn('Sem conexão ou erro ao salvar na nuvem; enfileirando localmente:', err);
      enqueuePendingOp(op);
      const count = loadPendingQueue().filter((q) => q.userId === op.userId).length;
      setSyncStatus('offline', `Salvo offline (${count} pendente${count > 1 ? 's' : ''})`);
      return false;
    }
  }

  /**
   * Carrega perfil, práticas e entradas diárias do usuário autenticado.
   * Se for o primeiro acesso na nuvem, inicializa o perfil e migra dados locais caso existam.
   */
  async function loadUserCloudData(authUser, fallbackLocalUser) {
    const sb = initClient();
    const S = window.DucInAltum.Storage;
    const userId = authUser.id;

    setSyncStatus('syncing', 'Carregando da nuvem...');

    try {
      // Primeiro envia pendências offline deste usuário antes de ler o estado mais recente
      await flushPendingQueue(userId);

      const [profileRes, practicesRes, entriesRes] = await Promise.all([
        sb.from('profiles').select('*').eq('id', userId).maybeSingle(),
        sb.from('practices').select('*').eq('user_id', userId).eq('is_active', true).order('sort_order', { ascending: true }),
        sb.from('daily_entries').select('entry_date, completed_slugs, note').eq('user_id', userId)
      ]);

      if (profileRes.error) throw profileRes.error;
      if (practicesRes.error) throw practicesRes.error;
      if (entriesRes.error) throw entriesRes.error;

      let profile = profileRes.data;
      let practiceRows = practicesRes.data || [];
      let entryRows = entriesRes.data || [];
      let migratedCount = 0;

      // Primeiro acesso na nuvem: cria perfil
      if (!profile) {
        const metaName = authUser.user_metadata && authUser.user_metadata.display_name;
        const emailPrefix = (authUser.email || '').split('@')[0];
        const initialName = (metaName || fallbackLocalUser?.name || emailPrefix || 'Peregrino').trim().slice(0, 80);
        const newProfile = {
          id: userId,
          display_name: initialName,
          week_starts_on_monday: fallbackLocalUser ? fallbackLocalUser.weekStartsOnMonday !== false : true,
          theme: fallbackLocalUser?.theme === 'dark' ? 'dark' : 'light'
        };
        const { data: insertedProfile, error: insProfErr } = await sb
          .from('profiles')
          .upsert(newProfile, { onConflict: 'id' })
          .select()
          .single();
        if (insProfErr) throw insProfErr;
        profile = insertedProfile;
      }

      // Garante as práticas (migra locais se conta nova e sem práticas, ou cria as 3 padrão)
      if (practiceRows.length === 0) {
        const sourcePractices =
          fallbackLocalUser && Array.isArray(fallbackLocalUser.practices) && fallbackLocalUser.practices.length > 0
            ? fallbackLocalUser.practices
            : S.DEFAULT_PRACTICES;
        const rowsToInsert = sourcePractices.map((p, idx) => practiceLocalToRow(userId, p, idx));
        const { data: insertedPractices, error: insPrErr } = await sb
          .from('practices')
          .upsert(rowsToInsert, { onConflict: 'user_id,slug' })
          .select()
          .order('sort_order', { ascending: true });
        if (insPrErr) throw insPrErr;
        practiceRows = insertedPractices || [];
      }

      // Se a conta na nuvem ainda não tem entradas e há progresso local, migra automaticamente!
      if (entryRows.length === 0 && fallbackLocalUser && fallbackLocalUser.entries) {
        const localKeys = Object.keys(fallbackLocalUser.entries);
        if (localKeys.length > 0) {
          const batch = localKeys
            .map((dk) => {
              const e = fallbackLocalUser.entries[dk];
              const completed = Array.isArray(e?.completed) ? e.completed : [];
              const note = typeof e?.note === 'string' ? e.note : '';
              if (completed.length === 0 && !note.trim()) return null;
              return {
                user_id: userId,
                entry_date: dk,
                completed_slugs: completed,
                note
              };
            })
            .filter(Boolean);

          if (batch.length > 0) {
            const { error: migErr } = await sb
              .from('daily_entries')
              .upsert(batch, { onConflict: 'user_id,entry_date' });
            if (migErr) throw migErr;
            migratedCount = batch.length;
            entryRows = batch;
          }
        }
      }

      const entriesMap = {};
      entryRows.forEach((row) => {
        entriesMap[row.entry_date] = {
          completed: Array.isArray(row.completed_slugs) ? row.completed_slugs : [],
          note: row.note || ''
        };
      });

      const cloudUser = {
        id: userId,
        email: authUser.email || '',
        isCloud: true,
        name: profile.display_name,
        weekStartsOnMonday: profile.week_starts_on_monday !== false,
        theme: profile.theme || 'light',
        practices: practiceRows.map(practiceRowToLocal),
        entries: entriesMap
      };

      saveCloudCache(userId, cloudUser);
      setSyncStatus('synced', 'Salvo na nuvem');
      return { user: cloudUser, migratedCount, fromCache: false };
    } catch (err) {
      console.warn('Falha ao carregar da nuvem, tentando cache offline:', err);
      const cached = loadCloudCache(userId);
      if (cached) {
        setSyncStatus('offline', 'Offline · usando cache local');
        return { user: cached, migratedCount: 0, fromCache: true };
      }
      setSyncStatus('error', 'Erro ao sincronizar');
      throw err;
    }
  }

  async function syncProfile(user, patch) {
    return runOrQueueOp({ type: 'profile', userId: user.id, patch }, user);
  }

  async function syncPracticeUpsert(user, practice, sortOrder) {
    const row = practiceLocalToRow(user.id, practice, sortOrder);
    return runOrQueueOp({ type: 'practice_upsert', userId: user.id, slug: practice.id, row }, user);
  }

  async function syncPracticeDelete(user, slug) {
    return runOrQueueOp({ type: 'practice_delete', userId: user.id, slug }, user);
  }

  async function syncEntry(user, dateKey, entry) {
    return runOrQueueOp({ type: 'entry', userId: user.id, dateKey, entry }, user);
  }

  async function syncBulkEntries(user, entriesMap) {
    const sb = initClient();
    saveCloudCache(user.id, user);
    if (!sb) return false;
    const rows = Object.keys(entriesMap)
      .map((dk) => {
        const e = entriesMap[dk];
        const completed = Array.isArray(e?.completed) ? e.completed : [];
        const note = typeof e?.note === 'string' ? e.note : '';
        if (completed.length === 0 && !note.trim()) return null;
        return {
          user_id: user.id,
          entry_date: dk,
          completed_slugs: completed,
          note
        };
      })
      .filter(Boolean);

    if (!rows.length) return true;
    setSyncStatus('syncing', 'Enviando registros...');
    try {
      const { error } = await sb
        .from('daily_entries')
        .upsert(rows, { onConflict: 'user_id,entry_date' });
      if (error) throw error;
      setSyncStatus('synced', 'Salvo na nuvem');
      return true;
    } catch (err) {
      console.warn('Erro no envio em lote:', err);
      rows.forEach((r) => {
        enqueuePendingOp({
          type: 'entry',
          userId: user.id,
          dateKey: r.entry_date,
          entry: { completed: r.completed_slugs, note: r.note }
        });
      });
      setSyncStatus('offline', 'Offline · salvo na fila local');
      return false;
    }
  }

  window.DucInAltum = window.DucInAltum || {};
  window.DucInAltum.Cloud = {
    SUPABASE_URL,
    isAvailable,
    onSyncStatusChange,
    getSession,
    onAuthStateChange,
    signUp,
    signIn,
    signOut,
    sendPasswordReset,
    loadUserCloudData,
    flushPendingQueue,
    syncProfile,
    syncPracticeUpsert,
    syncPracticeDelete,
    syncEntry,
    syncBulkEntries
  };
})();
