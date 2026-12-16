#!/usr/bin/env node
/**
 * BelegTresor & DatevBridge — Automated End-to-End Verification Suite
 * Tests real binary PDF/A-3 FlateDecode parsing, ZUGFeRD-Trojaner detection,
 * EN-16931 / KoSIT BR-DE / BR-CO validation, UBL 2.1 parsing,
 * DATEV EXTF 700 v13 (31 header fields + 125 columns, SKR03/SKR04),
 * ZIP validity via Python zipfile.ZipFile.testzip(),
 * WebCrypto Ed25519 license verification, and CSP integrity.
 */

import {temporaryLicenses} from './temporary-licenses.mjs';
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
  bytesToBase64,
  generateDatevExtf,
  extractVisibleInvoiceFacts,
  extractTextFromPdfContentStream,
  datevExclusionReason,
  runTrojanerCheck,
  verifyLicenseKey,
} from '../site/core.js';


const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE = path.resolve(__dirname, '..');
const SITE_DIR = path.join(WORKSPACE, 'site');
const SAMPLES_DIR = path.join(SITE_DIR, 'samples');


let passedTests = 0;
let totalTests = 0;

async function test(name, fn) {
  totalTests++;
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

console.log('=== BelegTresor & DatevBridge Verification Suite ===\n');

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

await test('XML-Anhang bytegenau erhalten und mehrdeutige Zuordnung für DATEV sperren', async () => {
  const ordinary = audit1.pdfInfo.primaryXml;
  assert.equal(ordinary.bytes.length, ordinary.byteLength);
  assert.equal(new TextDecoder().decode(ordinary.bytes).trim(), ordinary.xml);
  const added = Buffer.from('\uFEFF' + ordinary.xml.replace('RE-2026-1042', 'RE-2026-9999') + '\r\n');
  const more = Buffer.concat([sample1Bytes, Buffer.from(
    '\n940 0 obj\n<< /Type /EmbeddedFile /Length ' + added.length + ' >>\nstream\n'
  ), added, Buffer.from('\nendstream\nendobj\n%%EOF\n')]);
  const result = await auditInvoiceFile('zwei.pdf', more);
  assert.equal(result.pdfInfo.embeddedXmls.length, 2);
  assert.deepEqual(Buffer.from(result.pdfInfo.embeddedXmls[1].bytes), added);
  assert.equal(result.validation.valid, false);
  assert.ok(result.validation.errors.some(e => e.code === 'PDF-MULTIPLE-XML'));
  assert.equal(generateDatevExtf([result], {includeUnsafe:true}).rowCount, 0);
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

await test('3. Sample 3 (Faulty XRechnung 3.0 XML) = BR-DE-15, IBAN-MOD97, BR-CO-17 & BR-CO-15 erkannt', async () => {
  audit3 = await auditInvoiceFile('03_fehlerhafte_xrechnung_br_de.xml', sample3Bytes);
  assert.equal(audit3.status, 'FAIL');
  assert.equal(audit3.validation.valid, false);
  const errorCodes = audit3.validation.errors.map((e) => e.code);
  assert.ok(errorCodes.includes('BR-DE-15'), `Missing BR-DE-15: ${errorCodes}`);
  assert.ok(errorCodes.includes('IBAN-MOD97'), `Missing IBAN-MOD97: ${errorCodes}`);
  assert.ok(errorCodes.includes('BR-CO-15'), `Missing BR-CO-15: ${errorCodes}`);
  assert.ok(errorCodes.includes('BR-CO-17'), `Missing BR-CO-17: ${errorCodes}`);
  assert.ok(!errorCodes.includes('BR-CO-14'), 'Die fehlerhafte Steuergruppe stimmt mit der Steuersumme überein');
  const ibanErr = audit3.validation.errors.find((e) => e.code === 'IBAN-MOD97');
  assert.ok(ibanErr.fixHint.includes('DE89'), 'IBAN fix hint should compute expected DE89 check digits');
});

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

await test('4. UBL 2.1 Invoice Parser & Split VAT (19% BU 9 + 7% BU 8) DATEV Booking', async () => {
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

await test('Belegarten in UBL und CII, keine stillschweigende Rechnung bei fehlendem Typ', async () => {
  const cii = audit1.pdfInfo.primaryXml.xml;
  for (const [xml, type] of [[ublXml,'cbc:InvoiceTypeCode'],[cii,'ram:TypeCode']]) {
    const tag = `<${type}>380</${type}>`;
    assert.ok(xml.includes(tag));
    for (const code of ['384','389','877','999','']) {
      const row = await auditInvoiceFile('typ.xml', xml.replace(tag, code ? tag.replace('380',code) : ''));
      assert.equal(row.invoice.typeCode, code);
      assert.ok(row.validation.warnings.some(w=>w.code==='DATEV-MANUELL'));
      if (!code) assert.ok(row.validation.errors.some(e=>e.code==='BR-04'));
      assert.equal(generateDatevExtf([row],{includeUnsafe:true}).rowCount,0);
    }
  }
  const corrected = ublXml.replaceAll('InvoiceTypeCode','CreditNoteTypeCode').replace('>380<','>381<')
    .replaceAll('InvoiceLine','CreditNoteLine').replaceAll('InvoicedQuantity','CreditedQuantity')
    .replace('<Invoice ', '<CreditNote ').replace('</Invoice>','</CreditNote>').replace('schema:xsd:Invoice-2','schema:xsd:CreditNote-2');
  const credit = await auditInvoiceFile('credit.xml',corrected);
  assert.deepEqual(generateDatevExtf([credit]).entries.map(e=>e.sh),['H','H']);
  for (const xml of [corrected.replace('>381<','>380<'),ublXml.replace('>380<','>381<')]) {
    const wrong = await auditInvoiceFile('art.xml',xml);
    assert.ok(wrong.validation.errors.some(e=>e.code==='BT-BELEGART'));
    assert.equal(generateDatevExtf([wrong]).rowCount,0);
  }
  const extended = await auditInvoiceFile('extension.xml',ublXml.replace('xrechnung_3.0','xrechnung_3.0#conformant#urn:xeinkauf.de:kosit:extension:xrechnung_3.0'));
  assert.equal(generateDatevExtf([extended]).skippedManualCount,1);
});

await test('BR-DE-16 und BR-DE-23-a nur auf passende Steuer- und Zahlungsarten anwenden', async () => {
  const noId = ublXml.replace(/<cac:PartyTaxScheme>[\s\S]*?<\/cac:PartyTaxScheme>/,'');
  const reject = await auditInvoiceFile('steuer.xml',noId);
  assert.ok(reject.validation.errors.some(e=>e.code==='BR-DE-16'));
  const rep = await auditInvoiceFile('vertretung.xml', noId.replace('<cac:PaymentMeans>', '<cac:TaxRepresentativeParty><cac:PartyName><cbc:Name>Vertretung</cbc:Name></cac:PartyName></cac:TaxRepresentativeParty><cac:PaymentMeans>'));
  assert.ok(!rep.validation.errors.some(e=>e.code==='BR-DE-16'));
  const absent = ublXml.replace(/<cac:PayeeFinancialAccount>[\s\S]*?<\/cac:PayeeFinancialAccount>/,'');
  for (const code of ['30','58','48','59']) {
    const row = await auditInvoiceFile('art.xml', absent.replace('>58<',`>${code}<`));
    const requireTransfer = code==='30'||code==='58';
    assert.equal(row.validation.errors.some(e=>e.code==='BR-DE-23-a'),requireTransfer);
    assert.ok(!row.validation.passed.some(e=>e.code==='IBAN-MOD97'));
    assert.equal(generateDatevExtf([row]).rowCount,requireTransfer?0:2);
  }
  const noAccountNumber=await auditInvoiceFile('konto.xml',absent.replace('</cac:PaymentMeans>','<cac:PayeeFinancialAccount/></cac:PaymentMeans>'));
  assert.ok(noAccountNumber.validation.errors.some(e=>e.code==='BR-50'));
  const bank = ublXml.match(/<cac:PaymentMeans>[\s\S]*?<\/cac:PaymentMeans>/)[0];
  const two = await auditInvoiceFile('konten.xml',ublXml.replace(bank,bank+bank.replace(/<cbc:ID>[^<]+/,'<cbc:ID>INVALID')));
  assert.equal(two.invoice.payment.ibans.length,2);
  assert.ok(two.validation.errors.some(e=>e.code==='IBAN-MOD97'));
  assert.equal(generateDatevExtf([two]).rowCount,0);
});

await test('Nur die Steuersumme der Rechnungswährung verwenden, unabhängig von der Reihenfolge', async () => {
  const gbp = '<cac:TaxTotal><cbc:TaxAmount currencyID="GBP">20.00</cbc:TaxAmount></cac:TaxTotal>';
  const cii=audit1.pdfInfo.primaryXml.xml;
  for (const xml of [ublXml.replace('<cac:TaxTotal>',gbp+'<cac:TaxTotal>'),
      cii.replace('<ram:TaxTotalAmount','<ram:TaxTotalAmount currencyID="GBP">32.00</ram:TaxTotalAmount><ram:TaxTotalAmount')]) {
    const result = await auditInvoiceFile('waehrung.xml',xml);
    assert.ok(result.validation.valid);
    assert.equal(result.invoice.monetary.taxTotal,result.invoice.syntax==='UBL'?26:audit1.invoice.monetary.taxTotal);
  }
  for(const extra of [gbp.replace('GBP','EUR'),gbp.replace('GBP','EUR').replace('20.00','26.00')]) {
    const bad=await auditInvoiceFile('zweifel.xml',ublXml.replace('<cac:TaxTotal>',extra+'<cac:TaxTotal>'));
    assert.equal(generateDatevExtf([bad]).rowCount,0);
  }
  const noAmounts=await auditInvoiceFile('ohnebetrag.xml',ublXml.replace(/<cac:InvoiceLine>[\s\S]*?<\/cac:InvoiceLine>/g,'').replace(/<cbc:LineExtensionAmount [^<]+<\/cbc:LineExtensionAmount>/,''));
  assert.ok(['BR-12','BR-16'].every(code=>noAmounts.validation.errors.some(e=>e.code===code)));
  const noLine=await auditInvoiceFile('zeile.xml',ublXml.replace(/<cbc:LineExtensionAmount [^<]+>100\.00<\/cbc:LineExtensionAmount>/,''));
  assert.ok(noLine.validation.errors.some(e=>e.code==='BR-24'));
});

await test('Dubletten auch über PDF und XML hinweg sperren, andere Belege weiterhin exportieren', async () => {
  const copy = await auditInvoiceFile('kopie.xml',audit1.pdfInfo.primaryXml.xml);
  const normal = await auditInvoiceFile('getrennt.xml',ublXml.replace('2026-12-01',audit1.invoice.issueDate));
  const map=new Map([[normal.fileName,new TextEncoder().encode(ublXml.replace('2026-12-01',audit1.invoice.issueDate))]]);
  for (const pair of [[copy,audit1],[audit1,copy]]) {
    const both = generateDatevExtf(pair,{includeUnsafe:true});
    assert.equal(both.skippedDuplicateCount,2);
    assert.equal(both.rowCount,0);
    assert.throws(()=>buildDatevBelegpaketZip(pair,map),/exportfähig/);
    const mixed=buildDatevBelegpaketZip([...pair,normal],map);
    assert.equal(mixed.extf.rowCount,2);
    assert.deepEqual(mixed.fileNames.slice(2),[normal.fileName]);
    assert.equal(generateDatevExtf([pair[0]]).rowCount,1);
  }
  const like = await auditInvoiceFile('anders.xml',ublXml.replace('2026-12-01',audit1.invoice.issueDate).replace('UBL-2026-77',audit1.invoice.id));
  assert.equal(generateDatevExtf([like,copy]).rowCount,3);
  const same = {...normal,invoice:{...normal.invoice,seller:{...normal.invoice.seller,name:' '+normal.invoice.seller.name.toLowerCase()+' '}}};
  assert.equal(generateDatevExtf([normal,same]).skippedDuplicateCount,2);
  assert.throws(()=>buildDatevBelegpaketZip([normal,{...like,fileName:normal.fileName}],map),/eindeutig/);
});

await test('Kalenderjahr bei mehreren Jahren explizit wählen, nur passende Anhänge ins ZIP', async () => {
  const prior=ublXml.replaceAll('2026','2025');
  const rows=await Promise.all([auditInvoiceFile('a.xml',ublXml),auditInvoiceFile('b.xml',prior)]);
  const raw=new Map([['a.xml',new TextEncoder().encode(ublXml)],['b.xml',new TextEncoder().encode(prior)]]);
  const held=generateDatevExtf(rows);
  assert.equal(held.rowCount,0);
  assert.equal(held.skippedPeriodCount,2);
  assert.deepEqual(held.years,['2025','2026']);
  assert.throws(()=>buildDatevBelegpaketZip(rows,raw),/exportfähig/);
  assert.equal(generateDatevExtf(rows,{calendarYear:'2024',includeUnsafe:true}).rowCount,0);
  for(const [year,file] of [[2025,'b.xml'],['2026','a.xml']]){
    const zip=buildDatevBelegpaketZip(rows,raw,{calendarYear:year});
    assert.equal(zip.extf.skippedPeriodCount,1);
    assert.equal(zip.extf.rowCount,2);
    assert.ok(zip.extf.csvText.split('\r\n')[0].includes(String(year)+'0101'));
    assert.deepEqual(zip.fileNames.slice(2),[file]);
  }
});


await test('Centbeträge, fehlende Währung, Datum und Zahlbetrag separat prüfen', async () => {
  for (const [from,to,code] of [
    ['<cbc:TaxInclusiveAmount currencyID="EUR">226.00','<cbc:TaxInclusiveAmount currencyID="EUR">226.01','BR-CO-15'],
    ['<cbc:PayableAmount currencyID="EUR">226.00','<cbc:PayableAmount currencyID="EUR">225.99','BR-CO-16'],
    ['<cbc:TaxAmount currencyID="EUR">26.00','<cbc:TaxAmount currencyID="EUR">26.01','BR-CO-14'],
    ['<cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>','','BR-05'],
    ['<cbc:PayableAmount currencyID="EUR">226.00</cbc:PayableAmount>','','BR-CO-16'],
    ['2026-12-01','2026-02-29','BR-03']
  ]) {
    const audit=await auditInvoiceFile('check.xml',ublXml.replace(from,to));
    assert.ok(audit.validation.errors.some(e=>e.code===code),code+' '+from);
    assert.equal(generateDatevExtf([audit],{includeUnsafe:true}).rowCount,0);
  }
});

await test('Anzahlung und Rundung getrennt vom Rechnungsbrutto in UBL, CII und PDF', async () => {
  const withRounding=ublXml.replace('<cbc:PayableAmount currencyID="EUR">226.00',
    '<cbc:PrepaidAmount currencyID="EUR">25.00</cbc:PrepaidAmount><cbc:PayableRoundingAmount currencyID="EUR">-0.03</cbc:PayableRoundingAmount><cbc:PayableAmount currencyID="EUR">200.97');
  const u=await auditInvoiceFile('rounded.xml',withRounding);
  assert.equal(u.invoice.monetary.roundingAmount,-0.03);
  assert.equal(u.status,'PASS');
  const xml=audit1.pdfInfo.primaryXml.xml
    .replace('<ram:GrandTotalAmount>', '<ram:RoundingAmount>-0.02</ram:RoundingAmount><ram:GrandTotalAmount>')
    .replace(/<ram:DuePayableAmount>[^<]+/, '<ram:TotalPrepaidAmount>100.00</ram:TotalPrepaidAmount><ram:DuePayableAmount>1089.98');
  const audit=await auditInvoiceFile('rounded.xml',xml);
  assert.equal(audit.invoice.monetary.roundingAmount,-0.02);
  assert.equal(audit.status,'PASS');
  const compare=(...lines)=>runTrojanerCheck({isPdf:true,visibleFacts:extractVisibleInvoiceFacts([...lines,'IBAN DE89 3704 0044 0532 0130 00'])},audit.invoice).comparisons.find(c=>c.key==='amount');
  const onlyGross=runTrojanerCheck({isPdf:true,visibleFacts:audit1.pdfInfo.visibleFacts},audit.invoice);
  assert.equal(onlyGross.comparisons.find(c=>c.key==='amount').match,true);
  assert.equal(onlyGross.comparisons.find(c=>c.key==='due').match,null);
  assert.equal(onlyGross.status,'WARN');
  assert.equal(datevExclusionReason({...audit,trojanCheck:onlyGross},{includeUnsafe:true}),'unverified');
  const balanced=runTrojanerCheck({isPdf:true,visibleFacts:extractVisibleInvoiceFacts([
    'Zahlbetrag 1.089,99 EUR','Bruttosumme 1.190,00 EUR','IBAN DE89 3704 0044 0532 0130 00'])},audit.invoice);
  assert.equal(balanced.status,'DANGER');
  assert.equal(datevExclusionReason({...audit,trojanCheck:balanced,status:'TROJANER'}),'mismatch');
  assert.equal(compare('Gesamtbetrag (Brutto): 1.190,00 €').match,true);
  assert.equal(compare('Zu zahlen 1.089,98 €').match,true);
  assert.equal(compare('Amount due 1089.98').match,true);
  assert.equal(compare('Fällig am 15.12.2026').match,null);
  assert.equal(compare('Zu zahlen bis 15.12.2026 1.089,98 €').match,true);
  assert.equal(compare('Total 1,190.00').match,true);
  assert.equal(compare('Gesamtbetrag -1.190,00 €').match,null);
  assert.equal(compare('Gesamtbetrag 1.190,00 €','Zahlbetrag 1.089,99 €').match,false);
  assert.equal(compare('Gesamtbetrag 1.191,00 €','Zahlbetrag 1.089,98 €').match,false);
  assert.equal(compare('Zwischensumme 1.190,00 €').match,null);
  assert.equal(compare('Gesamtbetrag 1.190,00 €','Gesamtbetrag 1.160,00 €').match,null);
  assert.equal(compare('Total 1.160,00 € 1.190,00 €').match,null);
});

await test('PDF-Beträge nach Feldnamen trennen, auch bei Abschlägen, Währungsangaben und negativen Werten', async () => {
  const match=(...lines)=>runTrojanerCheck({isPdf:true,visibleFacts:extractVisibleInvoiceFacts(lines)},audit1.invoice).comparisons.find(c=>c.key==='amount').match;
  const ignored=['Bruttopreis 4,25 EUR','Brutto-Einzelpreis 5,00 EUR','getLineTradeAgreementBruttopreis : 43,20',
    'Gesamtbetrag der Zuschläge 5,80','Gesamtbetrag der Abschläge 0,23','Total HT 990,00 EUR',
    'Total TVA 77,00', 'Total Tax 66,00','Gesamtbetrag der Zahlungen 15,21 EUR', 'Total: 8,25 %'];
  for(const label of ignored){
    assert.equal(match(label),null,label);
    assert.equal(match(label,'Bruttosumme 1.190,00 EUR'),true,label);
  }
  for(const label of ['Total TTC 1 190,00', 'Net à payer 1\u202f190,00 EUR', 'Endbetrag 1.190,00',
    'Bruttobetrag 1190.00','Gesamtbetrag inkl. Umsatzsteuer 1.190,00 EUR','Zu zahlen bis 31.12.2026 1.190,00 EUR'])
    assert.equal(match(label),true,label);
  for(const label of ['Brutto 23,99-', 'Zahlbetrag 1 23,99','Zahlbetrag (1.190,00 €)', 'Zahlbetrag 1190,00 USD',
    'Gesamtbetrag -1.190,00 €','Gesamtbetrag', 'Bruttobetrag 1.190,00 EUR 55,00 EUR'])
    assert.equal(match(label),null,label);
  assert.equal(match('Zahlbetrag 0,00 €'),false);
  assert.equal(match('Endbetrag 1.190,00 EUR', 'Zahlbetrag 1190,01 EUR'),false);
  assert.equal(match('Bruttosumme 1.190,00', 'Gesamtbetrag 1200,00'),null);
  const two={...audit1.pdfInfo.visibleFacts,visibleIbans:[audit1.invoice.payment.iban,'extra']};
  const check=runTrojanerCheck({isPdf:true,visibleFacts:two},audit1.invoice);
  assert.equal(check.comparisons.find(t=>t.key==='iban').match,null);
  assert.equal(check.incomplete,true);
  assert.equal(datevExclusionReason({...audit1,trojanCheck:check},{includeUnsafe:true}),'unverified');
});

await test('Rechnungsnummer nur vollständig vergleichen und widersprüchliche Nummern zurückhalten', async () => {
  const id=audit1.invoice.id;
  const check=(...lines)=>runTrojanerCheck({isPdf:true,visibleFacts:extractVisibleInvoiceFacts([
    ...lines,'IBAN DE89 3704 0044 0532 0130 00','Bruttosumme 1.190,00 EUR'])},audit1.invoice);
  const number=c=>c.comparisons.find(t=>t.key==='invoiceId');
  for (const line of ['Zahlungsreferenz '+id,'Ursprungsbeleg-Nr : '+id,'XX'+id,id+'0',id+'-X']) {
    assert.equal(number(check(line)).match,null,line);
    assert.equal(number(check(line)).pdfValue,'Nicht erkannt');
  }
  for(const line of [id,'Rechnungsnummer: '+id,'Handelsrechnung (380) 01.12.2026 Nr. '+id+' vom',
    'Schlussrechnung Bau (877) 01.12.2026 Nr. '+id+' vom','Rechnung Nr. '+id,'Invoice No. '+id,'Beleg-Nr.: '+id]) {
    assert.equal(number(check(line,'Ursprungsbeleg-Nr : OTHER-1','Rechnung gemäß Bestellung Nr. OTHER-1 vom 03.12.2026.')).match,true,line);
  }
  const different=check('Rechnungsnummer: '+id+'0','Bestellung '+id,id);
  const unclear=check('Rechnungsnummer: '+id,'Rechnungsnummer: OTHER-1');
  assert.equal(number(different).match,false);
  assert.equal(number(different).pdfValue,id+'0');
  assert.equal(number(unclear).match,null);
  for (const trojanCheck of [different,unclear]) {
    assert.equal(trojanCheck.incomplete,false);
    assert.equal(trojanCheck.status,'WARN');
    assert.equal(datevExclusionReason({...audit1,trojanCheck},{includeUnsafe:true}),'unverified');
  }
});

await test('Getrennte PDF-Zellen nur bei eindeutiger Zeile verbinden', async () => {
  const cell=(x,y,text,font=10)=>'BT /F1 '+font+' Tf 1 0 0 1 '+x+' '+y+' Tm ('+text+') Tj ET ';
  const label=cell(30,200,'NET A PAYER');
  const value=cell(170,200,'1.190,00 EUR',14);
  const check=ops=>extractVisibleInvoiceFacts(extractTextFromPdfContentStream(ops)).visibleGrandTotal?.isLabeledTotal;
  assert.equal(check(label+value),true);
  assert.equal(check('1 0 0 1 0 0 cm '+label+value),true);
  for (const stream of [label+cell(170,199,'1.190,00 EUR'),label+cell(5,200,'1.190,00 EUR'),
      label+value+cell(230,200,'75,00'),label+cell(63,200,'other')+value,
      '2 0 0 2 0 0 cm '+label+value,label+'BT 3 Tr (1.190,00 EUR) Tj ET',
      label+cell(170,200,'1.190,00 EUR',24),label+cell(170,200,'15.12.2026')])
    assert.ok(!check(stream));
  assert.deepEqual(extractTextFromPdfContentStream(') > BT 3 Tr (Zahlbetrag 50,00) Tj ET'),[]);
});

await test('Anzahlung und Rundung im gesonderten Muster bleiben von der Buchungssumme getrennt', async () => {
  const ctx={};
  vm.runInNewContext(fs.readFileSync(path.join(SITE_DIR,'samples_bundle.js'),'utf8'),ctx);
  const sample=ctx.BELEGTRESOR_PREPAYMENT;
  const data=base64ToBytes(sample.base64);
  assert.equal(ctx.BELEGTRESOR_SAMPLES.length,3);
  assert.deepEqual(data,new Uint8Array(fs.readFileSync(path.join(SAMPLES_DIR,sample.filename))));
  const c=await auditInvoiceFile(sample.filename,data);
  assert.equal(c.status,'PASS');
  const m=c.invoice.monetary;
  assert.deepEqual([m.grandTotal,m.prepaidAmount,m.roundingAmount,m.duePayable],[1190,200,-.02,989.98]);
  const order=[...c.pdfInfo.primaryXml.xml.matchAll(/<ram:(RoundingAmount|GrandTotalAmount|TotalPrepaidAmount|DuePayableAmount)>/g)].map(t=>t[1]);
  assert.deepEqual(order,['RoundingAmount','GrandTotalAmount','TotalPrepaidAmount','DuePayableAmount']);
  const a=c.trojanCheck.comparisons.find(x=>x.key==='amount');
  assert.equal(a.label,'Zahlbetrag (BT-115)');
  assert.equal(a.match,true);
  const csv=generateDatevExtf([c]);
  assert.equal(csv.rowCount,1);
  assert.match(new TextDecoder('windows-1252').decode(csv.csvBytes),/1190,00/);
});


await test('USt-Aufteilung ohne erfundenen Standardsteuersatz oder unvollständige Teilbuchung', async () => {
  const absent=ublXml.replace(/<cac:TaxSubtotal>[\s\S]*?<\/cac:TaxSubtotal>/g,'');
  const missing=await auditInvoiceFile('missing.xml',absent);
  assert.ok(missing.validation.errors.some(e=>e.code==='BR-CO-18'));
  assert.equal(generateDatevExtf([missing]).rowCount,0);
  const mismatch=await auditInvoiceFile('basis.xml',ublXml.replace('>100.00</cbc:TaxableAmount>','>99.99</cbc:TaxableAmount>'));
  assert.equal(generateDatevExtf([mismatch]).rowCount,0);
  const cents=await auditInvoiceFile('cents.xml',ublXml.replace('>19.00</cbc:TaxAmount>','>19.01</cbc:TaxAmount>').replace('>7.00</cbc:TaxAmount>','>6.99</cbc:TaxAmount>'));
  assert.ok(!cents.validation.errors.some(e=>e.code==='BR-CO-17'));
  assert.equal(generateDatevExtf([cents]).skippedManualCount,1);
  const nonstandard=await auditInvoiceFile('special.xml',ublXml.replace('<cbc:ID>S</cbc:ID>','<cbc:ID>AE</cbc:ID>'));
  const mixed=generateDatevExtf([nonstandard,audit1],{includeUnsafe:true});
  assert.equal(mixed.rowCount,1);
  assert.equal(mixed.skippedManualCount,1);
  assert.equal(mixed.entries[0].umsatz,'1190,00');
  const attachmentMap=new Map([[audit1.fileName,sample1Bytes]]);
  const pkg=buildDatevBelegpaketZip([nonstandard,audit1],attachmentMap);
  assert.equal(pkg.extf.rowCount,1);
  assert.ok(!pkg.documentXml.includes('special.xml'));
});

await test('5. DATEV EXTF 700 v13 CSV: exakt 31 Header-Felder, exakt 125 Spalten, Trojaner gesperrt', async () => {
  assert.equal(DATEV_EXTF_COLUMNS.length, 125);
  const extf = generateDatevExtf([audit1, audit2], { skr: '03', beraterNr: '29098', mandantenNr: '55001' });
  assert.equal(extf.headerFieldsCount, 31);
  assert.equal(extf.columnCount, 125);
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

  assert.equal(colHeaders.length, 125, `Expected 125 column headers, got ${colHeaders.length}`);
  assert.equal(row1Fields.length, 125, `Expected 125 row fields, got ${row1Fields.length}`);
  assert.equal(row1Fields[0], '1190,00');
  assert.equal(row1Fields[1], '"S"');
  assert.equal(row1Fields[6], '4980');
  assert.equal(row1Fields[7], '70000');
  assert.equal(row1Fields[8], '"9"');
  assert.equal(row1Fields[39], '');
  assert.equal(row1Fields[102], '""');
  assert.deepEqual(row1Fields.slice(114,116), ['', '']);
  assert.ok(metaFields[30].length <= 18);
  assert.equal(colHeaders.at(-1), 'Abw. Skontokonto');
  assert.equal(row1Fields[9], '0112');
  assert.ok(row1Fields[19].includes(audit1.documentGuid), 'Column 20 Beleglink must reference documentGuid');
});

await test('DATEV: Regelfehler bleiben aus CSV, Belegpaket und allen Beleglinks ausgeschlossen', async () => {
  const batch = [audit1, audit2, audit3];
  const raw = new Map([[audit1.fileName, sample1Bytes], [audit2.fileName, sample2Bytes], [audit3.fileName, sample3Bytes]]);
  assert.throws(() => buildDatevBelegpaketZip([audit3], raw), /Keine exportfähigen Belege/);
  const pkg = buildDatevBelegpaketZip(batch, raw);
  assert.equal(pkg.extf.rowCount, 1);
  assert.equal(pkg.extf.skippedInvalidCount, 1);
  assert.equal(pkg.extf.skippedTrojanerCount, 1);
  assert.deepEqual(pkg.fileNames.slice(2), [audit1.fileName]);
  assert.equal(pkg.extf.entries[0].documentGuid, audit1.documentGuid);
  for (const bad of [audit2, audit3]) {
    assert.ok(!pkg.documentXml.includes(bad.documentGuid));
    assert.ok(!pkg.extf.csvText.includes(bad.documentGuid));
  }
  assert.equal(generateDatevExtf([audit3], { includeUnsafe: true }).rowCount, 0);
  assert.equal(generateDatevExtf([audit2], { includeUnsafe: true }).rowCount, 1);
  assert.equal(generateDatevExtf([{ ...audit1, fatalError: 'unreadable' }]).rowCount, 0);
  assert.equal(generateDatevExtf([{ ...audit1, status: 'WARN' }]).rowCount, 1);
  assert.equal(generateDatevExtf([{ ...audit1, validation: undefined }]).rowCount, 0);
});

await test('6. Zero-Dep Store-ZIP & DATEV document.xml v6: Python zipfile.ZipFile.testzip() = 100% valide', async () => {
  const rawMap = new Map([
    ['01_gueltige_zugferd_rechnung.pdf', sample1Bytes],
    ['02_zugferd_trojaner_manipuliert.pdf', sample2Bytes],
  ]);
  const pkg = buildDatevBelegpaketZip([audit1, audit2], rawMap, { skr: '03' });
  assert.ok(pkg.documentXml.includes('http://xml.datev.de/bedi/tps/document/v06.0'));
  assert.ok(pkg.documentXml.includes(audit1.documentGuid));
  assert.doesNotMatch(pkg.documentXml, /xsi:type="Property"/);
  assert.throws(() => buildDatevBelegpaketZip([audit1], new Map()), /Originaldatei/);
  const outgoing = buildDatevBelegpaketZip([audit1], rawMap, { direction: 'outgoing' });
  assert.match(outgoing.documentXml, /<document guid="[^"]+" type="2">/);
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

await test('7. WebCrypto Ed25519 Offline License: prüft isolierte Testlizenz & lehnt manipulierte Keys ab', async () => {
  const tmp=temporaryLicenses();
  const keyData={demoLicenseKey:tmp.fixture('BTPRO',{plan:'pro',licenseId:'isolated-test',holder:'fixture',exp:'2099-12-31'})};
  const verifyFixture=key=>verifyLicenseKey(key,tmp.derBase64);
  assert.equal((await verifyLicenseKey(keyData.demoLicenseKey)).valid,false);
  const validRes = await verifyFixture(keyData.demoLicenseKey);
  assert.equal(validRes.valid, true, `Valid demo key rejected: ${validRes.reason}`);
  assert.equal(validRes.payload.plan, 'pro');
  assert.equal(validRes.payload.licenseId, 'isolated-test');

  // Tamper 1 character in payload
  const [prefixAndPayload, sig] = keyData.demoLicenseKey.split('.');
  const flippedChar = prefixAndPayload.at(-1) === 'A' ? 'B' : 'A';
  const tamperedPayloadKey = `${prefixAndPayload.slice(0, -1)}${flippedChar}.${sig}`;
  const badRes1 = await verifyFixture(tamperedPayloadKey);
  assert.equal(badRes1.valid, false, 'Tampered payload key MUST be rejected');

  // Tamper 1 character in middle of signature (actual cryptographic bit flip)
  const midFlip = sig[10] === 'A' ? 'B' : 'A';
  const tamperedSigKey = `${prefixAndPayload}.${sig.slice(0, 10)}${midFlip}${sig.slice(11)}`;
  const badRes2 = await verifyFixture(tamperedSigKey);
  assert.equal(badRes2.valid, false, 'Tampered signature key MUST be rejected');

  // Tamper trailing padding bit in base64url signature (canonical check!)
  const flippedPad = sig.at(-1) === 'A' ? 'B' : 'A';
  const nonCanonicalSigKey = `${prefixAndPayload}.${sig.slice(0, -1)}${flippedPad}`;
  const badRes3 = await verifyFixture(nonCanonicalSigKey);
  assert.equal(badRes3.valid, false, 'Non-canonical malleable base64url signature MUST be rejected');
});



await test('PDF mit fehlendem Text, unklarem Betrag oder fehlender IBAN meldet keinen erfundenen Treffer', async () => {
  const facts = audit1.pdfInfo.visibleFacts;
  for (const [missing, key] of [[{}, 'amount'], [{...facts, visibleIbans:[]}, 'iban'],
        [{...facts, visibleGrandTotal:{...facts.visibleGrandTotal, isLabeledTotal:false}}, 'amount']]) {
    const check = runTrojanerCheck({isPdf:true, visibleFacts:missing}, audit1.invoice);
    assert.equal(check.status, 'WARN');
    assert.equal(check.incomplete, true);
    assert.equal(check.comparisons.find(c => c.key === key).match, null);
    const extf = generateDatevExtf([{...audit1, trojanCheck:check, status:'WARN'}], {includeUnsafe:true});
    assert.equal(extf.rowCount, 0);
    assert.equal(extf.skippedUnverifiedCount, 1);
  }
  const different = {...facts, visibleGrandTotal:{...facts.visibleGrandTotal,value:1190.01}};
  assert.equal(runTrojanerCheck({isPdf:true,visibleFacts:different}, audit1.invoice).status, 'DANGER');
});



await test('9. Site Integrity: strikte CSP connect-src none, Zero-CDN & samples_bundle.js == echte Dateien', async () => {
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

await test('10. Gumroad Checkout Wiring & Footer Rechtsangaben', async () => {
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
  assert.ok(indexHtml.includes('href="./impressum.html"'), 'index.html footer must link to /impressum');
});

await test('11. SEO-Unterseiten & Impressum: Strict CSP, Zero-CDN, OG/Twitter Cards & Internal Links', async () => {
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
    assert.ok(content.includes('href="./"'), `${pageName} must link back to main scanner at /`);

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

await test('12. Sitemap.xml (kanonische URLs) & Robots.txt mit Basis-URL https://belegtresor.com/', async () => {
  const sitemapPath = path.join(SITE_DIR, 'sitemap.xml');
  const robotsPath = path.join(SITE_DIR, 'robots.txt');
  assert.ok(fs.existsSync(sitemapPath), 'sitemap.xml must exist in site/');
  assert.ok(fs.existsSync(robotsPath), 'robots.txt must exist in site/');

  const sitemap = fs.readFileSync(sitemapPath, 'utf8');
  assert.ok(sitemap.includes('http://www.sitemaps.org/schemas/sitemap/0.9'), 'sitemap.xml must have valid XML schema');
  const allPages = fs.readdirSync(SITE_DIR).filter(f => f.endsWith('.html'));
  const publishedUrls = allPages.map(f => {
    const html = fs.readFileSync(path.join(SITE_DIR, f), 'utf8');
    const url = 'https://belegtresor.com/' + (f === 'index.html' ? '' : f.slice(0, -5));
    assert.ok(html.includes('rel="canonical" href="' + url + '"'), 'Canonical mismatch: ' + f);
    assert.ok(html.includes("connect-src 'none'"), 'CSP missing: ' + f);
    assert.doesNotMatch(html, /href="\/(?!\/)/, 'Root-relative link on a Pages subpath: '+f);
    return url;
  });
  assert.deepEqual([...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]).sort(), publishedUrls.sort());
  assert.ok(sitemap.includes('https://belegtresor.com/</loc>'), 'sitemap must list root URL');
  assert.ok(sitemap.includes('https://belegtresor.com/iban-pruefen-bic-rechner</loc>'), 'sitemap must list IBAN checker tool');
  assert.ok(sitemap.includes('https://belegtresor.com/ust-id-format-pruefen</loc>'), 'sitemap must list USt-IdNr checker tool');
  assert.ok(sitemap.includes('https://belegtresor.com/skonto-rechner-buchhaltung</loc>'), 'sitemap must list Skonto BT-20 calculator tool');
  assert.ok(sitemap.includes('https://belegtresor.com/erechnung-pflicht-2027-checkliste</loc>'), 'sitemap must list 2027 checklist guide');
  assert.ok(sitemap.includes('https://belegtresor.com/zugferd-pdf-anzeigen-ohne-software</loc>'), 'sitemap must list zugferd browser guide');
  assert.ok(sitemap.includes('https://belegtresor.com/xrechnung-leitweg-id-pruefen</loc>'), 'sitemap must list leitweg-id guide');
  assert.ok(sitemap.includes('https://belegtresor.com/datev-extf-fehler-10023-encoding</loc>'), 'sitemap must list datev encoding guide');
  assert.ok(sitemap.includes('https://belegtresor.com/xrechnung-viewer-kostenlos-online</loc>'), 'sitemap must list xrechnung viewer guide');
  assert.ok(sitemap.includes('https://belegtresor.com/zugferd-xml-aus-pdf-extrahieren</loc>'), 'sitemap must list zugferd xml extract guide');
  assert.ok(sitemap.includes('https://belegtresor.com/datev-buchungsstapel-importfehler-beheben</loc>'), 'sitemap must list datev import error guide');
  assert.ok(sitemap.includes('https://belegtresor.com/zugferd-trojaner-pruefen</loc>'), 'sitemap must list trojaner guide');
  assert.ok(sitemap.includes('https://belegtresor.com/xrechnung-fehler-br-de-15-br-co-15</loc>'), 'sitemap must list kosit guide');
  assert.ok(sitemap.includes('https://belegtresor.com/xrechnung-datev-extf-700</loc>'), 'sitemap must list datev guide');
  assert.ok(sitemap.includes('https://belegtresor.com/impressum</loc>'), 'sitemap must list impressum');
  assert.ok(!sitemap.includes('.html</loc>'), 'No redirecting legacy URLs');

  const robots = fs.readFileSync(robotsPath, 'utf8');
  assert.ok(robots.includes('User-agent: *'), 'robots.txt must declare User-agent');
  assert.ok(robots.includes('Allow: /'), 'robots.txt must allow indexing');
  assert.ok(robots.includes('Sitemap: https://belegtresor.com/sitemap.xml'), 'robots.txt must declare sitemap URL');
});



await test('14. llms.txt & index.html Structured Data (JSON-LD + Open Graph + Canonical)', async () => {
  const llmsPath = path.join(SITE_DIR, 'llms.txt');
  assert.ok(fs.existsSync(llmsPath), 'llms.txt must exist in site/');
  const llms = fs.readFileSync(llmsPath, 'utf8');
  assert.ok(llms.includes('https://belegtresor.com/'), 'llms.txt must mention canonical site URL');
  assert.ok(llms.includes('https://belegtresor.com/iban-pruefen-bic-rechner'), 'llms.txt must cite IBAN checker tool');
  assert.ok(llms.includes('https://belegtresor.com/ust-id-format-pruefen'), 'llms.txt must cite USt-IdNr checker tool');
  assert.ok(llms.includes('https://belegtresor.com/skonto-rechner-buchhaltung'), 'llms.txt must cite Skonto BT-20 calculator tool');
  assert.ok(llms.includes('ZUGFeRD-Trojaner'), 'llms.txt must detail ZUGFeRD-Trojaner');
  assert.ok(llms.includes('BR-DE-15') && llms.includes('BR-CO-15'), 'llms.txt must detail KoSIT BR-DE-15/BR-CO-15');
  assert.ok(llms.includes('DATEV EXTF 700'), 'llms.txt must detail DATEV EXTF 700');

  const indexHtml = fs.readFileSync(path.join(SITE_DIR, 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('<link rel="canonical" href="https://belegtresor.com/">'), 'index.html must have canonical link');
  assert.ok(indexHtml.includes('<meta property="og:title"'), 'index.html must have og:title');
  assert.ok(indexHtml.includes('<meta property="og:description"'), 'index.html must have og:description');

  const jsonLdMatch = indexHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i);
  assert.ok(jsonLdMatch, 'index.html must contain a <script type="application/ld+json"> tag');
  const parsedLd = JSON.parse(jsonLdMatch[1]);
  assert.ok(parsedLd['@context'] === 'https://schema.org', 'JSON-LD context must be schema.org');
  assert.ok(Array.isArray(parsedLd['@graph']), 'JSON-LD must contain @graph array');

  const types = parsedLd['@graph'].map(item => item['@type']);
  assert.ok(types.includes('SoftwareApplication'), 'JSON-LD must include SoftwareApplication');
  assert.ok(types.includes('FAQPage'), 'JSON-LD must include FAQPage');
});

console.log(`\n=== Result: ${passedTests}/${totalTests} tests passed ===`);
if (process.exitCode && process.exitCode !== 0) {
  process.exit(process.exitCode);
}
