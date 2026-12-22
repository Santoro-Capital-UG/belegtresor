import {
  ENGINE_VERSION,
  auditInvoiceFile,
  base64ToBytes,
  buildDatevBelegpaketZip,
  computeSha256Hex,
  formatIbanSpaced,
  formatMoneyDE,
  generateDatevExtf,
  datevExclusionReason,
  planDatevBatch,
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
  hasSamples: false,
  busy: false,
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

// The labels and checkout show the same selection as the actual exports.
// Leave all filenames, amounts and document identifiers inside the browser.
let licenseRevision = 0;
let fromExport = false;
function emptyLicense() {
  return { pro: false, key: '', payload: null };
}

async function restoreSavedLicense(anotherTab = false) {
  let saved;
  try { saved = localStorage.getItem(LICENSE_STORAGE_KEY); }
  catch { if (!anotherTab) updateLicenseUI(); return; }
  const revision = ++licenseRevision;
  const result = saved ? await verifyLicenseKey(saved).catch(() => null) : null;
  if (revision !== licenseRevision) return;
  state.license = result?.valid ? { pro: true, key: saved, payload: result.payload } : emptyLicense();
  updateLicenseUI();
  if (!anotherTab) return;
  document.getElementById('licenseKeyInput').value = '';
  document.getElementById('licenseFeedback').className = 'status-msg hidden';
  if (!state.busy && state.items.length) renderDatevSection();
  if (state.license.pro && document.getElementById('proDialog').open) {
    document.getElementById('proDialog').close();
  }
}

function updateBatchOffer() {
  const byId = id => document.getElementById(id);
  const own = state.items.length > 0 && !state.hasSamples;
  const active = state.license.pro;
  const pending = state.busy;
  const link = byId('buyLicenseLink');
  const box = byId('batchOffer');
  const message = byId('batchOfferCaution');
  const demo = !pending && state.hasSamples;
  const hasSelection = !pending && state.items.length > 0;
  let direct = false;
  let blocked = pending;
  box.hidden = active || (!pending && !hasSelection);
  for (const id of ['proActivation','proKeyField','verifyLicenseBtn']) byId(id).hidden = active;
  byId('usePrivateBatch').hidden = !demo;
  byId('reviewBatch').hidden = true;
  byId('batchOfferTitle').textContent = pending ? 'Prüfung läuft' : '';
  byId('batchOfferCount').textContent = pending ? 'Bitte warten Sie, bis alle Belege eingelesen sind.' : '';
  message.textContent = '';
  if (!box.hidden && hasSelection) {
    const extf = generateDatevExtf(state.items, state.datevOptions);
    const total = state.items.length;
    const count = planDatevBatch(state.items, state.datevOptions).exportable.length;
    const held = total - count;
    const rows = extf.rowCount === 1 ? '1 Buchungszeile' : extf.rowCount + ' Buchungszeilen';
    const title = demo ? 'Musterbelege' : 'Ihr Stapel';
    byId('batchOfferTitle').textContent = title + (extf.year ? ' · ' + extf.year : '');
    byId('batchOfferCount').textContent = (total === 1 ? (count ? '1 Beleg' : 'Kein Beleg') : count + ' von ' + total + ' Belegen') + ' im Export · ' + rows + ' · SKR' + state.datevOptions.skr;
    const hints = [];
    if (demo) {
      hints.push('Das kostenlose Musterpaket enthält Beispieldaten. Prüfen Sie Ihre eigenen Belege vor dem Kauf.');
    } else if (!count || !extf.rowCount) {
      blocked = true;
      hints.push(extf.skippedPeriodCount ? 'Wählen Sie zuerst ein Kalenderjahr.' :
        'Für diese Auswahl gibt es keine Buchungszeile. Pro ändert die Ausschlussgründe nicht.');
    } else {
      if (held) hints.push(held === 1 ? 'Ein Beleg bleibt außerhalb dieser Auswahl.' :
        held + ' Belege bleiben außerhalb dieser Auswahl.');
      if (state.datevOptions.includeUnsafe) {
        hints.push('Sie haben Abweichungen zwischen PDF und XML zugelassen. Prüfen Sie die Werte vor dem Export.');
      }
      direct = fromExport && !state.datevOptions.includeUnsafe;
    }
    byId('reviewBatch').hidden = !own || !(blocked || state.datevOptions.includeUnsafe);
    message.textContent = hints.join(' ');
  }
  message.hidden = !message.textContent;
  byId('proFeatures').hidden = active || blocked;
  byId('proFeatures').open = !own || !fromExport;
  byId('proPurchase').hidden = active || blocked || (demo && fromExport);
  const live = location.hostname === 'belegtresor.com';
  link.href = live ? '/go/belegtresor-pro' + (direct ? '?from=stapel' : '') :
    GUMROAD_CHECKOUT_URL + (direct ? '?wanted=true' : '');
  link.textContent = direct ? 'CSV und ZIP für 24 € freischalten' : 'Für 24 € bei Gumroad kaufen';
}

function updateLicenseUI() {
  const active = state.license.pro;
  const pill = document.getElementById('licenseStatusBtn');
  const proBanner = document.getElementById('proActiveBanner');
  pill.className = 'btn btn-sm btn-license' + (active ? ' btn-ok' : '');
  pill.textContent = active ? '✓ Pro aktiv' : 'Pro · 24 €/Jahr';
  proBanner.classList.toggle('hidden', !active);
  proBanner.textContent = active ? 'Pro ist aktiv.' +
    (state.license.payload?.exp ? ' Gültig bis ' + state.license.payload.exp + '.' : '') : '';
  document.getElementById('removeLicenseBtn').classList.toggle('hidden', !active);
  document.getElementById('exportGateHint').textContent = active ?
    'Pro ist aktiv. Sie können die CSV oder das ZIP mit CSV, Zuordnung und Originalbelegen speichern.' :
    'Prüfbericht und Vorschau sind kostenlos. CSV und ZIP kosten einmalig 24 € zzgl. MwSt. für 12 Monate ab erster Aktivierung.';
  document.getElementById('csvAction').textContent = active ? 'EXTF_Buchungsstapel.csv' : 'CSV-Export prüfen · Pro';
  document.getElementById('packageAction').textContent = active ? 'DATEV_Belegpaket.zip (document.xml v6)' : 'Belegpaket prüfen · Pro';
  updateBatchOffer();
}


// ============================================================================
// File Ingestion & Samples
// ============================================================================

// Keep example invoices in an isolated batch. Do not lose a real invoice just
// because another file in the user's selection happens to share its name.
function resetExportOverride() {
  state.datevOptions.includeUnsafe = false;
  delete state.datevOptions.calendarYear;
  document.getElementById('optIncludeUnsafe').checked = false;
}

function clearBatch() {
  state.items = [];
  state.rawFiles.clear();
  state.selectedIndex = 0;
  state.hasSamples = false;
  delete state.datevOptions.batchName;
  state.datevOptions.rowOverrides = {};
  resetExportOverride();
  setDemoCompactMode(false);
}

function distinctName(name) {
  if (!state.rawFiles.has(name)) return name;
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let i = 2;
  while (state.rawFiles.has(stem + ' (' + i + ')' + ext)) i++;
  return stem + ' (' + i + ')' + ext;
}

async function ingestNamedBytes(fileName, bytes) {
  const auditedAt = new Date().toISOString();
  const sha256 = await computeSha256Hex(bytes);
  const existing = state.items.findIndex((item) => item.sha256 === sha256);
  if (existing >= 0) {
    state.selectedIndex = existing;
    return;
  }
  fileName = distinctName(fileName);
  let result;
  try {
    result = await auditInvoiceFile(fileName, bytes);
  } catch (err) {
    result = {
      fileName, fileSize: bytes.length, sourceType: 'Unbekannt', documentGuid: '',
      status: 'FAIL', fatalError: err?.message || String(err), invoice: null,
      validation: { valid: false, errorCount: 1, warningCount: 0, passedCount: 0,
        errors: [], warnings: [], passed: [] },
      trojanCheck: { status: 'N/A', alerts: [], comparisons: [], summary: '' },
    };
  }
  state.rawFiles.set(fileName, bytes);
  state.items.push({ ...result, sha256, auditedAt });
  state.selectedIndex = state.items.length - 1;
}

function showBatchNote(message) {
  const note = document.getElementById('batchNote');
  note.textContent = message;
  note.hidden = !message;
}

async function handleFileList(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length || state.busy) return;
  state.busy = true;
  const replaced = state.hasSamples;
  const before = replaced ? 0 : state.items.length;
  let unreadable = 0;
  let loaded = 0;
  showBatchNote('Belege werden lokal geprüft …');
  try {
    resetExportOverride();
    for (const file of files) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (state.hasSamples) clearBatch();
        await ingestNamedBytes(file.name, bytes);
        loaded++;
      } catch {
        unreadable++;
      }
    }
    const notes = [];
    if (loaded && replaced) {
      notes.push('Die Beispielbelege wurden entfernt.');
      if (location.protocol.startsWith('http')) history.replaceState(null, '', location.pathname);
    }
    const duplicates = loaded - (state.items.length - before);
    if (loaded && duplicates > 0) notes.push('Identische Dateien übersprungen: ' + duplicates + '.');
    if (unreadable) notes.push('Nicht lesbare Dateien: ' + unreadable + '. Bitte erneut auswählen.');
    showBatchNote(notes.join(' '));
    if (loaded) setDemoCompactMode(true);
    renderAll();
  } finally {
    state.busy = false;
    if (document.getElementById('proDialog').open) updateBatchOffer();
  }
}

