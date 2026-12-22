// ChatGPT Image como ferramenta do Claude (servidor MCP por stdio).
// O Claude Code continua no comando: quando precisa de uma imagem, chama "gerar_imagem" e esta ponte
// roda o Codex CLI, que usa o login da assinatura do ChatGPT. Não há chave de API.
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawn, execFileSync, ChildProcess } from 'child_process';

const HOME = os.homedir();
const ROOT = fs.realpathSync(process.env.VITRAL_ROOT || process.cwd());
const ATTACH = process.env.VITRAL_ATTACH || '';
const LIMIT = 8 * 60 * 1000;
const running = new Set<ChildProcess>();
const out = (msg: unknown) => process.stdout.write(JSON.stringify(msg) + '\n');

function findCodex(): string | null {
  const names: string[] = [process.env.VITRAL_CODEX || ''];
  for (const d of (process.env.PATH || '').split(':')) if (d) names.push(path.join(d, 'codex'));
  names.push('/Applications/Codex.app/Contents/Resources/codex', '/Applications/ChatGPT.app/Contents/Resources/codex');
  // a extensão oficial da OpenAI para o VS Code já traz o Codex; a mais nova primeiro
  const arch = process.arch === 'arm64' ? 'macos-aarch64' : 'macos-x86_64';
  for (const ed of ['.vscode', '.cursor']) {
    const base = path.join(HOME, ed, 'extensions');
    let dirs: string[] = [];
    try { dirs = fs.readdirSync(base).filter((x) => x.startsWith('openai.chatgpt-')); } catch { continue; }
    dirs.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    names.push(...dirs.map((d) => path.join(base, d, 'bin', arch, 'codex')));
  }
  return names.find((n) => { try { fs.accessSync(n, fs.constants.X_OK); return fs.statSync(n).isFile(); } catch { return false; } }) || null;
}

const inside = (base: string, p: string) => { const r = path.relative(base, p); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };

// destino sempre dentro do projeto (seguindo atalhos) e sem escrever por cima de nada
function target(dest: string): string {
  const p = path.resolve(ROOT, dest);
  if (!/\.(png|jpe?g)$/i.test(p)) throw new Error('O destino precisa terminar em .png ou .jpg.');
  let up = path.dirname(p);
  while (!fs.existsSync(up)) up = path.dirname(up);
  if (!inside(ROOT, p) || !inside(ROOT, fs.realpathSync(up))) throw new Error('O destino precisa ficar dentro do projeto aberto.');
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const { dir, name, ext } = path.parse(p);
  let free = p;
  for (let i = 2; fs.existsSync(free); i++) free = path.join(dir, `${name}-v${i}${ext}`);
  return free;
}

function reference(r: string): string {
  const p = fs.realpathSync(path.resolve(ROOT, r));
  if (!inside(ROOT, p) && !(ATTACH && fs.existsSync(ATTACH) && inside(fs.realpathSync(ATTACH), p))) throw new Error('Referência fora do projeto: ' + r);
  if (!/\.(png|jpe?g|webp|gif)$/i.test(p)) throw new Error('A referência precisa ser uma imagem: ' + r);
  return p;
}

function runCodex(bin: string, prompt: string, refs: string[]): Promise<string> {
  return new Promise((ok, fail) => {
    const env = { ...process.env };
    for (const k of ['ELECTRON_RUN_AS_NODE', 'VITRAL_PORT', 'VITRAL_TOKEN', 'OPENAI_API_KEY', 'CODEX_API_KEY']) delete env[k];
    const args = ['exec', '--json', '--ephemeral', '--skip-git-repo-check', '-s', 'read-only', '-c', 'model_reasoning_effort="low"', '-C', ROOT, ...refs.map((r) => '--image=' + r), '-'];
    const p = spawn(bin, args, { cwd: ROOT, env, stdio: ['pipe', 'pipe', 'pipe'] });
    running.add(p);
    let buf = '', err = '', thread = '', said = '', problem = '', late = false;
    const timer = setTimeout(() => { late = true; p.kill(); }, LIMIT);
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (c: string) => {
      buf += c;
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        let ev: any; try { ev = JSON.parse(line); } catch { continue; }
        if (ev.type === 'thread.started') thread = ev.thread_id || '';
        else if (ev.type === 'item.completed' && ev.item?.type === 'agent_message') said = ev.item.text || '';
        else if (ev.type === 'error' || ev.type === 'turn.failed') problem = ev.message || ev.error?.message || problem;
      }
    });
    p.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    p.stdin.on('error', () => { /* o Codex fechou antes */ });
    p.on('error', (e) => { clearTimeout(timer); running.delete(p); fail(e); });
    p.on('close', (code) => {
      clearTimeout(timer); running.delete(p);
      if (late) return fail(new Error('O ChatGPT demorou demais e o pedido foi cancelado.'));
      const dir = path.join(process.env.CODEX_HOME || path.join(HOME, '.codex'), 'generated_images', thread);
      let imgs: string[] = [];
      if (/^[\w-]+$/.test(thread)) try { imgs = fs.readdirSync(dir).filter((f) => /\.png$/i.test(f)).map((f) => path.join(dir, f)); } catch { /* nenhuma */ }
      imgs.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
      if (imgs[0]) return ok(imgs[0]);
      const why = problem || said || (code ? err.trim().split('\n').slice(-3).join('\n') : '');
      fail(new Error('O ChatGPT não devolveu imagem.' + (why ? ' Motivo: ' + why : '')));
    });
    p.stdin.end(prompt);
  });
}

