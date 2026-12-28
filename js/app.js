/* ==========================================================================
   Duc in Altum — Controlador Principal (Nuvem Supabase + Cache Offline)
   ========================================================================== */

(function () {
  'use strict';

  const S = window.DucInAltum.Storage;
  const C = window.DucInAltum.Charts;
  const Cloud = window.DucInAltum.Cloud;

  const RING_CIRCUMFERENCE = 2 * Math.PI * 50; // r = 50 -> 314.159

  const ui = {
    state: null,
    cloudUser: null, // Preenchido quando autenticado no Supabase
    authMode: 'signup', // 'signup' | 'signin'
    currentView: 'today',
    selectedDate: S.todayKey(),
    selectedWeekStart: null,
    selectedMonth: {
      year: new Date().getFullYear(),
      month: new Date().getMonth()
    },
    evolutionRange: 'weekly', // 'weekly' | 'monthly'
    visiblePracticeIds: new Set(),
    noteTimer: null,
    toastTimer: null,
    loadingCloudId: null
  };

  /* ---------------------- Helpers de Usuário & Persistência ---------------------- */

  function getCurrentUser() {
    return ui.cloudUser || S.getActiveUser(ui.state);
  }

  function mutateTogglePractice(user, dateKey, practiceId) {
    const current = S.getEntry(user, dateKey);
    const set = new Set(current.completed);
    if (set.has(practiceId)) set.delete(practiceId);
    else set.add(practiceId);
    const nextCompleted = Array.from(set);

    if (nextCompleted.length === 0 && !current.note.trim()) {
      delete user.entries[dateKey];
    } else {
      user.entries[dateKey] = { completed: nextCompleted, note: current.note };
    }

    if (user.isCloud) {
      Cloud.syncEntry(user, dateKey, { completed: nextCompleted, note: current.note });
    } else {
      S.saveState(ui.state);
    }
  }

  function mutateSaveNote(user, dateKey, noteText) {
    const current = S.getEntry(user, dateKey);
    if (current.completed.length === 0 && !noteText.trim()) {
      delete user.entries[dateKey];
    } else {
      user.entries[dateKey] = { completed: current.completed, note: noteText };
    }

    if (user.isCloud) {
      Cloud.syncEntry(user, dateKey, { completed: current.completed, note: noteText });
    } else {
      S.saveState(ui.state);
    }
  }

  function translateAuthError(err) {
    const msg = String(err?.message || err || '').toLowerCase();
    if (msg.includes('invalid login credentials')) return 'E-mail ou senha incorretos.';
    if (msg.includes('user already registered')) return 'Este e-mail já está cadastrado. Use a aba "Já tenho conta".';
    if (msg.includes('email not confirmed')) return 'Seu e-mail ainda não foi confirmado. Verifique sua caixa de entrada (e spam).';
    if (msg.includes('at least 6 characters')) return 'A senha precisa ter pelo menos 6 caracteres.';
    if (msg.includes('rate limit') || msg.includes('too many requests')) return 'Muitas tentativas seguidas. Aguarde um instante e tente novamente.';
    if (msg.includes('failed to fetch') || msg.includes('network')) return 'Sem conexão com a internet. Verifique sua rede ou continue no modo local.';
    return err?.message || 'Não foi possível concluir a autenticação.';
  }

  /* ---------------------- Ícones SVG ---------------------- */

  function getPracticeIconSvg(iconName) {
    switch (iconName) {
      case 'book':
        return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>`;
      case 'sun':
        return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v4"/><path d="m4.93 10.93 1.41 1.41"/><path d="M2 18h2"/><path d="M20 18h2"/><path d="m19.07 10.93-1.41 1.41"/><path d="M22 22H2"/><path d="M16 18a4 4 0 0 0-8 0"/></svg>`;
      case 'moon':
        return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
      default:
        return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
    }
  }

  function getStarSvg(lit) {
    return `<svg class="star-icon ${lit ? 'lit' : ''}" viewBox="0 0 24 24" fill="${lit ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
  }

  function getCheckSvg() {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatDecimal(num, decimals) {
    return Number(num).toFixed(decimals).replace('.', ',');
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('visible');
    clearTimeout(ui.toastTimer);
    ui.toastTimer = setTimeout(() => el.classList.remove('visible'), 2800);
  }

  /* ---------------------- Tema, Status Nuvem & Cabeçalho ---------------------- */

  function applyTheme(theme) {
    const isDark = theme === 'dark';
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    document.getElementById('themeIconSun').style.display = isDark ? 'none' : 'block';
    document.getElementById('themeIconMoon').style.display = isDark ? 'block' : 'none';
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', isDark ? '#0D1424' : '#1B2A4A');
  }

  function updateSyncPill(status) {
    const btn = document.getElementById('syncStatusBtn');
    const txt = document.getElementById('syncStatusText');
    if (!btn || !txt) return;
    btn.classList.remove('synced', 'syncing', 'offline', 'error');
    if (ui.cloudUser) {
      btn.classList.add(status.state);
      txt.textContent = status.message || 'Salvo na nuvem';
      btn.title = `${status.message} — clique para sincronizar agora`;
    } else {
      txt.textContent = 'Conectar nuvem';
      btn.title = 'Salve seus dados na nuvem para nunca perder seu progresso';
    }
  }

  function getTimeGreeting() {
    const h = new Date().getHours();
    if (h < 12) return 'Bom dia';
    if (h < 18) return 'Boa tarde';
    return 'Boa noite';
  }

  function syncVisiblePracticeIds(user) {
    const validIds = new Set(user.practices.map((p) => p.id));
    Array.from(ui.visiblePracticeIds).forEach((id) => {
      if (!validIds.has(id)) ui.visiblePracticeIds.delete(id);
    });
    if (ui.visiblePracticeIds.size === 0) {
      user.practices.forEach((p) => ui.visiblePracticeIds.add(p.id));
    }
  }

  function updateHeader(user) {
    document.getElementById('headerUserName').textContent = user.name;
    document.getElementById('headerAvatar').textContent = S.getInitials(user.name);
  }

  /* ---------------------- Sessão Nuvem (Supabase) ---------------------- */

  async function activateCloudSession(authUser, silent) {
    if (!authUser) return;
    if (ui.loadingCloudId === authUser.id) return;
    ui.loadingCloudId = authUser.id;
    try {
      const localFallback = S.getActiveUser(ui.state);
      const { user, migratedCount, fromCache } = await Cloud.loadUserCloudData(authUser, localFallback);
      ui.cloudUser = user;
      ui.selectedWeekStart = S.getWeekStart(ui.selectedDate, user.weekStartsOnMonday !== false);
      ui.visiblePracticeIds = new Set(user.practices.map((p) => p.id));
      if (user.theme) {
        ui.state.theme = user.theme;
        S.saveState(ui.state);
        applyTheme(user.theme);
      }
      closeAuthModal();
      renderCurrentView();
      if (document.getElementById('profileModal').classList.contains('open')) {
        renderProfileModal();
      }
      if (!silent) {
        if (migratedCount > 0) {
          showToast(`Conta conectada! ${migratedCount} dia(s) locais foram enviados para a nuvem.`);
        } else if (fromCache) {
          showToast('Offline: exibindo sua cópia local sincronizada.');
        } else {
          showToast(`Conectado na nuvem como ${user.name}!`);
        }
      }
    } catch (err) {
      console.error('Erro ao ativar sessão na nuvem:', err);
      showToast('Não foi possível sincronizar com a nuvem agora.');
    } finally {
      ui.loadingCloudId = null;
    }
  }

  async function refreshCloudData(showFeedback) {
    if (!ui.cloudUser) {
      openAuthModal('signin');
      return;
    }
    const session = await Cloud.getSession();
    if (!session || !session.user) {
      ui.cloudUser = null;
      updateSyncPill({ state: 'local', message: 'Modo local' });
      openAuthModal('signin');
      return;
    }
    await activateCloudSession(session.user, !showFeedback);
    if (showFeedback) showToast('Dados sincronizados com a nuvem!');
  }

  /* ---------------------- Navegação de Abas ---------------------- */

  function switchView(viewName) {
    ui.currentView = viewName;
    document.querySelectorAll('.view').forEach((v) => {
      v.classList.toggle('active', v.id === `view-${viewName}`);
    });
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === viewName);
    });
    renderCurrentView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderCurrentView() {
    const user = getCurrentUser();
    if (!user) return;
    updateHeader(user);
    syncVisiblePracticeIds(user);

    if (ui.currentView === 'today') renderTodayView(user);
    else if (ui.currentView === 'week') renderWeekView(user);
    else if (ui.currentView === 'month') renderMonthView(user);
    else if (ui.currentView === 'evolution') renderEvolutionView(user);
  }

  function setRingProgress(ringEl, score) {
    const pct = Math.max(0, Math.min(10, score)) / 10;
    const offset = RING_CIRCUMFERENCE * (1 - pct);
    ringEl.style.strokeDasharray = RING_CIRCUMFERENCE.toFixed(2);
    ringEl.style.strokeDashoffset = offset.toFixed(2);
  }

  function renderPracticeBars(container, user, practiceCounts, totalDays) {
    container.innerHTML = user.practices
      .map((p) => {
        const count = practiceCounts[p.id] || 0;
        const pct = totalDays > 0 ? Math.round((count / totalDays) * 100) : 0;
        return `
          <div class="pbar-row">
            <div class="pbar-top">
              <span class="pbar-name">
                <span class="pbar-dot" style="background:${p.color}"></span>
                ${escapeHtml(p.name)}
              </span>
              <span class="pbar-val">${count}/${totalDays} dias (${pct}%)</span>
            </div>
            <div class="pbar-track">
              <div class="pbar-fill" style="width:${pct}%;background:${p.color}"></div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  /* ---------------------- VISÃO 1: HOJE ---------------------- */

  function getEncouragement(stars, maxStars) {
    if (maxStars === 0) return 'Adicione suas práticas no perfil.';
    if (stars === 0) return 'Nunc coepi — cada dia é um novo começo.';
    if (stars === maxStars) return 'Dia pleno! Duc in altum.';
    if (stars / maxStars >= 0.6) return 'Muito bem! Continue firme até o fim do dia.';
    return 'Primeiro passo dado com fidelidade.';
  }

  function renderTodayView(user) {
    const today = S.todayKey();
    const sel = ui.selectedDate;
    const isToday = sel === today;

    const dayObj = S.parseDateKey(today);
    const quoteIdx = (dayObj.getFullYear() + dayObj.getMonth() * 31 + dayObj.getDate()) % S.SPIRITUAL_QUOTES.length;
    document.getElementById('greetingDateEyebrow').textContent = S.formatDateHuman(today);
    document.getElementById('greetingHeading').textContent = `${getTimeGreeting()}, ${user.name}`;
    document.getElementById('greetingQuote').textContent = S.SPIRITUAL_QUOTES[quoteIdx];

    document.getElementById('selectedDateLabel').textContent = isToday
      ? `Hoje · ${S.formatShortDate(sel)}`
      : S.formatDateHuman(sel);
    document.getElementById('hiddenDatePicker').value = sel;
    document.getElementById('jumpTodayBtn').style.display = isToday ? 'none' : 'inline-flex';

    const ws = S.getWeekStart(sel, user.weekStartsOnMonday !== false);
    const weekDays = S.getWeekDays(ws);
    const stripEl = document.getElementById('todayWeekStrip');
    stripEl.innerHTML = weekDays
      .map((dk) => {
        const d = S.parseDateKey(dk);
        const stars = S.getDayStars(user, dk);
        const dots = user.practices
          .map((_, idx) => `<span class="day-chip-dot ${idx < stars ? 'filled' : ''}"></span>`)
          .join('');
        const cls = [
          'day-chip',
          dk === sel ? 'selected' : '',
          dk === today ? 'is-today' : '',
          dk > today ? 'is-future' : ''
        ]
          .filter(Boolean)
          .join(' ');
        return `
          <button type="button" class="${cls}" data-date="${dk}" role="tab" aria-selected="${dk === sel}">
            <span class="day-chip-dow">${S.WEEKDAY_SHORT[d.getDay()]}</span>
            <span class="day-chip-num">${d.getDate()}</span>
            <span class="day-chip-dots">${dots}</span>
          </button>
        `;
      })
      .join('');

    stripEl.querySelectorAll('.day-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.selectedDate = btn.dataset.date;
        renderTodayView(user);
      });
    });

    const entry = S.getEntry(user, sel);
    const maxDaily = user.practices.length;
    const stars = entry.completed.length;

    const starsRow = document.getElementById('dailyStarsRow');
    starsRow.innerHTML = Array.from({ length: maxDaily }, (_, i) => getStarSvg(i < stars)).join('');
    document.getElementById('dailyStarsCount').textContent = `${stars} de ${maxDaily} ${maxDaily === 1 ? 'estrela' : 'estrelas'}`;
    document.getElementById('dailyStarsMessage').textContent = getEncouragement(stars, maxDaily);

    const listEl = document.getElementById('dailyPracticeList');
    listEl.innerHTML = user.practices
      .map((p) => {
        const checked = entry.completed.includes(p.id);
        return `
          <button type="button" class="practice-item ${checked ? 'checked' : ''}" data-practice="${p.id}"
                  style="--practice-color:${p.color}" aria-pressed="${checked}">
            <span class="practice-check">${getCheckSvg()}</span>
            <span class="practice-icon-badge">${getPracticeIconSvg(p.icon)}</span>
            <span class="practice-info">
              <span class="practice-name">${escapeHtml(p.name)}</span>
              ${p.description ? `<span class="practice-desc">${escapeHtml(p.description)}</span>` : ''}
            </span>
            <span class="practice-star-badge">${checked ? '+1 ★' : '0 ★'}</span>
          </button>
        `;
      })
      .join('');

    listEl.querySelectorAll('.practice-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        mutateTogglePractice(user, sel, btn.dataset.practice);
        renderTodayView(user);
      });
    });

    const noteEl = document.getElementById('dailyNoteInput');
    if (document.activeElement !== noteEl) {
      noteEl.value = entry.note || '';
    }

    const weekStats = S.calcWeekStats(user, ws);
    document.getElementById('todayWeekRangeLabel').textContent = S.formatWeekRange(ws);
    document.getElementById('todayWeekScore').textContent = weekStats.score;
    setRingProgress(document.getElementById('todayWeekRing'), weekStats.score);
    document.getElementById('todayWeekFormula').textContent = `${weekStats.stars} / ${weekStats.maxStars} ★`;
    document.getElementById('todayWeekCalcText').innerHTML =
      weekStats.stars > 0
        ? `Cálculo: <strong>${weekStats.stars} ÷ ${formatDecimal(weekStats.divisor, 1)} = ${formatDecimal(weekStats.raw, 2)}</strong> → <strong>${weekStats.score}/10</strong>`
        : `Divisor semanal: <strong>${formatDecimal(weekStats.divisor, 1)}</strong> estrelas por ponto (máx. ${weekStats.maxStars} ★).`;
    renderPracticeBars(document.getElementById('todayWeekPracticeBars'), user, weekStats.practiceCounts, 7);

    const selObj = S.parseDateKey(sel);
    const monthStats = S.calcMonthStats(user, selObj.getFullYear(), selObj.getMonth());
    document.getElementById('todayMonthLabel').textContent = S.formatMonthLabel(monthStats.year, monthStats.monthIndex);
    document.getElementById('todayMonthScore').textContent = monthStats.score;
    setRingProgress(document.getElementById('todayMonthRing'), monthStats.score);
    document.getElementById('todayMonthFormula').textContent = `${monthStats.stars} / ${monthStats.maxStars} ★`;
    document.getElementById('todayMonthCalcText').innerHTML =
      monthStats.stars > 0
        ? `<strong>${monthStats.stars} ÷ ${formatDecimal(monthStats.divisor, 1)} = ${formatDecimal(monthStats.raw, 2)}</strong> → nota <strong>${monthStats.score}/10</strong>`
        : `${monthStats.daysCount} dias no mês (máx. ${monthStats.maxStars} ★).`;

    const paceWrap = document.getElementById('todayMonthPaceBadge');
    if (monthStats.pace && monthStats.elapsedDays < monthStats.daysCount) {
      paceWrap.innerHTML = `<span class="pace-badge">Ritmo até o dia ${monthStats.elapsedDays}: ${monthStats.pace.score}/10</span>`;
    } else {
      paceWrap.innerHTML = '';
    }
  }

  /* ---------------------- VISÃO 2: SEMANA ---------------------- */

  function renderWeekView(user) {
    if (!ui.selectedWeekStart) {
      ui.selectedWeekStart = S.getWeekStart(S.todayKey(), user.weekStartsOnMonday !== false);
    }
    const ws = ui.selectedWeekStart;
    const stats = S.calcWeekStats(user, ws);
    const today = S.todayKey();

    document.getElementById('weekViewRangeLabel').textContent = S.formatWeekRange(ws);
    document.getElementById('weekViewScore').textContent = stats.score;
    setRingProgress(document.getElementById('weekViewRing'), stats.score);
    document.getElementById('weekViewStarsBadge').textContent = `${stats.stars} / ${stats.maxStars} ★`;
    document.getElementById('weekViewMathExplain').innerHTML =
      stats.stars > 0
        ? `<strong>${stats.stars}</strong> estrelas ÷ <strong>${formatDecimal(stats.divisor, 1)}</strong> = <strong>${formatDecimal(stats.raw, 2)}</strong> → arredondado para cima: <strong>${stats.score}/10</strong>`
        : `Nenhuma estrela registrada nesta semana ainda (máx. ${stats.maxStars} ★).`;

    const perfectCount = stats.days.filter((d) => user.practices.length > 0 && d.stars === user.practices.length).length;
    document.getElementById('weekViewPerfectDays').innerHTML =
      `Dias plenos (${user.practices.length}★): <strong>${perfectCount} de 7</strong>`;

    renderPracticeBars(document.getElementById('weekViewPracticeBars'), user, stats.practiceCounts, 7);

    const table = document.getElementById('weekMatrixTable');
    const headCols = user.practices
      .map((p) => `<th title="${escapeHtml(p.name)}">${escapeHtml(p.shortName || p.name)}</th>`)
      .join('');

    const bodyRows = stats.days
      .map((dayInfo) => {
        const dObj = S.parseDateKey(dayInfo.dateKey);
        const isToday = dayInfo.dateKey === today;
        const toggles = user.practices
          .map((p) => {
            const done = dayInfo.completed.includes(p.id);
            return `
              <td>
                <button type="button" class="matrix-toggle ${done ? 'done' : ''}"
                        data-date="${dayInfo.dateKey}" data-practice="${p.id}"
                        style="--practice-color:${p.color}"
                        aria-label="${escapeHtml(p.name)} em ${S.formatShortDate(dayInfo.dateKey)}"
                        aria-pressed="${done}">
                  ${getCheckSvg()}
                </button>
              </td>
            `;
          })
          .join('');

        const starStr = Array.from({ length: user.practices.length }, (_, i) =>
          i < dayInfo.stars ? '★' : '<span class="empty">★</span>'
        ).join('');

        return `
          <tr>
            <td class="matrix-day-cell" data-open-date="${dayInfo.dateKey}" title="Abrir dia">
              ${S.WEEKDAY_SHORT[dObj.getDay()]}${isToday ? ' · Hoje' : ''}
              <span class="matrix-day-sub">${S.formatShortDate(dayInfo.dateKey)}</span>
            </td>
            ${toggles}
            <td><span class="mini-stars">${starStr}</span></td>
          </tr>
        `;
      })
      .join('');

    table.innerHTML = `
      <thead>
        <tr>
          <th>Dia</th>
          ${headCols}
          <th>Estrelas</th>
        </tr>
      </thead>
      <tbody>${bodyRows}</tbody>
    `;

    table.querySelectorAll('.matrix-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        mutateTogglePractice(user, btn.dataset.date, btn.dataset.practice);
        renderWeekView(user);
      });
    });

    table.querySelectorAll('[data-open-date]').forEach((cell) => {
      cell.addEventListener('click', () => {
        ui.selectedDate = cell.dataset.openDate;
        switchView('today');
      });
    });
  }

  /* ---------------------- VISÃO 3: MÊS ---------------------- */

  function renderMonthView(user) {
    const { year, month } = ui.selectedMonth;
    const stats = S.calcMonthStats(user, year, month);
    const today = S.todayKey();
    const startsMonday = user.weekStartsOnMonday !== false;

    document.getElementById('monthViewLabel').textContent = S.formatMonthLabel(year, month);
    document.getElementById('monthViewSubtitle').textContent = `${stats.daysCount} dias · máximo de ${stats.maxStars} estrelas`;
    document.getElementById('monthViewScore').textContent = stats.score;
    setRingProgress(document.getElementById('monthViewRing'), stats.score);
    document.getElementById('monthViewStarsBadge').textContent = `${stats.stars} / ${stats.maxStars} ★`;
    document.getElementById('monthViewMathExplain').innerHTML =
      stats.stars > 0
        ? `<strong>${stats.stars}</strong> estrelas ÷ <strong>${formatDecimal(stats.divisor, 1)}</strong> = <strong>${formatDecimal(stats.raw, 2)}</strong> → nota <strong>${stats.score}/10</strong>`
        : `Nenhuma estrela registrada neste mês ainda.`;

    document.getElementById('monthViewStatsLine').innerHTML =
      `Dias com registro: <strong>${stats.activeDays}/${stats.daysCount}</strong> · Dias plenos: <strong>${stats.perfectDays}</strong>`;

    const paceEl = document.getElementById('monthViewPaceBadge');
    if (stats.pace && stats.elapsedDays < stats.daysCount) {
      paceEl.innerHTML = `<span class="pace-badge">Ritmo até hoje (dia ${stats.elapsedDays}): ${stats.pace.score}/10 (${stats.pace.stars}/${stats.pace.maxStars} ★)</span>`;
    } else {
      paceEl.innerHTML = '';
    }

    renderPracticeBars(document.getElementById('monthViewPracticeBars'), user, stats.practiceCounts, stats.daysCount);

    const weekdayOrder = startsMonday
      ? ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']
      : ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    document.getElementById('calendarWeekdays').innerHTML = weekdayOrder
      .map((w) => `<div class="calendar-weekday">${w}</div>`)
      .join('');

    const firstDayDow = new Date(year, month, 1).getDay();
    const leadingBlanks = startsMonday ? (firstDayDow === 0 ? 6 : firstDayDow - 1) : firstDayDow;

    let cellsHtml = '';
    for (let i = 0; i < leadingBlanks; i++) {
      cellsHtml += `<div class="cal-cell empty" aria-hidden="true"></div>`;
    }

    const maxDaily = Math.max(1, user.practices.length);
    stats.days.forEach((d) => {
      const ratio = d.stars / maxDaily;
      let level = 0;
      if (d.stars > 0) {
        if (ratio >= 0.99) level = 3;
        else if (ratio >= 0.5) level = 2;
        else level = 1;
      }
      const cls = ['cal-cell', level ? `level-${level}` : '', d.dateKey === today ? 'is-today' : '']
        .filter(Boolean)
        .join(' ');
      const starsText = d.stars > 0 ? '★'.repeat(Math.min(d.stars, 5)) : '·';
      cellsHtml += `
        <button type="button" class="${cls}" data-cal-date="${d.dateKey}" title="${S.formatDateHuman(d.dateKey)} — ${d.stars} estrelas">
          <span class="cal-day-num">${d.day}</span>
          <span class="cal-stars ${d.stars === 0 ? 'zero' : ''}">${starsText}</span>
        </button>
      `;
    });

    const gridEl = document.getElementById('monthCalendarGrid');
    gridEl.innerHTML = cellsHtml;
    gridEl.querySelectorAll('[data-cal-date]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.selectedDate = btn.dataset.calDate;
        switchView('today');
      });
    });
  }

  /* ---------------------- VISÃO 4: EVOLUÇÃO (GRÁFICOS) ---------------------- */

  function renderEvolutionView(user) {
    const isWeekly = ui.evolutionRange === 'weekly';
    const series = isWeekly ? S.getWeeklySeries(user, 8) : S.getMonthlySeries(user, 6);

    document.querySelectorAll('#view-evolution .seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.range === ui.evolutionRange);
    });

    document.getElementById('practicesChartSubtitle').textContent = isWeekly
      ? 'Percentual de cumprimento por semana — clique nas etiquetas para filtrar cada ponto'
      : 'Percentual de cumprimento por mês — clique nas etiquetas para filtrar cada ponto';
    document.getElementById('scoreChartTitle').textContent = isWeekly
      ? 'Evolução das Notas Semanais (0 a 10)'
      : 'Evolução das Notas Mensais (0 a 10)';

    const cardsEl = document.getElementById('evolutionPracticeCards');
    cardsEl.innerHTML = user.practices
      .map((p) => {
        const vals = series.map((item) => item.practicesPct[p.id] || 0);
        const latest = vals[vals.length - 1] || 0;
        const prev = vals.length >= 2 ? vals[vals.length - 2] : latest;
        const diff = latest - prev;
        const streak = S.calcPracticeStreak(user, p.id);
        const trendClass = diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat';
        const trendText = diff > 0 ? `+${diff}%` : diff < 0 ? `${diff}%` : 'estável';

        return `
          <div class="metric-card">
            <div class="metric-card-top">
              <span class="pbar-name">
                <span class="pbar-dot" style="background:${p.color}"></span>
                ${escapeHtml(p.shortName || p.name)}
              </span>
              <span class="trend-tag ${trendClass}">${trendText}</span>
            </div>
            <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:10px;">
              <div>
                <div class="metric-big">${latest}%</div>
                <div class="metric-sub">${isWeekly ? 'nesta semana' : 'neste mês'} · sequência: <strong>${streak}d</strong></div>
              </div>
              ${C.renderSparklineSvg(vals, p.color)}
            </div>
          </div>
        `;
      })
      .join('');

    const legendEl = document.getElementById('practicesChartLegend');
    legendEl.innerHTML = user.practices
      .map((p) => {
        const active = ui.visiblePracticeIds.has(p.id);
        return `
          <button type="button" class="legend-pill ${active ? '' : 'inactive'}" data-toggle-series="${p.id}">
            <span class="legend-pill-dot" style="background:${p.color}"></span>
            <span>${escapeHtml(p.name)}</span>
          </button>
        `;
      })
      .join('');

    legendEl.querySelectorAll('[data-toggle-series]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.toggleSeries;
        if (ui.visiblePracticeIds.has(id)) {
          if (ui.visiblePracticeIds.size > 1) {
            ui.visiblePracticeIds.delete(id);
          } else {
            showToast('Mantenha pelo menos um ponto visível no gráfico.');
            return;
          }
        } else {
          ui.visiblePracticeIds.add(id);
        }
        renderEvolutionView(user);
      });
    });

    C.renderPracticesEvolutionChart(
      document.getElementById('practicesEvolutionChart'),
      series,
      user.practices,
      ui.visiblePracticeIds
    );
    C.renderScoreChart(document.getElementById('scoreEvolutionChart'), series);
  }

  /* ---------------------- MODAL DE AUTENTICAÇÃO NA NUVEM ---------------------- */

  function setAuthAlert(type, message) {
    const el = document.getElementById('authAlert');
    if (!message) {
      el.className = 'auth-alert';
      el.textContent = '';
      return;
    }
    el.className = `auth-alert visible ${type}`;
    el.textContent = message;
  }

  function setAuthMode(mode) {
    ui.authMode = mode;
    const isSignup = mode === 'signup';
    document.querySelectorAll('.auth-tab').forEach((tab) => {
      const active = tab.dataset.authMode === mode;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    document.getElementById('authNameGroup').style.display = isSignup ? 'flex' : 'none';
    document.getElementById('authNameInput').required = isSignup;
    document.getElementById('authSubmitBtn').textContent = isSignup
      ? 'Criar conta segura na nuvem'
      : 'Entrar na minha conta';
    document.getElementById('forgotPasswordBtn').style.display = isSignup ? 'none' : 'inline-block';
    document.getElementById('authPasswordInput').autocomplete = isSignup ? 'new-password' : 'current-password';
    setAuthAlert('', '');
  }

  function openAuthModal(mode) {
    setAuthMode(mode || 'signup');
    const hasAnyUser = Boolean(getCurrentUser());
    document.getElementById('closeAuthModalBtn').style.display = hasAnyUser ? 'grid' : 'none';
    document.getElementById('localFallbackBox').style.display = 'none';
    document.getElementById('switchLocalModeBtn').style.display = hasAnyUser ? 'none' : 'inline-block';
    const localUser = S.getActiveUser(ui.state);
    if (localUser && !document.getElementById('authNameInput').value) {
      document.getElementById('authNameInput').value = localUser.name;
    }
    document.getElementById('authModal').classList.add('open');
    setTimeout(() => {
      const focusTarget = ui.authMode === 'signup' ? 'authNameInput' : 'authEmailInput';
      document.getElementById(focusTarget).focus();
    }, 60);
  }

  function closeAuthModal() {
    document.getElementById('authModal').classList.remove('open');
  }

  /* ---------------------- MODAL: PERFIL & CONFIGURAÇÕES ---------------------- */

  function openProfileModal() {
    renderProfileModal();
    document.getElementById('profileModal').classList.add('open');
  }

  function closeProfileModal() {
    document.getElementById('profileModal').classList.remove('open');
  }

  function renderProfileModal() {
    const user = getCurrentUser();
    if (!user) return;

    // Bloco de conta na nuvem
    const cloudBox = document.getElementById('cloudAccountBox');
    const localProfilesSection = document.getElementById('localProfilesSection');

    if (user.isCloud) {
      cloudBox.className = 'cloud-status-box connected';
      cloudBox.innerHTML = `
        <div class="cloud-status-head">
          <span class="cloud-status-title">
            <span class="sync-dot" style="background:var(--sage)"></span>
            Nuvem Supabase Conectada
          </span>
        </div>
        <div class="cloud-status-email">${escapeHtml(user.email || '')}</div>
        <p class="card-subtitle" style="margin-top:4px;margin-bottom:12px;">
          Seus registros estão protegidos no Postgres com acesso individual e sincronizados entre seus dispositivos.
        </p>
        <div class="actions-row">
          <button type="button" class="btn btn-secondary btn-sm" id="manualSyncNowBtn">Sincronizar agora</button>
          <button type="button" class="btn btn-danger btn-sm" id="cloudSignOutBtn">Sair da conta</button>
        </div>
      `;
      localProfilesSection.style.display = 'none';

      document.getElementById('manualSyncNowBtn').addEventListener('click', () => refreshCloudData(true));
      document.getElementById('cloudSignOutBtn').addEventListener('click', async () => {
        if (!window.confirm('Deseja sair da sua conta na nuvem neste dispositivo? Seus dados continuam salvos com segurança na nuvem.')) {
          return;
        }
        try {
          await Cloud.signOut();
          ui.cloudUser = null;
          closeProfileModal();
          const localFallback = S.getActiveUser(ui.state);
          if (localFallback) {
            renderCurrentView();
            showToast('Você saiu da conta na nuvem.');
          } else {
            openAuthModal('signin');
          }
        } catch (err) {
          showToast('Erro ao sair da conta.');
        }
      });
    } else {
      cloudBox.className = 'cloud-status-box';
      cloudBox.innerHTML = `
        <div class="cloud-status-head">
          <span class="cloud-status-title">
            <span class="sync-dot" style="background:var(--gold)"></span>
            Modo Local (somente neste navegador)
          </span>
        </div>
        <p class="card-subtitle" style="margin-bottom:12px;">
          Conecte uma conta gratuita na nuvem para proteger seu progresso contra limpeza de cache e acessar pelo celular e PC. Seus registros locais serão migrados automaticamente.
        </p>
        <button type="button" class="btn btn-primary btn-sm" id="openCloudAuthFromProfileBtn">Conectar conta na nuvem</button>
      `;
      localProfilesSection.style.display = 'flex';
      document.getElementById('openCloudAuthFromProfileBtn').addEventListener('click', () => {
        closeProfileModal();
        openAuthModal('signup');
      });
    }

    document.getElementById('editActiveUserName').value = user.name;
    document.getElementById('weekStartSelect').value =
      user.weekStartsOnMonday !== false ? 'monday' : 'sunday';

    // Lista de perfis locais (apenas no modo local)
    if (!user.isCloud) {
      const usersListEl = document.getElementById('profileUsersList');
      usersListEl.innerHTML = ui.state.users
        .map((u) => {
          const isActive = u.id === user.id;
          const totalEntries = Object.keys(u.entries || {}).length;
          return `
            <div class="profile-row ${isActive ? 'active' : ''}">
              <button type="button" class="profile-row-main" data-switch-user="${u.id}">
                <span class="user-avatar">${S.getInitials(u.name)}</span>
                <span style="min-width:0">
                  <span class="profile-row-name" style="display:block">${escapeHtml(u.name)}</span>
                  <span class="profile-row-meta">${isActive ? 'Perfil ativo' : 'Clique para alternar'} · ${totalEntries} dias registrados</span>
                </span>
              </button>
              ${
                ui.state.users.length > 1
                  ? `<button type="button" class="btn btn-danger btn-sm" data-delete-user="${u.id}" title="Remover perfil">Excluir</button>`
                  : ''
              }
            </div>
          `;
        })
        .join('');

      usersListEl.querySelectorAll('[data-switch-user]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ui.state.activeUserId = btn.dataset.switchUser;
          S.saveState(ui.state);
          const nextUser = getCurrentUser();
          ui.selectedWeekStart = S.getWeekStart(S.todayKey(), nextUser.weekStartsOnMonday !== false);
          ui.visiblePracticeIds = new Set(nextUser.practices.map((p) => p.id));
          renderProfileModal();
          renderCurrentView();
          showToast(`Perfil alterado para ${nextUser.name}`);
        });
      });

      usersListEl.querySelectorAll('[data-delete-user]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const target = ui.state.users.find((u) => u.id === btn.dataset.deleteUser);
          if (!target) return;
          if (!window.confirm(`Deseja realmente excluir o perfil local "${target.name}"?`)) return;
          ui.state.users = ui.state.users.filter((u) => u.id !== target.id);
          if (ui.state.activeUserId === target.id) {
            ui.state.activeUserId = ui.state.users[0]?.id || null;
          }
          S.saveState(ui.state);
          renderProfileModal();
          renderCurrentView();
          showToast('Perfil local removido.');
        });
      });
    }

    // Lista de práticas editáveis
    const practicesListEl = document.getElementById('settingsPracticesList');
    practicesListEl.innerHTML = user.practices
      .map(
        (p) => `
          <div class="settings-practice-row">
            <input type="color" class="color-dot-input" value="${p.color}" data-practice-color="${p.id}" title="Cor no gráfico" />
            <input type="text" class="form-input" style="flex:1;padding:8px 11px;font-size:0.86rem;"
                   value="${escapeHtml(p.name)}" data-practice-name="${p.id}" maxlength="45" />
            ${
              user.practices.length > 1
                ? `<button type="button" class="btn btn-danger btn-sm" data-remove-practice="${p.id}" title="Remover prática">✕</button>`
                : ''
            }
          </div>
        `
      )
      .join('');

    practicesListEl.querySelectorAll('[data-practice-color]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const idx = user.practices.findIndex((p) => p.id === inp.dataset.practiceColor);
        if (idx >= 0) {
          user.practices[idx].color = inp.value;
          if (user.isCloud) Cloud.syncPracticeUpsert(user, user.practices[idx], idx);
          else S.saveState(ui.state);
          renderCurrentView();
        }
      });
    });

    practicesListEl.querySelectorAll('[data-practice-name]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const idx = user.practices.findIndex((p) => p.id === inp.dataset.practiceName);
        const val = inp.value.trim();
        if (idx >= 0 && val) {
          user.practices[idx].name = val;
          user.practices[idx].shortName = val.length > 18 ? val.slice(0, 17) + '…' : val;
          if (user.isCloud) Cloud.syncPracticeUpsert(user, user.practices[idx], idx);
          else S.saveState(ui.state);
          renderCurrentView();
          showToast('Objetivo atualizado.');
        }
      });
    });

    practicesListEl.querySelectorAll('[data-remove-practice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (user.practices.length <= 1) return;
        const target = user.practices.find((p) => p.id === btn.dataset.removePractice);
        if (!target) return;
        if (!window.confirm(`Remover o objetivo "${target.name}"?`)) return;
        user.practices = user.practices.filter((p) => p.id !== target.id);
        if (user.isCloud) Cloud.syncPracticeDelete(user, target.id);
        else S.saveState(ui.state);
        syncVisiblePracticeIds(user);
        renderProfileModal();
        renderCurrentView();
        showToast('Objetivo removido.');
      });
    });
  }

  /* ---------------------- Backup Export / Import ---------------------- */

  function exportBackup() {
    const user = getCurrentUser();
    const payload = user?.isCloud
      ? {
          version: 1,
          exportedFrom: 'cloud',
          theme: ui.state.theme || 'light',
          activeUserId: user.id,
          users: [
            {
              id: user.id,
              name: user.name,
              weekStartsOnMonday: user.weekStartsOnMonday,
              practices: user.practices,
              entries: user.entries
            }
          ]
        }
      : ui.state;
    const dataStr = JSON.stringify(payload, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `duc-in-altum-backup-${S.todayKey()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Backup JSON exportado!');
  }

  function importBackup(file) {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed || !Array.isArray(parsed.users) || parsed.users.length === 0) {
          showToast('Arquivo inválido: nenhum perfil encontrado.');
          return;
        }
        const activeCloud = ui.cloudUser;
        if (activeCloud) {
          const src = parsed.users.find((u) => u.id === parsed.activeUserId) || parsed.users[0];
          if (Array.isArray(src.practices) && src.practices.length > 0) {
            activeCloud.practices = src.practices;
            for (let i = 0; i < activeCloud.practices.length; i++) {
              await Cloud.syncPracticeUpsert(activeCloud, activeCloud.practices[i], i);
            }
          }
          if (src.entries && typeof src.entries === 'object') {
            activeCloud.entries = { ...activeCloud.entries, ...src.entries };
            await Cloud.syncBulkEntries(activeCloud, src.entries);
          }
          ui.visiblePracticeIds = new Set(activeCloud.practices.map((p) => p.id));
          renderProfileModal();
          renderCurrentView();
          showToast('Backup importado e salvo na nuvem!');
        } else {
          ui.state = parsed;
          S.saveState(ui.state);
          applyTheme(ui.state.theme || 'light');
          const user = getCurrentUser();
          ui.visiblePracticeIds = new Set(user.practices.map((p) => p.id));
          renderProfileModal();
          renderCurrentView();
          showToast('Backup restaurado com sucesso!');
        }
      } catch (err) {
        showToast('Erro ao ler o arquivo JSON.');
      }
    };
    reader.readAsText(file);
  }

  /* ---------------------- Bindings & Inicialização ---------------------- */

  function bindEvents() {
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    document.getElementById('brandLink').addEventListener('click', (e) => {
      e.preventDefault();
      ui.selectedDate = S.todayKey();
      switchView('today');
    });

    // Botão de status da nuvem no cabeçalho
    document.getElementById('syncStatusBtn').addEventListener('click', () => {
      if (ui.cloudUser) {
        refreshCloudData(true);
      } else {
        openAuthModal('signup');
      }
    });

    // Tema claro / escuro
    document.getElementById('themeToggleBtn').addEventListener('click', () => {
      const nextTheme = ui.state.theme === 'dark' ? 'light' : 'dark';
      ui.state.theme = nextTheme;
      S.saveState(ui.state);
      applyTheme(nextTheme);
      if (ui.cloudUser) {
        ui.cloudUser.theme = nextTheme;
        Cloud.syncProfile(ui.cloudUser, { theme: nextTheme });
      }
    });

    // Navegação de data na aba Hoje
    document.getElementById('prevDayBtn').addEventListener('click', () => {
      ui.selectedDate = S.addDays(ui.selectedDate, -1);
      renderCurrentView();
    });
    document.getElementById('nextDayBtn').addEventListener('click', () => {
      ui.selectedDate = S.addDays(ui.selectedDate, 1);
      renderCurrentView();
    });
    document.getElementById('jumpTodayBtn').addEventListener('click', () => {
      ui.selectedDate = S.todayKey();
      renderCurrentView();
    });

    const datePicker = document.getElementById('hiddenDatePicker');
    document.getElementById('openDatePickerBtn').addEventListener('click', () => {
      if (typeof datePicker.showPicker === 'function') {
        datePicker.showPicker();
      } else {
        datePicker.focus();
        datePicker.click();
      }
    });
    datePicker.addEventListener('change', () => {
      if (datePicker.value) {
        ui.selectedDate = datePicker.value;
        renderCurrentView();
      }
    });

    document.getElementById('gotoWeekBtn').addEventListener('click', () => {
      const user = getCurrentUser();
      ui.selectedWeekStart = S.getWeekStart(ui.selectedDate, user.weekStartsOnMonday !== false);
      switchView('week');
    });
    document.getElementById('gotoMonthBtn').addEventListener('click', () => {
      const d = S.parseDateKey(ui.selectedDate);
      ui.selectedMonth = { year: d.getFullYear(), month: d.getMonth() };
      switchView('month');
    });

    // Nota diária (auto-save)
    document.getElementById('dailyNoteInput').addEventListener('input', (e) => {
      const user = getCurrentUser();
      if (!user) return;
      clearTimeout(ui.noteTimer);
      ui.noteTimer = setTimeout(() => {
        mutateSaveNote(user, ui.selectedDate, e.target.value);
        const hint = document.getElementById('noteSavedHint');
        hint.classList.add('visible');
        setTimeout(() => hint.classList.remove('visible'), 1600);
      }, 450);
    });

    // Navegação da Semana
    document.getElementById('prevWeekBtn').addEventListener('click', () => {
      ui.selectedWeekStart = S.addDays(ui.selectedWeekStart, -7);
      renderCurrentView();
    });
    document.getElementById('nextWeekBtn').addEventListener('click', () => {
      ui.selectedWeekStart = S.addDays(ui.selectedWeekStart, 7);
      renderCurrentView();
    });

    // Navegação do Mês
    document.getElementById('prevMonthBtn').addEventListener('click', () => {
      let { year, month } = ui.selectedMonth;
      month -= 1;
      if (month < 0) {
        month = 11;
        year -= 1;
      }
      ui.selectedMonth = { year, month };
      renderCurrentView();
    });
    document.getElementById('nextMonthBtn').addEventListener('click', () => {
      let { year, month } = ui.selectedMonth;
      month += 1;
      if (month > 11) {
        month = 0;
        year += 1;
      }
      ui.selectedMonth = { year, month };
      renderCurrentView();
    });

    // Alternância Semanas / Meses na Evolução
    document.querySelectorAll('#view-evolution .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.evolutionRange = btn.dataset.range;
        renderCurrentView();
      });
    });

    // Modal de Autenticação (Nuvem Supabase)
    document.querySelectorAll('.auth-tab').forEach((tab) => {
      tab.addEventListener('click', () => setAuthMode(tab.dataset.authMode));
    });

    document.getElementById('closeAuthModalBtn').addEventListener('click', closeAuthModal);
    document.getElementById('authModal').addEventListener('click', (e) => {
      if (e.target.id === 'authModal' && getCurrentUser()) closeAuthModal();
    });

    document.getElementById('cloudAuthForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      setAuthAlert('', '');
      const name = document.getElementById('authNameInput').value.trim();
      const email = document.getElementById('authEmailInput').value.trim();
      const password = document.getElementById('authPasswordInput').value;
      const submitBtn = document.getElementById('authSubmitBtn');
      const prevLabel = submitBtn.textContent;
      submitBtn.disabled = true;
      submitBtn.textContent = ui.authMode === 'signup' ? 'Criando conta...' : 'Entrando...';

      try {
        if (ui.authMode === 'signup') {
          const data = await Cloud.signUp(email, password, name);
          if (data.session && data.user) {
            await activateCloudSession(data.user);
          } else {
            setAuthAlert(
              'success',
              'Conta criada! Enviamos um link de confirmação para o seu e-mail. Depois de confirmar, entre pela aba "Já tenho conta".'
            );
            setAuthMode('signin');
            setAuthAlert(
              'success',
              'Conta criada! Confirme o e-mail que enviamos para você e depois clique em "Entrar na minha conta".'
            );
          }
        } else {
          const data = await Cloud.signIn(email, password);
          if (data.user) {
            await activateCloudSession(data.user);
          }
        }
      } catch (err) {
        setAuthAlert('error', translateAuthError(err));
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = prevLabel;
      }
    });

    document.getElementById('forgotPasswordBtn').addEventListener('click', async () => {
      const email = document.getElementById('authEmailInput').value.trim();
      if (!email) {
        setAuthAlert('error', 'Digite seu e-mail acima para receber o link de redefinição de senha.');
        document.getElementById('authEmailInput').focus();
        return;
      }
      try {
        await Cloud.sendPasswordReset(email);
        setAuthAlert('success', 'Enviamos um link de recuperação de senha para o seu e-mail.');
      } catch (err) {
        setAuthAlert('error', translateAuthError(err));
      }
    });

    document.getElementById('switchLocalModeBtn').addEventListener('click', () => {
      const box = document.getElementById('localFallbackBox');
      const visible = box.style.display === 'block';
      box.style.display = visible ? 'none' : 'block';
      if (!visible) {
        document.getElementById('welcomeLocalNameInput').focus();
      }
    });

    document.getElementById('welcomeLocalForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('welcomeLocalNameInput').value.trim();
      if (!name) return;
      const user = S.createUser(ui.state, name);
      ui.selectedWeekStart = S.getWeekStart(S.todayKey(), user.weekStartsOnMonday !== false);
      ui.visiblePracticeIds = new Set(user.practices.map((p) => p.id));
      closeAuthModal();
      renderCurrentView();
      updateSyncPill({ state: 'local', message: 'Modo local' });
      showToast(`Bem-vindo, ${user.name}! Você pode conectar a nuvem quando quiser.`);
    });

    // Modal de Perfil & Configurações
    document.getElementById('profileModalBtn').addEventListener('click', openProfileModal);
    document.getElementById('closeProfileModalBtn').addEventListener('click', closeProfileModal);
    document.getElementById('profileModal').addEventListener('click', (e) => {
      if (e.target.id === 'profileModal') closeProfileModal();
    });

    document.getElementById('saveUserNameBtn').addEventListener('click', () => {
      const user = getCurrentUser();
      const val = document.getElementById('editActiveUserName').value.trim();
      if (!user || !val) return;
      user.name = val;
      if (user.isCloud) {
        Cloud.syncProfile(user, { display_name: val });
      } else {
        S.saveState(ui.state);
      }
      renderProfileModal();
      renderCurrentView();
      showToast('Nome atualizado!');
    });

    document.getElementById('addUserForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const inp = document.getElementById('newUserNameInput');
      const name = inp.value.trim();
      if (!name) return;
      const user = S.createUser(ui.state, name);
      inp.value = '';
      ui.selectedWeekStart = S.getWeekStart(S.todayKey(), user.weekStartsOnMonday !== false);
      ui.visiblePracticeIds = new Set(user.practices.map((p) => p.id));
      renderProfileModal();
      renderCurrentView();
      showToast(`Perfil local criado para ${user.name}!`);
    });

    document.getElementById('addPracticeBtn').addEventListener('click', () => {
      const user = getCurrentUser();
      const inp = document.getElementById('newPracticeNameInput');
      const name = inp.value.trim();
      if (!user || !name) return;
      const palette = ['#4A7C59', '#B85D43', '#2E7D8A', '#8E5A8A', '#C59B38'];
      const newPractice = {
        id: S.generateId('pr'),
        name,
        shortName: name.length > 18 ? name.slice(0, 17) + '…' : name,
        description: 'Objetivo espiritual personalizado',
        color: palette[user.practices.length % palette.length],
        icon: 'star'
      };
      user.practices.push(newPractice);
      ui.visiblePracticeIds.add(newPractice.id);
      inp.value = '';
      if (user.isCloud) {
        Cloud.syncPracticeUpsert(user, newPractice, user.practices.length - 1);
      } else {
        S.saveState(ui.state);
      }
      renderProfileModal();
      renderCurrentView();
      showToast(`Objetivo "${name}" adicionado!`);
    });

    document.getElementById('weekStartSelect').addEventListener('change', (e) => {
      const user = getCurrentUser();
      if (!user) return;
      user.weekStartsOnMonday = e.target.value === 'monday';
      ui.selectedWeekStart = S.getWeekStart(ui.selectedDate, user.weekStartsOnMonday);
      if (user.isCloud) {
        Cloud.syncProfile(user, { week_starts_on_monday: user.weekStartsOnMonday });
      } else {
        S.saveState(ui.state);
      }
      renderCurrentView();
      showToast('Início da semana atualizado.');
    });

    document.getElementById('exportBackupBtn').addEventListener('click', exportBackup);
    document.getElementById('importBackupBtn').addEventListener('click', () => {
      document.getElementById('importBackupFile').click();
    });
    document.getElementById('importBackupFile').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) importBackup(file);
      e.target.value = '';
    });

    document.getElementById('seedDemoBtn').addEventListener('click', async () => {
      const user = getCurrentUser();
      if (!user) return;
      const hasData = Object.keys(user.entries || {}).length > 0;
      if (hasData && !window.confirm('Isso preencherá os últimos 45 dias com dados de exemplo neste perfil. Continuar?')) {
        return;
      }
      S.seedDemoData(ui.state, user);
      if (user.isCloud) {
        await Cloud.syncBulkEntries(user, user.entries);
      }
      renderProfileModal();
      renderCurrentView();
      showToast(user.isCloud ? 'Exemplo de 45 dias salvo na nuvem!' : 'Dados de exemplo preenchidos (45 dias)!');
    });

    // Sincronização automática ao recuperar conexão ou voltar para a aba
    window.addEventListener('online', () => {
      if (ui.cloudUser) {
        Cloud.flushPendingQueue(ui.cloudUser.id).then((res) => {
          if (res.flushed > 0) showToast('Conexão restaurada! Registros enviados para a nuvem.');
        });
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && ui.cloudUser && navigator.onLine) {
        Cloud.flushPendingQueue(ui.cloudUser.id);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeProfileModal();
        if (getCurrentUser()) closeAuthModal();
      }
    });
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.protocol === 'http:')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  async function init() {
    ui.state = S.loadState();
    applyTheme(ui.state.theme || 'light');
    bindEvents();
    registerServiceWorker();

    Cloud.onSyncStatusChange(updateSyncPill);

    // Ouve mudanças de autenticação (ex.: retorno de link de confirmação)
    Cloud.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' && session?.user && ui.cloudUser?.id !== session.user.id) {
        activateCloudSession(session.user, false);
      } else if (event === 'SIGNED_OUT') {
        ui.cloudUser = null;
        updateSyncPill({ state: 'local', message: 'Modo local' });
      }
    });

    // 1. Verifica sessão ativa na nuvem Supabase
    const session = await Cloud.getSession();
    if (session && session.user) {
      await activateCloudSession(session.user, true);
      return;
    }

    // 2. Se não estiver logado, verifica se há perfil local
    const localUser = S.getActiveUser(ui.state);
    if (localUser) {
      ui.selectedWeekStart = S.getWeekStart(S.todayKey(), localUser.weekStartsOnMonday !== false);
      ui.visiblePracticeIds = new Set(localUser.practices.map((p) => p.id));
      updateSyncPill({ state: 'local', message: 'Modo local' });
      renderCurrentView();
    } else {
      openAuthModal('signup');
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
