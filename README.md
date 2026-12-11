# BelegTresor 🛡️

> **100 % lokaler Zero-Upload E-Rechnungs-Auditor, ZUGFeRD-Trojaner-Detektor & DATEV EXTF 700 Konverter im Browser.**
> Keine Server-Uploads. Keine Cloud-Abhängigkeit. Geprüft per Content-Security-Policy: `connect-src 'none'`.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Zero-Upload CSP](https://img.shields.io/badge/CSP-connect--src_%27none%27-success.svg)](#datenschutz--sicherheit)
[![DATEV EXTF](https://img.shields.io/badge/DATEV-EXTF_700_v13-orange.svg)](#datev-export-format-700)
[![EN-16931 & KoSIT](https://img.shields.io/badge/Standards-EN--16931_%7C_KoSIT_BR--DE-informational.svg)](#en-16931--kosit-br-de--br-co-validator)

---

## ⚡ Schnellstart & Live-Demo

* **Offizielle Live-App (läuft direkt im Browser, 0 Bytes Upload):** **[https://belegtresor.com/](https://belegtresor.com/)** (0 Bytes Upload — verifizierbar im DevTools Network Tab).
* **Lokal ausführen (ohne Build-Step):**
  ```bash
  git clone https://github.com/Santoro-Capital-UG/belegtresor.git
  cd belegtresor/site
  python3 -m http.server 8080
  # Im Browser öffnen: http://localhost:8080
  ```
* **Automatische Test-Suite ausführen:**
  ```bash
  node tests/verify.mjs
  ```

---


### Kostenlose Kanzlei-Mini-Tools (100 % lokal im Browser)

* **Live-Demo (3 Beispielbelege inkl. PDF-vs.-XML-Manipulation):** https://belegtresor.com/?demo=1
* **IBAN & BIC prüfen (ISO 7064 Mod 97-10):** https://belegtresor.com/iban-pruefen-bic-rechner
* **USt-IdNr. prüfen (DE Mod 11,10 + EU-27):** https://belegtresor.com/ust-id-format-pruefen
* **Skonto-Rechner (§ 17 UStG) & XRechnung `#SKONTO#` Generator:** https://belegtresor.com/skonto-rechner-buchhaltung
* **Leitweg-ID Prüfer (BR-DE-15):** https://belegtresor.com/xrechnung-leitweg-id-pruefen
* **E-Rechnungspflicht 2027 Checkliste:** https://belegtresor.com/erechnung-pflicht-2027-checkliste
* **Preise & Lizenz (maschinenlesbar):** https://belegtresor.com/pricing.md

---

## 🔍 Das Problem: Die unsichtbare E-Rechnungsfalle ab 2025

Seit dem 1. Januar 2025 gilt in Deutschland die gesetzliche E-Rechnungspflicht für den B2B-Geschäftsverkehr. Viele Unternehmen, Steuerkanzleien und Buchhaltungsabteilungen stehen vor zwei akuten Risiken:

1. **Der ZUGFeRD-Trojaner (Diskrepanz zwischen PDF-Sichtteil und XML):**
   Hybride E-Rechnungen (ZUGFeRD / Factur-X) bestehen aus einem PDF-Dokument mit eingebettetem XML (`factur-x.xml` oder `zugferd-invoice.xml`). Nach den Grundsätzen zur ordnungsmäßigen Führung und Aufbewahrung von Büchern (GoBD) ist **ausschließlich der strukturierte XML-Datensatz steuerlich verbindlich**.
   Wird eine Rechnung manipuliert (z. B. durch Man-in-the-Middle oder bösartige Vorlagen), zeigt das PDF eine vertraute IBAN und einen Betrag von `1.190,00 €`, während das XML unbemerkt eine Betrüger-IBAN und `4.760,00 €` enthält. Menschliche Prüfer sehen das PDF — die Buchhaltungssoftware importiert das XML.

2. **Datenschutzrisiko bei Cloud-Konvertern:**
   Viele kostenlose Online-Tools laden vertrauliche Geschäftsdaten, Kunden-IBANs und Preiskalkulationen auf fremde Server hoch, um sie zu parsen.

---

## 🛡️ Die Lösung: BelegTresor

BelegTresor ist eine vollständig im Browser ausgeführte, deterministische Sicherheits- und Konvertierungslösung ohne serverseitige Verarbeitung.

### 1. ZUGFeRD-Trojaner-Detektor (PDF-Sichtteil vs. XML)
* Echte binäre PDF/A-3-Stream-Extraktion mit nativer `FlateDecode`-Dekomprimierung über die Browser-API `DecompressionStream('deflate')`.
* Dekodiert sichtbare Text-Operatoren (`Tj`, `TJ`, WinAnsi-Oktal-Escapes inkl. Euro-Zeichen `€` und deutschen Umlauten) direkt aus dem Seiten-Content-Stream.
* Automatischer Live-Abgleich zwischen sichtbaren Textwerten und dem verbindlichen XML:
  * **Bruttobetrag** (PDF-Sichtteil vs. `GrandTotalAmount` / `TaxInclusiveAmount`)
  * **IBAN** (PDF-Sichtteil vs. `PayeeFinancialAccount` / `IBANID`)
  * **Rechnungsnummer** & **USt-IdNr.**
* Bei Abweichung schlägt BelegTresor sofort **roten Alarm** und sperrt den DATEV-Export standardmäßig, um Fehlüberweisungen zu verhindern.

### 2. EN-16931 & KoSIT BR-DE / BR-CO Validator
Prüft E-Rechnungen nach den offiziellen europäischen und nationalen Schematron-Regeln mit verständlichen deutschen Fehlerbeschreibungen und konkreten Korrekturhinweisen:

| Regel | Beschreibung | Automatische Prüfung in BelegTresor |
| :--- | :--- | :--- |
| **BR-DE-15** | Leitweg-ID (BuyerReference) bei Behörden | Validiert Format `XXXXX...-XXXXX-XX` |
| **IBAN-MOD97** | IBAN-Prüfziffer nach ISO 7064 | Modulo-97-Prüfung inkl. Berechnung der Soll-Prüfziffer |
| **BR-CO-10** | Zeilensumme | Prüft `Menge × Einzelpreis = Zeilennettobetrag` |
| **BR-CO-13** | Steuerbasisbetrag | Summe der Zeilenbeträge je Steuersatz |
| **BR-CO-14** | MwSt-Kategoriebetrag | `Steuerbasis × Steuersatz = Steuerbetrag` (kaufmännische Rundung) |
| **BR-CO-15** | Rechnungs-Gesamtbetrag | `Steuerbasis + Steuergesamtbetrag = Steuerinklusive Summe` |
| **BR-02..07** | Pflichtfelder | Rechnungsdatum, Währung, Verkäufer- und Käuferangaben |

Unterstützt werden sowohl **CII (Cross Industry Invoice / Factur-X / ZUGFeRD)** als auch **UBL 2.1 (Universal Business Language / XRechnung)**.

### 3. DATEV EXTF Format 700 (Version 13) & Belegpaket-Export
* **DATEV EXTF Buchungsstapel (CSV):**
  * Exakt 31 Metadaten-Felder in Zeile 1 (`"EXTF";700;21;...;"13";...`)
  * Exakt 116 Spalten nach DATEV-Formatspezifikation in Zeile 2 und den Datenzeilen
  * Deutsche Formatierung (Semikolon-Trennzeichen, Komma als Dezimaltrenner, keine Tausendertrennpunkte, Datumsformat `TTMM`)
  * Automatische Kontenfindung für **SKR03** und **SKR04** (Wareneingang, Fremdleistungen, Automatikkonten)
  * Automatische Steuer- und Buchungsschlüssel (BU `9` für 19 % Vorsteuer, BU `8` für 7 % Vorsteuer, BU `40` für innergemeinschaftlichen Erwerb)
  * Split-Buchungen bei gemischten Steuersätzen auf einer Rechnung
  * Windows-1252 (CP1252) Export für nahtlosen DATEV-Rechnungswesen-Import
* **DATEV Belegpaket (ZIP v6):**
  * Generiert ein vollständiges `DATEV_Belegpaket.zip` inklusive `document.xml` nach Schema `http://xml.datev.de/bedi/tps/document/v06.0`
  * Eindeutige Beleg-GUIDs mit Verknüpfung zu den Original-Dateien (PDF/XML) und Querverweis in Spalte 20 (`Beleglink`) des EXTF-Stapels
  * Zero-Dependency ZIP-Builder mit normgerechten CRC-32-Prüfsummen

---

## 🔒 Datenschutz & Sicherheit

BelegTresor setzt auf maximale Sicherheit durch Browser-Sandbox-Isolation:

```html
<meta http-equiv="Content-Security-Policy" 
      content="default-src 'self' 'unsafe-inline' blob: data:; connect-src 'none';">
```

* **`connect-src 'none'`:** Dem Browser ist es technisch unmöglich, `fetch()`, `XMLHttpRequest`, `WebSocket` oder `EventSource` aufzurufen. Es fließen **0 Bytes** über das Netzwerk.
* **Keine externen CDNs:** Sämtliche Stylesheets, Logiken und Testdaten sind vollständig lokal gebündelt.
* **100 % Offline-fähig:** Funktioniert auch ohne bestehende Internetverbindung.

---

## 💻 Projektstruktur

```text
belegtresor/
├── .github/
│   └── workflows/
│       └── pages.yml        # GitHub Actions Static Deploy für GitHub Pages
├── site/
│   ├── index.html           # Barrierefreie UI (helles/dunkles Design, Drag-and-Drop)
│   ├── styles.css           # Responsives Designsystem (CSS Custom Properties)
│   ├── core.js              # Deterministischer Zero-Dependency Parser & Generator
│   ├── app.js               # UI-Controller, Event-Handling & Gumroad-Anbindung
│   ├── samples_bundle.js    # Offline-gebündelte synthetische Beispieldateien
│   ├── zugferd-trojaner-pruefen.html       # SEO-Leitfaden: ZUGFeRD-Trojaner erkennen
│   ├── xrechnung-fehler-br-de-15-br-co-15.html # SEO-Guide: KoSIT BR-DE-15 & BR-CO-15
│   ├── xrechnung-datev-extf-700.html       # SEO-Anleitung: DATEV EXTF 700 & Belegpaket
│   ├── impressum.html       # Rechtliche Angaben Santoro Capital UG (haftungsbeschränkt)
│   ├── sitemap.xml          # XML-Sitemap für Suchmaschinen
│   ├── robots.txt           # Robots-Konfiguration
│   └── samples/             # 3 synthetische Testrechnungen
│       ├── 01_gueltige_zugferd_rechnung.pdf
│       ├── 02_zugferd_trojaner_manipuliert.pdf
│       └── 03_fehlerhafte_xrechnung_br_de.xml
├── tests/
│   └── verify.mjs           # E2E-Testsuite (PDF-Parser, Trojaner, DATEV, ZIP, Lizenz)
├── .gitignore
├── LICENSE                  # MIT Lizenz
└── README.md
```

---

## 🧪 Testen & Verifikation

Die Test-Suite prüft die Engine deterministisch und ohne externe Abhängigkeiten:

```bash
node tests/verify.mjs
```

Getestete Szenarien:
1. **Valide ZUGFeRD-Rechnung (PDF/A-3):** Erfolgreiche Dekomprimierung des `FlateDecode`-XML-Streams, Erkennung von WinAnsi-Umlauten und Euro-Symbol im PDF-Sichtteil.
2. **Manipulierter ZUGFeRD-Trojaner:** Roter Alarm bei Diskrepanz zwischen sichtbarer PDF-IBAN / Betrag und steuerlichem XML.
3. **Fehlerhafte XRechnung 3.0:** Zuverlässige Erkennung von `BR-DE-15` (Leitweg-ID), `IBAN-MOD97`, `BR-CO-14` und `BR-CO-15` (MwSt-Berechnung).
4. **UBL 2.1 Mischsteuersatz:** Korrekte Erzeugung von Split-Buchungszeilen mit SKR04-Konten und BU-Schlüsseln `9` und `8`.
5. **DATEV EXTF 700 Spezifikation:** Exakt 31 Header-Felder, 116 Spalten, Trojaner-Blockade.
6. **DATEV Belegpaket ZIP:** Syntaktische Integritätsprüfung gegen die Python-Referenzimplementierung `zipfile.ZipFile.testzip()`.
7. **Offline WebCrypto Ed25519:** Verifikation von Lizenzsignaturen und Erkennung manipulierter Payloads, Signaturen und nicht-kanonischem Base64URL-Padding.
8. **CSP- & Offline-Integrität:** Nachweis der strikten `connect-src 'none'` Policy und Zero-CDN-Vollständigkeit.
9. **Gumroad Checkout-Anbindung:** Prüfung der Gumroad-Checkout-URL und Anbieter-Hinweise (Santoro Capital UG).
10. **SEO-Unterseiten & Impressum:** Vollständigkeitsprüfung aller Ratgeber-Unterseiten und Impressum auf CSP-Sicherheit, Zero-CDN und interne Links.
11. **Sitemap & Robots:** Validierung von `sitemap.xml` und `robots.txt` auf Basis-URL `https://belegtresor.com/`.

---

## 💎 Editionen & Lizenzierung

* **Community Edition (Open Source, MIT):**
  * Kostenlos für immer
  * Einzelrechnungs-Prüfung (PDF & XML)
  * ZUGFeRD-Trojaner-Detektion
  * Vollständiger EN-16931 & KoSIT BR-DE Debugger mit Korrekturhinweisen
  * 3-Zeilen DATEV EXTF Vorschau

* **Pro Edition (Batch-Verarbeitung für Kanzleien & Unternehmen — 24 € / Jahr via Gumroad):**
  * Unbegrenzte Monats-Stapelverarbeitung (100+ Belege per Drag & Drop in Sekunden)
  * Kompletter DATEV `EXTF_Buchungsstapel.csv` Download (Format 700 v13)
  * Vollständiges `DATEV_Belegpaket.zip` inklusive `document.xml` v6 für DATEV Unternehmen online
  * 100 % offline verifiziert über WebCrypto Ed25519 (kein Lizenzserver erforderlich)
  * Abrechnung sicher über Merchant of Record: [BelegTresor Pro auf Gumroad kaufen](https://santorocapital.gumroad.com/l/belegtresor-pro)
  * **2-Schritt-Offline-Aktivierung:**
    1. Gumroad-Lizenzschlüssel (`XXXX-XXXX-XXXX-XXXX`) aus der Kaufbestätigung einmalig im [BelegTresor Aktivierungsportal](https://colony-gumroad-hub.andreas-santoro.workers.dev/activate?product=belegtresor-pro) in einen kryptografisch signierten Offline-`BTPRO-...`-Schlüssel umwandeln.
    2. Erzeugten `BTPRO-...`-Schlüssel in der Web-App einfügen und dauerhaft offline freischalten. BelegTresor bleibt garantiert netzwerkfrei (`connect-src 'none'`, 0 Bytes Upload).

---

## 📄 Lizenz

Dieses Projekt ist lizenziert unter der **MIT-Lizenz** — siehe die [LICENSE](LICENSE)-Datei für Details.
