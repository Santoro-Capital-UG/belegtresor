/**
 * BelegTresor & DatevBridge — Deterministic E-Invoice Audit & DATEV Core
 * Zero external dependencies. Runs identically in Browser (offline / connect-src 'none'),
 * Node.js 20+, and Cloudflare Workers.
 */

export const ENGINE_VERSION = '2.3.0';

// Ed25519 SubjectPublicKeyInfo (SPKI) Base64 — paired with offline signing key
export const LICENSE_PUBLIC_KEY_SPKI_B64 =
  'MCowBQYDK2VwAyEArEt/wPwqCAMelBeAgaC6OIeztiCayfEWxgH36okBQP8=';

// Official DATEV EXTF Buchungsstapel Format 700, Version 13 — 125 columns (1-indexed)
export const DATEV_EXTF_COLUMNS = [
  'Umsatz (ohne Soll/Haben-Kz)',
  'Soll/Haben-Kennzeichen',
  'WKZ Umsatz',
  'Kurs',
  'Basis-Umsatz',
  'WKZ Basis-Umsatz',
  'Konto',
  'Gegenkonto (ohne BU-Schlüssel)',
  'BU-Schlüssel',
  'Belegdatum',
  'Belegfeld 1',
  'Belegfeld 2',
  'Skonto',
  'Buchungstext',
  'Postensperre',
  'Diverse Adressnummer',
  'Geschäftspartnerbank',
  'Sachverhalt',
  'Zinssperre',
  'Beleglink',
  'Beleginfo - Art 1',
  'Beleginfo - Inhalt 1',
  'Beleginfo - Art 2',
  'Beleginfo - Inhalt 2',
  'Beleginfo - Art 3',
  'Beleginfo - Inhalt 3',
  'Beleginfo - Art 4',
  'Beleginfo - Inhalt 4',
  'Beleginfo - Art 5',
  'Beleginfo - Inhalt 5',
  'Beleginfo - Art 6',
  'Beleginfo - Inhalt 6',
  'Beleginfo - Art 7',
  'Beleginfo - Inhalt 7',
  'Beleginfo - Art 8',
  'Beleginfo - Inhalt 8',
  'KOST1 - Kostenstelle',
  'KOST2 - Kostenstelle',
  'Kost-Menge',
  'EU-Land u. UStID (Bestimmung)',
  'EU-Steuersatz (Bestimmung)',
  'Abw. Versteuerungsart',
  'Sachverhalt L+L',
  'Funktionsergänzung L+L',
  'BU 49 Hauptfunktionstyp',
  'BU 49 Hauptfunktionsnummer',
  'BU 49 Funktionsergänzung',
  'Zusatzinformation - Art 1',
  'Zusatzinformation- Inhalt 1',
  'Zusatzinformation - Art 2',
  'Zusatzinformation- Inhalt 2',
  'Zusatzinformation - Art 3',
  'Zusatzinformation- Inhalt 3',
  'Zusatzinformation - Art 4',
  'Zusatzinformation- Inhalt 4',
  'Zusatzinformation - Art 5',
  'Zusatzinformation- Inhalt 5',
  'Zusatzinformation - Art 6',
  'Zusatzinformation- Inhalt 6',
  'Zusatzinformation - Art 7',
  'Zusatzinformation- Inhalt 7',
  'Zusatzinformation - Art 8',
  'Zusatzinformation- Inhalt 8',
  'Zusatzinformation - Art 9',
  'Zusatzinformation- Inhalt 9',
  'Zusatzinformation - Art 10',
  'Zusatzinformation- Inhalt 10',
  'Zusatzinformation - Art 11',
  'Zusatzinformation- Inhalt 11',
  'Zusatzinformation - Art 12',
  'Zusatzinformation- Inhalt 12',
  'Zusatzinformation - Art 13',
  'Zusatzinformation- Inhalt 13',
  'Zusatzinformation - Art 14',
  'Zusatzinformation- Inhalt 14',
  'Zusatzinformation - Art 15',
  'Zusatzinformation- Inhalt 15',
  'Zusatzinformation - Art 16',
  'Zusatzinformation- Inhalt 16',
  'Zusatzinformation - Art 17',
  'Zusatzinformation- Inhalt 17',
  'Zusatzinformation - Art 18',
  'Zusatzinformation- Inhalt 18',
  'Zusatzinformation - Art 19',
  'Zusatzinformation- Inhalt 19',
  'Zusatzinformation - Art 20',
  'Zusatzinformation- Inhalt 20',
  'Stück',
  'Gewicht',
  'Zahlweise',
  'Forderungsart',
  'Veranlagungsjahr',
  'Zugeordnete Fälligkeit',
  'Skontotyp',
  'Auftragsnummer',
  'Buchungstyp',
  'USt-Schlüssel (Anzahlungen)',
  'EU-Land (Anzahlungen)',
  'Sachverhalt L+L (Anzahlungen)',
  'EU-Steuersatz (Anzahlungen)',
  'Erlöskonto (Anzahlungen)',
  'Herkunft-Kz',
  'Buchungs GUID',
  'KOST-Datum',
  'SEPA-Mandatsreferenz',
  'Skontosperre',
  'Gesellschaftername',
  'Beteiligtennummer',
  'Identifikationsnummer',
  'Zeichnernummer',
  'Postensperre bis',
  'Bezeichnung SoBil-Sachverhalt',
  'Kennzeichen SoBil-Buchung',
  'Festschreibung',
  'Leistungsdatum',
  'Datum Zuord. Steuerperiode',
  'Fälligkeit',
  'Generalumkehr (GU)',
  'Steuersatz',
  'Land',
  'Abrechnungsreferenz',
  'BVV-Position',
  'EU-Land u. UStID (Ursprung)',
  'EU-Steuersatz (Ursprung)',
  'Abw. Skontokonto',
];

// ============================================================================
// 1. Binary, Encoding & Helper Utilities
// ============================================================================

const utf8Decoder = new TextDecoder('utf-8', { fatal: false });
const utf8Encoder = new TextEncoder();

// Windows-1252 special mapping for 0x80..0x9F
const WIN1252_DECODE_EXT = {
  0x80: '\u20AC', // €
  0x82: '\u201A',
  0x83: '\u0192',
  0x84: '\u201E',
  0x85: '\u2026',
  0x86: '\u2020',
  0x87: '\u2021',
  0x88: '\u02C6',
  0x89: '\u2030',
  0x8A: '\u0160',
  0x8B: '\u2039',
  0x8C: '\u0152',
  0x8E: '\u017D',
  0x91: '\u2018',
  0x92: '\u2019',
  0x93: '\u201C',
  0x94: '\u201D',
  0x95: '\u2022',
  0x96: '\u2013',
  0x97: '\u2014',
  0x98: '\u02DC',
  0x99: '\u2122',
  0x9A: '\u0161',
  0x9B: '\u203A',
  0x9C: '\u0153',
  0x9E: '\u017E',
  0x9F: '\u0178',
};

const WIN1252_ENCODE_EXT = new Map(
  Object.entries(WIN1252_DECODE_EXT).map(([byteStr, ch]) => [ch.codePointAt(0), Number(byteStr)])
);

export function decodeWin1252Bytes(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b >= 0x80 && b <= 0x9F && WIN1252_DECODE_EXT[b]) {
      out += WIN1252_DECODE_EXT[b];
    } else {
      out += String.fromCharCode(b);
    }
  }
  return out;
}

export function encodeWin1252(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    const cp = str.charCodeAt(i);
    if (cp <= 0x7F || (cp >= 0xA0 && cp <= 0xFF)) {
      out[i] = cp;
    } else if (WIN1252_ENCODE_EXT.has(cp)) {
      out[i] = WIN1252_ENCODE_EXT.get(cp);
    } else {
      out[i] = 0x3F; // '?'
    }
  }
  return out;
}

export function bytesToLatin1(u8) {
  let out = '';
  const CHUNK = 32768;
  for (let i = 0; i < u8.length; i += CHUNK) {
    out += String.fromCharCode(...u8.subarray(i, i + CHUNK));
  }
  return out;
}

export function base64ToBytes(b64) {
  const clean = b64.replace(/[\r\n\s]/g, '');
  const bin = atob(clean);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

export function base64UrlToBytes(b64u) {
  let b64 = b64u.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) b64 += '=';
  return base64ToBytes(b64);
}

export function bytesToBase64(u8) {
  return btoa(bytesToLatin1(u8));
}

export function bytesToBase64Url(u8) {
  return bytesToBase64(u8).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function formatMoneyDE(value, currency = 'EUR') {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const num = Number(value);
  const fixed = num.toFixed(2);
  const [intPart, decPart] = fixed.split('.');
  const withDots = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const symbol = currency === 'EUR' ? '€' : currency;
  return `${withDots},${decPart} ${symbol}`;
}

export function formatIbanSpaced(iban) {
  if (!iban) return '—';
  const clean = iban.replace(/\s+/g, '').toUpperCase();
  return clean.replace(/(.{4})/g, '$1 ').trim();
}

export function generateUuidV4() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function computeSha256Hex(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return '';
  try {
    const hashBuf = await subtle.digest('SHA-256', u8);
    return [...new Uint8Array(hashBuf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return '';
  }
}

// ============================================================================
// 2. Native Zero-CDN FlateDecode Decompression (zlib + raw deflate)
// ============================================================================

async function runDecompressionStream(bytes, format) {
  const ds = new DecompressionStream(format);
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();

  // Write concurrently while reading so large streams never deadlock
  const writePromise = (async () => {
    try {
      await writer.write(bytes);
      await writer.close();
    } catch {
      // Handled when reading stream errors out
    }
  })();

  const chunks = [];
  let totalLen = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
      totalLen += value.length;
    }
  } finally {
    await writePromise;
  }

  const result = new Uint8Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

export async function inflatePdfStream(rawBytes) {
  // Trim trailing PDF whitespace/newline bytes safely for retries
  const trimmed = (() => {
    let end = rawBytes.length;
    while (end > 0 && (rawBytes[end - 1] === 0x0a || rawBytes[end - 1] === 0x0d)) {
      end--;
    }
    return end === rawBytes.length ? rawBytes : rawBytes.subarray(0, end);
  })();

  const attempts = [
    () => runDecompressionStream(rawBytes, 'deflate'),
    () => runDecompressionStream(trimmed, 'deflate'),
    () => runDecompressionStream(rawBytes, 'deflate-raw'),
    () => {
      // If zlib header (CMF=0x78 / low nibble 8), strip 2-byte header and try raw deflate
      if (trimmed.length > 6 && (trimmed[0] & 0x0f) === 0x08) {
        return runDecompressionStream(trimmed.subarray(2), 'deflate-raw');
      }
      throw new Error('No zlib header');
    },
  ];

  let lastErr = null;
  for (const attempt of attempts) {
    try {
      const inflated = await attempt();
      if (inflated.length > 0) return inflated;
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`FlateDecode fehlgeschlagen: ${lastErr?.message || 'Unbekannter Stream-Fehler'}`);
}

// ============================================================================
// 3. Binary PDF Parser (PDF/A-3 Embedded XML + Visible Text Extraction)
// ============================================================================

function extractBalancedDict(str, startIdx) {
  const firstOpen = str.indexOf('<<', startIdx);
  if (firstOpen === -1) return null;
  let depth = 0;
  let i = firstOpen;
  let inString = false;
  while (i < str.length) {
    const ch = str[i];
    if (inString) {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === ')') inString = false;
      i++;
      continue;
    }
    if (ch === '(') {
      inString = true;
      i++;
      continue;
    }
    if (ch === '<' && str[i + 1] === '<') {
      depth++;
      i += 2;
      continue;
    }
    if (ch === '>' && str[i + 1] === '>') {
      depth--;
      i += 2;
      if (depth === 0) {
        return { text: str.slice(firstOpen, i), start: firstOpen, end: i };
      }
      continue;
    }
    i++;
  }
  return null;
}

function decodePdfLiteralString(raw) {
  // raw does not include outer parentheses
  const bytes = [];
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next >= '0' && next <= '7') {
        let oct = next;
        if (i + 2 < raw.length && raw[i + 2] >= '0' && raw[i + 2] <= '7') {
          oct += raw[i + 2];
          if (i + 3 < raw.length && raw[i + 3] >= '0' && raw[i + 3] <= '7') {
            oct += raw[i + 3];
          }
        }
        bytes.push(parseInt(oct, 8) & 0xff);
        i += oct.length;
      } else if (next === 'n') {
        bytes.push(0x0a);
        i++;
      } else if (next === 'r') {
        bytes.push(0x0d);
        i++;
      } else if (next === 't') {
        bytes.push(0x09);
        i++;
      } else if (next === 'b') {
        bytes.push(0x08);
        i++;
      } else if (next === 'f') {
        bytes.push(0x0c);
        i++;
      } else if (next === '\r' || next === '\n') {
        // Line continuation
        if (next === '\r' && raw[i + 2] === '\n') i += 2;
        else i++;
      } else {
        bytes.push(next.charCodeAt(0) & 0xff);
        i++;
      }
    } else {
      bytes.push(ch.charCodeAt(0) & 0xff);
    }
  }
  // Check UTF-16BE BOM (0xFE 0xFF)
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = '';
    for (let j = 2; j + 1 < bytes.length; j += 2) {
      out += String.fromCharCode((bytes[j] << 8) | bytes[j + 1]);
    }
    return out;
  }
  return decodeWin1252Bytes(bytes);
}

function decodePdfHexString(hexRaw) {
  const clean = hexRaw.replace(/[^0-9A-Fa-f]/g, '');
  const padded = clean.length % 2 === 1 ? clean + '0' : clean;
  const bytes = [];
  for (let i = 0; i < padded.length; i += 2) {
    bytes.push(parseInt(padded.slice(i, i + 2), 16));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = '';
    for (let j = 2; j + 1 < bytes.length; j += 2) {
      out += String.fromCharCode((bytes[j] << 8) | bytes[j + 1]);
    }
    return out;
  }
  return decodeWin1252Bytes(bytes);
}

// Join a detached amount only for a simple, unrotated pair of adjacent
// text objects on the same baseline in the same page stream. Reading the
// next string without coordinates can attach a price from a different row.
function joinInvoiceAmountCells(lines, cells) {
  const title = /^(?:zu zahlen|zahlbetrag|fälliger betrag|restbetrag|gesamtbetrag|bruttosumme|bruttobetrag|rechnungsbetrag|endbetrag|amount due|balance due|grand total|total ttc|net [aà] payer|total [aà] payer)\s*:?\s*$/iu;
  const money = /^(?:EUR\s*|€\s*)?[+−-]?\s*[\d., ]{1,27}[.,]\d{2}(?:\s*(?:EUR|€))?$/i;
  // Reject ambiguous rows. Bin by point so that even a large PDF cannot
  // trigger a full scan for every label.
  const rows = new Map();
  for (const cell of cells) {
    if (!cell) continue;
    const k = Math.round(cell.y);
    const row = rows.get(k) || [];
    if (row.length < 25) row.push(cell);
    rows.set(k, row);
  }
  const combined = [];
  for (let i=0; i<lines.length; i++) {
    const a=cells[i], b=cells[i+1];
    if (a && b && title.test(lines[i]) && money.test(lines[i+1]) &&
        Math.abs(a.y - b.y) <= 0.25 && Math.max(a.size, b.size) <= 1.5 * Math.min(a.size, b.size) &&
        b.x - a.x >= 2.5 * a.size && b.x - a.x <= 28 * a.size) {
      const row = rows.get(Math.round(a.y));
      if (row.length <= 24 && row.includes(b) &&
          !row.some(c => c !== a && c !== b && (c.x >= a.x || money.test(c.text) || title.test(c.text)))) {
        combined.push(lines[i]+' '+lines[i+1]);
        i++;
        continue;
      }
    }
    combined.push(lines[i]);
  }
  return combined;
}

