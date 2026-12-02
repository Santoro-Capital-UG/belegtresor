import {
  auditInvoiceFile,
  base64ToBytes,
  buildDatevBelegpaketZip,
  formatIbanSpaced,
  formatMoneyDE,
  generateDatevExtf,
  verifyLicenseKey,
} from './core.js';

// ============================================================================
// Payment & Merchant Configuration (Gumroad / Santoro Capital UG)
// ============================================================================

// Gumroad Checkout URL for BelegTresor Pro (Santoro Capital UG)
// Can be customized or replaced with campaign/discount links as needed.
export const GUMROAD_CHECKOUT_URL = 'https://santorocapital.gumroad.com/l/belegtresor-pro';

// ============================================================================
// App State
// ============================================================================

const LICENSE_STORAGE_KEY = 'belegtresor_pro_license_key';

const state = {
  items: [],          // Array of audit results
  rawFiles: new Map(), // fileName -> Uint8Array
  selectedIndex: 0,
  license: {
    pro: false,
    key: '',
    payload: null,
  },
  datevOptions: {
    skr: '03',
    beraterNr: '1001',
    mandantenNr: '1',
    direction: 'incoming',
    defaultAccount: '',
    includeUnsafe: false,
  },
};

// ============================================================================
// Safe DOM & Formatting Helpers (No unsanitized innerHTML from invoice text)
// ============================================================================

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function triggerBlobDownload(bytes, filename, mimeType) {
  const blob = new Blob([bytes], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ============================================================================
// Color Scheme Toggle (Modern Web Guidance: two-state meta + localStorage)
// ============================================================================

function initThemeToggle() {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const btn = document.getElementById('themeToggleBtn');
  if (!meta || !btn) return;

  const getSystemScheme = () =>
    window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

  const getStoredScheme = () => {
    try {
      const val = localStorage.getItem('color-scheme');
      return val === 'light' || val === 'dark' ? val : null;
    } catch {
      return null;
    }
  };

  const applyMeta = () => {
    meta.content = getStoredScheme() ?? 'light dark';
  };

  btn.addEventListener('click', () => {
    const system = getSystemScheme();
    const rendered = getStoredScheme() ?? system;
    const target = rendered === 'dark' ? 'light' : 'dark';
    try {
      if (target !== system) {
        localStorage.setItem('color-scheme', target);
      } else {
        localStorage.removeItem('color-scheme');
      }
    } catch {
      // Fallback: still apply to current page even if storage is blocked
    }
    meta.content = target !== system ? target : 'light dark';
  });

  window.addEventListener('storage', (e) => {
    if (e.key === 'color-scheme') applyMeta();
  });
}

// ============================================================================
// Dialog Light-Dismiss Fallback (Modern Web Guidance: closedby="any" + Safari fallback)
// ============================================================================

function wireLightDismissDialog(dialog) {
  if (!dialog) return;
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) dialog.close();
    });
  }
}

// ============================================================================
// License Management (Offline WebCrypto Ed25519)
// ============================================================================

async function restoreSavedLicense() {
  try {
    const saved = localStorage.getItem(LICENSE_STORAGE_KEY);
    if (!saved) return;
    const res = await verifyLicenseKey(saved);
    if (res.valid) {
      state.license = { pro: true, key: saved, payload: res.payload };
    }
  } catch {
    // Ignore storage errors
  }
  updateLicenseUI();
}

