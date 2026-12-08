(() => {
  const PAGE = 30;
  const DAY = 864e5;
  const SEV_RANK = { High: 3, Medium: 2, Low: 1 };
  const SECTOR_PALETTE = [
    '#0f5c6e', '#b45309', '#9f1239', '#3f6212',
    '#475569', '#0369a1', '#6d28d9', '#be185d'
  ];
  const TIER_LABELS = {
    official: 'Official',
    cert: 'CERT',
    hk_news: 'HK News',
    hk_tech: 'HK Tech',
    intl: 'Intl',
    aggregator: 'Aggregator',
    other: 'Feed'
  };

  const $ = id => document.getElementById(id);
  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    for (const c of children) if (c !== null && c !== undefined) node.append(c);
    return node;
  };

  const safeUrl = v => {
    try {
      const u = new URL(v);
      return /^https?:$/.test(u.protocol) ? u.href : '';
    } catch {
      return '';
    }
  };

  const hostOf = v => {
    try {
      return new URL(v).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  };

  const fmtDate = iso => new Date(iso).toLocaleDateString('en-HK', {
    timeZone: 'Asia/Hong_Kong', year: 'numeric', month: 'short', day: '2-digit'
  });

  const fmtDateTime = iso => `${new Date(iso).toLocaleString('en-HK', {
    timeZone: 'Asia/Hong_Kong', dateStyle: 'medium', timeStyle: 'short'
  })} HKT`;

  const badge = (text, kind) => el('span', {
    className: `badge badge-${String(kind || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-')}`,
    textContent: text
  });

  const splitCsv = v => String(v || '').split(',').map(s => s.trim()).filter(Boolean);

  const state = {
    all: [],
    status: null,
    type: 'Incident',
    severity: '',
    period: '',
    sector: '',
    q: '',
    sort: 'newest',
    view: 'cards',
    shown: PAGE
  };

  // Point the workflow run button to this repo when hosted on <owner>.github.io/<repo>/
  const ghMatch = location.hostname.match(/^([^.]+)\.github\.io$/);
  const ghRepo = location.pathname.split('/').filter(Boolean)[0];
  if (ghMatch && ghRepo) {
    $('run').href = `https://github.com/${ghMatch[1]}/${ghRepo}/actions/workflows/daily-digest.yml`;
  }

  function updateKpis() {
    const incidents = state.all.filter(i => i.type === 'Incident');
    const now = Date.now();
    const recent7 = incidents.filter(i => now - Date.parse(i.publishedAt) <= 7 * DAY).length;
    const highCount = incidents.filter(i => i.severity === 'High').length;

    const disclosedCounts = incidents
      .map(i => i.estimatedAffectedCount)
      .filter(n => typeof n === 'number' && Number.isFinite(n));
    const totalAffected = disclosedCounts.reduce((acc, n) => acc + n, 0);

    $('kpi-incidents').textContent = incidents.length.toLocaleString('en-HK');
    $('kpi-incidents-sub').textContent = `${recent7} reported in last 7 days`;
    $('kpi-high').textContent = highCount.toLocaleString('en-HK');
    $('kpi-high-sub').textContent = `${incidents.length ? Math.round((highCount / incidents.length) * 100) : 0}% of tracked incidents`;
    $('kpi-affected').textContent = disclosedCounts.length ? totalAffected.toLocaleString('en-HK') : '—';
    $('kpi-affected-sub').textContent = `from ${disclosedCounts.length} incidents with disclosed figures`;

    const feeds = state.status?.feeds || [];
    if (feeds.length) {
      const ok = feeds.filter(f => f.ok).length;
      $('kpi-feeds').textContent = `${ok}/${feeds.length}`;
      $('kpi-feeds-sub').textContent = ok === feeds.length ? 'all sources reachable' : `${feeds.length - ok} source error(s)`;
    } else {
      $('kpi-feeds').textContent = '—';
      $('kpi-feeds-sub').textContent = 'status unavailable';
    }
  }

  function updateTabCounts() {
    const inc = state.all.filter(i => i.type === 'Incident').length;
    const pol = state.all.filter(i => i.type === 'Policy / News').length;
    $('count-incident').textContent = String(inc);
    $('count-policy').textContent = String(pol);
    $('count-all').textContent = String(state.all.length);
  }

  function renderSectors() {
    const scoped = state.type ? state.all.filter(i => i.type === state.type) : state.all;
    const counts = new Map();
    for (const item of scoped) {
      for (const sec of splitCsv(item.sectorCategory)) {
        counts.set(sec, (counts.get(sec) || 0) + 1);
      }
    }
    const entries = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    if (!entries.length) {
      $('sector-section').hidden = true;
      return;
    }
    $('sector-section').hidden = false;
    const total = entries.reduce((sum, [, c]) => sum + c, 0);

    $('sector-bar').replaceChildren(...entries.map(([sec, count], idx) => {
      const color = SECTOR_PALETTE[idx % SECTOR_PALETTE.length];
      const seg = el('button', {
        type: 'button',
        className: 'sector-seg',
        title: `${sec}: ${count}`,
        ariaLabel: `Filter sector ${sec} (${count})`
      });
      seg.style.width = `${(count / total) * 100}%`;
      seg.style.background = color;
      seg.addEventListener('click', () => {
        state.sector = state.sector === sec ? '' : sec;
        state.shown = PAGE;
        render();
      });
      return seg;
    }));

    const allChip = el('button', {
      type: 'button',
      className: `chip${state.sector === '' ? ' active' : ''}`,
      textContent: 'All sectors'
    });
    allChip.addEventListener('click', () => {
      state.sector = '';
      state.shown = PAGE;
      render();
    });

    const secChips = entries.map(([sec, count], idx) => {
      const dot = el('span', { className: 'chip-dot' });
      dot.style.background = SECTOR_PALETTE[idx % SECTOR_PALETTE.length];
      const chip = el('button', {
        type: 'button',
        className: `chip${state.sector === sec ? ' active' : ''}`
      }, dot, el('span', { textContent: sec }), el('span', { className: 'chip-count', textContent: String(count) }));
      chip.addEventListener('click', () => {
        state.sector = state.sector === sec ? '' : sec;
        state.shown = PAGE;
        render();
      });
      return chip;
    });

    $('sector-chips').replaceChildren(allChip, ...secChips);
  }

  function filteredItems() {
    const q = state.q.trim().toLowerCase();
    const days = Number(state.period);
    const now = Date.now();

    const list = state.all.filter(item => {
      if (state.type && item.type !== state.type) return false;
      if (state.severity && item.severity !== state.severity) return false;
      if (state.sector && !splitCsv(item.sectorCategory).includes(state.sector)) return false;
      if (days && (now - Date.parse(item.publishedAt) > days * DAY)) return false;
      if (q) {
        const hay = [
          item.title, item.summary, item.organisation, item.sectorCategory,
          item.industrySubCategory, item.breachType, item.compromisedData, item.source,
          ...(item.relatedLinks || []).flatMap(r => [r.title, r.source])
        ];
        if (!hay.some(v => v && String(v).toLowerCase().includes(q))) return false;
      }
      return true;
    });

    if (state.sort === 'affected') {
      list.sort((a, b) => (b.estimatedAffectedCount ?? -1) - (a.estimatedAffectedCount ?? -1) || Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
    } else if (state.sort === 'severity') {
      list.sort((a, b) => (SEV_RANK[b.severity] || 0) - (SEV_RANK[a.severity] || 0) || Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
    } else {
      list.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt) || String(a.id).localeCompare(String(b.id)));
    }
    return list;
  }

  function renderCard(item) {
    const ageMs = Date.now() - Date.parse(item.publishedAt);
    const badges = el('div', { className: 'card-badges' });
    if (ageMs <= 7 * DAY) badges.append(badge('≤7d', 'recent'));
    else if (ageMs <= 90 * DAY) badges.append(badge('≤90d', 'recent'));
    if (item.severity) badges.append(badge(item.severity, item.severity));
    badges.append(badge(item.status || 'Unverified', item.status || 'Unverified'));
    if (item.citedByHKCERT === 'Yes') badges.append(badge('HKCERT Cited', 'hkcert'));
    if (state.type === '' && item.type) badges.append(badge(item.type, 'low'));

    const top = el('div', { className: 'card-top' },
      badges,
      el('span', { className: 'card-date', textContent: fmtDate(item.publishedAt) })
    );

    const nodes = [top];

    if (item.organisation || item.sectorCategory) {
      const entity = el('div', { className: 'card-entity' });
      if (item.organisation) entity.append(el('span', { className: 'card-org', textContent: item.organisation }));
      if (item.sectorCategory) {
        const secText = item.industrySubCategory
          ? `${item.sectorCategory} · ${item.industrySubCategory}`
          : item.sectorCategory;
        entity.append(el('span', { className: 'card-sector', textContent: secText }));
      }
      nodes.push(entity);
    }

    const href = safeUrl(item.link);
    const headline = el('h2', { className: 'card-title' },
      href ? el('a', { href, target: '_blank', rel: 'noopener noreferrer', textContent: item.title }) : item.title
    );
    nodes.push(headline);

    if (item.summary) {
      const p = el('p', { className: 'card-summary', textContent: item.summary });
      const wrap = el('div', { className: 'card-summary-wrap' }, p);
      if (item.summary.length > 130) {
        const btn = el('button', { type: 'button', className: 'card-expand-btn', textContent: 'Read summary' });
        btn.addEventListener('click', () => {
          const open = p.classList.toggle('expanded');
          btn.textContent = open ? 'Show less' : 'Read summary';
        });
        wrap.append(btn);
      }
      nodes.push(wrap);
    }

    const dataTags = splitCsv(item.compromisedData);
    if (item.estimatedAffectedCount != null || item.breachType || dataTags.length) {
      const facts = el('div', { className: 'card-facts' });
      if (item.estimatedAffectedCount != null) {
        facts.append(el('div', { className: 'fact' },
          el('span', { className: 'fact-label', textContent: 'Affected' }),
          el('span', { className: 'fact-num', textContent: Number(item.estimatedAffectedCount).toLocaleString('en-HK') })
        ));
      }
      if (item.breachType) {
        facts.append(el('div', { className: 'fact' },
          el('span', { className: 'fact-label', textContent: 'Vector' }),
          el('span', { className: 'fact-val', textContent: item.breachType })
        ));
      }
      if (dataTags.length) {
        facts.append(el('div', { className: 'fact' },
          el('span', { className: 'fact-label', textContent: 'Exposed' }),
          el('span', { className: 'data-tags' }, ...dataTags.map(t => el('span', { className: 'data-tag', textContent: t })))
        ));
      }
      nodes.push(facts);
    }

    const sourceArea = el('div', { className: 'card-source' });
    const host = hostOf(item.link);
    sourceArea.append(el('strong', { textContent: item.source || 'Unknown source' }));
    if (host && host !== 'news.google.com') {
      sourceArea.append(el('span', { textContent: `(${host})` }));
    }

    const related = (item.relatedLinks || []).filter(r => safeUrl(r.link));
    if (related.length) {
      const list = el('ul', { className: 'coverage-list' }, ...related.map(r => {
        const rHref = safeUrl(r.link);
        return el('li', {},
          el('strong', { textContent: r.source || 'Source' }),
          el('a', { href: rHref, target: '_blank', rel: 'noopener noreferrer', textContent: r.title || rHref })
        );
      }));
      const details = el('details', { className: 'coverage-details' },
        el('summary', { textContent: `· Coverage (${related.length + 1} sources)` }),
        list
      );
      sourceArea.append(details);
    }

    const idBtn = el('button', {
      type: 'button',
      className: 'id-btn',
      title: 'Click to copy item ID for data/overrides.json',
      textContent: `ID: ${item.id}`
    });
    idBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard?.writeText(item.id);
        idBtn.textContent = `Copied ${item.id}`;
        setTimeout(() => { idBtn.textContent = `ID: ${item.id}`; }, 1500);
      } catch {
        idBtn.textContent = `ID: ${item.id}`;
      }
    });

    nodes.push(el('div', { className: 'card-foot' }, sourceArea, idBtn));
    return el('article', { className: 'card' }, ...nodes);
  }

  function renderTable(visible) {
    const columns = [
      { key: 'publishedAt', label: 'Date', cls: 'col-date', render: i => fmtDate(i.publishedAt) },
      { key: 'severity', label: 'Severity', render: i => i.severity ? badge(i.severity, i.severity) : '' },
      { key: 'organisation', label: 'Organisation', optional: true },
      {
        key: 'title', label: 'Event', cls: 'col-title', render: i => {
          const href = safeUrl(i.link);
          const wrap = el('div', {}, href ? el('a', { href, target: '_blank', rel: 'noopener noreferrer', textContent: i.title }) : i.title);
          const relCount = (i.relatedLinks || []).filter(r => safeUrl(r.link)).length;
          const srcLine = relCount ? `${i.source || ''} · +${relCount} sources` : (i.source || '');
          wrap.append(el('small', { textContent: srcLine }));
          return wrap;
        }
      },
      { key: 'sectorCategory', label: 'Sector', optional: true },
      { key: 'breachType', label: 'Vector', optional: true },
      { key: 'compromisedData', label: 'Exposed Data', optional: true },
      {
        key: 'estimatedAffectedCount', label: 'Affected', cls: 'col-num', optional: true,
        render: i => i.estimatedAffectedCount != null ? Number(i.estimatedAffectedCount).toLocaleString('en-HK') : ''
      },
      { key: 'status', label: 'Status', render: i => badge(i.status || 'Unverified', i.status || 'Unverified') }
    ].filter(c => !c.optional || visible.some(i => i[c.key] !== undefined && i[c.key] !== null && i[c.key] !== ''));

    const thead = el('thead', {}, el('tr', {}, ...columns.map(c => el('th', { textContent: c.label }))));
    const tbody = el('tbody', {}, ...visible.map(item =>
      el('tr', { title: `ID: ${item.id}` }, ...columns.map(c =>
        el('td', { className: c.cls || '' }, c.render ? c.render(item) : (item[c.key] ?? ''))
      ))
    ));
    return el('div', { className: 'table-wrap' }, el('table', {}, thead, tbody));
  }

  function render() {
    renderSectors();
    const items = filteredItems();
    const visible = items.slice(0, state.shown);

    const hasCustomFilter = Boolean(state.q || state.severity || state.period || state.sector || state.sort !== 'newest');
    $('reset-filters').hidden = !hasCustomFilter;
    const typeLabel = state.type === 'Incident' ? 'incidents' : (state.type === 'Policy / News' ? 'policy & advisory items' : 'entries');
    $('filter-summary').textContent = `Showing ${visible.length} of ${items.length} ${typeLabel}${state.sector ? ` in ${state.sector}` : ''}`;

    if (!visible.length) {
      const box = el('div', { className: 'state-box' },
        el('h2', { textContent: state.all.length ? 'No entries match these filters' : 'No incidents logged yet' }),
        el('p', { textContent: state.all.length ? 'Try widening the timeframe, clearing search terms, or switching tabs.' : 'Run the digest workflow to populate the ledger.' })
      );
      if (state.all.length && hasCustomFilter) {
        const resetBtn = el('button', { type: 'button', className: 'btn btn-secondary', textContent: 'Reset all filters' });
        resetBtn.addEventListener('click', resetFilters);
        box.append(resetBtn);
      }
      $('results').replaceChildren(box);
    } else if (state.view === 'table') {
      $('results').replaceChildren(renderTable(visible));
    } else {
      $('results').replaceChildren(el('div', { className: 'card-list' }, ...visible.map(renderCard)));
    }

    $('more').hidden = items.length <= state.shown;
    $('more').textContent = `Show more (${items.length - state.shown} remaining)`;
  }

  function resetFilters() {
    state.q = '';
    state.severity = '';
    state.period = '';
    state.sector = '';
    state.sort = 'newest';
    state.shown = PAGE;
    $('q').value = '';
    $('severity').value = '';
    $('period').value = '';
    $('sort').value = 'newest';
    render();
  }

  function csvCell(val) {
    const str = String(val ?? '');
    const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return `"${safe.replace(/"/g, '""')}"`;
  }

  function exportCsv() {
    const items = filteredItems();
    const headers = ['id', 'publishedAt', 'type', 'severity', 'organisation', 'sectorCategory', 'breachType', 'compromisedData', 'estimatedAffectedCount', 'status', 'title', 'source', 'link'];
    const lines = [
      headers.map(csvCell).join(','),
      ...items.map(i => headers.map(h => csvCell(i[h])).join(','))
    ];
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: `hk-cyber-digest-${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Controls wiring
  for (const btn of document.querySelectorAll('.tab')) {
    btn.addEventListener('click', () => {
      for (const b of document.querySelectorAll('.tab')) {
        const active = b === btn;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      }
      state.type = btn.dataset.type ?? '';
      state.sector = '';
      state.shown = PAGE;
      render();
    });
  }

  $('view-cards').addEventListener('click', () => {
    state.view = 'cards';
    $('view-cards').classList.add('active');
    $('view-cards').setAttribute('aria-pressed', 'true');
    $('view-table').classList.remove('active');
    $('view-table').setAttribute('aria-pressed', 'false');
    render();
  });

  $('view-table').addEventListener('click', () => {
    state.view = 'table';
    $('view-table').classList.add('active');
    $('view-table').setAttribute('aria-pressed', 'true');
    $('view-cards').classList.remove('active');
    $('view-cards').setAttribute('aria-pressed', 'false');
    render();
  });

  $('q').addEventListener('input', e => { state.q = e.target.value; state.shown = PAGE; render(); });
  $('severity').addEventListener('change', e => { state.severity = e.target.value; state.shown = PAGE; render(); });
  $('period').addEventListener('change', e => { state.period = e.target.value; state.shown = PAGE; render(); });
  $('sort').addEventListener('change', e => { state.sort = e.target.value; state.shown = PAGE; render(); });
  $('reset-filters').addEventListener('click', resetFilters);
  $('more').addEventListener('click', () => { state.shown += PAGE; render(); });
  $('export-csv').addEventListener('click', exportCsv);

  // Initial load
  const bust = Date.now();
  Promise.all([
    fetch(`incidents.json?t=${bust}`, { cache: 'no-store' }).then(r => {
      if (!r.ok) throw new Error(`HTTP ${r.status} loading incidents.json`);
      return r.json();
    }),
    fetch(`status.json?t=${bust}`, { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).catch(() => null)
  ]).then(([items, status]) => {
    state.all = (Array.isArray(items) ? items : []).filter(i => !i.hidden && i.publishedAt);
    state.status = status;

    const incidents = state.all.filter(i => i.type === 'Incident').length;
    const parts = [`${incidents} incidents, ${state.all.length - incidents} policy & advisory items`];
    if (status?.lastRunAt) parts.push(`last synced ${fmtDateTime(status.lastRunAt)}`);
    $('sync-meta').textContent = parts.join(' · ');

    $('export-csv').disabled = state.all.length === 0;
    updateKpis();
    updateTabCounts();

    if (status?.feeds?.length) {
      const okCount = status.feeds.filter(f => f.ok).length;
      $('feeds-summary').textContent = `Source status for last run (${okCount}/${status.feeds.length} healthy)`;
      $('feed-list').replaceChildren(...status.feeds.map(f => el('li', { className: `feed-item${f.ok ? '' : ' fail'}` },
        el('div', { className: 'feed-name-wrap' },
          el('span', { className: 'feed-dot' }),
          el('span', { className: 'feed-name', textContent: f.name }),
          el('span', { className: 'feed-tier', textContent: TIER_LABELS[f.tier] || TIER_LABELS.other })
        ),
        el('span', {
          className: 'feed-counts',
          textContent: f.ok ? `${f.fetched} fetched · ${f.relevant} hit` : `failed (${f.error})`
        })
      )));
      $('feeds').hidden = false;
    }

    render();
  }).catch(err => {
    const fileHint = location.protocol === 'file:' ? ' Serve the docs/ directory over HTTP rather than opening index.html directly via file://.' : '';
    $('sync-meta').textContent = 'Failed to load public archive.';
    $('results').replaceChildren(el('div', { className: 'state-box state-error' },
      el('h2', { textContent: 'Unable to load incidents.json' }),
      el('p', { textContent: `${err.message}.${fileHint}` })
    ));
  });
})();
