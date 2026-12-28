/* ==========================================================================
   Duc in Altum — Gráficos Interativos em SVG Puro (100% Offline)
   ========================================================================== */

(function () {
  'use strict';

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /**
   * Constrói um caminho suave (Catmull-Rom -> Bézier cúbica) preservando limites [minY, maxY].
   */
  function buildSmoothPath(points, minY, maxY) {
    if (!points.length) return '';
    if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i === 0 ? 0 : i - 1];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[i + 2 < points.length ? i + 2 : points.length - 1];

      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = Math.max(minY, Math.min(maxY, p1.y + (p2.y - p0.y) / 6));
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = Math.max(minY, Math.min(maxY, p2.y - (p3.y - p1.y) / 6));

      d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    return d;
  }

  /**
   * Gráfico 1: Evolução por Ponto (cada prática individual em % de cumprimento).
   */
  function renderPracticesEvolutionChart(container, series, practices, visibleIds) {
    const W = 680;
    const H = 264;
    const pad = { top: 20, right: 24, bottom: 38, left: 46 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const activePractices = practices.filter((p) => visibleIds.has(p.id));
    const n = series.length;
    const xStep = n > 1 ? plotW / (n - 1) : 0;
    const getX = (i) => (n === 1 ? pad.left + plotW / 2 : pad.left + i * xStep);
    const getY = (pct) => pad.top + plotH - (Math.max(0, Math.min(100, pct)) / 100) * plotH;

    // Grid horizontal
    const yTicks = [0, 25, 50, 75, 100];
    let gridSvg = '';
    yTicks.forEach((val) => {
      const y = getY(val);
      gridSvg += `
        <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}"
              stroke="var(--border)" stroke-width="1" stroke-dasharray="${val === 0 ? '0' : '4 4'}" />
        <text x="${pad.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end"
              fill="var(--text-muted)" font-size="11" font-weight="500">${val}%</text>
      `;
    });

    // Labels do eixo X
    let xLabelsSvg = '';
    series.forEach((item, idx) => {
      const x = getX(idx);
      xLabelsSvg += `
        <text x="${x.toFixed(1)}" y="${H - 12}" text-anchor="middle"
              fill="var(--text-muted)" font-size="11" font-weight="600">${escapeHtml(item.label)}</text>
      `;
    });

    // Linhas e pontos de cada prática
    let linesSvg = '';
    let areaSvg = '';
    let dotsSvg = '';
    let defsSvg = '';

    activePractices.forEach((practice) => {
      const pts = series.map((item, idx) => ({
        x: getX(idx),
        y: getY(item.practicesPct[practice.id] || 0),
        pct: item.practicesPct[practice.id] || 0,
        count: item.practiceCounts[practice.id] || 0,
        denom: item.denomDays
      }));

      const pathD = buildSmoothPath(pts, pad.top, pad.top + plotH);

      // Área suave quando apenas 1 prática está visível
      if (activePractices.length === 1 && pts.length > 1) {
        const gradId = `area_${practice.id}`;
        defsSvg += `
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${practice.color}" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="${practice.color}" stop-opacity="0.02"/>
          </linearGradient>
        `;
        const areaD = `${pathD} L ${pts[pts.length - 1].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)} Z`;
        areaSvg += `<path d="${areaD}" fill="url(#${gradId})" />`;
      }

      linesSvg += `
        <path d="${pathD}" fill="none" stroke="${practice.color}" stroke-width="2.8"
              stroke-linecap="round" stroke-linejoin="round" />
      `;

      pts.forEach((pt, idx) => {
        dotsSvg += `
          <circle class="chart-dot" data-idx="${idx}" cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}"
                  r="4.5" fill="var(--bg-surface)" stroke="${practice.color}" stroke-width="2.6" />
        `;
      });
    });

    // Colunas invisíveis de interação por período
    let hitSvg = '';
    const colW = n > 1 ? xStep : plotW;
    series.forEach((_, idx) => {
      const x = getX(idx);
      const rx = Math.max(pad.left, x - colW / 2);
      const rw = Math.min(W - pad.right - rx, colW);
      hitSvg += `
        <rect class="chart-hit" data-idx="${idx}" x="${rx.toFixed(1)}" y="${pad.top}"
              width="${Math.max(12, rw).toFixed(1)}" height="${plotH}" fill="transparent" style="cursor:pointer" />
      `;
    });

    container.innerHTML = `
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfico de evolução por prática espiritual">
        <defs>${defsSvg}</defs>
        ${gridSvg}
        <line class="chart-guide" x1="0" y1="${pad.top}" x2="0" y2="${pad.top + plotH}"
              stroke="var(--gold)" stroke-width="1.5" stroke-dasharray="3 3" opacity="0" />
        ${areaSvg}
        ${linesSvg}
        ${dotsSvg}
        ${xLabelsSvg}
        ${hitSvg}
      </svg>
      <div class="chart-tooltip" aria-hidden="true"></div>
    `;

    const svg = container.querySelector('svg');
    const guide = svg.querySelector('.chart-guide');
    const tooltip = container.querySelector('.chart-tooltip');

    function showTip(idx) {
      const item = series[idx];
      if (!item) return;
      const x = getX(idx);
      guide.setAttribute('x1', x.toFixed(1));
      guide.setAttribute('x2', x.toFixed(1));
      guide.setAttribute('opacity', '0.85');

      svg.querySelectorAll('.chart-dot').forEach((dot) => {
        dot.setAttribute('r', Number(dot.dataset.idx) === idx ? '6.5' : '4.2');
      });

      const rows = activePractices
        .map((p) => {
          const cnt = item.practiceCounts[p.id] || 0;
          const pct = item.practicesPct[p.id] || 0;
          return `
            <div class="tooltip-row">
              <span style="display:inline-flex;align-items:center;gap:6px;">
                <span style="width:8px;height:8px;border-radius:50%;background:${p.color};display:inline-block;"></span>
                ${escapeHtml(p.shortName || p.name)}
              </span>
              <strong>${cnt}/${item.denomDays} (${pct}%)</strong>
            </div>
          `;
        })
        .join('');

      tooltip.innerHTML = `
        <div class="tooltip-title">${escapeHtml(item.fullLabel)}</div>
        ${rows || '<div class="tooltip-row">Selecione uma prática</div>'}
      `;

      const leftPct = (x / W) * 100;
      const clampedLeft = Math.max(18, Math.min(82, leftPct));
      tooltip.style.left = `${clampedLeft}%`;
      tooltip.style.top = '34%';
      tooltip.classList.add('visible');
    }

    function hideTip() {
      guide.setAttribute('opacity', '0');
      svg.querySelectorAll('.chart-dot').forEach((dot) => dot.setAttribute('r', '4.5'));
      tooltip.classList.remove('visible');
    }

    svg.querySelectorAll('.chart-hit').forEach((rect) => {
      const idx = Number(rect.dataset.idx);
      rect.addEventListener('mouseenter', () => showTip(idx));
      rect.addEventListener('click', () => showTip(idx));
    });
    container.addEventListener('mouseleave', hideTip);
  }

  /**
   * Gráfico 2: Evolução da Nota Geral (0 a 10, arredondada para cima) — Semanal ou Mensal.
   */
  function renderScoreChart(container, series) {
    const W = 680;
    const H = 246;
    const pad = { top: 26, right: 20, bottom: 38, left: 40 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const n = series.length;
    const slotW = plotW / Math.max(1, n);
    const barW = Math.min(44, Math.max(18, slotW * 0.54));
    const getCenterX = (i) => pad.left + slotW * i + slotW / 2;
    const getY = (score) => pad.top + plotH - (Math.max(0, Math.min(10, score)) / 10) * plotH;

    let gridSvg = '';
    [0, 2, 4, 6, 8, 10].forEach((val) => {
      const y = getY(val);
      gridSvg += `
        <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}"
              stroke="var(--border)" stroke-width="1" stroke-dasharray="${val === 0 ? '0' : '4 4'}" />
        <text x="${pad.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end"
              fill="var(--text-muted)" font-size="11" font-weight="600">${val}</text>
      `;
    });

    const trendPoints = [];
    let barsSvg = '';
    let xLabelsSvg = '';

    series.forEach((item, idx) => {
      const cx = getCenterX(idx);
      const bx = cx - barW / 2;
      const by = getY(item.score);
      const bh = Math.max(0, pad.top + plotH - by);
      const isCurrent = idx === series.length - 1;
      trendPoints.push({ x: cx, y: by });

      barsSvg += `
        <g class="score-bar-group" data-idx="${idx}" style="cursor:pointer">
          <rect x="${bx.toFixed(1)}" y="${pad.top}" width="${barW.toFixed(1)}" height="${plotH}"
                rx="8" fill="transparent" />
          <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(item.score > 0 ? 4 : 0, bh).toFixed(1)}"
                rx="8" fill="${isCurrent ? 'url(#barGoldActive)' : 'url(#barGold)'}" />
          <text x="${cx.toFixed(1)}" y="${(by - 7).toFixed(1)}" text-anchor="middle"
                fill="var(--text-primary)" font-size="12" font-weight="700">${item.score}</text>
        </g>
      `;

      xLabelsSvg += `
        <text x="${cx.toFixed(1)}" y="${H - 12}" text-anchor="middle"
              fill="${isCurrent ? 'var(--text-primary)' : 'var(--text-muted)'}"
              font-size="11" font-weight="${isCurrent ? '700' : '500'}">${escapeHtml(item.label)}</text>
      `;
    });

    const trendD = buildSmoothPath(trendPoints, pad.top, pad.top + plotH);

    container.innerHTML = `
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfico de evolução das notas de 0 a 10">
        <defs>
          <linearGradient id="barGold" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--gold-bright)" stop-opacity="0.88"/>
            <stop offset="100%" stop-color="var(--gold)" stop-opacity="0.45"/>
          </linearGradient>
          <linearGradient id="barGoldActive" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--gold-bright)" stop-opacity="1"/>
            <stop offset="100%" stop-color="var(--gold-deep)" stop-opacity="0.85"/>
          </linearGradient>
        </defs>
        ${gridSvg}
        ${barsSvg}
        <path d="${trendD}" fill="none" stroke="var(--navy)" stroke-width="2"
              stroke-dasharray="4 4" opacity="0.45" pointer-events="none" />
        ${xLabelsSvg}
      </svg>
      <div class="chart-tooltip" aria-hidden="true"></div>
    `;

    const svg = container.querySelector('svg');
    const tooltip = container.querySelector('.chart-tooltip');

    function showTip(idx) {
      const item = series[idx];
      if (!item) return;
      const cx = getCenterX(idx);
      const rawFmt = item.raw.toFixed(2).replace('.', ',');
      tooltip.innerHTML = `
        <div class="tooltip-title">${escapeHtml(item.fullLabel)}</div>
        <div class="tooltip-row"><span>Nota (0–10)</span><strong>${item.score} / 10</strong></div>
        <div class="tooltip-row"><span>Estrelas</span><strong>${item.stars} / ${item.maxStars} ★</strong></div>
        <div class="tooltip-row"><span>Valor exato</span><strong>${rawFmt} → ${item.score}</strong></div>
      `;
      const leftPct = Math.max(18, Math.min(82, (cx / W) * 100));
      tooltip.style.left = `${leftPct}%`;
      tooltip.style.top = '30%';
      tooltip.classList.add('visible');
    }

    svg.querySelectorAll('.score-bar-group').forEach((g) => {
      const idx = Number(g.dataset.idx);
      g.addEventListener('mouseenter', () => showTip(idx));
      g.addEventListener('click', () => showTip(idx));
    });
    container.addEventListener('mouseleave', () => tooltip.classList.remove('visible'));
  }

  /**
   * Mini sparkline para os cartões individuais de cada prática.
   */
  function renderSparklineSvg(values, color) {
    const W = 120;
    const H = 34;
    const pad = 4;
    const n = values.length;
    if (!n) return '';
    const xStep = n > 1 ? (W - pad * 2) / (n - 1) : 0;
    const pts = values.map((v, i) => ({
      x: n === 1 ? W / 2 : pad + i * xStep,
      y: H - pad - (Math.max(0, Math.min(100, v)) / 100) * (H - pad * 2)
    }));
    const d = buildSmoothPath(pts, pad, H - pad);
    const last = pts[pts.length - 1];
    return `
      <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">
        <path d="${d}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" />
        <circle cx="${last.x.toFixed(1)}" cy="${last.y.toFixed(1)}" r="3.2" fill="${color}" />
      </svg>
    `;
  }

  window.DucInAltum = window.DucInAltum || {};
  window.DucInAltum.Charts = {
    renderPracticesEvolutionChart,
    renderScoreChart,
    renderSparklineSvg
  };
})();
