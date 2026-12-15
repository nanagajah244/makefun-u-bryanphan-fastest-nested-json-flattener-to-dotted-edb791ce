// Fastest Nested JSON Flattener to Dotted CSV
// One JSON.parse, one flatten pass. Columns are interned in a
// null-prototype map (so __proto__/constructor keys are ordinary),
// each row keeps a flat [columnIndex, quotedCell, ...] sparse list,
// then columns are remapped once into JS default-sort order and rows
// are emitted dense or sparse depending on how full they are.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const NEEDS_QUOTE = /[",\n\r]/;

function quote(s) {
  if (!NEEDS_QUOTE.test(s)) return s;
  return '"' + (s.indexOf('"') === -1 ? s : s.replaceAll('"', '""')) + '"';
}

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const id = readdirSync(inDir)[0];
const rowsIn = JSON.parse(readFileSync(inDir + '/' + id, 'utf8'));

const colIndex = Object.create(null); // column name -> provisional index
const cols = []; // provisional index -> column name
const rows = new Array(rowsIn.length); // per row: flat sparse pairs

function walk(obj, prefix, pairs) {
  for (const k in obj) {
    const v = obj[k];
    const name = prefix ? prefix + '.' + k : k;
    const t = typeof v;
    let cell;
    if (t === 'object') {
      if (v === null) cell = '';
      else if (Array.isArray(v)) cell = quote(JSON.stringify(v));
      else { walk(v, name, pairs); continue; }
    } else if (t === 'string') {
      cell = quote(v);
    } else if (t === 'number') {
      cell = '' + v; // same text JSON.stringify writes for finite numbers
    } else {
      cell = v ? 'true' : 'false';
    }
    let idx = colIndex[name];
    if (idx === undefined) {
      idx = cols.length;
      colIndex[name] = idx;
      cols.push(name);
    }
    pairs.push(idx, cell);
  }
}

for (let i = 0; i < rowsIn.length; i++) {
  const pairs = [];
  walk(rowsIn[i], '', pairs);
  rows[i] = pairs;
}

// Remap provisional indices to sorted positions (default sort = UTF-16).
const sorted = cols.slice().sort();
const nCols = sorted.length;
const remap = new Int32Array(nCols);
for (let i = 0; i < nCols; i++) remap[colIndex[sorted[i]]] = i;

const out = [];
out.push(sorted.map(quote).join(',') + '\n');

for (let i = 0; i < rows.length; i++) {
  const pairs = rows[i];
  const n = pairs.length >> 1;
  if (nCols === 0) { out.push('\n'); continue; }
  if (n * 4 >= nCols) {
    // Dense row: fill a full-width array and join once.
    const line = new Array(nCols).fill('');
    for (let j = 0; j < pairs.length; j += 2) line[remap[pairs[j]]] = pairs[j + 1];
    out.push(line.join(',') + '\n');
  } else {
    // Sparse row: sort its few cells by sorted position, then emit
    // comma runs for the empty stretches instead of a wide array.
    const cells = new Array(n);
    for (let j = 0, m = 0; j < pairs.length; j += 2, m++) {
      cells[m] = [remap[pairs[j]], pairs[j + 1]];
    }
    cells.sort((a, b) => a[0] - b[0]);
    const parts = [];
    let prev = 0;
    for (let j = 0; j < n; j++) {
      parts.push(','.repeat(cells[j][0] - prev), cells[j][1]);
      prev = cells[j][0];
    }
    parts.push(','.repeat(n === 0 ? nCols - 1 : nCols - 1 - prev) + '\n');
    out.push(parts.join(''));
  }
}

writeFileSync(outDir + '/' + id.replace(/\.in$/, '.out'), out.join(''));
