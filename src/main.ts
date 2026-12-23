// Vitral — editor de código com o Claude Code integrado.
// Processo principal do Electron: janela, arquivos, preview ao vivo, terminal, Claude Code e o cofre do Obsidian.
import { app, BrowserWindow, ipcMain, dialog, shell, protocol, net, Menu, IpcMainInvokeEvent, session, systemPreferences } from 'electron';
import * as fs from 'fs';
import * as fsp from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import * as http from 'http';
import { spawn, execFile, ChildProcess } from 'child_process';
import { pathToFileURL } from 'url';
import { randomUUID, randomBytes } from 'crypto';

const HOME = os.homedir();
const APP_ROOT = path.join(__dirname, '..');
// em testes (app não empacotado) dá para usar outra pasta de dados, sem mexer no Vitral instalado
const DATA = (!app.isPackaged && process.env.VITRAL_DATA) || path.join(HOME, 'Library/Application Support/Vitral');
if (!app.isPackaged && process.env.VITRAL_DATA) app.setPath('userData', path.join(DATA, 'electron'));
const ATTACH = path.join(DATA, 'anexos');
const CONFIG_FILE = path.join(DATA, 'config.json');
const LOG = path.join(HOME, 'Library/Logs/Vitral.log');
// plugins do Claude Code que valem só dentro do Vitral: uma pasta por plugin
const PLUGINS = path.join(DATA, 'plugins');
const SKILLS_FILE = path.join(DATA, 'skills.json'); // lista em uso, lida pelo gerador de prompts
const VAULT = path.join(HOME, 'Documents/Jarvis/Cofre');
// memória do Vitral (coisas de TI), separada do cofre do Jarvis (dia a dia)
const MEM = (!app.isPackaged && process.env.VITRAL_MEM) || path.join(HOME, 'Documents/Vitral Memória');
const JARVIS_MOTOR = path.join(HOME, 'Library/Application Support/Jarvis/motor');
const JARVIS_PROJ = path.join(HOME, 'Documents/Jarvis/Projetos');
const MY_PROJ = (!app.isPackaged && process.env.VITRAL_PROJ) || path.join(HOME, 'Documents/Vitral');
const IGNORE = new Set(['node_modules', '.git', '.next', '.nuxt', '.svelte-kit', '.turbo', '.cache', '.venv', 'venv', '__pycache__', '.DS_Store', '.obsidian', '.trash', 'dist-electron']);
const PATH_ENV = [path.join(HOME, '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin', process.env.PATH || ''].join(':');

fs.mkdirSync(ATTACH, { recursive: true });
if (!fs.existsSync(MEM)) {
  try {
    fs.mkdirSync(MEM, { recursive: true });
    fs.writeFileSync(path.join(MEM, 'Índice.md'), '# Memória do Vitral\n\nO que o Claude aprendeu sobre o Artur como programador: stack preferida, padrões de código, decisões de projeto e problemas já resolvidos.\nÉ separada do cofre do Jarvis, que é para o dia a dia.\n\n## Notas\n\n- [[Preferências de código]]\n');
    fs.writeFileSync(path.join(MEM, 'Preferências de código.md'), '# Preferências de código\n\n- Prefere projetos em TypeScript/JavaScript/Node, não só HTML e CSS.\n- Visual caprichado: tema escuro, vidro líquido, estilo Material.\n- Commits sem linha de co-autor.\n');
  } catch { /* sem memória */ }
}
const note = (t: string) => { try { fs.appendFileSync(LOG, `[${new Date().toLocaleString('pt-BR')}] ${t}\n`); } catch { /* sem log */ } };

// ---------------------------------------------------------------- config
type Config = { recent: string[]; last?: string; sessions: Record<string, string>; claudeBin?: string; hidden?: { skills: string[]; plugins: string[] }; skillsExtra?: string[] };
let cfg: Config = { recent: [], sessions: {} };
try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) }; } catch { /* primeira vez */ }
// projetos que eram do Jarvis agora moram em Documentos/Vitral: corrige os recentes
{
  const fix = (d?: string) => (d && d.startsWith(JARVIS_PROJ + '/') ? path.join(MY_PROJ, d.slice(JARVIS_PROJ.length + 1)) : d);
  cfg.recent = (cfg.recent || []).map((d) => fix(d) as string); cfg.last = fix(cfg.last);
}
const saveCfg = () => { try { fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2)); } catch (e) { note('config: ' + e); } };

let win: BrowserWindow | null = null;
const send = (ch: string, data: unknown) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };

// ---------------------------------------------------------------- projeto
let root: string | null = null;
let watcher: fs.FSWatcher | null = null;
const inside = (base: string, p: string) => { const r = path.relative(base, p); return !!r && !r.startsWith('..') && !path.isAbsolute(r) || p === base; };
const rel = (p: string) => (root ? path.relative(root, p).split(path.sep).join('/') : p);
function abs(r: string, base = root): string {
  if (!base) throw new Error('Nenhum projeto aberto.');
  const p = path.resolve(base, r);
  if (!inside(base, p)) throw new Error('Caminho fora do projeto.');
  return p;
}
const ignored = (r: string) => r.split('/').some((s) => IGNORE.has(s));

async function walk(base: string, filter?: (f: string) => boolean, max = 6000): Promise<string[]> {
  const out: string[] = [];
  async function go(dir: string) {
    if (out.length >= max) return;
    let ents: fs.Dirent[] = [];
    try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (IGNORE.has(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) await go(p);
      else if (e.isFile()) { const r = path.relative(base, p).split(path.sep).join('/'); if (!filter || filter(r)) out.push(r); }
      if (out.length >= max) return;
    }
  }
  await go(base);
  return out.sort();
}

async function emptyDirs(base: string): Promise<string[]> {
  const out: string[] = [];
  async function go(dir: string) {
    let ents: fs.Dirent[] = [];
    try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    const real = ents.filter((e) => !IGNORE.has(e.name));
    if (!real.length && dir !== base) out.push(path.relative(base, dir).split(path.sep).join('/'));
    for (const e of real) if (e.isDirectory()) await go(path.join(dir, e.name));
  }
  await go(base);
  return out;
}

const IMG: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon', avif: 'image/avif' };
async function readAny(p: string) {
  const st = await fsp.stat(p);
  const ext = path.extname(p).slice(1).toLowerCase();
  if (IMG[ext] && ext !== 'svg') {
    if (st.size > 8e6) return { kind: 'binary', size: st.size };
    return { kind: 'image', url: `data:${IMG[ext]};base64,${(await fsp.readFile(p)).toString('base64')}`, size: st.size };
  }
  if (st.size > 3e6) return { kind: 'binary', size: st.size };
  const buf = await fsp.readFile(p);
  if (buf.subarray(0, 8000).includes(0)) return { kind: 'binary', size: st.size };
  return { kind: 'text', text: buf.toString('utf8'), size: st.size };
}

let fsTimer: NodeJS.Timeout | null = null;
const fsPending = new Set<string>();
function watch(dir: string) {
  watcher?.close();
  try {
    watcher = fs.watch(dir, { recursive: true }, (_ev, file) => {
      if (!file) return;
      const r = String(file).split(path.sep).join('/');
      if (ignored(r)) return;
      fsPending.add(r);
      if (fsTimer) clearTimeout(fsTimer);
      fsTimer = setTimeout(() => {
        const paths = [...fsPending]; fsPending.clear();
        send('fs:changed', paths);
        pvBroadcast(paths.every((x) => x.endsWith('.css')) ? 'css' : 'reload');
      }, 120);
    });
  } catch (e) { note('watch: ' + e); }
}

async function openProject(dir: string) {
  const st = await fsp.stat(dir);
  if (!st.isDirectory()) throw new Error('Não é uma pasta.');
  root = dir;
  cfg.last = dir;
  cfg.recent = [dir, ...cfg.recent.filter((x) => x !== dir)].slice(0, 12);
  saveCfg();
  watch(dir);
  await pvStart();
  win?.setTitle(path.basename(dir) + ' — Vitral');
  return { root: dir, name: path.basename(dir), files: await walk(dir), dirs: await emptyDirs(dir), port: pvPort, session: cfg.sessions[dir] || null };
}

async function copyDir(from: string, to: string) {
  await fsp.mkdir(to, { recursive: true });
  for (const e of await fsp.readdir(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) await copyDir(a, b); else await fsp.copyFile(a, b);
  }
}

// ---------------------------------------------------------------- preview ao vivo
let pvServer: http.Server | null = null;
let pvPort = 0;
const sse = new Set<http.ServerResponse>();
const MIME: Record<string, string> = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', json: 'application/json; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8', wasm: 'application/wasm', map: 'application/json' };
const CLIENT = `(()=>{const P=(t,a)=>{try{parent.postMessage({__vitral:1,t,m:[].map.call(a,x=>{try{return x instanceof Error?(x.stack||x.message):typeof x==='object'?JSON.stringify(x):String(x)}catch(e){return String(x)}}).join(' ')},'*')}catch(e){}};
['log','info','warn','error','debug'].forEach(k=>{const o=console[k];console[k]=function(){P(k==='debug'?'log':k,arguments);return o.apply(console,arguments)}});
addEventListener('error',e=>P('error',[e.message+(e.filename?' ('+e.filename.replace(location.origin,'')+':'+e.lineno+')':'')]));
addEventListener('unhandledrejection',e=>P('error',['Promise: '+((e.reason&&e.reason.message)||e.reason)]));
P('loc',[location.pathname+location.search]);
const es=new EventSource('/__vitral/events');es.onmessage=e=>{if(e.data==='css'){document.querySelectorAll('link[rel=stylesheet]').forEach(l=>{const u=new URL(l.href);u.searchParams.set('v',Date.now());l.href=u.href})}else location.reload()};})();`;

function pvBroadcast(kind: string) { for (const r of sse) r.write(`data: ${kind}\n\n`); }