/**
 * Extract human-visible text lines from a decoded PDF content stream
 * supporting Tj, TJ (with kerning spacing), ', ", and Td/TD/Tm/T-star/ET line boundaries.
 */
export function extractTextFromPdfContentStream(contentStr) {
  const lines = [], cells = [];
  let currentLine = '', position = null;
  let transformed = false, size = 0, mode = 0, rise = 0;
  const stack = [];

  const flushLine = () => {
    const trimmed = currentLine.replace(/\s+/g, ' ').trim();
    if (trimmed) {
      lines.push(trimmed);
      cells.push(position ? {...position, text:trimmed} : null);
    }
    currentLine = '';
    position = null;
  };

  let i = 0;
  const len = contentStr.length;
  const tokens = [];

  // Tokenize PDF content stream safely
  while (i < len) {
    const ch = contentStr[i];
    if (ch <= ' ') {
      i++;
      continue;
    }
    if (ch === '%') {
      // PDF comment until EOL
      while (i < len && contentStr[i] !== '\n' && contentStr[i] !== '\r') i++;
      continue;
    }
    if (ch === '(') {
      let depth = 1;
      let start = i + 1;
      i++;
      while (i < len && depth > 0) {
        if (contentStr[i] === '\\') {
          i += 2;
          continue;
        }
        if (contentStr[i] === '(') depth++;
        else if (contentStr[i] === ')') depth--;
        i++;
      }
      tokens.push({ type: 'str', value: decodePdfLiteralString(contentStr.slice(start, i - 1)) });
      continue;
    }
    if (ch === '<') {
      if (contentStr[i + 1] === '<') {
        tokens.push({ type: 'op', value: '<<' });
        i += 2;
        continue;
      }
      const close = contentStr.indexOf('>', i + 1);
      if (close === -1) break;
      tokens.push({ type: 'str', value: decodePdfHexString(contentStr.slice(i + 1, close)) });
      i = close + 1;
      continue;
    }
    if (ch === '>' && contentStr[i + 1] === '>') {
      tokens.push({ type: 'op', value: '>>' });
      i += 2;
      continue;
    }
    if (ch === '[' || ch === ']') {
      tokens.push({ type: ch, value: ch });
      i++;
      continue;
    }
    // Name, number, or operator
    let start = i;
    while (
      i < len &&
      contentStr[i] > ' ' &&
      !'()<>[]/%'.includes(contentStr[i])
    ) {
      i++;
    }
    if (i === start && ch === '/') {
      i++;
      while (i < len && contentStr[i] > ' ' && !'()<>[]/%'.includes(contentStr[i])) i++;
    }
    // Ignore unmatched delimiters, e.g. bytes in an inline image.
    if (i === start) { i++; continue; }
    const word = contentStr.slice(start, i);
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word)) {
      tokens.push({ type: 'num', value: Number(word) });
    } else {
      tokens.push({ type: 'op', value: word });
    }
  }

  // Interpret text operators
  let inText = false;
  let lastY = null;
  for (let t = 0; t < tokens.length; t++) {
    const tok = tokens[t];
    if (tok.type === 'op') {
      const arg = tokens[t-1]?.type === 'num' ? tokens[t-1].value : null;
      if (tok.value === 'q') stack.push([transformed, size, mode, rise]);
      if (tok.value === 'Q' && stack.length) [transformed, size, mode, rise] = stack.pop();
      if (tok.value === 'cm') {
        const unit = [1, 0, 0, 1, 0, 0];
        if (!unit.every((v,n) => tokens[t-6+n]?.value === v)) transformed = true;
      }
      if (tok.value === 'Tf') size = arg || 0;
      if (tok.value === 'Tr') mode = arg;
      if (tok.value === 'Ts') rise = arg;
    }
    if (tok.type === 'op' && tok.value === 'BT') {
      inText = true;
      position = null;
      lastY = null;
      continue;
    }
    if (tok.type === 'op' && tok.value === 'ET') {
      flushLine();
      inText = false;
      continue;
    }
    if (!inText) continue;

    if (tok.type === 'op' && tok.value === 'T*') {
      flushLine();
    } else if (tok.type === 'op' && (tok.value === 'Td' || tok.value === 'TD')) {
      const ty = tokens[t - 1]?.type === 'num' ? tokens[t - 1].value : 0;
      position = null;
      if (Math.abs(ty) > 1) flushLine();
      else if (currentLine && !currentLine.endsWith(' ')) currentLine += ' ';
    } else if (tok.type === 'op' && tok.value === 'Tm') {
      const ty = tokens[t - 1]?.type === 'num' ? tokens[t - 1].value : null;
      if (ty !== null && lastY !== null && Math.abs(ty - lastY) > 2) {
        flushLine();
      } else if (currentLine && !currentLine.endsWith(' ')) {
        currentLine += ' ';
      }
      if (ty !== null) lastY = ty;
      const matrix = tokens.slice(t-6, t).map(v => v.type === 'num' ? v.value : NaN);
      const [a, b, c, d, x, y] = matrix;
      position = !currentLine && !transformed && mode === 0 && rise === 0 && size >= 4 && size <= 30 &&
        a === 1 && b === 0 && c === 0 && d === 1 && Number.isFinite(x) && Number.isFinite(y)
        ? {x, y, size} : null;
    } else if (tok.type === 'op' && (tok.value === 'Tj' || tok.value === "'" || tok.value === '"')) {
      if (tok.value === "'" || tok.value === '"') flushLine();
      const prev = tokens[t - 1];
      if (mode === 3 || mode === 7) continue;
      if (prev && prev.type === 'str') {
        currentLine += prev.value;
      }
    } else if (tok.type === 'op' && tok.value === 'TJ') {
      if (mode === 3 || mode === 7) continue;
      // Walk backwards to matching '['
      let k = t - 1;
      if (tokens[k]?.type === ']') {
        const items = [];
        k--;
        while (k >= 0 && tokens[k].type !== '[') {
          items.push(tokens[k]);
          k--;
        }
        items.reverse();
        for (const item of items) {
          if (item.type === 'str') currentLine += item.value;
          else if (item.type === 'num' && item.value < -120) currentLine += ' ';
        }
      }
    }
  }
  flushLine();
  return joinInvoiceAmountCells(lines, cells);
}

const IBAN_COUNTRY_LENGTHS = {
  DE: 22, AT: 20, CH: 21, FR: 27, NL: 18, BE: 16, LU: 20, IT: 27, ES: 24,
  PT: 25, PL: 28, CZ: 24, DK: 18, SE: 24, NO: 15, FI: 18, IE: 22, GB: 22,
};

function parseAmountToken(rawNum) {
  const s = rawNum.trim();
  // German format: 1.190,00 or 1190,00
  if (/^\d{1,3}(?:\.\d{3})*,\d{2}$/.test(s) || /^\d+,\d{2}$/.test(s)) {
    return Number(s.replace(/\./g, '').replace(',', '.'));
  }
  // English / ISO format: 1,190.00 or 1190.00
  if (/^\d{1,3}(?:,\d{3})*\.\d{2}$/.test(s) || /^\d+\.\d{2}$/.test(s)) {
    return Number(s.replace(/,/g, ''));
  }
  return NaN;
}

