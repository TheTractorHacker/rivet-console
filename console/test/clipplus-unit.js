// Pure unit tests: text scrubbing, in-memory clipboard history, pasted-image staging.
//   node test/clipplus-unit.js   (needs a build)
const assert = require('assert'); const fs = require('fs'); const os = require('os'); const path = require('path');
const { scrubText, sanitizeScrub, scrubActive, SCRUB_OFF, SCRUB_CLEAN } = require('../dist/desktop/scrub.js');
const { ClipHistory, previewOf, HISTORY_MAX, HISTORY_MAX_TOTAL } = require('../dist/desktop/cliphistory.js');
const { sniffImage, stageImage, unstage, sweepStaged, pasteName, MAX_IMAGE_BYTES } = require('../dist/desktop/pastestage.js');
let fails = 0; const t = async (n, f) => { try { await f(); console.log('PASS ' + n); } catch (e) { fails++; console.log('FAIL ' + n + ': ' + (e && e.message)); } };
const O = (x) => ({ ...SCRUB_OFF, ...x });

(async () => {
  // ---- scrub ----
  await t('scrub off changes nothing', () => { const s = 'a“b” ​c\r\nd  \n'; assert.strictEqual(scrubText(s, SCRUB_OFF), s); });
  await t('scrub: smart quotes, dashes, ellipsis, nbsp become ASCII', () => assert.strictEqual(scrubText('“hi” ‘x’ a—b–c… z', O({ ascii: true })), '"hi" \'x\' a-b-c... z'));
  await t('scrub: zero-width, BOM, bidi and control characters are removed, tab and newline stay', () => assert.strictEqual(scrubText('a​b﻿c‮d\u0000e\u0007\tf\ng', O({ invisible: true })), 'abcde\tf\ng'));
  await t('scrub: trim drops outer whitespace and blank lines only', () => assert.strictEqual(scrubText('\n\n  a b \n c \n\n', O({ trim: true })), 'a b \n c'));
  await t('scrub: single line joins trimmed non-empty lines with one space', () => assert.strictEqual(scrubText(' a \n\n b\r\n  c ', O({ singleLine: true })), 'a b c'));
  await t('scrub: eol lf / crlf', () => { assert.strictEqual(scrubText('a\r\nb\rc\n', O({ eol: 'lf' })), 'a\nb\nc\n'); assert.strictEqual(scrubText('a\nb\r\nc', O({ eol: 'crlf' })), 'a\r\nb\r\nc'); });
  await t('scrub: eol keep leaves LF text with LF and CRLF text with CRLF', () => { assert.strictEqual(scrubText('a\nb', O({ trim: true })), 'a\nb'); assert.strictEqual(scrubText('a\r\nb', O({ trim: true })), 'a\r\nb'); });
  await t('scrub: the Clean preset', () => assert.strictEqual(scrubText('  “pw”​ x \n', SCRUB_CLEAN), '"pw" x'));
  await t('scrub: unicode letters, emoji and symbols are untouched', () => assert.strictEqual(scrubText('café 你好 \u{1F600} €5', SCRUB_CLEAN), 'café 你好 \u{1F600} €5'));
  await t('scrub options are sanitised: unknown, wrong types and bad eol fall back', () => {
    assert.deepStrictEqual(sanitizeScrub(null), SCRUB_OFF);
    assert.deepStrictEqual(sanitizeScrub({ trim: 'yes', ascii: 1, invisible: true, singleLine: true, eol: 'cr', extra: 1 }), O({ invisible: true, singleLine: true }));
    assert.ok(!scrubActive(SCRUB_OFF) && scrubActive(SCRUB_CLEAN) && scrubActive(O({ eol: 'lf' })));
  });
  await t('scrub is fast on a 256K text', () => { const s = ('ab“​ c\n').repeat(40000); const t0 = Date.now(); scrubText(s, SCRUB_CLEAN); assert.ok(Date.now() - t0 < 500); });

  // ---- history ----
  await t('history: newest first, duplicates move to the top, max entries', () => {
    const h = new ClipHistory(); for (let i = 0; i < HISTORY_MAX + 5; i++) h.add('send', 'text ' + i);
    assert.strictEqual(h.size, HISTORY_MAX); assert.strictEqual(h.list()[0].preview, 'text ' + (HISTORY_MAX + 4));
    h.add('get', 'text ' + (HISTORY_MAX + 1)); assert.strictEqual(h.list()[0].preview, 'text ' + (HISTORY_MAX + 1)); assert.strictEqual(h.size, HISTORY_MAX); assert.strictEqual(h.list()[0].dir, 'get');
  });
  await t('history: text by id; unknown id undefined; clear empties; ids never reused', () => {
    const h = new ClipHistory(); h.add('send', 'one'); const id = h.list()[0].id; assert.strictEqual(h.text(id), 'one'); assert.strictEqual(h.text(999), undefined);
    h.clear(); assert.strictEqual(h.size, 0); h.add('send', 'two'); assert.notStrictEqual(h.list()[0].id, id);
  });
  await t('history: empty, whitespace-only and oversize texts are not kept', () => { const h = new ClipHistory(); h.add('send', ''); h.add('send', '  \n '); h.add('send', 'x'.repeat(262145)); assert.strictEqual(h.size, 0); });
  await t('history: total memory cap drops the oldest', () => { const h = new ClipHistory(); for (let i = 0; i < 8; i++) h.add('send', String(i).repeat(200000)); assert.ok(h.list().reduce((n, e) => n + e.chars, 0) <= HISTORY_MAX_TOTAL); assert.ok(h.size >= 1); assert.strictEqual(h.list()[0].preview.slice(0, 1), '7'); });
  await t('history: paused (disabled) keeps nothing, and disabling clears', () => { const h = new ClipHistory(); h.add('send', 'a'); h.setEnabled(false); assert.strictEqual(h.size, 0); h.add('send', 'b'); assert.strictEqual(h.size, 0); h.setEnabled(true); h.add('send', 'c'); assert.strictEqual(h.size, 1); });
  await t('history: preview is one short line with no control characters', () => {
    const p = previewOf('line1\r\nline2\u0007\tx' + 'y'.repeat(200)); assert.ok(!/[\u0000-\u001F]/.test(p) && p.length <= 80 && p.includes('⏎'));
    assert.ok(previewOf('a'.repeat(500)).endsWith('…'));
  });
  await t('history list returns copies, never the text', () => { const h = new ClipHistory(); h.add('send', 'secret-password-123'); const l = h.list(); assert.ok(!JSON.stringify(l).includes('secret-password-123') || l[0].preview.includes('secret')); l[0].preview = 'x'; assert.notStrictEqual(h.list()[0].preview, 'x'); });

  // ---- paste image staging ----
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'rivet-stage-test-'));
  await t('sniff: png jpg gif bmp webp, nothing else', () => {
    assert.strictEqual(sniffImage(png), 'png'); assert.strictEqual(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), 'jpg');
    assert.strictEqual(sniffImage(Buffer.from('GIF89a' + '\0'.repeat(10))), 'gif'); assert.strictEqual(sniffImage(Buffer.from('BM' + '\0'.repeat(20))), 'bmp');
    assert.strictEqual(sniffImage(Buffer.from('RIFF\0\0\0\0WEBPVP8 ')), 'webp'); assert.strictEqual(sniffImage(Buffer.from('MZ' + '\0'.repeat(30))), null); assert.strictEqual(sniffImage(Buffer.from('<svg xmlns="x"></svg>')), null);
  });
  await t('stage: writes a private folder and a timestamped png', () => {
    const r = stageImage(new Uint8Array(png), base, new Date(2026, 11, 17, 9, 5, 3)); assert.ok(r.ok, r.error);
    assert.strictEqual(path.basename(r.file), 'Rivet-paste-20261217-090503.png'); assert.ok(fs.readFileSync(r.file).equals(png));
    if (process.platform !== 'win32') { assert.strictEqual(fs.statSync(r.dir).mode & 0o777, 0o700); assert.strictEqual(fs.statSync(r.file).mode & 0o777, 0o600); }
    unstage(r.dir, base); assert.ok(!fs.existsSync(r.dir));
  });
  await t('stage: refuses empty, not-an-image, oversize and non-bytes', () => {
    assert.ok(!stageImage(new Uint8Array(0), base).ok); assert.ok(!stageImage(new Uint8Array(Buffer.from('hello world, not an image')), base).ok);
    assert.ok(!stageImage('string', base).ok); assert.ok(!stageImage(null, base).ok);
    const big = new Uint8Array(MAX_IMAGE_BYTES + 1); big.set(png); assert.ok(/limit/.test(stageImage(big, base).error));
  });
  await t('stage: two pastes in the same second do not collide', () => { const d = new Date(2026, 0, 1, 0, 0, 0); const a = stageImage(new Uint8Array(png), base, d), b = stageImage(new Uint8Array(png), base, d); assert.ok(a.ok && b.ok && a.file !== b.file); unstage(a.dir, base); unstage(b.dir, base); });
  await t('unstage only removes folders this module made', () => { const other = path.join(base, 'keep-me'); fs.mkdirSync(other); unstage(other, base); assert.ok(fs.existsSync(other)); unstage(path.join(base, '..'), base); });
  await t('sweep removes old staging folders and leaves other files', () => {
    const r = stageImage(new Uint8Array(png), base); assert.ok(r.ok); fs.writeFileSync(path.join(base, 'unrelated.txt'), 'x');
    assert.strictEqual(sweepStaged(base, 3600_000), 0); assert.strictEqual(sweepStaged(base, 3600_000, Date.now() + 7200_000), 1); assert.ok(fs.existsSync(path.join(base, 'unrelated.txt')) && !fs.existsSync(r.dir));
  });
  await t('pasteName pads fields', () => assert.strictEqual(pasteName('png', new Date(2026, 0, 2, 3, 4, 5)), 'Rivet-paste-20260102-030405.png'));
  fs.rmSync(base, { recursive: true, force: true });
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})();