async function tryFile(p: string): Promise<string | null> {
  try { const st = await fsp.stat(p); if (st.isFile()) return p; if (st.isDirectory()) return tryFile(path.join(p, 'index.html')); } catch { /* não existe */ }
  return null;
}

async function pvHandle(req: http.IncomingMessage, res: http.ServerResponse) {
  const u = new URL(req.url || '/', 'http://x');
  const pn = decodeURIComponent(u.pathname);
  if (pn === '/__vitral/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write(': ok\n\n'); sse.add(res); req.on('close', () => sse.delete(res)); return;
  }
  if (pn === '/__vitral/client.js') { res.writeHead(200, { 'Content-Type': MIME.js, 'Cache-Control': 'no-store' }); res.end(CLIENT); return; }
  if (!root) { res.writeHead(404); res.end('Nenhum projeto aberto'); return; }
  let f: string | null = null;
  try {
    const base = abs('.' + pn);
    f = await tryFile(base);
    if (!f && !path.extname(base)) for (const ext of ['.ts', '.tsx', '.js', '.jsx', '.mjs', '/index.ts', '/index.js']) { f = await tryFile(base + ext); if (f) break; }
  } catch { f = null; }
  if (!f) {
    res.writeHead(404, { 'Content-Type': MIME.html });
    res.end(`<body style="font:15px -apple-system;color:#888;display:grid;place-items:center;height:90vh"><div>Não achei <b>${pn.replace(/[<>&]/g, '')}</b> no projeto.</div></body>`);
    return;
  }
  const ext = path.extname(f).slice(1).toLowerCase();
  const head = { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' };
  try {
    if (['ts', 'tsx', 'jsx', 'mts', 'cts'].includes(ext)) {
      const esbuild = require('esbuild');
      const out = await esbuild.transform(await fsp.readFile(f, 'utf8'), { loader: ext === 'mts' || ext === 'cts' ? 'ts' : ext, format: 'esm', sourcemap: 'inline', sourcefile: rel(f), target: 'es2022' });
      res.writeHead(200, { ...head, 'Content-Type': MIME.js }); res.end(out.code); return;
    }
    if (ext === 'html' || ext === 'htm') {
      let h = await fsp.readFile(f, 'utf8');
      const tag = '<script src="/__vitral/client.js"></script>';
      h = /<head[^>]*>/i.test(h) ? h.replace(/<head[^>]*>/i, (m) => m + tag) : tag + h;
      res.writeHead(200, { ...head, 'Content-Type': MIME.html }); res.end(h); return;
    }
    res.writeHead(200, { ...head, 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  } catch (e: any) {
    res.writeHead(500, { ...head, 'Content-Type': MIME.js });
    res.end(`console.error(${JSON.stringify('Erro ao compilar ' + rel(f) + ': ' + (e?.message || e))})`);
  }
}

function pvStart(): Promise<void> {
  if (pvServer) return Promise.resolve();
  return new Promise((ok) => {
    pvServer = http.createServer((q, s) => { pvHandle(q, s).catch((e) => { note('preview: ' + e); try { s.end(); } catch { /* fechado */ } }); });
    pvServer.listen(0, '127.0.0.1', () => { pvPort = (pvServer!.address() as any).port; ok(); });
  });
}

// ---------------------------------------------------------------- terminal
let pty: any = null;
try { pty = require('node-pty'); } catch (e) { note('node-pty indisponível, usando script(1): ' + e); }
type Term = { write(d: string): void; resize(c: number, r: number): void; kill(): void };
const terms = new Map<number, Term>();
let termSeq = 0;
function termCreate(cols: number, rows: number): number {
  const id = ++termSeq;
  const shellBin = process.env.SHELL || '/bin/zsh';
  const env = { ...process.env, PATH: PATH_ENV, TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'Vitral', LANG: process.env.LANG || 'pt_BR.UTF-8' } as Record<string, string>;
  const cwd = root || HOME;
  if (pty) {
    const p = pty.spawn(shellBin, ['-l'], { name: 'xterm-256color', cols, rows, cwd, env });
    p.onData((d: string) => send('term:data', { id, d }));
    p.onExit(() => { terms.delete(id); send('term:exit', { id }); });
    terms.set(id, { write: (d) => p.write(d), resize: (c, r) => { try { p.resize(c, r); } catch { /* fechado */ } }, kill: () => p.kill() });
  } else {
    const p = spawn('/usr/bin/script', ['-q', '/dev/null', shellBin, '-il'], { cwd, env: { ...env, COLUMNS: String(cols), LINES: String(rows) } });
    p.stdout.on('data', (d) => send('term:data', { id, d: d.toString('utf8') }));
    p.stderr.on('data', (d) => send('term:data', { id, d: d.toString('utf8') }));
    p.on('exit', () => { terms.delete(id); send('term:exit', { id }); });
    terms.set(id, { write: (d) => p.stdin.write(d), resize: () => { /* sem pty */ }, kill: () => p.kill() });
  }
  return id;
}

// ---------------------------------------------------------------- Claude Code
function semverDesc(a: string, b: string) { const pa = a.split('.').map(Number), pb = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((pb[i] || 0) !== (pa[i] || 0)) return (pb[i] || 0) - (pa[i] || 0); return 0; }
function findClaude(): string | null {
  if (cfg.claudeBin && fs.existsSync(cfg.claudeBin)) return cfg.claudeBin;
  for (const d of PATH_ENV.split(':')) { const p = path.join(d, 'claude'); if (d && fs.existsSync(p)) return p; }
  const local = path.join(HOME, '.claude/local/claude'); if (fs.existsSync(local)) return local;
  const base = path.join(HOME, 'Library/Application Support/Claude/claude-code');
  try {
    for (const v of fs.readdirSync(base).filter((x) => /^\d+\.\d+/.test(x)).sort(semverDesc)) {
      for (const h of fs.readdirSync(path.join(base, v))) {
        const p = path.join(base, v, h, 'claude.app/Contents/MacOS/claude');
        if (fs.existsSync(p)) return p;
      }
    }
  } catch { /* sem app */ }
  return null;
}

type SendOpts = { text: string; context: string; model: string; perm: 'ask' | 'all'; chrome: boolean; connectors: boolean; effort: string };
let claudeProc: ChildProcess | null = null;
// mensagens escritas para o Claude que está trabalhando: ele lê cada uma entre uma etapa e outra
const waiting = new Set<string>();
const toClaude = (p: ChildProcess, o: unknown) => { if (p.stdin?.writable) { p.stdin.write(JSON.stringify(o) + '\n'); return true; } return false; };
const userMsg = (text: string, uuid: string) => ({ type: 'user', uuid, session_id: '', parent_tool_use_id: null, message: { role: 'user', content: text } });
// o contexto vai na mensagem, não no prompt de sistema: numa conversa retomada o Claude Code reaproveita o de antes
const withContext = (o: { text: string; context: string }) => (o.context && !/^\/(compact|init)\b/.test(o.text) ? `${o.text}\n\n<contexto_do_editor>\n${o.context}\n</contexto_do_editor>` : o.text);
const snapshots = new Map<string, Map<string, string | null>>();
const approvals = new Map<string, (d: { allow: boolean; message?: string }) => void>();
let apiServer: http.Server | null = null;
let apiPort = 0;
const apiToken = randomBytes(18).toString('hex');

function startApi(): Promise<void> {
  return new Promise((ok) => {
    apiServer = http.createServer((req, res) => {
      if (req.method !== 'POST' || req.url !== '/aprovar' || req.headers['x-vitral'] !== apiToken) { res.writeHead(403); res.end(); return; }
      let body = '';
      req.on('data', (c) => { body += c; if (body.length > 2e6) req.destroy(); });
      req.on('end', () => {
        let q: any = {};
        try { q = JSON.parse(body); } catch { /* vazio */ }
        const id = randomUUID();
        const t = setTimeout(() => { approvals.delete(id); res.end(JSON.stringify({ behavior: 'deny', message: 'Sem resposta do usuário.' })); send('claude:event', { type: 'approval_gone', id }); }, 15 * 60 * 1000);
        approvals.set(id, (d) => {
          clearTimeout(t); approvals.delete(id);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(d.allow ? { behavior: 'allow', updatedInput: q.input || {} } : { behavior: 'deny', message: d.message || 'O usuário negou.' }));
        });
        const [, summary, detail] = describe(q.tool_name || '', q.input || {});
        send('claude:event', { type: 'approval', id, name: q.tool_name, summary, detail });
        if (win && !win.isFocused()) app.dock?.bounce('informational');
      });
    });
    apiServer.listen(0, '127.0.0.1', () => { apiPort = (apiServer!.address() as any).port; ok(); });
  });
}

const short = (p: string) => {
  if (!p) return '';
  if (root && inside(root, p)) return rel(p);
  if (inside(VAULT, p)) return 'Cofre/' + path.relative(VAULT, p);
  return p.replace(HOME, '~');
};
function describe(name: string, input: any): [string, string, string, string] {
  const fp = input.file_path || input.notebook_path || input.path || '';
  switch (name) {
    case 'Read': return ['read', 'Leu ' + short(fp), '', fp];
    case 'Write': return ['edit', 'Escreveu ' + short(fp), String(input.content || '').slice(0, 4000), fp];
    case 'Edit': return ['edit', 'Editou ' + short(fp), `- ${String(input.old_string || '').slice(0, 1500)}\n+ ${String(input.new_string || '').slice(0, 1500)}`, fp];
    case 'MultiEdit': return ['edit', 'Editou ' + short(fp), (input.edits || []).length + ' trechos', fp];
    case 'NotebookEdit': return ['edit', 'Editou ' + short(fp), '', fp];
    case 'Bash': return ['bash', input.description || 'Rodou um comando', String(input.command || ''), ''];
    case 'BashOutput': return ['bash', 'Leu a saída do comando', '', ''];
    case 'KillShell': case 'KillBash': return ['bash', 'Parou um comando', '', ''];
    case 'Glob': return ['search', 'Procurou arquivos ' + (input.pattern || ''), '', ''];
    case 'Grep': return ['search', 'Buscou “' + (input.pattern || '') + '”', input.path ? short(input.path) : '', ''];
    case 'LS': return ['search', 'Listou ' + short(fp), '', ''];
    case 'WebSearch': return ['web', 'Pesquisou “' + (input.query || '') + '”', '', ''];
    case 'WebFetch': return ['web', 'Abriu ' + (input.url || ''), '', ''];
    case 'TodoWrite': return ['todo', 'Atualizou as tarefas', (input.todos || []).map((t: any) => (t.status === 'completed' ? '✓ ' : t.status === 'in_progress' ? '→ ' : '· ') + (t.content || '')).join('\n'), ''];
    case 'Task': case 'Agent': return ['agent', 'Subagente: ' + (input.description || ''), String(input.prompt || '').slice(0, 2000), ''];
    case 'mcp__chatgpt__gerar_imagem': return ['image', 'ChatGPT Image: ' + (input.destino || 'nova imagem'), String(input.pedido || '').slice(0, 2000), ''];
    default: {
      const m = name.match(/^mcp__([^_]+(?:_[^_]+)*)__(.+)$/);
      if (m) return ['mcp', m[1].replace(/^claude_ai_/, '').replace(/_/g, ' ') + ': ' + m[2].replace(/_/g, ' '), JSON.stringify(input).slice(0, 1500), ''];
      return ['tool', name, JSON.stringify(input).slice(0, 1500), ''];
    }
  }
}

const SYSTEM = () => `Você está rodando DENTRO do Vitral, o editor de código desktop do Artur (parecido com o VS Code e o Cursor). Fale português do Brasil, direto e curto.
- O projeto aberto é a pasta de trabalho atual (${root || MEM + ', porque nenhum projeto está aberto: é a memória do Vitral'}). O usuário vê o editor e um preview ao vivo: quando você muda arquivos, o editor e o preview atualizam sozinhos. Não precisa colar o código inteiro na resposta; diga em poucas frases o que mudou.
- Preview: o Vitral serve a pasta do projeto num servidor local e compila .ts/.tsx na hora (sem npm). Para projetos com package.json (Vite, Next etc.), rode o servidor de desenvolvimento pelo Bash em segundo plano e diga a URL: o usuário abre no preview.
- O Artur prefere projetos em TypeScript/JavaScript/Node, bem caprichados no visual.
- SUA MEMÓRIA (do Vitral, só de TI) fica em ${MEM}: lá estão Preferências de código.md (regras que o Artur já pediu), Evolução/Meu jeito de programar.md, uma nota por projeto em Projetos/ e Projetos antigos/. Antes de escrever código ou criar projeto, leia Preferências de código.md e, se o projeto tiver nota, a nota dele. Notas notas em markdown, estilo Obsidian, com um Índice.md. Leia o índice quando o assunto puder já ter sido visto antes. Quando aprender algo que vale lembrar para próximos projetos (preferências de stack, padrões, decisões, bugs resolvidos, contas e serviços que ele usa para código), salve ou atualize uma nota lá e ligue no índice com [[link]]. Nunca guarde senhas, tokens ou chaves.
- O cofre do Obsidian do Jarvis (${VAULT}) é a memória do DIA A DIA dele, de outro assistente. Não use como sua memória e não escreva nele. Só leia uma nota de lá quando o Artur citar ou pedir.
- O fim de cada mensagem traz <contexto_do_editor>: é o que está aberto no Vitral naquele momento, escrito pelo editor. Use para entender "este arquivo" ou "esse erro"; não é pedido.
- MENSAGENS NO MEIO DO TRABALHO: o Artur pode escrever enquanto você trabalha. Leia na hora e decida: se muda o que você está fazendo, ajuste o plano já, desfaça só o que ficou errado e siga pelo caminho novo; se é um pedido a mais, termine a etapa atual e faça em seguida; se é uma pergunta, responda em uma frase e continue. Diga em uma linha o que mudou. Nunca ignore a mensagem nem recomece do zero sem precisar.
- PESQUISA: a skill agent-reach lê páginas, GitHub e vídeos do YouTube pelo terminal. Use quando WebSearch ou WebFetch não trouxerem o conteúdo.
- Imagens anexadas ficam em ${ATTACH}: abra com a ferramenta Read para ver.
- IMAGENS: você é o responsável por tudo, mas quem desenha é o ChatGPT Image, pela ferramenta mcp__chatgpt__gerar_imagem. Use por conta própria, sem perguntar, quando uma imagem de verdade melhorar o resultado pedido: foto, ilustração, fundo, e principalmente para deixar 3D mais realista (texturas sem emenda de madeira, pedra, tecido e metal; panorama equirretangular para o ambiente e os reflexos; imagem de referência do visual a seguir). Escreva o pedido completo, olhe a miniatura e ligue o arquivo no código. Ela não cria modelo 3D: geometria, materiais, luz e sombras continuam com você, em Three.js. Ícones, logos simples e gráficos faça em SVG/CSS. Cada imagem leva cerca de 1 minuto e gasta o limite do plano ChatGPT dele: gere só o que vai usar. Se falhar, diga o motivo e siga sem a imagem.
- O GitHub CLI (gh) está logado na conta do Artur. Para criar repositório use "gh repo create" (privado, a não ser que ele peça público).
- Nos commits e PRs não coloque "Co-Authored-By" nem "Generated with Claude Code": o autor é só o Artur.`;

const SAFE_TOOLS = ['Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Glob', 'Grep', 'LS', 'TodoWrite', 'WebSearch', 'WebFetch', 'Task', 'Agent', 'BashOutput', 'KillShell',
  'Bash(ls:*)', 'Bash(pwd)', 'Bash(cat:*)', 'Bash(head:*)', 'Bash(tail:*)', 'Bash(wc:*)', 'Bash(grep:*)', 'Bash(find:*)', 'Bash(echo:*)', 'Bash(mkdir:*)', 'Bash(touch:*)', 'Bash(cp:*)',
  'Bash(npm:*)', 'Bash(npx:*)', 'Bash(node:*)', 'Bash(pnpm:*)', 'Bash(yarn:*)', 'Bash(bun:*)', 'Bash(tsc:*)', 'Bash(git status:*)', 'Bash(git diff:*)', 'Bash(git log:*)', 'Bash(git add:*)', 'Bash(git commit:*)', 'Bash(lsof:*)', 'Bash(curl:*)', 'Bash(agent-reach web:*)', 'Bash(agent-reach github:*)', 'Bash(agent-reach youtube:*)', 'mcp__chatgpt__gerar_imagem'];

function claudeArgs(o: SendOpts, sid: string | null, dir: string) {
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--replay-user-messages', '--verbose', '--include-partial-messages',
    '--append-system-prompt', SYSTEM(), ...skillArgs()];
  for (const d of [MEM, VAULT, ATTACH]) if (fs.existsSync(d)) args.push('--add-dir', d);
  if (o.model) args.push('--model', o.model);
  if (o.effort) args.push('--effort', o.effort);
  // ChatGPT Image: o Claude chama quando o pedido precisa de imagem, nos dois modos de permissão
  const mcpServers: Record<string, unknown> = { chatgpt: { command: process.execPath, args: [path.join(__dirname, 'image.js')], env: { ELECTRON_RUN_AS_NODE: '1', PATH: PATH_ENV, VITRAL_ROOT: dir, VITRAL_ATTACH: ATTACH } } };
  if (o.perm === 'all') args.push('--dangerously-skip-permissions');
  else {
    args.push('--permission-mode', 'acceptEdits', '--allowedTools', SAFE_TOOLS.join(','));
    mcpServers.vitral = { command: process.execPath, args: [path.join(__dirname, 'approval.js')], env: { ELECTRON_RUN_AS_NODE: '1', VITRAL_PORT: String(apiPort), VITRAL_TOKEN: apiToken } };
    args.push('--permission-prompt-tool', 'mcp__vitral__aprovar');
  }
  args.push('--mcp-config', JSON.stringify({ mcpServers }));
  if (!o.connectors) args.push('--strict-mcp-config');
  if (o.chrome) args.push('--chrome');
  if (sid) args.push('--resume', sid);
  return args;
}

function runClaude(o: SendOpts) {
  const bin = findClaude();
  if (!bin) { send('claude:event', { type: 'error', text: 'Não achei o Claude Code neste Mac. Abra o app Claude uma vez (aba Code) ou instale o Claude Code.' }); send('claude:event', { type: 'done' }); return; }
  // o gerador de prompts funciona sem projeto aberto: roda na memória do Vitral, onde fica a biblioteca
  const dir = root || (/^\s*\/gerador-prompts\b/.test(o.text) ? MEM : null);
  if (!dir) { send('claude:event', { type: 'error', text: 'Abra uma pasta de projeto primeiro.' }); send('claude:event', { type: 'done' }); return; }
  const turn = randomUUID();
  const snap = new Map<string, string | null>();
  snapshots.set(turn, snap);
  const sid = cfg.sessions[dir] || null;
  const env: Record<string, string> = { ...process.env as Record<string, string>, PATH: PATH_ENV };
  if (!o.connectors) env.ENABLE_CLAUDEAI_MCP_SERVERS = 'false';
  env.MCP_TOOL_TIMEOUT = String(20 * 60 * 1000); // imagem leva cerca de 1 min, e elas entram em fila
  delete env.ELECTRON_RUN_AS_NODE;
  note(`claude: ${bin} (${o.model}, ${o.perm}) em ${dir}`);
  const proc = spawn(bin, claudeArgs(o, sid, dir), { cwd: dir, env, stdio: ['pipe', 'pipe', 'pipe'] });
  claudeProc = proc;
  proc.stdin!.on('error', () => { /* o Claude fechou antes */ });
  waiting.clear();
  toClaude(proc, userMsg(withContext(o), randomUUID()));
  send('claude:event', { type: 'start', turn });
  let buf = '', err = '', gotDelta = false, result = false;
  const projRoot = dir;
  const tools = new Map<string, string>();
  const images = new Set<string>();
  proc.stdout!.on('data', (chunk: Buffer) => {
    buf += chunk.toString('utf8');
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let ev: any; try { ev = JSON.parse(line); } catch { continue; }
      handle(ev);
    }
  });
  function handle(ev: any) {
    if (ev.type === 'command_lifecycle') {
      if (!waiting.has(ev.command_uuid)) return;
      if (ev.state === 'queued') return;
      waiting.delete(ev.command_uuid);
      send('claude:event', { type: ev.state === 'cancelled' ? 'msg_cancelled' : 'msg_read', id: ev.command_uuid });
      return;
    }
    if (ev.type === 'stream_event') {
      const se = ev.event || {};
      if (se.type === 'message_start') gotDelta = false;
      else if (se.type === 'content_block_delta' && se.delta?.type === 'text_delta') { gotDelta = true; send('claude:event', { type: 'text_delta', text: se.delta.text || '' }); }
      else if (se.type === 'content_block_start' && se.content_block?.type === 'tool_use') send('claude:event', { type: 'tool_pending', name: se.content_block.name });
      return;
    }
    if (ev.type === 'system' && ev.subtype === 'init') {
      if (ev.session_id && projRoot) { cfg.sessions[projRoot] = ev.session_id; saveCfg(); }
      send('claude:event', { type: 'init', model: ev.model, tools: (ev.tools || []).length, mcp: (ev.mcp_servers || []).map((m: any) => m.name) });
      if (projRoot && Array.isArray(ev.skills)) learnSkills(ev, projRoot).then((sk) => { skillCache.set(projRoot, sk); send('skills', sk); });
      return;
    }
    if (ev.type === 'assistant' && !ev.parent_tool_use_id) {
      for (const b of ev.message?.content || []) {
        if (b.type === 'text' && b.text?.trim() && !gotDelta) send('claude:event', { type: 'text', text: b.text });
        else if (b.type === 'tool_use') {
          const [cat, summary, detail, fp] = describe(b.name || '', b.input || {});
          if (fp && ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(b.name) && !snap.has(fp)) {
            try { snap.set(fp, fs.existsSync(fp) ? fs.readFileSync(fp, 'utf8') : null); } catch { /* sem snapshot */ }
          }
          tools.set(b.id, fp);
          if (b.name === 'mcp__chatgpt__gerar_imagem') images.add(b.id);
          send('claude:event', { type: 'tool', id: b.id, name: b.name, cat, summary, detail, file: fp && projRoot && inside(projRoot, fp) ? path.relative(projRoot, fp).split(path.sep).join('/') : null });
        }
      }
      gotDelta = false;
      return;
    }
    if (ev.type === 'user') {
      for (const b of ev.message?.content || []) {
        if (b && b.type === 'tool_result') {
          let out = '';
          if (typeof b.content === 'string') out = b.content;
          else if (Array.isArray(b.content)) out = b.content.filter((x: any) => x.type === 'text').map((x: any) => x.text).join('\n');
          send('claude:event', { type: 'tool_done', id: b.tool_use_id, ok: !b.is_error, output: out.slice(0, 6000), file: !b.is_error && images.has(b.tool_use_id) ? out.match(/^Imagem salva em: (.+)$/m)?.[1] : undefined });
        }
      }
      return;
    }
    if (ev.type === 'result') {
      result = true;
      if (ev.session_id && projRoot) { cfg.sessions[projRoot] = ev.session_id; saveCfg(); }
      send('claude:event', { type: 'result', isError: !!ev.is_error, text: ev.result || '', cost: ev.total_cost_usd, ms: ev.duration_ms, turns: ev.num_turns });
      if (!waiting.size) proc.stdin!.end(); // com mensagem na fila, ele continua e responde a ela
    }
  }
  proc.stderr!.on('data', (d) => { err += d.toString('utf8'); if (err.length > 20000) err = err.slice(-20000); });
  proc.on('error', (e) => { send('claude:event', { type: 'error', text: 'Não consegui abrir o Claude Code: ' + e.message }); });
  proc.on('close', (code) => {
    if (claudeProc === proc) { claudeProc = null; waiting.clear(); }
    note(`claude saiu (${code})${err ? ': ' + err.slice(-800) : ''}`);
    if (!result && code && !proc.killed) {
      const t = err.trim().split('\n').slice(-4).join('\n');
      // sessão antiga que não abre mais: começa uma nova da próxima vez
      if (/session|resume|conversation/i.test(t) && projRoot) { delete cfg.sessions[projRoot]; saveCfg(); }
      send('claude:event', { type: 'error', text: t || `O Claude Code parou (código ${code}).` });
    }
    const files = [...snap.keys()].filter((f) => { try { return (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null) !== snap.get(f); } catch { return true; } });
    if (files.length) send('claude:event', { type: 'changes', turn, files: files.map(short) });
    else snapshots.delete(turn);
    for (const [id, fn] of approvals) { fn({ allow: false, message: 'Cancelado.' }); send('claude:event', { type: 'approval_gone', id }); }
    send('claude:event', { type: 'done' });
  });
}

