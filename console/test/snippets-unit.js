// Unit tests: saved terminal snippets store.   node test/snippets-unit.js (needs a build)
const assert = require('assert'); const fs = require('fs'); const os = require('os'); const path = require('path');
const { Snippets, sanitizeSnippets, SNIP_MAX, SNIP_TEXT_MAX } = require('../dist/snippets.js');
let fails = 0; const t = async (n, f) => { try { await f(); console.log('PASS ' + n); } catch (e) { fails++; console.log('FAIL ' + n + ': ' + (e && e.message)); } };
const S = (id, name, text) => ({ id, name, text });
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snip-t-')); const file = path.join(dir, 'x', 'snippets.json');
  await t('good snippets pass; non-arrays and junk give an empty list', () => { assert.deepStrictEqual(sanitizeSnippets([S('a1', 'Disk', 'df -h')]), [S('a1', 'Disk', 'df -h')]); assert.deepStrictEqual(sanitizeSnippets(null), []); assert.deepStrictEqual(sanitizeSnippets([null, 5, 'x', {}]), []); });
  await t('multi-line, control characters, blank, oversize text are refused (not repaired)', () => {
    assert.strictEqual(sanitizeSnippets([S('a', 'n', 'ls\nrm -rf x')]).length, 0); assert.strictEqual(sanitizeSnippets([S('a', 'n', 'ls\rwhoami')]).length, 0);
    assert.strictEqual(sanitizeSnippets([S('a', 'n', 'a\u001b[2Jb')]).length, 0); assert.strictEqual(sanitizeSnippets([S('a', 'n', '   ')]).length, 0);
    assert.strictEqual(sanitizeSnippets([S('a', 'n', 'x'.repeat(SNIP_TEXT_MAX + 1))]).length, 0); assert.strictEqual(sanitizeSnippets([S('a', 'n', 'x'.repeat(SNIP_TEXT_MAX))]).length, 1);
  });
  await t('tabs are kept in commands; names are cleaned and capped; blank names refused', () => {
    assert.strictEqual(sanitizeSnippets([S('a', 'n', 'a\tb')])[0].text, 'a\tb');
    assert.strictEqual(sanitizeSnippets([S('a', ' Disk\nspace ', 'df')])[0].name, 'Disk space'); assert.strictEqual(sanitizeSnippets([S('a', 'n'.repeat(200), 'df')])[0].name.length, 60); assert.strictEqual(sanitizeSnippets([S('a', '  ', 'df')]).length, 0);
  });
  await t('bad or duplicate ids are dropped; the list is capped', () => {
    assert.strictEqual(sanitizeSnippets([S('../x', 'n', 'df'), S('', 'n', 'df'), S(5, 'n', 'df')]).length, 0);
    assert.strictEqual(sanitizeSnippets([S('a', 'n', 'df'), S('a', 'm', 'ls')]).length, 1);
    assert.strictEqual(sanitizeSnippets(Array.from({ length: SNIP_MAX + 20 }, (_, i) => S('i' + i, 'n', 'df'))).length, SNIP_MAX);
  });
  await t('saved to disk owner-only, survives a restart, bad input cannot wipe by accident into invalid state', () => {
    const s = new Snippets(file); assert.deepStrictEqual(s.get(), []); s.set([S('a', 'Disk', 'df -h'), S('b', 'Bad', 'x\ny')]);
    assert.deepStrictEqual(new Snippets(file).get(), [S('a', 'Disk', 'df -h')]); if (process.platform !== 'win32') assert.strictEqual(fs.statSync(file).mode & 0o077, 0); assert.ok(!fs.existsSync(file + '.tmp'));
  });
  await t('a corrupt file is ignored', () => { const f = path.join(dir, 'bad.json'); fs.writeFileSync(f, '[{'); assert.deepStrictEqual(new Snippets(f).get(), []); });
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0);
})();
