// Helper for verify-xrechnung.py. The inputs have already been pinned by SHA-256.
// Only the public KoSIT synthetic examples are used. No network or license.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {auditInvoiceFile, datevExclusionReason, generateDatevExtf, buildDatevBelegpaketZip} from '../site/core.js';

const dir = process.argv[2];
const result = [];
const batch = [];
for (const name of fs.readdirSync(dir).filter(n=>n.endsWith('.xml')).sort()) {
  const bytes = fs.readFileSync(path.join(dir,name));
  const audit = await auditInvoiceFile(name,bytes);
  const {invoice:inv,validation} = audit;
  const reason = datevExclusionReason(audit);
  const extf = generateDatevExtf([audit]);
  const codes = validation.errors.map(e=>e.code);
  assert.equal(!reason, extf.rowCount > 0);
  if (!reason) {
    // The pair of syntaxes are representations of the same cases.
    // Test the generated CSV and the original attachment independently per file.
    const pkg=buildDatevBelegpaketZip([audit],new Map([[name,bytes]]));
    assert.deepEqual(pkg.extf.entries,extf.entries);
    fs.writeFileSync(path.join(dir,name+'.zip'),pkg.zipBytes);
  } else {
    assert.equal(generateDatevExtf([audit],{includeUnsafe:true}).rowCount,0);
    assert.throws(()=>buildDatevBelegpaketZip([audit],new Map([[name,bytes]])),/exportfähig/);
  }
  batch.push(audit);
  result.push({name, syntax:inv.syntax, currency:inv.currency, kind:inv.typeCode,
    lines:inv.lines.length, totals:inv.monetary, reason, codes, rowCount:extf.rowCount});
}
const together = generateDatevExtf(batch);
assert.equal(together.rowCount,0);
process.stdout.write(JSON.stringify({result, duplicates:together.skippedDuplicateCount}));