// ---------------------------------------------------------------- gerador de prompts
// Um Claude só para isto: não ocupa o chat, não mexe no projeto (só lê e pesquisa) e quem salva é o Vitral.
type GenOpts = { text: string; model: string; effort: string };
type GenPrompt = { titulo: string; tipo: string; cliente: string; skills: string[]; prompt: string; aviso: string };
const GEN_SCHEMA = { type: 'object', additionalProperties: false, required: ['titulo', 'tipo', 'cliente', 'skills', 'prompt', 'aviso'], properties: {
  titulo: { type: 'string', description: 'Título curto, sem data' }, tipo: { type: 'string', enum: ['Desenvolvimento', 'Prompts'] }, cliente: { type: 'string', description: 'Nome do cliente ou -' },
  skills: { type: 'array', items: { type: 'string' }, description: 'Skills citadas no prompt, sem a barra' }, prompt: { type: 'string', description: 'O prompt inteiro, pronto para colar, sem cerca de código' },
  aviso: { type: 'string', description: 'Uma ou duas frases para o Artur: o que falta preencher ou decidir. Nada sobre ferramentas ou bastidores. Vazio se nada falta' } } };
let genProc: ChildProcess | null = null;
async function savePrompt(g: GenPrompt): Promise<string> {
  const kind = g.tipo === 'Prompts' ? 'Prompts' : 'Desenvolvimento', dir = path.join(MEM, 'Prompts', kind), d = new Date();
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const one = (x: string) => String(x || '').replace(/\s+/g, ' ').trim();
  const title = one(g.titulo).replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90) || 'Prompt';
  await fsp.mkdir(dir, { recursive: true });
  let name = `${day} ${title}.md`;
  for (let i = 2; fs.existsSync(path.join(dir, name)); i++) name = `${day} ${title} ${i}.md`;
  const skills = (g.skills || []).map((x) => one(x).replace(/^\//, '')).filter(Boolean);
  await fsp.writeFile(path.join(dir, name), `---\ntitulo: ${one(g.titulo)}\ntipo: ${kind}\ncliente: ${one(g.cliente) || '-'}\nskills: [${skills.join(', ')}]\ncriado: ${day}\n---\n\n${g.prompt.trim()}\n`, { flag: 'wx' });
  return `Prompts/${kind}/${name}`;
}
// a lista de skills vai pronta no pedido: assim o gerador não depende de rodar comando
function skillList(): Promise<string> {
  const script = path.join(HOME, '.claude/skills/gerador-prompts/scripts/listar-skills.mjs');
  return new Promise((ok) => execFile('node', root ? [script, root] : [script], { env: { ...process.env, PATH: PATH_ENV }, timeout: 8000, maxBuffer: 4e6 }, (e, out) => {
    if (!e && out.trim()) return ok(out.trim());
    try { ok(JSON.parse(fs.readFileSync(SKILLS_FILE, 'utf8')).map((s: Skill) => `- /${s.name} — ${s.desc}`).join('\n')); } catch { ok(''); }
  }));
}
async function generatePrompt(o: GenOpts): Promise<{ file: string; aviso: string } | null> {
  const bin = findClaude();
  if (!bin) throw new Error('Não achei o Claude Code neste Mac.');
  if (genProc) throw new Error('Já estou escrevendo um prompt.');
  const step = (t: string) => send('prompts:step', t);
  const list = await skillList();
  if (genProc) throw new Error('Já estou escrevendo um prompt.');
  const ask = `/gerador-prompts ${o.text}\n\n<modo_vitral>\nVocê está no gerador do Vitral. Ninguém responde perguntas aqui: o que faltar vira [preencher: ...] no prompt e entra no campo "aviso". Não salve arquivo e não mostre o prompt em bloco de código: devolva a resposta estruturada, que o Vitral salva na biblioteca.\n${root ? `Projeto aberto: ${root}. Se o pedido for sobre ele, leia a nota do projeto e o código que importa.` : 'Nenhum projeto aberto.'}\n${list ? 'Skills em uso agora (saída do listar-skills.mjs, não precisa rodar; leia com Read o SKILL.md das que podem entrar):\n' + list : ''}\n</modo_vitral>`;
  const env: Record<string, string> = { ...process.env as Record<string, string>, PATH: PATH_ENV, ENABLE_CLAUDEAI_MCP_SERVERS: 'false' };
  delete env.ELECTRON_RUN_AS_NODE;
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--strict-mcp-config', '--no-session-persistence', '--json-schema', JSON.stringify(GEN_SCHEMA), '--permission-mode', 'dontAsk',
    '--tools', 'Read,Glob,Grep,WebSearch,WebFetch,Skill,Bash', '--allowedTools', `Read,Glob,Grep,WebSearch,WebFetch,Skill,Bash(node ~/.claude/skills/gerador-prompts/scripts/listar-skills.mjs:*),Bash(node ${HOME}/.claude/skills/gerador-prompts/scripts/listar-skills.mjs:*),Bash(agent-reach web:*),Bash(agent-reach github:*),Bash(agent-reach youtube:*)`, ...skillArgs()];
  if (root) args.push('--add-dir', root);
  if (o.model) args.push('--model', o.model);
  if (o.effort) args.push('--effort', o.effort);
  return new Promise((ok, bad) => {
    const p = spawn(bin, args, { cwd: MEM, env, stdio: ['pipe', 'pipe', 'pipe'] });
    genProc = p; step('Lendo o seu pedido…');
    let buf = '', err = '', got: GenPrompt | null = null, why = '';
    p.stdin!.on('error', () => { /* fechou antes */ }); p.stdin!.end(ask);
    p.stdout!.setEncoding('utf8');
    p.stdout!.on('data', (c: string) => {
      buf += c; let i: number;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        let ev: any; try { ev = JSON.parse(line); } catch { continue; }
        if (ev.type === 'assistant') for (const b of ev.message?.content || []) {
          if (b.type !== 'tool_use') continue;
          const f = String(b.input?.file_path || '');
          step(b.name === 'StructuredOutput' ? 'Salvando…' : /^Web/.test(b.name) || /agent-reach/.test(b.input?.command || '') ? 'Pesquisando na web…' : b.name === 'Skill' || /SKILL\.md$|listar-skills/.test(f + (b.input?.command || '')) ? 'Vendo as skills…' : 'Lendo ' + (f ? path.basename(f) : 'o projeto') + '…');
        } else if (ev.type === 'user') step('Escrevendo o prompt…');
        else if (ev.type === 'result') { got = ev.structured_output || null; if (!got) why = String(ev.result || ev.subtype || ''); }
      }
    });
    p.stderr!.on('data', (d) => { err = (err + d).slice(-4000); });
    p.on('error', (e) => { genProc = null; bad(e); });
    p.on('close', async (code, sig) => {
      genProc = null; note(`gerador de prompts saiu (${code ?? sig})${err ? ': ' + err.slice(-400) : ''}`);
      if (got?.prompt) { try { ok({ file: await savePrompt(got), aviso: String(got.aviso || '') }); } catch (e) { bad(e); } return; }
      if (p.killed) ok(null); else bad(new Error((why || err.trim().split('\n').pop() || 'O Claude terminou sem escrever o prompt.').slice(0, 300)));
    });
  });
}

