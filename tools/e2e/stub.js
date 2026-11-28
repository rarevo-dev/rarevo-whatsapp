const h = { get: (t, k) => (k === '__isStub' ? true : k === '__esModule' ? true : k === 'then' ? undefined : P), apply: () => P, construct: () => P };
const P = new Proxy(function () {}, h);
module.exports = P;