export function extractVisibleInvoiceFacts(visibleLines) {
  const fullText = visibleLines.join('\n');

  // 1. Visible IBANs
  const ibanSet = new Set();
  const ibanRegex = /\b([A-Z]{2}\d{2}(?:[\s-]?[A-Z0-9]){11,30})\b/g;
  for (const line of visibleLines) {
    let m;
    while ((m = ibanRegex.exec(line)) !== null) {
      const normalized = m[1].replace(/[\s-]+/g, '').toUpperCase();
      const cc = normalized.slice(0, 2);
      const expectedLen = IBAN_COUNTRY_LENGTHS[cc];
      if (expectedLen) {
        if (normalized.length === expectedLen) {
          ibanSet.add(normalized);
        } else if (normalized.length > expectedLen) {
          // Trim accidentally appended trailing word chars (e.g. if no separator before BIC)
          const sliced = normalized.slice(0, expectedLen);
          if (/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(sliced)) ibanSet.add(sliced);
        }
      } else if (normalized.length >= 15 && normalized.length <= 34 && /\d{6,}/.test(normalized)) {
        ibanSet.add(normalized);
      }
    }
  }

  // 2. Visible Monetary Amounts
  const amounts = [];
  // Match standalone total fields, never item prices, tax lines or totals
  // of allowances. A due amount (BT-115) can differ from gross (BT-112).
  const totalKeywords = /(?:^|[^\p{L}0-9_])(?:gesamtbetrag|rechnungsbetrag|brutto(?:summe|betrag|gesamtbetrag)?|endbetrag|gesamtsumme|total)(?![\p{L}0-9_])/iu;
  const dueKeywords = /(?:^|[^\p{L}0-9_])(?:zahlbetrag|zu zahlen|amount due|fälliger betrag|restbetrag|balance due|(?:net|total|montant) [aà] payer)(?![\p{L}0-9_])/iu;
  const subKeywords = /(?:gesamtbetrag|gesamtsumme|total)\s+(?:der|aller|von|of|for)\s+(?!rechnung\b)|netto|mwst|\bust\b|steuer|\b(?:tva|ht|vat|tax|pos|unit|discount|charges?|allowances?|subtotal)\b|zwischensumme|teilsumme|brutto[ -]?preis|einzelpreis|zuschl[äa]g|abschl[äa]g|rabatt|nachl[äa]s|vorauszahl|anzahlung|bereits (?:ge|be)zahlt|position(?:en|s)?\b/iu;
  const amountRegex = /(?:EUR\b\s*|€\s*)?((?:[−+-]\s*)?(?:\d{1,3}(?:\.\d{3})+,\d{2}|\d{1,3}(?:,\d{3})+\.\d{2}|\d{1,3}(?: \d{3})+[,.]\d{2}|\d+[,.]\d{2}))(?!\d|[.,]\d)(?:\s*(?:€|EUR\b))?/gi;

  for (const rawLine of visibleLines) {
    const line = rawLine.replace(/[\s\u2007\u202f]+/g, ' ').trim();
    const hasCurrency = /€|\bEUR\b/i.test(line);
    const hasSubLabel = subKeywords.test(line.replace(/\binkl\.?\s+(?:Umsatzsteuer|MwSt\.?|USt\.?)\b/gi, ''));
    const isDue = dueKeywords.test(line);
    const hasTotalLabel = !hasSubLabel && (isDue || totalKeywords.test(line));
    if (!hasCurrency && !hasTotalLabel) continue;
    if (/\b(?:USD|CHF|GBP|NOK|SEK|PLN|DKK|JPY|CAD|AUD)\b|[$£¥]/i.test(line)) continue;

    let m;
    while ((m = amountRegex.exec(line)) !== null) {
      const prefix = line.slice(0, m.index);
      const suffix = line.slice(amountRegex.lastIndex);
      if (/[\d.,/−+-]$/.test(prefix) || /[−+(-]\s*$/.test(prefix) || /^\s*[−)-]/.test(suffix)) continue;
      if (/^\s*%/.test(suffix)) continue;
      if (/\d $/.test(prefix) && !/(?:\d{1,2}[./]\d{1,2}[./]\d{2,4}|\d{4}-\d{2}-\d{2}) $/.test(prefix)) continue;
      const token = m[1].trim().replace(/ /g, '');
      const abs = parseAmountToken(token.replace(/^[−+-]/, ''));
      const val = /^[−-]/.test(token) ? -abs : abs;
      if (!Number.isFinite(val)) continue;
      let score = 0;
      if (hasTotalLabel) score += 100;
      if (hasCurrency) score += 20;
      if (hasSubLabel && !hasTotalLabel) score -= 30;
      amounts.push({
        value: round2(val),
        raw: m[0].trim(),
        line,
        isLabeledTotal: hasTotalLabel,
        amountKind: isDue ? "due" : "gross",
        labelScore: score,
      });
    }
  }

  // Choose primary visible grand total: highest score, tie-break by largest amount
  let visibleGrandTotal = null;
  if (amounts.length > 0) {
    const sorted = [...amounts].sort((a, b) => {
      if (b.labelScore !== a.labelScore) return b.labelScore - a.labelScore;
      return b.value - a.value;
    });
    visibleGrandTotal = sorted[0];
  }

  // 3. Visible Invoice IDs
  const invoiceIds = [];
  // Do not match the tail of Ursprungsbeleg-Nr. or a reference to
  // a previous invoice. A prefix of a longer ID cannot establish an ID.
  const invIdRegex = /(?:^|[|;]\s*)(?:(?:Rechnungsnummer|Rechnungs?-?Nr\.?|Rechnung\s+Nr\.?|Invoice\s*(?:No\.?|Number)|Beleg-?Nr\.?)|[\p{L}-]*(?:rechnung|rechnungskorrektur|gutschrift)(?: [\p{L}-]{1,24}){0,3}(?: \([^()]{1,58}\))? \(\d{3}\)\s+\d{2}\.\d{2}\.\d{4}\s+Nr\.)(?:\s*[:#]\s*|\s+)([\p{L}\d][\p{L}\d/._-]{0,69})(?=\s|$|[|;,])/giu;
  for (const line of visibleLines) {
    for (const match of line.trim().replace(/\s+/g,' ').matchAll(invIdRegex)) invoiceIds.push(match[1]);
  }

  // 4. Visible VAT IDs
  const vatIds = new Set();
  const vatRegex = /\b(DE\d{9}|ATU\d{8}|CHE\d{9}|FR[A-Z0-9]{2}\d{9}|NL\d{9}B\d{2})\b/g;
  let vm;
  while ((vm = vatRegex.exec(fullText)) !== null) {
    vatIds.add(vm[1]);
  }

  return {
    visibleLines,
    visibleText: fullText,
    visibleIbans: [...ibanSet],
    visibleAmounts: amounts,
    visibleGrandTotal,
    visibleInvoiceIds: [...new Set(invoiceIds)],
    visibleVatIds: [...vatIds],
  };
}

export async function parsePdfDocument(u8) {
  const latin1 = bytesToLatin1(u8);
  const objects = new Map();

  // Locate all indirect objects "N G obj"
  const objHeaderRegex = /(?:^|[\r\n\s])(\d+)\s+(\d+)\s+obj\b/g;
  const objMatches = [];
  let m;
  while ((m = objHeaderRegex.exec(latin1)) !== null) {
    objMatches.push({
      objNum: Number(m[1]),
      genNum: Number(m[2]),
      bodyStart: m.index + m[0].length,
    });
  }

  for (let idx = 0; idx < objMatches.length; idx++) {
    const cur = objMatches[idx];
    const nextLimit = idx + 1 < objMatches.length ? objMatches[idx + 1].bodyStart : latin1.length;

    const dictInfo = extractBalancedDict(latin1, cur.bodyStart);
    const dictText = dictInfo && dictInfo.start < nextLimit ? dictInfo.text : '';
    const afterDict = dictInfo && dictInfo.end < nextLimit ? dictInfo.end : cur.bodyStart;

    // Check if this object contains a stream
    const sliceAfterDict = latin1.slice(afterDict, Math.min(afterDict + 64, nextLimit));
    const streamMatch = /^\s*stream(\r\n|\n|\r)/.exec(sliceAfterDict);

    let rawStream = null;
    if (streamMatch) {
      const streamStart = afterDict + streamMatch.index + streamMatch[0].length;
      let streamEnd = -1;

      // Try direct /Length first
      const lenMatch = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dictText);
      if (lenMatch) {
        const declaredLen = Number(lenMatch[1]);
        const candidateEnd = streamStart + declaredLen;
        if (candidateEnd <= u8.length) {
          const check = latin1.slice(candidateEnd, candidateEnd + 20);
          if (/^(?:\r\n|\n|\r)?endstream\b/.test(check)) {
            streamEnd = candidateEnd;
          }
        }
      }

      if (streamEnd === -1) {
        const endIdx = latin1.indexOf('endstream', streamStart);
        if (endIdx !== -1) {
          streamEnd = endIdx;
          if (streamEnd > streamStart && u8[streamEnd - 1] === 0x0a) streamEnd--;
          if (streamEnd > streamStart && u8[streamEnd - 1] === 0x0d) streamEnd--;
        }
      }

      if (streamEnd >= streamStart) {
        rawStream = u8.subarray(streamStart, streamEnd);
      }
    }

    objects.set(cur.objNum, {
      objNum: cur.objNum,
      dictText,
      rawStream,
    });
  }

  // Find Filespec -> EmbeddedFile mappings
  const filespecTargets = new Map(); // streamObjNum -> filename
  for (const obj of objects.values()) {
    if (!obj.dictText) continue;
    if (!/\/Type\s*\/Filespec\b/.test(obj.dictText) && !/\/EF\s*<</.test(obj.dictText)) continue;

    let fileName = null;
    const fLit = /\/(?:UF|F)\s*\(([^)]+)\)/.exec(obj.dictText);
    const fHex = /\/(?:UF|F)\s*<([0-9A-Fa-f]+)>/.exec(obj.dictText);
    if (fLit) fileName = decodePdfLiteralString(fLit[1]);
    else if (fHex) fileName = decodePdfHexString(fHex[1]);

    const efDict = extractBalancedDict(obj.dictText, obj.dictText.indexOf('/EF'));
    if (efDict) {
      const refMatch = /\/(?:UF|F)\s+(\d+)\s+\d+\s+R/.exec(efDict.text);
      if (refMatch) {
        filespecTargets.set(Number(refMatch[1]), fileName || 'embedded.xml');
      }
    }
  }

  // Find Page /Contents references
  const pageContentObjNums = new Set();
  for (const obj of objects.values()) {
    if (!/\/Type\s*\/Page\b/.test(obj.dictText) || /\/Type\s*\/Pages\b/.test(obj.dictText)) continue;
    const singleRef = /\/Contents\s+(\d+)\s+\d+\s+R/.exec(obj.dictText);
    if (singleRef) {
      pageContentObjNums.add(Number(singleRef[1]));
    } else {
      const arrMatch = /\/Contents\s*\[([^\]]+)\]/.exec(obj.dictText);
      if (arrMatch) {
        let rm;
        const refRe = /(\d+)\s+\d+\s+R/g;
        while ((rm = refRe.exec(arrMatch[1])) !== null) {
          pageContentObjNums.add(Number(rm[1]));
        }
      }
    }
  }

  // Helper to decode a stream object
  const decodeObjectStream = async (obj) => {
    if (!obj.rawStream) return null;
    const isFlate = /\/Filter\s*(?:\[\s*)?\/FlateDecode\b/.test(obj.dictText);
    if (isFlate) {
      return await inflatePdfStream(obj.rawStream);
    }
    return obj.rawStream;
  };

  // 1. Extract embedded XML attachments (skipping XMP metadata!)
  const embeddedXmls = [];
  for (const obj of objects.values()) {
    if (!obj.rawStream) continue;
    const isMetadata = /\/Type\s*\/Metadata\b/.test(obj.dictText);
    if (isMetadata) continue;

    const isReferencedAttachment = filespecTargets.has(obj.objNum);
    const isEmbeddedType =
      /\/Type\s*\/EmbeddedFile\b/.test(obj.dictText) ||
      /\/Subtype\s*\/text#2Fxml\b/i.test(obj.dictText) ||
      /\/Subtype\s*\/application#2Fxml\b/i.test(obj.dictText);

    if (!isReferencedAttachment && !isEmbeddedType) continue;

    try {
      const decodedBytes = await decodeObjectStream(obj);
      if (!decodedBytes) continue;
      const text = utf8Decoder.decode(decodedBytes).replace(/^\uFEFF/, '').trim();
      if (text.includes('<x:xmpmeta') || text.startsWith('<?xpacket')) continue;
      if (
        /<[a-zA-Z0-9_-]*:?CrossIndustryInvoice\b/.test(text) ||
        /<[a-zA-Z0-9_-]*:?Invoice\b/.test(text) ||
        /<[a-zA-Z0-9_-]*:?CreditNote\b/.test(text)
      ) {
        embeddedXmls.push({
          objNum: obj.objNum,
          filename: filespecTargets.get(obj.objNum) || 'factur-x.xml',
          compressed: /\/FlateDecode\b/.test(obj.dictText),
          byteLength: decodedBytes.length,
          bytes: decodedBytes,
          xml: text,
        });
      }
    } catch {
      // Ignore non-XML / unsupported streams
    }
  }

  // Fallback scan if an embedded XML had neither /Filespec nor /EmbeddedFile dict markers
  if (embeddedXmls.length === 0) {
    for (const obj of objects.values()) {
      if (!obj.rawStream) continue;
      if (/\/Type\s*\/Metadata\b/.test(obj.dictText)) continue;
      if (/\/Subtype\s*\/Image\b/.test(obj.dictText)) continue;
      if (pageContentObjNums.has(obj.objNum)) continue;
      try {
        const decodedBytes = await decodeObjectStream(obj);
        if (!decodedBytes) continue;
        const text = utf8Decoder.decode(decodedBytes).replace(/^\uFEFF/, '').trim();
        if (text.includes('<x:xmpmeta') || text.startsWith('<?xpacket')) continue;
        if (
          /<[a-zA-Z0-9_-]*:?CrossIndustryInvoice\b/.test(text) ||
          /<[a-zA-Z0-9_-]*:?Invoice\b/.test(text)
        ) {
          embeddedXmls.push({
            objNum: obj.objNum,
            filename: 'embedded-invoice.xml',
            compressed: /\/FlateDecode\b/.test(obj.dictText),
            byteLength: decodedBytes.length,
            bytes: decodedBytes,
            xml: text,
          });
        }
      } catch {
        // Ignore
      }
    }
  }

  // Prefer canonical ZUGFeRD / Factur-X / XRechnung filename if multiple attachments exist
  const preferredOrder = ['factur-x.xml', 'zugferd-invoice.xml', 'xrechnung.xml'];
  embeddedXmls.sort((a, b) => {
    const ai = preferredOrder.indexOf(a.filename.toLowerCase());
    const bi = preferredOrder.indexOf(b.filename.toLowerCase());
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });

  // 2. Extract visible text from Page /Contents streams
  const visibleLines = [];
  const candidatePageStreams =
    pageContentObjNums.size > 0
      ? [...pageContentObjNums].map((n) => objects.get(n)).filter(Boolean)
      : [...objects.values()].filter(
          (o) =>
            o.rawStream &&
            !/\/Type\s*\/(?:EmbeddedFile|Metadata)\b/.test(o.dictText) &&
            !/\/Subtype\s*\/Image\b/.test(o.dictText) &&
            !filespecTargets.has(o.objNum)
        );

  for (const obj of candidatePageStreams) {
    try {
      const decodedBytes = await decodeObjectStream(obj);
      if (!decodedBytes) continue;
      const contentStr = bytesToLatin1(decodedBytes);
      if (contentStr.includes('BT') && (contentStr.includes('Tj') || contentStr.includes('TJ'))) {
        visibleLines.push(...extractTextFromPdfContentStream(contentStr));
      }
    } catch {
      // Ignore unparseable stream
    }
  }

  const visibleFacts = extractVisibleInvoiceFacts(visibleLines);

  return {
    isPdf: true,
    objectCount: objects.size,
    pageStreamCount: candidatePageStreams.length,
    embeddedXmls,
    primaryXml: embeddedXmls[0] || null,
    visibleFacts,
  };
}

// ============================================================================
// 4. Zero-Dependency Pure-JS XML Parser (CII & UBL)
// ============================================================================

