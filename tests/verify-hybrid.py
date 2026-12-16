"""Local public-fixture test. Requires Python 3, pypdf (tested with 7.3.1), Poppler pdftotext and Node 22+.
Pass --fetch explicitly to obtain the 27 pinned examples from the two projects.
Neither the source PDFs nor the temporary copies used for negative tests ship with the app.
"""
from pathlib import Path
from decimal import Decimal
from tempfile import TemporaryDirectory
from xml.etree import ElementTree as ET
import argparse
import hashlib
import json
import re
import subprocess
import urllib.parse
import urllib.request

from pypdf import PdfReader, PdfWriter

CORPUS = 'https://raw.githubusercontent.com/ZUGFeRD/corpus/031269e9c4f15dc1ce79da7e4b3f7dd5d294f059/XML-Rechnung/FX/'
AKRETION = 'https://raw.githubusercontent.com/akretion/factur-x/d0c39409ec2d058ef461d1107791c5dce0f2e513/tests/fixtures/pdf/'
# Filename -> SHA-256. Limit reads to these specific examples.
EXAMPLES = {
    "EN16931_1_Teilrechnung.pdf": "2860b42bc34b589328414d6c60564b5761b1cad6bb3269e0a34ca9bdc61f3821",
    "EN16931_2_Teilrechnung.pdf": "a3e4f0a6d2f08a79e2cc089884154211395abe58e8cb727b68e10ecd98cedb3f",
    "EN16931_AbweichenderZahlungsempf.pdf": "3ae7399e78fef5104874adaacd6bf3eb3331c804457127390e8474309164aee7",
    "EN16931_Betriebskostenabrechnung.pdf": "172abe29f3caad5bb2c51650dff823c858b7879b4d17e4a3afb5cb8e989b1fd8",
    "EN16931_Einfach.pdf": "a472032f5252ecf4d448905a2f06b33b6ea7a04218761606d0c6b28c293952ac",
    "EN16931_Einfach_DueDate.pdf": "439bdadafa48810a084317e955979060b9ead0658c66df9157bd3d9de2ecbde1",
    "EN16931_Einfach_negativePaymentDue.pdf": "0520a1ee26879def9cd7409ca9faa505616012630eb46c472f7dcea2a05cdec5",
    "EN16931_Elektron.pdf": "42bc65297ba88689bd3facb383641579b9b36a697b828deb03f984263fe2a3d0",
    "EN16931_ElektronischeAdresse.pdf": "beb33bb9148f5a7de0f8d97a4a731afa2b64fb9f9663bfd942d1a4e90919c7cf",
    "EN16931_Gutschrift.pdf": "e08975697d1ea06be5c96765bf5e610cc5aeb1abc3509c518399ca988d7a5999",
    "EN16931_Haftpflichtversicherung_Versicherungssteuer.pdf": "2031b29225261af8de73427baef8131eefe9d63cd69da527ca2714b3c43c87c3",
    "EN16931_Innergemeinschaftliche_Lieferungen.pdf": "179e53af5569e919730ee03761af94f7c47f1b66ab2a4ecadcb68257997a6dd9",
    "EN16931_Kraftfahrversicherung_Bruttopreise.pdf": "a81e682a3ac3fd6ea2553edef7faaddfd9dfc4de49c03bf1be8f7681342db014",
    "EN16931_Miete.pdf": "11537486d08e57c64473382cacb6cd2d4ea387320d93967764bcb4cf05c9422a",
    "EN16931_OEPNV.pdf": "81edf24c6a6dc44eec6bae9a11d350abce51e3c5c26da797751881a91fe0dde0",
    "EN16931_Physiotherapeut.pdf": "bb26ec70072aa4f6b2ee2efa3ce6e3a35532ec3936a7b99d28b0356759df747f",
    "EN16931_Rabatte.pdf": "cb71ee7de391c4cecd01a799da0ecb3bac74450e627cfecb8127e933fb87edee",
    "EN16931_RechnungsUebertragung.pdf": "a27aafe6a40a7fc062877a078d220bf78baa5f87c11f03b4d11bb6e6d33835f1",
    "EN16931_Rechnungskorrektur.pdf": "dfc9aad8d1852375a7c6f766d41f3d86ae6b1f743a6a7f7107bdd9a69281b8d5",
    "EN16931_Reisekostenabrechnung.pdf": "e767f4be926511e9eea2f29c1029b4b649851030b5cff9f67ca0fd07553192ca",
    "EN16931_SEPA_Prenotification.pdf": "16ec06ca1e0a60be4c63e70854a34e72f64c8b3da448720f1795ce2854ebef3d",
    "EN16931_Sachversicherung_berechneter_Steuersatz.pdf": "4f7858e200edd5764f5eb98e21c404e20f7e93badc0d490cd10d297a2510bc01",
    "XRECHNUNG_Betriebskostenabrechnung.pdf": "899ddecaaeb2eca0dd8de5f2ec4a2d38748713a8c5d4424a22756700fb16df5d",
    "XRECHNUNG_Einfach.pdf": "3fedc66a282b885c2f15086ae08166fd6fc39cb248f1ec11ba1dd844c25dfe4b",
    "XRECHNUNG_Elektron.pdf": "9e831d638d5104b865988141517012a406d5939e0795efd8d476ba4e7dc778f8",
    "XRECHNUNG_Reisekostenabrechnung.pdf": "a9852d1627466220f91c05159f9b6f4986d4242a6586031c44dd182a530bd2c6",
    "invoice_EN16931.pdf": "e340194b514ed7d01dfc7dca60ddc81bbee718756e29830dda227d65fe6de7f0"
}


