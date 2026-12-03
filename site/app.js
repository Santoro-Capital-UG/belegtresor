import {
  ENGINE_VERSION,
  auditInvoiceFile,
  base64ToBytes,
  buildDatevBelegpaketZip,
  computeSha256Hex,
  formatIbanSpaced,
  formatMoneyDE,
  generateDatevExtf,
  verifyLicenseKey,
} from './core.js';

// ============================================================================
// Payment & Merchant Configuration (Gumroad / Santoro Capital UG)
// ============================================================================

// Gumroad Checkout URL for BelegTresor Pro (Santoro Capital UG)
export const GUMROAD_CHECKOUT_URL = 'https://santorocapital.gumroad.com/l/belegtresor-pro';

// ============================================================================
// App State
// ============================================================================

const LICENSE_STORAGE_KEY = 'belegtresor_pro_license_key';

const state = {
  items: [],           // Array of audit results (+ sha256, auditedAt)
  rawFiles: new Map(), // fileName -> Uint8Array
  selectedIndex: 0,
  demoCompact: false,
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
    rowOverrides: {}, // rowKey -> { konto?, gegenkonto?, buchungstext? }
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

function formatDateDE(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return isoDate || '—';
  const [y, m, d] = isoDate.slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
}

function formatDateTimeDE(isoTs) {
  const d = isoTs ? new Date(isoTs) : new Date();
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} Uhr`;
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
// Color Scheme Toggle (Light-First Swiss Kanzlei Editorial Default)
// ============================================================================

function initThemeToggle() {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const btn = document.getElementById('themeToggleBtn');
  if (!meta || !btn) return;

  const getCurrentTheme = () =>
    document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';

  const applyTheme = (theme) => {
    const resolved = theme === 'dark' ? 'dark' : 'light';
    meta.content = resolved;
    document.documentElement.setAttribute('data-theme', resolved);
  };

  btn.addEventListener('click', () => {
    const next = getCurrentTheme() === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try {
      localStorage.setItem('color-scheme', next);
    } catch {
      // Ignore storage errors in restricted contexts
    }
  });

  window.addEventListener('storage', (e) => {
    if (e.key === 'color-scheme') {
      applyTheme(e.newValue === 'dark' ? 'dark' : 'light');
    }
  });
}

// ============================================================================
// Dialog Light-Dismiss Fallback (closedby="any" + Safari fallback)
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
    if (saved) {
      const res = await verifyLicenseKey(saved);
      if (res.valid) {
        state.license = { pro: true, key: saved, payload: res.payload };
      }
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
    pill.className = 'btn btn-ok btn-sm btn-license';
    pill.textContent = '✓ Pro aktiv';
    proBanner.classList.remove('hidden');
    proBanner.innerHTML =
      `Aktivierte Offline-Lizenz: <strong>${esc(state.license.payload?.edition || 'BelegTresor Pro')}</strong> ` +
      `(ID: <span class="mono">${esc(state.license.payload?.licenseId || '—')}</span>, gültig bis ${esc(state.license.payload?.exp || 'unbegrenzt')}).`;
    removeBtn.classList.remove('hidden');
    exportHint.textContent =
      'Pro aktiv: Unbegrenzter Monatsstapel, voller EXTF-700-CSV- & Belegpaket-ZIP-Download freigeschaltet.';
  } else {
    pill.className = 'btn btn-sm btn-license';
    pill.textContent = 'Pro · 24 €/Jahr';
    proBanner.classList.add('hidden');
    removeBtn.classList.add('hidden');
    exportHint.textContent =
      'Kostenlos: Einzelprüfung, Sichtbild-vs.-XML-Abgleich, GoBD-Bericht & 3-Zeilen DATEV-Kontierung. Voller CSV- & ZIP-Export mit Pro (24 € / Jahr).';
  }
}

// ============================================================================
// File Ingestion & Samples
// ============================================================================

async function ingestNamedBytes(fileName, bytes, selectNew = true, skipRender = false) {
  const auditedAt = new Date().toISOString();
  try {
    const [result, sha256] = await Promise.all([
      auditInvoiceFile(fileName, bytes),
      computeSha256Hex(bytes),
    ]);
    result.sha256 = sha256;
    result.auditedAt = auditedAt;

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
    const sha256 = await computeSha256Hex(bytes);
    state.items.push({
      fileName,
      fileSize: bytes.length,
      sourceType: 'Unbekannt',
      documentGuid: '',
      sha256,
      auditedAt,
      status: 'FAIL',
      fatalError: err?.message || String(err),
      invoice: null,
      validation: {
        valid: false,
        errorCount: 1,
        warningCount: 0,
        passedCount: 0,
        errors: [],
        warnings: [],
        passed: [],
      },
      trojanCheck: { status: 'N/A', alerts: [], comparisons: [], summary: '' },
    });
    if (selectNew) state.selectedIndex = state.items.length - 1;
  }
  if (!skipRender) renderAll();
}

async function handleFileList(fileList) {
  const files = [...fileList];
  if (files.length === 0) return;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const buf = await f.arrayBuffer();
    await ingestNamedBytes(f.name, new Uint8Array(buf), i === files.length - 1, i < files.length - 1);
  }
  setDemoCompactMode(true);
}

async function loadAllSamples({ compactDemo = false, scroll = true } = {}) {
  const samples = globalThis.BELEGTRESOR_SAMPLES || [];
  if (samples.length === 0) return;
  for (let i = 0; i < samples.length; i++) {
    await ingestNamedBytes(samples[i].filename, base64ToBytes(samples[i].base64), false, true);
  }
  const trojanIdx = state.items.findIndex((x) => x.status === 'TROJANER');
  state.selectedIndex = trojanIdx >= 0 ? trojanIdx : 0;

  if (compactDemo) {
    setDemoCompactMode(true);
  }
  renderAll();
  if (scroll && !compactDemo) {
    document.getElementById('resultsAnchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function setDemoCompactMode(enabled) {
  state.demoCompact = Boolean(enabled);
  const demoBar = document.getElementById('demoModeBar');
  const exitBtn = document.getElementById('exitDemoViewBtn');
  document.body.classList.toggle('demo-compact', state.demoCompact);
  if (demoBar) {
    demoBar.classList.toggle('hidden', !state.demoCompact && state.items.length === 0);
  }
  if (exitBtn) {
    exitBtn.textContent = state.demoCompact ? 'Startansicht einblenden' : 'Kompakte Prüfansicht';
  }
}

function renderSampleButtons() {
  const container = document.getElementById('samplesGrid');
  const samples = globalThis.BELEGTRESOR_SAMPLES || [];
  if (!container) return;

  const shortLabels = {
    'valid-zugferd': 'Gültige ZUGFeRD',
    'trojaner-zugferd': 'Abweichende IBAN (Trojaner)',
    'faulty-xrechnung': 'Fehlerhafte XRechnung',
  };

  container.innerHTML = samples
    .map(
      (s, idx) => `
      ${idx > 0 ? '<span class="sample-sep" aria-hidden="true">·</span>' : ''}
      <button type="button" class="sample-link" data-load-sample="${esc(s.id)}" title="${esc(s.description)}">
        ${esc(shortLabels[s.id] || s.label)}
      </button>
    `
    )
    .join('');

  container.querySelectorAll('[data-load-sample]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const sample = samples.find((x) => x.id === btn.dataset.loadSample);
      if (!sample) return;
      await ingestNamedBytes(sample.filename, base64ToBytes(sample.base64), true);
      setDemoCompactMode(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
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
      await loadAllSamples({ compactDemo: true, scroll: false });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }
}

// ============================================================================
// Split-Screen Invoice Inspector ("Druck-PDF vs. XML-Wahrheit")
// ============================================================================

function extractPdfDisplayMeta(item) {
  const vf = item.pdfInfo?.visibleFacts;
  const lines = vf?.visibleLines || [];
  const inv = item.invoice;

  const findLineValue = (regex) => {
    const line = lines.find((l) => regex.test(l));
    return line || '';
  };

  // Extract visible line items / summary lines from PDF text (excluding header boilerplate)
  const moneyLineRegex = /\d{1,3}(?:\.\d{3})*,\d{2}\s*(?:€|EUR)/;
  const pdfAmountLines = lines.filter((l) => moneyLineRegex.test(l)).slice(0, 5);

  const tc = item.trojanCheck || { comparisons: [] };
  const byKey = (k) => tc.comparisons.find((c) => c.key === k) || null;

  const amountComp = byKey('amount');
  const ibanComp = byKey('iban');
  const idComp = byKey('invoiceId');
  const vatComp = byKey('vatId');

  const pdfSellerLine = lines[0] || inv?.seller?.name || 'Rechnungssteller';
  const rawAddrLine = lines.find((l) => /\b\d{5}\s+[A-ZÄÖÜ]/.test(l)) || '';
  const pdfAddressLine = rawAddrLine.replace(/\s*\|\s*USt-?IdNr\..*$/i, '').replace(/\s*\|\s*/g, ' · ').trim();
  const pdfDateLine = findLineValue(/Datum|Rechnungsdatum/i);

  return {
    lines,
    pdfAmountLines,
    pdfSellerLine,
    pdfAddressLine,
    pdfDateLine,
    amountComp,
    ibanComp,
    idComp,
    vatComp,
  };
}

function renderSplitScreenInspector(item) {
  const inv = item.invoice;
  if (!inv) return '';

  const isHybridPdf = Boolean(item.pdfInfo?.isPdf);
  const tc = item.trojanCheck || { status: 'N/A', alerts: [], comparisons: [], summary: '' };

  if (isHybridPdf) {
    const meta = extractPdfDisplayMeta(item);
    const { amountComp, ibanComp, idComp, vatComp } = meta;
    const isDanger = tc.status === 'DANGER';
    const isWarn = tc.status === 'WARN';
    const toneClass = isDanger ? 'tone-danger' : isWarn ? 'tone-warn' : 'tone-ok';

    const verdictTitle = isDanger
      ? 'ZUGFeRD-Trojaner erkannt: Druck-PDF weicht vom verbindlichen XML ab'
      : isWarn
        ? 'Abweichung zwischen Druck-PDF und XML festgestellt'
        : 'Druck-PDF und steuerliches XML stimmen exakt überein';

    const amountMismatch = amountComp && !amountComp.match;
    const ibanMismatch = ibanComp && !ibanComp.match;
    const idMismatch = idComp && !idComp.match;
    const vatMismatch = vatComp && !vatComp.match;

    const pdfAmountDisplay = amountComp?.pdfValue || formatMoneyDE(inv.monetary.grandTotal, inv.currency);
    const xmlAmountDisplay = amountComp?.xmlValue || formatMoneyDE(inv.monetary.duePayable ?? inv.monetary.grandTotal, inv.currency);
    const pdfIbanDisplay = ibanComp?.pdfValue || formatIbanSpaced(inv.payment.iban);
    const xmlIbanDisplay = ibanComp?.xmlValue || formatIbanSpaced(inv.payment.iban);
    const pdfIdDisplay = idComp?.pdfValue || inv.id || '—';
    const xmlIdDisplay = idComp?.xmlValue || inv.id || '—';

    return `
      <section class="split-inspector-wrap ${toneClass}" aria-label="Split-Screen Vergleich: Druck-PDF vs. XML-Wahrheit">
        <div class="split-verdict-bar">
          <div class="split-verdict-main">
            <span class="split-verdict-icon" aria-hidden="true">
              ${
                isDanger
                  ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>'
                  : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>'
              }
            </span>
            <div>
              <h3 class="split-verdict-title">${esc(verdictTitle)}</h3>
              <p class="split-verdict-sub">${esc(tc.summary)}</p>
            </div>
          </div>
          <div class="split-verdict-pills">
            ${
              amountMismatch && amountComp.diffValue
                ? `<span class="delta-pill">${esc(amountComp.diffValue)} Abweichung</span>`
                : ''
            }
            ${
              isDanger
                ? '<span class="verdict-stamp stamp-danger">DATEV-EXPORT GESPERRT</span>'
                : '<span class="verdict-stamp stamp-ok">FREIGABE ERTEILT</span>'
            }
          </div>
        </div>

        <div class="split-grid">
          <!-- LEFT PANE: VISIBLE PRINT PDF -->
          <div class="split-pane pane-pdf">
            <div class="split-pane-head">
              <div class="split-pane-title-group">
                <span class="pane-eyebrow">Sichtebene · Was der Sachbearbeiter liest</span>
                <strong class="pane-heading">Druck-PDF (Rechnungsbild)</strong>
              </div>
              <span class="pane-tag">PDF/A-3</span>
            </div>

            <div class="invoice-paper">
              <div class="paper-letterhead">
                <div>
                  <div class="paper-seller">${esc(meta.pdfSellerLine)}</div>
                  ${meta.pdfAddressLine ? `<div class="paper-addr">${esc(meta.pdfAddressLine)}</div>` : ''}
                </div>
                <div class="paper-doc-meta">
                  <div><span>Beleg-Nr.:</span> <strong class="mono">${esc(pdfIdDisplay)}</strong></div>
                  <div><span>Datum:</span> <strong class="mono">${esc(formatDateDE(inv.issueDate))}</strong></div>
                </div>
              </div>

              ${
                meta.pdfAmountLines.length > 0
                  ? `<div class="paper-lines" aria-label="Sichtbare Betragszeilen im PDF">
                      <div class="paper-lines-label">Extrahierte Druck-Positionen (PDF-Textstrom)</div>
                      <ul>
                        ${meta.pdfAmountLines.map((ln) => `<li>${esc(ln)}</li>`).join('')}
                      </ul>
                    </div>`
                  : ''
              }

              <div class="compare-field ${amountMismatch ? 'field-pdf-ref' : 'field-ok'}">
                <div class="compare-field-top">
                  <span class="compare-field-label">Ausgewiesener Gesamtbetrag (Druck)</span>
                  <span class="compare-field-tag">${amountMismatch ? 'Sichtbild' : '✓ Identisch'}</span>
                </div>
                <div class="compare-field-val num">${esc(pdfAmountDisplay)}</div>
              </div>

              <div class="compare-field ${ibanMismatch ? 'field-pdf-ref' : 'field-ok'}">
                <div class="compare-field-top">
                  <span class="compare-field-label">Aufgedruckte Zahlungs-IBAN</span>
                  <span class="compare-field-tag">${ibanMismatch ? 'Sichtbild' : '✓ Identisch'}</span>
                </div>
                <div class="compare-field-val mono iban-val">${esc(pdfIbanDisplay)}</div>
              </div>

              ${
                vatMismatch
                  ? `<div class="compare-field field-pdf-ref">
                      <div class="compare-field-top">
                        <span class="compare-field-label">Aufgedruckte USt-IdNr.</span>
                        <span class="compare-field-tag">Sichtbild</span>
                      </div>
                      <div class="compare-field-val mono">${esc(vatComp.pdfValue)}</div>
                    </div>`
                  : ''
              }
            </div>
          </div>

          <!-- CENTER CONNECTOR -->
          <div class="split-connector" aria-hidden="true">
            <div class="connector-badge ${isDanger ? 'is-mismatch' : 'is-match'}">${isDanger ? '≠' : '='}</div>
          </div>

          <!-- RIGHT PANE: BINDING XML TRUTH -->
          <div class="split-pane pane-xml ${isDanger ? 'pane-xml-danger' : 'pane-xml-ok'}">
            <div class="split-pane-head">
              <div class="split-pane-title-group">
                <span class="pane-eyebrow">Steuerlich verbindlich (§ 14 UStG)</span>
                <strong class="pane-heading">XML-Wahrheit (DATEV-Basis)</strong>
              </div>
              <span class="pane-tag mono">${esc(item.embeddedFilename || 'factur-x.xml')}</span>
            </div>

            <div class="xml-truth-sheet">
              <div class="xml-meta-bar">
                <div>
                  <span class="xml-meta-k">Kreditor (XML)</span>
                  <span class="xml-meta-v">${esc(inv.seller.name || '—')}</span>
                </div>
                <div>
                  <span class="xml-meta-k">Beleg-Nr. (BT-1)</span>
                  <span class="xml-meta-v mono ${idMismatch ? 'text-danger' : ''}">${esc(xmlIdDisplay)}</span>
                </div>
              </div>

              <div class="xml-fiscal-mini">
                <div><span>Netto (BT-109)</span><strong class="num">${esc(formatMoneyDE(inv.monetary.taxBasisTotal, inv.currency))}</strong></div>
                <div><span>USt (BT-110)</span><strong class="num">${esc(formatMoneyDE(inv.monetary.taxTotal, inv.currency))}</strong></div>
                <div><span>Fällig (BT-9)</span><strong class="num">${esc(formatDateDE(inv.dueDate))}</strong></div>
              </div>

              <div class="compare-field ${amountMismatch ? 'field-mismatch' : 'field-ok'}">
                <div class="compare-field-top">
                  <span class="compare-field-label">Verbindlicher Zahlbetrag (<span class="mono">BT-112/115</span>)</span>
                  ${
                    amountMismatch
                      ? `<span class="mismatch-pill">${esc(amountComp.diffValue || 'ABWEICHUNG')}</span>`
                      : '<span class="ok-pill">✓ Identisch</span>'
                  }
                </div>
                <div class="compare-field-val num">${esc(xmlAmountDisplay)}</div>
                ${
                  amountMismatch
                    ? `<div class="compare-field-note">Weicht um <strong>${esc(amountComp.diffValue)}</strong> vom gedruckten PDF (${esc(pdfAmountDisplay)}) ab!</div>`
                    : ''
                }
              </div>

              <div class="compare-field ${ibanMismatch ? 'field-mismatch' : 'field-ok'}">
                <div class="compare-field-top">
                  <span class="compare-field-label">Verbindliche Zahlungs-IBAN (<span class="mono">BT-84</span>)</span>
                  ${
                    ibanMismatch
                      ? '<span class="mismatch-pill">MANIPULIERTE IBAN</span>'
                      : '<span class="ok-pill">✓ Identisch</span>'
                  }
                </div>
                <div class="compare-field-val mono iban-val">${esc(xmlIbanDisplay)}</div>
                ${
                  ibanMismatch
                    ? `<div class="compare-field-note">Abweichendes Zielkonto gegenüber Druck-PDF (${esc(pdfIbanDisplay)})!</div>`
                    : ''
                }
              </div>

              ${
                vatMismatch
                  ? `<div class="compare-field field-mismatch">
                      <div class="compare-field-top">
                        <span class="compare-field-label">Verkäufer USt-IdNr. (<span class="mono">BT-31</span>)</span>
                        <span class="mismatch-pill">ABWEICHUNG</span>
                      </div>
                      <div class="compare-field-val mono">${esc(vatComp.xmlValue)}</div>
                    </div>`
                  : ''
              }
            </div>
          </div>
        </div>

        ${
          tc.alerts.length > 0
            ? `<div class="split-alerts-box">
                ${tc.alerts
                  .map(
                    (a) => `
                  <div class="issue-card ${a.severity === 'critical' ? 'error' : 'warning'}">
                    <div class="issue-head">
                      <span class="issue-code">${esc(a.code)}</span>
                      <span class="issue-title">${esc(a.title)}</span>
                    </div>
                    <p class="issue-msg">${esc(a.message)}</p>
                    <p class="issue-fix"><strong>Kanzlei-Sofortmaßnahme:</strong> ${esc(a.fixHint)}</p>
                  </div>
                `
                  )
                  .join('')}
              </div>`
            : ''
        }

        <details class="split-raw-details">
          <summary>Vollständige Feld-Abgleichstabelle &amp; extrahierten PDF-Textstrom anzeigen (${tc.comparisons.length} Prüffelder · ${meta.lines.length} Textzeilen)</summary>
          <div class="split-raw-inner">
            ${
              tc.comparisons.length > 0
                ? `<div class="table-scroll" tabindex="0" role="region" aria-label="Feld-Abgleichstabelle PDF vs XML">
                    <table>
                      <thead>
                        <tr>
                          <th scope="col">Prüffeld</th>
                          <th scope="col">Sichtbares Druck-PDF</th>
                          <th scope="col">Steuerliches XML</th>
                          <th scope="col">Differenz / Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${tc.comparisons
                          .map(
                            (c) => `
                          <tr>
                            <td><strong>${esc(c.label)}</strong></td>
                            <td class="mono">${esc(c.pdfValue)}</td>
                            <td class="mono ${c.match ? '' : 'mismatch-cell'}">${esc(c.xmlValue)}</td>
                            <td>${
                              c.match
                                ? '<span class="badge badge-ok">Identisch</span>'
                                : `<span class="badge badge-danger">${esc(c.diffValue ? `MANIPULIERT (${c.diffValue})` : 'MANIPULIERT')}</span>`
                            }</td>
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
              meta.lines.length > 0
                ? `<pre class="code-box">${esc(meta.lines.join('\n'))}</pre>`
                : ''
            }
          </div>
        </details>
      </section>
    `;
  }

  // Pure XML XRechnung Split-Screen View (Commercial Preview vs. EN-16931 / KoSIT Compliance)
  const v = item.validation;
  const hasIbanErr = v.errors.some((e) => e.code === 'IBAN-MOD97');
  const hasSumErr = v.errors.some((e) => e.code === 'BR-CO-15' || e.code === 'BR-CO-14');
  const hasLeitwegErr = v.errors.some((e) => e.code === 'BR-DE-15');

  return `
    <section class="split-inspector-wrap ${v.valid ? 'tone-ok' : 'tone-warn'}" aria-label="XRechnung Beleg- & Regelinspektor">
      <div class="split-verdict-bar">
        <div class="split-verdict-main">
          <span class="split-verdict-icon" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
          </span>
          <div>
            <h3 class="split-verdict-title">
              ${v.valid ? 'XRechnung XML vollständig konform (EN 16931 & KoSIT)' : `XRechnung XML weist ${v.errorCount} KoSIT / EN-16931 Regelfehler auf`}
            </h3>
            <p class="split-verdict-sub">Reine XML-E-Rechnung (${esc(inv.syntax)}) ohne PDF-Sichtebene — visuelle Rechnungsaufbereitung links, Struktur- &amp; Rechenprüfung rechts.</p>
          </div>
        </div>
        <div class="split-verdict-pills">
          <span class="verdict-stamp ${v.valid ? 'stamp-ok' : 'stamp-danger'}">
            ${v.valid ? 'KONFORM' : `${v.errorCount} REGELFEHLER`}
          </span>
        </div>
      </div>

      <div class="split-grid">
        <div class="split-pane pane-pdf">
          <div class="split-pane-head">
            <div class="split-pane-title-group">
              <span class="pane-eyebrow">Visualisierte Belegansicht</span>
              <strong class="pane-heading">Kaufmännische XRechnung-Vorschau</strong>
            </div>
            <span class="pane-tag">${esc(inv.syntax)}</span>
          </div>

          <div class="invoice-paper">
            <div class="paper-letterhead">
              <div>
                <div class="paper-seller">${esc(inv.seller.name || '—')}</div>
                <div class="paper-addr">${esc([inv.seller.street, inv.seller.postcode, inv.seller.city].filter(Boolean).join(', '))}</div>
              </div>
              <div class="paper-doc-meta">
                <div><span>Beleg-Nr.:</span> <strong class="mono">${esc(inv.id || '—')}</strong></div>
                <div><span>Datum:</span> <strong class="mono">${esc(formatDateDE(inv.issueDate))}</strong></div>
              </div>
            </div>

            <div class="compare-field ${hasLeitwegErr ? 'field-mismatch' : 'field-ok'}">
              <div class="compare-field-top">
                <span class="compare-field-label">Leitweg-ID / Käuferreferenz (<span class="mono">BT-10</span>)</span>
                ${hasLeitwegErr ? '<span class="mismatch-pill">BR-DE-15 FEHLT</span>' : '<span class="ok-pill">✓ Vorhanden</span>'}
              </div>
              <div class="compare-field-val mono">${esc(inv.buyerReference || 'Nicht angegeben')}</div>
            </div>

            <div class="compare-field ${hasSumErr ? 'field-mismatch' : 'field-ok'}">
              <div class="compare-field-top">
                <span class="compare-field-label">Bruttobetrag (<span class="mono">BT-112</span>)</span>
                ${hasSumErr ? '<span class="mismatch-pill">SUMMENFEHLER</span>' : '<span class="ok-pill">✓ Plausibel</span>'}
              </div>
              <div class="compare-field-val num">${esc(formatMoneyDE(inv.monetary.grandTotal, inv.currency))}</div>
              <div class="compare-field-note">Netto ${esc(formatMoneyDE(inv.monetary.taxBasisTotal, inv.currency))} + MwSt ${esc(formatMoneyDE(inv.monetary.taxTotal, inv.currency))}</div>
            </div>

            <div class="compare-field ${hasIbanErr ? 'field-mismatch' : 'field-ok'}">
              <div class="compare-field-top">
                <span class="compare-field-label">Zahlungs-IBAN (<span class="mono">BT-84</span>)</span>
                ${hasIbanErr ? '<span class="mismatch-pill">IBAN-MOD97 UNGÜLTIG</span>' : '<span class="ok-pill">✓ ISO 7064 OK</span>'}
              </div>
              <div class="compare-field-val mono iban-val">${esc(formatIbanSpaced(inv.payment.iban))}</div>
            </div>
          </div>
        </div>

        <div class="split-connector" aria-hidden="true">
          <div class="connector-badge ${v.valid ? 'is-match' : 'is-mismatch'}">${v.valid ? '✓' : '!'}</div>
        </div>

        <div class="split-pane pane-xml ${v.valid ? 'pane-xml-ok' : 'pane-xml-danger'}">
          <div class="split-pane-head">
            <div class="split-pane-title-group">
              <span class="pane-eyebrow">Deterministische KoSIT / EN-16931 Prüfung</span>
              <strong class="pane-heading">Regel- &amp; Rechenbefund</strong>
            </div>
            <span class="pane-tag mono">${v.passedCount} OK · ${v.errorCount} Fehler</span>
          </div>

          <div class="xml-truth-sheet">
            ${
              v.errors.length === 0
                ? `<div class="status-msg ok" style="margin:0;">Alle ${v.passedCount} EN-16931-, KoSIT-BR-DE- und IBAN-Prüfregeln wurden fehlerfrei bestanden.</div>`
                : `<div class="issue-list">
                    ${v.errors
                      .map(
                        (e) => `
                      <div class="issue-card error">
                        <div class="issue-head">
                          <span class="issue-code">${esc(e.code)}</span>
                          <span class="issue-title">${esc(e.title)}</span>
                        </div>
                        <p class="issue-msg">${esc(e.message)}</p>
                        <p class="issue-fix"><strong>Korrekturhinweis:</strong> ${esc(e.fixHint)}</p>
                      </div>
                    `
                      )
                      .join('')}
                  </div>`
            }
          </div>
        </div>
      </div>
    </section>
  `;
}

// ============================================================================
// Archival Print Sheet: 1-Click Druckfähiger GoBD-Prüfbericht
// ============================================================================

function renderGobdPrintSheet(item) {
  const sheet = document.getElementById('gobdPrintSheet');
  if (!sheet) return;
  if (!item) {
    sheet.innerHTML = '';
    return;
  }

  const inv = item.invoice;
  const tc = item.trojanCheck || { status: 'N/A', alerts: [], comparisons: [], summary: '' };
  const v = item.validation || { valid: false, errorCount: 0, warningCount: 0, passedCount: 0, errors: [], warnings: [], passed: [] };
  const extfSingle = generateDatevExtf([item], state.datevOptions);

  const verdictLabel =
    item.status === 'TROJANER'
      ? 'SPERRVERMERK: ZUGFeRD-TROJANER ERKANNT'
      : item.status === 'FAIL'
        ? 'ABGELEHNT: EN-16931 / KoSIT REGELFEHLER'
        : item.status === 'WARN'
          ? 'PRÜFHINWEIS: MANUELLE NACHPRÜFUNG EMPFOHLEN'
          : 'FREIGABE ERTEILT: GEPRÜFT & PLAUSIBEL';

  const verdictTone =
    item.status === 'TROJANER' || item.status === 'FAIL'
      ? 'print-verdict-danger'
      : item.status === 'WARN'
        ? 'print-verdict-warn'
        : 'print-verdict-ok';

  sheet.innerHTML = `
    <div class="print-doc">
      <header class="print-header">
        <div class="print-brand">
          <svg width="36" height="36" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect width="40" height="40" rx="8" fill="#FAF9F6"/>
            <rect x="0.5" y="0.5" width="39" height="39" rx="7.5" stroke="#CCD1CA"/>
            <path d="M13 11H23L28 16V29H13V11Z" fill="#FFFFFF" stroke="#0F5132" stroke-width="2" stroke-linejoin="round"/>
            <path d="M23 11V16H28" fill="#EAF4EE" stroke="#0F5132" stroke-width="2" stroke-linejoin="round"/>
            <circle cx="20.5" cy="22.5" r="3" fill="#0F5132"/>
            <path d="M20.5 24V26.5" stroke="#0F5132" stroke-width="2" stroke-linecap="round"/>
            <circle cx="20.5" cy="22.5" r="1.2" fill="#FFFFFF"/>
          </svg>
          <div>
            <div class="print-brand-name">BelegTresor</div>
            <div class="print-brand-sub">GoBD-Prüfbericht &amp; E-Rechnungs-Verfahrensnachweis</div>
          </div>
        </div>
        <div class="print-meta-right">
          <div><strong>Prüfzeitpunkt:</strong> ${esc(formatDateTimeDE(item.auditedAt))}</div>
          <div><strong>Prüf-GUID:</strong> <span class="mono">${esc(item.documentGuid || '—')}</span></div>
          <div><strong>Umgebung:</strong> BelegTresor v${esc(ENGINE_VERSION)} · 100 % Lokal (CSP connect-src 'none')</div>
        </div>
      </header>

      <div class="print-verdict ${verdictTone}">
        <div class="print-verdict-badge">${esc(verdictLabel)}</div>
        <p>${esc(tc.status !== 'N/A' ? tc.summary : v.valid ? 'Alle deterministischen EN-16931- und KoSIT-Regeln bestanden.' : `${v.errorCount} Regelfehler gemäß EN 16931 / KoSIT XRechnung festgestellt.`)}</p>
      </div>

      <section class="print-section">
        <h2>1. Kryptografischer Archiv-Nachweis (GoBD-Integrität)</h2>
        <table class="print-kv-table">
          <tbody>
            <tr>
              <th>Geprüfte Datei</th>
              <td class="mono">${esc(item.fileName)} (${(item.fileSize / 1024).toFixed(1)} KB)</td>
              <th>Format / Profil</th>
              <td>${esc(item.sourceType)} · ${esc(inv?.profileLabel || 'Kein XML')}</td>
            </tr>
            <tr>
              <th>SHA-256 Fingerabdruck</th>
              <td colspan="3" class="mono print-hash">${esc(item.sha256 || 'Nicht verfügbar')}</td>
            </tr>
          </tbody>
        </table>
      </section>

      ${
        inv
          ? `<section class="print-section">
              <h2>2. Extrahierte Steuer- &amp; Belegdaten (XML-Datensatz gem. § 14 UStG)</h2>
              <table class="print-kv-table">
                <tbody>
                  <tr>
                    <th>Rechnungssteller</th>
                    <td><strong>${esc(inv.seller.name || '—')}</strong><br>${esc([inv.seller.street, inv.seller.postcode, inv.seller.city].filter(Boolean).join(', '))}</td>
                    <th>Rechnungsempfänger</th>
                    <td><strong>${esc(inv.buyer.name || '—')}</strong><br>Leitweg/Ref: ${esc(inv.buyerReference || '—')}</td>
                  </tr>
                  <tr>
                    <th>Rechnungsnummer</th>
                    <td class="mono"><strong>${esc(inv.id || '—')}</strong></td>
                    <th>Datum / Fälligkeit</th>
                    <td class="mono">${esc(formatDateDE(inv.issueDate))} · Fällig: ${esc(formatDateDE(inv.dueDate))}</td>
                  </tr>
                  <tr>
                    <th>Netto / Umsatzsteuer</th>
                    <td class="num">${esc(formatMoneyDE(inv.monetary.taxBasisTotal, inv.currency))} / ${esc(formatMoneyDE(inv.monetary.taxTotal, inv.currency))}</td>
                    <th>Brutto / Zahlbetrag</th>
                    <td class="num"><strong>${esc(formatMoneyDE(inv.monetary.grandTotal, inv.currency))}</strong></td>
                  </tr>
                  <tr>
                    <th>Verkäufer USt-IdNr.</th>
                    <td class="mono">${esc(inv.seller.vatId || '—')}</td>
                    <th>Zahlungs-IBAN (XML)</th>
                    <td class="mono"><strong>${esc(formatIbanSpaced(inv.payment.iban))}</strong></td>
                  </tr>
                </tbody>
              </table>
            </section>`
          : ''
      }

      ${
        tc.comparisons.length > 0
          ? `<section class="print-section">
              <h2>3. ZUGFeRD-Trojaner-Abgleich (Sichtbares Druck-PDF vs. Steuerliches XML)</h2>
              <table class="print-table">
                <thead>
                  <tr>
                    <th>Prüffeld</th>
                    <th>Sichtbares Druck-PDF</th>
                    <th>Steuerlich verbindliches XML</th>
                    <th>Befund</th>
                  </tr>
                </thead>
                <tbody>
                  ${tc.comparisons
                    .map(
                      (c) => `
                    <tr class="${c.match ? '' : 'print-row-danger'}">
                      <td><strong>${esc(c.label)}</strong></td>
                      <td class="mono">${esc(c.pdfValue)}</td>
                      <td class="mono"><strong>${esc(c.xmlValue)}</strong></td>
                      <td>${c.match ? 'Identisch (OK)' : `ABWEICHUNG${c.diffValue ? ` (${esc(c.diffValue)})` : ''}`}</td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </section>`
          : ''
      }

      <section class="print-section">
        <h2>${tc.comparisons.length > 0 ? '4' : '3'}. EN-16931 &amp; KoSIT BR-DE / BR-CO Regelprüfung</h2>
        <p class="print-summary-line">
          Ergebnis: <strong>${v.passedCount} Regeln bestanden</strong> ·
          <strong>${v.errorCount} Fehler</strong> ·
          <strong>${v.warningCount} Hinweise</strong>
        </p>
        ${
          v.errors.length + v.warnings.length > 0
            ? `<table class="print-table">
                <thead>
                  <tr>
                    <th>Regelcode</th>
                    <th>Schwere</th>
                    <th>Beschreibung &amp; Korrekturhinweis</th>
                  </tr>
                </thead>
                <tbody>
                  ${[...v.errors, ...v.warnings]
                    .map(
                      (e) => `
                    <tr class="${e.severity === 'error' ? 'print-row-danger' : ''}">
                      <td class="mono"><strong>${esc(e.code)}</strong></td>
                      <td>${e.severity === 'error' ? 'Fehler' : 'Hinweis'}</td>
                      <td><strong>${esc(e.title)}:</strong> ${esc(e.message)}<br><em>Maßnahme:</em> ${esc(e.fixHint)}</td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>`
            : `<p class="print-ok-note">Alle geprüften EN-16931-, KoSIT-BR-DE-, Summen- (BR-CO-14/15/16) und IBAN-ISO-7064-Prüfregeln sind erfüllt.</p>`
        }
      </section>

      <section class="print-section">
        <h2>${tc.comparisons.length > 0 ? '5' : '4'}. DATEV EXTF-700 Buchungsvorschlag (SKR${esc(state.datevOptions.skr)})</h2>
        ${
          extfSingle.entries.length > 0
            ? `<table class="print-table">
                <thead>
                  <tr>
                    <th class="num">Umsatz</th>
                    <th>S/H</th>
                    <th>Konto</th>
                    <th>Gegenkonto</th>
                    <th>BU</th>
                    <th>Datum</th>
                    <th>Belegfeld 1</th>
                    <th>Buchungstext</th>
                  </tr>
                </thead>
                <tbody>
                  ${extfSingle.entries
                    .map(
                      (r) => `
                    <tr>
                      <td class="num mono">${esc(r.umsatz)}</td>
                      <td class="mono">${esc(r.sh)}</td>
                      <td class="mono">${esc(r.konto)}</td>
                      <td class="mono">${esc(r.gegenkonto)}</td>
                      <td class="mono">${esc(r.bu)}</td>
                      <td class="mono">${esc(r.belegdatum)}</td>
                      <td class="mono">${esc(r.belegfeld1)}</td>
                      <td>${esc(r.buchungstext)}</td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>`
            : `<p class="print-blocked-note">DATEV-Export für diesen Beleg automatisch gesperrt (Trojaner-Sperrvermerk oder fehlendes XML).</p>`
        }
      </section>

      <footer class="print-footer">
        <div class="print-sign-grid">
          <div class="print-sign-box"><span>Geprüft durch (Sachbearbeiter / Kanzlei)</span></div>
          <div class="print-sign-box"><span>Datum &amp; Freigabe-Handzeichen</span></div>
        </div>
        <div class="print-legal">
          Erstellt offline mit BelegTresor (Santoro Capital UG) · Keine Datenübertragung an externe Server · Gemäß BMF-Schreiben zur E-Rechnung (§ 14 UStG) &amp; GoBD.
        </div>
      </footer>
    </div>
  `;
}

// ============================================================================
// Rendering Results, Audit Inspector & DATEV Export Preview
// ============================================================================

function statusBadgeHtml(status) {
  switch (status) {
    case 'PASS':
      return '<span class="badge badge-ok">✓ Gültig</span>';
    case 'TROJANER':
      return '<span class="badge badge-danger">Trojaner-Alarm</span>';
    case 'FAIL':
      return '<span class="badge badge-danger">Regelfehler</span>';
    case 'WARN':
      return '<span class="badge badge-warn">Hinweis</span>';
    default:
      return '<span class="badge badge-info">Geprüft</span>';
  }
}

function renderAll() {
  const resultsWrap = document.getElementById('resultsSection');
  const demoBar = document.getElementById('demoModeBar');
  const demoText = document.getElementById('demoModeText');
  const hasFiles = state.items.length > 0;
  document.body.classList.toggle('has-files', hasFiles);
  document.body.classList.remove('reveal-landing-sections');

  if (!hasFiles) {
    resultsWrap.classList.add('hidden');
    if (demoBar) demoBar.classList.add('hidden');
    document.body.classList.remove('demo-compact');
    renderGobdPrintSheet(null);
    return;
  }
  resultsWrap.classList.remove('hidden');
  if (demoBar) {
    demoBar.classList.remove('hidden');
  }
  if (demoText) {
    const count = state.items.length;
    demoText.textContent =
      count === 1
        ? '1 Beleg lokal geprüft — Druck-PDF vs. XML & EN 16931 aktiv'
        : `${count} Belege lokal geprüft — Druck-PDF vs. XML & DATEV-Stapel aktiv`;
  }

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
          <button type="button" class="invoice-item ${item.status === 'TROJANER' ? 'invoice-item-trojan' : ''}" data-select-idx="${idx}" aria-current="${idx === state.selectedIndex ? 'true' : 'false'}">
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

  const shortHash = item.sha256 ? `${item.sha256.slice(0, 8)}…` : '';

  headerEl.innerHTML = `
    <div class="detail-head-meta">
      <h2>${esc(item.fileName)}</h2>
      <div class="panel-sub-meta">
        ${esc(item.sourceType)} · ${esc(item.invoice?.profileLabel || 'Kein XML')} · ${(item.fileSize / 1024).toFixed(1)} KB${shortHash ? ` · <span class="mono no-break" title="GoBD SHA-256: ${esc(item.sha256)}">SHA-256: ${esc(shortHash)}</span>` : ''}
      </div>
    </div>
    <div class="detail-head-actions">
      ${statusBadgeHtml(item.status)}
      <button type="button" class="btn btn-sm btn-print" id="printAuditBtn" title="Druckfähigen GoBD-Prüfbericht als Druck oder PDF speichern">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
        GoBD-Prüfbericht drucken
      </button>
      <button type="button" class="btn btn-ghost btn-sm" id="removeCurrentBtn" title="Beleg entfernen">Entfernen</button>
    </div>
  `;

  document.getElementById('printAuditBtn')?.addEventListener('click', () => {
    renderGobdPrintSheet(item);
    window.print();
  });

  document.getElementById('removeCurrentBtn')?.addEventListener('click', () => {
    state.rawFiles.delete(item.fileName);
    state.items.splice(state.selectedIndex, 1);
    renderAll();
  });

  let html = '';

  // 1. Flagship Interactive Split-Screen Inspector ("Druck-PDF vs. XML-Wahrheit")
  if (item.invoice) {
    html += renderSplitScreenInspector(item);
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
          <dd>${esc(inv.seller.name || '—')}<br><span class="meta-sub">${esc([inv.seller.street, inv.seller.postcode, inv.seller.city].filter(Boolean).join(', '))}</span></dd>
        </div>
        <div class="meta-box">
          <dt>Käufer (Empfänger)</dt>
          <dd>${esc(inv.buyer.name || '—')}<br><span class="meta-sub">Ref/Leitweg: ${esc(inv.buyerReference || '—')}</span></dd>
        </div>
        <div class="meta-box">
          <dt>Belegdaten</dt>
          <dd class="mono">${esc(inv.id || '—')}</dd>
          <dd class="meta-sub">Datum: ${esc(formatDateDE(inv.issueDate))} · Fällig: ${esc(formatDateDE(inv.dueDate))}</dd>
        </div>
        <div class="meta-box">
          <dt>GoBD SHA-256 Nachweis</dt>
          <dd class="mono hash-preview" title="${esc(item.sha256 || '')}">${esc(item.sha256 ? `${item.sha256.slice(0, 20)}…` : '—')}</dd>
          <dd class="meta-sub">Geprüft: ${esc(formatDateTimeDE(item.auditedAt))}</dd>
        </div>
      </dl>
    `;
  }

  // 3. EN-16931 & KoSIT BR-DE / BR-CO Rule Summary (compact for hybrid PDFs, full list for errors/passed)
  const v = item.validation;
  const alreadyShowedXmlErrors = !item.pdfInfo?.isPdf && item.invoice && v.errors.length > 0;
  if (!alreadyShowedXmlErrors) {
    html += `<h3 class="detail-subhead">EN-16931 &amp; KoSIT BR-DE / BR-CO Regelprüfung</h3>`;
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
              <span class="meta-sub">(${esc(issue.field)})</span>
            </div>
            <p class="issue-msg">${esc(issue.message)}</p>
            <p class="issue-fix"><strong>Korrekturhinweis:</strong> ${esc(issue.fixHint)}</p>
          </div>
        `;
      }
      html += `</div>`;
    }
  }

  if (v.passed.length > 0) {
    html += `
      <details class="detail-disclosure">
        <summary>✓ ${v.passed.length} bestandene EN-16931 &amp; KoSIT Prüfregeln anzeigen</summary>
        <ul class="passed-rules-list">
          ${v.passed.map((p) => `<li><strong class="mono">${esc(p.code)}</strong>: ${esc(p.title)}</li>`).join('')}
        </ul>
      </details>
    `;
  }

  // 4. Line Items Table
  if (item.invoice?.lines?.length > 0) {
    html += `
      <details class="detail-disclosure" open>
        <summary>Rechnungspositionen im XML (${item.invoice.lines.length})</summary>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Rechnungspositionen" style="margin-top:10px;">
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
  renderGobdPrintSheet(item);
}

// ============================================================================
// DATEV EXTF-700 Console with Inline Editable Kontierung (SKR03 / SKR04)
// ============================================================================

function syncSkrControls() {
  const select = document.getElementById('optSkr');
  if (select && select.value !== state.datevOptions.skr) {
    select.value = state.datevOptions.skr;
  }
  document.querySelectorAll('[data-skr-preset]').forEach((btn) => {
    const active = btn.dataset.skrPreset === state.datevOptions.skr;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  const drawerSummary = document.getElementById('datevSettingsSummary');
  if (drawerSummary) {
    const skr = state.datevOptions.skr || '03';
    const berater = state.datevOptions.beraterNr || '1001';
    const mandant = state.datevOptions.mandantenNr || '1';
    const dirSuffix = state.datevOptions.direction === 'outgoing' ? ' · Ausgang' : '';
    const acctSuffix = state.datevOptions.defaultAccount ? ` · Konto ${state.datevOptions.defaultAccount}` : '';
    drawerSummary.textContent = `DATEV-Parameter anpassen (SKR${skr} · Berater ${berater} · Mandant ${mandant}${dirSuffix}${acctSuffix})`;
  }
}

function updateRawCsvAndResetState() {
  const extf = generateDatevExtf(state.items, state.datevOptions);
  const rawPreview = document.getElementById('datevRawPreview');
  const resetBtn = document.getElementById('resetKontierungBtn');

  if (rawPreview) {
    const rawLines = extf.csvText.split('\r\n');
    const maxLines = state.license.pro ? rawLines.length : Math.min(rawLines.length, 5);
    rawPreview.textContent = rawLines.slice(0, maxLines).join('\n');
  }

  const hasOverrides = Object.keys(state.datevOptions.rowOverrides || {}).length > 0;
  if (resetBtn) {
    resetBtn.classList.toggle('hidden', !hasOverrides);
  }

  const currentItem = state.items[state.selectedIndex];
  if (currentItem) renderGobdPrintSheet(currentItem);
}

function renderDatevSection() {
  syncSkrControls();
  const extf = generateDatevExtf(state.items, state.datevOptions);
  const previewBody = document.getElementById('datevPreviewBody');
  const statsEl = document.getElementById('datevStats');

  const rowsToShow = state.license.pro ? extf.entries : extf.previewRows;
  const hiddenCount = Math.max(0, extf.entries.length - rowsToShow.length);

  statsEl.innerHTML =
    `Format 700 · v13 · SKR${esc(state.datevOptions.skr)} · <strong>${extf.columnCount} Spalten</strong> · ` +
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
        .map((r) => {
          const ov = state.datevOptions.rowOverrides[r.rowKey] || {};
          const kontoEdited = ov.konto && ov.konto !== r.defaultKonto;
          const gegenEdited = ov.gegenkonto && ov.gegenkonto !== r.defaultGegenkonto;
          const textEdited = ov.buchungstext && ov.buchungstext !== r.defaultBuchungstext;
          return `
            <tr>
              <td class="num mono"><strong>${esc(r.umsatz)}</strong></td>
              <td class="mono">${esc(r.sh)}</td>
              <td class="mono">${esc(r.wkz)}</td>
              <td>
                <input type="text" class="datev-inline-input datev-acct-input mono ${kontoEdited ? 'is-edited' : ''}"
                  value="${esc(r.konto)}" maxlength="8" inputmode="numeric" list="datevKontoList"
                  aria-label="Konto für ${esc(r.belegfeld1)}"
                  data-datev-field="konto" data-row-key="${esc(r.rowKey)}">
              </td>
              <td>
                <input type="text" class="datev-inline-input datev-acct-input mono ${gegenEdited ? 'is-edited' : ''}"
                  value="${esc(r.gegenkonto)}" maxlength="8" inputmode="numeric" list="datevGegenkontoList"
                  aria-label="Gegenkonto für ${esc(r.belegfeld1)}"
                  data-datev-field="gegenkonto" data-row-key="${esc(r.rowKey)}">
              </td>
              <td class="mono">${esc(r.bu)}</td>
              <td class="mono">${esc(r.belegdatum)}</td>
              <td class="mono">${esc(r.belegfeld1)}</td>
              <td>
                <input type="text" class="datev-inline-input datev-text-input ${textEdited ? 'is-edited' : ''}"
                  value="${esc(r.buchungstext)}" maxlength="60"
                  aria-label="Buchungstext für ${esc(r.belegfeld1)}"
                  data-datev-field="buchungstext" data-row-key="${esc(r.rowKey)}">
              </td>
            </tr>
          `;
        })
        .join('') +
      (hiddenCount > 0
        ? `<tr><td colspan="9" style="text-align:center; background:var(--brand-soft); color:var(--brand); font-weight:600;">+ ${hiddenCount} weitere Buchungszeile(n) in der Free-Vorschau ausgeblendet — mit Pro alle Zeilen als CSV &amp; Belegpaket-ZIP exportieren.</td></tr>`
        : '');

    // Bind live inline editing without re-rendering DOM (keeps focus/caret smooth!)
    previewBody.querySelectorAll('[data-datev-field]').forEach((input) => {
      input.addEventListener('input', () => {
        const key = input.dataset.rowKey;
        const field = input.dataset.datevField;
        if (!key || !field) return;

        let val = input.value;
        if (field === 'konto' || field === 'gegenkonto') {
          val = val.replace(/\D/g, '').slice(0, 8);
          if (input.value !== val) input.value = val;
        } else if (field === 'buchungstext') {
          val = val.slice(0, 60);
        }

        if (!state.datevOptions.rowOverrides[key]) {
          state.datevOptions.rowOverrides[key] = {};
        }
        if (val.trim() === '') {
          delete state.datevOptions.rowOverrides[key][field];
          if (Object.keys(state.datevOptions.rowOverrides[key]).length === 0) {
            delete state.datevOptions.rowOverrides[key];
          }
          input.classList.remove('is-edited');
        } else {
          state.datevOptions.rowOverrides[key][field] = val;
          input.classList.add('is-edited');
        }
        updateRawCsvAndResetState();
      });
    });
  }

  updateRawCsvAndResetState();
}

// ============================================================================
// Wire Interactions & Bootstrap
// ============================================================================

async function init() {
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

  document.getElementById('demoUploadBtn')?.addEventListener('click', () => fileInput.click());
  document.getElementById('addMoreFilesBtn')?.addEventListener('click', () => fileInput.click());
  document.getElementById('exitDemoViewBtn')?.addEventListener('click', () => {
    setDemoCompactMode(!state.demoCompact);
  });

  document.querySelectorAll('a[href="#funktionsweise"], a[href="#preise"]').forEach((link) => {
    link.addEventListener('click', (e) => {
      if (document.body.classList.contains('has-files')) {
        e.preventDefault();
        document.body.classList.add('reveal-landing-sections');
        const target = document.querySelector(link.getAttribute('href'));
        target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });

  document.getElementById('clearAllBtn').addEventListener('click', () => {
    state.items = [];
    state.rawFiles.clear();
    state.selectedIndex = 0;
    state.datevOptions.rowOverrides = {};
    renderAll();
  });

  // SKR03 / SKR04 Quick-Toggle Presets
  document.querySelectorAll('[data-skr-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.datevOptions.skr = btn.dataset.skrPreset === '04' ? '04' : '03';
      // Clear per-row Konto overrides when switching Kontenrahmen so SKR defaults apply cleanly
      for (const key of Object.keys(state.datevOptions.rowOverrides)) {
        delete state.datevOptions.rowOverrides[key].konto;
        if (Object.keys(state.datevOptions.rowOverrides[key]).length === 0) {
          delete state.datevOptions.rowOverrides[key];
        }
      }
      renderDatevSection();
    });
  });

  document.getElementById('resetKontierungBtn')?.addEventListener('click', () => {
    state.datevOptions.rowOverrides = {};
    renderDatevSection();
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

  await restoreSavedLicense();

  // ?demo=1 Query Support: Automatically load all 3 sample invoices & select ZUGFeRD-Trojaner (#2)
  const params = new URLSearchParams(location.search);
  if (params.get('demo') === '1') {
    await loadAllSamples({ compactDemo: true, scroll: false });
  }

  globalThis.__BT_LOADED = true;
}

init();
