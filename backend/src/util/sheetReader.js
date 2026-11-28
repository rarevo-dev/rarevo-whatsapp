// Dependency-free reader for spreadsheet uploads: .xlsx, .csv, .tsv, .txt.
// Returns { headers: string[], rows: Array<Record<header, value>>, sheetName, fileType }.
// Cell values: string, number, boolean, or Date (Excel date cells are turned into
// JS Dates using the cell's number format), so enquiry dates survive the import.
// Legacy .xls (binary) is detected and rejected with a clear message.
const zlib = require('zlib');

class SheetError extends Error { constructor(msg) { super(msg); this.expose = true; this.status = 400; } }

// ── ZIP (enough for .xlsx) ────────────────────────────────────────────────
function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new SheetError('This file is not a valid .xlsx workbook.');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), cmtLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nameLen).toString('utf8');
    const lNameLen = buf.readUInt16LE(local + 26), lExtra = buf.readUInt16LE(local + 28);
    const start = local + 30 + lNameLen + lExtra;
    const data = buf.slice(start, start + csize);
    files[name] = () => (method === 0 ? data : zlib.inflateRawSync(data, { maxOutputLength: 200 * 1024 * 1024 }));
    p += 46 + nameLen + extraLen + cmtLen;
  }
  return files;
}