def obtain(directory, name, sha256, fetch):
    source = directory / name
    if not source.exists() and fetch:
        base = AKRETION if name == 'invoice_EN16931.pdf' else CORPUS
        url = base + urllib.parse.quote(name)
        with urllib.request.urlopen(url, timeout=30) as reply:
            assert reply.geturl() == url and reply.status == 200
            data = reply.read(3000001)
        assert hashlib.sha256(data).hexdigest() == sha256
        with source.open('xb') as f:
            f.write(data)
    if source.is_symlink() or hashlib.sha256(source.read_bytes()).hexdigest() != sha256:
        raise ValueError(f'Unexpected file {name}')
    return source


def text(file):
    return subprocess.check_output(['pdftotext', '-layout', '-enc', 'UTF-8', str(file), '-'],
                                   timeout=15, stderr=subprocess.PIPE).decode('utf-8')


def original_values(data):
    xml = ET.fromstring(data)
    totals = xml.findall('.//{*}SpecifiedTradeSettlementHeaderMonetarySummation')
    assert len(totals) == 1
    def read(field):
        nodes = totals[0].findall('{*}'+field)
        assert len(nodes) == 1
        return Decimal(nodes[0].text.strip())
    return read('GrandTotalAmount'), read('DuePayableAmount')


def changed_copy(source, destination):
    # Rebuild a test copy changing just the due amount in the XML. The PDF
    # page text must be unchanged. These are deliberately inconsistent files.
    writer = PdfWriter(clone_from=str(source))
    files = [a for a in writer.attachment_list if a.name.lower().endswith('.xml')]
    assert len(files) == 1
    mapping = files[0].pdf_object['/EF']
    stream = mapping['/F']
    assert mapping['/UF'] == stream
    data = stream.get_data()
    gross, due = original_values(data)
    modified = due + Decimal('0.01')
    updated, count = re.subn(rb'(<(?:\w+:)?DuePayableAmount\b[^>]*>)[^<]+(<)',
                              lambda m: m[1]+format(modified, '.2f').encode('ascii')+m[2], data)
    assert count == 1 and original_values(updated) == (gross, modified)
    stream.set_data(updated)
    writer.write(str(destination))
    return gross, due, modified


def ensure_equal(one, two):
    assert Decimal(str(one)) == Decimal(str(two)), (one, two)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('--fetch', action='store_true')
    args = parser.parse_args()
    args.directory.mkdir(exist_ok=True, parents=True)
    assert len(EXAMPLES) == 27
    if not __debug__:
        raise RuntimeError('Assertions must be enabled.')
    with TemporaryDirectory() as work:
        cases = []
        values = []
        for i, (name, sha) in enumerate(EXAMPLES.items()):
            source = obtain(args.directory, name, sha, args.fetch)
            change = Path(work)/f'altered-{i}.pdf'
            gross, due, modified = changed_copy(source, change)
            content = text(source)
            assert text(change) == content
            amounts = re.findall(r'(?:Zahlbetrag|NET A PAYER)\s+(-?[\d.]+,\d\d)\b', content)
            assert len(amounts) == 1, name
            ensure_equal(due, amounts[0].replace('.', '').replace(',', '.'))
            if name != 'invoice_EN16931.pdf':
                amounts = re.findall(r'Bruttosumme\s+(-?[\d.]+,\d\d)\b', content)
                assert len(amounts) == 1, name
                ensure_equal(gross, amounts[0].replace('.', '').replace(',', '.'))
            cases.append([str(source.resolve()), str(change)])
            values.append([gross, due, modified])
        out = subprocess.check_output(['node', str(Path(__file__).with_suffix('.mjs'))],
                                      input=json.dumps(cases).encode(),timeout=60)
        rows = json.loads(out)
        assert len(rows) == len(values)
        for amounts, row in zip(values, rows):
            for expected, actual in zip(amounts, row['values'], strict=True):
                ensure_equal(expected, actual)
        print(f"PASS {len(rows)} PDFs with the expected due amount and {len(rows)} modified XML totals detected.")
        print(f"{sum(r['eligible'] for r in rows)} initial export candidates. No modified file was included in a batch.")


if __name__ == '__main__':
    main()
