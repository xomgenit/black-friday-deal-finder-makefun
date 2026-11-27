// DealBeacon app logic: search, filters, sorting, deal cards, detail pages.
//
// Routes (hash-based, so the static site needs no server rewrites):
//   #/                 the deal board; accepts ?cat=TVs&store=Amazon&min=40&q=oled
//   #/deal/<id>        one deal, with its evidence and cross-store comparison
//
// window.__shotReady flips true once a view is on screen, so a screenshot
// script knows when to capture.

import { deals, boardMeta } from './data.js';

const appEl = document.getElementById('app');
const searchEl = document.getElementById('search');
const sortEl = document.getElementById('sort');
const storeEl = document.getElementById('store-filter');
const discountEl = document.getElementById('discount-filter');
const verdictEl = document.getElementById('verdict-filter');
const chipsEl = document.getElementById('category-chips');
const countEl = document.getElementById('result-count');
const statsEl = document.getElementById('hero-stats');

const state = {
  query: '',
  category: 'All',
  store: '',
  minDiscount: 0,
  verdict: '',
  sort: 'score',
};

const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const usd = (n) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const percentOff = (d) => Math.round((1 - d.price / d.was) * 100);
const saving = (d) => d.was - d.price;

function verdictBonus(verdict) {
  if (verdict === 'Record low') return 15;
  if (verdict.startsWith('Record low')) return 8;
  if (verdict === 'Strong price') return 5;
  return -15; // Routine sale
}

// A 1-99 blend of the discount size and the verdict: record lows rise,
// routine sales sink. It is a sorting aid, not a price prediction.
function dealScore(d) {
  const raw = percentOff(d) * 1.2 + verdictBonus(d.verdict);
  return Math.max(1, Math.min(99, Math.round(raw)));
}

function verdictClass(verdict) {
  if (verdict === 'Record low') return 'badge-record';
  if (verdict.startsWith('Record low')) return 'badge-small';
  if (verdict === 'Strong price') return 'badge-strong';
  return 'badge-routine';
}

function groupMates(d) {
  if (!d.group) return [];
  return deals.filter((x) => x.group === d.group && x.id !== d.id);
}

