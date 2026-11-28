// Express 4 does not catch rejected promises from async route handlers. On Node 15+ an
// unhandled rejection terminates the process, so a single failed DB query in a handler
// without try/catch would take the whole backend down. Load this BEFORE any router is
// created: it wraps every route handler so a rejection is passed to next(err) and ends up
// in the global error handler (500 JSON) instead.
const Route = require('express/lib/router/route');
const methods = ['get', 'post', 'put', 'patch', 'delete', 'options', 'head'];

function wrap(fn) {
  if (typeof fn !== 'function' || fn.length === 4) return fn; // leave error handlers alone
  const wrapped = function (req, res, next) {
    try {
      const out = fn.call(this, req, res, next);
      if (out && typeof out.then === 'function') out.catch(next);
      return out;
    } catch (err) { return next(err); }
  };
  Object.defineProperty(wrapped, 'length', { value: fn.length });
  return wrapped;
}

for (const m of [...methods, 'all']) {
  const orig = Route.prototype[m];
  if (typeof orig !== 'function') continue;
  Route.prototype[m] = function (...handlers) {
    return orig.apply(this, handlers.flat(Infinity).map(wrap));
  };
}

process.on('unhandledRejection', (reason) => {
  console.error('[process] unhandled rejection:', reason && reason.stack ? reason.stack : reason);
});