function decodeXmlEntities(str) {
  return str
    .replace(/&#x([0-9A-Fa-f]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export function parseXml(xmlInput) {
  const s = xmlInput.replace(/^\uFEFF/, '');
  let pos = 0;
  const len = s.length;

  const root = { tag: '#root', localName: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];

  while (pos < len) {
    const lt = s.indexOf('<', pos);
    if (lt === -1) {
      const rest = s.slice(pos);
      if (rest) stack[stack.length - 1].text += decodeXmlEntities(rest);
      break;
    }
    if (lt > pos) {
      stack[stack.length - 1].text += decodeXmlEntities(s.slice(pos, lt));
    }

    // Comment <!-- ... -->
    if (s.startsWith('<!--', lt)) {
      const end = s.indexOf('-->', lt + 4);
      pos = end === -1 ? len : end + 3;
      continue;
    }
    // CDATA <![CDATA[ ... ]]>
    if (s.startsWith('<![CDATA[', lt)) {
      const end = s.indexOf(']]>', lt + 9);
      const data = end === -1 ? s.slice(lt + 9) : s.slice(lt + 9, end);
      stack[stack.length - 1].text += data;
      pos = end === -1 ? len : end + 3;
      continue;
    }
    // Processing instruction <? ... ?>
    if (s.startsWith('<?', lt)) {
      const end = s.indexOf('?>', lt + 2);
      pos = end === -1 ? len : end + 2;
      continue;
    }
    // DOCTYPE <!DOCTYPE ...>
    if (s.startsWith('<!', lt)) {
      const end = s.indexOf('>', lt + 2);
      pos = end === -1 ? len : end + 1;
      continue;
    }
    // Closing tag </tag>
    if (s.startsWith('</', lt)) {
      const gt = s.indexOf('>', lt + 2);
      if (gt === -1) break;
      const closeTag = s.slice(lt + 2, gt).trim();
      const closeLocal = closeTag.includes(':') ? closeTag.split(':').pop() : closeTag;
      for (let k = stack.length - 1; k >= 1; k--) {
        if (stack[k].tag === closeTag || stack[k].localName === closeLocal) {
          stack.length = k;
          break;
        }
      }
      pos = gt + 1;
      continue;
    }

    // Opening tag <tag attr="val" ...> or <tag .../>
    let i = lt + 1;
    let inQuote = null;
    while (i < len) {
      const ch = s[i];
      if (inQuote) {
        if (ch === inQuote) inQuote = null;
      } else {
        if (ch === '"' || ch === "'") inQuote = ch;
        else if (ch === '>') break;
      }
      i++;
    }
    if (i >= len) break;

    const rawHeader = s.slice(lt + 1, i).trim();
    const selfClosing = rawHeader.endsWith('/');
    const headerBody = selfClosing ? rawHeader.slice(0, -1).trim() : rawHeader;

    const tagMatch = /^([^\s/>]+)/.exec(headerBody);
    if (!tagMatch) {
      pos = i + 1;
      continue;
    }
    const tag = tagMatch[1];
    const localName = tag.includes(':') ? tag.split(':').pop() : tag;
    const attrs = {};
    const attrStr = headerBody.slice(tag.length);
    const attrRe = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let am;
    while ((am = attrRe.exec(attrStr)) !== null) {
      attrs[am[1]] = decodeXmlEntities(am[2] !== undefined ? am[2] : am[3]);
    }

    const node = { tag, localName, attrs, children: [], text: '' };
    stack[stack.length - 1].children.push(node);
    if (!selfClosing) {
      stack.push(node);
    }
    pos = i + 1;
  }

  return root.children[0] || null;
}

function xmlChild(node, localName) {
  if (!node) return null;
  return node.children.find((c) => c.localName === localName) || null;
}

function xmlChildren(node, localName) {
  if (!node) return [];
  return node.children.filter((c) => c.localName === localName);
}

function xmlPath(node, path) {
  let cur = node;
  for (const seg of path) {
    cur = xmlChild(cur, seg);
    if (!cur) return null;
  }
  return cur;
}

function xmlText(node, path) {
  const target = path ? xmlPath(node, path) : node;
  if (!target) return '';
  return target.text.trim();
}

function xmlNum(node, path) {
  const t = xmlText(node, path);
  if (!t) return null;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? round2(n) : null;
}

function normalizeIsoDate(raw) {
  if (!raw) return '';
  const clean = raw.trim();
  if (/^\d{8}$/.test(clean)) {
    return `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}`;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  return clean;
}

function detectProfileLabel(profileId, syntax) {
  const p = (profileId || '').toLowerCase();
  if (p.includes('extension:xrechnung')) return 'XRechnung Extension';
  if (p.includes('xrechnung:cvd')) return 'XRechnung CVD';
  if (p.includes('xrechnung_3')) return 'XRechnung 3.0';
  if (p.includes('xrechnung_2')) return 'XRechnung 2.x';
  if (p.includes('xrechnung')) return 'XRechnung';
  if (p.includes('factur-x') && p.includes('extended')) return 'ZUGFeRD / Factur-X Extended';
  if (p.includes('factur-x') && p.includes('basic')) return 'ZUGFeRD / Factur-X Basic';
  if (p.includes('factur-x') || p.includes('zugferd')) return 'ZUGFeRD / Factur-X EN16931';
  if (p.includes('en16931')) return syntax === 'UBL' ? 'EN 16931 (UBL)' : 'EN 16931 (CII / ZUGFeRD)';
  return syntax === 'UBL' ? 'UBL Invoice' : 'CII Invoice';
}

// BT-110 may be followed or preceded by a second, accounting-currency VAT total.
// Never sum different currencies or silently take the first unrelated total.
function invoiceTaxTotal(nodes, currency, amountNode) {
  const relevant = nodes.filter(node => amountNode(node)?.attrs.currencyID === currency);
  const selected = relevant.length === 1 ? relevant[0] :
    nodes.length === 1 && !amountNode(nodes[0])?.attrs.currencyID ? nodes[0] : null;
  return { selected, value: selected ? xmlNum(amountNode(selected)) : null };
}

function paymentAccounts(nodes, syntax) {
  const cii = syntax === 'CII';
  const methods = nodes.map(node => {
    const code = xmlText(node, [cii ? 'TypeCode' : 'PaymentMeansCode']);
    const account = xmlChild(node, cii ? 'PayeePartyCreditorFinancialAccount' : 'PayeeFinancialAccount');
    const id = xmlText(account, [cii ? 'IBANID' : 'ID']).replace(/\s+/g,'').toUpperCase();
    // BT-84 can also be a national identifier for non-SEPA transfers.
    const iban = cii || code === '58' || /^[A-Z]{2}\d{2}/.test(id) ? id : '';
    const hasId = !!id || (cii && !!xmlText(account, ['ProprietaryID']));
    return { code, iban, hasAccount: !!account, hasId };
  });
  const ibans = [...new Set(methods.map(m => m.iban).filter(Boolean))];
  return { methods, ibans, iban: ibans[0] || '' };
}

export function parseEInvoiceXml(xmlString) {
  const root = parseXml(xmlString);
  if (!root) {
    throw new Error('Ungültige XML-Struktur: Kein Wurzelelement gefunden.');
  }

  // ---- Format A: UN/CEFACT CrossIndustryInvoice (ZUGFeRD / Factur-X / XRechnung CII) ----
  if (root.localName === 'CrossIndustryInvoice') {
    const profileId = xmlText(root, [
      'ExchangedDocumentContext',
      'GuidelineSpecifiedDocumentContextParameter',
      'ID',
    ]);
    const doc = xmlChild(root, 'ExchangedDocument');
    const tx = xmlChild(root, 'SupplyChainTradeTransaction');
    const agreement = xmlChild(tx, 'ApplicableHeaderTradeAgreement');
    const settlement = xmlChild(tx, 'ApplicableHeaderTradeSettlement');

    const sellerNode = xmlChild(agreement, 'SellerTradeParty');
    const buyerNode = xmlChild(agreement, 'BuyerTradeParty');
    const sellerTaxRegs = xmlChildren(sellerNode, 'SpecifiedTaxRegistration');
    let sellerVatId = '';
    let sellerTaxNumber = '';
    for (const reg of sellerTaxRegs) {
      const idNode = xmlChild(reg, 'ID');
      if (!idNode) continue;
      const scheme = (idNode.attrs.schemeID || '').toUpperCase();
      const val = idNode.text.trim();
      if (scheme === 'VA' || /^DE\d{9}$/i.test(val)) sellerVatId = val;
      else if (scheme === 'FC') sellerTaxNumber = val;
      else if (!sellerVatId) sellerVatId = val;
    }

    const payMeans = xmlChild(settlement, 'SpecifiedTradeSettlementPaymentMeans');
    const accounts = paymentAccounts(xmlChildren(settlement, 'SpecifiedTradeSettlementPaymentMeans'), 'CII');
    const bic = xmlText(payMeans, ['PayeeSpecifiedCreditorFinancialInstitution', 'BICID']);
    const payTerms = xmlChild(settlement, 'SpecifiedTradePaymentTerms');
    const sumNode = xmlChild(settlement, 'SpecifiedTradeSettlementHeaderMonetarySummation');

    const currency = xmlText(settlement, ['InvoiceCurrencyCode']);
    const totals = xmlChildren(sumNode, 'TaxTotalAmount');
    const tax = invoiceTaxTotal(totals, currency, n => n);
    const taxBreakdown = xmlChildren(settlement, 'ApplicableTradeTax').map((tax) => ({
      categoryCode: xmlText(tax, ['CategoryCode']),
      rate: xmlNum(tax, ['RateApplicablePercent']) ?? 0,
      basisAmount: xmlNum(tax, ['BasisAmount']) ?? 0,
      calculatedAmount: xmlNum(tax, ['CalculatedAmount']),
    }));

    const lines = xmlChildren(tx, 'IncludedSupplyChainTradeLineItem').map((li) => {
      const qtyNode = xmlPath(li, ['SpecifiedLineTradeDelivery', 'BilledQuantity']);
      return {
        id: xmlText(li, ['AssociatedDocumentLineDocument', 'LineID']),
        name: xmlText(li, ['SpecifiedTradeProduct', 'Name']),
        quantity: qtyNode ? Number(qtyNode.text.trim().replace(',', '.')) : 1,
        unitCode: qtyNode?.attrs?.unitCode || 'C62',
        unitPrice: xmlNum(li, ['SpecifiedLineTradeAgreement', 'NetPriceProductTradePrice', 'ChargeAmount']),
        taxCategory: xmlText(li, ['SpecifiedLineTradeSettlement', 'ApplicableTradeTax', 'CategoryCode']),
        taxRate: xmlNum(li, ['SpecifiedLineTradeSettlement', 'ApplicableTradeTax', 'RateApplicablePercent']),
        lineTotal: xmlNum(li, ['SpecifiedLineTradeSettlement', 'SpecifiedTradeSettlementLineMonetarySummation', 'LineTotalAmount']),
      };
    });

    const isXRechnung = /xrechnung/i.test(profileId);
    return {
      syntax: 'CII',
      profileId,
      profileLabel: detectProfileLabel(profileId, 'CII'),
      isXRechnung,
      id: xmlText(doc, ['ID']),
      typeCode: xmlText(doc, ['TypeCode']),
      documentKind: root.localName,
      hasTaxRepresentative: !!xmlChild(agreement, 'SellerTaxRepresentativeTradeParty'),
      extraTaxCategories: xmlChildren(settlement, 'SpecifiedTradeAllowanceCharge')
        .map(charge => xmlText(charge, ['CategoryTradeTax', 'CategoryCode'])),
      taxTotalAbsent: totals.length === 0,
      issueDate: normalizeIsoDate(xmlText(doc, ['IssueDateTime', 'DateTimeString'])),
      dueDate: normalizeIsoDate(xmlText(payTerms, ['DueDateDateTime', 'DateTimeString'])),
      buyerReference: xmlText(agreement, ['BuyerReference']),
      currency,
      seller: {
        name: xmlText(sellerNode, ['Name']),
        vatId: sellerVatId,
        taxNumber: sellerTaxNumber,
        street: xmlText(sellerNode, ['PostalTradeAddress', 'LineOne']),
        postcode: xmlText(sellerNode, ['PostalTradeAddress', 'PostcodeCode']),
        city: xmlText(sellerNode, ['PostalTradeAddress', 'CityName']),
        country: xmlText(sellerNode, ['PostalTradeAddress', 'CountryID']),
      },
      buyer: {
        name: xmlText(buyerNode, ['Name']),
        street: xmlText(buyerNode, ['PostalTradeAddress', 'LineOne']),
        postcode: xmlText(buyerNode, ['PostalTradeAddress', 'PostcodeCode']),
        city: xmlText(buyerNode, ['PostalTradeAddress', 'CityName']),
        country: xmlText(buyerNode, ['PostalTradeAddress', 'CountryID']),
      },
      payment: {
        ...accounts,
        bic,
        meansCode: xmlText(payMeans, ['TypeCode']),
        terms: xmlText(payTerms, ['Description']),
      },
      monetary: {
        lineTotal: xmlNum(sumNode, ['LineTotalAmount']),
        allowanceTotal: xmlNum(sumNode, ['AllowanceTotalAmount']) ?? 0,
        chargeTotal: xmlNum(sumNode, ['ChargeTotalAmount']) ?? 0,
        taxBasisTotal: xmlNum(sumNode, ['TaxBasisTotalAmount']),
        taxTotal: tax.value,
        grandTotal: xmlNum(sumNode, ['GrandTotalAmount']),
        prepaidAmount: xmlNum(sumNode, ['TotalPrepaidAmount']) ?? 0,
        roundingAmount: xmlNum(sumNode, ['RoundingAmount']) ?? 0,
        duePayable: xmlNum(sumNode, ['DuePayableAmount']),
      },
      taxBreakdown,
      lines,
    };
  }

  // ---- Format B: OASIS UBL 2.1 Invoice / CreditNote (XRechnung UBL / Peppol) ----
  if (root.localName === 'Invoice' || root.localName === 'CreditNote') {
    const isCreditNote = root.localName === 'CreditNote';
    const profileId = xmlText(root, ['CustomizationID']);
    const supplierParty = xmlPath(root, ['AccountingSupplierParty', 'Party']);
    const customerParty = xmlPath(root, ['AccountingCustomerParty', 'Party']);

    let sellerVatId = '';
    let sellerTaxNumber = '';
    for (const pts of xmlChildren(supplierParty, 'PartyTaxScheme')) {
      const companyId = xmlText(pts, ['CompanyID']);
      const schemeId = xmlText(pts, ['TaxScheme', 'ID']).toUpperCase();
      if (schemeId === 'VAT' || /^DE\d{9}$/i.test(companyId)) sellerVatId = companyId;
      else sellerTaxNumber = companyId;
    }

    const payMeans = xmlChild(root, 'PaymentMeans');
    const accounts = paymentAccounts(xmlChildren(root, 'PaymentMeans'), 'UBL');
    const bic = xmlText(payMeans, ['PayeeFinancialAccount', 'FinancialInstitutionBranch', 'ID']);
    const currency = xmlText(root, ['DocumentCurrencyCode']);
    const tax = invoiceTaxTotal(xmlChildren(root, 'TaxTotal'), currency, n => xmlChild(n, 'TaxAmount'));
    const taxTotalNode = tax.selected;
    const lmt = xmlChild(root, 'LegalMonetaryTotal');

    const taxBreakdown = xmlChildren(taxTotalNode, 'TaxSubtotal').map((sub) => ({
      categoryCode: xmlText(sub, ['TaxCategory', 'ID']),
      rate: xmlNum(sub, ['TaxCategory', 'Percent']) ?? 0,
      basisAmount: xmlNum(sub, ['TaxableAmount']) ?? 0,
      calculatedAmount: xmlNum(sub, ['TaxAmount']),
    }));

    const lineTag = isCreditNote ? 'CreditNoteLine' : 'InvoiceLine';
    const qtyTag = isCreditNote ? 'CreditedQuantity' : 'InvoicedQuantity';
    const lines = xmlChildren(root, lineTag).map((li) => {
      const qtyNode = xmlChild(li, qtyTag);
      return {
        id: xmlText(li, ['ID']),
        name: xmlText(li, ['Item', 'Name']),
        quantity: qtyNode ? Number(qtyNode.text.trim().replace(',', '.')) : 1,
        unitCode: qtyNode?.attrs?.unitCode || 'C62',
        unitPrice: xmlNum(li, ['Price', 'PriceAmount']),
        taxCategory: xmlText(li, ['Item', 'ClassifiedTaxCategory', 'ID']),
        taxRate: xmlNum(li, ['Item', 'ClassifiedTaxCategory', 'Percent']),
        lineTotal: xmlNum(li, ['LineExtensionAmount']),
      };
    });

    const isXRechnung = /xrechnung/i.test(profileId);
    return {
      syntax: 'UBL',
      profileId,
      profileLabel: detectProfileLabel(profileId, 'UBL'),
      isXRechnung,
      id: xmlText(root, ['ID']),
      typeCode: xmlText(root, [isCreditNote ? 'CreditNoteTypeCode' : 'InvoiceTypeCode']),
      documentKind: root.localName,
      hasTaxRepresentative: !!xmlChild(root, 'TaxRepresentativeParty'),
      extraTaxCategories: xmlChildren(root, 'AllowanceCharge')
        .map(charge => xmlText(charge, ['TaxCategory', 'ID'])),
      issueDate: normalizeIsoDate(xmlText(root, ['IssueDate'])),
      dueDate: normalizeIsoDate(xmlText(root, ['DueDate'])),
      buyerReference: xmlText(root, ['BuyerReference']),
      currency,
      seller: {
        name:
          xmlText(supplierParty, ['PartyLegalEntity', 'RegistrationName']) ||
          xmlText(supplierParty, ['PartyName', 'Name']),
        vatId: sellerVatId,
        taxNumber: sellerTaxNumber,
        street: xmlText(supplierParty, ['PostalAddress', 'StreetName']),
        postcode: xmlText(supplierParty, ['PostalAddress', 'PostalZone']),
        city: xmlText(supplierParty, ['PostalAddress', 'CityName']),
        country: xmlText(supplierParty, ['PostalAddress', 'Country', 'IdentificationCode']),
      },
      buyer: {
        name:
          xmlText(customerParty, ['PartyLegalEntity', 'RegistrationName']) ||
          xmlText(customerParty, ['PartyName', 'Name']),
        street: xmlText(customerParty, ['PostalAddress', 'StreetName']),
        postcode: xmlText(customerParty, ['PostalAddress', 'PostalZone']),
        city: xmlText(customerParty, ['PostalAddress', 'CityName']),
        country: xmlText(customerParty, ['PostalAddress', 'Country', 'IdentificationCode']),
      },
      payment: {
        ...accounts,
        bic,
        meansCode: xmlText(payMeans, ['PaymentMeansCode']),
        terms: xmlText(root, ['PaymentTerms', 'Note']),
      },
      monetary: {
        lineTotal: xmlNum(lmt, ['LineExtensionAmount']),
        allowanceTotal: xmlNum(lmt, ['AllowanceTotalAmount']) ?? 0,
        chargeTotal: xmlNum(lmt, ['ChargeTotalAmount']) ?? 0,
        taxBasisTotal: xmlNum(lmt, ['TaxExclusiveAmount']),
        taxTotal: tax.value,
        grandTotal: xmlNum(lmt, ['TaxInclusiveAmount']),
        prepaidAmount: xmlNum(lmt, ['PrepaidAmount']) ?? 0,
        roundingAmount: xmlNum(lmt, ['PayableRoundingAmount']) ?? 0,
        duePayable: xmlNum(lmt, ['PayableAmount']),
      },
      taxBreakdown,
      lines,
    };
  }

  throw new Error(
    `Nicht unterstütztes XML-Wurzelelement <${root.tag}>. Erwartet wird CrossIndustryInvoice (CII/ZUGFeRD/XRechnung) oder Invoice/CreditNote (UBL).`
  );
}

// ============================================================================
// 5. EN-16931 & KoSIT BR-DE / BR-CO Deterministic Validation Engine
// ============================================================================

export function validateIbanMod97(ibanRaw) {
  const clean = (ibanRaw || '').replace(/[\s-]+/g, '').toUpperCase();
  if (!clean) return { valid: false, reason: 'IBAN ist leer.' };
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(clean)) {
    return { valid: false, reason: 'Ungültiges IBAN-Grundformat.' };
  }
  const cc = clean.slice(0, 2);
  const expectedLen = IBAN_COUNTRY_LENGTHS[cc];
  if (expectedLen && clean.length !== expectedLen) {
    return {
      valid: false,
      reason: `Länge für Länderkennung ${cc} muss exakt ${expectedLen} Zeichen sein (gefunden: ${clean.length}).`,
    };
  }

  const rearranged = clean.slice(4) + clean.slice(0, 4);
  let numeric = '';
  for (let i = 0; i < rearranged.length; i++) {
    const code = rearranged.charCodeAt(i);
    if (code >= 65 && code <= 90) numeric += String(code - 55);
    else numeric += rearranged[i];
  }
  const remainder = BigInt(numeric) % 97n;
  if (remainder === 1n) {
    return { valid: true, iban: clean };
  }

  // Calculate expected check digits for helpful German fix hint
  const bbanWithZeroCheck = clean.slice(4) + clean.slice(0, 2) + '00';
  let numZero = '';
  for (let i = 0; i < bbanWithZeroCheck.length; i++) {
    const code = bbanWithZeroCheck.charCodeAt(i);
    if (code >= 65 && code <= 90) numZero += String(code - 55);
    else numZero += bbanWithZeroCheck[i];
  }
  const expectedCheck = String(98n - (BigInt(numZero) % 97n)).padStart(2, '0');
  return {
    valid: false,
    iban: clean,
    expectedCheckDigits: `${cc}${expectedCheck}`,
    reason: `Modulo-97-Prüfsumme fehlgeschlagen (Rest ${remainder} ≠ 1; Prüfziffern sind ${clean.slice(0, 4)}, erwartet: ${cc}${expectedCheck}).`,
  };
}

function sameCents(a, b) {
  return Number.isFinite(a) && Number.isFinite(b) && Math.round(a * 100) === Math.round(b * 100);
}

function validIsoDate(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const parsed = new Date(day + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10) === day;
}

export function validateInvoiceRules(inv) {
  const errors = [];
  const warnings = [];
  const passed = [];

  const addError = (code, field, title, message, fixHint) =>
    errors.push({ code, severity: 'error', field, title, message, fixHint });
  const addWarn = (code, field, title, message, fixHint) =>
    warnings.push({ code, severity: 'warning', field, title, message, fixHint });
  const addPass = (code, title) => passed.push({ code, title });

  // BR-02: Invoice ID
  if (!inv.id) {
    addError(
      'BR-02',
      'BT-1 Rechnungsnummer',
      'Fehlende Rechnungsnummer',
      'Die Rechnung enthält keine eindeutige Rechnungsnummer (BT-1).',
      'Ergänzen Sie im Faktura-System eine eindeutige Rechnungsnummer (<ram:ID> bzw. <cbc:ID>).'
    );
  } else {
    addPass('BR-02', `Rechnungsnummer vorhanden (${inv.id})`);
  }

  // BR-03: Issue Date
  if (!validIsoDate(inv.issueDate)) {
    addError(
      'BR-03',
      'BT-2 Rechnungsdatum',
      'Ungültiges oder fehlendes Rechnungsdatum',
      `Rechnungsdatum „${inv.issueDate || 'leer'}“ entspricht nicht dem gültigen Datumsformat.`,
      'Tragen Sie ein gültiges Rechnungsdatum im Format JJJJMMTT (CII format="102") bzw. JJJJ-MM-TT (UBL) ein.'
    );
  } else {
    addPass('BR-03', `Gültiges Rechnungsdatum (${inv.issueDate})`);
  }

  if (!inv.typeCode) {
    addError('BR-04', 'BT-3 Belegart', 'Belegart fehlt',
      'Ohne Belegart ist das Vorzeichen der Buchung unklar.',
      'Prüfen Sie TypeCode, InvoiceTypeCode oder CreditNoteTypeCode im Original.');
  } else if (inv.syntax === 'UBL' && ['380','381'].includes(inv.typeCode) &&
      (inv.documentKind === 'CreditNote') !== (inv.typeCode === '381')) {
    addError('BT-BELEGART', 'BT-3 Belegart', 'Belegart passt nicht zur XML-Struktur',
      'Rechnung und Rechnungskorrektur sind widersprüchlich gekennzeichnet.',
      'Prüfen Sie das Wurzelelement und die Belegart gemeinsam.');
  }

  // BR-05: Currency
  if (!inv.currency || !/^[A-Z]{3}$/.test(inv.currency)) {
    addError(
      'BR-05',
      'BT-5 Währung',
      'Ungültiger ISO-4217-Währungscode',
      `Währungscode „${inv.currency || 'leer'}“ ist nicht 3-stellig nach ISO 4217.`,
      'Verwenden Sie einen gültigen 3-stelligen Währungscode (z. B. EUR).'
    );
  } else {
    addPass('BR-05', `ISO-4217 Währung (${inv.currency})`);
  }

  // BR-06: Seller Name
  if (!inv.seller.name) {
    addError(
      'BR-06',
      'BT-27 Verkäufer',
      'Fehlender Verkäufername',
      'Der Name des Rechnungsstellers (SellerTradeParty/Name) fehlt.',
      'Hinterlegen Sie den vollständigen Firmennamen in den Absender-Stammdaten.'
    );
  } else {
    addPass('BR-06', `Verkäufer vorhanden (${inv.seller.name})`);
  }

  // BR-07: Buyer Name
  if (!inv.buyer.name) {
    addError(
      'BR-07',
      'BT-44 Käufer',
      'Fehlender Käufername',
      'Der Name des Rechnungsempfängers (BuyerTradeParty/Name) fehlt.',
      'Hinterlegen Sie den vollständigen Empfängernamen im Rechnungsdokument.'
    );
  } else {
    addPass('BR-07', `Käufer vorhanden (${inv.buyer.name})`);
  }

  // BR-DE-16 refers to VAT codes on lines, allowances and charges, not the
  // shape of a German identifier. Code O alone does not trigger this rule.
  const categories = [...inv.lines.map(l => l.taxCategory), ...(inv.extraTaxCategories || [])].filter(Boolean);
  const requiresTaxId = (categories.length ? categories : inv.taxBreakdown.map(t => t.categoryCode))
    .some(c => ['S','Z','E','AE','K','G','L','M'].includes(c));
  if (inv.isXRechnung && requiresTaxId) {
    if (inv.seller.vatId || inv.seller.taxNumber || inv.hasTaxRepresentative) {
      addPass('BR-DE-16', 'Steuerkennung oder Steuervertretung vorhanden');
    } else {
      addError('BR-DE-16', 'BT-31, BT-32 oder BG-11', 'Steuerangaben fehlen',
        'Für die angegebene Steuerkategorie fehlt eine Steuerkennung des Verkäufers oder die Steuervertretung.',
        'Prüfen Sie USt-IdNr., Steuernummer oder die Angaben zur Steuervertretung im Original.');
    }
  } else if (!inv.isXRechnung && requiresTaxId && !inv.seller.vatId && !inv.seller.taxNumber && !inv.hasTaxRepresentative) {
    addWarn('BT-STEUER-ID', 'Steuerangaben', 'Steuerangaben prüfen',
      'Es wurde keine Steuerkennung oder Steuervertretung gefunden.',
      'Prüfen Sie vor der Übernahme das Rechnungsprofil und die Angaben zum Verkäufer.');
  }
  if (/^DE/i.test(inv.seller.vatId) && !/^DE\d{9}$/.test(inv.seller.vatId.replace(/\s+/g, ''))) {
    addWarn('UST-ID-FORMAT', 'BT-31 USt-IdNr.', 'Deutsches USt-IdNr.-Format prüfen',
      'Die angegebene USt-IdNr. weicht vom Muster DE und neun Ziffern ab.',
      'Prüfen Sie das Original. Der Formatcheck sagt nichts über die Registrierung aus.');
  }

  // BR-DE-15: BuyerReference / Leitweg-ID (mandatory for XRechnung)
  if (inv.isXRechnung && !inv.buyerReference) {
    addError(
      'BR-DE-15',
      'BT-10 Käuferreferenz / Leitweg-ID',
      'Fehlende Leitweg-ID / Käuferreferenz (XRechnung-Pflichtfeld)',
      'In der XRechnung fehlt die Käuferreferenz (BT-10). Bei öffentlichen Auftraggebern ist das in der Regel die Leitweg-ID.',
      'Fordern Sie die Käuferreferenz beim Auftraggeber an und tragen Sie sie in <ram:BuyerReference> (CII) bzw. <cbc:BuyerReference> (UBL) ein.'
    );
  } else if (inv.buyerReference) {
    addPass('BR-DE-15', `Käuferreferenz / Leitweg-ID gesetzt (${inv.buyerReference})`);
  } else {
    addWarn(
      'BR-DE-15',
      'BT-10 Käuferreferenz',
      'Keine Käuferreferenz angegeben',
      'Für ZUGFeRD B2B optional, für öffentliche Auftraggeber (XRechnung) jedoch zwingend erforderlich.',
      'Falls der Empfänger eine Behörde oder ein Konzern ist, ergänzen Sie die Leitweg-ID bzw. Bestellnummer.'
    );
  }

  // Only a credit transfer (30/58) calls for BG-17 under BR-DE-23-a.
  // A card or a collection via direct debit need not name a payee IBAN.
  const methods = inv.payment.methods || [];
  const transfer = method => ['30', '58'].includes(method.code);
  if (inv.isXRechnung && methods.some(m => transfer(m) && !m.hasAccount)) {
    addError('BR-DE-23-a', 'BG-17 Überweisung', 'Zahlungskonto für Überweisung fehlt',
      'Für die angegebene Überweisungsart ist kein Empfängerkonto hinterlegt.',
      'Prüfen Sie Zahlungsart und Kontodaten beim Rechnungssteller.');
  }
  if (methods.some(m => m.hasAccount && !m.hasId)) {
    addError('BR-50', 'BT-84 Kontokennung', 'Kontokennung fehlt',
      'Eine Kontoverbindung enthält keine lesbare Kennung.',
      'Erfragen Sie die Kontoverbindung über einen bekannten Kontaktweg.');
  }
  if (methods.some(m => m.code === '58' && m.hasId && !m.iban)) {
    addWarn('BT-SEPA', 'BT-84 Kontokennung', 'Keine lesbare SEPA-IBAN',
      'Die Kontokennung lässt sich nicht als SEPA-IBAN prüfen.',
      'Klären Sie die Zahlungsdaten direkt mit dem Absender.');
  }
  const ibans = inv.payment.ibans || (inv.payment.iban ? [inv.payment.iban] : []);
  if (ibans.length > 1) {
    addWarn('BT-KONTEN', 'BT-84 Kontokennung', 'Mehrere Empfängerkonten',
      'Das XML enthält mehrere IBANs. Die Vorschau zeigt die erste. Die Prüfsumme wird für jede einzeln geprüft.',
      'Gleichen Sie das vorgesehene Konto mit dem Absender ab. Eine gültige Prüfsumme bestätigt keinen Kontoinhaber.');
  }
  for (const iban of ibans) {
    const ibanRes = validateIbanMod97(iban);
    if (!ibanRes.valid) {
      addError('IBAN-MOD97', 'BT-84 Zahlungs-IBAN', 'Ungültige IBAN oder Prüfsumme',
        `Die IBAN „${formatIbanSpaced(iban)}“ ist rechnerisch ungültig. ${ibanRes.reason}`,
        (ibanRes.expectedCheckDigits ? `Rechnerischer Anfang bei unveränderten Kontodaten wäre ${ibanRes.expectedCheckDigits}. ` : '') +
        'Ändern Sie die IBAN nicht selbst. Lassen Sie sich die vollständigen Zahlungsdaten über einen bekannten Kontaktweg bestätigen.');
    } else {
      addPass('IBAN-MOD97', `IBAN Modulo-97 gültig (${formatIbanSpaced(iban)})`);
    }
  }

  // BR-CO-10: Sum of Line Net Amounts == LineTotalAmount
  const m = inv.monetary;
  if (!inv.lines.length) {
    addError('BR-16', 'BG-25 Positionen', 'Keine Rechnungspositionen',
      'Im XML fehlen auslesbare Rechnungspositionen.', 'Prüfen Sie die Positionen im Original.');
  } else if (inv.lines.some(line => !Number.isFinite(line.lineTotal))) {
    addError('BR-24', 'BT-131 Positionsnetto', 'Positionsbetrag fehlt',
      'Mindestens eine Position hat keinen lesbaren Nettobetrag.', 'Prüfen Sie die Nettoangaben je Position.');
  }
  if (!Number.isFinite(m.lineTotal)) {
    addError('BR-12', 'BT-106 Nettosumme', 'Summe der Positionen fehlt',
      'Die Nettosumme aller Positionen fehlt oder ist keine Zahl.', 'Prüfen Sie die Gesamtsummen im Original.');
  } else if (inv.lines.length && inv.lines.every(line => Number.isFinite(line.lineTotal))) {
    const sumLines = round2(inv.lines.reduce((acc, l) => acc + (l.lineTotal ?? 0), 0));
    if (!sameCents(sumLines, m.lineTotal)) {
      addError(
        'BR-CO-10',
        'BT-106 Summe Positions-Nettobeträge',
        'Positions-Summe weicht vom Gesamt-Netto ab',
        `Summe aller ${inv.lines.length} Positionen (${formatMoneyDE(sumLines, inv.currency)}) ≠ ausgewiesener Positions-Nettosumme (${formatMoneyDE(m.lineTotal, inv.currency)}).`,
        'Prüfen Sie Rundungsfehler oder fehlende Rechnungspositionen in den Einzelzeilen (BG-25).'
      );
    } else {
      addPass('BR-CO-10', `Positions-Summen stimmen exakt (${formatMoneyDE(sumLines, inv.currency)})`);
    }
  }

  // BR-CO-13: LineTotal - Allowance + Charge == TaxBasisTotal
  if (m.lineTotal !== null && m.taxBasisTotal !== null) {
    const expectedBasis = round2(m.lineTotal - (m.allowanceTotal || 0) + (m.chargeTotal || 0));
    if (!sameCents(expectedBasis, m.taxBasisTotal)) {
      addError(
        'BR-CO-13',
        'BT-109 Steuerbasis-Netto',
        'Steuerbasis-Summe inkonsistent',
        `Positions-Netto (${formatMoneyDE(m.lineTotal, inv.currency)}) - Abschläge + Zuschläge = ${formatMoneyDE(expectedBasis, inv.currency)} ≠ Steuerbasis (${formatMoneyDE(m.taxBasisTotal, inv.currency)}).`,
        'Stellen Sie sicher, dass Dokumenten-Rabatte/Zuschläge sauber in AllowanceTotalAmount/ChargeTotalAmount verbucht sind.'
      );
    } else {
      addPass('BR-CO-13', `Steuerbasis-Summe konsistent (${formatMoneyDE(m.taxBasisTotal, inv.currency)})`);
    }
  }

  // A missing breakdown must never be treated as a domestic 19% invoice.
  if (!inv.taxBreakdown.length) {
    addError('BR-CO-18','BG-23 Umsatzsteueraufschlüsselung','Steueraufschlüsselung fehlt',
      'Die Rechnung enthält keine auslesbare Steueraufschlüsselung.',
      'Prüfen Sie die Umsatzsteuergruppen in der Rechnung, auch bei steuerfreien Umsätzen.');
  } else {
    if (inv.taxBreakdown.some(t => !Number.isFinite(t.calculatedAmount))) {
      addError('BT-STEUERBETRAG', 'BT-117 Steuerbetrag', 'Steuerbetrag einer Kategorie fehlt',
        'Mindestens eine Steuergruppe hat keinen lesbaren Steuerbetrag.',
        'Prüfen Sie die Beträge der einzelnen Umsatzsteuergruppen.');
    }
    const bases = inv.taxBreakdown.reduce((sum,t) => sum + t.basisAmount, 0);
    if (!sameCents(bases, m.taxBasisTotal)) {
      addError('BT-BASIS','BG-23 Steuerbemessungsgrundlagen','Die Steuergruppen ergeben nicht das Rechnungsnetto',
        'Die Summe der Bemessungsgrundlagen weicht vom angegebenen Nettobetrag ab.',
        'Prüfen Sie die einzelnen Steuergruppen, Zuschläge und Rabatte vor der Übernahme.');
    }
    let taxOk = inv.taxBreakdown.every(t => Number.isFinite(t.calculatedAmount));
    const sumTax = round2(inv.taxBreakdown.reduce((acc, t) => acc + t.calculatedAmount, 0));
    if (m.taxTotal !== null && !sameCents(sumTax, m.taxTotal)) {
      taxOk = false;
      addError(
        'BR-CO-14',
        'BT-110 Steuer-Gesamtbetrag',
        'Summe der Steuerkategorien ≠ Gesamt-MwSt',
        `Summe der einzelnen MwSt-Beträge (${formatMoneyDE(sumTax, inv.currency)}) ≠ TaxTotalAmount (${formatMoneyDE(m.taxTotal, inv.currency)}).`,
        'Korrigieren Sie TaxTotalAmount auf die exakte Summe der ApplicableTradeTax-Blöcke.'
      );
    }
    for (const tb of inv.taxBreakdown) {
      const expectedTax = round2((tb.basisAmount * tb.rate) / 100);
      // The Peppol BR-CO-17 test uses a strict +/-1 currency-unit tolerance.
      // Smaller differences still need review before posting a standard VAT rate.
      if (tb.categoryCode === 'S' && Number.isFinite(tb.calculatedAmount) && Math.abs(Math.round(expectedTax * 100) - Math.round(tb.calculatedAmount * 100)) >= 100) {
        taxOk = false;
        addError(
          'BR-CO-17',
          `BG-23 Steuersatz ${tb.rate}%`,
          `Rechenfehler bei ${tb.rate}% Umsatzsteuer`,
          `${tb.rate}% auf ${formatMoneyDE(tb.basisAmount, inv.currency)} ergibt ${formatMoneyDE(expectedTax, inv.currency)}, im XML stehen jedoch ${formatMoneyDE(tb.calculatedAmount, inv.currency)}.`,
          `Prüfen Sie die Werte dieser Steuergruppe. Rechnerisch ergibt sich ${expectedTax.toFixed(2)} ${inv.currency}.`
        );
      }
    }
    if (taxOk && Number.isFinite(m.taxTotal)) {
      addPass('BR-CO-14', `Summe der Steuergruppen stimmt mit der Umsatzsteuer überein (${formatMoneyDE(sumTax, inv.currency)})`);
    }
  }

  // BR-CO-15: Netto + MwSt == Brutto (GrandTotal)
  // EN16931 CII also permits identical net and gross without BT-110.
  // Keep the original value null. The check is limited here to non-taxable
  // (O) groups with explicitly zero amounts. They always stay out of DATEV.
  if (inv.syntax === 'CII' && inv.taxTotalAbsent && sameCents(m.taxBasisTotal, m.grandTotal) &&
      inv.taxBreakdown.length && inv.taxBreakdown.every(t => t.categoryCode === 'O' && t.calculatedAmount === 0)) {
    addPass('BR-CO-15', 'Netto entspricht Brutto bei nicht steuerbaren Umsätzen ohne ausgewiesene Steuersumme');
  } else if (m.taxBasisTotal !== null && m.taxTotal !== null && m.grandTotal !== null) {
    const expectedGrand = round2(m.taxBasisTotal + m.taxTotal);
    if (!sameCents(expectedGrand, m.grandTotal)) {
      addError(
        'BR-CO-15',
        'BT-112 Rechnungs-Bruttobetrag',
        'Netto + MwSt stimmt nicht mit Brutto überein',
        `Netto (${formatMoneyDE(m.taxBasisTotal, inv.currency)}) + MwSt (${formatMoneyDE(m.taxTotal, inv.currency)}) = ${formatMoneyDE(expectedGrand, inv.currency)}, ausgewiesener Bruttobetrag ist jedoch ${formatMoneyDE(m.grandTotal, inv.currency)}.`,
        `Prüfen Sie Netto und Steuer. Daraus ergibt sich ein Bruttobetrag (BT-112) von ${expectedGrand.toFixed(2)} ${inv.currency}. Anzahlungen und Rundung wirken sich erst auf BT-115 aus.`
      );
    } else {
      addPass(
        'BR-CO-15',
        `Netto + MwSt = Brutto (${formatMoneyDE(m.taxBasisTotal, inv.currency)} + ${formatMoneyDE(m.taxTotal, inv.currency)} = ${formatMoneyDE(m.grandTotal, inv.currency)})`
      );
    }
  } else {
    addError(
      'BR-CO-15',
      'BG-22 Gesamtsummen',
      'Unvollständige Summenfelder im XML',
      'Netto, Steuer oder Brutto fehlen oder sind in der Rechnungswährung nicht eindeutig.',
      'Prüfen Sie die Summen und die Währung der Steuerangabe im Original.'
    );
  }

  const manual = manualBookingReason(inv);
  if (manual) {
    addWarn('DATEV-MANUELL', 'Kontierung', 'Manuelle Kontierung erforderlich',
      manual + ' Der Beleg bleibt außerhalb des DATEV-Stapels.',
      'Prüfen Sie den Vorgang gesondert. Automatisch vorbelegt werden nur Rechnungen (380) und passende Gutschriften (381) mit positiven EUR-Beträgen, Kategorie S und 7 oder 19 Prozent.');
  }
  // BR-CO-16: BT-115 = BT-112 - BT-113 + BT-114.
  if (!Number.isFinite(m.duePayable)) {
    addError('BR-CO-16', 'BT-115 Fälliger Zahlbetrag', 'Zahlbetrag fehlt',
      'Der fällige Betrag fehlt oder ist keine Zahl.', 'Prüfen Sie DuePayableAmount (CII) oder PayableAmount (UBL).');
  } else if (m.grandTotal !== null) {
    const expectedDue = round2(m.grandTotal - (m.prepaidAmount || 0) + (m.roundingAmount || 0));
    if (!sameCents(expectedDue, m.duePayable)) {
      addError(
        'BR-CO-16',
        'BT-115 Fälliger Zahlbetrag',
        'Zahlbetrag passt nicht zu Brutto, Anzahlung und Rundung',
        `Brutto (${formatMoneyDE(m.grandTotal, inv.currency)}) - Anzahlung (${formatMoneyDE(m.prepaidAmount || 0, inv.currency)}) + Rundung (${formatMoneyDE(m.roundingAmount || 0, inv.currency)}) = ${formatMoneyDE(expectedDue, inv.currency)} ≠ Zahlbetrag (${formatMoneyDE(m.duePayable, inv.currency)}).`,
        `Prüfen Sie die Anzahlung und den Rundungsbetrag. Rechnerisch ergeben sich ${expectedDue.toFixed(2)} ${inv.currency}.`
      );
    } else {
      addPass('BR-CO-16', `Fälliger Zahlbetrag plausibel (${formatMoneyDE(m.duePayable, inv.currency)})`);
    }
  }

  return {
    valid: errors.length === 0,
    errorCount: errors.length,
    warningCount: warnings.length,
    passedCount: passed.length,
    errors,
    warnings,
    passed,
  };
}

// ============================================================================
// 6. ZUGFeRD-Trojaner-Check (Visible PDF Layer vs. Binding Embedded XML)
// ============================================================================

export function runTrojanerCheck(pdfInfo, invoice) {
  if (!pdfInfo || !pdfInfo.isPdf) {
    return {
      status: 'N/A',
      alerts: [],
      comparisons: [],
      summary: 'Reine XML-Datei ohne PDF-Sichtebene — kein PDF-vs-XML-Abgleich erforderlich.',
    };
  }

  const vf = pdfInfo.visibleFacts || {};
  const alerts = [];
  const comparisons = [];

  // 1. Compare IBAN
  const xmlIban = (invoice.payment.iban || '').replace(/\s+/g, '').toUpperCase();
  const pdfIbans = vf.visibleIbans || [];
  if (pdfIbans.length > 1 || invoice.payment.ibans?.length > 1) {
    const banks = invoice.payment.ibans?.length ? invoice.payment.ibans : xmlIban ? [xmlIban] : [];
    const formatBanks = items => items.length > 1 ? items.length + ' verschiedene IBANs' :
      items.length ? formatIbanSpaced(items[0]) : 'Nicht erkannt';
    comparisons.push({
      key: 'iban', label: 'Zahlungs-IBAN nicht eindeutig',
      pdfValue: formatBanks(pdfIbans), xmlValue: formatBanks(banks), match: null, severity: 'info',
    });
  } else if (xmlIban && pdfIbans.length > 0) {
    const ibanMatch = pdfIbans.includes(xmlIban);
    comparisons.push({
      key: 'iban',
      label: 'Zahlungs-IBAN',
      pdfValue: formatIbanSpaced(ibanMatch ? xmlIban : pdfIbans[0]),
      xmlValue: formatIbanSpaced(xmlIban),
      match: ibanMatch,
      severity: ibanMatch ? 'ok' : 'critical',
    });
    if (!ibanMatch) {
      alerts.push({
        code: 'TROJANER_IBAN_MISMATCH',
        severity: 'critical',
        title: 'Die Zahlungs-IBAN in PDF und XML weicht ab',
        pdfValue: formatIbanSpaced(pdfIbans[0]),
        xmlValue: formatIbanSpaced(xmlIban),
        message: `Der PDF-Text enthält ${formatIbanSpaced(pdfIbans[0])}. Im XML steht ${formatIbanSpaced(xmlIban)}.`,
        fixHint:
          'Bitte klären Sie die Abweichung vor einer Zahlung direkt mit dem Absender über einen bekannten Kontaktweg.',
      });
    }
  } else if (xmlIban || pdfIbans.length > 0) {
    comparisons.push({
      key: 'iban',
      label: 'Zahlungs-IBAN',
      pdfValue: pdfIbans[0] ? formatIbanSpaced(pdfIbans[0]) : 'Nicht im PDF-Text erkannt',
      xmlValue: xmlIban ? formatIbanSpaced(xmlIban) : 'Nicht im XML',
      match: null,
      severity: 'info',
    });
  }

  // A deposit or rounding can separate BT-112 (gross) from BT-115 (amount due).
  // Compare like fields. Multiple inconsistent values under the same label require review.
  const primary = vf.visibleGrandTotal;
  const candidates = primary?.isLabeledTotal ? [primary] : [];
  for (const other of vf.visibleAmounts || []) {
    if (other.isLabeledTotal && primary?.isLabeledTotal && other.line !== primary.line) candidates.push(other);
  }
  const amountFor = t => t?.amountKind === 'due' ? invoice.monetary.duePayable : invoice.monetary.grandTotal;
  const byLine = new Map(), byField = new Map();
  let ambiguous = false;
  for (const t of vf.visibleAmounts || []) {
    if (!t.isLabeledTotal) continue;
    if (byLine.has(t.line) && !sameCents(byLine.get(t.line), t.value)) ambiguous = true;
    byLine.set(t.line, t.value);
  }
  for (const t of candidates) {
    if (t.value < 0 && !(amountFor(t) < 0)) ambiguous = true;
    if (byField.has(t.amountKind) && !sameCents(byField.get(t.amountKind), t.value)) ambiguous = true;
    byField.set(t.amountKind, t.value);
  }
  const pdfTotal = candidates.find(t => !sameCents(t.value, amountFor(t))) ||
    candidates.find(t => t.amountKind === 'due') || primary;
  const xmlTotal = amountFor(pdfTotal);
  const label = pdfTotal?.amountKind === 'due' ? 'Zahlbetrag (BT-115)' : 'Bruttobetrag (BT-112)';
  if (!ambiguous && Number.isFinite(xmlTotal) && Number.isFinite(pdfTotal?.value) && pdfTotal.isLabeledTotal) {
    const amountMatch = sameCents(pdfTotal.value, xmlTotal);
    const diff = round2(xmlTotal - pdfTotal.value);

    comparisons.push({
      key: 'amount',
      label,
      pdfValue: formatMoneyDE(pdfTotal.value, invoice.currency),
      xmlValue: formatMoneyDE(xmlTotal, invoice.currency),
      diffValue: diff === 0 ? formatMoneyDE(0, invoice.currency) : `${diff > 0 ? '+' : ''}${formatMoneyDE(diff, invoice.currency)}`,
      match: amountMatch,
      severity: amountMatch ? 'ok' : 'critical',
    });

    if (!amountMatch) {
      alerts.push({
        code: 'TROJANER_AMOUNT_MISMATCH',
        severity: 'critical',
        title: 'Beträge in PDF und XML weichen ab',
        pdfValue: formatMoneyDE(pdfTotal.value, invoice.currency),
        xmlValue: formatMoneyDE(xmlTotal, invoice.currency),
        message: `${label} im PDF ${formatMoneyDE(pdfTotal.value, invoice.currency)}, im XML ${formatMoneyDE(xmlTotal, invoice.currency)} (Differenz: ${diff > 0 ? '+' : ''}${formatMoneyDE(diff, invoice.currency)})!`,
        fixHint:
          'Prüfen Sie insbesondere Anzahlungen, Rundungen und den tatsächlich fälligen Betrag mit dem Absender.',
      });
    }
  } else {
    comparisons.push({
      key: 'amount', label: 'Betrag nicht eindeutig', match: null, severity: 'info',
      pdfValue: 'Kein eindeutiger Gesamtbetrag erkannt',
      xmlValue: Number.isFinite(xmlTotal) ? formatMoneyDE(xmlTotal, invoice.currency) : 'Nicht im XML',
    });
  }

  // A matched gross amount cannot confirm the outstanding balance if the
  // XML declares a deposit or a rounding difference and the PDF omits BT-115.
  const due = invoice.monetary.duePayable;
  const gross = invoice.monetary.grandTotal;
  const missingDue = Number.isFinite(due) && Number.isFinite(gross) && !sameCents(due, gross)
    && !candidates.some(candidate => candidate.amountKind === 'due');
  if (missingDue) comparisons.push({
    key: 'due', label: 'Zahlbetrag (BT-115)', match: null, severity: 'info',
    pdfValue: 'Nicht erkannt', xmlValue: formatMoneyDE(due, invoice.currency),
  });

  // 3. Compare Invoice Number
  if (invoice.id && vf.visibleText) {
    const labels = [...new Set(vf.visibleInvoiceIds || [])];
    const expected = invoice.id.trim().toUpperCase();
    // Only fall back to a complete text cell, never to an arbitrary substring
    // of a bank account, order reference, date or another invoice number.
    const standalone = !labels.length && expected.length >= 3 && !/^\d+$/.test(expected)
      ? vf.visibleLines?.find(l => l.trim().toUpperCase() === expected) : null;
    const pdfInvId = labels.length > 1 ? 'Mehrere Rechnungsnummern' :
      labels[0] || standalone?.trim() || 'Nicht erkannt';
    const idMatch = labels.length === 1 || standalone ? pdfInvId.toUpperCase() === expected : null;
    comparisons.push({
      key: 'invoiceId',
      label: 'Rechnungsnummer',
      pdfValue: pdfInvId,
      xmlValue: invoice.id,
      match: idMatch,
      severity: idMatch === null ? 'info' : idMatch ? 'ok' : 'warning',
    });
    if (labels.length > 1) {
      alerts.push({
        code: 'PDF_INVOICE_ID_AMBIGUOUS', severity: 'warning',
        title: 'Mehrere Rechnungsnummern im PDF-Text',
        message: 'Die ausgelesenen Rechnungsnummern sind nicht eindeutig.',
        fixHint: 'Prüfen Sie die Nummer im Original und im XML. Der Export lässt den Beleg aus.',
      });
    } else if (idMatch === false) {
      alerts.push({
        code: 'TROJANER_INVOICE_ID_MISMATCH',
        severity: 'warning',
        title: 'Abweichende Rechnungsnummer zwischen PDF und XML',
        pdfValue: pdfInvId,
        xmlValue: invoice.id,
        message: `Im PDF-Text steht ${pdfInvId}. Im XML steht ${invoice.id}.`,
        fixHint: 'Prüfen Sie, ob die eingebettete XML-Datei zur Rechnung gehört.',
      });
    }
  }

  // 4. Compare Seller VAT ID
  if (invoice.seller.vatId && vf.visibleVatIds?.length > 0) {
    const xmlVat = invoice.seller.vatId.replace(/\s+/g, '').toUpperCase();
    const vatMatch = vf.visibleVatIds.includes(xmlVat);
    comparisons.push({
      key: 'vatId',
      label: 'Verkäufer USt-IdNr.',
      pdfValue: vatMatch ? xmlVat : vf.visibleVatIds[0],
      xmlValue: xmlVat,
      match: vatMatch,
      severity: vatMatch ? 'ok' : 'warning',
    });
    if (!vatMatch) {
      alerts.push({
        code: 'TROJANER_VAT_ID_MISMATCH',
        severity: 'warning',
        title: 'Abweichende USt-IdNr. zwischen PDF und XML',
        pdfValue: vf.visibleVatIds[0],
        xmlValue: xmlVat,
        message: `PDF zeigt USt-IdNr. ${vf.visibleVatIds[0]}, XML nennt ${xmlVat}.`,
        fixHint: 'Prüfen Sie, ob beide Nummern zum Verkäufer gehören. Klären Sie die Abweichung mit dem Absender.',
      });
    }
  }

  // Missing text in a scan is an unknown result. It cannot prove a match.
  const incomplete = missingDue || invoice.payment.ibans?.length > 1 || pdfIbans.length > 1 ||
    comparisons.some(c => c.match === null && (c.key === 'amount' || c.key === 'iban'));
  if (incomplete) alerts.push({
    code: 'PDF_COMPARISON_INCOMPLETE', severity: 'warning',
    title: 'Zahlungsdaten nur teilweise lesbar',
    message: missingDue
      ? 'Im XML weicht der Zahlbetrag vom Brutto ab. Im PDF-Text ist kein eindeutiger Zahlbetrag erkennbar.'
      : 'Betrag oder IBAN lassen sich auf den beiden Ebenen nicht eindeutig vergleichen.',
    fixHint: 'Bitte vergleichen Sie die Angaben direkt im Original. Der automatische Export lässt diesen Beleg aus.',
  });
  const hasCritical = alerts.some((a) => a.severity === 'critical');
  const hasWarn = alerts.some((a) => a.severity === 'warning');
  const status = hasCritical ? 'DANGER' : hasWarn ? 'WARN' : 'SAFE';

  return {
    status,
    incomplete,
    alerts,
    comparisons,
    summary: hasCritical
      ? 'Bitte klären Sie die Zahlungsdaten vor der Buchung. Eine Abweichung allein belegt keine Manipulation.'
      : hasWarn
        ? 'Prüfen Sie die markierten Felder am Original.'
        : 'Übereinstimmende Felder im ausgelesenen PDF-Text und im XML: ' + comparisons.filter(c => c.match === true).map(c => c.label).join(', ') + '.',
  };
}

// ============================================================================
// 7. Complete Single-File Audit Pipeline
// ============================================================================

export async function auditInvoiceFile(fileName, inputBytesOrString) {
  const bytes =
    typeof inputBytesOrString === 'string'
      ? utf8Encoder.encode(inputBytesOrString)
      : inputBytesOrString instanceof Uint8Array
        ? inputBytesOrString
        : new Uint8Array(inputBytesOrString);

  const head = bytesToLatin1(bytes.subarray(0, 16));
  const isPdf = head.includes('%PDF-') || fileName.toLowerCase().endsWith('.pdf');

  let pdfInfo = null;
  let xmlString = '';
  let embeddedFilename = null;

  if (isPdf) {
    pdfInfo = await parsePdfDocument(bytes);
    if (!pdfInfo.primaryXml) {
      return {
        fileName,
        fileSize: bytes.length,
        sourceType: 'PDF',
        documentGuid: generateUuidV4(),
        status: 'FAIL',
        fatalError:
          'Keine lesbare Rechnungs-XML gefunden. Die Datei enthält eventuell einen nicht unterstützten Anhang.',
        pdfInfo,
        invoice: null,
        validation: {
          valid: false,
          errorCount: 1,
          warningCount: 0,
          passedCount: 0,
          errors: [
            {
              code: 'PDF-NO-XML',
              severity: 'error',
              field: 'PDF/A-3 Anhang',
              title: 'Kein eingebettetes E-Rechnungs-XML gefunden',
              message: 'Im PDF wurden keine EmbeddedFile-Streams mit CII- oder UBL-Rechnungsdaten gefunden.',
              fixHint:
                'Prüfen Sie die Anhangliste im PDF-Programm oder fordern Sie die strukturierte Rechnung beim Absender an.',
            },
          ],
          warnings: [],
          passed: [],
        },
        trojanCheck: {
          status: 'N/A',
          alerts: [],
          comparisons: [],
          summary: 'Kein XML zum Abgleich vorhanden.',
        },
      };
    }
    xmlString = pdfInfo.primaryXml.xml;
    embeddedFilename = pdfInfo.primaryXml.filename;
  } else {
    xmlString = utf8Decoder.decode(bytes);
  }

  const invoice = parseEInvoiceXml(xmlString);
  const validation = validateInvoiceRules(invoice);
  if (pdfInfo?.embeddedXmls.length > 1) {
    validation.errors.push({
      code: 'PDF-MULTIPLE-XML', severity: 'error', field: 'PDF-Anhänge',
      title: 'Mehrere mögliche Rechnungsdateien im PDF',
      message: 'Die Vorschau zeigt nur einen der XML-Anhänge. Die Zuordnung ist unklar.',
      fixHint: 'Klären Sie mit dem Absender, welcher Datensatz zur Rechnung gehört. Der Export bleibt gesperrt.',
    });
    validation.valid = false;
    validation.errorCount = validation.errors.length;
  }
  const trojanCheck = runTrojanerCheck(pdfInfo, invoice);

  let status = 'PASS';
  if (trojanCheck.status === 'DANGER') status = 'TROJANER';
  else if (!validation.valid) status = 'FAIL';
  else if (trojanCheck.status === 'WARN' || validation.warningCount > 0) status = 'WARN';

  return {
    fileName,
    fileSize: bytes.length,
    sourceType: isPdf ? 'PDF mit Rechnungs-XML' : `XML (${invoice.syntax})`,
    embeddedFilename,
    documentGuid: generateUuidV4(),
    status,
    fatalError: null,
    pdfInfo,
    invoice,
    validation,
    trojanCheck,
  };
}

// ============================================================================
// 8. DATEV EXTF_Buchungsstapel.csv Generator (Format 700, v13, 125 Columns)
// ============================================================================

function datevQuote(str, maxLen = null) {
  let clean = String(str ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/;/g, ',')
    .trim();
  if (maxLen && clean.length > maxLen) clean = clean.slice(0, maxLen).trim();
  return `"${clean.replace(/"/g, '""')}"`;
}

function formatDatevAmount(val) {
  return Math.abs(round2(val)).toFixed(2).replace('.', ',');
}

function formatDatevDDMM(isoDate) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return `${isoDate.slice(8, 10)}${isoDate.slice(5, 7)}`;
  }
  return '0112';
}