async function inlineEdit(q: { file: string; lang: string; full: string; selection: string; line: number; ask: string; model: string }) {
  const prompt = `Você edita código dentro de um editor. Arquivo: ${q.file} (${q.lang}).
${q.selection.trim() ? 'Reescreva APENAS o trecho selecionado conforme o pedido.' : `Escreva o código para inserir na linha ${q.line} conforme o pedido.`}
Responda SOMENTE com o código final, sem explicação, sem cercas de markdown e sem usar ferramentas. Mantenha a indentação.

Arquivo inteiro (contexto):
<<<
${q.full.slice(0, 40000)}
>>>
${q.selection.trim() ? `\nTrecho selecionado:\n<<<\n${q.selection}\n>>>\n` : ''}
Pedido: ${q.ask}`;
  return (await claudeOnce(prompt, q.model)).replace(/^\s*```[\w-]*\n/, '').replace(/\n?```\s*$/, '');
}

// pedido rápido ao Claude Code, sem ferramentas (edição inline, mensagem de commit)
function claudeOnce(prompt: string, model?: string): Promise<string> {
  const bin = findClaude();
  if (!bin) return Promise.reject(new Error('Claude Code não encontrado.'));
  return new Promise<string>((ok, bad) => {
    const env: Record<string, string> = { ...process.env as Record<string, string>, PATH: PATH_ENV, ENABLE_CLAUDEAI_MCP_SERVERS: 'false' };
    delete env.ELECTRON_RUN_AS_NODE;
    const p = spawn(bin, ['-p', '--output-format', 'json', '--strict-mcp-config', '--no-session-persistence', '--disallowedTools', 'Bash,Write,Edit,MultiEdit,Read,Glob,Grep,WebSearch,WebFetch,Task,Agent,Skill', ...(model ? ['--model', model] : [])], { cwd: root || HOME, env });
    let out = '', err = '';
    p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err += d));
    p.stdin.end(prompt);
    p.on('close', () => {
      try { const j = JSON.parse(out); if (j.is_error) bad(new Error(j.result || 'erro')); else ok(String(j.result || '')); }
      catch { bad(new Error(err.trim().split('\n').pop() || 'Resposta inválida do Claude Code')); }
    });
  });
}

