# BelegTresor

ZUGFeRD, Factur-X und XRechnung im Browser lesen, prüfen und für die Buchhaltung aufbereiten. Die Rechnungsdateien bleiben auf dem Gerät. Sie brauchen keine Installation und für die Vorschau kein Konto.

**[Drei Beispielrechnungen prüfen](https://belegtresor.com/?demo=1&utm_source=github_bt&utm_medium=readme)** · [Musterpaket herunterladen](site/samples/belegtresor-muster.zip) · [Quellcode der Prüfungen](site/core.js)

## Welche Belege landen im Export?

[Eigenen Stapel kostenlos prüfen](https://belegtresor.com/?utm_source=stapel_readme&utm_medium=referral&utm_campaign=stapel#dropzone). Öffnen Sie Ihre Belege, wählen Sie das Kalenderjahr und klicken Sie auf **Belegpaket prüfen**. Vor dem Kauf sehen Sie, wie viele Belege und Buchungszeilen in dieser Auswahl bleiben. Der Prüfbericht ist kostenlos. Eine Pro-Lizenz hebt keine Ausschlussgründe auf.

[Pro für 24 € zzgl. MwSt.](https://santorocapital.gumroad.com/l/belegtresor-pro) schaltet die CSV und das ZIP mit Originalbelegen und Zuordnung für zwölf Monate ab erster Aktivierung frei. Lassen Sie den Tab mit den Belegen offen. Prüfen Sie vor dem Import Konten und Einstellungen mit Ihrer Buchhaltung.

## Buchung vorhanden, Beleg fehlt?

[**Beleglink im Browser prüfen**](https://belegtresor.com/datev-beleglink-pruefen?utm_source=beleglink_readme&utm_medium=referral&utm_campaign=winter_2026_12) · [18 Sekunden mit zwei Musterfällen](https://belegtresor.com/assets/beleglink.mp4)

Wählen Sie **Fehlende ID**. In Zeile 3 verweist die Buchung auf eine ID, die im XML fehlt. Wechseln Sie zu **Passender Link**, um den Dateinamen der zugeordneten Rechnung zu sehen.

Mit eigenen Daten funktioniert der Vergleich für einen EXTF-700-Buchungsstapel in Version 13 und eine `document.xml` in Version 6.0. Nur bei einem ZIP lässt sich zusätzlich prüfen, ob der angegebene Name im Paket vorkommt. Der Vergleich prüft weder Beleginhalt noch Kontierung oder die Übernahme in DATEV.

## Was die Beispiele zeigen

1. Bei der ersten Rechnung stimmen der auslesbare PDF-Text und die geprüften XML-Angaben überein. Sie erscheint in der Buchungsvorschau.
2. Die zweite Datei zeigt unterschiedliche Beträge in PDF und XML. Vergleichen Sie die Werte im Detail. Dieser Beleg bleibt standardmäßig außerhalb des Exports.
3. Der dritten Rechnung fehlen Angaben. Außerdem stimmen Rechenwerte und IBAN-Prüfziffer nicht. Diese Rechnung wird vom Export ausgeschlossen.

Das ZIP enthält synthetische Daten, eine EXTF-700-CSV mit 125 Spalten, eine Zuordnungsdatei und den zugehörigen Musterbeleg. Öffnen Sie das Beispiel in einer Testumgebung. **Bitte keine Musterdaten buchen.**

## Warum weichen Brutto und Zahlbetrag voneinander ab?

[Rechnung mit Anzahlung öffnen](https://belegtresor.com/?demo=1&fall=anzahlung&utm_source=github_bt&utm_medium=readme) · [PDF mit eingebettetem XML](site/samples/04_rechnung_mit_anzahlung.pdf)

In diesem zusätzlichen Beispiel stehen **1.190,00 € brutto** im Buchungsvorschlag. Die Kundin hat bereits 200,00 € gezahlt. Die Rundung beträgt −0,02 €. Damit sind **989,98 € offen**. Die Beträge lassen sich im Beleg, im Prüfbericht und in der CSV-Vorschau vergleichen.

BelegTresor vergleicht den Zahlbetrag (BT-115) mit dem Zahlbetrag und die Bruttosumme (BT-112) mit der Bruttosumme. Weichen beide XML-Werte voneinander ab und ist im PDF-Text nur das Brutto lesbar, bleibt die Rechnung zur Prüfung außerhalb des Stapels. Auch mehrdeutige IBANs und widersprüchliche Rechnungsnummern brauchen eine manuelle Prüfung.

## XML-Anhang kostenlos speichern

Bei einem lesbaren ZUGFeRD-Beleg können Sie mit **XML speichern** den entpackten Anhang als eigene Datei sichern. Der ursprüngliche Inhalt bleibt erhalten. Bei mehreren möglichen Rechnungs-XMLs ist die Zuordnung unklar. In diesem Fall bleiben Einzel-Download und DATEV-Export für den Beleg gesperrt. [Anleitung mit Beispiel](https://belegtresor.com/zugferd-xml-aus-pdf-extrahieren?utm_source=github_bt&utm_medium=readme)

## Doppelte Buchungen im Stapel erkennen

[Dieselbe Rechnung als PDF und XML öffnen](https://belegtresor.com/?demo=1&fall=dublette&utm_source=github_bt&utm_medium=readme). Bei gleichem Verkäufernamen, Rechnungsdatum und gleicher Rechnungsnummer hält BelegTresor alle betroffenen Dateien zurück. Vergleichen Sie die Belege und entfernen Sie überzählige Kopien aus der Liste. Sind beide Dokumente eigenständig, prüfen Sie sie getrennt. Der Abgleich kennt nur den geöffneten Stapel.

Enthält der Stapel mehrere Kalenderjahre, wählen Sie das Jahr für jeden Export einzeln. Die Kopfzeile setzt ein Wirtschaftsjahr vom 1. Januar bis zum 31. Dezember voraus.

## Umfang und Grenzen

- Der PDF-Vergleich benötigt eine auslesbare Textebene und eingebettete XML-Daten. Er kann weder die Echtheit des Belegs noch die Identität des Zahlungsempfängers bestätigen.
- Die App prüft ausgewählte Pflichtfelder und Summen. Für eine vollständige XRechnungsprüfung gibt es den [KoSIT-Validator mit XRechnungskonfiguration](https://github.com/itplr-kosit/validator-configuration-xrechnung).
- Vorschläge gelten für Rechnungen (380) und Gutschriften (381) mit passenden positiven EUR-Beträgen der Kategorie S zu 7 oder 19 Prozent. Korrekturen (384), das Gutschriftverfahren (389), weitere Belegarten und erweiterte XRechnungsprofile müssen manuell beurteilt werden. Kontrollieren Sie Konten, Steuerzuordnung und Importkonfiguration.
- Das Muster wurde mit den [DATEV-Musterdaten](https://developer.datev.de/de/file-formats/details/datev-format/sample-data) und dem [XML-Schema](https://developer.datev.de/de/file-formats/details/datev-xml-interface-online/xsdminusfiles) abgeglichen. Der Import in ein konkretes DATEV-System steht als eigener Test aus.

[Kostenlose Vorschau und Pro-Export](site/pricing.md) · [Vorhandenen Kauf aktivieren](https://activate.belegtresor.com/activate?product=belegtresor-pro)

## Weitere kostenlose Werkzeuge

[BelegTresor öffnen](https://belegtresor.com/) · [IBAN und BIC](https://belegtresor.com/iban-pruefen-bic-rechner) · [USt-IdNr.](https://belegtresor.com/ust-id-format-pruefen) · [Skonto](https://belegtresor.com/skonto-rechner-buchhaltung) · [Leitweg-ID](https://belegtresor.com/xrechnung-leitweg-id-pruefen) · [Checkliste für 2027](https://belegtresor.com/erechnung-pflicht-2027-checkliste) · [Preise](https://belegtresor.com/pricing.md)

## Lokal prüfen

Die Tests benötigen Node.js 22.12 oder neuer und Python 3. Sie verwenden für die Signaturtests kurzlebige Testschlüssel. Nur das Verzeichnis `site` im Browser bereitstellen.

```sh
node tests/verify.mjs
python3 -m http.server 8080 --bind 127.0.0.1 --directory site
```

## Vergleich von PDF-Text und XML

Der Test verwendet 26 PDF-Beispiele aus dem [ZUGFeRD-Korpus](https://github.com/ZUGFeRD/corpus/tree/031269e9c4f15dc1ce79da7e4b3f7dd5d294f059/XML-Rechnung/FX) und ein [Factur-X-Beispiel von Akretion](https://github.com/akretion/factur-x/blob/d0c39409ec2d058ef461d1107791c5dce0f2e513/tests/fixtures/pdf/invoice_EN16931.pdf). Er benötigt Python ab 3.10 mit `pypdf` (getestet mit 7.3.1), Popplers `pdftotext` und Node.js. Mit `--fetch` lädt er fehlende Beispiele in einen separaten Ordner. Ohne diese Option arbeitet er offline. Die SHA-256-Prüfsummen stehen im Test.

```sh
python3 tests/verify-hybrid.py /tmp/belegtresor-beispiele --fetch
python3 tests/verify-hybrid.py /tmp/belegtresor-beispiele
```

Bei allen 27 Originalen stimmte der Zahlbetrag im PDF-Text mit dem XML überein. Zwölf ergaben Buchungsvorschläge. Für die Gegenprobe erhöht der Test in einer temporären Kopie nur den XML-Zahlbetrag um einen Cent und kontrolliert, dass der PDF-Text gleich bleibt. Die App erkannte die Differenz bei 27 von 27 Kopien und ließ alle aus dem Export. Die Ergebnisse beziehen sich auf diese Dateien. Der Textvergleich erfasst weder Bilder noch alle möglichen PDF-Layouts.

## Vergleich mit der KoSIT-Testsuite

Laden Sie das ZIP der [KoSIT-Testsuite vom 31. August 2026](https://github.com/itplr-kosit/xrechnung-testsuite/releases/tag/v2026-08-31) neben die Projektdateien. Der Test prüft die SHA-256-Prüfsumme und arbeitet in einem temporären Verzeichnis. Verwenden Sie die Originaldatei ohne Umbenennen oder Entpacken.

```sh
python3 tests/verify-xrechnung.py xrechnung-3.0.2-testsuite-2026-08-31.zip
```

Der Test liest neun Betragsfelder pro Beleg unabhängig mit Python und Dezimalzahlen aus. Bei den 86 Fällen stimmten alle 774 Feldwerte einschließlich fehlender Einträge überein. 44 einzeln exportierbare Dateien durchliefen zusätzlich einen Vergleich von Bruttosumme, CSV, Belegverweis und Originaldatei im ZIP. 41 erforderten eine manuelle Kontierung, eine fiel bei BR-CO-16 auf. Mit beiden XML-Darstellungen im selben Stapel hielt die Dublettenprüfung alle 44 zurück.

Optional lässt sich lokal mit Java, [KoSIT-Validator 1.6.3](https://github.com/itplr-kosit/validator/releases/tag/v1.6.3) und [XRechnung-Konfiguration vom 31. August 2026](https://github.com/itplr-kosit/validator-configuration-xrechnung/releases/tag/v2026-08-31) gegenprüfen.

```sh
python3 tests/verify-xrechnung.py xrechnung-3.0.2-testsuite-2026-08-31.zip \
  --validator validator-1.6.3-standalone.jar \
  --config xrechnung-3.0.2-validator-configuration-2026-08-31.zip
```

Vier Referenzberichte enthielten Fehlerhinweise. Einmal betraf dies BR-CO-16. Bei den übrigen drei ging es um Codelisten außerhalb des Prüfumfangs der App. Alle vier blieben außerhalb des automatischen Stapels. Diese Stichprobe belegt weder die vollständige EN-16931-Konformität noch einen Import in ein konkretes DATEV-System.

[Lokale Demo](http://127.0.0.1:8080/?demo=1) · [Impressum und Datenschutz](https://belegtresor.com/impressum)

Copyright (c) 2026 BelegTresor Contributors. [MIT-Lizenz](LICENSE).