function formatDatevDDMMYY(isoDate) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return `${isoDate.slice(8, 10)}${isoDate.slice(5, 7)}${isoDate.slice(2, 4)}`;
  }
  return '';
}

function manualBookingReason(invoice) {
  const { typeCode, syntax, documentKind, taxBreakdown: groups } = invoice;
  if (!['380', '381'].includes(typeCode) || (syntax === 'UBL' &&
      (documentKind === 'CreditNote') !== (typeCode === '381'))) {
    const label = ({ '384': 'Korrekturrechnung', '389': 'Gutschriftverfahren', '877': 'Bau-Schlussrechnung' })[typeCode];
    return typeCode
      ? `Belegart ${typeCode}${typeof label === 'string' ? ' (' + label + ')' : ''} erfordert eine eigene Buchungsentscheidung.`
      : 'Die Belegart ist unbekannt.';
  }
  if (/kosit:(?:extension:xrechnung|xrechnung:cvd)/i.test(invoice.profileId)) {
    return 'Dieses erweiterte XRechnungsprofil benötigt zusätzliche Prüfungen.';
  }
  if (invoice.currency !== 'EUR') return 'Die Rechnungswährung ist nicht EUR.';
  if (!invoice.seller.vatId && !invoice.seller.taxNumber && !invoice.hasTaxRepresentative) {
    return 'Steuerkennung und Steuervertretung sind ungeklärt.';
  }
  if (!groups?.length || groups.some(g => g.categoryCode !== 'S' || ![7,19].includes(g.rate))) {
    return 'Die Steueraufteilung liegt außerhalb der unterstützten Standardfälle.';
  }
  if (invoice.lines.some(l => (l.taxCategory && l.taxCategory !== 'S') ||
      (l.taxRate !== null && !groups.some(g => g.rate === l.taxRate))) ||
      invoice.extraTaxCategories?.some(c => c !== 'S')) {
    return 'Die Steuerangaben der Positionen, Rabatte oder Zuschläge passen nicht zur Steueraufteilung.';
  }
  if (groups.some(g => g.basisAmount <= 0 || !Number.isFinite(g.calculatedAmount) ||
      !sameCents(round2(g.basisAmount * g.rate / 100), g.calculatedAmount)) ||
      !sameCents(groups.reduce((sum,g) => sum + g.basisAmount + g.calculatedAmount, 0), invoice.monetary.grandTotal)) {
    return 'Bitte prüfen Sie Vorzeichen und Centdifferenzen je Steuersatz.';
  }
  return null;
}