function formatChecked(iso) {
  const date = new Date(iso + 'T12:00:00Z');
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function renderHeroStats() {
  const stores = new Set(deals.map((d) => d.store));
  const recordLows = deals.filter((d) => d.verdict.startsWith('Record low')).length;
  const biggest = Math.max(...deals.map(saving));
  statsEl.innerHTML = [
    `<li><b>${deals.length}</b> deals checked</li>`,
    `<li><b>${stores.size}</b> stores</li>`,
    `<li><b>${recordLows}</b> record lows</li>`,
    `<li>biggest saving <b>${usd(biggest)}</b></li>`,
    `<li>checked <b>${formatChecked(boardMeta.checkedOn)}</b></li>`,
  ].join('');
}

function buildFilterOptions() {
  const categories = ['All', ...new Set(deals.map((d) => d.category))];
  chipsEl.innerHTML = categories
    .map((c) => `<button type="button" class="chip" data-cat="${escapeHtml(c)}" aria-pressed="${c === state.category}">${escapeHtml(c)}</button>`)
    .join('');
  const stores = [...new Set(deals.map((d) => d.store))].sort();
  storeEl.innerHTML = '<option value="">All stores</option>' +
    stores.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
}

function applyFilters() {
  const q = state.query.trim().toLowerCase();
  return deals.filter((d) => {
    if (state.category !== 'All' && d.category !== state.category) return false;
    if (state.store && d.store !== state.store) return false;
    if (percentOff(d) < state.minDiscount) return false;
    if (state.verdict && !d.verdict.startsWith(state.verdict)) return false;
    if (q && !`${d.title} ${d.store} ${d.category} ${d.verdict}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

function sortDeals(list) {
  const by = {
    score: (a, b) => dealScore(b) - dealScore(a),
    discount: (a, b) => percentOff(b) - percentOff(a),
    saving: (a, b) => saving(b) - saving(a),
    'price-low': (a, b) => a.price - b.price,
    'price-high': (a, b) => b.price - a.price,
  };
  return [...list].sort(by[state.sort] || by.score);
}

function cardHtml(d) {
  const mates = groupMates(d);
  const compareNote = mates.length
    ? `<span class="compare-note">Also at ${mates.map((m) => escapeHtml(m.store)).join(', ')} — compare inside</span>`
    : '';
  return `<a class="card" href="#/deal/${encodeURIComponent(d.id)}">
    <span class="off">-${percentOff(d)}%</span>
    <span class="cat">${escapeHtml(d.category)}</span>
    <h3>${escapeHtml(d.title)}</h3>
    <span class="store">at <b>${escapeHtml(d.store)}</b></span>
    <span class="prices"><span class="price">${usd(d.price)}</span><span class="was">${usd(d.was)}</span><span class="save">save ${usd(saving(d))}</span></span>
    <span class="meta">
      <span class="badge ${verdictClass(d.verdict)}">${escapeHtml(d.verdict)}</span>
      <span class="score">deal score <b>${dealScore(d)}</b></span>
      ${compareNote}
      <span class="checked">Checked ${formatChecked(d.checked)} · ${escapeHtml(d.source)}</span>
    </span>
  </a>`;
}

function renderBoard() {
  const shown = sortDeals(applyFilters());
  countEl.textContent = shown.length === deals.length
    ? `Showing all ${deals.length} checked deals`
    : `Showing ${shown.length} of ${deals.length} deals`;
  appEl.innerHTML = shown.length
    ? `<div class="grid">${shown.map(cardHtml).join('')}</div>`
    : '<div class="empty">No deal matches those filters. Try clearing one — the board only lists prices a source actually showed.</div>';
  document.title = 'DealBeacon — Black Friday 2026 deal finder';
}

function compareHtml(d) {
  const rows = [d, ...groupMates(d)].sort((a, b) => a.price - b.price);
  if (rows.length < 2) return '';
  const best = rows[0].price;
  const body = rows.map((r) => `<tr${r.price === best ? ' class="best"' : ''}>
      <td>${escapeHtml(r.store)}${r.price === best ? ' <span class="best-tag">CHEAPEST</span>' : ''}</td>
      <td>${usd(r.price)}</td>
      <td>${usd(r.was)}</td>
      <td>-${percentOff(r)}%</td>
      <td><a href="${escapeHtml(r.url)}" target="_blank" rel="noopener">View deal</a></td>
    </tr>`).join('');
  return `<section class="compare">
    <h3>Same product, other stores</h3>
    <table>
      <thead><tr><th>Store</th><th>Price</th><th>Usual</th><th>Off</th><th></th></tr></thead>
      <tbody>${body}</tbody>
    </table>
  </section>`;
}

function renderDetail(d) {
  countEl.textContent = '';
  appEl.innerHTML = `<div class="detail">
    <a class="back" href="#/">← Back to all deals</a>
    <article class="detail-card">
      <span class="cat">${escapeHtml(d.category)} · at ${escapeHtml(d.store)}</span>
      <h2>${escapeHtml(d.title)}</h2>
      <span class="badge ${verdictClass(d.verdict)}">${escapeHtml(d.verdict)}</span>
      <span class="score">deal score <b>${dealScore(d)}</b></span>
      <div class="detail-prices">
        <span class="price">${usd(d.price)}</span>
        <span class="was">${usd(d.was)}</span>
        <span class="off-big">-${percentOff(d)}% · save ${usd(saving(d))}</span>
      </div>
      <dl class="detail-grid">
        <div><dt>Store</dt><dd>${escapeHtml(d.store)}</dd></div>
        <div><dt>Category</dt><dd>${escapeHtml(d.category)}</dd></div>
        <div><dt>Price checked</dt><dd>${formatChecked(d.checked)}</dd></div>
        <div><dt>Where the price was read</dt><dd>${escapeHtml(d.source)}</dd></div>
        ${d.note ? `<div><dt>Good to know</dt><dd>${escapeHtml(d.note)}</dd></div>` : ''}
      </dl>
      <div class="evidence">
        <h3>Is it really a deal?</h3>
        <p>${escapeHtml(d.evidence)}</p>
      </div>
      <a class="cta" href="${escapeHtml(d.url)}" target="_blank" rel="noopener">See it at ${escapeHtml(d.store)} →</a>
      ${compareHtml(d)}
    </article>
  </div>`;
  document.title = `${d.title} — ${usd(d.price)} at ${d.store} | DealBeacon`;
}

function renderMissing() {
  countEl.textContent = '';
  appEl.innerHTML = '<div class="empty">That deal is not on the board. <a href="#/">Back to all deals</a></div>';
  document.title = 'Not found | DealBeacon';
}

function parseHashQuery(hash) {
  const qIndex = hash.indexOf('?');
  if (qIndex === -1) return;
  const params = new URLSearchParams(hash.slice(qIndex + 1));
  if (params.get('cat')) state.category = params.get('cat');
  if (params.get('store')) state.store = params.get('store');
  if (params.get('min')) state.minDiscount = Number(params.get('min')) || 0;
  if (params.get('q')) state.query = params.get('q');
  if (params.get('verdict')) state.verdict = params.get('verdict');
  if (params.get('sort')) state.sort = params.get('sort');
}

function syncControls() {
  searchEl.value = state.query;
  sortEl.value = state.sort;
  storeEl.value = state.store;
  discountEl.value = String(state.minDiscount);
  verdictEl.value = state.verdict;
  chipsEl.querySelectorAll('.chip').forEach((chip) => {
    chip.setAttribute('aria-pressed', String(chip.dataset.cat === state.category));
  });
}

function render() {
  window.__shotReady = false;
  const hash = location.hash || '#/';
  const dealMatch = hash.match(/^#\/deal\/([^/?]+)/);
  document.body.classList.toggle('on-detail', Boolean(dealMatch));
  if (dealMatch) {
    const found = deals.find((d) => d.id === decodeURIComponent(dealMatch[1]));
    if (found) renderDetail(found); else renderMissing();
  } else {
    parseHashQuery(hash);
    syncControls();
    renderBoard();
  }
  window.scrollTo(0, 0);
  requestAnimationFrame(() => { window.__shotReady = true; });
}

function wireControls() {
  searchEl.addEventListener('input', () => { state.query = searchEl.value; renderBoard(); });
  sortEl.addEventListener('change', () => { state.sort = sortEl.value; renderBoard(); });
  storeEl.addEventListener('change', () => { state.store = storeEl.value; renderBoard(); });
  discountEl.addEventListener('change', () => { state.minDiscount = Number(discountEl.value) || 0; renderBoard(); });
  verdictEl.addEventListener('change', () => { state.verdict = verdictEl.value; renderBoard(); });
  chipsEl.addEventListener('click', (event) => {
    const chip = event.target.closest('.chip');
    if (!chip) return;
    state.category = chip.dataset.cat;
    syncControls();
    renderBoard();
  });
  document.getElementById('clear-filters').addEventListener('click', () => {
    Object.assign(state, { query: '', category: 'All', store: '', minDiscount: 0, verdict: '', sort: 'score' });
    syncControls();
    renderBoard();
  });
}

buildFilterOptions();
renderHeroStats();
wireControls();
window.addEventListener('hashchange', render);
render();
