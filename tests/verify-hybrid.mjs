// Called by verify-hybrid.py on local, checksum-pinned examples and test copies.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {auditInvoiceFile, datevExclusionReason, generateDatevExtf} from '../site/core.js';

const rows = [];
for (const [source, altered] of JSON.parse(fs.readFileSync(0,'utf8'))) {
  const load = name => auditInvoiceFile(path.basename(name), new Uint8Array(fs.readFileSync(name)));
  const original = await load(source);
  const changed = await load(altered);
  const amount = r => r.trojanCheck.comparisons.find(t => t.key === 'amount');
  assert.equal(amount(original)?.match, true, path.basename(source));
  assert.equal(amount(original).label, 'Zahlbetrag (BT-115)');
  assert.equal(original.trojanCheck.comparisons.find(c=>c.key==='invoiceId')?.match, true, path.basename(source));
  assert.equal(amount(changed)?.match, false, path.basename(source));
  assert.equal(amount(changed).label, 'Zahlbetrag (BT-115)');
  assert.equal(changed.trojanCheck.status,'DANGER');
  assert(changed.trojanCheck.alerts.some(a=>a.code==='TROJANER_AMOUNT_MISMATCH'));
  assert.ok(changed.validation.errors.some(e => e.code === 'BR-CO-16'));
  assert.equal(generateDatevExtf([changed],{includeUnsafe:true}).rowCount,0);
  assert.equal(datevExclusionReason(changed),'invalid');
  const eligible = !datevExclusionReason(original);
  assert.equal(generateDatevExtf([original]).rowCount>0,eligible);
  if (path.basename(source)==='EN16931_Rechnungskorrektur.pdf') {
    assert.equal(datevExclusionReason(original),'manual');
    assert.equal(original.invoice.monetary.duePayable,-8.79);
  }
  rows.push({eligible,values:[original.invoice.monetary.grandTotal,original.invoice.monetary.duePayable,
    changed.invoice.monetary.duePayable]});
}
console.log(JSON.stringify(rows));
