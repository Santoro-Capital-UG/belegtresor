"""Independent, local regression check. Only accepts the pinned KoSIT test suite.
python3 tests/verify-xrechnung.py xrechnung-3.0.2-testsuite-2026-08-31.zip
Optional --validator and --config run the upstream reference tool separately.
"""
import argparse
from collections import Counter
import csv
from decimal import Decimal
from hashlib import sha256
import io
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from xml.etree import ElementTree as ET
from zipfile import ZipFile

SUITE = '1e81ef7563e0fa04c0e0b0631318a7e0843a3c0beb57d83ef95ac0c4a095e3d7'
VALIDATOR = '799e64befca97d4080e03608c80b85dd5a5ecc5f4ae4f35d1116ec2855b9a7c9'
CONFIG = '2530cd107c414511c5d0462ec10f886910395abfca820db82e83d70bf01221a8'
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('suite',type=Path)
parser.add_argument('--validator',type=Path)
parser.add_argument('--config',type=Path)
args=parser.parse_args()
if not __debug__:
    raise RuntimeError('Assertions must be enabled')
if bool(args.validator)!=bool(args.config):
    parser.error('Supply both --validator and --config or neither')

def pinned(file, expected):
    data=file.read_bytes()
    if sha256(data).hexdigest()!=expected:
        raise ValueError(f'Unexpected SHA-256 for {file.name}')
    return data

def field(node,name,default=None):
    value=node.findtext('{*}'+name)
    return Decimal(value.strip()) if value is not None else default

def compare_xml(row, root):
    cii=root.tag.endswith('}CrossIndustryInvoice')
    assert row['syntax']==('CII' if cii else 'UBL')
    if cii:
        txn=root.find('{*}SupplyChainTradeTransaction')
        header=txn.find('{*}ApplicableHeaderTradeSettlement')
        money=header.find('{*}SpecifiedTradeSettlementHeaderMonetarySummation')
        curr=header.findtext('{*}InvoiceCurrencyCode')
        kind=root.findtext('{*}ExchangedDocument/{*}TypeCode')
        lines=txn.findall('{*}IncludedSupplyChainTradeLineItem')
        taxes=money.findall('{*}TaxTotalAmount')
    else:
        money=root.find('{*}LegalMonetaryTotal')
        curr=root.findtext('{*}DocumentCurrencyCode')
        kind=root.findtext('{*}InvoiceTypeCode') or root.findtext('{*}CreditNoteTypeCode')
        lines=root.findall('{*}InvoiceLine')+root.findall('{*}CreditNoteLine')
        taxes=root.findall('{*}TaxTotal/{*}TaxAmount')
    assert row['currency']==curr and row['kind']==kind and row['lines']==len(lines)
    amounts=[Decimal(t.text) for t in taxes if t.attrib.get('currencyID')==curr]
    assert len(amounts)<=1
    expected={
        'lineTotal':field(money,'LineTotalAmount' if cii else 'LineExtensionAmount'),
        'allowanceTotal':field(money,'AllowanceTotalAmount',0),
        'chargeTotal':field(money,'ChargeTotalAmount',0),
        'taxBasisTotal':field(money,'TaxBasisTotalAmount' if cii else 'TaxExclusiveAmount'),
        'taxTotal':amounts[0] if amounts else None,
        'grandTotal':field(money,'GrandTotalAmount' if cii else 'TaxInclusiveAmount'),
        'prepaidAmount':field(money,'TotalPrepaidAmount' if cii else 'PrepaidAmount',0),
        'roundingAmount':field(money,'RoundingAmount' if cii else 'PayableRoundingAmount',0),
        'duePayable':field(money,'DuePayableAmount' if cii else 'PayableAmount'),
    }
    assert row['totals']==expected, (row['name'],[k for k in expected if row['totals'].get(k)!=expected[k]])
    if row['codes']:
        assert row['codes']==['BR-CO-16'] and expected['duePayable']!=expected['grandTotal']-expected['prepaidAmount']+expected['roundingAmount']
    else:
        assert expected['duePayable']==expected['grandTotal']-expected['prepaidAmount']+expected['roundingAmount']
    return expected['grandTotal']

