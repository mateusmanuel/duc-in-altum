/* ==========================================================================
   Duc in Altum — Armazenamento, Perfis de Usuário e Cálculos
   ========================================================================== */

(function () {
  'use strict';

  const STORAGE_KEY = 'duc_in_altum_state_v1';

  const DEFAULT_PRACTICES = [
    {
      id: 'leitura',
      name: 'Leitura Espiritual',
      shortName: 'Leitura',
      description: 'Leitura meditada de um bom livro espiritual ou Sagrada Escritura',
      color: '#C59B38',
      icon: 'book'
    },
    {
      id: 'oracao_manha',
      name: 'Oração Mental (Manhã)',
      shortName: 'Oração Manhã',
      description: 'Encontro silencioso de oração ao começar o dia',
      color: '#3B6EA5',
      icon: 'sun'
    },
    {
      id: 'oracao_noite',
      name: 'Oração Mental (Tarde/Noite)',
      shortName: 'Oração Tarde/Noite',
      description: 'Recolhimento e diálogo com Deus na segunda metade do dia',
      color: '#745C97',
      icon: 'moon'
    }
  ];

  const SPIRITUAL_QUOTES = [
    '“Duc in altum — Avança para águas mais profundas.” (Lc 5,4)',
    '“Nunc coepi! — Agora começo! Cada dia é uma nova oportunidade.”',
    '“A fidelidade nas pequenas coisas conduz às grandes graças.”',
    '“A oração é o respiro da alma em meio ao ritmo do dia.”',
    '“Pouco a pouco, com constância serena, o coração se transforma.”'
  ];

  const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const WEEKDAY_LONG = [
    'Domingo',
    'Segunda-feira',
    'Terça-feira',
    'Quarta-feira',
    'Quinta-feira',
    'Sexta-feira',
    'Sábado'
  ];
  const MONTH_NAMES = [
    'Janeiro',
    'Fevereiro',
    'Março',
    'Abril',
    'Maio',
    'Junho',
    'Julho',
    'Agosto',
    'Setembro',
    'Outubro',
    'Novembro',
    'Dezembro'
  ];
  const MONTH_SHORT = [
    'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun',
    'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'
  ];

  /* ---------------------- Utilitários de Data ---------------------- */

  function toDateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function parseDateKey(key) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0, 0);
  }

  function todayKey() {
    return toDateKey(new Date());
  }

  function addDays(dateKey, delta) {
    const d = parseDateKey(dateKey);
    d.setDate(d.getDate() + delta);
    return toDateKey(d);
  }

  function getWeekStart(dateKey, weekStartsOnMonday) {
    const d = parseDateKey(dateKey);
    const dow = d.getDay(); // 0=Dom..6=Sab
    const offset = weekStartsOnMonday ? (dow === 0 ? -6 : 1 - dow) : -dow;
    d.setDate(d.getDate() + offset);
    return toDateKey(d);
  }

  function getWeekDays(weekStartKey) {
    const days = [];
    for (let i = 0; i < 7; i++) {
      days.push(addDays(weekStartKey, i));
    }
    return days;
  }

  function getDaysInMonth(year, monthIndex) {
    return new Date(year, monthIndex + 1, 0).getDate();
  }

  function formatDateHuman(dateKey) {
    const d = parseDateKey(dateKey);
    return `${WEEKDAY_LONG[d.getDay()]}, ${d.getDate()} de ${MONTH_NAMES[d.getMonth()]}`;
  }

  function formatShortDate(dateKey) {
    const d = parseDateKey(dateKey);
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  function formatWeekRange(weekStartKey) {
    const start = parseDateKey(weekStartKey);
    const end = parseDateKey(addDays(weekStartKey, 6));
    const sDay = String(start.getDate()).padStart(2, '0');
    const eDay = String(end.getDate()).padStart(2, '0');
    if (start.getMonth() === end.getMonth()) {
      return `${sDay} a ${eDay} de ${MONTH_SHORT[start.getMonth()]} ${start.getFullYear()}`;
    }
    return `${sDay} ${MONTH_SHORT[start.getMonth()]} – ${eDay} ${MONTH_SHORT[end.getMonth()]} ${end.getFullYear()}`;
  }

  function formatMonthLabel(year, monthIndex) {
    return `${MONTH_NAMES[monthIndex]} de ${year}`;
  }

  function getInitials(name) {
    const clean = (name || '').trim();
    if (!clean) return 'DA';
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function generateId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  /* ---------------------- Estado e Persistência ---------------------- */

  function cloneDefaults() {
    return DEFAULT_PRACTICES.map((p) => ({ ...p }));
  }

  function createEmptyState() {
    return {
      version: 1,
      theme: 'light',
      activeUserId: null,
      users: []
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createEmptyState();
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.users)) return createEmptyState();
      return parsed;
    } catch (err) {
      console.warn('Falha ao ler dados salvos:', err);
      return createEmptyState();
    }
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.error('Falha ao salvar dados:', err);
    }
  }

  function createUser(state, name) {
    const trimmed = (name || '').trim();
    const user = {
      id: generateId('usr'),
      name: trimmed || 'Peregrino',
      createdAt: new Date().toISOString(),
      weekStartsOnMonday: true,
      practices: cloneDefaults(),
      entries: {} // { 'YYYY-MM-DD': { completed: ['leitura', ...], note: '' } }
    };
    state.users.push(user);
    state.activeUserId = user.id;
    saveState(state);
    return user;
  }

  function getActiveUser(state) {
    if (!state.users.length) return null;
    const found = state.users.find((u) => u.id === state.activeUserId);
    if (found) return found;
    state.activeUserId = state.users[0].id;
    saveState(state);
    return state.users[0];
  }

  function getEntry(user, dateKey) {
    const entry = user.entries[dateKey];
    if (!entry) return { completed: [], note: '' };
    const validIds = new Set(user.practices.map((p) => p.id));
    return {
      completed: Array.isArray(entry.completed)
        ? entry.completed.filter((id) => validIds.has(id))
        : [],
      note: typeof entry.note === 'string' ? entry.note : ''
    };
  }

  function togglePractice(state, user, dateKey, practiceId) {
    const current = getEntry(user, dateKey);
    const set = new Set(current.completed);
    if (set.has(practiceId)) {
      set.delete(practiceId);
    } else {
      set.add(practiceId);
    }
    const nextCompleted = Array.from(set);
    if (nextCompleted.length === 0 && !current.note.trim()) {
      delete user.entries[dateKey];
    } else {
      user.entries[dateKey] = {
        completed: nextCompleted,
        note: current.note
      };
    }
    saveState(state);
    return nextCompleted;
  }

  function saveNote(state, user, dateKey, noteText) {
    const current = getEntry(user, dateKey);
    if (current.completed.length === 0 && !noteText.trim()) {
      delete user.entries[dateKey];
    } else {
      user.entries[dateKey] = {
        completed: current.completed,
        note: noteText
      };
    }
    saveState(state);
  }

  /* ---------------------- Motor de Pontuação (0 a 10, Ceil) ---------------------- */

  /**
   * Converte total de estrelas em nota proporcional de 0 a 10,
   * sempre arredondando para o inteiro acima (teto em 10).
   * Ex.: com 3 práticas na semana (máx. 21 estrelas):
   *   raw = (stars / 21) * 10 = stars / 2.1
   *   score = stars === 0 ? 0 : Math.min(10, Math.ceil(raw - 1e-9))
   */
  function computeProportionalScore(stars, maxStars) {
    if (!maxStars || stars <= 0) {
      return { stars: 0, maxStars: maxStars || 0, raw: 0, score: 0, divisor: maxStars ? maxStars / 10 : 0 };
    }
    const raw = (stars / maxStars) * 10;
    const score = Math.min(10, Math.ceil(raw - 1e-9));
    return {
      stars,
      maxStars,
      raw,
      score,
      divisor: maxStars / 10
    };
  }

  function getDayStars(user, dateKey) {
    return getEntry(user, dateKey).completed.length;
  }

  function calcWeekStats(user, weekStartKey) {
    const days = getWeekDays(weekStartKey);
    const practiceCounts = {};
    user.practices.forEach((p) => {
      practiceCounts[p.id] = 0;
    });

    let totalStars = 0;
    const daySummaries = days.map((dk) => {
      const entry = getEntry(user, dk);
      const stars = entry.completed.length;
      totalStars += stars;
      entry.completed.forEach((pid) => {
        if (practiceCounts[pid] !== undefined) {
          practiceCounts[pid] += 1;
        }
      });
      return { dateKey: dk, stars, completed: entry.completed, note: entry.note };
    });

    const maxStars = 7 * user.practices.length;
    const scoreInfo = computeProportionalScore(totalStars, maxStars);

    return {
      weekStartKey,
      days: daySummaries,
      practiceCounts,
      ...scoreInfo
    };
  }

  function calcMonthStats(user, year, monthIndex) {
    const daysCount = getDaysInMonth(year, monthIndex);
    const practiceCounts = {};
    user.practices.forEach((p) => {
      practiceCounts[p.id] = 0;
    });

    let totalStars = 0;
    let activeDays = 0;
    let perfectDays = 0;
    const daySummaries = [];

    const now = new Date();
    const isCurrentMonth = now.getFullYear() === year && now.getMonth() === monthIndex;
    const elapsedDays = isCurrentMonth ? now.getDate() : daysCount;
    let starsUntilToday = 0;

    for (let day = 1; day <= daysCount; day++) {
      const dk = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const entry = getEntry(user, dk);
      const stars = entry.completed.length;
      totalStars += stars;
      if (day <= elapsedDays) starsUntilToday += stars;
      if (stars > 0) activeDays++;
      if (user.practices.length > 0 && stars === user.practices.length) perfectDays++;
      entry.completed.forEach((pid) => {
        if (practiceCounts[pid] !== undefined) {
          practiceCounts[pid] += 1;
        }
      });
      daySummaries.push({ day, dateKey: dk, stars, completed: entry.completed });
    }

    const maxStars = daysCount * user.practices.length;
    const scoreInfo = computeProportionalScore(totalStars, maxStars);
    const paceInfo = isCurrentMonth
      ? computeProportionalScore(starsUntilToday, elapsedDays * user.practices.length)
      : null;

    return {
      year,
      monthIndex,
      daysCount,
      activeDays,
      perfectDays,
      days: daySummaries,
      practiceCounts,
      isCurrentMonth,
      elapsedDays,
      pace: paceInfo,
      ...scoreInfo
    };
  }

  /**
   * Calcula a sequência atual (streak) de dias seguidos cumprindo uma prática,
   * considerando até hoje (ou ontem, caso hoje ainda não tenha sido marcado).
   */
  function calcPracticeStreak(user, practiceId) {
    const today = todayKey();
    let cursor = today;
    const doneToday = getEntry(user, today).completed.includes(practiceId);
    if (!doneToday) {
      cursor = addDays(today, -1);
    }
    let streak = 0;
    while (streak < 1000) {
      if (getEntry(user, cursor).completed.includes(practiceId)) {
        streak++;
        cursor = addDays(cursor, -1);
      } else {
        break;
      }
    }
    return streak;
  }

  /**
   * Série das últimas N semanas (incluindo a semana atual) para os gráficos.
   */
  function getWeeklySeries(user, numWeeks) {
    const currentWeekStart = getWeekStart(todayKey(), user.weekStartsOnMonday !== false);
    const series = [];
    for (let i = numWeeks - 1; i >= 0; i--) {
      const ws = addDays(currentWeekStart, -7 * i);
      const stats = calcWeekStats(user, ws);
      const startObj = parseDateKey(ws);
      const label = `${String(startObj.getDate()).padStart(2, '0')}/${String(startObj.getMonth() + 1).padStart(2, '0')}`;
      const practicesPct = {};
      user.practices.forEach((p) => {
        practicesPct[p.id] = Math.round(((stats.practiceCounts[p.id] || 0) / 7) * 100);
      });
      series.push({
        key: ws,
        label,
        fullLabel: formatWeekRange(ws),
        score: stats.score,
        raw: stats.raw,
        stars: stats.stars,
        maxStars: stats.maxStars,
        practiceCounts: stats.practiceCounts,
        practicesPct,
        denomDays: 7
      });
    }
    return series;
  }

  /**
   * Série dos últimos N meses (incluindo o mês atual) para os gráficos.
   */
  function getMonthlySeries(user, numMonths) {
    const now = new Date();
    const series = [];
    for (let i = numMonths - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1, 12, 0, 0);
      const y = d.getFullYear();
      const m = d.getMonth();
      const stats = calcMonthStats(user, y, m);
      const practicesPct = {};
      user.practices.forEach((p) => {
        practicesPct[p.id] = Math.round(((stats.practiceCounts[p.id] || 0) / stats.daysCount) * 100);
      });
      series.push({
        key: `${y}-${String(m + 1).padStart(2, '0')}`,
        label: `${MONTH_SHORT[m]}/${String(y).slice(-2)}`,
        fullLabel: formatMonthLabel(y, m),
        score: stats.score,
        raw: stats.raw,
        stars: stats.stars,
        maxStars: stats.maxStars,
        practiceCounts: stats.practiceCounts,
        practicesPct,
        denomDays: stats.daysCount
      });
    }
    return series;
  }

  /**
   * Gera 45 dias de dados de exemplo realistas para o usuário testar os gráficos
   * (apenas quando solicitado explicitamente pelo usuário).
   */
  function seedDemoData(state, user) {
    const today = todayKey();
    const ids = user.practices.map((p) => p.id);
    for (let offset = 45; offset >= 1; offset--) {
      const dk = addDays(today, -offset);
      // Evolução gradual positiva ao longo das semanas
      const progressFactor = (46 - offset) / 45; // 0.02 .. 1.0
      const completed = [];
      ids.forEach((pid, idx) => {
        const baseChance = idx === 0 ? 0.52 : idx === 1 ? 0.58 : 0.42;
        const chance = Math.min(0.92, baseChance + progressFactor * 0.34);
        // Pseudo-aleatório determinístico suave por dia + prática
        const hash = Math.sin(offset * 12.9898 + (idx + 1) * 78.233) * 43758.5453;
        const rand = hash - Math.floor(hash);
        if (rand < chance) {
          completed.push(pid);
        }
      });
      if (completed.length > 0) {
        user.entries[dk] = {
          completed,
          note: offset === 1 ? 'Dia sereno, boa meditação pela manhã.' : ''
        };
      }
    }
    saveState(state);
  }

  window.DucInAltum = window.DucInAltum || {};
  window.DucInAltum.Storage = {
    DEFAULT_PRACTICES,
    SPIRITUAL_QUOTES,
    WEEKDAY_SHORT,
    WEEKDAY_LONG,
    MONTH_NAMES,
    MONTH_SHORT,
    toDateKey,
    parseDateKey,
    todayKey,
    addDays,
    getWeekStart,
    getWeekDays,
    getDaysInMonth,
    formatDateHuman,
    formatShortDate,
    formatWeekRange,
    formatMonthLabel,
    getInitials,
    generateId,
    loadState,
    saveState,
    createUser,
    getActiveUser,
    getEntry,
    togglePractice,
    saveNote,
    computeProportionalScore,
    getDayStars,
    calcWeekStats,
    calcMonthStats,
    calcPracticeStreak,
    getWeeklySeries,
    getMonthlySeries,
    seedDemoData
  };
})();