function selectAccountsAndBu(rate, skr = '03', direction = 'incoming', customAccount = null) {
  const r = round2(rate);
  if (r !== 19 && r !== 7) throw new RangeError('Manuelle Kontierung erforderlich.');
  if (direction === 'outgoing') {
    // Ausgangsrechnung: Debitor 10000 an Erlöskonto
    const revAccount = skr === '04' ? (r === 19 ? '4400' : '4300') : (r === 19 ? '8400' : '8300');
    const bu = r === 19 ? '3' : '2';
    return { konto: '10000', gegenkonto: customAccount || revAccount, bu };
  }

  // Eingangsrechnung: Aufwandskonto (kein Automatik-Konto) an Kreditor 70000
  // Vorschläge für Standardfälle. Kontierung vor Übernahme prüfen.
  let expAccount;
  if (customAccount) {
    expAccount = String(customAccount);
  } else if (skr === '04') {
    expAccount = '6300';
  } else {
    // SKR03
    expAccount = '4980';
  }
  const bu = r === 19 ? '9' : '8';
  return { konto: expAccount, gegenkonto: '70000', bu };
}

// Apply exactly the same decision to the preview, CSV, attachments, and report.
// The optional PDF/XML exception does not waive validation or parse errors.
export function datevExclusionReason(result, options = {}) {
  if (!result?.invoice || result.fatalError || result.validation?.valid !== true ||
      result.validation.errorCount > 0) return 'invalid';
  if (result.trojanCheck?.incomplete || result.trojanCheck?.alerts?.some(a =>
      ['TROJANER_INVOICE_ID_MISMATCH','PDF_INVOICE_ID_AMBIGUOUS','TROJANER_VAT_ID_MISMATCH'].includes(a.code)))
    return 'unverified';
  if (manualBookingReason(result.invoice)) return 'manual';
  if (result.status === 'TROJANER' || result.trojanCheck?.status === 'DANGER') {
    return options.includeUnsafe === true && result.status === 'TROJANER' ? null : 'mismatch';
  }
  return result.status === 'PASS' || result.status === 'WARN' ? null : 'invalid';
}

