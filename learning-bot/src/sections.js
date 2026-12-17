// Stage 6: Live Like Polling Brain (structured JSON + open 12-month projection math)
// Zero links-only UI, zero iframes, zero Wikipedia, zero /api/metrics, zero prohibited YouTube-derived metrics.

export const LIVE_SECTIONS = [
  { id: 'projections', label: '12-Month Projections & Backtest', needsQuery: true, placeholder: 'Country (e.g. Brazil, Portugal, United States)', defaultQuery: 'Brazil' },
  { id: 'share-bars', label: 'Market Share Bars (Top 3 Indexes)', needsQuery: true, placeholder: 'Country (e.g. Brazil, United States, Japan)', defaultQuery: 'Brazil' },
  { id: 'worldwide', label: 'Worldwide Live Snapshot', needsQuery: false },
  { id: 'gaming', label: 'Gaming Live Data', needsQuery: false },
  { id: 'news', label: 'News by Country', needsQuery: true, placeholder: 'Country (e.g. Brazil, Portugal, UK)', defaultQuery: 'Brazil' },
  { id: 'education', label: 'Education & GDP Context', needsQuery: true, placeholder: 'Country (e.g. Brazil, Portugal, Japan)', defaultQuery: 'Brazil' },
  { id: 'music', label: 'Music Charts & Live Data', needsQuery: false },
  { id: 'trending', label: 'Trending Snapshot', needsQuery: false },
];

export const PROHIBITED_KEYS = new Set([
  'views_per_hour',
  'views_per_day',
  'like_rate',
  'comment_rate',
  'engagement_rate',
  'earnings_usd',
  'estimated_earnings',
  'avg_views_per_video',
  'formulas',
]);

export function sanitizeStructuredJson(value) {
  if (Array.isArray(value)) return value.map(sanitizeStructuredJson);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (PROHIBITED_KEYS.has(k.toLowerCase())) continue;
      out[k] = sanitizeStructuredJson(v);
    }
    return out;
  }
  return value;
}