function updateLicenseUI() {
  const pill = document.getElementById('licenseStatusBtn');
  const proBanner = document.getElementById('proActiveBanner');
  const removeBtn = document.getElementById('removeLicenseBtn');
  const exportHint = document.getElementById('exportGateHint');

  if (state.license.pro) {
    pill.className = 'btn btn-ok btn-sm';
    pill.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px; margin-right:4px;" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>Pro aktiv (Offline-Lizenz)';
    proBanner.classList.remove('hidden');
    proBanner.innerHTML =
      `Aktivierte Offline-Lizenz: <strong>${esc(state.license.payload?.edition || 'BelegTresor Pro')}</strong> ` +
      `(ID: <span class="mono">${esc(state.license.payload?.licenseId || '—')}</span>, gültig bis ${esc(state.license.payload?.exp || 'unbegrenzt')}).`;
    removeBtn.classList.remove('hidden');
    exportHint.textContent = 'Pro aktiv: Unbegrenzter Monats-Stapel, voller EXTF-700-CSV- & Belegpaket-ZIP-Download freigeschaltet.';
  } else {
    pill.className = 'btn btn-sm';
    pill.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px; margin-right:4px;" aria-hidden="true"><circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3"/></svg>Free · Pro freischalten';
    proBanner.classList.add('hidden');
    removeBtn.classList.add('hidden');
    exportHint.textContent = 'Kostenlos: Einzelprüfung, Trojaner-Check, KoSIT-Debugger & 3-Zeilen DATEV-Vorschau. Voller CSV- & ZIP-Download mit Pro (24 €).';
  }
}

// ============================================================================
// File Ingestion & Samples
// ============================================================================

async function ingestNamedBytes(fileName, bytes, selectNew = true) {
  try {
    const result = await auditInvoiceFile(fileName, bytes);
    const existingIdx = state.items.findIndex((x) => x.fileName === fileName);
    state.rawFiles.set(fileName, bytes);
    if (existingIdx >= 0) {
      state.items[existingIdx] = result;
      if (selectNew) state.selectedIndex = existingIdx;
    } else {
      state.items.push(result);
      if (selectNew) state.selectedIndex = state.items.length - 1;
    }
  } catch (err) {
    state.items.push({
      fileName,
      fileSize: bytes.length,
      sourceType: 'Unbekannt',
      documentGuid: '',
      status: 'FAIL',
      fatalError: err?.message || String(err),
      invoice: null,
      validation: { valid: false, errorCount: 1, warningCount: 0, passedCount: 0, errors: [], warnings: [], passed: [] },
      trojanCheck: { status: 'N/A', alerts: [], comparisons: [], summary: '' },
    });
    if (selectNew) state.selectedIndex = state.items.length - 1;
  }
  renderAll();
}

async function handleFileList(fileList) {
  const files = [...fileList];
  if (files.length === 0) return;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const buf = await f.arrayBuffer();
    await ingestNamedBytes(f.name, new Uint8Array(buf), i === files.length - 1);
  }
}

