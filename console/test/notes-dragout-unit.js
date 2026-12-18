// Pure unit tests: private session notes store and drag-out staging helpers.   node test/notes-dragout-unit.js (needs a build)
const assert = require('assert'); const fs = require('fs'); const os = require('os'); const path = require('path');
const { Notes, cleanNote, NOTES_MAX_CHARS, NOTES_MAX_DEVICES } = require('../dist/notes.js');
const D = require('../dist/files/dragout.js');
let fails = 0; const t = async (n, f) => { try { await f(); console.log('PASS ' + n); } catch (e) { fails++; console.log('FAIL ' + n + ': ' + (e && e.message)); } };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-t-')); const file = path.join(dir, 'sub', 'notes.json');
  await t('cleanNote: non-strings are empty, CRLF becomes LF, control characters go, tab and newline stay, length capped', () => {
    assert.strictEqual(cleanNote(5), ''); assert.strictEqual(cleanNote('a\r\nb\rc\u0000\u0007\td'), 'a\nb\nc\td');
    assert.strictEqual(cleanNote('x'.repeat(NOTES_MAX_CHARS + 50)).length, NOTES_MAX_CHARS);
  });
  await t('notes are saved per device and survive a restart', () => {
    const n = new Notes(file); assert.strictEqual(n.get('node//a'), ''); n.set('node//a', 'fixed the printer'); n.set('node//b', 'b');
    const m = new Notes(file); assert.strictEqual(m.get('node//a'), 'fixed the printer'); assert.strictEqual(m.get('node//b'), 'b'); assert.strictEqual(m.get('node//c'), '');
  });
  await t('the notes file is owner-only on POSIX and no temp file is left', () => {
    if (process.platform !== 'win32') assert.strictEqual(fs.statSync(file).mode & 0o077, 0);
    assert.ok(!fs.existsSync(file + '.tmp'));
  });
  await t('empty or blank notes remove the entry', () => { const n = new Notes(file); n.set('node//a', '   \n'); assert.strictEqual(new Notes(file).get('node//a'), ''); assert.ok(!('node//a' in JSON.parse(fs.readFileSync(file, 'utf8')))); });
  await t('prototype-style keys are harmless', () => { const n = new Notes(file); assert.strictEqual(n.get('__proto__'), ''); assert.strictEqual(n.get('constructor'), ''); n.set('__proto__', 'x'); assert.strictEqual(n.get('__proto__'), 'x'); assert.strictEqual(({}).x, undefined); });
  await t('the oldest devices drop out past the cap', () => { const n = new Notes(path.join(dir, 'many.json')); for (let i = 0; i < NOTES_MAX_DEVICES + 5; i++) n.set('d' + i, 'n' + i); assert.strictEqual(n.get('d0'), ''); assert.strictEqual(n.get('d' + (NOTES_MAX_DEVICES + 4)), 'n' + (NOTES_MAX_DEVICES + 4)); });
  await t('a corrupt notes file is ignored, not fatal', () => { const f = path.join(dir, 'bad.json'); fs.writeFileSync(f, '{nope'); const n = new Notes(f); assert.strictEqual(n.get('x'), ''); n.set('x', 'ok'); assert.strictEqual(new Notes(f).get('x'), 'ok'); });

  await t('drag root is private and named for the sweep; removing it only works on our folders', () => {
    const r = D.makeDragRoot(dir); assert.ok(path.basename(r).startsWith(D.DRAG_PREFIX)); if (process.platform !== 'win32') assert.strictEqual(fs.statSync(r).mode & 0o077, 0);
    fs.mkdirSync(path.join(r, 'p1')); fs.writeFileSync(path.join(r, 'p1', 'f'), 'x'); D.removeDragRoot(r); assert.ok(!fs.existsSync(r));
    const other = path.join(dir, 'keepme'); fs.mkdirSync(other); D.removeDragRoot(other); assert.ok(fs.existsSync(other)); D.removeDragRoot(undefined);
  });
  await t('sweep removes only old drag roots', () => {
    const a = D.makeDragRoot(dir), b = D.makeDragRoot(dir); const old = new Date(Date.now() - 3 * 86400_000); fs.utimesSync(a, old, old);
    const keep = path.join(dir, 'unrelated'); fs.mkdirSync(keep); fs.utimesSync(keep, old, old);
    assert.strictEqual(D.sweepDragRoots(dir), 1); assert.ok(!fs.existsSync(a) && fs.existsSync(b) && fs.existsSync(keep)); D.removeDragRoot(b);
  });
  await t('isDirectChild accepts only direct children', () => { assert.ok(D.isDirectChild('/a/b', '/a/b/c')); assert.ok(!D.isDirectChild('/a/b', '/a/b/c/d')); assert.ok(!D.isDirectChild('/a/b', '/a/b/../x')); assert.ok(!D.isDirectChild('/a/b', '/a/b')); });
  await t('the drag icon is a valid 32x32 PNG', () => { const b = Buffer.from(D.DRAG_ICON_PNG_B64, 'base64'); assert.strictEqual(b.slice(1, 4).toString(), 'PNG'); assert.strictEqual(b.readUInt32BE(16), 32); assert.strictEqual(b.readUInt32BE(20), 32); });
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0);
})();