const fmtNum = (n) => {
  if (typeof n !== 'number' || !Number.isFinite(n)) return String(n ?? '—');
  if (Math.abs(n) >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (Math.abs(n) >= 10_000) return Math.round(n).toLocaleString('en-US');
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
};

export function mountSections({ picker, content, invoke, onResize, onNotice }) {
  picker.textContent = '';
  for (const s of LIVE_SECTIONS) {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = s.label;
    picker.appendChild(opt);
  }

  let currentQuery = LIVE_SECTIONS[0].defaultQuery;
  let requestSeq = 0;

  async function loadSection(sectionId, query) {
    const spec = LIVE_SECTIONS.find((s) => s.id === sectionId) || LIVE_SECTIONS[0];
    const seq = ++requestSeq;
    content.textContent = '';

    const card = document.createElement('div');
    card.className = 'section-card';

    if (spec.needsQuery) {
      const form = document.createElement('form');
      form.className = 'section-filter';
      const input = document.createElement('input');
      input.value = query ?? spec.defaultQuery ?? '';
      input.placeholder = spec.placeholder || 'Query…';
      const btn = document.createElement('button');
      btn.type = 'submit';
      btn.className = 'primary-sm';
      btn.textContent = 'Query';
      form.append(input, btn);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        currentQuery = input.value.trim() || spec.defaultQuery || '';
        loadSection(spec.id, currentQuery);
      });
      card.appendChild(form);
    }

    const statusEl = document.createElement('p');
    statusEl.className = 'empty-hint';
    statusEl.textContent = `Fetching live ${spec.label}…`;
    card.appendChild(statusEl);
    content.appendChild(card);
    onResize?.();

    try {
      const raw = await invoke('live_section', {
        section: spec.id,
        query: spec.needsQuery ? (query ?? spec.defaultQuery ?? '') : '',
      });
      if (seq !== requestSeq) return;
      const data = sanitizeStructuredJson(raw);
      statusEl.remove();
      renderPayload(card, spec.id, data);
      onNotice?.(`Loaded live ${spec.label} (${data.country || data.source || 'Like Polling'})`);
    } catch (err) {
      if (seq !== requestSeq) return;
      statusEl.textContent = `Live query failed: ${typeof err === 'string' ? err : err?.message || 'Unknown error'}`;
    }
    onResize?.();
  }

  function renderPayload(card, sectionId, data) {
    if (sectionId === 'projections') {
      renderProjections(card, data);
      return;
    }
    if (sectionId === 'share-bars') {
      renderShareBars(card, data);
      return;
    }
    if (sectionId === 'news' && Array.isArray(data.history)) {
      renderNewsHistory(card, data);
      return;
    }
    renderGenericJson(card, data);
  }

  function renderProjections(card, data) {
    const kpis = document.createElement('div');
    kpis.className = 'kpi-grid';
    const bt = data.backtest;
    const mae = bt?.mean_abs_error ?? bt?.mae;
    const inBandPct = bt?.inside_band_pct ?? bt?.in_band_pct;
    addKpi(kpis, 'Subject', data.subject || data.country || '—');
    addKpi(kpis, 'History Months', String(data.history_months ?? 0));
    addKpi(
      kpis,
      '12m Backtest MAE',
      bt && mae != null ? `${fmtNum(mae)} (${bt.months_tested}m)` : 'Needs 24m+ history',
    );
    addKpi(
      kpis,
      'In Empirical Band',
      bt && inBandPct != null ? `${Number(inBandPct).toFixed(0)}%` : '—',
    );
    card.appendChild(kpis);

    const macro = data.macro || data.gdp;
    if (macro && typeof macro === 'object') {
      const gdpNote = document.createElement('p');
      gdpNote.className = 'method-note';
      const parts = [];
      if (macro.gdp_usd != null) parts.push(`GDP: $${fmtNum(macro.gdp_usd)}`);
      if (macro.gdp_growth_pct != null) parts.push(`GDP Growth: ${fmtNum(macro.gdp_growth_pct)}%`);
      if (macro.year != null) parts.push(`Year: ${macro.year}`);
      if (parts.length) {
        gdpNote.textContent = `World Bank WDI · ${parts.join(' · ')}`;
        card.appendChild(gdpNote);
      }
    }

    const forecast = Array.isArray(data.forecast) ? data.forecast : [];
    if (forecast.length) {
      card.appendChild(
        buildTable(
          ['Month', 'Projected', 'Low Band', 'High Band'],
          forecast.map((f) => [
            String(f.date || f.month || '').slice(0, 7),
            fmtNum(f.value ?? f.projected),
            fmtNum(f.low ?? f.band_min),
            fmtNum(f.high ?? f.band_max),
          ]),
        ),
      );
    }

    if (data.method) {
      const note = document.createElement('p');
      note.className = 'method-note';
      note.textContent = `Open math: ${data.method}`;
      card.appendChild(note);
    }
  }

  function renderShareBars(card, data) {
    const payload = data.data || data;
    const items = Array.isArray(payload.video)
      ? payload.video
      : Array.isArray(payload.indexes)
        ? payload.indexes
        : Array.isArray(payload.bars)
          ? payload.bars
          : Array.isArray(payload.items)
            ? payload.items
            : [];

    const kpis = document.createElement('div');
    kpis.className = 'kpi-grid';
    addKpi(kpis, 'Country', data.country || payload.country || '—');
    addKpi(kpis, 'Categories', String(items.length || Object.keys(payload).length));
    card.appendChild(kpis);

    if (items.length) {
      const total = items.reduce((sum, it) => sum + (Number(it.count) || 0), 0);
      const rows = items.slice(0, 10).map((it) => [
        it.label || it.name || it.index || it.symbol || '—',
        it.count != null
          ? `${it.count}${total ? ` (${((it.count / total) * 100).toFixed(0)}%)` : ''}`
          : it.share_pct != null
            ? `${fmtNum(it.share_pct)}%`
            : fmtNum(it.value ?? it.price ?? it.market_cap),
        it.ticker || it.symbol || it.source || 'Live Like Polling',
      ]);
      card.appendChild(buildTable(['Category / Index', 'Share / Count', 'Source'], rows));
    } else {
      renderGenericJson(card, data);
    }
  }

  function renderNewsHistory(card, data) {
    const hist = data.history.slice(-12).reverse();
    const kpis = document.createElement('div');
    kpis.className = 'kpi-grid';
    addKpi(kpis, 'Country', data.country || '—');
    addKpi(kpis, 'Months Loaded', String(data.history.length));
    card.appendChild(kpis);
    card.appendChild(
      buildTable(
        ['Month', 'Article Volume', 'Source'],
        hist.map((h) => [h.month, fmtNum(h.value), 'Like Polling Supabase']),
      ),
    );
  }

  function renderGenericJson(card, data) {
    const payload = data.data ?? data;
    const kpis = document.createElement('div');
    kpis.className = 'kpi-grid';
    addKpi(kpis, 'Source', data.source || 'likepolling.com');
    const topKeys = payload && typeof payload === 'object' ? Object.keys(payload) : [];
    addKpi(kpis, 'Fields', String(topKeys.length));
    card.appendChild(kpis);

    const extractRecordArray = (obj) => {
      if (Array.isArray(obj)) return obj;
      if (!obj || typeof obj !== 'object') return null;
      const preferred = ['videos', 'articles', 'items', 'games', 'countries', 'topics', 'records', 'channels', 'rows', 'data'];
      for (const key of preferred) {
        if (Array.isArray(obj[key]) && obj[key].length && typeof obj[key][0] === 'object') {
          return obj[key];
        }
      }
      for (const val of Object.values(obj)) {
        if (Array.isArray(val) && val.length && typeof val[0] === 'object') {
          return val;
        }
      }
      return null;
    };

    const records = extractRecordArray(payload);
    if (records && records.length) {
      addKpi(kpis, 'Records', String(records.length));
      if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
        let added = 0;
        for (const [k, v] of Object.entries(payload)) {
          if (added >= 2) break;
          if (v !== null && v !== undefined && typeof v !== 'object' && String(v).trim()) {
            addKpi(kpis, k.replace(/_/g, ' '), typeof v === 'number' ? fmtNum(v) : String(v).slice(0, 28));
            added += 1;
          }
        }
      }
      const rows = records.slice(0, 15).map((item) => {
        if (!item || typeof item !== 'object') return [String(item ?? '—'), '—', '—'];
        const primary = item.title || item.name || item.headline || item.country || item.label || item.topic;
        const secondary = item.channel || item.channelTitle || item.source || item.publisher || item.category || item.country || item.code;
        const metric = item.views ?? item.viewCount ?? item.count ?? item.score ?? item.value ?? item.publishedAt ?? item.date;
        if (primary !== undefined || secondary !== undefined || metric !== undefined) {
          return [
            String(primary ?? '—').slice(0, 64),
            String(secondary ?? '—').slice(0, 32),
            typeof metric === 'number' ? fmtNum(metric) : String(metric ?? '—').slice(0, 24),
          ];
        }
        const vals = Object.entries(item)
          .filter(([, v]) => typeof v !== 'object' || v === null)
          .slice(0, 3);
        return [
          String(vals[0]?.[1] ?? '—').slice(0, 64),
          String(vals[1]?.[1] ?? '—').slice(0, 32),
          String(vals[2]?.[1] ?? '—').slice(0, 24),
        ];
      });
      card.appendChild(buildTable(['Title / Item', 'Source / Group', 'Value / Date'], rows));
      return;
    }

    const rows = [];
    if (payload && typeof payload === 'object') {
      for (const [k, v] of Object.entries(payload)) {
        if (Array.isArray(v)) {
          rows.push([k, `${v.length} records`, sampleArray(v)]);
        } else if (v && typeof v === 'object') {
          rows.push([k, `${Object.keys(v).length} keys`, Object.keys(v).slice(0, 3).join(', ')]);
        } else {
          rows.push([k, typeof v === 'number' ? fmtNum(v) : String(v ?? '—'), 'live JSON']);
        }
      }
    }
    if (rows.length) {
      card.appendChild(buildTable(['Field', 'Value', 'Summary'], rows.slice(0, 14)));
    } else {
      const p = document.createElement('p');
      p.className = 'empty-hint';
      p.textContent = 'No structured records returned for this query.';
      card.appendChild(p);
    }
  }

  function sampleArray(arr) {
    const first = arr[0];
    if (!first) return 'empty';
    if (typeof first === 'string' || typeof first === 'number') {
      return arr.slice(0, 3).join(', ');
    }
    if (typeof first === 'object') {
      return first.name || first.title || first.country || first.month || Object.keys(first).slice(0, 2).join(', ');
    }
    return '';
  }

  function addKpi(grid, label, value) {
    const box = document.createElement('div');
    box.className = 'kpi';
    const sm = document.createElement('small');
    sm.textContent = label;
    const st = document.createElement('strong');
    st.textContent = value;
    box.append(sm, st);
    grid.appendChild(box);
  }

  function buildTable(headers, rows) {
    const wrap = document.createElement('div');
    wrap.className = 'data-table-wrap';
    const table = document.createElement('table');
    table.className = 'data-table';
    const thead = document.createElement('thead');
    const trh = document.createElement('tr');
    for (const h of headers) {
      const th = document.createElement('th');
      th.textContent = h;
      trh.appendChild(th);
    }
    thead.appendChild(trh);
    const tbody = document.createElement('tbody');
    for (const r of rows) {
      const tr = document.createElement('tr');
      for (const cell of r) {
        const td = document.createElement('td');
        td.textContent = String(cell ?? '—');
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.append(thead, tbody);
    wrap.appendChild(table);
    return wrap;
  }

  picker.addEventListener('change', () => {
    const spec = LIVE_SECTIONS.find((s) => s.id === picker.value) || LIVE_SECTIONS[0];
    currentQuery = spec.defaultQuery || '';
    loadSection(spec.id, currentQuery);
  });

  return {
    ensureLoaded() {
      if (!content.childElementCount) {
        loadSection(picker.value || LIVE_SECTIONS[0].id, currentQuery);
      }
    },
    reload() {
      const spec = LIVE_SECTIONS.find((s) => s.id === picker.value) || LIVE_SECTIONS[0];
      loadSection(spec.id, currentQuery);
    },
  };
}