function renderSampleButtons() {
  const container = document.getElementById('samplesGrid');
  const samples = globalThis.BELEGTRESOR_SAMPLES || [];
  if (!container) return;

  container.innerHTML = samples
    .map(
      (s) => `
      <div class="sample-card">
        <div>
          <div class="sample-card-top">
            <span class="sample-title">${esc(s.label)}</span>
            <span class="badge badge-${esc(s.tone)}">${esc(s.badge)}</span>
          </div>
          <p class="sample-desc">${esc(s.description)}</p>
        </div>
        <div class="sample-actions">
          <button type="button" class="btn btn-primary btn-sm" data-load-sample="${esc(s.id)}">
            1-Klick prüfen
          </button>
          <button type="button" class="btn btn-ghost btn-sm" data-download-sample="${esc(s.id)}" title="Original-Testdatei speichern">
            ↓ ${esc(s.filename.endsWith('.pdf') ? 'PDF' : 'XML')}
          </button>
        </div>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('[data-load-sample]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const sample = samples.find((x) => x.id === btn.dataset.loadSample);
      if (!sample) return;
      await ingestNamedBytes(sample.filename, base64ToBytes(sample.base64), true);
      document.getElementById('resultsAnchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  container.querySelectorAll('[data-download-sample]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sample = samples.find((x) => x.id === btn.dataset.downloadSample);
      if (!sample) return;
      triggerBlobDownload(base64ToBytes(sample.base64), sample.filename, sample.mime);
    });
  });

  const loadAllBtn = document.getElementById('loadAllSamplesBtn');
  if (loadAllBtn) {
    loadAllBtn.addEventListener('click', async () => {
      for (let i = 0; i < samples.length; i++) {
        await ingestNamedBytes(samples[i].filename, base64ToBytes(samples[i].base64), i === 0);
      }
      state.selectedIndex = state.items.findIndex((x) => x.status === 'TROJANER');
      if (state.selectedIndex < 0) state.selectedIndex = 0;
      renderAll();
      document.getElementById('resultsAnchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
}

// ============================================================================
// Rendering Results, Audit Inspector & DATEV Export Preview
// ============================================================================

function statusBadgeHtml(status) {
  switch (status) {
    case 'PASS':
      return '<span class="badge badge-ok">✓ Gültig</span>';
    case 'TROJANER':
      return '<span class="badge badge-danger">⚠ TROJANER-ALARM</span>';
    case 'FAIL':
      return '<span class="badge badge-danger">✕ Regel-Fehler</span>';
    case 'WARN':
      return '<span class="badge badge-warn">! Hinweis</span>';
    default:
      return '<span class="badge badge-info">Geprüft</span>';
  }
}

function renderAll() {
  const resultsWrap = document.getElementById('resultsSection');
  if (state.items.length === 0) {
    resultsWrap.classList.add('hidden');
    return;
  }
  resultsWrap.classList.remove('hidden');

  if (state.selectedIndex >= state.items.length) state.selectedIndex = state.items.length - 1;
  if (state.selectedIndex < 0) state.selectedIndex = 0;

  renderKpis();
  renderInvoiceList();
  renderSelectedAudit();
  renderDatevSection();
}

function renderKpis() {
  const total = state.items.length;
  const okCount = state.items.filter((i) => i.status === 'PASS' || i.status === 'WARN').length;
  const trojanCount = state.items.filter((i) => i.trojanCheck?.status === 'DANGER').length;
  const errCount = state.items.reduce((sum, i) => sum + (i.validation?.errorCount || 0), 0);
  const safeVolume = state.items
    .filter((i) => i.invoice && i.trojanCheck?.status !== 'DANGER')
    .reduce((sum, i) => sum + (i.invoice.monetary.grandTotal ?? i.invoice.monetary.duePayable ?? 0), 0);

  document.getElementById('kpiGrid').innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Geprüfte Belege</div>
      <div class="kpi-value">${total}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Plausible Belege</div>
      <div class="kpi-value" style="color: var(--ok)">${okCount}</div>
    </div>
    <div class="kpi-card ${trojanCount > 0 ? 'kpi-danger' : ''}">
      <div class="kpi-label">ZUGFeRD-Trojaner-Alarme</div>
      <div class="kpi-value" style="color: ${trojanCount > 0 ? 'var(--danger)' : 'var(--ok)'}">${trojanCount}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">EN-16931 / BR-DE Fehler</div>
      <div class="kpi-value" style="color: ${errCount > 0 ? 'var(--warn)' : 'var(--ok)'}">${errCount}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Sicheres DATEV-Volumen</div>
      <div class="kpi-value">${esc(formatMoneyDE(safeVolume, 'EUR'))}</div>
    </div>
  `;
}

function renderInvoiceList() {
  const listEl = document.getElementById('invoiceList');
  listEl.innerHTML = state.items
    .map((item, idx) => {
      const gross = item.invoice
        ? formatMoneyDE(item.invoice.monetary.grandTotal ?? item.invoice.monetary.duePayable, item.invoice.currency)
        : '—';
      const seller = item.invoice?.seller?.name || item.sourceType;
      return `
        <li>
          <button type="button" class="invoice-item" data-select-idx="${idx}" aria-current="${idx === state.selectedIndex ? 'true' : 'false'}">
            <div class="invoice-item-row">
              <span class="invoice-name" title="${esc(item.fileName)}">${esc(item.fileName)}</span>
              ${statusBadgeHtml(item.status)}
            </div>
            <div class="invoice-meta">
              <span>${esc(seller)}</span>
              <strong class="num">${esc(gross)}</strong>
            </div>
          </button>
        </li>
      `;
    })
    .join('');

  listEl.querySelectorAll('[data-select-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedIndex = Number(btn.dataset.selectIdx);
      renderInvoiceList();
      renderSelectedAudit();
    });
  });
}