// Different containers can contain the very same invoice, e.g. a PDF and
// the XML separately. Never let file order select the winner. The comparison
// is batch-local and intentionally does not store a purchase history.
export function planDatevBatch(audits, options = {}) {
  const norm = text => String(text ?? '').normalize('NFKC').trim().replace(/\s+/g,' ').toUpperCase();
  const reasons = new Map(), groups = new Map(), duplicates = new Map(), periods = new Set();
  for (const audit of audits) {
    reasons.set(audit, datevExclusionReason(audit, options));
    const inv = audit?.invoice;
    if (!inv?.seller?.name || !inv.id || !validIsoDate(inv.issueDate)) continue;
    const key = JSON.stringify([norm(inv.seller.name), norm(inv.id), inv.issueDate]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(audit);
  }
  for (const group of groups.values()) {
    if (group.length > 1) {
      for (const audit of group) {
        duplicates.set(audit, group);
        // Keep the original error for an invalid or otherwise excluded copy.
        if (!reasons.get(audit)) reasons.set(audit, 'duplicate');
      }
    }
  }
  // The CSV header is based on one calendar year and each row stores only DDMM.
  for (const audit of audits) {
    if (!reasons.get(audit)) periods.add(audit.invoice.issueDate.slice(0, 4));
  }
  const years = [...periods].sort();
  const requested = String(options.calendarYear || '');
  const year = requested ? (periods.has(requested) ? requested : '') : years.length === 1 ? years[0] : '';
  const exportable = [];
  for (const audit of audits) {
    if (reasons.get(audit)) continue;
    if (audit.invoice.issueDate.slice(0,4) !== year) reasons.set(audit, 'period');
    else exportable.push(audit);
  }
  const count = code => audits.filter(audit => reasons.get(audit) === code).length;
  return { exportable, reasons, duplicates, years, year,
    counts: {
      skippedTrojanerCount: count('mismatch'), skippedInvalidCount: count('invalid'),
      skippedManualCount: count('manual'), skippedUnverifiedCount: count('unverified'),
      skippedDuplicateCount: count('duplicate'), skippedPeriodCount: count('period'),
    },
  };
}

export function generateDatevExtf(auditResults, options = {}) {
  const skr = options.skr === '04' ? '04' : '03';
  const beraterNr = String(options.beraterNr || '1001').replace(/\D/g, '') || '1001';
  const mandantenNr = String(options.mandantenNr || '1').replace(/\D/g, '') || '1';
  const direction = options.direction === 'outgoing' ? 'outgoing' : 'incoming';
  const { exportable, counts, years, year } = planDatevBatch(auditResults, options);

  const now = new Date();
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  const createdTs =
    `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}` +
    `${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}000`;

  // Derive fiscal period from invoices
  const dates = exportable
    .map((r) => r.invoice.issueDate)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  const minDate = dates[0] || `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-01`;
  const maxDate = dates[dates.length - 1] || minDate;
  const wjBeginn = `${minDate.slice(0, 4)}0101`;
  const datumVon = minDate.replace(/-/g, '');
  const datumBis = maxDate.replace(/-/g, '');

  // Line 1: EXACTLY 31 EXTF Metadata Header Fields (Format 700, Version 13)
  const metaHeader = [
    '"EXTF"',                   // 1  Format
    '700',                      // 2  Versionsnummer
    '21',                       // 3  Datenkategorie (21 = Buchungsstapel)
    '"Buchungsstapel"',         // 4  Formatname
    '13',                       // 5  Formatversion
    createdTs,                  // 6  Erzeugt am
    '',                         // 7  Importiert
    '"BT"',                     // 8  Herkunft
    '""',                       // 9  Exportiert von
    '""',                       // 10 Importiert von
    beraterNr,                  // 11 Beraternummer
    mandantenNr,                // 12 Mandantennummer
    wjBeginn,                   // 13 WJ-Beginn
    '4',                        // 14 Sachkontenlänge
    datumVon,                   // 15 Datum von
    datumBis,                   // 16 Datum bis
    datevQuote(options.batchName || 'BelegTresor E-Rechnungen', 30), // 17 Bezeichnung
    '""',                       // 18 Diktatkürzel
    '1',                        // 19 Buchungstyp (1 = Fibu)
    '0',                        // 20 Rechnungslegungszweck
    '0',                        // 21 Festschreibung
    '"EUR"',                    // 22 WKZ
    '',                         // 23 reserviert
    '""',                       // 24 Derivatskennzeichen
    '',                         // 25 reserviert
    '',                         // 26 reserviert
    `"${skr}"`,                 // 27 SKR ("03" / "04")
    '',                         // 28 Branchenlösungs-Id
    '',                         // 29 reserviert
    '""',                       // 30 reserviert
    datevQuote('BelegTresor ' + ENGINE_VERSION.split('.').slice(0, 2).join('.'), 16), // 31 Anwendungsinformation
  ];

  // Line 2: EXACTLY 125 Column Names
  const colHeaderLine = DATEV_EXTF_COLUMNS.join(';');

  // Data Rows (each EXACTLY 125 fields)
  const dataLines = [];
  const entries = [];

  for (const res of exportable) {
    const inv = res.invoice;
    const isCredit = inv.typeCode === '381';
    const sh = isCredit ? 'H' : 'S';

    // Split booking by VAT rate if multiple tax rates exist
    const buckets = inv.taxBreakdown.map(tb => ({
      rate:tb.rate, gross:round2(tb.basisAmount+tb.calculatedAmount),
    }));

    for (let bucketIdx = 0; bucketIdx < buckets.length; bucketIdx++) {
      const bucket = buckets[bucketIdx];
      if (!bucket.gross || bucket.gross <= 0) continue;
      const defaults = selectAccountsAndBu(
        bucket.rate,
        skr,
        direction,
        options.defaultAccount || null
      );
      const defaultBookingText = `${inv.seller.name || 'Lieferant'} ${inv.id || ''}`.trim();
      const rowKey = `${res.documentGuid}:${bucketIdx}`;
      const rowOverride =
        options.rowOverrides instanceof Map
          ? options.rowOverrides.get(rowKey) || options.rowOverrides.get(res.fileName)
          : options.rowOverrides?.[rowKey] || options.rowOverrides?.[res.fileName];

      const cleanAccount = (val, fallback) => {
        const digits = String(val ?? '').replace(/\D/g, '').slice(0, 8);
        return digits || fallback;
      };
      const konto = cleanAccount(rowOverride?.konto, defaults.konto);
      const gegenkonto = cleanAccount(rowOverride?.gegenkonto, defaults.gegenkonto);
      const bu = defaults.bu;
      const bookingText =
        rowOverride && typeof rowOverride.buchungstext === 'string' && rowOverride.buchungstext.trim() !== ''
          ? rowOverride.buchungstext.trim()
          : defaultBookingText;

      const row = new Array(DATEV_EXTF_COLUMNS.length).fill('');

      row[0] = formatDatevAmount(bucket.gross);           // 1  Umsatz
      row[1] = `"${sh}"`;                                 // 2  Soll/Haben
      row[2] = `"${inv.currency || 'EUR'}"`;              // 3  WKZ Umsatz
      row[6] = konto;                                     // 7  Konto
      row[7] = gegenkonto;                                // 8  Gegenkonto
      row[8] = datevQuote(bu, 4);                                        // 9  BU-Schlüssel
      row[9] = formatDatevDDMM(inv.issueDate);            // 10 Belegdatum (DDMM)
      row[10] = datevQuote(inv.id || res.fileName, 36);   // 11 Belegfeld 1
      row[11] = inv.dueDate ? datevQuote(formatDatevDDMMYY(inv.dueDate), 12) : ''; // 12 Belegfeld 2
      row[13] = datevQuote(bookingText, 60);              // 14 Buchungstext
      row[19] = datevQuote(`BEDI "${res.documentGuid}"`); // 20 Beleglink (links to document.xml GUID!)
      // A seller's VAT ID is not a destination VAT ID. Never guess a service
      // date or its tax period from the invoice date. Keep the 103 slot empty.
      row[101] = '"BT"';
      row[102] = '""';
      row[113] = '0';

      dataLines.push(row.join(';'));
      entries.push({
        rowKey,
        fileName: res.fileName,
        documentGuid: res.documentGuid,
        umsatz: row[0],
        sh,
        wkz: inv.currency || 'EUR',
        konto,
        gegenkonto,
        bu,
        belegdatum: row[9],
        belegfeld1: inv.id || res.fileName,
        buchungstext: bookingText.slice(0, 60),
        defaultKonto: defaults.konto,
        defaultGegenkonto: defaults.gegenkonto,
        defaultBuchungstext: defaultBookingText.slice(0, 60),
        taxRate: bucket.rate,
        skr,
      });
    }
  }

  const csvText = [metaHeader.join(';'), colHeaderLine, ...dataLines].join('\r\n') + '\r\n';
  const csvBytes = encodeWin1252(csvText);

  return {
    csvText,
    csvBytes,
    headerFieldsCount: metaHeader.length,
    columnCount: DATEV_EXTF_COLUMNS.length,
    rowCount: dataLines.length,
    ...counts,
    years,
    year,
    previewRows: entries.slice(0, 3),
    entries,
  };
}

// ============================================================================
// 9. Zero-Dependency IEEE 802.3 CRC-32 & Store-ZIP Builder + DATEV document.xml v6
// ============================================================================

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  return { dosDate, dosTime };
}

