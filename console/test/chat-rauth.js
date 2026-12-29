// The page the server opens on a device carries `rauth` (a relay identity with no user). Servers from 1.3.2 require it.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');
module.exports = function rauth() {
  const key = fs.readFileSync(path.join(process.env.TEST_DIR || path.join(os.homedir(), '.cache/bgconsole-test'), 'login-key'), 'utf8').match(/[0-9a-f]{64,}/i)[0];
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', Buffer.from(key, 'hex').subarray(0, 32), iv);
  const enc = Buffer.concat([c.update(JSON.stringify({ nouser: 1, time: Math.floor(Date.now() / 1000) }), 'utf8'), c.final()]);
  return encodeURIComponent(Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64').replace(/\+/g, '@').replace(/\//g, '$'));
};
