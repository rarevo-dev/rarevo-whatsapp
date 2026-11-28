// Test-only stand-in for bcryptjs (scrypt). The app uses the real bcryptjs.
const crypto = require('crypto');
async function hash(pw, rounds) { const salt = crypto.randomBytes(8).toString('hex'); return `$test$${salt}$${crypto.scryptSync(String(pw), salt, 32).toString('hex')}`; }
async function compare(pw, h) { const [, , salt, d] = String(h).split('$'); if (!salt) return false; return crypto.timingSafeEqual(Buffer.from(d, 'hex'), crypto.scryptSync(String(pw), salt, 32)); }
module.exports = { hash, compare, hashSync: (p) => { throw new Error('n/a'); }, compareSync: () => false };