/**
 * Build a 100% standards-compliant ZIP archive (method 0 = STORE, UTF-8 names, valid CRC-32).
 * Verified against Python zipfile.ZipFile.testzip().
 */
export function buildStoreZip(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const now = new Date();
  const { dosDate, dosTime } = dosDateTime(now);

  for (const file of files) {
    const nameBytes = utf8Encoder.encode(file.name);
    const data = file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data);
    const checksum = crc32(data);

    // Local File Header (30 bytes + name)
    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true); // signature
    lv.setUint16(4, 20, true);         // version needed 2.0
    lv.setUint16(6, 0x0800, true);     // UTF-8 filename flag
    lv.setUint16(8, 0, true);          // method 0 = STORE
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);         // extra length
    lfh.set(nameBytes, 30);

    // Central Directory Header (46 bytes + name)
    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true); // signature
    cv.setUint16(4, 20, true);         // version made by
    cv.setUint16(6, 20, true);         // version needed
    cv.setUint16(8, 0x0800, true);     // UTF-8 flag
    cv.setUint16(10, 0, true);         // method STORE
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);         // extra len
    cv.setUint16(32, 0, true);         // comment len
    cv.setUint16(34, 0, true);         // disk start
    cv.setUint16(36, 0, true);         // internal attrs
    cv.setUint32(38, 0, true);         // external attrs
    cv.setUint32(42, offset, true);    // relative offset of local header
    cdh.set(nameBytes, 46);

    localParts.push(lfh, data);
    centralParts.push(cdh);
    offset += lfh.length + data.length;
  }

  const centralOffset = offset;
  let centralSize = 0;
  for (const part of centralParts) centralSize += part.length;

  // End of Central Directory Record (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, centralOffset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + centralSize + eocd.length;
  const archive = new Uint8Array(totalSize);
  let pos = 0;
  for (const part of localParts) {
    archive.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    archive.set(part, pos);
    pos += part.length;
  }
  archive.set(eocd, pos);
  return archive;
}

function escapeXmlAttr(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sanitizeZipFilename(name, idx) {
  const clean = String(name || `beleg_${idx + 1}.pdf`)
    .replace(/^.*[\\/]/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_');
  return clean || `beleg_${idx + 1}.pdf`;
}

export function buildDatevBelegpaketZip(auditResults, rawFilesByName, options = {}) {
  const { exportable } = planDatevBatch(auditResults, options);
  if (!exportable.length) throw new Error('Keine exportfähigen Belege für das Belegpaket.');
  const extf = generateDatevExtf(auditResults, options);
  const nowIso = new Date().toISOString().slice(0, 19);

  const zipEntries = [];
  const usedNames = new Set(['document.xml', 'extf_buchungsstapel.csv']);
  if (new Set(auditResults.map(a => a.fileName)).size !== auditResults.length) {
    throw new Error('Dateinamen müssen für das Belegpaket eindeutig sein.');
  }
  const docXmlBlocks = [];

  for (let i = 0; i < exportable.length; i++) {
    const res = exportable[i];
    let safeName = sanitizeZipFilename(res.fileName, i);
    while (usedNames.has(safeName.toLowerCase())) {
      safeName = `${i + 1}_${safeName}`;
    }
    usedNames.add(safeName.toLowerCase());

    const rawBytes =
      rawFilesByName instanceof Map ? rawFilesByName.get(res.fileName) : rawFilesByName?.[res.fileName];
    if (!rawBytes?.byteLength) throw new Error('Originaldatei für das Belegpaket fehlt.');
    zipEntries.push({
      name: safeName,
      data: rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes),
    });

    // Document_v060.xsd defines File, not a generic Property extension.
    const type = options.direction === 'outgoing' ? '2' : '1';
    docXmlBlocks.push(
      `    <document guid="${escapeXmlAttr(res.documentGuid)}" type="${type}">\n` +
      `      <extension xsi:type="File" name="${escapeXmlAttr(safeName)}"/>\n` +
      '    </document>'
    );
  }

  const documentXml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<archive xmlns="http://xml.datev.de/bedi/tps/document/v06.0"\n` +
    `         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"\n` +
    `         version="6.0"\n` +
    `         generatingSystem="BelegTresor ${ENGINE_VERSION}">\n` +
    `  <header>\n` +
    `    <date>${nowIso}</date>\n` +
    `    <description>DATEV Belegpaket (EXTF 700 + Belegdateien)</description>\n` +
    `  </header>\n` +
    `  <content>\n` +
    `${docXmlBlocks.join('\n')}\n` +
    `  </content>\n` +
    `</archive>\n`;

  const allEntries = [
    { name: 'document.xml', data: utf8Encoder.encode(documentXml) },
    { name: 'EXTF_Buchungsstapel.csv', data: extf.csvBytes },
    ...zipEntries,
  ];

  const zipBytes = buildStoreZip(allEntries);
  return {
    zipBytes,
    documentXml,
    extf,
    fileNames: allEntries.map((e) => e.name),
    fileCount: allEntries.length,
  };
}

// ============================================================================
// 10. WebCrypto Ed25519 Offline License Verification
// ============================================================================

export async function verifyLicenseKey(
  keyString,
  publicKeySpkiB64 = LICENSE_PUBLIC_KEY_SPKI_B64
) {
  const clean = String(keyString || '').trim();
  if (!clean.startsWith('BTPRO-')) {
    return { valid: false, reason: 'Lizenzschlüssel muss mit „BTPRO-“ beginnen.' };
  }
  const body = clean.slice(6);
  const parts = body.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, reason: 'Ungültiges Lizenzformat (Payload oder Signatur fehlt).' };
  }
  const [payloadB64u, sigB64u] = parts;

  let sigBytes;
  let payloadJsonBytes;
  try {
    sigBytes = base64UrlToBytes(sigB64u);
    payloadJsonBytes = base64UrlToBytes(payloadB64u);
  } catch {
    return { valid: false, reason: 'Ungültige Base64URL-Kodierung im Lizenzschlüssel.' };
  }

  if (sigBytes.length !== 64 || bytesToBase64Url(sigBytes) !== sigB64u) {
    return { valid: false, reason: 'Ed25519-Signatur hat ungültige Länge oder nicht-kanonische Kodierung.' };
  }

  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    return { valid: false, reason: 'WebCrypto SubtleCrypto steht in dieser Umgebung nicht zur Verfügung.' };
  }

  let verified = false;
  try {
    const spkiBytes = base64ToBytes(publicKeySpkiB64);
    const cryptoKey = await subtle.importKey(
      'spki',
      spkiBytes,
      { name: 'Ed25519' },
      false,
      ['verify']
    );
    const signedMsg = utf8Encoder.encode(payloadB64u);
    verified = await subtle.verify('Ed25519', cryptoKey, sigBytes, signedMsg);
  } catch (err) {
    return {
      valid: false,
      reason: `Kryptografische Ed25519-Prüfung fehlgeschlagen: ${err?.message || err}`,
    };
  }

  if (!verified) {
    return { valid: false, reason: 'Kryptografische Ed25519-Signatur ungültig (manipulierter Schlüssel).' };
  }

  let payload;
  try {
    payload = JSON.parse(utf8Decoder.decode(payloadJsonBytes));
  } catch {
    return { valid: false, reason: 'Lizenz-Payload ist kein gültiges JSON.' };
  }

  // Public test credentials from early releases must not confer paid access.
  // Match only those exact, signed payloads, never names, prefixes or purchase dates.
  const retired = [
    '55ee79db1d2cdafde0d6b1d9456fb13eb9202cacb699c9fe4454b11973f71a53',
  ];
  const fingerprint = new Uint8Array(await globalThis.crypto.subtle.digest(
    'SHA-256', new TextEncoder().encode(payloadB64u)
  ));
  if (retired.includes(Array.from(fingerprint, octet => octet.toString(16).padStart(2, '0')).join(''))) {
    return { valid: false, reason: 'Dieser öffentliche Testschlüssel ist keine Kauflizenz. Bitte aktivieren Sie Ihren Kauf.', payload: null };
  }

  if (payload.plan !== 'pro') {
    return { valid: false, reason: 'Schlüssel enthält keine gültige Pro-Berechtigung.' };
  }

  if (payload.exp) {
    const expDate = new Date(`${payload.exp}T23:59:59Z`);
    if (Number.isFinite(expDate.getTime()) && expDate.getTime() < Date.now()) {
      return { valid: false, reason: `Lizenz abgelaufen am ${payload.exp}.`, payload };
    }
  }

  return { valid: true, payload };
}