async function generate(a: any) {
  if (!String(a?.pedido || '').trim()) throw new Error('Faltou descrever a imagem.');
  const bin = findCodex();
  if (!bin) throw new Error('Não achei o Codex neste Mac. Instale a extensão oficial da OpenAI no VS Code (ou o Codex CLI) e entre com a conta do ChatGPT.');
  target(String(a.destino || '')); // valida antes de gastar o limite do plano
  const refs = (Array.isArray(a.referencias) ? a.referencias : []).slice(0, 5).map((r: any) => reference(String(r)));
  const prompt = `Use your built-in image generation tool exactly once. Do not run shell commands, do not read files or skills, do not edit files, and do not use any API key or CLI fallback.
${refs.length ? 'The attached images are references: follow them as the request says.\n' : ''}${a.transparente ? 'The background must be transparent.\n' : ''}When the image is done, reply only "ok". If you cannot generate it, reply with the reason in one sentence.

Image request:
${String(a.pedido)}`;
  const src = await runCodex(bin, prompt, refs);
  const dst = target(String(a.destino));
  if (/\.png$/i.test(dst)) fs.copyFileSync(src, dst, fs.constants.COPYFILE_EXCL);
  else execFileSync('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '88', src, '--out', dst], { stdio: 'ignore' });
  const content: any[] = [{ type: 'text', text: 'Imagem salva em: ' + path.relative(ROOT, dst).split(path.sep).join('/') }];
  // miniatura para o Claude ver e julgar o resultado
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vitral-img-'));
  try {
    const mini = path.join(tmp, 'm.jpg');
    execFileSync('/usr/bin/sips', ['-Z', '900', '-s', 'format', 'jpeg', '-s', 'formatOptions', '75', src, '--out', mini], { stdio: 'ignore' });
    content.push({ type: 'image', data: fs.readFileSync(mini).toString('base64'), mimeType: 'image/jpeg' });
  } catch { /* sem miniatura */ } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  return content;
}

const TOOL = {
  name: 'gerar_imagem',
  description: 'Cria ou edita uma imagem com o ChatGPT Image (conta ChatGPT do usuário, consome o limite do plano) e salva no projeto. Leva cerca de 1 minuto. Serve para texturas e fundos de cenas 3D, fotos, ilustrações e referências visuais. Devolve o caminho salvo e uma miniatura.',
  inputSchema: {
    type: 'object',
    properties: {
      pedido: { type: 'string', description: 'Descrição completa da imagem: assunto, estilo, luz, enquadramento, proporção e o que evitar. Para editar, diga o que muda e o que fica igual.' },
      destino: { type: 'string', description: 'Caminho no projeto terminando em .png ou .jpg, por exemplo public/texturas/carvalho.jpg. Se já existir, salva como -v2.' },
      referencias: { type: 'array', items: { type: 'string' }, description: 'Até 5 imagens do projeto ou anexadas, para editar ou usar como referência.' },
      transparente: { type: 'boolean', description: 'Fundo transparente (use destino .png).' },
    },
    required: ['pedido', 'destino'],
  },
};

let queue: Promise<unknown> = Promise.resolve(); // uma imagem por vez
async function onMessage(m: any) {
  const { id, method, params } = m;
  if (method === 'initialize') return out({ jsonrpc: '2.0', id, result: { protocolVersion: params?.protocolVersion || '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'chatgpt', version: '1.0.0' } } });
  if (method === 'tools/list') return out({ jsonrpc: '2.0', id, result: { tools: [TOOL] } });
  if (method === 'tools/call') {
    const job = queue.then(() => generate(params?.arguments));
    queue = job.catch(() => { /* respondido abaixo */ });
    try { out({ jsonrpc: '2.0', id, result: { content: await job } }); }
    catch (e: any) { out({ jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: String(e?.message || e) }] } }); }
    return;
  }
  if (method === 'ping') return out({ jsonrpc: '2.0', id, result: {} });
  if (id !== undefined) out({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Método desconhecido: ' + method } });
}

const quit = () => { for (const p of running) p.kill(); process.exit(0); };
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c: string) => {
  buf += c;
  let i: number;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    try { onMessage(JSON.parse(line)); } catch { /* linha inválida */ }
  }
});
process.stdin.on('end', quit);
process.on('SIGTERM', quit);
process.on('SIGINT', quit);
