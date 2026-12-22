// Compila o processo principal, o preload, a ponte de aprovação e a interface (TypeScript → JavaScript).
import { build } from 'esbuild';
const common = { bundle: true, sourcemap: false, logLevel: 'info', target: 'es2022' };
await build({ ...common, entryPoints: ['src/main.ts', 'src/approval.ts', 'src/image.ts'], outdir: 'dist', platform: 'node', format: 'cjs', external: ['electron', 'esbuild', 'node-pty'] });
await build({ ...common, entryPoints: ['src/preload.ts'], outdir: 'dist', platform: 'node', format: 'cjs', external: ['electron'] });
await build({ ...common, entryPoints: ['renderer/app.ts'], outfile: 'renderer/app.js', platform: 'browser', format: 'iife' });
