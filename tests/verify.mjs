#!/usr/bin/env node
/**
 * BelegTresor — Automated Verification Suite (Release Repository)
 * Tests real binary PDF/A-3 FlateDecode parsing, ZUGFeRD-Trojaner detection,
 * EN-16931 / KoSIT BR-DE / BR-CO validation, UBL 2.1 parsing,
 * DATEV EXTF 700 v13 (31 header fields + 116 columns, SKR03/SKR04),
 * ZIP validity via Python zipfile.ZipFile.testzip(),
 * WebCrypto Ed25519 offline license verification, and strict CSP integrity.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import {
  DATEV_EXTF_COLUMNS,
  auditInvoiceFile,
  base64ToBytes,
  buildDatevBelegpaketZip,
  generateDatevExtf,
  verifyLicenseKey,
} from '../site/core.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SITE_DIR = path.join(REPO_ROOT, 'site');
const SAMPLES_DIR = path.join(SITE_DIR, 'samples');

// Valid evaluation demo license key signed with the public Ed25519 key embedded in core.js
const DEMO_LICENSE_KEY =
  'BTPRO-eyJwbGFuIjoicHJvIiwiZWRpdGlvbiI6IkJlbGVnVHJlc29yIFBybyAoSmFocmVzbGl6ZW56KSIsImhvbGRlciI6IkVWQUxVQVRJT04tREVNTy0yMDI2IiwibGljZW5zZUlkIjoiQlQtMjAyNi1QUk8tREVNTzAxIiwiaXNzdWVkIjoiMjAyNi0xMi0wMSIsImV4cCI6IjIwMjctMTItMzEifQ.M-ONqfuOXpqmNXSBmN7fSaMDtuRM3eHUrMZnktHFXem7onMjauR4Xqa2-k0tmQ8QKTNG6N8cilCxenKm6nsDAA';

let passedTests = 0;

async function test(name, fn) {
  try {
    await fn();
    passedTests++;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    console.error(`  [FAIL] ${name}`);
    console.error(`         ${err.stack || err.message}`);
    process.exitCode = 1;
  }
}

console.log('=== BelegTresor Release Verification Suite ===\n');

const sample1Bytes = new Uint8Array(fs.readFileSync(path.join(SAMPLES_DIR, '01_gueltige_zugferd_rechnung.pdf')));
const sample2Bytes = new Uint8Array(fs.readFileSync(path.join(SAMPLES_DIR, '02_zugferd_trojaner_manipuliert.pdf')));
const sample3Bytes = new Uint8Array(fs.readFileSync(path.join(SAMPLES_DIR, '03_fehlerhafte_xrechnung_br_de.xml')));

let audit1, audit2, audit3;

await test('1. Sample 1 (Valid ZUGFeRD PDF/A-3 + FlateDecode XML) = PASS & 0 Trojaner-Warnungen', async () => {
  audit1 = await auditInvoiceFile('01_gueltige_zugferd_rechnung.pdf', sample1Bytes);
  assert.equal(audit1.status, 'PASS');
  assert.equal(audit1.embeddedFilename, 'factur-x.xml');
  assert.equal(audit1.pdfInfo.primaryXml.compressed, true);
  assert.equal(audit1.invoice.syntax, 'CII');
  assert.equal(audit1.invoice.id, 'RE-2026-1042');
  assert.equal(audit1.invoice.monetary.grandTotal, 1190.0);
  assert.equal(audit1.invoice.payment.iban, 'DE89370400440532013000');
  assert.equal(audit1.validation.valid, true);
  assert.equal(audit1.validation.errorCount, 0);
  assert.equal(audit1.trojanCheck.status, 'SAFE');
  assert.equal(audit1.trojanCheck.alerts.length, 0);
  // Prove WinAnsi German umlauts & Euro symbol decoded from FlateDecode PDF content stream
  assert.ok(audit1.pdfInfo.visibleFacts.visibleText.includes('1.190,00 €'), 'PDF € decoding failed');
  assert.ok(audit1.pdfInfo.visibleFacts.visibleText.includes('München'), 'PDF umlaut decoding failed');
});

await test('2. Sample 2 (ZUGFeRD-Trojaner PDF) = ROTER TROJANER-ALARM (IBAN & Betrag Abweichung erkannt)', async () => {
  audit2 = await auditInvoiceFile('02_zugferd_trojaner_manipuliert.pdf', sample2Bytes);
  // XML itself is syntactically valid EN-16931 — only PDF-vs-XML Trojaner check catches the fraud!
  assert.equal(audit2.validation.valid, true);
  assert.equal(audit2.status, 'TROJANER');
  assert.equal(audit2.trojanCheck.status, 'DANGER');
  const alertCodes = audit2.trojanCheck.alerts.map((a) => a.code);
  assert.ok(alertCodes.includes('TROJANER_IBAN_MISMATCH'), `Missing IBAN alert: ${alertCodes}`);
  assert.ok(alertCodes.includes('TROJANER_AMOUNT_MISMATCH'), `Missing Amount alert: ${alertCodes}`);
  const ibanAlert = audit2.trojanCheck.alerts.find((a) => a.code === 'TROJANER_IBAN_MISMATCH');
  assert.equal(ibanAlert.pdfValue, 'DE89 3704 0044 0532 0130 00');
  assert.equal(ibanAlert.xmlValue, 'DE02 1203 0000 0000 2020 51');
  const amtAlert = audit2.trojanCheck.alerts.find((a) => a.code === 'TROJANER_AMOUNT_MISMATCH');
  assert.equal(amtAlert.pdfValue, '1.190,00 €');
  assert.equal(amtAlert.xmlValue, '4.760,00 €');
});

await test('3. Sample 3 (Faulty XRechnung 3.0 XML) = BR-DE-15, IBAN-MOD97, BR-CO-14 & BR-CO-15 erkannt', async () => {
  audit3 = await auditInvoiceFile('03_fehlerhafte_xrechnung_br_de.xml', sample3Bytes);
  assert.equal(audit3.status, 'FAIL');
  assert.equal(audit3.validation.valid, false);
  const errorCodes = audit3.validation.errors.map((e) => e.code);
  assert.ok(errorCodes.includes('BR-DE-15'), `Missing BR-DE-15: ${errorCodes}`);
  assert.ok(errorCodes.includes('IBAN-MOD97'), `Missing IBAN-MOD97: ${errorCodes}`);
  assert.ok(errorCodes.includes('BR-CO-15'), `Missing BR-CO-15: ${errorCodes}`);
  assert.ok(errorCodes.includes('BR-CO-14'), `Missing BR-CO-14: ${errorCodes}`);
  const ibanErr = audit3.validation.errors.find((e) => e.code === 'IBAN-MOD97');
  assert.ok(ibanErr.fixHint.includes('DE89'), 'IBAN fix hint should compute expected DE89 check digits');
});

await test('4. UBL 2.1 Invoice Parser & Split VAT (19% BU 9 + 7% BU 8) DATEV Booking', async () => {
  const ublXml = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
  <cbc:ID>UBL-2026-77</cbc:ID>
  <cbc:IssueDate>2026-12-01</cbc:IssueDate>
  <cbc:DueDate>2026-12-15</cbc:DueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cbc:BuyerReference>991-12345-67</cbc:BuyerReference>
  <cac:AccountingSupplierParty><cac:Party>
    <cac:PartyLegalEntity><cbc:RegistrationName>Elbe Verlag GmbH</cbc:RegistrationName></cac:PartyLegalEntity>
    <cac:PartyTaxScheme><cbc:CompanyID>DE123456789</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>
  </cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party>
    <cac:PartyLegalEntity><cbc:RegistrationName>Kunde Nord GmbH</cbc:RegistrationName></cac:PartyLegalEntity>
  </cac:Party></cac:AccountingCustomerParty>
  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>
    <cac:PayeeFinancialAccount><cbc:ID>DE89370400440532013000</cbc:ID></cac:PayeeFinancialAccount>
  </cac:PaymentMeans>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="EUR">26.00</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="EUR">100.00</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="EUR">19.00</cbc:TaxAmount>
      <cac:TaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>19</cbc:Percent></cac:TaxCategory>
    </cac:TaxSubtotal>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="EUR">100.00</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="EUR">7.00</cbc:TaxAmount>
      <cac:TaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>7</cbc:Percent></cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="EUR">200.00</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="EUR">200.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">226.00</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">226.00</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID><cbc:InvoicedQuantity unitCode="C62">1</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">100.00</cbc:LineExtensionAmount>
    <cac:Item><cbc:Name>Fachsoftware Lizenz</cbc:Name><cac:ClassifiedTaxCategory><cbc:Percent>19</cbc:Percent></cac:ClassifiedTaxCategory></cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">100.00</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>
  <cac:InvoiceLine>
    <cbc:ID>2</cbc:ID><cbc:InvoicedQuantity unitCode="C62">1</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">100.00</cbc:LineExtensionAmount>
    <cac:Item><cbc:Name>Fachbuch Handbuch</cbc:Name><cac:ClassifiedTaxCategory><cbc:Percent>7</cbc:Percent></cac:ClassifiedTaxCategory></cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">100.00</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>
</Invoice>`;
  const ublAudit = await auditInvoiceFile('ubl_mixed_vat.xml', ublXml);
  assert.equal(ublAudit.invoice.syntax, 'UBL');
  assert.equal(ublAudit.status, 'PASS');
  const extfUbl = generateDatevExtf([ublAudit], { skr: '04' });
  assert.equal(extfUbl.rowCount, 2);
  assert.equal(extfUbl.entries[0].bu, '9');
  assert.equal(extfUbl.entries[0].umsatz, '119,00');
  assert.equal(extfUbl.entries[0].konto, '6300');
  assert.equal(extfUbl.entries[1].bu, '8');
  assert.equal(extfUbl.entries[1].umsatz, '107,00');
});

await test('5. DATEV EXTF 700 v13 CSV: exakt 31 Header-Felder, exakt 116 Spalten, Trojaner gesperrt', async () => {
  assert.equal(DATEV_EXTF_COLUMNS.length, 116);
  const extf = generateDatevExtf([audit1, audit2], { skr: '03', beraterNr: '29098', mandantenNr: '55001' });
  assert.equal(extf.headerFieldsCount, 31);
  assert.equal(extf.columnCount, 116);
  assert.equal(extf.rowCount, 1, 'Trojaner invoice (audit2) must be blocked by default!');
  assert.equal(extf.skippedTrojanerCount, 1);

  const lines = extf.csvText.trimEnd().split('\r\n');
  assert.equal(lines.length, 3);
  const metaFields = lines[0].split(';');
  const colHeaders = lines[1].split(';');
  const row1Fields = lines[2].split(';');

  assert.equal(metaFields.length, 31, `Expected 31 metadata fields, got ${metaFields.length}`);
  assert.equal(metaFields[0], '"EXTF"');
  assert.equal(metaFields[1], '700');
  assert.equal(metaFields[4], '13');
  assert.equal(metaFields[10], '29098');
  assert.equal(metaFields[11], '55001');
  assert.equal(metaFields[26], '"03"');

  assert.equal(colHeaders.length, 116, `Expected 116 column headers, got ${colHeaders.length}`);
  assert.equal(row1Fields.length, 116, `Expected 116 row fields, got ${row1Fields.length}`);
  assert.equal(row1Fields[0], '1190,00');
  assert.equal(row1Fields[1], '"S"');
  assert.equal(row1Fields[6], '4980');
  assert.equal(row1Fields[7], '70000');
  assert.equal(row1Fields[8], '9');
  assert.equal(row1Fields[9], '0112');
  assert.ok(row1Fields[19].includes(audit1.documentGuid), 'Column 20 Beleglink must reference documentGuid');
});

await test('6. Zero-Dep Store-ZIP & DATEV document.xml v6: Python zipfile.ZipFile.testzip() = 100% valide', async () => {
  const rawMap = new Map([
    ['01_gueltige_zugferd_rechnung.pdf', sample1Bytes],
    ['02_zugferd_trojaner_manipuliert.pdf', sample2Bytes],
  ]);
  const pkg = buildDatevBelegpaketZip([audit1, audit2], rawMap, { skr: '03' });
  assert.ok(pkg.documentXml.includes('http://xml.datev.de/bedi/tps/document/v06.0'));
  assert.ok(pkg.documentXml.includes(audit1.documentGuid));
  assert.deepEqual(pkg.fileNames, [
    'document.xml',
    'EXTF_Buchungsstapel.csv',
    '01_gueltige_zugferd_rechnung.pdf',
  ]);

  const tmpZipPath = path.join(__dirname, '.verify_belegpaket.zip');
  fs.writeFileSync(tmpZipPath, pkg.zipBytes);
  try {
    const pyCheck = `
import zipfile, sys
with zipfile.ZipFile(sys.argv[1], 'r') as zf:
    bad = zf.testzip()
    assert bad is None, f"Corrupt zip member: {bad}"
    names = zf.namelist()
    assert 'document.xml' in names
    assert 'EXTF_Buchungsstapel.csv' in names
    assert '01_gueltige_zugferd_rechnung.pdf' in names
    pdf_back = zf.read('01_gueltige_zugferd_rechnung.pdf')
    assert len(pdf_back) == int(sys.argv[2]), f"Size mismatch {len(pdf_back)}"
    print("ZIP_OK:" + ",".join(names))
`;
    const out = execFileSync('python3', ['-c', pyCheck, tmpZipPath, String(sample1Bytes.length)], {
      encoding: 'utf8',
    }).trim();
    assert.ok(out.startsWith('ZIP_OK:'), `Unexpected Python zip check output: ${out}`);
  } finally {
    if (fs.existsSync(tmpZipPath)) fs.unlinkSync(tmpZipPath);
  }
});

await test('7. WebCrypto Ed25519 Offline License: akzeptiert echten Demo-Key & lehnt Manipulationen ab', async () => {
  const validRes = await verifyLicenseKey(DEMO_LICENSE_KEY);
  assert.equal(validRes.valid, true, `Valid demo key rejected: ${validRes.reason}`);
  assert.equal(validRes.payload.plan, 'pro');
  assert.equal(validRes.payload.licenseId, 'BT-2026-PRO-DEMO01');

  // Tamper 1 character in payload
  const [prefixAndPayload, sig] = DEMO_LICENSE_KEY.split('.');
  const flippedChar = prefixAndPayload.at(-1) === 'A' ? 'B' : 'A';
  const tamperedPayloadKey = `${prefixAndPayload.slice(0, -1)}${flippedChar}.${sig}`;
  const badRes1 = await verifyLicenseKey(tamperedPayloadKey);
  assert.equal(badRes1.valid, false, 'Tampered payload key MUST be rejected');

  // Tamper 1 character in middle of signature (actual cryptographic bit flip)
  const midFlip = sig[10] === 'A' ? 'B' : 'A';
  const tamperedSigKey = `${prefixAndPayload}.${sig.slice(0, 10)}${midFlip}${sig.slice(11)}`;
  const badRes2 = await verifyLicenseKey(tamperedSigKey);
  assert.equal(badRes2.valid, false, 'Tampered signature key MUST be rejected');

  // Tamper trailing padding bit in base64url signature (canonical check!)
  const flippedPad = sig.at(-1) === 'A' ? 'B' : 'A';
  const nonCanonicalSigKey = `${prefixAndPayload}.${sig.slice(0, -1)}${flippedPad}`;
  const badRes3 = await verifyLicenseKey(nonCanonicalSigKey);
  assert.equal(badRes3.valid, false, 'Non-canonical malleable base64url signature MUST be rejected');
});

await test('8. Site Integrity: strikte CSP connect-src none, Zero-CDN & samples_bundle.js == echte Dateien', async () => {
  const html = fs.readFileSync(path.join(SITE_DIR, 'index.html'), 'utf8');
  assert.ok(
    html.includes(`content="default-src 'self' 'unsafe-inline' blob: data:; connect-src 'none';"`),
    'Missing required strict CSP header'
  );
  assert.ok(!/https?:\/\/[^\s"']*cdn/i.test(html), 'Found forbidden external CDN link');
  assert.ok(html.includes('<script src="./samples_bundle.js"></script>'), 'Missing offline samples_bundle.js tag');

  const bundleCode = fs.readFileSync(path.join(SITE_DIR, 'samples_bundle.js'), 'utf8');
  const ctx = {};
  vm.runInNewContext(bundleCode, ctx);
  const samples = ctx.BELEGTRESOR_SAMPLES;
  assert.equal(samples.length, 3);
  assert.deepEqual(base64ToBytes(samples[0].base64), sample1Bytes);
  assert.deepEqual(base64ToBytes(samples[1].base64), sample2Bytes);
  assert.deepEqual(base64ToBytes(samples[2].base64), sample3Bytes);
});

await test('9. Gumroad Checkout Wiring & Footer Rechtsangaben', async () => {
  const appJs = fs.readFileSync(path.join(SITE_DIR, 'app.js'), 'utf8');
  assert.ok(
    appJs.includes("export const GUMROAD_CHECKOUT_URL = 'https://santorocapital.gumroad.com/l/belegtresor-pro';") ||
    appJs.includes('export const GUMROAD_CHECKOUT_URL = "https://santorocapital.gumroad.com/l/belegtresor-pro";'),
    'app.js must define and export GUMROAD_CHECKOUT_URL'
  );
  assert.ok(appJs.includes('buyLicenseLink'), 'app.js must wire buyLicenseLink to Gumroad checkout URL');

  const indexHtml = fs.readFileSync(path.join(SITE_DIR, 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('https://santorocapital.gumroad.com/l/belegtresor-pro'), 'index.html must contain Gumroad checkout link');
  assert.ok(indexHtml.includes('Operated by Santoro Capital UG (haftungsbeschränkt)'), 'index.html must contain Santoro Capital UG footer note');
  assert.ok(indexHtml.includes('impressum.html'), 'index.html footer must link to impressum.html');
});

await test('10. SEO-Unterseiten & Impressum: Strict CSP, Zero-CDN, OG/Twitter Cards & Internal Links', async () => {
  const ogCardPath = path.join(SITE_DIR, 'assets', 'og-card.png');
  assert.ok(fs.existsSync(ogCardPath), 'assets/og-card.png must exist in site/');
  assert.ok(fs.statSync(ogCardPath).size > 10_000, 'assets/og-card.png must be a valid non-empty PNG');

  const htmlPages = [
    'iban-pruefen-bic-rechner.html',
    'ust-id-format-pruefen.html',
    'skonto-rechner-buchhaltung.html',
    'erechnung-pflicht-2027-checkliste.html',
    'zugferd-pdf-anzeigen-ohne-software.html',
    'xrechnung-leitweg-id-pruefen.html',
    'datev-extf-fehler-10023-encoding.html',
    'zugferd-trojaner-pruefen.html',
    'xrechnung-fehler-br-de-15-br-co-15.html',
    'xrechnung-datev-extf-700.html',
    'xrechnung-viewer-kostenlos-online.html',
    'zugferd-xml-aus-pdf-extrahieren.html',
    'datev-buchungsstapel-importfehler-beheben.html',
    'impressum.html',
  ];

  const newSeoPages = new Set([
    'erechnung-pflicht-2027-checkliste.html',
    'zugferd-pdf-anzeigen-ohne-software.html',
    'xrechnung-leitweg-id-pruefen.html',
    'datev-extf-fehler-10023-encoding.html',
    'xrechnung-viewer-kostenlos-online.html',
    'zugferd-xml-aus-pdf-extrahieren.html',
    'datev-buchungsstapel-importfehler-beheben.html',
  ]);

  const miniToolPages = new Set([
    'iban-pruefen-bic-rechner.html',
    'ust-id-format-pruefen.html',
    'skonto-rechner-buchhaltung.html',
  ]);

  for (const pageName of htmlPages) {
    const pagePath = path.join(SITE_DIR, pageName);
    assert.ok(fs.existsSync(pagePath), `Page ${pageName} must exist in site/`);
    const content = fs.readFileSync(pagePath, 'utf8');

    // Strict CSP check
    assert.ok(
      content.includes(`content="default-src 'self' 'unsafe-inline' blob: data:; connect-src 'none';"`),
      `${pageName} must enforce strict CSP connect-src 'none'`
    );

    // Zero-CDN check
    assert.ok(!/https?:\/\/[^\s"']*cdn/i.test(content), `${pageName} must not reference external CDNs`);

    // OpenGraph & Twitter Card check
    assert.ok(
      content.includes('<meta property="og:image" content="https://belegtresor.com/assets/og-card.png">'),
      `${pageName} must define og:image pointing to assets/og-card.png`
    );
    assert.ok(
      content.includes('<meta name="twitter:card" content="summary_large_image">'),
      `${pageName} must define twitter:card summary_large_image`
    );

    // Internal links back to scanner
    assert.ok(content.includes('index.html'), `${pageName} must link back to main scanner index.html`);

    // Footer notice
    assert.ok(
      content.includes('Operated by Santoro Capital UG (haftungsbeschränkt)'),
      `${pageName} must contain Santoro Capital UG footer notice`
    );

    // Structured data HowTo + FAQPage on new high-intent SEO pages
    if (newSeoPages.has(pageName)) {
      const ldMatch = content.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i);
      assert.ok(ldMatch, `${pageName} must contain JSON-LD structured data`);
      const parsed = JSON.parse(ldMatch[1]);
      const types = parsed['@graph'].map((item) => item['@type']);
      assert.ok(types.includes('HowTo'), `${pageName} JSON-LD must include HowTo`);
      assert.ok(types.includes('FAQPage'), `${pageName} JSON-LD must include FAQPage`);
    }

    // Structured data WebApplication + FAQPage on interactive mini-tool pages
    if (miniToolPages.has(pageName)) {
      const ldMatch = content.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i);
      assert.ok(ldMatch, `${pageName} must contain JSON-LD structured data`);
      const parsed = JSON.parse(ldMatch[1]);
      const types = parsed['@graph'].map((item) => item['@type']);
      assert.ok(types.includes('WebApplication'), `${pageName} JSON-LD must include WebApplication`);
      assert.ok(types.includes('FAQPage'), `${pageName} JSON-LD must include FAQPage`);
    }
  }
});

await test('11. Sitemap.xml (alle 15 URLs) & Robots.txt mit Basis-URL https://belegtresor.com/', async () => {
  const sitemapPath = path.join(SITE_DIR, 'sitemap.xml');
  const robotsPath = path.join(SITE_DIR, 'robots.txt');
  assert.ok(fs.existsSync(sitemapPath), 'sitemap.xml must exist in site/');
  assert.ok(fs.existsSync(robotsPath), 'robots.txt must exist in site/');

  const sitemap = fs.readFileSync(sitemapPath, 'utf8');
  assert.ok(sitemap.includes('http://www.sitemaps.org/schemas/sitemap/0.9'), 'sitemap.xml must have valid XML schema');
  assert.ok(sitemap.includes('https://belegtresor.com/</loc>'), 'sitemap must list root URL');
  assert.ok(sitemap.includes('https://belegtresor.com/iban-pruefen-bic-rechner.html</loc>'), 'sitemap must list IBAN checker tool');
  assert.ok(sitemap.includes('https://belegtresor.com/ust-id-format-pruefen.html</loc>'), 'sitemap must list USt-IdNr checker tool');
  assert.ok(sitemap.includes('https://belegtresor.com/skonto-rechner-buchhaltung.html</loc>'), 'sitemap must list Skonto BT-20 calculator tool');
  assert.ok(sitemap.includes('https://belegtresor.com/erechnung-pflicht-2027-checkliste.html</loc>'), 'sitemap must list 2027 checklist guide');
  assert.ok(sitemap.includes('https://belegtresor.com/zugferd-pdf-anzeigen-ohne-software.html</loc>'), 'sitemap must list zugferd browser guide');
  assert.ok(sitemap.includes('https://belegtresor.com/xrechnung-leitweg-id-pruefen.html</loc>'), 'sitemap must list leitweg-id guide');
  assert.ok(sitemap.includes('https://belegtresor.com/datev-extf-fehler-10023-encoding.html</loc>'), 'sitemap must list datev encoding guide');
  assert.ok(sitemap.includes('https://belegtresor.com/xrechnung-viewer-kostenlos-online.html</loc>'), 'sitemap must list xrechnung viewer guide');
  assert.ok(sitemap.includes('https://belegtresor.com/zugferd-xml-aus-pdf-extrahieren.html</loc>'), 'sitemap must list zugferd xml extract guide');
  assert.ok(sitemap.includes('https://belegtresor.com/datev-buchungsstapel-importfehler-beheben.html</loc>'), 'sitemap must list datev import error guide');
  assert.ok(sitemap.includes('https://belegtresor.com/zugferd-trojaner-pruefen.html</loc>'), 'sitemap must list trojaner guide');
  assert.ok(sitemap.includes('https://belegtresor.com/xrechnung-fehler-br-de-15-br-co-15.html</loc>'), 'sitemap must list kosit guide');
  assert.ok(sitemap.includes('https://belegtresor.com/xrechnung-datev-extf-700.html</loc>'), 'sitemap must list datev guide');
  assert.ok(sitemap.includes('https://belegtresor.com/impressum.html</loc>'), 'sitemap must list impressum');
  assert.equal((sitemap.match(/<loc>/g) || []).length, 15, 'sitemap.xml must list exactly 15 public URLs');

  const robots = fs.readFileSync(robotsPath, 'utf8');
  assert.ok(robots.includes('User-agent: *'), 'robots.txt must declare User-agent');
  assert.ok(robots.includes('Allow: /'), 'robots.txt must allow indexing');
  assert.ok(robots.includes('Sitemap: https://belegtresor.com/sitemap.xml'), 'robots.txt must declare sitemap URL');
});

await test('12. llms.txt (alle 15 URLs) & index.html Structured Data (JSON-LD + Open Graph/Twitter + Canonical)', async () => {
  const llmsPath = path.join(SITE_DIR, 'llms.txt');
  assert.ok(fs.existsSync(llmsPath), 'llms.txt must exist in site/');
  const llms = fs.readFileSync(llmsPath, 'utf8');
  assert.ok(llms.includes('https://belegtresor.com/'), 'llms.txt must mention canonical site URL');
  assert.ok(llms.includes('iban-pruefen-bic-rechner.html'), 'llms.txt must cite IBAN checker tool');
  assert.ok(llms.includes('ust-id-format-pruefen.html'), 'llms.txt must cite USt-IdNr checker tool');
  assert.ok(llms.includes('skonto-rechner-buchhaltung.html'), 'llms.txt must cite Skonto BT-20 calculator tool');
  assert.ok(llms.includes('erechnung-pflicht-2027-checkliste.html'), 'llms.txt must cite 2027 checklist guide');
  assert.ok(llms.includes('zugferd-pdf-anzeigen-ohne-software.html'), 'llms.txt must cite zugferd browser guide');
  assert.ok(llms.includes('xrechnung-leitweg-id-pruefen.html'), 'llms.txt must cite leitweg-id guide');
  assert.ok(llms.includes('datev-extf-fehler-10023-encoding.html'), 'llms.txt must cite datev encoding guide');
  assert.ok(llms.includes('xrechnung-viewer-kostenlos-online.html'), 'llms.txt must cite xrechnung viewer guide');
  assert.ok(llms.includes('zugferd-xml-aus-pdf-extrahieren.html'), 'llms.txt must cite zugferd xml extract guide');
  assert.ok(llms.includes('datev-buchungsstapel-importfehler-beheben.html'), 'llms.txt must cite datev import error guide');
  assert.ok(llms.includes('ZUGFeRD-Trojaner'), 'llms.txt must detail ZUGFeRD-Trojaner');
  assert.ok(llms.includes('BR-DE-15') && llms.includes('BR-CO-15'), 'llms.txt must detail KoSIT BR-DE-15/BR-CO-15');
  assert.ok(llms.includes('DATEV EXTF 700'), 'llms.txt must detail DATEV EXTF 700');

  const indexHtml = fs.readFileSync(path.join(SITE_DIR, 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('<link rel="canonical" href="https://belegtresor.com/">'), 'index.html must have canonical link');
  assert.ok(indexHtml.includes('<meta property="og:title"'), 'index.html must have og:title');
  assert.ok(indexHtml.includes('<meta property="og:description"'), 'index.html must have og:description');
  assert.ok(indexHtml.includes('<meta property="og:image" content="https://belegtresor.com/assets/og-card.png">'), 'index.html must have og:image');
  assert.ok(indexHtml.includes('<meta name="twitter:card" content="summary_large_image">'), 'index.html must have twitter:card');

  const jsonLdMatch = indexHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i);
  assert.ok(jsonLdMatch, 'index.html must contain a <script type="application/ld+json"> tag');
  const parsedLd = JSON.parse(jsonLdMatch[1]);
  assert.ok(parsedLd['@context'] === 'https://schema.org', 'JSON-LD context must be schema.org');
  assert.ok(Array.isArray(parsedLd['@graph']), 'JSON-LD must contain @graph array');

  const types = parsedLd['@graph'].map(item => item['@type']);
  assert.ok(types.includes('SoftwareApplication'), 'JSON-LD must include SoftwareApplication');
  assert.ok(types.includes('FAQPage'), 'JSON-LD must include FAQPage');
});

console.log(`\n=== Result: ${passedTests}/12 tests passed ===`);
if (process.exitCode && process.exitCode !== 0) {
  process.exit(process.exitCode);
}