async function loadAllSamples({ compactDemo = false, scroll = true, exampleId = null, duplicate = false } = {}) {
  const examples = globalThis.BELEGTRESOR_SAMPLES || [];
  const samples = exampleId === 'prepayment'
    ? [globalThis.BELEGTRESOR_PREPAYMENT].filter(Boolean)
    : examples.filter(s => !exampleId || s.id === exampleId);
  if (!samples.length || state.busy) return;
  if (state.items.length && !state.hasSamples) {
    showBatchNote('Ihre Belege bleiben geöffnet. Für Beispiele bitte zuerst den Stapel leeren.');
    return;
  }
  state.busy = true;
  try {
    clearBatch();
    showBatchNote('');
    state.hasSamples = true;
    state.datevOptions.batchName = 'MUSTER - nicht buchen';
    for (const sample of samples) {
      await ingestNamedBytes(sample.filename, base64ToBytes(sample.base64));
      state.datevOptions.rowOverrides[sample.filename] = {buchungstext:'MUSTER - nur zur Ansicht - nicht buchen'};
    }
    if (duplicate) {
      const attachment = state.items[0].pdfInfo.primaryXml;
      const name = '01_rechnung_als_xml.xml';
      await ingestNamedBytes(name, attachment.bytes);
      state.datevOptions.rowOverrides[name] = {buchungstext:'MUSTER - nur zur Ansicht - nicht buchen'};
    }
    state.selectedIndex = Math.max(0, state.items.findIndex(x => x.status === 'TROJANER'));
    if (duplicate) state.selectedIndex = 1;
    if (compactDemo) setDemoCompactMode(true);
    renderAll();
    if (scroll && !compactDemo) document.getElementById('resultsAnchor')?.scrollIntoView({ block: 'start' });
  } finally {
    state.busy = false;
    if (document.getElementById('proDialog').open) updateBatchOffer();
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
  const samples = [...(globalThis.BELEGTRESOR_SAMPLES || [])];
  if (globalThis.BELEGTRESOR_PREPAYMENT) samples.push(globalThis.BELEGTRESOR_PREPAYMENT);
  if (!container) return;

  const shortLabels = {
    'valid-zugferd': 'Gültige ZUGFeRD',
    'trojaner-zugferd': 'Abweichende IBAN',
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
      await loadAllSamples({ compactDemo: true, scroll: false, exampleId: sample.id });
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

  const duplicate = document.createElement('button');
  duplicate.className = 'sample-link';
  duplicate.type = 'button';
  duplicate.id = 'loadDuplicatesBtn';
  duplicate.textContent = 'Doppelte Rechnung';
  duplicate.addEventListener('click', async () => {
    await loadAllSamples({compactDemo:true, scroll:false, exampleId:'valid-zugferd', duplicate:true});
    if (state.hasSamples) window.scrollTo({top:0, behavior:'smooth'});
  });
  const separator = document.createElement('span');
  separator.className = 'sample-sep';
  separator.setAttribute('aria-hidden','true');
  separator.textContent = '·';
  container.append(separator, duplicate);

  const loadAllBtn = document.getElementById('loadAllSamplesBtn');
  if (loadAllBtn) {
    loadAllBtn.addEventListener('click', async (event) => {
      if (!state.busy && !state.items.length && navigator.onLine && location.protocol.startsWith('http')) return;
      event.preventDefault();
      if (state.busy) return;
      await loadAllSamples({ compactDemo: true, scroll: false });
      if (state.hasSamples) window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }
}

// ============================================================================
// Split-Screen Invoice Inspector (PDF text and embedded XML)
// ============================================================================

function extractPdfDisplayMeta(item) {
  const vf = item.pdfInfo?.visibleFacts;
  const lines = vf?.visibleLines || [];

  // Keep the PDF pane grounded in extracted text. Detached amounts lack a
  // caption and can be line prices or taxes. Do not assign them to a total.
  const pdfAmountLines = [...new Set((vf?.visibleAmounts || [])
    .filter(a => a.isLabeledTotal).map(a => a.line))].slice(0, 5);

  const tc = item.trojanCheck || { comparisons: [] };
  const byKey = (k) => tc.comparisons.find((c) => c.key === k) || null;

  const amountComp = byKey('amount');
  const ibanComp = byKey('iban');
  const idComp = byKey('invoiceId');
  const vatComp = byKey('vatId');

  const normalize = s => String(s || '').normalize('NFC').replace(/\s+/g,' ').trim().toUpperCase();
  const seller = item.invoice.seller;
  const name = normalize(seller.name);
  const pdfSellerLine = (name && lines.find(l => normalize(l) === name)) ||
    (lines.length ? 'Verkäufer im PDF-Text nicht eindeutig' : 'Kein lesbarer PDF-Text');
  const address = [seller.street, seller.postcode, seller.city].map(normalize);
  const rawAddrLine = address.every(Boolean) && lines.find(l => address.every(s => normalize(l).includes(s)));
  const pdfAddressLine = (rawAddrLine || '').replace(/\s*\|\s*USt-?IdNr\..*$/i, '').replace(/\s*\|\s*/g, ' · ').trim();
  const pdfDateLine = lines.map(l => l.match(/\bRechnungsdatum\s*:?\s*(?:\d{2}\.\d{2}\.\d{4}|\d{4}-\d{2}-\d{2})\b/i)?.[0]).find(Boolean);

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

function displayXmlIbans(payment) {
  const values = payment.ibans?.length ? payment.ibans : payment.iban ? [payment.iban] : [];
  return values.length ? values.map(iban => formatIbanSpaced(iban)).join(' · ') : 'Keine IBAN angegeben';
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
    const toneClass = isDanger ? 'tone-danger' : isWarn || state.plan.reasons.get(item) ? 'tone-warn' : 'tone-ok';

    const verdictTitle = isDanger
      ? 'Zahlungsdaten in PDF und XML weichen ab'
      : tc.incomplete
        ? 'Abgleich der Zahlungsdaten unvollständig'
      : isWarn
        ? 'Angaben im PDF und XML prüfen'
        : 'Die verglichenen Felder stimmen überein';

    const amountMismatch = amountComp?.match === false;
    const ibanMismatch = ibanComp?.match === false;
    const idMismatch = idComp?.match === false;
    const vatMismatch = vatComp?.match === false;
    const tag = c => c?.match === true ? '✓ Identisch' : c?.match === false ? 'Abweichung' : 'Offen';
    const excluded = state.plan.reasons.get(item);

    const amountLabel = amountComp?.match == null ? 'Betrag im PDF' :
      amountComp.label.includes('BT-115') ? 'Zahlbetrag im PDF' : 'Bruttobetrag im PDF';
    const fieldTone = (comparison, mismatch) =>
      comparison?.match === true ? 'field-ok' : comparison?.match === false ? mismatch : '';
    const pdfAmountDisplay = amountComp?.pdfValue || 'Nicht erkannt';
    const xmlAmountDisplay = amountComp?.xmlValue || formatMoneyDE(inv.monetary.duePayable ?? inv.monetary.grandTotal, inv.currency);
    const pdfIbanDisplay = ibanComp?.pdfValue || 'Nicht erkannt';
    const xmlIbanDisplay = ibanComp?.xmlValue || displayXmlIbans(inv.payment);
    const pdfIdDisplay = idComp?.pdfValue || 'Nicht erkannt';
    const xmlIdDisplay = idComp?.xmlValue || inv.id || '—';

    return `
      <section class="split-inspector-wrap ${toneClass}" aria-label="Vergleich von PDF-Text und XML">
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
              excluded
                ? '<span class="verdict-stamp stamp-warn">AUSSERHALB DES STAPELS</span>'
                : isDanger ? '<span class="verdict-stamp stamp-danger">AUSNAHME AKTIV</span>'
                : '<span class="verdict-stamp stamp-ok">IM STAPEL</span>'
            }
          </div>
        </div>

        <div class="split-grid">
          <!-- LEFT PANE: VISIBLE PRINT PDF -->
          <div class="split-pane pane-pdf">
            <div class="split-pane-head">
              <div class="split-pane-title-group">
                <span class="pane-eyebrow">Ausgelesener Text</span>
                <strong class="pane-heading">Angaben aus dem PDF</strong>
              </div>
              <span class="pane-tag">PDF</span>
            </div>

            <div class="invoice-paper">
              <div class="paper-letterhead">
                <div>
                  <div class="paper-seller">${esc(meta.pdfSellerLine)}</div>
                  ${meta.pdfAddressLine ? `<div class="paper-addr">${esc(meta.pdfAddressLine)}</div>` : ''}
                </div>
                <div class="paper-doc-meta">
                  <div><span>Beleg-Nr.:</span> <strong class="mono">${esc(pdfIdDisplay)}</strong></div>
                  ${meta.pdfDateLine ? '<div class="mono">' + esc(meta.pdfDateLine) + '</div>' : ''}
                </div>
              </div>

              ${
                meta.pdfAmountLines.length > 0
                  ? `<div class="paper-lines" aria-label="Sichtbare Betragszeilen im PDF">
                      <div class="paper-lines-label">Summenzeilen im PDF-Text</div>
                      <ul>
                        ${meta.pdfAmountLines.map((ln) => `<li>${esc(ln)}</li>`).join('')}
                      </ul>
                    </div>`
                  : ''
              }

              <div class="compare-field ${fieldTone(amountComp, 'field-pdf-ref')}">
                <div class="compare-field-top">
                  <span class="compare-field-label">${esc(amountLabel)}</span>
                  <span class="compare-field-tag">${tag(amountComp)}</span>
                </div>
                <div class="compare-field-val num">${esc(pdfAmountDisplay)}</div>
              </div>

              <div class="compare-field ${fieldTone(ibanComp, 'field-pdf-ref')}">
                <div class="compare-field-top">
                  <span class="compare-field-label">Zahlungs-IBAN im PDF</span>
                  <span class="compare-field-tag">${tag(ibanComp)}</span>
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
            <div class="connector-badge ${isDanger ? 'is-mismatch' : isWarn ? 'is-open' : 'is-match'}">${isDanger ? '≠' : isWarn ? '?' : '='}</div>
          </div>

          <!-- RIGHT PANE: BINDING XML TRUTH -->
          <div class="split-pane pane-xml ${isDanger ? 'pane-xml-danger' : 'pane-xml-ok'}">
            <div class="split-pane-head">
              <div class="split-pane-title-group">
                <span class="pane-eyebrow">Eingebettete Rechnungsdaten</span>
                <strong class="pane-heading">Angaben aus dem XML</strong>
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

              <div class="compare-field ${fieldTone(amountComp, 'field-mismatch')}">
                <div class="compare-field-top">
                  <span class="compare-field-label">${esc(amountComp?.label || 'Betrag im XML')}</span>
                  ${
                    amountMismatch
                      ? `<span class="mismatch-pill">${esc(amountComp.diffValue || 'ABWEICHUNG')}</span>`
                      : amountComp?.match ? '<span class="ok-pill">✓ Identisch</span>' : '<span>Offen</span>'
                  }
                </div>
                <div class="compare-field-val num">${esc(xmlAmountDisplay)}</div>
                ${
                  amountMismatch
                    ? `<div class="compare-field-note">Weicht um <strong>${esc(amountComp.diffValue)}</strong> vom gedruckten PDF (${esc(pdfAmountDisplay)}) ab!</div>`
                    : ''
                }
              </div>

              <div class="compare-field ${fieldTone(ibanComp, 'field-mismatch')}">
                <div class="compare-field-top">
                  <span class="compare-field-label">Zahlungs-IBAN (<span class="mono">BT-84</span>)</span>
                  ${
                    ibanMismatch
                      ? '<span class="mismatch-pill">ABWEICHENDE IBAN</span>'
                      : ibanComp?.match ? '<span class="ok-pill">✓ Identisch</span>' : '<span>Offen</span>'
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
                      <span class="issue-title">${esc(a.title)}</span>
                    </div>
                    <p class="issue-msg">${esc(a.message)}</p>
                    <p class="issue-fix">${esc(a.fixHint)}</p>
                  </div>
                `
                  )
                  .join('')}
              </div>`
            : ''
        }

        <details class="split-raw-details">
          <summary>Alle verglichenen Felder und den PDF-Text anzeigen (${tc.comparisons.length} Prüffelder · ${meta.lines.length} Textzeilen)</summary>
          <div class="split-raw-inner">
            ${
              tc.comparisons.length > 0
                ? `<div class="table-scroll" tabindex="0" role="region" aria-label="Verglichene Felder in PDF und XML">
                    <table>
                      <thead>
                        <tr>
                          <th scope="col">Prüffeld</th>
                          <th scope="col">Ausgelesener PDF-Text</th>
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
                            <td class="mono ${c.match === false ? 'mismatch-cell' : ''}">${esc(c.xmlValue)}</td>
                            <td>${
                              c.match === null ? '<span class="badge badge-warn">Offen</span>' : c.match
                                ? '<span class="badge badge-ok">Identisch</span>'
                                : `<span class="badge badge-danger">${esc(c.diffValue ? `Abweichung (${c.diffValue})` : 'Abweichung')}</span>`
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
  const issues = [...v.errors, ...v.warnings];
  const held = state.plan.reasons.get(item);
  const manual = v.warnings.some(e => e.code === 'DATEV-MANUELL');
  const ibanCheck = v.errors.find(e => ['IBAN-MOD97','BR-DE-23-a','BR-50'].includes(e.code));
  const ibanCount = inv.payment.ibans?.length || 0;
  const hasIbanErr = !!ibanCheck;
  const hasSumErr = v.errors.some((e) => /^BR-CO-1[0345678]$/.test(e.code) || ['BT-BASIS','BT-STEUERBETRAG','BR-12','BR-16','BR-24'].includes(e.code));
  const hasLeitwegErr = v.errors.some((e) => e.code === 'BR-DE-15');

  return `
    <section class="split-inspector-wrap ${issues.length || held ? 'tone-warn' : 'tone-ok'}" aria-label="XRechnung Beleg- & Regelinspektor">
      <div class="split-verdict-bar">
        <div class="split-verdict-main">
          <span class="split-verdict-icon" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
          </span>
          <div>
            <h3 class="split-verdict-title">
              ${!v.valid ? `Im XML gefunden · ${v.errorCount} Fehler` : manual ? 'Beleg bitte manuell kontieren' :
                v.warningCount ? 'Hinweise vor der Übernahme prüfen' : 'Keine Fehler in den geprüften Regeln'}
            </h3>
            <p class="split-verdict-sub">${esc(inv.syntax)} · Belegart ${esc(inv.typeCode || 'fehlt')} · ${state.plan.reasons.get(item) ? 'Außerhalb des DATEV-Stapels' : 'In der DATEV-Vorschau'} · Auswahl von Regeln, keine vollständige Validierung.</p>
          </div>
        </div>
        <div class="split-verdict-pills">
          <span class="verdict-stamp ${!v.valid ? 'stamp-danger' : v.warningCount || held ? 'stamp-warn' : 'stamp-ok'}">
            ${!v.valid ? `${v.errorCount} REGELFEHLER` : held ? 'ZURÜCKGESTELLT' : v.warningCount ? `${v.warningCount} ${v.warningCount === 1 ? 'HINWEIS' : 'HINWEISE'}` : 'PLAUSIBEL'}
          </span>
        </div>
      </div>

      <div class="split-grid">
        <div class="split-pane pane-pdf">
          <div class="split-pane-head">
            <div class="split-pane-title-group">
              <span class="pane-eyebrow">Visualisierte Belegansicht</span>
              <strong class="pane-heading">Angaben aus der Rechnung</strong>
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

            <div class="compare-field ${hasLeitwegErr ? 'field-mismatch' : inv.buyerReference ? 'field-ok' : ''}">
              <div class="compare-field-top">
                <span class="compare-field-label">Leitweg-ID / Käuferreferenz (<span class="mono">BT-10</span>)</span>
                ${hasLeitwegErr ? '<span class="mismatch-pill">BR-DE-15 FEHLT</span>' : inv.buyerReference ? '<span class="ok-pill">✓ Vorhanden</span>' : ''}
              </div>
              <div class="compare-field-val mono">${esc(inv.buyerReference || 'Nicht angegeben')}</div>
            </div>

            <div class="compare-field ${hasSumErr ? 'field-mismatch' : 'field-ok'}">
              <div class="compare-field-top">
                <span class="compare-field-label">Bruttobetrag (<span class="mono">BT-112</span>)</span>
                ${hasSumErr ? '<span class="mismatch-pill">SUMMENFEHLER</span>' : '<span class="ok-pill">✓ Plausibel</span>'}
              </div>
              <div class="compare-field-val num">${esc(formatMoneyDE(inv.monetary.grandTotal, inv.currency))}</div>
              <div class="compare-field-note">Netto ${esc(formatMoneyDE(inv.monetary.taxBasisTotal, inv.currency))} · MwSt ${inv.monetary.taxTotal === null ? 'nicht ausgewiesen' : esc(formatMoneyDE(inv.monetary.taxTotal, inv.currency))}</div>
            </div>

            <div class="compare-field ${hasIbanErr ? 'field-mismatch' : ibanCount === 1 ? 'field-ok' : ''}">
              <div class="compare-field-top">
                <span class="compare-field-label">Zahlungs-IBAN (<span class="mono">BT-84</span>)</span>
                ${hasIbanErr ? `<span class="mismatch-pill">${esc(ibanCheck.code)} · prüfen</span>` :
                  ibanCount === 1 ? '<span class="ok-pill">✓ Prüfsumme</span>' :
                  ibanCount > 1 ? `<span class="badge badge-warn">${ibanCount} IBANs</span>` : '<span>Keine Prüfung</span>'}
              </div>
              <div class="compare-field-val mono iban-val">${esc(displayXmlIbans(inv.payment))}</div>
            </div>
          </div>
        </div>

        <div class="split-connector" aria-hidden="true">
          <div class="connector-badge ${!v.valid ? 'is-mismatch' : v.warningCount ? 'is-open' : 'is-match'}">${issues.length ? '!' : '✓'}</div>
        </div>

        <div class="split-pane pane-xml ${!v.valid ? 'pane-xml-danger' : v.warningCount ? '' : 'pane-xml-ok'}">
          <div class="split-pane-head">
            <div class="split-pane-title-group">
              <span class="pane-eyebrow">Ausgewählte Prüfregeln</span>
              <strong class="pane-heading">Regel- &amp; Rechenbefund</strong>
            </div>
            <span class="pane-tag mono">${v.passedCount} OK · ${v.errorCount} Fehler</span>
          </div>

          <div class="xml-truth-sheet">
            ${
              issues.length === 0
                ? `<div class="status-msg ok" style="margin:0;">${v.passedCount} Prüfungen bestanden. Prüfen Sie die Kontierung vor dem Import.</div>`
                : `<div class="issue-list">
                    ${issues
                      .map(
                        (e) => `
                      <div class="issue-card ${e.severity}">
                        <div class="issue-head">
                          <span class="issue-code">${esc(e.code)}</span>
                          <span class="badge ${e.severity === 'error' ? 'badge-danger' : 'badge-warn'}">${e.severity === 'error' ? 'Fehler' : 'Hinweis'}</span>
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
// Archival Print Sheet: 1-Click Druckfähiger Prüfbericht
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
  const batchReason = state.plan.reasons.get(item);
  const extfSingle = generateDatevExtf(batchReason ? [] : [item], state.datevOptions);

  const verdictLabel =
    item.status === 'TROJANER'
      ? 'PDF UND XML WEICHEN AB'
      : item.status === 'FAIL'
        ? 'REGELFEHLER'
        : item.status === 'WARN'
          ? 'PRÜFHINWEIS: MANUELLE NACHPRÜFUNG EMPFOHLEN'
          : 'IN DEN GEPRÜFTEN FELDERN PLAUSIBEL';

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
            <div class="print-brand-sub">Prüfbericht für E-Rechnungen</div>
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
        <h2>1. Dateidaten und SHA-256-Prüfsumme</h2>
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
                    <th>Brutto (BT-112)</th>
                    <td class="num"><strong>${esc(formatMoneyDE(inv.monetary.grandTotal, inv.currency))}</strong></td>
                  </tr>
                  <tr>
                    <th>Bezahlt / Rundung</th>
                    <td class="num">${esc(formatMoneyDE(inv.monetary.prepaidAmount, inv.currency))} / ${esc(formatMoneyDE(inv.monetary.roundingAmount, inv.currency))}</td>
                    <th>Zahlbetrag (BT-115)</th>
                    <td class="num"><strong>${esc(formatMoneyDE(inv.monetary.duePayable, inv.currency))}</strong></td>
                  </tr>
                  <tr>
                    <th>Verkäufer USt-IdNr.</th>
                    <td class="mono">${esc(inv.seller.vatId || '—')}</td>
                    <th>Zahlungs-IBAN (XML)</th>
                    <td class="mono"><strong>${esc(displayXmlIbans(inv.payment))}</strong></td>
                  </tr>
                </tbody>
              </table>
            </section>`
          : ''
      }

      ${
        tc.comparisons.length > 0
          ? `<section class="print-section">
              <h2>3. Vergleich von PDF-Text und XML</h2>
              <table class="print-table">
                <thead>
                  <tr>
                    <th>Prüffeld</th>
                    <th>Ausgelesener PDF-Text</th>
                    <th>XML-Daten</th>
                    <th>Befund</th>
                  </tr>
                </thead>
                <tbody>
                  ${tc.comparisons
                    .map(
                      (c) => `
                    <tr class="${c.match === false ? 'print-row-danger' : ''}">
                      <td><strong>${esc(c.label)}</strong></td>
                      <td class="mono">${esc(c.pdfValue)}</td>
                      <td class="mono"><strong>${esc(c.xmlValue)}</strong></td>
                      <td>${c.match === null ? 'Offen' : c.match ? 'Identisch' : `ABWEICHUNG${c.diffValue ? ` (${esc(c.diffValue)})` : ''}`}</td>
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
        <h2>${tc.comparisons.length > 0 ? '4' : '3'}. Ausgewählte BR-DE- und BR-CO-Regeln</h2>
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
            : `<p class="print-ok-note">In den ausgewählten Prüfungen sind keine Fehler aufgefallen. Eine vollständige Validierung steht aus.</p>`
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
            : `<p class="print-blocked-note">Außerhalb des DATEV-Stapels. ${state.plan.duplicates.has(item) ? 'Mögliche Dublette im aktuellen Stapel.' : batchReason === 'period' ? 'Kalenderjahr nicht ausgewählt.' : 'Bitte prüfen Sie die Hinweise.'}</p>`
        }
      </section>

      <footer class="print-footer">
        <div class="print-sign-grid">
          <div class="print-sign-box"><span>Geprüft durch (Sachbearbeiter / Kanzlei)</span></div>
          <div class="print-sign-box"><span>Datum &amp; Freigabe-Handzeichen</span></div>
        </div>
        <div class="print-legal">
          Erstellt im Browser mit BelegTresor (Santoro Capital UG). Der Bericht dokumentiert die geprüften Merkmale. Bewahren Sie den Originalbeleg separat auf.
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
      return '<span class="badge badge-ok">✓ Plausibel</span>';
    case 'TROJANER':
      return '<span class="badge badge-danger">Abweichung</span>';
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
    document.getElementById('batchKind').textContent = state.hasSamples ? 'Beispiel' : 'Eigene Belege';
    demoText.textContent = state.hasSamples
      ? 'Beim Öffnen eigener Dateien verschwinden die Beispiele.'
      : (count === 1 ? '1 Beleg lokal geprüft' : count + ' Belege lokal geprüft');
  }

  if (state.selectedIndex >= state.items.length) state.selectedIndex = state.items.length - 1;
  if (state.selectedIndex < 0) state.selectedIndex = 0;

  state.plan = planDatevBatch(state.items, state.datevOptions);
  if (state.datevOptions.calendarYear && !state.plan.year) {
    delete state.datevOptions.calendarYear;
    state.plan = planDatevBatch(state.items, state.datevOptions);
  }
  renderKpis();
  renderInvoiceList();
  renderSelectedAudit();
  renderDatevSection();
}

function renderKpis() {
  const total = state.items.length;
  const okCount = state.plan.exportable.length;
  const trojanCount = state.items.filter((i) => i.trojanCheck?.status === 'DANGER').length;
  const errCount = state.items.reduce((sum, i) => sum + (i.validation?.errorCount || 0), 0);
  const totals = new Map();
  for (const item of state.plan.exportable) {
    const { monetary, currency } = item.invoice;
    const code = currency || 'EUR';
    const sign = item.invoice.typeCode === '381' ? -1 : 1;
    totals.set(code, (totals.get(code) || 0) + sign * monetary.grandTotal);
  }
  const safeVolume = Array.from(totals, ([code, total]) => formatMoneyDE(total, code)).join(' · ') || '–';

  document.getElementById('kpiGrid').innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Geprüfte Belege</div>
      <div class="kpi-value">${total}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Belege im Stapel</div>
      <div class="kpi-value" style="color: var(--ok)">${okCount}</div>
    </div>
    <div class="kpi-card ${trojanCount > 0 ? 'kpi-danger' : ''}">
      <div class="kpi-label">PDF/XML-Abweichungen</div>
      <div class="kpi-value" style="color: ${trojanCount > 0 ? 'var(--danger)' : 'var(--ok)'}">${trojanCount}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">EN-16931 / BR-DE Fehler</div>
      <div class="kpi-value" style="color: ${errCount > 0 ? 'var(--warn)' : 'var(--ok)'}">${errCount}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Brutto im Stapel</div>
      <div class="kpi-value">${esc(safeVolume)}</div>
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
              ${state.plan.duplicates.has(item) ? '<span class="badge badge-warn">Dublettenverdacht</span>' :
                state.plan.reasons.get(item) === 'period' ? `<span class="badge badge-info">${esc(item.invoice.issueDate.slice(0,4))}</span>` :
                statusBadgeHtml(item.status)}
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

function hasSettlementDetails(inv) {
  const m = inv?.monetary;
  return !!m && (!!m.prepaidAmount || !!m.roundingAmount || m.duePayable < 0 ||
    (Number.isFinite(m.duePayable) && Number.isFinite(m.grandTotal) && m.duePayable !== m.grandTotal));
}

function renderSettlement(item) {
  const inv = item.invoice;
  if (!hasSettlementDetails(inv)) return '';
  const m = inv.monetary;
  const valid = item.validation?.valid && !state.plan.reasons.get(item);
  const display = v => Number.isFinite(v) ? esc(formatMoneyDE(v, inv.currency)) : 'Fehlt';
  const notice = m.duePayable < 0 ? 'Der Zahlbetrag ist negativ. Bitte Gutschrift oder Überzahlung am Original klären.' :
    valid ? 'Der Buchungsvorschlag verwendet das Rechnungsbrutto. Bereits verbuchte Zahlungen getrennt abgleichen.' :
    'Diese Werte stammen aus dem XML. Bitte prüfen Sie die Hinweise zum Beleg.';
  return `<section class="settlement" aria-label="Brutto und Zahlbetrag im XML">
    <h3>Vom Brutto zum Zahlbetrag</h3>
    <dl>
      <div><dt>Brutto · BT-112</dt><dd>${display(m.grandTotal)}</dd></div>
      <div><dt>Bezahlt · BT-113</dt><dd>${display(m.prepaidAmount)}</dd></div>
      <div><dt>Rundung · BT-114</dt><dd>${display(m.roundingAmount)}</dd></div>
      <div><dt>Zahlbetrag · BT-115</dt><dd>${display(m.duePayable)}</dd></div>
    </dl>
    <p>${notice}</p>
  </section>`;
}

function renderSelectedAudit() {
  const item = state.items[state.selectedIndex];
  const headerEl = document.getElementById('detailHeader');
  const bodyEl = document.getElementById('detailBody');
  if (!item) return;

  const shortHash = item.sha256 ? `${item.sha256.slice(0, 8)}…` : '';

  // Keep the original decompressed attachment, including BOM and final newline.
  // Never reuse an attachment-supplied filename for a browser download.
  const xmlAttachment = item.invoice && item.pdfInfo?.embeddedXmls.length === 1
    ? item.pdfInfo.primaryXml : null;
  const canExtractXml = xmlAttachment?.bytes?.byteLength &&
    !/<(?:!DOCTYPE|!ENTITY|[?]xml-stylesheet)\b/i.test(xmlAttachment.xml);
  headerEl.innerHTML = `
    <div class="detail-head-meta">
      <h2>${esc(item.fileName)}</h2>
      <div class="panel-sub-meta">
        ${esc(item.sourceType)} · ${esc(item.invoice?.profileLabel || 'Kein XML')} · ${(item.fileSize / 1024).toFixed(1)} KB${shortHash ? ` · <span class="mono no-break" title="SHA-256: ${esc(item.sha256)}">SHA-256: ${esc(shortHash)}</span>` : ''}
      </div>
    </div>
    <div class="detail-head-actions">
      ${statusBadgeHtml(item.status)}
      ${canExtractXml ? '<button type="button" class="btn btn-sm" id="extractXmlBtn" title="Eingebetteten XML-Anhang unverändert speichern">XML speichern</button>' : ''}
      <button type="button" class="btn btn-sm btn-print" id="printAuditBtn" title="Druckfähigen Prüfbericht als Druck oder PDF speichern">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
        Prüfbericht drucken
      </button>
      <button type="button" class="btn btn-ghost btn-sm" id="removeCurrentBtn" title="Beleg entfernen">Entfernen</button>
    </div>
  `;

  document.getElementById('extractXmlBtn')?.addEventListener('click', () => {
    const file = item.fileName.replace(/\.pdf$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 72);
    triggerBlobDownload(xmlAttachment.bytes, 'Beleg-' + (file || 'Rechnung') + '.xml', 'application/octet-stream');
  });
  document.getElementById('printAuditBtn')?.addEventListener('click', () => {
    renderGobdPrintSheet(item);
    window.print();
  });

  document.getElementById('removeCurrentBtn')?.addEventListener('click', () => {
    if (state.busy) return;
    resetExportOverride();
    state.rawFiles.delete(item.fileName);
    state.items.splice(state.selectedIndex, 1);
    if (!state.items.length) clearBatch();
    renderAll();
  });

  let html = '';
  const group = state.plan.duplicates.get(item);
  if (group) {
    const other = group[(group.indexOf(item) + 1) % group.length];
    html += `<div class="batch-notice" role="status">
      <strong>Mögliche Dublette · ${group.length} Dateien</strong>
      <span>Verkäufername, Rechnungsnummer und Datum stimmen überein. Alle betroffenen Dateien bleiben außerhalb des Stapels. Vergleichen Sie die Originale und entfernen Sie überzählige Kopien aus der Liste.</span>
      <button class="btn btn-sm" type="button" id="compareDuplicateBtn">Vergleichen mit ${esc(other.fileName)}</button>
    </div>`;
  } else if (state.plan.reasons.get(item) === 'period') {
    html += `<div class="batch-notice">
      <strong>Beleg aus ${esc(item.invoice.issueDate.slice(0,4))} · außerhalb des aktuellen Stapels</strong>
      <button class="btn btn-sm" type="button" id="goToPeriodBtn">Kalenderjahr auswählen</button>
    </div>`;
  }

  // 1. Flagship Interactive Split-Screen Inspector (PDF text and embedded XML)
  if (item.invoice) {
    html += renderSettlement(item);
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
          <dt>SHA-256-Prüfsumme</dt>
          <dd class="mono hash-preview" title="${esc(item.sha256 || '')}">${esc(item.sha256 ? `${item.sha256.slice(0, 20)}…` : '—')}</dd>
          <dd class="meta-sub">Geprüft: ${esc(formatDateTimeDE(item.auditedAt))}</dd>
        </div>
      </dl>
    `;
  }

  // 3. EN-16931 & KoSIT BR-DE / BR-CO Rule Summary (compact for hybrid PDFs, full list for errors/passed)
  const v = item.validation;
  const xmlSummaryVisible = !item.pdfInfo?.isPdf && item.invoice;
  if (!xmlSummaryVisible) {
    html += `<h3 class="detail-subhead">Ausgewählte BR-DE- und BR-CO-Regeln</h3>`;
    if (v.errors.length === 0 && v.warnings.length === 0) {
      html += `<div class="status-msg ok">${v.passedCount} Prüfungen bestanden. Das Ergebnis gilt für die hier gezeigten Regeln.</div>`;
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
        <summary>✓ ${v.passed.length} bestandene Prüfungen anzeigen</summary>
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
                  <td class="num">${l.taxRate === null ? '—' : `${esc(l.taxRate)} %`}</td>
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
  document.getElementById('compareDuplicateBtn')?.addEventListener('click', () => {
    const next = group[(group.indexOf(item) + 1) % group.length];
    state.selectedIndex = state.items.indexOf(next);
    renderInvoiceList();
    renderSelectedAudit();
    document.getElementById('compareDuplicateBtn')?.focus({preventScroll:true});
  });
  document.getElementById('goToPeriodBtn')?.addEventListener('click', () => {
    const select = document.getElementById('optCalendarYear');
    select.focus();
    select.scrollIntoView({block:'center'});
  });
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

  const allBlocked = extf.rowCount === 0;
  const issues = [];
  const periodChooser = document.getElementById('periodChooser');
  periodChooser.hidden = extf.years.length < 2;
  const period = document.getElementById('optCalendarYear');
  period.replaceChildren(new Option('Kalenderjahr wählen', ''), ...extf.years.map(y => new Option(y, y)));
  period.value = extf.year;
  if (extf.skippedPeriodCount) issues.push(extf.year ? `Andere Jahre · ${extf.skippedPeriodCount}` : 'Bitte ein Kalenderjahr auswählen');
  if (extf.skippedDuplicateCount) issues.push(`Dublettenverdacht · ${extf.skippedDuplicateCount} ausgeschlossen`);
  if (extf.skippedInvalidCount) issues.push('Fehlerhafte Belege ausgeschlossen: ' + extf.skippedInvalidCount);
  if (extf.skippedManualCount) issues.push('Manuell zu kontieren und ausgeschlossen: ' + extf.skippedManualCount);
  if (extf.skippedUnverifiedCount) issues.push('Ungeklärte Abgleiche ausgeschlossen: ' + extf.skippedUnverifiedCount);
  if (extf.skippedTrojanerCount) issues.push('PDF/XML-Abweichungen ausgeschlossen: ' + extf.skippedTrojanerCount);
  if (state.items.some(item => !state.plan.reasons.get(item) && hasSettlementDetails(item.invoice)))
    issues.push('Bruttobeträge im Stapel. Abweichende Zahlbeträge am Beleg prüfen.');
  if (state.datevOptions.includeUnsafe) issues.push('Achtung, abweichende PDF/XML-Werte zugelassen');
  statsEl.textContent = (extf.rowCount === 1 ? '1 Buchungszeile' : extf.rowCount + ' Buchungszeilen') +
    ' · SKR' + state.datevOptions.skr + ' · ' + extf.columnCount + ' Spalten' +
    (issues.length ? ' · ' + issues.join(' · ') : '');
  const override = document.getElementById('optIncludeUnsafe');
  override.closest('label').hidden = !state.items.some(i => datevExclusionReason(i) === 'mismatch');
  for (const id of ['downloadExtfBtn', 'downloadZipBtn']) {
    document.getElementById(id).disabled = allBlocked;
  }

  if (rowsToShow.length === 0) {
    previewBody.innerHTML =
      `<tr><td colspan="9" style="text-align:center; color:var(--text-muted); padding:18px;">${
        extf.skippedPeriodCount ? 'Wählen Sie ein Kalenderjahr für diesen Export.' :
        extf.skippedDuplicateCount ? 'Vergleichen Sie die markierten Belege und entfernen Sie überzählige Kopien aus der Liste.' :
        'Keine Buchungszeile für den Export. Prüfen Sie die Hinweise zu den markierten Belegen.'
      }</td></tr>`;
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

  const fileInput = document.getElementById('fileInput');
  document.getElementById('usePrivateBatch').addEventListener('click', () => {
    proDialog.close();
    fileInput.click();
  });
  document.getElementById('reviewBatch').addEventListener('click', () => {
    proDialog.close();
    const chooseYear = document.getElementById('optCalendarYear');
    const target = chooseYear.offsetWidth && !chooseYear.value ? chooseYear : document.getElementById('datevStats');
    if (target !== chooseYear) target.tabIndex = -1;
    target.focus({preventScroll: true});
    target.scrollIntoView({block:'center'});
  });
  window.addEventListener('storage', event => {
    if (event.key !== LICENSE_STORAGE_KEY && event.key !== null) return;
    try { if (event.storageArea !== localStorage) return; } catch { return; }
    void restoreSavedLicense(true);
  });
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
    if (state.busy) return;
    clearBatch();
    showBatchNote('');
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
      if (key === 'includeUnsafe' && el.checked &&
          !window.confirm('PDF und XML weichen ab. Haben Sie die abweichenden Werte geprüft und möchten Sie diese Belege trotzdem in diesen Stapel aufnehmen?')) el.checked = false;
      state.datevOptions[key] = isCheckbox ? el.checked : el.value;
      if (key === 'includeUnsafe' && state.items.length) return renderAll();
      renderDatevSection();
    });
  };
  bindOption('optSkr', 'skr');
  bindOption('optBerater', 'beraterNr');
  bindOption('optMandant', 'mandantenNr');
  bindOption('optDirection', 'direction');
  bindOption('optAccount', 'defaultAccount');
  bindOption('optIncludeUnsafe', 'includeUnsafe', true);
  document.getElementById('optCalendarYear').addEventListener('change', event => {
    state.datevOptions.calendarYear = event.target.value;
    renderAll();
  });

  // Export Buttons (Pro-gated with instant Ed25519 unlock dialog)
  document.getElementById('downloadExtfBtn').addEventListener('click', () => {
    if (!canDownload()) return;
    const extf = generateDatevExtf(state.items, state.datevOptions);
    if (extf.rowCount === 0) return;
    triggerBlobDownload(extf.csvBytes, state.hasSamples ? 'MUSTER_EXTF_Buchungsstapel.csv' : 'EXTF_Buchungsstapel.csv', 'text/csv;charset=windows-1252');
  });

  document.getElementById('downloadZipBtn').addEventListener('click', () => {
    if (!canDownload()) return;
    const pkg = buildDatevBelegpaketZip(state.items, state.rawFiles, state.datevOptions);
    if (pkg.extf.rowCount === 0) return;
    triggerBlobDownload(pkg.zipBytes, state.hasSamples ? 'MUSTER_DATEV_Belegpaket.zip' : 'DATEV_Belegpaket.zip', 'application/zip');
  });

  // License Dialog Controls
  function canDownload() {
    if (state.busy) return false;
    const end = state.license.payload?.exp;
    if (end && Date.parse(end + 'T23:59:59Z') < Date.now()) {
      state.license = emptyLicense();
      updateLicenseUI();
      renderDatevSection();
    }
    if (state.license.pro) return true;
    openProDialog(true);
    return false;
  }

  function openProDialog(exportRequested = false) {
    fromExport = exportRequested === true;
    document.getElementById('licenseFeedback').className = 'status-msg hidden';
    updateBatchOffer();
    proDialog.showModal();
    proDialog.scrollTop = 0;
  }

  document.getElementById('licenseStatusBtn').addEventListener('click', openProDialog);
  document.getElementById('openPricingProBtn')?.addEventListener('click', openProDialog);

  document.getElementById('verifyLicenseBtn').addEventListener('click', async () => {
    const input = document.getElementById('licenseKeyInput');
    const feedback = document.getElementById('licenseFeedback');
    const candidate = input.value.trim();
    const revision = ++licenseRevision;
    const res = await verifyLicenseKey(candidate);
    if (revision !== licenseRevision || input.value.trim() !== candidate) return;
    if (res.valid) {
      state.license = { pro: true, key: candidate, payload: res.payload };
      try {
        localStorage.setItem(LICENSE_STORAGE_KEY, state.license.key);
      } catch {
        // Ignore
      }
      feedback.className = 'status-msg ok';
      feedback.textContent = 'BelegTresor Pro ist auf diesem Gerät freigeschaltet.';
      input.value = '';
      updateLicenseUI();
      if (!state.busy && state.items.length) renderDatevSection();
      proDialog.scrollTop = 0;
    } else {
      feedback.className = 'status-msg error';
      feedback.textContent = `✕ ${res.reason}`;
    }
  });

  document.getElementById('removeLicenseBtn').addEventListener('click', () => {
    licenseRevision++;
    state.license = emptyLicense();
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
    if (!state.busy && state.items.length) renderDatevSection();
  });

  await restoreSavedLicense();

  // The optional duplicate example opens two representations of the same invoice.
  const params = new URLSearchParams(location.search);
  if (params.get('demo') === '1') {
    const duplicate = params.get('fall') === 'dublette';
    const exampleId = duplicate ? 'valid-zugferd' : params.get('fall') === 'anzahlung' ? 'prepayment' : null;
    await loadAllSamples({compactDemo:true, scroll:false, duplicate, exampleId});
  }

  globalThis.__BT_LOADED = true;
}

init();
