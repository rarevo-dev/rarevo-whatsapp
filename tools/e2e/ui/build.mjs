import { build } from '/opt/npm-tools/node_modules/esbuild/lib/main.js';
await build({ entryPoints: ['/home/claude/ui3/entry.jsx'], bundle: true, outfile: '/home/claude/ui3/out/app.js', jsx: 'automatic',
  loader: { '.js': 'jsx', '.svg': 'dataurl', '.png': 'dataurl' }, nodePaths: ['/opt/npm-tools/node_modules'],
  define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env.DEV': 'true' }, logLevel: 'error',
  plugins: [{ name: 'alias', setup(b) { b.onResolve({ filter: /^lucide-react$/ }, () => ({ path: '/home/claude/ui/lucide.js' })); } }] });