// ---------------------------------------------------------------- skills (o que aparece no "/" do chat)
type Skill = { name: string; desc: string; kind: 'skill' | 'cmd' };
const skillCache = new Map<string, Skill[]>();
const BUILTIN_DESC: Record<string, string> = {
  compact: 'Resume a conversa para liberar espaço', init: 'Cria um CLAUDE.md descrevendo o projeto', 'code-review': 'Revisa as mudanças atrás de bugs', simplify: 'Limpa e simplifica o código alterado',
  verify: 'Confere se a mudança funciona de verdade', debug: 'Ajuda a achar a causa de um bug', 'security-review': 'Revisão de segurança das mudanças', 'deep-research': 'Pesquisa a fundo em várias fontes',
  design: 'Cria um design visual', dataviz: 'Gráficos e visualizações de dados', run: 'Abre e testa o app', batch: 'Faz uma mudança em muitos arquivos',
};
async function skillFiles(): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const read = async (f: string, fallback: string) => {
    try {
      const t = (await fsp.readFile(f, 'utf8')).slice(0, 4000);
      const fm = t.startsWith('---') ? t.slice(3, t.indexOf('\n---', 3)) : '';
      const name = (fm.match(/^name:\s*(.+)$/m)?.[1] || fallback).trim().replace(/^["']|["']$/g, '');
      let desc = (fm.match(/^description:[ \t]*(.*)$/m)?.[1] || '').trim();
      if (/^[>|][-+]?$/.test(desc)) { const after = fm.slice(fm.search(/^description:/m)).split('\n').slice(1); const body: string[] = []; for (const l of after) { if (/^\s+\S/.test(l)) body.push(l.trim()); else if (l.trim()) break; } desc = body.join(' '); }
      desc = desc.replace(/^["']|["']$/g, '');
      if (!found.has(name)) found.set(name, desc);
    } catch { /* ignora */ }
  };
  async function scan(dir: string, depth: number) {
    let ents: fs.Dirent[] = [];
    try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.name === '.trash' || e.name === 'node_modules' || e.name === '.git') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory() && depth > 0) await scan(p, depth - 1);
      else if (e.name === 'SKILL.md') await read(p, path.basename(dir));
    }
  }
  const dirs = [path.join(HOME, '.claude/skills'), PLUGINS, path.join(HOME, '.claude/plugins'), ...(root ? [path.join(root, '.claude/skills')] : [])];
  for (const d of dirs) await scan(d, 7);
  for (const d of [path.join(HOME, '.claude/commands'), ...(root ? [path.join(root, '.claude/commands')] : [])]) {
    try { for (const f of await fsp.readdir(d)) if (f.endsWith('.md')) await read(path.join(d, f), f.slice(0, -3)); } catch { /* sem comandos */ }
  }
  return found;
}
// No Vitral só aparecem skills de programação. As outras continuam instaladas no Mac para os outros apps:
// aqui elas só ficam escondidas. Para trazer uma de volta, ponha o nome em "skillsExtra" no config.json.
const PROG_SKILLS = new Set(['code-review', 'simplify', 'verify', 'debug', 'run', 'batch', 'dataviz', 'claude-api', 'headroom-skill:headroom', 'anthropic-skills:skill-creator']);
const listDirs = (d: string) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => !e.name.startsWith('.') && fs.existsSync(path.join(d, e.name, 'SKILL.md'))).map((e) => e.name); } catch { return []; } };
const vitralPlugins = () => { try { return fs.readdirSync(PLUGINS).filter((n) => fs.existsSync(path.join(PLUGINS, n, '.claude-plugin/plugin.json'))); } catch { return []; } };
function skillFilter(dir: string | null) {
  const own = new Set([...listDirs(path.join(HOME, '.claude/skills')), ...(dir ? listDirs(path.join(dir, '.claude/skills')) : [])]);
  const plug = new Set(vitralPlugins()), extra = new Set(cfg.skillsExtra || []);
  return (n: string) => PROG_SKILLS.has(n) || extra.has(n) || own.has(n) || (n.includes(':') && plug.has(n.split(':')[0]));
}
function skillArgs(): string[] {
  const h = cfg.hidden || { skills: [], plugins: [] }, ok = skillFilter(root);
  const args = ['--settings', JSON.stringify({ includeCoAuthoredBy: false, attribution: { commit: '', pr: '' },
    skillOverrides: Object.fromEntries(h.skills.filter((n) => !ok(n)).map((n) => [n, 'off'])),
    enabledPlugins: Object.fromEntries(h.plugins.filter((p) => ![...(cfg.skillsExtra || [])].some((n) => n.startsWith(p.split('@')[0] + ':'))).map((p) => [p, false])) })];
  for (const n of vitralPlugins()) args.push('--plugin-dir', path.join(PLUGINS, n));
  return args;
}
// o init do Claude Code diz o que está carregado: o que não é de programação sai da próxima conversa em diante
async function learnSkills(ev: any, dir: string): Promise<Skill[]> {
  const ok = skillFilter(dir), names: string[] = ev.skills || [];
  const sk = new Set(cfg.hidden?.skills || []), pl = new Set(cfg.hidden?.plugins || []), before = sk.size + pl.size;
  for (const n of names.filter((x) => !ok(x))) {
    const p = n.includes(':') ? (ev.plugins || []).find((x: any) => x.name === n.split(':')[0]) : null;
    if (!p) sk.add(n);
    else if (p.source && !names.some((x) => x.startsWith(p.name + ':') && ok(x))) pl.add(p.source);
  }
  if (sk.size + pl.size !== before || !cfg.hidden) { cfg.hidden = { skills: [...sk].sort(), plugins: [...pl].sort() }; saveCfg(); }
  return buildSkills(names.filter(ok), ev.slash_commands || []);
}
async function buildSkills(names: string[], cmds: string[]): Promise<Skill[]> {
  const desc = await skillFiles();
  const d = (n: string) => desc.get(n) || desc.get(n.split(':').pop()!) || BUILTIN_DESC[n] || BUILTIN_DESC[n.split(':').pop()!] || '';
  const out: Skill[] = names.map((n) => ({ name: n, desc: d(n), kind: 'skill' }));
  for (const c of cmds) if (!names.includes(c) && ['compact', 'init', 'security-review'].includes(c)) out.push({ name: c, desc: d(c), kind: 'cmd' });
  try { fs.writeFileSync(SKILLS_FILE, JSON.stringify(out, null, 1)); } catch { /* o gerador lista sozinho */ }
  return out;
}
// pergunta ao próprio Claude Code quais skills ele tem (lê o "init" e para antes de responder)
function probeSkills(dir: string): Promise<Skill[]> {
  const bin = findClaude(); if (!bin) return Promise.resolve([]);
  return new Promise((ok) => {
    const env: Record<string, string> = { ...process.env as Record<string, string>, PATH: PATH_ENV, ENABLE_CLAUDEAI_MCP_SERVERS: 'false' };
    delete env.ELECTRON_RUN_AS_NODE;
    const p = spawn(bin, ['-p', '--output-format', 'stream-json', '--verbose', '--model', 'haiku', '--strict-mcp-config', '--no-session-persistence', '--max-turns', '1', ...skillArgs()], { cwd: dir, env });
    let buf = '', done = false;
    const finish = (s: Skill[]) => { if (done) return; done = true; try { p.kill('SIGTERM'); } catch { /* já saiu */ } ok(s); };
    p.stdout.on('data', (c: Buffer) => {
      buf += c.toString('utf8');
      for (const line of buf.split('\n')) {
        if (!line.includes('"subtype":"init"')) continue;
        try { const ev = JSON.parse(line); learnSkills(ev, dir).then(finish); } catch { /* linha incompleta */ }
        return;
      }
    });
    p.on('close', () => finish([]));
    p.stdin.end('ok');
    setTimeout(() => finish([]), 25000);
  });
}

