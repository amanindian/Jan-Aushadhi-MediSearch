/* ============================================================
   Jan Aushadhi MediSearch — application logic
   Search (name / drug code / brand / composition / uses...),
   drug-code default sort, expandable full monographs, favourites,
   recent searches, suggestions, theme, print/share, insights dashboard.
   ============================================================ */

(function () {
    'use strict';

    // ---------- data ----------
    const META = MEDISEARCH_DATA.meta;
    const MEDICINES = MEDISEARCH_DATA.products;
    const BY_CODE = new Map(MEDICINES.map(m => [m.code, m]));

    // Decode any HTML entities baked into the dataset so text like 10's renders
    // as a real apostrophe everywhere (cards, print sheet, share text, exports).
    function decodeEntities(s) {
        return String(s)
            .replace(/&#0*39;|&#x0*27;|&apos;/gi, "'")
            .replace(/&quot;|&#0*34;|&#x0*22;/gi, '"')
            .replace(/&nbsp;/gi, ' ')
            .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
            .replace(/&amp;/g, '&');
    }
    function decodeApos(s) {
        // For HTML fields (m.how) only decode apostrophe entities — keep markup entities intact
        return String(s).replace(/&#0*39;|&#x0*27;|&apos;/gi, "'");
    }
    const TEXT_FIELDS = ['name', 'comp', 'dose', 'warn', 'store', 'unit', 'form', 'cat', 'group', 'brandHint'];
    MEDICINES.forEach(m => {
        TEXT_FIELDS.forEach(k => { if (typeof m[k] === 'string') m[k] = decodeEntities(m[k]); });
        if (Array.isArray(m.brands)) m.brands = m.brands.map(b => decodeEntities(b));
        if (Array.isArray(m.uses)) m.uses = m.uses.map(u => decodeEntities(u));
        if (Array.isArray(m.side)) m.side = m.side.map(s => decodeEntities(s));
        if (typeof m.how === 'string') m.how = decodeApos(m.how);
    });

    // precompute a single lowercase search string per product (once)
    MEDICINES.forEach(m => {
        m._q = [
            m.name, m.code, (m.brands || []).join(' '), m.comp, m.group,
            (m.uses || []).join(' '), (m.side || []).join(' '), m.dose,
            m.warn, m.store, m.unit, m.form, m.cat
        ].join(' ').toLowerCase();
    });

    // ---------- state ----------
    let currentQuery = '';
    let queryWords = [];
    let activeCategory = null;      // 'Medicine' | 'Surgical' | 'Medical Device' | 'Nutraceutical / Wellness'
    let activeForm = '';
    let activePrice = '';
    let currentSort = 'code';       // default sort: drug code
    let currentPage = 1;
    const ITEMS_PER_PAGE = 100;
    const expandedCards = new Set();
    let recentSearches = [];
    let favorites = [];
    let currentTheme = 'dark';
    let insightsBuilt = false;

    const CATS = [
        { key: 'Medicine', icon: 'fa-pills', label: 'Medicine' },
        { key: 'Surgical', icon: 'fa-kit-medical', label: 'Surgical' },
        { key: 'Medical Device', icon: 'fa-heart-pulse', label: 'Medical Device' },
        { key: 'Nutraceutical / Wellness', icon: 'fa-leaf', label: 'Wellness' },
    ];
    const CAT_COLORS = {
        'Medicine': '#10b981',
        'Surgical': '#38bdf8',
        'Medical Device': '#8b5cf6',
        'Nutraceutical / Wellness': '#f59e0b',
    };
    const CAT_LABELS = {
        'Medicine': 'Medicine',
        'Surgical': 'Surgical',
        'Medical Device': 'Medical Device',
        'Nutraceutical / Wellness': 'Wellness',
    };

    // ---------- helpers ----------
    function $(id) { return document.getElementById(id); }

    function escapeHtml(str) {
        if (str == null) return '';
        // Note: apostrophes are intentionally NOT escaped — every attribute in this
        // codebase is double-quoted, and escaping them produced visible 10&#39;s artifacts.
        return String(str)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function highlight(text, words) {
        const escaped = escapeHtml(text);
        if (!words || !words.length) return escaped;
        let out = escaped;
        words.forEach(w => {
            if (!w) return;
            const safe = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            out = out.replace(new RegExp(`(${safe})`, 'gi'), '<mark>$1</mark>');
        });
        return out;
    }

    function inr(n) {
        return Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function stripTags(html) {
        const d = document.createElement('div');
        d.innerHTML = html || '';
        return d.textContent || '';
    }

    function priceTag(m) {
        if (m.mrp == null) return '<span class="tag" style="background:rgba(245,158,11,.12);color:var(--danger)">MRP: verify</span>';
        return `<span class="tag tag-price"><i class="fa-solid fa-indian-rupee-sign text-[10px]"></i> ${inr(m.mrp)}</span>`;
    }

    function rxTag(m) {
        if (m.rx === true) return '<span class="tag tag-rx">Rx</span>';
        if (m.rx === false) return '<span class="tag tag-otc">OTC</span>';
        return '';
    }

    function brandFront(m, words) {
        if (m.brands && m.brands.length) {
            const shown = m.brands.slice(0, 3).join(' \u00b7 ');
            const extra = m.brands.length > 3 ? ` +${m.brands.length - 3}` : '';
            return `<span class="brand-badge" title="Branded equivalents: ${escapeHtml(m.brands.join(', '))}"><i class="fa-solid fa-signature"></i> ${highlight(shown, words)}${extra}</span>`;
        }
        if (m.brandHint) return '<span class="brand-badge" title="No branded equivalents listed in the master list"><i class="fa-solid fa-signature"></i> Equivalent: verify at pharmacy</span>';
        return '';
    }

    // ---------- toast ----------
    let toastTimer = null;
    function showToast(msg) {
        const toast = $('toast');
        $('toastMsg').textContent = msg;
        toast.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.classList.remove('show'), 3000);
    }

    // ---------- theme ----------
    function applyTheme(theme) {
        currentTheme = theme;
        document.body.dataset.theme = theme;
        const icon = $('themeToggleIcon');
        const label = $('themeToggleLabel');
        if (icon) icon.className = theme === 'dark' ? 'fa-solid fa-moon' : 'fa-solid fa-sun';
        if (label) label.textContent = theme === 'dark' ? 'Dark' : 'Light';
        try { localStorage.setItem('theme', theme); } catch (e) { }
    }
    function toggleTheme() {
        applyTheme(currentTheme === 'dark' ? 'light' : 'dark');
        showToast(`Switched to ${currentTheme} theme`);
    }

    // ---------- recent searches ----------
    function loadRecentSearches() {
        try { recentSearches = JSON.parse(localStorage.getItem('recentSearches') || '[]').slice(0, 8); }
        catch (e) { recentSearches = []; }
    }
    function addRecentSearch(term) {
        const v = term.trim();
        if (!v) return;
        recentSearches = [v, ...recentSearches.filter(t => t.toLowerCase() !== v.toLowerCase())].slice(0, 8);
        try { localStorage.setItem('recentSearches', JSON.stringify(recentSearches)); } catch (e) { }
        renderRecentSearches();
    }
    function renderRecentSearches() {
        const box = $('recentSearches');
        if (!box) return;
        if (!recentSearches.length) { box.innerHTML = ''; return; }
        box.innerHTML = recentSearches.map(t =>
            `<button class="recent-search-chip" data-recent="${escapeHtml(t)}"><i class="fa-solid fa-clock-rotate-left"></i> ${escapeHtml(t)}</button>`
        ).join('');
    }

    // ---------- favorites ----------
    function loadFavorites() {
        try { favorites = JSON.parse(localStorage.getItem('favoriteMedicines') || '[]'); }
        catch (e) { favorites = []; }
    }
    function saveFavorites() {
        try { localStorage.setItem('favoriteMedicines', JSON.stringify(favorites)); } catch (e) { }
    }
    function toggleFavorite(code) {
        if (favorites.includes(code)) {
            favorites = favorites.filter(c => c !== code);
            showToast('Removed from saved medicines');
        } else {
            favorites.push(code);
            showToast(savedVisible
                ? 'Added to your Saved Medicines'
                : 'Saved — open the "Saved" button in the top bar to view');
        }
        saveFavorites();
        renderFavoritesSection();
        renderResults();
    }

    function updateSavedBadge() {
        const badge = $('savedCountBadge');
        const countEl = $('savedSectionCount');
        if (badge) {
            badge.textContent = favorites.length;
            badge.classList.toggle('hidden', favorites.length === 0);
        }
        if (countEl) countEl.textContent = favorites.length ? `(${favorites.length})` : '';
    }

    function renderFavoritesSection() {
        const box = $('favoriteMedicines');
        if (!box) return;
        const saved = favorites.map(c => BY_CODE.get(c)).filter(Boolean);
        updateSavedBadge();
        if (!saved.length) {
            box.innerHTML = '<div class="rounded-2xl border border-[var(--border)] bg-[var(--card)]/70 p-4 text-sm text-[var(--muted)]">Save medicines to build your personal shortlist — tap the heart on any card.</div>';
            return;
        }
        box.innerHTML = saved.map(m => `
            <div class="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4">
                <div class="flex items-center justify-between mb-3">
                    <span class="drug-code-badge">CODE ${m.code}</span>
                    <span class="text-xs text-[var(--rose)]"><i class="fa-solid fa-heart"></i> Saved</span>
                </div>
                <h4 class="font-semibold text-sm leading-snug">${escapeHtml(m.name)}</h4>
                <p class="text-xs text-[var(--muted)] mt-2">${escapeHtml(m.brands && m.brands.length ? 'Brands: ' + m.brands.slice(0, 3).join(', ') : m.group)}</p>
                <div class="flex items-center justify-between mt-4">
                    <span class="text-sm font-semibold">${m.mrp == null ? 'Verify MRP' : 'Rs.' + inr(m.mrp)}</span>
                    <button class="related-chip" data-open-code="${m.code}">View</button>
                </div>
            </div>
        `).join('');
    }

    // ---------- filters ----------
    function buildCategoryPills() {
        const box = $('categoryPills');
        const counts = META.cats;
        let html = `<button class="pill active" data-cat="all"><i class="fa-solid fa-layer-group text-[11px]"></i> All <span class="pill-count">${META.count.toLocaleString('en-IN')}</span></button>`;
        CATS.forEach(c => {
            const n = counts[c.key] || 0;
            html += `<button class="pill" data-cat="${c.key}"><i class="fa-solid ${c.icon} text-[11px]"></i> ${c.label} <span class="pill-count">${n.toLocaleString('en-IN')}</span></button>`;
        });
        box.innerHTML = html;
        box.addEventListener('click', e => {
            const btn = e.target.closest('.pill');
            if (!btn) return;
            setCategory(btn.dataset.cat === 'all' ? null : btn.dataset.cat);
        });
    }

    function buildFormFilter() {
        const sel = $('formFilter');
        const forms = Object.entries(META.forms).filter(([f, n]) => n >= 12).slice(0, 22);
        forms.forEach(([f, n]) => {
            const o = document.createElement('option');
            o.value = f; o.textContent = `${f} (${n})`;
            sel.appendChild(o);
        });
        sel.addEventListener('change', () => {
            activeForm = sel.value;
            currentPage = 1;
            expandedCards.clear();
            renderResults();
            updateStats();
        });
    }

    function setCategory(cat) {
        activeCategory = cat;
        currentPage = 1;
        expandedCards.clear();
        document.querySelectorAll('#categoryPills .pill').forEach(p => {
            p.classList.toggle('active', cat === null ? p.dataset.cat === 'all' : p.dataset.cat === cat);
        });
        renderResults();
        updateStats();
    }

    function setSort(sort) {
        currentSort = sort;
        currentPage = 1;
        document.querySelectorAll('.sort-btn').forEach(b => {
            b.classList.toggle('active', b.dataset.sort === sort);
        });
        renderResults();
        updateStats();
    }

    // ---------- search & filter ----------
    function getFilteredMedicines() {
        let results = MEDICINES;

        if (activeCategory) results = results.filter(m => m.cat === activeCategory);
        if (activeForm) results = results.filter(m => m.form === activeForm);

        if (activePrice) {
            const cap = { u10: 10, u25: 25, u50: 50, u100: 100 }[activePrice];
            if (cap) results = results.filter(m => m.mrp != null && m.mrp < cap);
            else results = results.filter(m => m.mrp != null && m.mrp >= 100);
        }

        if (currentQuery) {
            results = results.filter(m => queryWords.every(w => m._q.includes(w)));
        }

        switch (currentSort) {
            case 'name':
                results = [...results].sort((a, b) => a.name.localeCompare(b.name));
                break;
            case 'price-asc':
                results = [...results].sort((a, b) => (a.mrp ?? 1e9) - (b.mrp ?? 1e9));
                break;
            case 'price-desc':
                results = [...results].sort((a, b) => (b.mrp ?? -1) - (a.mrp ?? -1));
                break;
            case 'code':
            default:
                results = [...results].sort((a, b) => (a.code ?? 1e9) - (b.code ?? 1e9));
                break;
        }
        return results;
    }

    // ---------- rendering ----------
    function getPaginatedResults(results) {
        const totalPages = Math.max(1, Math.ceil(results.length / ITEMS_PER_PAGE));
        if (currentPage > totalPages) currentPage = totalPages;
        const start = (currentPage - 1) * ITEMS_PER_PAGE;
        return { pageResults: results.slice(start, start + ITEMS_PER_PAGE), totalPages };
    }

    function renderPagination(totalResults) {
        const top = $('paginationControlsTop');
        const bottom = $('paginationControls');
        const totalPages = Math.max(1, Math.ceil(totalResults / ITEMS_PER_PAGE));
        if (totalPages <= 1) { top.innerHTML = ''; bottom.innerHTML = ''; return; }

        const maxVisible = 7;
        let startPage = Math.max(1, currentPage - 3);
        let endPage = Math.min(totalPages, startPage + maxVisible - 1);
        if (endPage - startPage + 1 < maxVisible) startPage = Math.max(1, endPage - maxVisible + 1);
        const pages = [];
        for (let i = startPage; i <= endPage; i++) pages.push(i);

        const markup = `
            <div class="flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--card)]/80 px-3 py-3 backdrop-blur">
                <button class="page-btn rounded-lg border border-[var(--border)] px-3 py-2 text-sm ${currentPage === 1 ? 'opacity-50 cursor-not-allowed' : 'hover:bg-[var(--bg2)]'}" ${currentPage === 1 ? 'disabled' : ''} data-page="${currentPage - 1}">
                    <i class="fa-solid fa-chevron-left mr-1"></i> Prev
                </button>
                ${pages.map(p => `
                    <button class="page-btn min-w-10 rounded-lg border px-3 py-2 text-sm ${p === currentPage ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--fg)]' : 'border-[var(--border)] hover:bg-[var(--bg2)]'}" data-page="${p}">${p}</button>
                `).join('')}
                <button class="page-btn rounded-lg border border-[var(--border)] px-3 py-2 text-sm ${currentPage === totalPages ? 'opacity-50 cursor-not-allowed' : 'hover:bg-[var(--bg2)]'}" ${currentPage === totalPages ? 'disabled' : ''} data-page="${currentPage + 1}">
                    Next <i class="fa-solid fa-chevron-right ml-1"></i>
                </button>
            </div>`;
        top.innerHTML = markup;
        bottom.innerHTML = markup;
    }

    function changePage(page) {
        currentPage = page;
        renderResults();
        updateStats();
        $('resultsSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function relatedMedicines(m) {
        const words = m.name.toLowerCase().split(/\s+/).filter(w => w.length > 4);
        const scored = [];
        for (const item of MEDICINES) {
            if (item.code === m.code) continue;
            let s = 0;
            if (item.group === m.group) s += 2;
            for (const w of words) { if (item._q.includes(w)) { s += 1; break; } }
            if (s >= 2) scored.push([s, item]);
        }
        scored.sort((a, b) => b[0] - a[0] || a[1].code - b[1].code);
        return scored.slice(0, 4).map(x => x[1]);
    }

    function buildDetails(m) {
        const q = queryWords;
        const brandChips = (m.brands && m.brands.length)
            ? m.brands.map(b => `<span class="brand-chip">${highlight(b, q)}</span>`).join('')
            : '<span class="text-sm text-[var(--muted)]">No branded equivalents listed in the master list — verify at your pharmacy.</span>';
        const sideTags = (m.side && m.side.length)
            ? m.side.map(s => `<span class="side-effect-tag">${highlight(s, q)}</span>`).join('')
            : '<span class="text-sm text-[var(--muted)]">See pack insert.</span>';
        const useChips = (m.uses && m.uses.length)
            ? m.uses.map(u => `<span class="tag tag-group">${highlight(u, q)}</span>`).join(' ')
            : '';
        const related = relatedMedicines(m);

        const googleUrl = `https://www.google.com/search?q=${encodeURIComponent(m.name + ' medicine uses dosage side effects')}`;
        const saved = favorites.includes(m.code);

        return `
            <div class="border-t border-white/5 pt-4">
                <div class="detail-row">
                    <span class="detail-label"><i class="fa-solid fa-flask"></i> Composition</span>
                    <span class="detail-value">${m.comp ? highlight(m.comp, q) : '<span class="text-[var(--muted)]">See pack label</span>'}</span>
                </div>
                <div class="detail-row">
                    <span class="detail-label"><i class="fa-solid fa-signature"></i> Branded Equivalents</span>
                    <span class="detail-value">${brandChips}</span>
                </div>
                <div class="detail-row">
                    <span class="detail-label"><i class="fa-solid fa-gears"></i> How it works</span>
                    <span class="detail-value how-full">${m.how}</span>
                </div>
                ${m.dose ? `
                <div class="detail-row">
                    <span class="detail-label"><i class="fa-solid fa-clock-rotate-left"></i> Dosage &amp; How to Take</span>
                    <span class="detail-value">${highlight(m.dose, q)}</span>
                </div>` : ''}
                <div class="detail-row">
                    <span class="detail-label"><i class="fa-solid fa-triangle-exclamation"></i> Side Effects</span>
                    <span class="detail-value">${sideTags}</span>
                </div>
                ${m.warn ? `
                <div class="detail-row">
                    <span class="detail-label"><i class="fa-solid fa-ban"></i> Warnings</span>
                    <span class="detail-value"><span class="warn-box">${highlight(m.warn, q)}</span></span>
                </div>` : ''}
                ${m.store ? `
                <div class="detail-row">
                    <span class="detail-label"><i class="fa-solid fa-temperature-low"></i> Storage</span>
                    <span class="detail-value"><span class="store-box">${highlight(m.store, q)}</span></span>
                </div>` : ''}
                ${useChips ? `
                <div class="detail-row">
                    <span class="detail-label"><i class="fa-solid fa-stethoscope"></i> Use For</span>
                    <span class="detail-value">${useChips}</span>
                </div>` : ''}
                <div class="detail-row">
                    <span class="detail-label"><i class="fa-solid fa-box"></i> Pack / MRP</span>
                    <span class="detail-value">${highlight(m.unit, q)} &nbsp;&middot;&nbsp; <span class="font-semibold text-[var(--accent2)]">${m.mrp == null ? 'Verify at Janaushadhi Kendra' : 'Rs. ' + inr(m.mrp)}</span></span>
                </div>
                <div class="mt-4 flex flex-wrap gap-3">
                    <a href="${googleUrl}" target="_blank" rel="noopener noreferrer" class="search-online-btn">
                        <i class="fa-brands fa-google"></i> Search on Google
                    </a>
                    <a href="https://www.webmd.com/search/search_results/default.aspx?query=${encodeURIComponent(m.name)}" target="_blank" rel="noopener noreferrer" class="search-online-btn">
                        <i class="fa-solid fa-book-medical"></i> WebMD
                    </a>
                    <a href="https://www.drugs.com/search.php?searchterm=${encodeURIComponent(m.name)}" target="_blank" rel="noopener noreferrer" class="search-online-btn">
                        <i class="fa-solid fa-capsules"></i> Drugs.com
                    </a>
                    <button class="search-online-btn" data-print="${m.code}">
                        <i class="fa-solid fa-print"></i> Print / Download
                    </button>
                    <button class="search-online-btn" data-share="${m.code}">
                        <i class="fa-solid fa-share"></i> Share
                    </button>
                    <button class="favorite-btn ${saved ? 'active' : ''}" data-fav="${m.code}">
                        <i class="${saved ? 'fa-solid' : 'fa-regular'} fa-heart"></i>
                        ${saved ? 'Saved' : 'Save'}
                    </button>
                </div>
                ${related.length ? `
                <div class="mt-4 rounded-xl border border-[var(--border)] bg-[var(--bg2)] p-3">
                    <p class="text-xs uppercase tracking-[0.2em] text-[var(--muted)] mb-2">Related Medicines</p>
                    <div class="flex flex-wrap gap-2">
                        ${related.map(r => `<button class="related-chip" data-open-code="${r.code}">${escapeHtml(r.name.length > 58 ? r.name.slice(0, 58) + '…' : r.name)}</button>`).join('')}
                    </div>
                </div>` : ''}
            </div>`;
    }

    function createMedCard(m, index) {
        const card = document.createElement('div');
        card.className = 'med-card' + (expandedCards.has(m.code) ? ' expanded' : '');
        card.style.animationDelay = `${Math.min(index * 25, 250)}ms`;
        card.setAttribute('role', 'article');
        card.dataset.code = m.code;
        card.setAttribute('aria-label', m.name);

        const q = queryWords;
        const usesLine = (m.uses && m.uses.length) ? m.uses.join(' · ') : (m.group || '');
        const isOpen = expandedCards.has(m.code);

        card.innerHTML = `
            <div class="flex items-start justify-between gap-4">
                <div class="flex-1 min-w-0">
                    <div class="flex flex-wrap items-center gap-2 mb-2">
                        <span class="drug-code-badge">CODE ${m.code}</span>
                        ${brandFront(m, q)}
                        <span class="tag tag-group">${highlight(CAT_LABELS[m.cat] || m.cat, q)}</span>
                        ${priceTag(m)}
                        ${rxTag(m)}
                        <span class="text-xs text-[var(--muted)]">${highlight(m.unit, q)}</span>
                    </div>
                    <h3 class="font-display font-semibold text-base sm:text-lg leading-snug mb-1">${highlight(m.name, q)}</h3>
                    <p class="text-sm text-[var(--muted)] leading-relaxed line-clamp-2">${highlight(usesLine, q)}</p>
                    ${m.comp ? `<p class="text-xs text-[var(--muted)] mt-1.5"><i class="fa-solid fa-flask text-[10px] mr-1 text-[var(--accent)]"></i>${highlight(m.comp, q)}</p>` : ''}
                </div>
                <div class="flex-shrink-0 mt-1">
                    <i class="fa-solid fa-chevron-down expand-icon text-[var(--muted)] text-sm"></i>
                </div>
            </div>
            <div class="details"${isOpen ? '' : ` data-lazy="${m.code}"`}></div>
        `;
        if (isOpen) card.querySelector('.details').innerHTML = buildDetails(m);
        return card;
    }

    function renderResults() {
        const results = getFilteredMedicines();
        const container = $('resultsContainer');
        const noResults = $('noResults');
        const { pageResults } = getPaginatedResults(results);

        if (results.length === 0) {
            container.innerHTML = '';
            $('paginationControlsTop').innerHTML = '';
            $('paginationControls').innerHTML = '';
            noResults.classList.remove('hidden');
            noResults.classList.add('flex', 'flex-col');
            return;
        }
        noResults.classList.add('hidden');
        noResults.classList.remove('flex', 'flex-col');

        const fragment = document.createDocumentFragment();
        pageResults.forEach((m, i) => fragment.appendChild(createMedCard(m, i)));
        container.innerHTML = '';
        container.appendChild(fragment);
        renderPagination(results.length);
    }

    function toggleCard(code) {
        if (expandedCards.has(code)) {
            expandedCards.delete(code);
        } else {
            expandedCards.add(code);
        }
        document.querySelectorAll('.med-card').forEach(card => {
            if (Number(card.dataset.code) === code) {
                const isExpanded = expandedCards.has(code);
                card.classList.toggle('expanded', isExpanded);
                const det = card.querySelector('.details');
                if (isExpanded && det && det.dataset.lazy) {
                    const m = BY_CODE.get(code);
                    if (m) det.innerHTML = buildDetails(m);
                    delete det.dataset.lazy;
                }
            }
        });
    }

    // ---------- stats ----------
    function updateStats() {
        const results = getFilteredMedicines();
        const total = results.length;
        const start = total > 0 ? (currentPage - 1) * ITEMS_PER_PAGE + 1 : 0;
        const end = total > 0 ? Math.min(currentPage * ITEMS_PER_PAGE, total) : 0;

        const info = $('resultInfo');
        if (total === 0) info.textContent = 'No medicines found';
        else if (total > ITEMS_PER_PAGE)
            info.textContent = `Showing ${start.toLocaleString('en-IN')}–${end.toLocaleString('en-IN')} of ${total.toLocaleString('en-IN')} products`
                + (activeCategory ? ' in ' + (CAT_LABELS[activeCategory] || activeCategory) : '')
                + (currentQuery ? ` matching "${currentQuery}"` : '');
        else
            info.textContent = (currentQuery || activeCategory || activeForm || activePrice)
                ? `Found ${total.toLocaleString('en-IN')} product${total !== 1 ? 's' : ''}`
                    + (activeCategory ? ' in ' + (CAT_LABELS[activeCategory] || activeCategory) : '')
                    + (currentQuery ? ` matching "${currentQuery}"` : '')
                : `Showing all ${total.toLocaleString('en-IN')} products`;
    }

    // ---------- search ----------
    function runSearch() {
        const input = $('searchInput');
        currentQuery = input.value.trim();
        queryWords = currentQuery.toLowerCase().split(/\s+/).filter(Boolean);
        currentPage = 1;
        expandedCards.clear();
        $('clearBtn').classList.toggle('visible', currentQuery.length > 0);
        if (currentQuery) addRecentSearch(currentQuery);
        renderResults();
        updateStats();
        updateSuggestions();
    }

    function clearSearch() {
        const input = $('searchInput');
        input.value = '';
        currentQuery = '';
        queryWords = [];
        currentPage = 1;
        activeCategory = null;
        activeForm = '';
        activePrice = '';
        $('formFilter').value = '';
        $('priceFilter').value = '';
        expandedCards.clear();
        $('clearBtn').classList.remove('visible');
        document.querySelectorAll('#categoryPills .pill').forEach(p => {
            p.classList.toggle('active', p.dataset.cat === 'all');
        });
        renderResults();
        updateStats();
        updateSuggestions();
        input.focus();
    }

    // ---------- suggestions ----------
    function updateSuggestions() {
        const input = $('searchInput');
        const box = $('suggestionsBox');
        if (!input || !box) return;
        const query = input.value.trim().toLowerCase();
        if (!query) { box.innerHTML = ''; box.classList.add('hidden'); return; }

        const starts = [];
        const contains = [];
        for (const m of MEDICINES) {
            const nameL = m.name.toLowerCase();
            const brandL = (m.brands || []).join(' ').toLowerCase();
            const codeS = String(m.code);
            if (nameL.startsWith(query) || codeS === query || brandL.includes(query)) starts.push(m);
            else if (nameL.includes(query) || codeS.startsWith(query) || brandL.includes(query) || m.comp.toLowerCase().includes(query)) contains.push(m);
            if (starts.length >= 8) break;
        }
        const matches = [...starts, ...contains].slice(0, 6);
        if (!matches.length) { box.innerHTML = ''; box.classList.add('hidden'); return; }

        box.innerHTML = matches.map(m => `
            <button class="suggestion-item" type="button" data-open-code="${m.code}">
                <div class="min-w-0">
                    <div class="font-medium truncate">${highlight(m.name, queryWords)}</div>
                    <div class="text-xs text-[var(--muted)]">CODE ${m.code} &middot; ${escapeHtml(m.form)}</div>
                </div>
                <div class="sug-brands">${m.brands && m.brands.length ? '<b>' + highlight(m.brands.slice(0, 2).join(', '), queryWords) + '</b>' : ''}</div>
            </button>
        `).join('');
        box.classList.remove('hidden');
    }

    // ---------- open a specific medicine ----------
    function openMedicine(code) {
        const m = BY_CODE.get(Number(code));
        if (!m) return;
        const input = $('searchInput');
        input.value = m.name;
        currentQuery = m.name;
        queryWords = [m.name.toLowerCase()];
        currentPage = 1;
        activeCategory = null;
        activeForm = '';
        activePrice = '';
        $('formFilter').value = '';
        $('priceFilter').value = '';
        document.querySelectorAll('#categoryPills .pill').forEach(p => {
            p.classList.toggle('active', p.dataset.cat === 'all');
        });
        $('clearBtn').classList.add('visible');
        addRecentSearch(m.name);
        expandedCards.clear();
        expandedCards.add(m.code);
        const url = new URL(window.location.href);
        url.searchParams.set('code', String(m.code));
        window.history.replaceState({}, '', url);
        renderResults();
        updateStats();
        const card = document.querySelector(`.med-card[data-code="${m.code}"]`);
        if (card) {
            const det = card.querySelector('.details');
            if (det && det.dataset.lazy) { det.innerHTML = buildDetails(m); delete det.dataset.lazy; }
            card.classList.add('expanded');
        }
        $('resultsSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
        showToast(`Showing ${m.name}`);
        input.focus();
    }

    function getSharedMedicineFromUrl() {
        const params = new URLSearchParams(window.location.search);
        const codeParam = params.get('code') || params.get('drugCode') || params.get('medicineCode');
        if (codeParam) {
            const code = Number(codeParam);
            if (!Number.isNaN(code) && BY_CODE.has(code)) return BY_CODE.get(code);
        }
        return null;
    }

    // ---------- print & share ----------
    function printMedicineDetails(code) {
        const m = BY_CODE.get(Number(code));
        if (!m) return;
        const w = window.open('', '_blank', 'width=900,height=800');
        if (!w) { showToast('Popup blocked. Please allow popups for print view.'); return; }
        const row = (label, val) => val ? `<div class="card"><div class="label">${label}</div><div>${escapeHtml(val)}</div></div>` : '';
        w.document.write(`<!DOCTYPE html><html><head><title>${escapeHtml(m.name)} - Jan Aushadhi MediSearch</title>
        <style>body{font-family:Arial,sans-serif;padding:24px;color:#111827;max-width:800px;margin:auto}
        h1{font-size:20px;margin-bottom:6px}.meta{color:#64748b;margin-bottom:16px;font-size:14px}
        .card{border:1px solid #dbe7f5;border-radius:12px;padding:12px 14px;margin-bottom:10px;font-size:14px;line-height:1.6}
        .label{font-weight:700;margin-bottom:2px}.muted{color:#64748b;font-size:12px;margin-top:14px}</style></head><body>
        <h1>${escapeHtml(m.name)}</h1>
        <div class="meta">Drug Code ${m.code} &bull; ${escapeHtml(m.cat)} &bull; ${escapeHtml(m.form)} &bull; ${escapeHtml(m.unit)} &bull; ${m.mrp == null ? 'MRP: verify at Kendra' : 'Rs. ' + inr(m.mrp)}${m.brands && m.brands.length ? ' &bull; Brands: ' + escapeHtml(m.brands.join(', ')) : ''}</div>
        ${row('Composition', m.comp)}
        ${row('How it works', stripTags(m.how))}
        ${row('Primary uses', (m.uses || []).join('; '))}
        ${row('Dosage & how to take', m.dose)}
        ${row('Common side effects', (m.side || []).join('; '))}
        ${row('Warnings', m.warn)}
        ${row('Storage', m.store)}
        <p class="muted">Jan Aushadhi MediSearch — for reference only. Consult a healthcare professional. Verify prices at your nearest Janaushadhi Kendra.</p>
        </body></html>`);
        w.document.close();
        w.focus();
        setTimeout(() => w.print(), 350);
    }

    function shareMedicineDetails(code) {
        const m = BY_CODE.get(Number(code));
        if (!m) return;
        const shareUrl = new URL(window.location.href);
        shareUrl.searchParams.set('code', String(m.code));
        const shareData = {
            title: `${m.name} - Jan Aushadhi MediSearch`,
            text: `${m.name} • Drug Code ${m.code} • ${m.brands && m.brands.length ? 'Brands: ' + m.brands.slice(0, 3).join(', ') + ' • ' : ''}${m.group}`,
            url: shareUrl.toString()
        };
        if (navigator.share) navigator.share(shareData).catch(() => { });
        else if (navigator.clipboard) {
            navigator.clipboard.writeText(shareData.url)
                .then(() => showToast('Medicine link copied'))
                .catch(() => showToast('Sharing is not available'));
        } else showToast('Sharing is not available');
    }

    function sharePortal() {
        const shareData = {
            title: 'Jan Aushadhi MediSearch',
            text: 'Explore Jan Aushadhi and PMBJP medicines with complete information.',
            url: window.location.href
        };
        if (navigator.share) navigator.share(shareData).catch(() => { });
        else if (navigator.clipboard) {
            navigator.clipboard.writeText(shareData.url)
                .then(() => showToast('Portal link copied'))
                .catch(() => showToast('Sharing is not available'));
        } else showToast('Sharing is not available');
    }

    // ---------- saved section toggle (navbar) ----------
    let savedVisible = false;
    function toggleSavedSection() {
        savedVisible = !savedVisible;
        const sec = $('savedSection');
        const btn = $('savedToggle');
        if (!sec) return;
        sec.classList.toggle('hidden', !savedVisible);
        if (btn) {
            btn.classList.toggle('active', savedVisible);
            btn.setAttribute('aria-expanded', String(savedVisible));
            btn.setAttribute('aria-label', savedVisible ? 'Hide saved medicines' : 'Show saved medicines');
        }
        if (savedVisible) {
            renderFavoritesSection();
            setTimeout(() => sec.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
        }
    }

    // ---------- help & about modals ----------
    function lockBodyScroll(lock) {
        document.body.style.overflow = lock ? 'hidden' : '';
    }
    function showInstructions() {
        const modal = $('helpModal');
        modal.classList.remove('hidden');
        modal.classList.add('flex');
        lockBodyScroll(true);
    }
    function closeHelp() {
        const modal = $('helpModal');
        modal.classList.add('hidden');
        modal.classList.remove('flex');
        lockBodyScroll(false);
    }
    function showAbout() {
        const modal = $('aboutModal');
        modal.classList.remove('hidden');
        modal.classList.add('flex');
        lockBodyScroll(true);
    }
    function closeAbout() {
        const modal = $('aboutModal');
        modal.classList.add('hidden');
        modal.classList.remove('flex');
        lockBodyScroll(false);
    }

    // ---------- scroll FAB ----------
    function updateScrollFab() {
        const fab = $('scrollFab');
        const icon = $('scrollFabIcon');
        const results = $('resultsSection');
        if (!fab || !icon || !results) return;
        const scrollTop = window.scrollY;
        const docHeight = document.documentElement.scrollHeight;
        const resultsTop = results.getBoundingClientRect().top + window.scrollY - 90;
        const nearTop = scrollTop < resultsTop - 20;
        const nearBottom = scrollTop + window.innerHeight >= docHeight - 20;
        fab.classList.toggle('hidden', false);
        if (nearTop) { icon.className = 'fa-solid fa-arrow-down'; fab.setAttribute('aria-label', 'Go to products'); }
        else if (nearBottom) { icon.className = 'fa-solid fa-arrow-up'; fab.setAttribute('aria-label', 'Go to top'); }
        else { icon.className = 'fa-solid fa-arrow-down'; fab.setAttribute('aria-label', 'Go to end'); }
    }

    function scrollToTarget() {
        const results = $('resultsSection');
        const scrollTop = window.scrollY;
        const docHeight = document.documentElement.scrollHeight;
        const resultsTop = results ? results.getBoundingClientRect().top + window.scrollY - 90 : 0;
        const nearTop = scrollTop < resultsTop - 20;
        const nearBottom = scrollTop + window.innerHeight >= docHeight - 20;
        if (nearTop) window.scrollTo({ top: resultsTop, behavior: 'smooth' });
        else if (nearBottom) window.scrollTo({ top: 0, behavior: 'smooth' });
        else window.scrollTo({ top: docHeight, behavior: 'smooth' });
    }

    // ============================================================
    // INSIGHTS DASHBOARD — "A pharmacy of the people, by the numbers"
    // ============================================================
    function toggleInsights() {
        const body = $('insightsBody');
        const btn = $('insightsToggle');
        const icon = $('insightsToggleIcon');
        const text = $('insightsToggleText');
        const willShow = body.classList.contains('hidden');
        body.classList.toggle('hidden', !willShow);
        btn.setAttribute('aria-expanded', willShow ? 'true' : 'false');
        if (willShow) {
            icon.className = 'fa-solid fa-chart-pie';
            text.textContent = 'Hide the numbers';
            if (!insightsBuilt) { renderDashboard(); insightsBuilt = true; }
        } else {
            icon.className = 'fa-solid fa-chart-pie';
            text.textContent = 'Show the numbers';
        }
    }

    function openInsights(scroll) {
        const body = $('insightsBody');
        if (body.classList.contains('hidden')) toggleInsights();
        if (scroll) $('insights').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function renderDashboard() {
        // --- donut: product categories ---
        const total = META.count;
        $('donutTotal').textContent = total.toLocaleString('en-IN');
        const svg = document.querySelector('#insights .donut');
        const R = 15.9155;
        let offset = 0;
        const segs = CATS.map(c => ({ ...c, n: META.cats[c.key] || 0 }));
        svg.innerHTML = segs.map(s => {
            const frac = s.n / total;
            const dash = frac * 100;
            const el = `<circle cx="21" cy="21" r="${R}" stroke="${CAT_COLORS[s.key]}" stroke-dasharray="${dash} ${100 - dash}" stroke-dashoffset="${100 - offset + 25}"></circle>`;
            offset += dash;
            return el;
        }).join('');
        $('catLegend').innerHTML = segs.map(s => `
            <li><span class="dot" style="background:${CAT_COLORS[s.key]}"></span>${s.label}
            <span class="val">${s.n.toLocaleString('en-IN')} (${Math.round(s.n / total * 100)}%)</span></li>`).join('');

        // --- histogram: MRP distribution ---
        const B = META.buckets;
        const rows = [
            ['\u2264 \u20b910', B.u10], ['\u20b910\u201325', B.b10_25], ['\u20b925\u201350', B.b25_50],
            ['\u20b950\u2013100', B.b50_100], ['\u20b9100\u2013200', B.b100_200], ['\u20b9200+', B.o200],
        ];
        const maxB = Math.max(...rows.map(r => r[1]));
        $('priceHistogram').innerHTML = rows.map(([label, n]) => `
            <div class="hist-col">
                <span class="hist-count">${n.toLocaleString('en-IN')}</span>
                <div class="hist-bar" style="height:${Math.max(4, n / maxB * 100)}%"></div>
                <span class="hist-label">${label}</span>
            </div>`).join('');

        // --- top dosage forms ---
        const forms = Object.entries(META.forms).slice(0, 8);
        const maxF = forms[0] ? forms[0][1] : 1;
        $('formBars').innerHTML = forms.map(([f, n]) => `
            <div class="hbar-row">
                <span class="hbar-name" title="${escapeHtml(f)}">${escapeHtml(f)}</span>
                <div class="hbar-track"><div class="hbar-fill" style="width:${n / maxF * 100}%"></div></div>
                <span class="hbar-val">${n.toLocaleString('en-IN')}</span>
            </div>`).join('');

        // --- affordability ---
        $('affordStats').innerHTML = `
            <div class="afford-tile"><b>${B.u10.toLocaleString('en-IN')}</b><span>products under ₹10</span></div>
            <div class="afford-tile"><b>${(B.u10 + B.b10_25).toLocaleString('en-IN')}</b><span>under ₹25</span></div>
            <div class="afford-tile"><b>₹${META.median}</b><span>median MRP</span></div>
            <div class="afford-tile"><b>₹${META.avg}</b><span>average MRP</span></div>
            <div class="afford-tile"><b>₹${inr(META.min)}</b><span>cheapest item</span></div>
            <div class="afford-tile"><b>${META.noMrp}</b><span>MRP to verify</span></div>`;
        $('rxSplit').innerHTML = `
            <div class="rx-tile rx"><b>${META.rx.toLocaleString('en-IN')}</b> prescription (Rx) flagged</div>
            <div class="rx-tile otc"><b>${META.otc.toLocaleString('en-IN')}</b> OTC / freely sold</div>`;
    }

    // ============================================================
    // INIT
    // ============================================================
    document.addEventListener('DOMContentLoaded', () => {
        // static text
        $('dbStatus').textContent = 'PMBJP list ready';
        $('aboutCount').textContent = META.count.toLocaleString('en-IN');
        $('aboutBrands').textContent = META.withBrands.toLocaleString('en-IN');

        buildCategoryPills();
        buildFormFilter();
        loadRecentSearches();
        loadFavorites();
        renderRecentSearches();
        renderFavoritesSection();
        applyTheme((() => { try { return localStorage.getItem('theme') || 'dark'; } catch (e) { return 'dark'; } })());
        renderResults();
        updateStats();
        updateScrollFab();

        // price filter
        $('priceFilter').addEventListener('change', e => {
            activePrice = e.target.value;
            currentPage = 1;
            expandedCards.clear();
            renderResults();
            updateStats();
        });

        // search input
        const input = $('searchInput');
        let debounceTimer;
        input.addEventListener('input', () => {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(runSearch, 120);
        });
        input.addEventListener('focus', updateSuggestions);
        input.addEventListener('blur', () => {
            setTimeout(() => $('suggestionsBox').classList.add('hidden'), 180);
        });
        input.addEventListener('keydown', e => {
            if (e.key === 'Enter') {
                e.preventDefault();
                runSearch();
                $('resultsSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
                showToast(currentQuery ? `Showing results for "${currentQuery}"` : 'Showing all medicines');
            }
        });

        // global keyboard
        document.addEventListener('keydown', e => {
            if (e.key === '/' && document.activeElement !== input) {
                e.preventDefault();
                input.focus();
            }
            if (e.key === 'Escape') { input.blur(); closeHelp(); closeAbout(); }
        });

        // modal overlays (click outside to close)
        $('helpModal').addEventListener('click', closeHelp);
        $('aboutModal').addEventListener('click', closeAbout);

        // ---- event delegation for all dynamic buttons ----
        document.addEventListener('click', e => {
            const t = e.target;

            const cardHead = t.closest('.med-card');
            if (cardHead && !t.closest('a') && !t.closest('button')) {
                toggleCard(Number(cardHead.dataset.code));
                return;
            }
            const fav = t.closest('[data-fav]');
            if (fav) { e.stopPropagation(); toggleFavorite(Number(fav.dataset.fav)); return; }
            const pr = t.closest('[data-print]');
            if (pr) { e.stopPropagation(); printMedicineDetails(pr.dataset.print); return; }
            const sh = t.closest('[data-share]');
            if (sh) { e.stopPropagation(); shareMedicineDetails(sh.dataset.share); return; }
            const op = t.closest('[data-open-code]');
            if (op) { e.stopPropagation(); $('suggestionsBox').classList.add('hidden'); openMedicine(op.dataset.openCode); return; }
            const rec = t.closest('[data-recent]');
            if (rec) {
                input.value = rec.dataset.recent;
                runSearch();
                $('resultsSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
                return;
            }
            const pg = t.closest('.page-btn');
            if (pg && !pg.disabled) { changePage(Number(pg.dataset.page)); return; }
        });

        window.addEventListener('scroll', updateScrollFab, { passive: true });
        window.addEventListener('resize', updateScrollFab);

        // deep links: ?code= opens one medicine, ?q= prefills a text search
        const shared = getSharedMedicineFromUrl();
        if (shared) setTimeout(() => openMedicine(shared.code), 250);
        else {
            const qParam = new URLSearchParams(window.location.search).get('q');
            if (qParam && qParam.trim()) {
                input.value = qParam.trim();
                runSearch();
                setTimeout(() => $('resultsSection').scrollIntoView({ behavior: 'smooth', block: 'start' }), 350);
            }
        }
    });

    // expose the handlers referenced by inline onclick in HTML
    window.toggleTheme = toggleTheme;
    window.showInstructions = showInstructions;
    window.closeHelp = closeHelp;
    window.showAbout = showAbout;
    window.closeAbout = closeAbout;
    window.toggleSavedSection = toggleSavedSection;
    window.clearSearch = clearSearch;
    window.setSort = setSort;
    window.sharePortal = sharePortal;
    window.scrollToTarget = scrollToTarget;
    window.toggleInsights = toggleInsights;
    window.openInsights = openInsights;
})();