def package(file, count, gross):
    with ZipFile(str(file)+'.zip') as pkg:
        assert pkg.testzip() is None
        docs=ET.fromstring(pkg.read('document.xml')).findall('.//{*}document')
        assert len(docs)==1
        attachment=docs[0].find('{*}extension').get('name')
        assert set(pkg.namelist())=={attachment,'document.xml','EXTF_Buchungsstapel.csv'}
        assert pkg.read(attachment)==file.read_bytes()
        rows=list(csv.reader(io.StringIO(pkg.read('EXTF_Buchungsstapel.csv').decode('cp1252')),delimiter=';',strict=True))
        assert len(rows[0])==31 and len(rows)==2+count and count>0
        assert all(len(line)==125 for line in rows[1:])
        assert all(line[19]=='BEDI "'+docs[0].get('guid')+'"' for line in rows[2:])
        assert all(line[1]=='S' and line[2]=='EUR' for line in rows[2:])
        assert sum(Decimal(line[0].replace(',','.')) for line in rows[2:])==gross

def reference(temp, docs):
    # No shell interpolation. Only the exact digests of the published releases above.
    jar=temp/'validator.jar'
    jar.write_bytes(pinned(args.validator,VALIDATOR))
    repo=temp/'repo'
    output=temp/'reports'
    output.mkdir()
    with ZipFile(io.BytesIO(pinned(args.config,CONFIG))) as z:
        z.extractall(repo)
    subprocess.run(['java','-Xmx1g','-jar',str(jar),'-s',str(repo/'scenarios.xml'),'-r',str(repo),'-o',str(output),*map(str,docs)],
                   cwd=temp,check=True,stdout=subprocess.DEVNULL)
    result={}
    for doc in docs:
        report=ET.parse(output/(doc.stem+'-report.xml')).getroot()
        namespace=report.tag.split('}')[0]+'}'
        errors={n.get('code') for n in report.iter(namespace+'message') if n.get('level') in {'error','fatal'}}
        result[doc.name]=(report.get('valid')=='true',errors)
    return result

with TemporaryDirectory() as td:
    temp=Path(td)
    docs={}
    with ZipFile(io.BytesIO(pinned(args.suite,SUITE))) as suite:
        for path in suite.namelist():
            if not path.endswith('.xml'):
                continue
            name=path.split('/')[1]+'_'+Path(path).name
            assert name not in docs
            docs[name]=temp/name
            docs[name].write_bytes(suite.read(path))
    assert len(docs)==86
    r=json.loads(subprocess.check_output(['node',str(Path(__file__).with_suffix('.mjs')),str(temp)]),parse_float=Decimal)
    assert len(r['result'])==86 and {v['name'] for v in r['result']}==set(docs)
    checks=reference(temp,docs.values()) if args.validator else {}
    counts=Counter()
    for row in r['result']:
        f=docs[row['name']]
        gross=compare_xml(row,ET.parse(f).getroot())
        bucket=row['reason'] or 'candidate'
        counts[bucket]+=1
        if checks:
            valid,errors=checks[f.name]
            assert set(row['codes'])==errors.intersection({'BR-CO-16'})
            assert bucket!='candidate' or not errors
        if bucket=='candidate':
            assert f.name.startswith('standard_') and row['kind']=='380'
            package(f,row['rowCount'],gross)
        else:
            assert not Path(str(f)+'.zip').exists()
    assert counts=={'candidate':44,'manual':41,'invalid':1} and r['duplicates']==44
    print('PASS 86 XML, 774 monetary fields, 44 individually checked EXTF files and ZIPs, 41 manual, 1 BR-CO-16.')
    print('PASS 44 eligible files held when both representations of each invoice were loaded together.')
    if checks:
        print('KoSIT reference',len(checks),'valid=true',sum(v for v,e in checks.values()),'with error messages',sum(bool(e) for v,e in checks.values()))
