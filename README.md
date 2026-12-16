# BelegTresor

ZUGFeRD, Factur-X und XRechnung im Browser lesen, prüfen und für die Buchhaltung aufbereiten. Die Rechnungsdateien bleiben auf dem Gerät. Sie brauchen keine Installation und für die Vorschau kein Konto.

**[Drei Beispielrechnungen prüfen](https://belegtresor.com/?demo=1&utm_source=github_bt&utm_medium=readme)** · [Musterpaket herunterladen](site/samples/belegtresor-muster.zip) · [Quellcode der Prüfungen](site/core.js)

## Was die Beispiele zeigen

1. Bei der ersten Rechnung stimmen der auslesbare PDF-Text und die geprüften XML-Angaben überein. Sie erscheint in der Buchungsvorschau.
2. Die zweite Datei zeigt unterschiedliche Beträge in PDF und XML. Vergleichen Sie die Werte im Detail. Dieser Beleg bleibt standardmäßig außerhalb des Exports.
3. Der dritten Rechnung fehlen Angaben. Außerdem stimmen Rechenwerte und IBAN-Prüfziffer nicht. Diese Rechnung wird vom Export ausgeschlossen.

Das ZIP enthält synthetische Daten, eine EXTF-700-CSV mit 125 Spalten, eine Zuordnungsdatei und den zugehörigen Musterbeleg. Öffnen Sie das Beispiel in einer Testumgebung. **Bitte keine Musterdaten buchen.**

## XML-Anhang kostenlos speichern

Bei einem lesbaren ZUGFeRD-Beleg können Sie mit **XML speichern** den entpackten Anhang als eigene Datei sichern. Der ursprüngliche Inhalt bleibt erhalten. Bei mehreren möglichen Rechnungs-XMLs ist die Zuordnung unklar. In diesem Fall bleiben Einzel-Download und DATEV-Export für den Beleg gesperrt. [Anleitung mit Beispiel](https://belegtresor.com/zugferd-xml-aus-pdf-extrahieren?utm_source=github_bt&utm_medium=readme)

## Umfang und Grenzen

- Der PDF-Vergleich benötigt eine auslesbare Textebene und eingebettete XML-Daten. Er kann weder die Echtheit des Belegs noch die Identität des Zahlungsempfängers bestätigen.
- Die App prüft ausgewählte Pflichtfelder und Summen. Für eine vollständige XRechnungsprüfung gibt es den [KoSIT-Validator mit XRechnungskonfiguration](https://github.com/itplr-kosit/validator-configuration-xrechnung).
- Die automatische Kontierung unterstützt positive EUR-Beträge der Kategorie S mit 7 oder 19 Prozent. Kontrollieren Sie Konten, Steuerzuordnung und Importkonfiguration.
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

[Lokale Demo](http://127.0.0.1:8080/?demo=1) · [Impressum und Datenschutz](https://belegtresor.com/impressum)

Copyright (c) 2026 BelegTresor Contributors. [MIT-Lizenz](LICENSE).