const XML_ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unxml = (s) => String(s).replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (XML_ENT[e] ?? m));
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`)); return m ? unxml(m[1]) : null; };
const textOf = (xml) => { let out = ''; xml.replace(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g, (_, t) => { out += unxml(t); return ''; }); return out; };

const BUILTIN_DATE_FMTS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
function isDateFormat(code) {
  if (!code) return false;
  const c = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''); // drop literals, colours, escapes
  return /[dmyhs]/i.test(c) && !/^[#0.,%\s]+$/.test(c);
}
// Excel serial (1900 system) → JS Date in UTC, keeping the wall-clock time written in the sheet.
function excelDate(serial) {
  const ms = Math.round((serial - 25569) * 86400 * 1000);
  return new Date(ms);
}

function readXlsx(buf) {
  const files = unzip(buf);
  const get = (n) => (files[n] ? files[n]().toString('utf8') : null);
  const wbXml = get('xl/workbook.xml');
  if (!wbXml) throw new SheetError('This file is not a valid .xlsx workbook.');
  const date1904 = /date1904="(1|true)"/.test(wbXml);
  const firstSheet = (wbXml.match(/<sheet\s[^>]*>/) || [''])[0];
  const sheetName = attr(firstSheet, 'name') || 'Sheet1';
  const rid = attr(firstSheet, 'r:id');
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const rels = get('xl/_rels/workbook.xml.rels');
  if (rels && rid) {
    const rel = (rels.match(new RegExp(`<Relationship[^>]*Id="${rid}"[^>]*>`)) || [''])[0];
    const target = attr(rel, 'Target');
    if (target) sheetPath = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
  }
  const shared = [];
  const ss = get('xl/sharedStrings.xml');
  if (ss) ss.replace(/<si>([\s\S]*?)<\/si>/g, (_, si) => { shared.push(textOf(si)); return ''; });
  // Styles: which cell formats are dates
  const dateStyle = [];
  const st = get('xl/styles.xml');
  if (st) {
    const custom = {};
    st.replace(/<numFmt\s[^>]*>/g, (t) => { custom[attr(t, 'numFmtId')] = attr(t, 'formatCode'); return ''; });
    const xfs = (st.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/) || ['', ''])[1];
    xfs.replace(/<xf\s[^>]*?\/?>/g, (t) => { const id = parseInt(attr(t, 'numFmtId') || '0', 10); dateStyle.push(BUILTIN_DATE_FMTS.has(id) || isDateFormat(custom[id])); return ''; });
  }
  const sheet = get(sheetPath);
  if (!sheet) throw new SheetError('The workbook has no readable first sheet.');
  const grid = [];
  const colIndex = (ref) => { const l = ref.replace(/\d+/g, ''); let n = 0; for (const ch of l) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
  sheet.replace(/<row[^>]*>([\s\S]*?)<\/row>/g, (_, rowXml) => {
    const row = [];
    rowXml.replace(/<c(\s[^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, (m, attrs, inner = '') => {
      const ref = attr(attrs, 'r'); const t = attr(attrs, 't'); const s = parseInt(attr(attrs, 's') || '0', 10);
      const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [null, null])[1];
      let val = null;
      if (t === 's') val = v != null ? shared[parseInt(v, 10)] ?? '' : '';
      else if (t === 'inlineStr') val = textOf(inner);
      else if (t === 'str') val = v != null ? unxml(v) : '';
      else if (t === 'b') val = v === '1';
      else if (t === 'e') val = null;
      else if (v != null) {
        const num = Number(v);
        val = dateStyle[s] && Number.isFinite(num) ? excelDate(date1904 ? num + 1462 : num) : num;
      }
      row[ref ? colIndex(ref) : row.length] = val;
      return '';
    });
    grid.push(row);
    return '';
  });
  return { grid, sheetName, fileType: 'xlsx' };
}

// ── CSV / TSV / TXT ───────────────────────────────────────────────────────
function detectDelimiter(text) {
  const line = text.split(/\r?\n/).find(l => l.trim()) || '';
  const counts = { ',': 0, '\t': 0, ';': 0, '|': 0 };
  let q = false;
  for (const ch of line) { if (ch === '"') q = !q; else if (!q && ch in counts) counts[ch]++; }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][1] > 0 ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] : ',';
}
function readDelimited(buf, delim) {
  let text = buf.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (text.includes('\u0000')) throw new SheetError('This file is not plain text. Upload .xlsx, .csv, .tsv or .txt.');
  const d = delim || detectDelimiter(text);
  const grid = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"' && cell === '') q = true;
    else if (ch === d) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); grid.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); grid.push(row); }
  return { grid, sheetName: null, fileType: d === '\t' ? 'tsv' : 'csv', delimiter: d };
}

function typeOf(name, buf) {
  const n = String(name || '').toLowerCase();
  if (buf.length >= 8 && buf.readUInt32LE(0) === 0xe011cfd0) return 'xls';
  if (buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50) return 'xlsx';
  if (n.endsWith('.xlsx') || n.endsWith('.xlsm')) return 'xlsx';
  if (n.endsWith('.tsv')) return 'tsv';
  if (n.endsWith('.csv') || n.endsWith('.txt')) return 'csv';
  return null;
}

/**
 * @param {Buffer} buf
 * @param {string} filename
 * @param {object} opts { maxRows }
 */
function readSheet(buf, filename, { maxRows = 50000 } = {}) {
  if (!buf || !buf.length) throw new SheetError('The file is empty.');
  const t = typeOf(filename, buf);
  if (t === 'xls') throw new SheetError('Old Excel 97-2003 (.xls) files are not supported. Open it in Excel and "Save as" .xlsx, or export as CSV.');
  if (!t) throw new SheetError('Unsupported file type. Upload .xlsx, .csv, .tsv or .txt.');
  const { grid, sheetName, fileType, delimiter } = t === 'xlsx' ? readXlsx(buf) : readDelimited(buf, t === 'tsv' ? '\t' : null);
  const blank = (v) => v == null || (typeof v === 'string' && v.trim() === '');
  const nonEmpty = [];
  grid.forEach((r, i) => { if (r && r.some(v => !blank(v))) nonEmpty.push(Object.assign(r, { __line: i + 1 })); });
  if (!nonEmpty.length) throw new SheetError('The file has no data.');
  const headerRow = nonEmpty[0];
  const headers = [];
  const seen = {};
  for (let i = 0; i < headerRow.length; i++) {
    let h = blank(headerRow[i]) ? '' : String(headerRow[i] instanceof Date ? headerRow[i].toISOString().slice(0, 10) : headerRow[i]).trim();
    if (!h) { headers.push(null); continue; }
    if (seen[h]) h = `${h} (${++seen[h]})`; else seen[h] = 1;
    headers.push(h);
  }
  if (!headers.some(Boolean)) throw new SheetError('The first row must contain column headers.');
  const data = nonEmpty.slice(1);
  if (data.length > maxRows) throw new SheetError(`Too many rows (${data.length}). The limit is ${maxRows} per import; split the file.`);
  const rows = data.map((r) => {
    const o = { __row: r.__line };
    headers.forEach((h, i) => { if (h) o[h] = blank(r[i]) ? null : (typeof r[i] === 'string' ? r[i].trim() : r[i]); });
    return o;
  });
  return { headers: headers.filter(Boolean), rows, sheetName, fileType, delimiter };
}

module.exports = { readSheet, SheetError, excelDate };