function renderSelectedAudit() {
  const item = state.items[state.selectedIndex];
  const headerEl = document.getElementById('detailHeader');
  const bodyEl = document.getElementById('detailBody');
  if (!item) return;

  headerEl.innerHTML = `
    <div>
      <h2>${esc(item.fileName)}</h2>
      <div style="font-size:0.8rem; color:var(--text-muted)">
        ${esc(item.sourceType)} · ${esc(item.invoice?.profileLabel || 'Kein XML')} · ${(item.fileSize / 1024).toFixed(1)} KB
        ${item.embeddedFilename ? ` · Anhang: <span class="mono">${esc(item.embeddedFilename)}</span>` : ''}
      </div>
    </div>
    <div style="display:flex; gap:8px; align-items:center;">
      ${statusBadgeHtml(item.status)}
      <button type="button" class="btn btn-ghost btn-sm" id="removeCurrentBtn" title="Beleg entfernen">Entfernen</button>
    </div>
  `;

  document.getElementById('removeCurrentBtn')?.addEventListener('click', () => {
    state.rawFiles.delete(item.fileName);
    state.items.splice(state.selectedIndex, 1);
    renderAll();
  });

  let html = '';

  // 1. ZUGFeRD-Trojaner-Check Section
  if (item.trojanCheck && item.trojanCheck.status !== 'N/A') {
    const tc = item.trojanCheck;
    const tone = tc.status === 'DANGER' ? 'danger' : tc.status === 'WARN' ? 'warn' : 'ok';
    const headline =
      tc.status === 'DANGER'
        ? '🚨 ROTER TROJANER-ALARM: PDF-Sichtbild weicht vom verbindlichen XML ab!'
        : tc.status === 'WARN'
          ? '⚠ Abweichung zwischen PDF-Sichtbild und XML festgestellt'
          : '✓ ZUGFeRD-Trojaner-Check bestanden (PDF = XML)';

    html += `
      <section class="trojan-banner ${tone}" aria-live="polite">
        <h3>${headline}</h3>
        <p style="margin:0 0 12px; font-size:0.9rem;">${esc(tc.summary)}</p>
        ${
          tc.comparisons.length > 0
            ? `<div class="table-scroll" tabindex="0">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Prüffeld</th>
                      <th scope="col">Sichtbares PDF (Mensch sieht)</th>
                      <th scope="col">Steuerlich verbindliches XML (Software zahlt)</th>
                      <th scope="col">Abgleich</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${tc.comparisons
                      .map(
                        (c) => `
                      <tr>
                        <td><strong>${esc(c.label)}</strong></td>
                        <td class="mono">${esc(c.pdfValue)}</td>
                        <td class="mono ${c.match ? '' : 'mismatch-cell'}">${esc(c.xmlValue)}${c.diffValue && !c.match ? ` (${esc(c.diffValue)})` : ''}</td>
                        <td>${c.match ? '<span class="badge badge-ok">Identisch</span>' : '<span class="badge badge-danger">MANIPULIERT</span>'}</td>
                      </tr>
                    `
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>`
            : ''
        }
        ${
          tc.alerts.length > 0
            ? `<div class="issue-list" style="margin-top:12px;">
                ${tc.alerts
                  .map(
                    (a) => `
                  <div class="issue-card ${a.severity === 'critical' ? 'error' : 'warning'}">
                    <div class="issue-head">
                      <span class="issue-code">${esc(a.code)}</span>
                      <span class="issue-title">${esc(a.title)}</span>
                    </div>
                    <p class="issue-msg">${esc(a.message)}</p>
                    <p class="issue-fix"><strong>Sofort-Maßnahme:</strong> ${esc(a.fixHint)}</p>
                  </div>
                `
                  )
                  .join('')}
              </div>`
            : ''
        }
      </section>
    `;
  }

  // Fatal error without XML
  if (item.fatalError && !item.invoice) {
    html += `
      <div class="issue-card error">
        <div class="issue-head"><span class="issue-title">Datei konnte nicht verarbeitet werden</span></div>
        <p class="issue-msg">${esc(item.fatalError)}</p>
      </div>
    `;
  }

  // 2. Invoice Metadata Summary
  if (item.invoice) {
    const inv = item.invoice;
    html += `
      <dl class="meta-grid">
        <div class="meta-box">
          <dt>Verkäufer (Rechnungssteller)</dt>
          <dd>${esc(inv.seller.name || '—')}<br><span style="font-weight:400; color:var(--text-muted); font-size:0.8rem;">${esc([inv.seller.street, inv.seller.postcode, inv.seller.city].filter(Boolean).join(', '))}</span></dd>
        </div>
        <div class="meta-box">
          <dt>Käufer (Empfänger)</dt>
          <dd>${esc(inv.buyer.name || '—')}<br><span style="font-weight:400; color:var(--text-muted); font-size:0.8rem;">Ref/Leitweg: ${esc(inv.buyerReference || '—')}</span></dd>
        </div>
        <div class="meta-box">
          <dt>Belegdaten</dt>
          <dd class="mono">${esc(inv.id || '—')}</dd>
          <dd style="font-weight:400; color:var(--text-muted); font-size:0.8rem;">Datum: ${esc(inv.issueDate || '—')} · Fällig: ${esc(inv.dueDate || '—')}</dd>
        </div>
        <div class="meta-box">
          <dt>Summen &amp; Zahlungs-IBAN (XML)</dt>
          <dd>${esc(formatMoneyDE(inv.monetary.grandTotal, inv.currency))} <span style="font-weight:400; color:var(--text-muted); font-size:0.8rem;">(Netto ${esc(formatMoneyDE(inv.monetary.taxBasisTotal, inv.currency))} + MwSt ${esc(formatMoneyDE(inv.monetary.taxTotal, inv.currency))})</span></dd>
          <dd class="mono" style="font-weight:500; font-size:0.78rem; margin-top:2px;">${esc(formatIbanSpaced(inv.payment.iban))}</dd>
        </div>
      </dl>
    `;
  }

  // 3. EN-16931 & KoSIT BR-DE / BR-CO Rule Debugger
  const v = item.validation;
  html += `<h3 style="margin: 14px 0 10px; font-size:0.96rem;">EN-16931 &amp; KoSIT BR-DE / BR-CO Regelprüfung</h3>`;
  if (v.errors.length === 0 && v.warnings.length === 0) {
    html += `<div class="status-msg ok">Alle ${v.passedCount} deterministischen EN-16931-, KoSIT-BR-DE- und IBAN-Modulo-97-Prüfungen bestanden.</div>`;
  } else {
    html += `<div class="issue-list">`;
    for (const issue of [...v.errors, ...v.warnings]) {
      html += `
        <div class="issue-card ${issue.severity}">
          <div class="issue-head">
            <span class="issue-code">${esc(issue.code)}</span>
            <span class="badge ${issue.severity === 'error' ? 'badge-danger' : 'badge-warn'}">${issue.severity === 'error' ? 'Fehler' : 'Hinweis'}</span>
            <span class="issue-title">${esc(issue.title)}</span>
            <span style="font-size:0.78rem; color:var(--text-muted);">(${esc(issue.field)})</span>
          </div>
          <p class="issue-msg">${esc(issue.message)}</p>
          <p class="issue-fix"><strong>Fix-Anleitung:</strong> ${esc(issue.fixHint)}</p>
        </div>
      `;
    }
    html += `</div>`;
  }

  if (v.passed.length > 0) {
    html += `
      <details>
        <summary>✓ ${v.passed.length} bestandene Prüfregeln anzeigen</summary>
        <ul style="margin:10px 0 0; padding-left:20px; font-size:0.84rem; color:var(--text-muted);">
          ${v.passed.map((p) => `<li><strong class="mono">${esc(p.code)}</strong>: ${esc(p.title)}</li>`).join('')}
        </ul>
      </details>
    `;
  }

  // 4. Line Items Table
  if (item.invoice?.lines?.length > 0) {
    html += `
      <details open>
        <summary>Rechnungspositionen (${item.invoice.lines.length})</summary>
        <div class="table-scroll" tabindex="0" style="margin-top:10px;">
          <table>
            <thead>
              <tr>
                <th scope="col">Pos.</th>
                <th scope="col">Beschreibung</th>
                <th scope="col" class="num">Menge</th>
                <th scope="col" class="num">Einzelpreis</th>
                <th scope="col" class="num">USt</th>
                <th scope="col" class="num">Netto</th>
              </tr>
            </thead>
            <tbody>
              ${item.invoice.lines
                .map(
                  (l) => `
                <tr>
                  <td class="mono">${esc(l.id)}</td>
                  <td>${esc(l.name)}</td>
                  <td class="num">${esc(l.quantity)}</td>
                  <td class="num">${esc(formatMoneyDE(l.unitPrice, item.invoice.currency))}</td>
                  <td class="num">${esc(l.taxRate)} %</td>
                  <td class="num"><strong>${esc(formatMoneyDE(l.lineTotal, item.invoice.currency))}</strong></td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </details>
    `;
  }

  bodyEl.innerHTML = html;
}

function renderDatevSection() {
  const extf = generateDatevExtf(state.items, state.datevOptions);
  const previewBody = document.getElementById('datevPreviewBody');
  const rawPreview = document.getElementById('datevRawPreview');
  const statsEl = document.getElementById('datevStats');

  const rowsToShow = state.license.pro ? extf.entries : extf.previewRows;
  const hiddenCount = Math.max(0, extf.entries.length - rowsToShow.length);

  statsEl.innerHTML =
    `Format 700 · v13 · <strong>${extf.columnCount} Spalten</strong> · ` +
    `<strong>${extf.rowCount} Buchungszeile(n)</strong> exportbereit` +
    (extf.skippedTrojanerCount > 0 && !state.datevOptions.includeUnsafe
      ? ` · <span style="color:var(--danger); font-weight:700;">${extf.skippedTrojanerCount} Trojaner-Beleg(e) automatisch gesperrt</span>`
      : '');

  if (rowsToShow.length === 0) {
    previewBody.innerHTML =
      '<tr><td colspan="9" style="text-align:center; color:var(--text-muted); padding:18px;">Keine exportierbaren Buchungszeilen vorhanden (z. B. nur gesperrte Trojaner-Belege geladen).</td></tr>';
  } else {
    previewBody.innerHTML =
      rowsToShow
        .map(
          (r) => `
        <tr>
          <td class="num mono"><strong>${esc(r.umsatz)}</strong></td>
          <td class="mono">${esc(r.sh)}</td>
          <td class="mono">${esc(r.wkz)}</td>
          <td class="mono">${esc(r.konto)}</td>
          <td class="mono">${esc(r.gegenkonto)}</td>
          <td class="mono">${esc(r.bu)}</td>
          <td class="mono">${esc(r.belegdatum)}</td>
          <td class="mono">${esc(r.belegfeld1)}</td>
          <td>${esc(r.buchungstext)}</td>
        </tr>
      `
        )
        .join('') +
      (hiddenCount > 0
        ? `<tr><td colspan="9" style="text-align:center; background:var(--brand-soft); color:var(--brand); font-weight:600;">+ ${hiddenCount} weitere Buchungszeile(n) in der Free-Vorschau ausgeblendet — mit Pro alle Zeilen als CSV &amp; Belegpaket-ZIP exportieren.</td></tr>`
        : '');
  }

  // Raw CSV preview (header + column names + first 3 data rows in Free, full in Pro)
  const rawLines = extf.csvText.split('\r\n');
  const maxLines = state.license.pro ? rawLines.length : Math.min(rawLines.length, 5);
  rawPreview.textContent = rawLines.slice(0, maxLines).join('\n');
}

// ============================================================================
// Wire Interactions & Bootstrap
// ============================================================================

function init() {
  initThemeToggle();
  renderSampleButtons();

  const proDialog = document.getElementById('proDialog');
  wireLightDismissDialog(proDialog);

  const buyLink = document.getElementById('buyLicenseLink');
  if (buyLink) {
    buyLink.href = GUMROAD_CHECKOUT_URL;
  }

  const fileInput = document.getElementById('fileInput');
  const dropzone = document.getElementById('dropzone');

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput.click();
    }
  });
  fileInput.addEventListener('change', (e) => {
    if (e.target.files?.length) handleFileList(e.target.files);
    e.target.value = '';
  });

  ['dragenter', 'dragover'].forEach((evt) => {
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
  });
  ['dragleave', 'drop'].forEach((evt) => {
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
    });
  });
  dropzone.addEventListener('drop', (e) => {
    if (e.dataTransfer?.files?.length) handleFileList(e.dataTransfer.files);
  });

  document.getElementById('clearAllBtn').addEventListener('click', () => {
    state.items = [];
    state.rawFiles.clear();
    state.selectedIndex = 0;
    renderAll();
  });

  // DATEV options listeners
  const bindOption = (id, key, isCheckbox = false) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', () => {
      state.datevOptions[key] = isCheckbox ? el.checked : el.value;
      renderDatevSection();
    });
  };
  bindOption('optSkr', 'skr');
  bindOption('optBerater', 'beraterNr');
  bindOption('optMandant', 'mandantenNr');
  bindOption('optDirection', 'direction');
  bindOption('optAccount', 'defaultAccount');
  bindOption('optIncludeUnsafe', 'includeUnsafe', true);

  // Export Buttons (Pro-gated with instant Ed25519 unlock dialog)
  document.getElementById('downloadExtfBtn').addEventListener('click', () => {
    if (!state.license.pro) {
      proDialog.showModal();
      return;
    }
    const extf = generateDatevExtf(state.items, state.datevOptions);
    if (extf.rowCount === 0) return;
    triggerBlobDownload(extf.csvBytes, 'EXTF_Buchungsstapel.csv', 'text/csv;charset=windows-1252');
  });

  document.getElementById('downloadZipBtn').addEventListener('click', () => {
    if (!state.license.pro) {
      proDialog.showModal();
      return;
    }
    const pkg = buildDatevBelegpaketZip(state.items, state.rawFiles, state.datevOptions);
    if (pkg.extf.rowCount === 0) return;
    triggerBlobDownload(pkg.zipBytes, 'DATEV_Belegpaket.zip', 'application/zip');
  });

  // License Dialog Controls
  const openProDialog = () => {
    document.getElementById('licenseFeedback').className = 'status-msg hidden';
    proDialog.showModal();
  };

  document.getElementById('licenseStatusBtn').addEventListener('click', openProDialog);
  document.getElementById('openPricingProBtn')?.addEventListener('click', openProDialog);

  document.getElementById('verifyLicenseBtn').addEventListener('click', async () => {
    const input = document.getElementById('licenseKeyInput');
    const feedback = document.getElementById('licenseFeedback');
    const res = await verifyLicenseKey(input.value);
    if (res.valid) {
      state.license = { pro: true, key: input.value.trim(), payload: res.payload };
      try {
        localStorage.setItem(LICENSE_STORAGE_KEY, state.license.key);
      } catch {
        // Ignore
      }
      feedback.className = 'status-msg ok';
      feedback.textContent = `✓ Ed25519-Signatur gültig! ${res.payload.edition || 'Pro'} ist jetzt offline freigeschaltet.`;
      updateLicenseUI();
      renderDatevSection();
    } else {
      feedback.className = 'status-msg error';
      feedback.textContent = `✕ ${res.reason}`;
    }
  });

  document.getElementById('removeLicenseBtn').addEventListener('click', () => {
    state.license = { pro: false, key: '', payload: null };
    try {
      localStorage.removeItem(LICENSE_STORAGE_KEY);
    } catch {
      // Ignore
    }
    document.getElementById('licenseKeyInput').value = '';
    const feedback = document.getElementById('licenseFeedback');
    feedback.className = 'status-msg ok';
    feedback.textContent = 'Offline-Lizenz entfernt. Anwendung läuft wieder im Free-Modus.';
    updateLicenseUI();
    renderDatevSection();
  });

  restoreSavedLicense();
  globalThis.__BT_LOADED = true;
}

init();