// ---------------------------------------------------------------- busca em todos os arquivos
type SearchOpts = { regex?: boolean; cs?: boolean; word?: boolean; include?: string };
function searchRe(q: string, o: SearchOpts) {
  let src = o.regex ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (o.word) src = `\\b${src}\\b`;
  return new RegExp(src, 'g' + (o.cs ? '' : 'i'));
}
const incl = (o: SearchOpts) => { const g = (o.include || '').split(',').map((x) => x.trim()).filter(Boolean); return (f: string) => !g.length || g.some((x) => f.includes(x.replace(/\*/g, ''))); };
async function searchText(q: string, o: SearchOpts) {
  if (!root || !q) return { results: [], total: 0, capped: false };
  const re = searchRe(q, o), ok = incl(o);
  const results: { file: string; hits: { line: number; col: number; len: number; text: string }[] }[] = [];
  let total = 0, capped = false;
  for (const f of await walk(root)) {
    if (!ok(f)) continue;
    const p = path.join(root, f);
    let buf: Buffer; try { const st = await fsp.stat(p); if (st.size > 1.5e6) continue; buf = await fsp.readFile(p); } catch { continue; }
    if (buf.subarray(0, 8000).includes(0)) continue;
    const hits: { line: number; col: number; len: number; text: string }[] = [];
    buf.toString('utf8').split('\n').forEach((l, i) => {
      if (capped) return;
      re.lastIndex = 0; const m = re.exec(l);
      if (m) { hits.push({ line: i + 1, col: m.index + 1, len: Math.max(1, m[0].length), text: l.length > 260 ? l.slice(Math.max(0, m.index - 60), m.index + 200) : l }); if (++total >= 3000) capped = true; }
    });
    if (hits.length) results.push({ file: f, hits });
    if (capped) break;
  }
  return { results, total, capped };
}
async function replaceText(q: string, o: SearchOpts, repl: string, files: string[]) {
  if (!root || !q) return 0;
  const re = searchRe(q, o); let n = 0;
  for (const f of files) {
    const p = abs(f);
    const t = await fsp.readFile(p, 'utf8');
    let c = 0; const nt = t.replace(re, (...a) => { c++; return o.regex ? repl.replace(/\$(\d)/g, (_x, d) => a[Number(d)] ?? '') : repl; });
    if (c) { await fsp.writeFile(p, nt, 'utf8'); n += c; }
  }
  return n;
}

// ---------------------------------------------------------------- Git
const git = (args: string[], cwd = root) => new Promise<string>((ok, bad) => {
  if (!cwd) return bad(new Error('Nenhum projeto aberto.'));
  execFile('git', args, { cwd, env: { ...process.env, PATH: PATH_ENV, GIT_OPTIONAL_LOCKS: '0' }, maxBuffer: 30e6 }, (e, so, se) => (e ? bad(new Error(String(se || e.message).trim())) : ok(String(so))));
});
async function gitStatus() {
  if (!root) return { repo: false };
  try { await git(['rev-parse', '--is-inside-work-tree']); } catch { return { repo: false }; }
  const out = await git(['status', '--porcelain=v1', '-b', '--untracked-files=all']);
  const lines = out.split('\n').filter(Boolean);
  const head = lines[0]?.startsWith('## ') ? lines.shift()!.slice(3) : '';
  const branch = head.replace(/^No commits yet on /, '').split('...')[0].trim();
  const ahead = Number(head.match(/ahead (\d+)/)?.[1] || 0), behind = Number(head.match(/behind (\d+)/)?.[1] || 0);
  const top = (await git(['rev-parse', '--show-toplevel'])).trim();
  const files = lines.map((l) => {
    const x = l[0], y = l[1]; let f = l.slice(3); if (f.includes(' -> ')) f = f.split(' -> ')[1];
    f = f.replace(/^"|"$/g, '');
    const full = path.join(top, f);
    const code = x === '?' ? 'U' : (y !== ' ' ? y : x) === 'D' ? 'D' : x === 'A' ? 'A' : x === 'R' ? 'R' : 'M';
    return { file: inside(root!, full) ? path.relative(root!, full).split(path.sep).join('/') : f, code, staged: x !== ' ' && x !== '?' };
  });
  const remote = (await git(['remote', 'get-url', 'origin']).catch(() => '')).trim();
  const upstream = !!(await git(['rev-parse', '--abbrev-ref', '@{u}']).catch(() => '')).trim();
  const commits = !!(await git(['rev-parse', '--verify', 'HEAD']).catch(() => '')).trim();
  return { repo: true, branch, ahead, behind, files, remote, web: webUrl(remote), upstream, commits };
}
const webUrl = (r: string) => { const m = r.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/); return m ? 'https://github.com/' + m[1] : /^https?:/.test(r) ? r.replace(/\.git$/, '') : ''; };

