// Runs model-written Python for PyRunner, away from the page. Its own
// Content-Security-Policy (next.config.ts) is what allows the Pyodide CDN.
const BASE = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/';
let runtime = null;
let queue = Promise.resolve();
function load() {
  if (!runtime) {
    runtime = import(BASE + 'pyodide.mjs').then((m) => m.loadPyodide({ indexURL: BASE }));
    runtime.catch(() => { runtime = null; });
  }
  return runtime;
}
async function run({ id, src, grabFigure }) {
  const send = (type, value) => self.postMessage({ id, type, value });
  try {
    const py = await load();
    const line = (text) => send('line', text);
    py.setStdout({ batched: line });
    py.setStderr({ batched: line });
    send('phase', 'loading-packages');
    await py.loadPackagesFromImports(src);
    send('phase', 'running');
    const result = await py.runPythonAsync(src);
    if (result !== undefined && result !== null) {
      line(String(result));
      if (result.destroy) result.destroy();
    }
    if (grabFigure) {
      try { send('figure', await py.runPythonAsync(grabFigure)); } catch {}
    }
    send('done');
  } catch (err) {
    send('error', String((err && err.message) || err));
  }
}
self.onmessage = (e) => { queue = queue.then(() => run(e.data)); };
