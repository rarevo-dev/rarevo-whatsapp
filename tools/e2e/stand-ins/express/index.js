// Records route handlers so the test can call them directly.
function Router() {
  const r = function () {}; r.routes = [];
  for (const m of ['get', 'post', 'put', 'patch', 'delete', 'options', 'use', 'all']) r[m] = (path, ...h) => { r.routes.push({ m, path, h }); return r; };
  r.call = async (m, path, req, resIn) => {
    const route = r.routes.find(x => x.m === m && x.path === path);
    if (!route) throw new Error(`no route ${m} ${path}`);
    let done; const finished = resIn ? resIn.__finished : new Promise(r => { done = r; });
    const res = resIn || { statusCode: 200, body: undefined, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; done(); return this; }, send(b) { this.body = b; done(); return this; }, set() { return this; }, setHeader() {}, end() { done(); return this; } };
    const rq = resIn ? Object.assign(req, { params: req.params || {}, query: req.query || {}, body: req.body || {} }) : { headers: {}, query: {}, params: {}, body: {}, ...req };
    const hs = route.h.filter(h => typeof h === 'function' && !h.__isStub);
    let i = 0;
    const next = async (err) => { if (err) { res.status(err.status || 500).json({ error: err.message }); return; } const h = hs[i++]; if (h) await h(rq, res, next); };
    await next();
    await Promise.race([finished, new Promise(r => setTimeout(r, 20000))]);
    return res;
  };
  return r;
}
module.exports = Object.assign(function () { return Router(); }, { Router, json: () => () => {} });