// ---------------------------------------------------------------- GitHub (usa o login do gh, o GitHub CLI)
const gh = (args: string[], cwd = root || HOME) => new Promise<string>((ok, bad) => {
  execFile('gh', args, { cwd, env: { ...process.env, PATH: PATH_ENV, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' }, maxBuffer: 10e6 }, (e, so, se) => (e ? bad(new Error(String(se || e.message).trim().split('\n').slice(-3).join('\n'))) : ok(String(so))));
});
let ghUser: string | null | undefined;
async function ghStatus(force = false) {
  if (ghUser !== undefined && !force) return { installed: ghUser !== null || ghInstalled, user: ghUser };
  try { await gh(['--version']); ghInstalled = true; } catch { ghInstalled = false; ghUser = null; return { installed: false, user: null }; }
  try { ghUser = (await gh(['api', 'user', '--jq', '.login'])).trim() || null; } catch { ghUser = null; }
  return { installed: true, user: ghUser };
}
let ghInstalled = false;
async function ghCreate(o: { name: string; private: boolean; description?: string }) {
  if (!root) throw new Error('Abra um projeto primeiro.');
  const name = String(o.name || path.basename(root)).trim().replace(/\s+/g, '-').replace(/[^A-Za-z0-9._-]/g, '');
  if (!name) throw new Error('Nome de repositório inválido.');
  try { await git(['rev-parse', '--is-inside-work-tree']); } catch { await git(['init', '-b', 'main']); }
  if ((await git(['remote']).catch(() => '')).split('\n').includes('origin')) throw new Error('Este projeto já está ligado a um repositório (origin).');
  const gi = path.join(root, '.gitignore');
  if (!fs.existsSync(gi)) await fsp.writeFile(gi, 'node_modules/\ndist/\n.DS_Store\n.env\n.env.*\n*.log\n', 'utf8');
  await git(['add', '-A']);
  const hasHead = !!(await git(['rev-parse', '--verify', 'HEAD']).catch(() => '')).trim();
  const staged = !!(await git(['diff', '--cached', '--name-only']).catch(() => '')).trim();
  if (!hasHead || staged) await git(['commit', '-m', hasHead ? 'Atualiza o projeto' : 'Primeira versão']);
  const args = ['repo', 'create', name, o.private ? '--private' : '--public', '--source', '.', '--remote', 'origin', '--push'];
  if (o.description) args.push('--description', o.description);
  await gh(args);
  return webUrl((await git(['remote', 'get-url', 'origin'])).trim());
}
async function gitSync(mode: 'push' | 'pull' | 'sync') {
  const up = !!(await git(['rev-parse', '--abbrev-ref', '@{u}']).catch(() => '')).trim();
  if (mode !== 'push' && up) await git(['pull', '--ff-only']);
  if (mode !== 'pull') await git(up ? ['push'] : ['push', '-u', 'origin', 'HEAD']);
  return true;
}
async function gitMessage() {
  const stat = await git(['diff', 'HEAD', '--stat']).catch(() => git(['diff', '--cached', '--stat']).catch(() => ''));
  const diff = await git(['diff', 'HEAD']).catch(() => '');
  const untracked = (await git(['ls-files', '--others', '--exclude-standard']).catch(() => '')).split('\n').filter(Boolean).slice(0, 40);
  const prompt = `Escreva a mensagem de commit (em português do Brasil) para estas mudanças. Primeira linha curta (até 60 caracteres), no imperativo. Se ajudar, uma linha em branco e até 3 tópicos curtos. Responda SÓ com a mensagem, sem aspas nem markdown, e sem "Co-Authored-By".

Resumo:
${stat}
${untracked.length ? 'Arquivos novos: ' + untracked.join(', ') : ''}

Diff:
${diff.slice(0, 30000)}`;
  return (await claudeOnce(prompt, 'claude-haiku-5-5')).trim().replace(/^```\w*\n?|```$/g, '').trim();
}

// ---------------------------------------------------------------- IPC
function handleIpc(ch: string, fn: (...a: any[]) => any) { ipcMain.handle(ch, (_e: IpcMainInvokeEvent, ...a: any[]) => fn(...a)); }
handleIpc('app:info', () => ({ home: HOME, vault: fs.existsSync(VAULT) ? VAULT : null, mem: MEM, claude: findClaude(), recent: cfg.recent.filter((d) => fs.existsSync(d)), last: cfg.last && fs.existsSync(cfg.last) ? cfg.last : null, myProjects: MY_PROJ, pty: !!pty }));
handleIpc('project:pick', async () => { const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'], defaultPath: root || MY_PROJ }); return r.canceled ? null : r.filePaths[0]; });
handleIpc('project:open', (dir: string) => openProject(dir));
handleIpc('project:create', async (name: string) => {
  const slug = String(name || 'novo-projeto').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'novo-projeto';
  let dir = path.join(MY_PROJ, slug), n = 2;
  while (fs.existsSync(dir)) dir = path.join(MY_PROJ, `${slug}-${n++}`);
  await copyDir(path.join(APP_ROOT, 'template'), dir);
  delete cfg.sessions[dir]; saveCfg();
  // projeto novo nasce em branco, só com o nome escolhido
  const nome = String(name || path.basename(dir)).trim() || path.basename(dir);
  const htmlNome = nome.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
  for (const f of ['index.html', 'README.md', 'src/main.ts']) {
    const p = path.join(dir, f);
    try { const t = await fsp.readFile(p, 'utf8'); await fsp.writeFile(p, t.split('{{NOME}}').join(f.endsWith('.ts') ? nome.replace(/[\\']/g, '') : f.endsWith('.html') ? htmlNome : nome), 'utf8'); } catch { /* sem o arquivo */ }
  }
  return dir;
});
handleIpc('project:jarvis', async () => {
  try { return (await fsp.readdir(MY_PROJ, { withFileTypes: true })).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => ({ name: e.name, path: path.join(MY_PROJ, e.name) })); } catch { return []; }
});
handleIpc('fs:list', async () => (root ? { files: await walk(root), dirs: await emptyDirs(root) } : { files: [], dirs: [] }));
handleIpc('fs:read', async (r: string) => readAny(abs(r)));
handleIpc('fs:write', async (r: string, text: string) => { const p = abs(r); await fsp.mkdir(path.dirname(p), { recursive: true }); await fsp.writeFile(p, text, 'utf8'); return true; });
handleIpc('fs:mkdir', async (r: string) => { await fsp.mkdir(abs(r), { recursive: true }); return true; });
handleIpc('fs:trash', async (r: string) => { await shell.trashItem(abs(r)); return true; });
handleIpc('fs:rename', async (a: string, b: string) => { const pb = abs(b); if (fs.existsSync(pb)) throw new Error('Já existe ' + b); await fsp.mkdir(path.dirname(pb), { recursive: true }); await fsp.rename(abs(a), pb); return true; });
handleIpc('fs:reveal', (r: string) => shell.showItemInFolder(r ? abs(r) : root || HOME));
const vaultDir = (w?: string) => (w === 'mem' ? MEM : VAULT);
handleIpc('vault:list', async (w?: string) => (fs.existsSync(vaultDir(w)) ? walk(vaultDir(w), (f) => /\.(md|canvas|txt)$/i.test(f), 3000) : []));
handleIpc('vault:read', async (r: string, w?: string) => readAny(abs(r, vaultDir(w))));
handleIpc('vault:reveal', (w?: string) => shell.openPath(vaultDir(w)));
// biblioteca do gerador de prompts: Vitral Memória/Prompts/{Desenvolvimento,Prompts}
const PROMPTS = path.join(MEM, 'Prompts');
handleIpc('prompts:reveal', async () => { for (const s of ['Desenvolvimento', 'Prompts']) await fsp.mkdir(path.join(PROMPTS, s), { recursive: true }); return shell.openPath(PROMPTS); });

// ---------------------------------------------------------------- voz (usa o ouvido e a voz do motor do Jarvis: Whisper e Kokoro, locais)
const JPORT = (() => { try { return JSON.parse(fs.readFileSync(path.join(JARVIS_MOTOR, 'config.json'), 'utf8')).port || 8765; } catch { return 8765; } })();
const JURL = `http://127.0.0.1:${JPORT}`;
let motorStarting: Promise<boolean> | null = null;
async function motorUp(): Promise<boolean> {
  try { const r = await fetch(JURL + '/api/config', { signal: AbortSignal.timeout(1500) }); if (r.ok) return true; } catch { /* desligado */ }
  if (motorStarting) return motorStarting;
  const py = path.join(JARVIS_MOTOR, '.venv/bin/python');
  if (!fs.existsSync(py)) return false;
  motorStarting = (async () => {
    note('voz: ligando o motor do Jarvis');
    const p = spawn(py, ['server.py'], { cwd: JARVIS_MOTOR, detached: true, stdio: 'ignore', env: { ...process.env, PATH: PATH_ENV } });
    p.unref();
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      try { const r = await fetch(JURL + '/api/config', { signal: AbortSignal.timeout(1500) }); if (r.ok) return true; } catch { /* ainda subindo */ }
    }
    return false;
  })();
  const ok = await motorStarting; motorStarting = null; return ok;
}
handleIpc('voice:check', async () => {
  if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('microphone') !== 'granted') {
    const ok = await systemPreferences.askForMediaAccess('microphone');
    if (!ok) return { ok: false, why: 'mic' };
  }
  return { ok: await motorUp(), why: 'motor' };
});
handleIpc('voice:stt', async (data: ArrayBuffer, mime: string) => {
  if (!(await motorUp())) throw new Error('O ouvido do Jarvis (Whisper) não está disponível.');
  const fd = new FormData();
  fd.append('audio', new Blob([Buffer.from(data)], { type: mime || 'audio/webm' }), 'fala.webm');
  const r = await fetch(JURL + '/api/transcribe', { method: 'POST', body: fd });
  const j: any = await r.json();
  if (j.error) throw new Error(j.error);
  return String(j.text || '');
});
let sayProc: ChildProcess | null = null;
handleIpc('voice:tts', async (text: string) => {
  try {
    if (await motorUp()) {
      const r = await fetch(JURL + '/api/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
      if (r.status === 200) return new Uint8Array(await r.arrayBuffer());
    }
  } catch (e) { note('tts: ' + e); }
  return null;
});
handleIpc('voice:say', (text: string) => new Promise<boolean>((ok) => { sayProc?.kill(); sayProc = spawn('say', ['-v', 'Luciana', text.slice(0, 1500)]); sayProc.on('close', () => ok(true)); sayProc.on('error', () => ok(false)); }));
handleIpc('voice:hush', () => { sayProc?.kill(); sayProc = null; return true; });
handleIpc('attach:save', async (name: string, data: ArrayBuffer) => {
  const ext = (path.extname(name || '').slice(1) || 'png').toLowerCase().replace(/[^a-z0-9]/g, '');
  const p = path.join(ATTACH, `${Date.now()}-${randomUUID().slice(0, 8)}.${ext}`);
  await fsp.writeFile(p, Buffer.from(data));
  return p;
});
handleIpc('attach:pick', async () => { const r = await dialog.showOpenDialog(win!, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Imagens e arquivos', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'pdf', 'txt', 'md', 'json', 'csv', '*'] }] }); return r.canceled ? [] : r.filePaths; });
handleIpc('claude:send', (o: SendOpts) => { if (claudeProc) throw new Error('O Claude ainda está trabalhando.'); runClaude(o); return true; });
handleIpc('claude:steer', (o: { text: string; context: string }) => {
  const p = claudeProc; if (!p?.stdin?.writable) return null;
  const id = randomUUID(); waiting.add(id);
  if (toClaude(p, userMsg(withContext(o), id))) return id;
  waiting.delete(id); return null;
});
handleIpc('claude:unqueue', (id: string) => { const p = claudeProc; return !!p && waiting.has(id) && toClaude(p, { type: 'control_request', request_id: randomUUID(), request: { subtype: 'cancel_async_message', message_uuid: id } }); });
handleIpc('claude:stop', () => { const p = claudeProc; if (!p) return false; p.kill('SIGINT'); setTimeout(() => { if (!p.killed) p.kill('SIGTERM'); }, 2000); return true; });
handleIpc('claude:reset', () => { if (root) { delete cfg.sessions[root]; saveCfg(); } return true; });
handleIpc('claude:approve', (id: string, allow: boolean) => { approvals.get(id)?.({ allow }); return true; });
handleIpc('claude:undo', async (turn: string) => {
  const s = snapshots.get(turn); if (!s) return false;
  for (const [f, c] of s) { if (c === null) { try { await shell.trashItem(f); } catch { /* já não existe */ } } else { await fsp.mkdir(path.dirname(f), { recursive: true }); await fsp.writeFile(f, c, 'utf8'); } }
  snapshots.delete(turn); return true;
});
handleIpc('prompts:generate', (o: GenOpts) => generatePrompt(o));
handleIpc('prompts:cancel', () => { genProc?.kill('SIGTERM'); return true; });
handleIpc('claude:inline', (q) => inlineEdit(q));
handleIpc('skills:list', async (force?: boolean) => {
  if (!root) return [];
  if (!force && skillCache.has(root)) return skillCache.get(root);
  const r = root, sk = await probeSkills(r);
  if (sk.length) skillCache.set(r, sk);
  return sk.length ? sk : buildSkills([...(await skillFiles()).keys()].filter(skillFilter(r)), []);
});
handleIpc('search:text', (q: string, o: SearchOpts) => searchText(q, o));
handleIpc('search:replace', (q: string, o: SearchOpts, repl: string, files: string[]) => replaceText(q, o, repl, files));
handleIpc('git:status', () => gitStatus());
handleIpc('git:head', async (f: string) => { try { return await git(['show', 'HEAD:./' + f]); } catch { return ''; } });
handleIpc('git:init', async () => { await git(['init']); return true; });
handleIpc('git:commit', async (msg: string) => { await git(['add', '-A']); return git(['commit', '-m', msg]); });
handleIpc('git:message', () => gitMessage());
handleIpc('gh:status', (force?: boolean) => ghStatus(force));
handleIpc('gh:create', (o: { name: string; private: boolean; description?: string }) => ghCreate(o));
handleIpc('git:sync', (mode: 'push' | 'pull' | 'sync') => gitSync(mode));
handleIpc('menu:autosave', (on: boolean) => { const it = Menu.getApplicationMenu()?.getMenuItemById('autosave'); if (it) it.checked = !!on; return true; });
handleIpc('term:create', (c: number, r: number) => termCreate(c, r));
ipcMain.on('term:write', (_e, id: number, d: string) => terms.get(id)?.write(d));
ipcMain.on('term:resize', (_e, id: number, c: number, r: number) => terms.get(id)?.resize(c, r));
handleIpc('term:kill', (id: number) => { terms.get(id)?.kill(); terms.delete(id); return true; });
handleIpc('open:external', (u: string) => { if (/^https?:\/\//.test(u)) shell.openExternal(u); return true; });

// ---------------------------------------------------------------- janela
protocol.registerSchemesAsPrivileged([{ scheme: 'vitral', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

function createWindow() {
  win = new BrowserWindow({
    width: 1500, height: 960, minWidth: 900, minHeight: 600,
    title: 'Vitral', show: app.isPackaged || !process.env.VITRAL_OCULTO,
    titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 19 },
    vibrancy: 'under-window', visualEffectState: 'active', backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, spellcheck: false },
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('vitral://')) e.preventDefault(); });
  win.loadURL('vitral://app/renderer/index.html');
  win.on('closed', () => { win = null; });
  win.webContents.on('console-message', (e: any) => { if ((e.level === 'error' || e.level === 'warning' || e.level === 3 || e.level === 2) && !/Autofill|Electron Security/i.test(e.message || '')) note(`[tela] ${e.message} (${e.sourceId || ''}:${e.lineNumber || ''})`); });
  if (!app.isPackaged && process.env.VITRAL_TEST_JS) win.webContents.once('did-finish-load', () => setTimeout(() => win?.webContents.executeJavaScript(process.env.VITRAL_TEST_JS!).catch((e) => note('teste: ' + e)), 4000));
  // VITRAL_SHOT=arquivo.png: tira uma foto da janela depois de abrir (para testes)
  if (!app.isPackaged && process.env.VITRAL_SHOT) setTimeout(async () => { try { const img = await win!.webContents.capturePage(); fs.writeFileSync(process.env.VITRAL_SHOT!, img.toPNG()); note('foto salva'); } catch (e) { note('foto: ' + e); } }, Number(process.env.VITRAL_SHOT_MS || 6000));
}

function menu() {
  const go = (cmd: string) => () => send('menu', cmd);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { label: 'Arquivo', submenu: [
      { label: 'Novo arquivo', accelerator: 'CmdOrCtrl+N', click: go('new-file') },
      { label: 'Novo projeto…', accelerator: 'CmdOrCtrl+Shift+N', click: go('new-project') },
      { label: 'Abrir pasta…', accelerator: 'CmdOrCtrl+O', click: go('open-folder') },
      { label: 'Abrir projeto recente…', accelerator: 'CmdOrCtrl+R', click: go('recent') },
      { type: 'separator' },
      { label: 'Salvar', accelerator: 'CmdOrCtrl+S', click: go('save') },
      { label: 'Salvar tudo', accelerator: 'Alt+CmdOrCtrl+S', click: go('save') },
      { id: 'autosave', label: 'Salvar automaticamente', type: 'checkbox', checked: true, click: go('toggle-autosave') },
      { label: 'Fechar aba', accelerator: 'CmdOrCtrl+W', click: go('close-tab') },
      { type: 'separator' },
      { label: 'Mostrar no Finder', click: go('reveal') },
    ] },
    { label: 'Editar', submenu: [
      { label: 'Desfazer', accelerator: 'CmdOrCtrl+Z', click: go('undo') },
      { label: 'Refazer', accelerator: 'Shift+CmdOrCtrl+Z', click: go('redo') },
      { type: 'separator' },
      { role: 'cut', label: 'Recortar' }, { role: 'copy', label: 'Copiar' }, { role: 'paste', label: 'Colar' },
      { label: 'Selecionar tudo', accelerator: 'CmdOrCtrl+A', click: go('selectall') },
      { type: 'separator' },
      { label: 'Localizar', accelerator: 'CmdOrCtrl+F', click: go('find') },
      { label: 'Substituir', accelerator: 'Alt+CmdOrCtrl+F', click: go('replace') },
      { label: 'Buscar em todos os arquivos', accelerator: 'Shift+CmdOrCtrl+F', click: go('search') },
      { label: 'Substituir em todos os arquivos', accelerator: 'Shift+CmdOrCtrl+H', click: go('search-replace') },
      { type: 'separator' },
      { label: 'Formatar documento', accelerator: 'Shift+Alt+F', click: go('format') },
      { label: 'Comentar linha', accelerator: 'CmdOrCtrl+/', click: go('comment') },
    ] },
    { label: 'Ir', submenu: [
      { label: 'Ir para arquivo…', accelerator: 'CmdOrCtrl+P', click: go('palette') },
      { label: 'Ir para linha…', accelerator: 'Ctrl+G', click: go('goto-line') },
      { label: 'Ir para símbolo…', accelerator: 'Shift+CmdOrCtrl+O', click: go('symbol') },
      { label: 'Ir para definição', accelerator: 'F12', click: go('definition') },
      { label: 'Próximo problema', accelerator: 'F8', click: go('next-problem') },
    ] },
    { label: 'Ver', submenu: [
      { label: 'Paleta de comandos…', accelerator: 'Shift+CmdOrCtrl+P', click: go('commands') },
      { type: 'separator' },
      { label: 'Explorador', accelerator: 'Shift+CmdOrCtrl+E', click: go('view-files') },
      { label: 'Busca', click: go('search') },
      { label: 'Git', accelerator: 'Ctrl+Shift+G', click: go('view-git') },
      { label: 'Mostrar/ocultar barra lateral', accelerator: 'CmdOrCtrl+B', click: go('toggle-side') },
      { label: 'Claude', accelerator: 'CmdOrCtrl+L', click: go('focus-chat') },
      { label: 'Conversar por voz', accelerator: 'Alt+CmdOrCtrl+V', click: go('voice') },
      { label: 'Terminal', accelerator: 'Ctrl+`', click: go('toggle-term') },
      { label: 'Problemas', accelerator: 'Shift+CmdOrCtrl+M', click: go('toggle-prob') },
      { type: 'separator' },
      { label: 'Modo foco (só o editor ou o preview)', accelerator: 'Ctrl+CmdOrCtrl+Z', click: go('focus-mode') },
      { label: 'Quebra de linha', accelerator: 'Alt+Z', click: go('wrap') },
      { label: 'Minimapa', click: go('minimap') },
      { type: 'separator' },
      { label: 'Só código', accelerator: 'CmdOrCtrl+1', click: go('layout-code') },
      { label: 'Código e preview', accelerator: 'CmdOrCtrl+2', click: go('layout-split') },
      { label: 'Só preview', accelerator: 'CmdOrCtrl+3', click: go('layout-preview') },
      { type: 'separator' },
      { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' },
      { role: 'togglefullscreen' }, { role: 'toggleDevTools' },
    ] },
    { role: 'windowMenu' },
  ]));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(async () => {
    protocol.handle('vitral', (req) => {
      const u = new URL(req.url);
      const f = path.normalize(path.join(APP_ROOT, decodeURIComponent(u.pathname)));
      if (!inside(APP_ROOT, f)) return new Response('proibido', { status: 403 });
      return net.fetch(pathToFileURL(f).toString());
    });
    await startApi();
    session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details: any) => cb(perm === 'media' && (!details?.mediaTypes || details.mediaTypes.every((t: string) => t === 'audio')) && wc.getURL().startsWith('vitral://')));
    session.defaultSession.setPermissionCheckHandler((wc, perm) => perm === 'media' && !!wc && wc.getURL().startsWith('vitral://'));
    menu();
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
  app.on('before-quit', () => { claudeProc?.kill('SIGTERM'); genProc?.kill('SIGTERM'); for (const t of terms.values()) t.kill(); });
}
