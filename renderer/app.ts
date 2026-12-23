// Vitral — interface (roda na janela do Electron)
declare global { interface Window { api: any; require: any; monaco: any; MonacoEnvironment: any; Terminal: any; FitAddon: any } }
export {};

const api = window.api;
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const $$ = (s: string) => [...document.querySelectorAll<HTMLElement>(s)];
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const app = $('#app');

// ---------------------------------------------------------------- estado
const load = <T>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? { ...d, ...JSON.parse(v) } : d; } catch { return d; } };
const UI = load('vitral:ui', { layout: 'split', side: true, chatOpen: true, panel: false, ptab: 'term', ef: 0.5, cw: 0, ph: 240, dev: 'full', model: 'claude-opus-5-6', perm: 'ask', ctx: true, conn: true, chrome: false, effort: '', vOpen: false,
  autosave: true, vtab: 'mem', pkind: 'Desenvolvimento', focus: false, view: 'files', think: false, wrap: false, minimap: true, sCase: false, sWord: false, sRe: false });
const MODEL_ALIAS: Record<string, string> = { opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-6', haiku: 'claude-haiku-5-5' };
if (MODEL_ALIAS[UI.model]) UI.model = MODEL_ALIAS[UI.model];
const saveUI = () => { try { localStorage.setItem('vitral:ui', JSON.stringify(UI)); } catch { /* cheio */ } };

type Part =
  | { k: 'text'; t: string }
  | { k: 'tool'; id: string; name: string; cat: string; summary: string; detail: string; file: string | null; ok?: boolean; out?: string; open?: boolean }
  | { k: 'appr'; id: string; name: string; summary: string; detail: string; state: 'wait' | 'yes' | 'no' | 'gone' };
type Msg =
  | { role: 'user'; text: string; atts?: { name: string; thumb?: string }[] }
  | { role: 'assistant'; parts: Part[]; err?: string; meta?: string; turn?: string; changes?: string[]; undone?: boolean; live?: boolean };
type Doc = { kind: 'text' | 'image' | 'binary'; text?: string; url?: string; size?: number; model?: any; dirty?: boolean; t?: any };

const S = {
  root: null as string | null, name: '', port: 0,
  files: [] as string[], dirs: [] as string[], vfiles: [] as string[], mfiles: [] as string[],
  open: [] as string[], active: null as string | null,
  collapsed: {} as Record<string, boolean>, vcollapsed: {} as Record<string, boolean>,
  chat: [] as Msg[], info: null as any,
  git: {} as Record<string, string>, skills: null as null | { name: string; desc: string; kind: string }[],
};
const docs = new Map<string, Doc>();
const flash = new Set<string>();
// notas fora do projeto: "cofre:" = cofre do Jarvis (dia a dia), "mem:" = memória do Vitral (TI)
const isVault = (k: string) => k.startsWith('cofre:') || k.startsWith('mem:');
const isMem = (k: string) => k.startsWith('mem:');
const storeOf = (k: string) => (isMem(k) ? 'mem' : 'jarvis');
const notesOf = (w: string) => (w === 'mem' ? S.mfiles : S.vfiles);
const pfx = (w: string) => (w === 'mem' ? 'mem:' : 'cofre:');
const label = (w: string) => (w === 'mem' ? 'Memória' : 'Cofre');
const relOf = (k: string) => (isVault(k) ? k.slice(k.indexOf(':') + 1) : k);
const base = (p: string) => p.split('/').pop() || p;
const ext = (p: string) => (p.includes('.') ? p.split('.').pop()!.toLowerCase() : '');

// ---------------------------------------------------------------- ícones (estilo Material Icon Theme)
const FI: Record<string, [string, string, number]> = { html: ['#e44d26', '<>', 7.5], htm: ['#e44d26', '<>', 7.5], css: ['#42a5f5', '#', 10], scss: ['#ec407a', 'S', 9], sass: ['#ec407a', 'S', 9], js: ['#ffca28', 'JS', 6.8], mjs: ['#ffca28', 'JS', 6.8], cjs: ['#ffca28', 'JS', 6.8], jsx: ['#26c6da', 'JSX', 5.2], ts: ['#3d8fd1', 'TS', 6.8], mts: ['#3d8fd1', 'TS', 6.8], tsx: ['#26c6da', 'TSX', 5.2], json: ['#fbc02d', '{ }', 6.4], md: ['#42a5f5', 'M↓', 6.4], svg: ['#ffb300', '◇', 10], png: ['#26a69a', '▣', 9], jpg: ['#26a69a', '▣', 9], jpeg: ['#26a69a', '▣', 9], gif: ['#26a69a', '▣', 9], webp: ['#26a69a', '▣', 9], txt: ['#90a4ae', '≡', 10], py: ['#4b8bbe', 'Py', 6.8], sh: ['#c3e88d', '$_', 6.6], yml: ['#f07178', 'Y', 9], yaml: ['#f07178', 'Y', 9], vue: ['#41b883', 'V', 9], php: ['#8892bf', 'php', 5], go: ['#00add8', 'Go', 6.8], rs: ['#f78c6c', 'Rs', 6.8], lock: ['#90a4ae', '⌂', 9], env: ['#ffca28', '•', 12], gitignore: ['#f4511e', 'G', 9], canvas: ['#c792ea', '◈', 9] };
function icon(p: string) {
  const name = base(p).toLowerCase();
  const f = name === 'package.json' ? ['#8bc34a', 'npm', 5] as [string, string, number] : name === 'tsconfig.json' ? ['#3d8fd1', 'TS', 6.8] as [string, string, number] : FI[ext(p)] || FI[name.replace(/^\./, '')] || ['#90a4ae', '•', 12] as [string, string, number];
  return `<svg class="fi" viewBox="0 0 16 16" aria-hidden="true"><text x="8" y="${f[2] > 9 ? 12 : 11.2}" text-anchor="middle" fill="${f[0]}" font-size="${f[2]}" font-weight="800" font-family="-apple-system,Arial,sans-serif">${esc(f[1])}</text></svg>`;
}
const SPECIAL_DIR: Record<string, string> = { src: '#4caf50', public: '#03a9f4', components: '#ffc107', assets: '#ffb300', styles: '#42a5f5', css: '#42a5f5', scripts: '#c3e88d', lib: '#c792ea', test: '#ff7043', tests: '#ff7043', docs: '#42a5f5', images: '#26a69a', img: '#26a69a', pages: '#ef5350', api: '#ffca28', server: '#ff7043', Jarvis: '#80cbc4', Projetos: '#c792ea' };
const folder = (o: boolean, name = '') => `<svg class="fi" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 3.5A1 1 0 0 1 2.5 2.5h3.6l1.4 1.5h6a1 1 0 0 1 1 1V12.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1Z" fill="${SPECIAL_DIR[name] || (o ? '#80cbc4' : '#90a4ae')}"/>${o ? '<path d="M1.5 6.5h13v6a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1Z" fill="#000" opacity=".2"/>' : ''}</svg>`;
const chev = (o: boolean) => `<svg class="chev${o ? ' o' : ''}" viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m4.5 2.5 3.5 3.5-3.5 3.5"/></svg>`;
const SVG = {
  pen: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20h4L19 9l-4-4L4 16Z"/></svg>',
  trash: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/></svg>',
  plus: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>',
  x: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  ok: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#c3e88d" stroke-width="2.6"><path d="m5 12 5 5 9-10"/></svg>',
  no: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#f07178" stroke-width="2.6"><path d="M6 6l12 12M18 6 6 18"/></svg>',
};
const CAT: Record<string, string> = {
  read: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
  edit: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20h4L19 9l-4-4L4 16Z"/></svg>',
  bash: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m5 8 4 4-4 4M12 16h7"/></svg>',
  search: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  web: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
  todo: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m4 7 2 2 4-4M4 17l2 2 4-4M13 7h7M13 17h7"/></svg>',
  agent: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>',
  image: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="m4 18 5-5 4 4 3-3 4 4"/></svg>',
  mcp: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 7V3M15 7V3M6 7h12v4a6 6 0 0 1-12 0ZM12 17v4"/></svg>',
  tool: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 6a4 4 0 0 0 5 5l-9 9a2 2 0 0 1-3-3l9-9a4 4 0 0 0-2-2Z"/></svg>',
};
const LANG: Record<string, string> = { html: 'html', htm: 'html', css: 'css', scss: 'scss', sass: 'scss', less: 'less', js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', mts: 'typescript', tsx: 'typescript', json: 'json', md: 'markdown', svg: 'xml', xml: 'xml', py: 'python', sh: 'shell', zsh: 'shell', yml: 'yaml', yaml: 'yaml', php: 'php', go: 'go', rs: 'rust', java: 'java', swift: 'swift', rb: 'ruby', sql: 'sql', vue: 'html', c: 'c', cpp: 'cpp', h: 'cpp', cs: 'csharp', kt: 'kotlin', dockerfile: 'dockerfile', ini: 'ini', toml: 'ini', env: 'ini', canvas: 'json' };
const LNAME: Record<string, string> = { html: 'HTML', css: 'CSS', scss: 'SCSS', less: 'Less', javascript: 'JavaScript', typescript: 'TypeScript', json: 'JSON', markdown: 'Markdown', xml: 'XML', python: 'Python', shell: 'Shell', yaml: 'YAML', php: 'PHP', go: 'Go', rust: 'Rust', java: 'Java', swift: 'Swift', ruby: 'Ruby', sql: 'SQL', c: 'C', cpp: 'C++', csharp: 'C#', kotlin: 'Kotlin', dockerfile: 'Dockerfile', ini: 'Config', plaintext: 'Texto' };
const lang = (p: string) => LANG[ext(p)] || (base(p).toLowerCase() === 'dockerfile' ? 'dockerfile' : 'plaintext');

// ---------------------------------------------------------------- utilidades de interface
let toastT: any, toastFn: (() => void) | null = null;
function toast(msg: string, fn?: () => void, label = 'Desfazer') {
  $('#tmsg').textContent = msg; toastFn = fn || null; $('#tbtn').hidden = !fn; $('#tbtn').textContent = label;
  $('#toast').classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => $('#toast').classList.remove('show'), 5000);
}
$('#tbtn').onclick = () => { toastFn?.(); $('#toast').classList.remove('show'); };
function setSave(k: 'ok' | 'saving' | 'err' | 'dirty') { $('#ssave').innerHTML = `<i class="dot ${k === 'ok' ? '' : k === 'dirty' ? 'off' : k}"></i><b style="font-weight:400">${k === 'ok' ? 'Salvo' : k === 'saving' ? 'Salvando…' : k === 'dirty' ? 'Não salvo · ⌘S' : 'Erro ao salvar'}</b>`; }
const anyDirty = () => [...docs.values()].some((d) => d.dirty);

// ---------------------------------------------------------------- layout
function applyUI() {
  app.dataset.layout = UI.layout; app.dataset.side = UI.side ? 'on' : 'off'; app.dataset.chat = UI.chatOpen ? 'on' : 'off'; app.dataset.panel = UI.panel ? 'on' : 'off'; app.dataset.focus = UI.focus ? 'on' : 'off';
  $('#side').dataset.view = UI.view; $('#focusb').setAttribute('aria-pressed', String(UI.focus));
  $('#aSearch').setAttribute('aria-pressed', String(UI.side && UI.view === 'search')); $('#aGit').setAttribute('aria-pressed', String(UI.side && UI.view === 'git'));
  $('#sauto').textContent = UI.autosave ? 'Autosave ligado' : 'Autosave desligado'; $('#sauto').classList.toggle('off', !UI.autosave);
  $$('.opt[data-o]').forEach((b) => b.setAttribute('aria-pressed', String((UI as any)[b.dataset.o!])));
  $$('#lay button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.l === UI.layout)));
  $$('#dev button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.d === UI.dev)));
  $$('.ptabs>button[data-p]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.p === UI.ptab)));
  $('#termhost').hidden = UI.ptab !== 'term'; $('#logs').hidden = UI.ptab !== 'con'; $('#probs').hidden = UI.ptab !== 'prob'; $('#pnew').hidden = UI.ptab !== 'term'; $('#pclear').hidden = UI.ptab === 'prob';
  $('#stage').dataset.dev = UI.dev;
  $('#aFiles').setAttribute('aria-pressed', String(UI.side && UI.view === 'files')); $('#aChat').setAttribute('aria-pressed', String(UI.chatOpen)); $('#chattop').setAttribute('aria-pressed', String(UI.chatOpen));
  $('#aTerm').setAttribute('aria-pressed', String(UI.panel)); $('#termtop').setAttribute('aria-pressed', String(UI.panel));
  // lado a lado usa a proporção arrastada; sozinho, cada um ocupa a área inteira
  const split = UI.layout === 'split';
  $('#edp').style.flex = split ? `${UI.ef} 1 0` : ''; $('#pvp').style.flex = split ? `${1 - UI.ef} 1 0` : '';
  if (UI.cw) $('#chat').style.setProperty('--cw', UI.cw + 'px');
  $('#panel').style.setProperty('--ph', UI.ph + 'px');
  ($('#model') as HTMLSelectElement).value = UI.model; ($('#perm') as HTMLSelectElement).value = UI.perm; ($('#effort') as HTMLSelectElement).value = UI.effort;
  ($('#optConn') as HTMLInputElement).checked = UI.conn; ($('#optChrome') as HTMLInputElement).checked = UI.chrome; ($('#optThink') as HTMLInputElement).checked = UI.think;
  const a = S.active && !isVault(S.active) ? S.active : null;
  $('#ctxb').setAttribute('aria-pressed', String(UI.ctx));
  $('#ctxb').innerHTML = a ? `${icon(a)}<b>${esc(base(a))}</b>` : '<b>sem arquivo</b>';
  $('#aVault').setAttribute('aria-pressed', String(UI.side && UI.view === 'vault'));
  $$('#vtab button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.w === UI.vtab)));
  $('#aPrompts').setAttribute('aria-pressed', String(UI.side && UI.view === 'prompts'));
  $$('#pkind button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.t === UI.pkind)));
  saveUI();
  if (UI.panel && UI.ptab === 'term') setTimeout(() => { termEnsure(); termFit(); }, 0);
}
const setLayout = (l: string) => { UI.layout = l; applyUI(); };
const toggleSide = () => { UI.side = !UI.side; if (UI.side) UI.focus = false; applyUI(); };
function setView(v: string) {
  if (UI.side && UI.view === v && !UI.focus) { UI.side = false; applyUI(); return; }
  UI.side = true; UI.view = v; UI.focus = false; applyUI();
  if (v === 'search') { const i = $('#sq') as HTMLInputElement; i.focus(); i.select(); }
  if (v === 'git') refreshGit();
  if (v === 'vault') loadVault();
  if (v === 'prompts') { loadPrompts(true); $('#pq').focus(); }
}
function toggleFocus() { UI.focus = !UI.focus; applyUI(); setTimeout(termFit, 50); }
const toggleChat = () => { UI.chatOpen = !UI.chatOpen; if (UI.chatOpen) UI.focus = false; applyUI(); if (UI.chatOpen) $('#q').focus(); };
function togglePanel(tab?: string) {
  if (tab && (!UI.panel || UI.ptab !== tab)) { UI.panel = true; UI.ptab = tab; } else UI.panel = !UI.panel;
  if (UI.panel) UI.focus = false;
  applyUI(); if (UI.panel && UI.ptab === 'prob') renderProblems(); if (UI.panel && UI.ptab === 'term') setTimeout(() => term?.focus(), 50);
}
$$('#lay button').forEach((b) => (b.onclick = () => setLayout(b.dataset.l!)));
$$('#dev button').forEach((b) => (b.onclick = () => { UI.dev = b.dataset.d!; applyUI(); }));
$$('.ptabs>button[data-p]').forEach((b) => (b.onclick = () => { UI.ptab = b.dataset.p!; applyUI(); }));
$('#aFiles').onclick = () => setView('files'); $('#aGit').onclick = () => setView('git'); $('#aChat').onclick = toggleChat; $('#chattop').onclick = toggleChat;
$('#focusb').onclick = toggleFocus;
$('#sauto').onclick = () => cmd('toggle-autosave');
$('#sgit').onclick = () => setView('git');
$('#aTerm').onclick = () => togglePanel('term'); $('#termtop').onclick = () => togglePanel('term');
$('#aSearch').onclick = () => setView('search'); $('#srch').onclick = () => openPal();
$('#aVault').onclick = () => { setView('vault'); if (UI.side && UI.view === 'vault') { loadVault(); $('#vq').focus(); } };
$('#vq').addEventListener('input', () => renderTree());
$('#vq').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const r = $('#vtree .row.file') as HTMLElement | null; if (r) openFile(r.dataset.p!); } if (e.key === 'Escape') { ($('#vq') as HTMLInputElement).value = ''; renderTree(); } });
$('#vreload').onclick = async () => { if (UI.vtab === 'mem') S.mfiles = []; else S.vfiles = []; await loadVault(); };
$$('#vtab button').forEach((b) => (b.onclick = () => { UI.vtab = b.dataset.w!; ($('#vq') as HTMLInputElement).value = ''; applyUI(); loadVault(); }));
$('#vopen').onclick = () => api.vaultReveal(UI.vtab);

// ---------------------------------------------------------------- gerador de prompts
// A biblioteca fica na memória do Vitral (Prompts/Desenvolvimento e Prompts/Prompts). Quem escreve é um Claude
// separado, com a skill /gerador-prompts: não ocupa o chat. Aqui só pedimos, listamos e usamos.
const PDIR = 'Prompts/';
const promptFiles = () => S.mfiles.filter((f) => f.startsWith(PDIR) && /\.md$/i.test(f));
async function loadPrompts(force = false) {
  if (force || !S.mfiles.length) S.mfiles = await api.vaultList('mem');
  renderPrompts();
}
function refreshPrompts() { api.vaultList('mem').then((v: string[]) => { S.mfiles = v; renderPrompts(); if (UI.view === 'vault') renderTree(); }); }
function renderPrompts() {
  const all = promptFiles();
  const list = all.filter((f) => f.startsWith(PDIR + UI.pkind + '/')).sort().reverse();
  $('#pcount').textContent = all.length ? String(all.length) : '';
  $('#plist').innerHTML = list.length ? list.map((f) => {
    const n = base(f).replace(/\.md$/i, ''), m = n.match(/^(\d{4})-(\d{2})-(\d{2})\s+(.*)$/);
    const k = 'mem:' + f;
    return `<div class="pitem${S.active === k ? ' on' : ''}" role="listitem" data-p="${esc(k)}" tabindex="0" title="Abrir no editor"><b>${esc(m ? m[4] : n)}</b>${m ? `<small>${m[3]}/${m[2]}/${m[1]}</small>` : ''}<span class="pa"><button data-copy>Copiar</button><button data-use>Usar no chat</button></span></div>`;
  }).join('') : `<p class="pempty">${UI.pkind === 'Desenvolvimento' ? 'Nenhum prompt de desenvolvimento ainda.' : 'Nenhum prompt desse tipo ainda (pesquisa, textos, marketing).'} Escreva acima o que você quer e clique em <b>Gerar</b>.</p>`;
}
async function promptText(k: string) {
  const r = await api.vaultRead(relOf(k), 'mem');
  return String(r?.text ?? '').replace(/^---\n[\s\S]*?\n---\n+/, '').trim();
}
let genRun = false;
function genState(r: boolean, msg = '', kind = '') {
  genRun = r; const b = $('#pgo');
  b.querySelector('span')!.textContent = r ? 'Parar' : 'Gerar'; b.title = r ? 'Parar de gerar' : 'Gerar prompt (⌘↩)'; b.classList.toggle('stop', r);
  ($('#pq') as HTMLTextAreaElement).readOnly = r;
  const h = $('#phint'); h.textContent = msg || 'Um Claude só para isto, separado do chat'; h.className = kind;
}
async function generatePrompt() {
  if (genRun) { api.promptsCancel(); return; }
  const pq = $('#pq') as HTMLTextAreaElement, text = pq.value.trim();
  if (!text) { pq.focus(); return; }
  genState(true, 'Lendo o seu pedido…', 'run');
  try {
    const r = await api.promptsGenerate({ text, model: UI.model, effort: UI.effort });
    if (!r) { genState(false, 'Parado. O seu pedido continua aqui'); return; }
    pq.value = ''; UI.pkind = r.file.split('/')[1]; applyUI(); await loadPrompts(true);
    const it = [...document.querySelectorAll<HTMLElement>('#plist .pitem')].find((x) => x.dataset.p === 'mem:' + r.file);
    it?.classList.add('new'); it?.scrollIntoView({ block: 'nearest' });
    genState(false, r.aviso || 'Pronto: está no topo da lista', 'ok'); toast('Prompt pronto');
  } catch (e: any) { genState(false, String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'bad'); }
}
api.onPromptStep((t: string) => { if (genRun) genState(true, t, 'run'); });
$('#aPrompts').onclick = () => setView('prompts');
$('#pgo').onclick = generatePrompt;
$('#pq').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); generatePrompt(); } });
$('#preload').onclick = () => loadPrompts(true);
$('#popen').onclick = () => api.promptsReveal();
$$('#pkind button').forEach((b) => (b.onclick = () => { UI.pkind = b.dataset.t!; applyUI(); renderPrompts(); }));
$('#plist').addEventListener('click', async (e) => {
  const tgt = e.target as HTMLElement, it = tgt.closest('.pitem') as HTMLElement | null; if (!it) return;
  const k = it.dataset.p!;
  if (tgt.closest('[data-copy]')) { await navigator.clipboard.writeText(await promptText(k)); toast('Prompt copiado'); return; }
  if (tgt.closest('[data-use]')) {
    const q = $('#q') as HTMLTextAreaElement; q.value = await promptText(k);
    if (!UI.chatOpen) toggleChat();
    q.dispatchEvent(new Event('input')); q.focus(); q.setSelectionRange(0, 0); q.scrollTop = 0;
    toast(S.root ? 'Prompt no chat: confira e aperte Enter' : 'Prompt no chat. Abra o projeto antes de enviar');
    return;
  }
  openPrompt(k);
});
$('#plist').addEventListener('keydown', (e) => { const it = (e.target as HTMLElement).closest('.pitem') as HTMLElement | null; if (it && e.key === 'Enter') openPrompt(it.dataset.p!); });
// sem projeto aberto a tela de boas-vindas esconde o editor: avisa em vez de abrir uma nota que não aparece
async function openPrompt(k: string) {
  if (document.body.classList.contains('welcome')) { toast('Abra um projeto para ler aqui. Sem projeto, use Copiar ou Usar no chat'); return; }
  await openFile(k); renderPrompts();
}
$('#pclose').onclick = () => { UI.panel = false; applyUI(); };
$('#pclear').onclick = () => { if (UI.ptab === 'term') term?.clear(); else { logs = []; renderLogs(); } };
$('#pnew').onclick = () => termRestart();
$('#sprob').onclick = () => togglePanel('con');

function drag(g: HTMLElement, fn: (e: PointerEvent) => void, cls = 'drag') {
  g.addEventListener('pointerdown', (e) => {
    g.setPointerCapture(e.pointerId); document.body.classList.add('drag', cls);
    const mv = (ev: PointerEvent) => fn(ev);
    const up = () => { g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', up); document.body.classList.remove('drag', cls); saveUI(); termFit(); };
    g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up);
  });
}
drag($('#gut'), (e) => { const r = $('#work').getBoundingClientRect(); UI.ef = Math.min(0.85, Math.max(0.15, (e.clientX - r.left) / r.width)); applyUI(); });
drag($('#gut2'), (e) => { UI.cw = Math.round(Math.min(720, Math.max(300, innerWidth - e.clientX - 8))); applyUI(); });
drag($('#pgut'), (e) => { const r = $('#center').getBoundingClientRect(); UI.ph = Math.round(Math.min(r.height - 160, Math.max(110, r.bottom - e.clientY))); applyUI(); }, 'dragv');

// ---------------------------------------------------------------- árvore de arquivos
let naming: { v: string; cb: (v: string) => void } | null = null;
function buildTree(files: string[], dirs: string[]) {
  type N = { d: Record<string, N>; f: string[]; path: string };
  const root: N = { d: {}, f: [], path: '' };
  const node = (parts: string[]) => { let n = root; parts.forEach((x, i) => { n.d[x] ??= { d: {}, f: [], path: parts.slice(0, i + 1).join('/') }; n = n.d[x]; }); return n; };
  files.forEach((p) => { const parts = p.split('/'); node(parts.slice(0, -1)).f.push(p); });
  dirs.forEach((d) => node(d.split('/')));
  return root;
}
function treeHTML(files: string[], dirs: string[], collapsed: Record<string, boolean>, prefix: string, actions: boolean) {
  const out: string[] = [];
  const walk = (n: any, d: number) => {
    Object.keys(n.d).sort((a, b) => a.localeCompare(b, 'pt')).forEach((k) => {
      const c = n.d[k], o = !collapsed[c.path];
      out.push(`<div class="row dir" role="treeitem" aria-expanded="${o}" data-dir="${esc(c.path)}" style="--d:${d}" tabindex="0">${chev(o)}${folder(o, k)}<span>${esc(k)}</span>${actions ? `<b class="ra"><button data-newin title="Novo arquivo aqui" aria-label="Novo arquivo em ${esc(k)}">${SVG.plus}</button><button data-ren title="Renomear" aria-label="Renomear ${esc(k)}">${SVG.pen}</button><button data-del title="Mover para o Lixo" aria-label="Apagar ${esc(k)}">${SVG.trash}</button></b>` : ''}</div>`);
      if (o) walk(c, d + 1);
    });
    n.f.sort((a: string, b: string) => base(a).localeCompare(base(b), 'pt')).forEach((p: string) => {
      const key = prefix + p;
      const g = actions ? S.git[p] : '';
      out.push(`<div class="row file${key === S.active ? ' on' : ''}${flash.has(key) ? ' fl' : ''}${g ? ' g' + g : ''}" role="treeitem" draggable="true" data-p="${esc(key)}" style="--d:${d}" tabindex="0"><i class="gap"></i>${icon(p)}<span>${esc(isVault(key) ? base(p).replace(/\.md$/i, '') : base(p))}</span>${g ? `<em class="gcode ${g}">${g}</em>` : ''}<b class="ra"><button data-cite title="Citar no chat do Claude" aria-label="Citar ${esc(base(p))} no chat">@</button>${actions ? `<button data-ren title="Renomear" aria-label="Renomear ${esc(base(p))}">${SVG.pen}</button><button data-del title="Mover para o Lixo" aria-label="Apagar ${esc(base(p))}">${SVG.trash}</button>` : ''}</b></div>`);
    });
  };
  walk(buildTree(files, dirs), 0);
  return out.join('');
}
function renderTree() {
  const nf = naming ? `<div class="nf"><input id="nfin" value="${esc(naming.v)}" placeholder="nome.ts ou pasta/nome.ts" aria-label="Nome"></div>` : '';
  $('#tree').innerHTML = nf + (treeHTML(S.files, S.dirs, S.collapsed, '', true) || (S.root ? '<p style="padding:8px 10px;color:var(--dim)">Pasta vazia.</p>' : ''));
  if (naming) { const i = $('#nfin') as HTMLInputElement; i.focus(); const dot = i.value.lastIndexOf('.'); i.setSelectionRange(i.value.lastIndexOf('/') + 1, dot > i.value.lastIndexOf('/') ? dot : i.value.length); }
  if (UI.view === 'vault') {
    const f = (($('#vq') as HTMLInputElement).value || '').trim().toLowerCase();
    const all = notesOf(UI.vtab), list = f ? all.filter((p) => p.toLowerCase().includes(f)) : all;
    $('#vtree').innerHTML = treeHTML(list, [], f ? {} : S.vcollapsed, pfx(UI.vtab), false) || `<p style="padding:8px 10px;color:var(--dim)">${f ? 'Nenhuma nota com esse nome.' : UI.vtab === 'mem' ? 'A memória do Vitral ainda está vazia.' : 'Cofre não encontrado.'}</p>`;
  }
}
const norm = (p: string) => { const out: string[] = []; p.trim().replace(/^\.?\//, '').split('/').forEach((x) => { if (!x || x === '.') return; if (x === '..') out.pop(); else out.push(x); }); return out.join('/'); };
function askName(v: string, cb: (v: string) => void) { if (!UI.side) { UI.side = true; applyUI(); } naming = { v, cb }; renderTree(); }
$('#tree').addEventListener('keydown', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === 'nfin') { if (e.key === 'Enter') { const v = norm(t.value), cb = naming!.cb; naming = null; renderTree(); if (v) cb(v); } if (e.key === 'Escape') { naming = null; renderTree(); } return; }
  if (e.key === 'Enter' && t.classList.contains('row')) t.click();
});
$('#tree').addEventListener('focusout', (e) => { if ((e.target as HTMLElement).id === 'nfin') setTimeout(() => { if (naming) { naming = null; renderTree(); } }, 150); });
function treeClick(e: MouseEvent, vault: boolean) {
  const r = (e.target as HTMLElement).closest<HTMLElement>('.row'); if (!r) return;
  const tgt = e.target as HTMLElement;
  if (r.dataset.dir !== undefined) {
    const d = r.dataset.dir;
    if (!vault && tgt.closest('[data-newin]')) { S.collapsed[d] = false; askName(d + '/', (n) => newFile(n)); return; }
    if (!vault && tgt.closest('[data-ren]')) { askName(d, (n) => renamePath(d, n)); return; }
    if (!vault && tgt.closest('[data-del]')) { trashPath(d); return; }
    const c = vault ? S.vcollapsed : S.collapsed; c[d] = !c[d]; renderTree(); return;
  }
  const p = r.dataset.p!;
  if (tgt.closest('[data-cite]')) { cite(p); return; }
  if (tgt.closest('[data-del]')) { trashPath(p); return; }
  if (tgt.closest('[data-ren]')) { askName(p, (n) => renamePath(p, n)); return; }
  openFile(p);
}
$('#tree').addEventListener('click', (e) => treeClick(e, false));
const mentionOf = (k: string) => (isVault(k) ? label(storeOf(k)) + '/' + relOf(k) : k);
const keyOfMention = (m: string) => (m.startsWith('Cofre/') ? 'cofre:' + m.slice(6) : m.startsWith('Memória/') ? 'mem:' + m.slice(8) : m);
for (const t of ['#tree', '#vtree']) $(t).addEventListener('dragstart', (e) => { const r = (e.target as HTMLElement).closest<HTMLElement>('.row.file'); if (r) { e.dataTransfer!.setData('text/vitral', mentionOf(r.dataset.p!)); e.dataTransfer!.effectAllowed = 'copy'; } });
function cite(k: string) {
  if (!UI.chatOpen) toggleChat();
  const q = $('#q') as HTMLTextAreaElement; const m = '@' + mentionOf(k).replace(/ /g, '\\ ');
  if (!q.value.includes(m)) q.value = (q.value && !/\s$/.test(q.value) ? q.value + ' ' : q.value) + m + ' ';
  autosize(); q.focus(); q.setSelectionRange(q.value.length, q.value.length);
}
$('#vtree').addEventListener('click', (e) => treeClick(e, true));
$('#nfile').onclick = () => cmd('new-file');
$('#nfolder').onclick = () => { const d = S.active && !isVault(S.active) && S.active.includes('/') ? S.active.slice(0, S.active.lastIndexOf('/') + 1) : ''; askName(d, async (n) => { await api.mkdir(n); refreshList(); }); };
$('#collapse').onclick = () => { S.files.concat(S.dirs.map((d) => d + '/x')).forEach((p) => { const parts = p.split('/'); for (let i = 1; i < parts.length; i++) S.collapsed[parts.slice(0, i).join('/')] = true; }); renderTree(); };

async function newFile(n: string) {
  if (!S.root) return;
  if (!S.files.includes(n)) { await api.write(n, ''); S.files.push(n); S.files.sort(); }
  renderTree(); openFile(n);
}
async function renamePath(a: string, b: string) {
  if (a === b) return;
  try {
    await api.rename(a, b);
    for (const k of [...docs.keys()]) if (k === a || k.startsWith(a + '/')) { const nk = b + k.slice(a.length); const d = docs.get(k)!; d.model?.dispose(); docs.delete(k); S.open = S.open.map((x) => (x === k ? nk : x)); if (S.active === k) S.active = nk; }
    await refreshList(); renderTabs(); if (S.active) openFile(S.active);
  } catch (e: any) { toast(e.message || String(e)); }
}
async function trashPath(p: string) {
  try {
    await api.trash(p);
    for (const k of [...docs.keys()]) if (k === p || k.startsWith(p + '/')) closeTab(k, true);
    await refreshList(); toast(`${base(p)} foi para o Lixo`);
  } catch (e: any) { toast(e.message || String(e)); }
}
let listT: any;
async function refreshList() { if (!S.root) return; const r = await api.list(); S.files = r.files; S.dirs = r.dirs; renderTree(); }
const refreshListSoon = () => { clearTimeout(listT); listT = setTimeout(refreshList, 200); };
async function loadVault() {
  const w = UI.vtab;
  if (!notesOf(w).length) { const l = await api.vaultList(w); if (w === 'mem') S.mfiles = l; else S.vfiles = l; }
  const n = notesOf(w).length; $('#vcount').textContent = n ? String(n) : '';
  if (w === 'jarvis' && S.vfiles.length && !Object.keys(S.vcollapsed).length) S.vfiles.forEach((p) => { const parts = p.split('/'); for (let i = 1; i < parts.length; i++) S.vcollapsed[parts.slice(0, i).join('/')] ??= true; });
  renderTree();
}

// ---------------------------------------------------------------- abas e editor
function renderTabs() {
  $('#tabs').innerHTML = S.open.map((p) => { const d = docs.get(p); const dup = S.open.filter((x) => base(x) === base(p)).length > 1; return `<div class="tab${p === S.active ? ' on' : ''}${d?.dirty ? ' dirty' : ''}" role="tab" aria-selected="${p === S.active}" data-p="${esc(p)}" title="${esc(mentionOf(p))}">${icon(relOf(p))}<span>${esc(base(relOf(p)))}</span>${dup || isVault(p) ? `<i>${esc(isVault(p) ? (isMem(p) ? 'memória' : 'cofre') : relOf(p).split('/').slice(-2, -1)[0] || '')}</i>` : ''}<button class="x" aria-label="Fechar ${esc(base(p))}">${SVG.x}</button></div>`; }).join('');
  const a = S.active;
  $('#crumbs').innerHTML = a ? '<span class="cp">' + (isVault(a) ? [isMem(a) ? 'Memória do Vitral' : 'Cofre do Jarvis', ...relOf(a).split('/')] : a.split('/')).map(esc).join(' <span>›</span> ') + '</span>' + (isVault(a) ? '<span class="ro">somente leitura</span><button class="mdt ask" id="mdask">✦ Conversar sobre esta nota</button>' : '') + (/\.md$/i.test(a) ? `<button class="mdt" id="mdt">${mdOn(a) ? (isVault(a) ? 'Ver o texto puro' : 'Editar') : 'Ler formatado'}</button>` : '') : '';
  $('#tabs .on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
$('#crumbs').addEventListener('click', (e) => { if ((e.target as HTMLElement).id === 'mdask' && S.active) { cite(S.active); return; } if ((e.target as HTMLElement).id === 'mdt' && S.active) { mdMode.set(S.active, !mdOn(S.active)); show(); renderTabs(); } });
$('#tabs').addEventListener('click', (e) => { const t = (e.target as HTMLElement).closest<HTMLElement>('.tab'); if (!t) return; if ((e.target as HTMLElement).closest('.x')) closeTab(t.dataset.p!); else openFile(t.dataset.p!); });
$('#tabs').addEventListener('auxclick', (e) => { const t = (e.target as HTMLElement).closest<HTMLElement>('.tab'); if (t && e.button === 1) closeTab(t.dataset.p!); });
async function closeTab(p: string, drop = false) {
  const d = docs.get(p);
  if (d?.dirty && !drop) await saveDoc(p);
  const i = S.open.indexOf(p);
  if (i >= 0) S.open.splice(i, 1);
  if (drop || !d?.dirty) { d?.model?.dispose(); docs.delete(p); }
  if (S.active === p) { S.active = S.open[Math.min(Math.max(i, 0), S.open.length - 1)] || null; show(); }
  renderTabs(); renderTree(); saveProjState();
}

let mon: any = null, ed: any = null;
async function loadDoc(k: string): Promise<Doc> {
  let d = docs.get(k); if (d) return d;
  const r = isVault(k) ? await api.vaultRead(relOf(k), storeOf(k)) : await api.read(k);
  d = r as Doc; docs.set(k, d); return d;
}
function ensureModel(k: string) {
  const d = docs.get(k); if (!mon || !d || d.kind !== 'text') return null;
  if (!d.model) {
    d.model = mon.editor.createModel(d.text ?? '', lang(relOf(k)), mon.Uri.parse((isVault(k) ? (isMem(k) ? 'mem:///' : 'cofre:///') : 'file:///') + relOf(k).split('/').map(encodeURIComponent).join('/')));
    d.model.updateOptions({ tabSize: 2, insertSpaces: true });
    d.model.onDidChangeContent((ev: any) => {
      if (ev.isFlush || syncing.has(k)) return;
      d.dirty = true; d.text = undefined; renderTabs(); clearTimeout(d.t);
      if (UI.autosave && !isVault(k)) d.t = setTimeout(() => saveDoc(k), 500); else setSave('dirty');
      if (k === S.active && mdOn(k)) renderMd();
    });
  }
  return d.model;
}
const syncing = new Set<string>();
async function saveDoc(k: string) {
  const d = docs.get(k); if (!d || !d.model || !d.dirty || isVault(k)) return;
  clearTimeout(d.t); setSave('saving');
  try { await api.write(k, d.model.getValue()); d.dirty = false; setSave(anyDirty() ? 'dirty' : 'ok'); renderTabs(); }
  catch (e) { setSave('err'); console.error(e); }
}
const saveAll = () => Promise.all([...docs.keys()].map(saveDoc));
async function openFile(k: string, line?: number, col?: number, len?: number) {
  if (!k) return;
  try { await loadDoc(k); } catch (e: any) { toast('Não deu para abrir: ' + (e.message || e)); return; }
  if (!S.open.includes(k)) S.open.push(k);
  S.active = k; flash.delete(k);
  show(); renderTabs(); renderTree(); applyUI(); saveProjState();
  if (line && ed) {
    if (mdOn(k)) { mdMode.set(k, false); show(); renderTabs(); }
    ed.revealLineInCenter(line);
    if (col) ed.setSelection({ startLineNumber: line, startColumn: col, endLineNumber: line, endColumn: col + (len || 0) }); else ed.setPosition({ lineNumber: line, column: 1 });
    ed.focus();
  }
  if (!isVault(k) && /\.html?$/i.test(k) && !pvExternal) pvGo('/' + k);
}
function show() {
  const k = S.active, d = k ? docs.get(k) : null;
  $('#edempty').hidden = !!k;
  $('#imgview').hidden = !(d && d.kind !== 'text');
  if (d && d.kind === 'image') { ($('#img') as HTMLImageElement).src = d.url!; $('#imgcap').textContent = `${base(relOf(k!))} · ${((d.size || 0) / 1024).toFixed(0)} KB`; }
  else if (d && d.kind === 'binary') { ($('#img') as HTMLImageElement).removeAttribute('src'); $('#imgcap').textContent = `${base(relOf(k!))} é um arquivo binário (${((d.size || 0) / 1024).toFixed(0)} KB) e não abre no editor.`; }
  $('#slang').textContent = k ? (d?.kind === 'text' ? LNAME[lang(relOf(k))] || 'Texto' : d?.kind === 'image' ? 'Imagem' : '') : '';
  if (ed) { ed.setModel(d && d.kind === 'text' ? ensureModel(k!) : null); ed.updateOptions({ readOnly: !!k && isVault(k) }); }
  const md = !!k && d?.kind === 'text' && mdOn(k);
  $('#ed').classList.toggle('noed', !(d && d.kind === 'text') || md);
  $('#mdview').hidden = !md; if (md) renderMd();
}

// markdown: notas do cofre abrem formatadas; qualquer .md pode alternar entre ler e editar
const mdMode = new Map<string, boolean>();
const mdOn = (k: string) => /\.md$/i.test(k) && (mdMode.get(k) ?? isVault(k));
function renderMd() {
  const k = S.active; if (!k) return; const d = docs.get(k); if (!d) return;
  const text = d.model ? d.model.getValue() : d.text || '';
  $('#mdview').innerHTML = md(text.replace(/^---\n[\s\S]*?\n---\n/, ''));
}
$('#mdview').addEventListener('click', (e) => {
  const w = (e.target as HTMLElement).closest<HTMLElement>('[data-wl]');
  if (w) {
    const n = w.dataset.wl!.toLowerCase(), cur = S.active && isVault(S.active) ? storeOf(S.active) : '';
    const find = (l: string[]) => l.find((f) => base(f).replace(/\.md$/i, '').toLowerCase() === n || f.replace(/\.md$/i, '').toLowerCase() === n);
    const order: [string, string[]][] = cur === 'mem' ? [['mem:', S.mfiles], ['cofre:', S.vfiles], ['', S.files]] : cur === 'jarvis' ? [['cofre:', S.vfiles], ['mem:', S.mfiles], ['', S.files]] : [['', S.files], ['mem:', S.mfiles], ['cofre:', S.vfiles]];
    for (const [p, l] of order) { const h = find(l); if (h) { openFile(p + h); return; } }
    toast('Nota não encontrada: ' + w.dataset.wl); return;
  }
  const a = (e.target as HTMLElement).closest<HTMLElement>('[data-url]'); if (a) { e.preventDefault(); api.openExternal(a.dataset.url); }
});

function loadMonaco() {
  const B = 'vitral://app/node_modules/monaco-editor/min/';
  window.MonacoEnvironment = { getWorkerUrl: () => URL.createObjectURL(new Blob([`self.MonacoEnvironment={baseUrl:'${B}'};importScripts('${B}vs/base/worker/workerMain.js');`], { type: 'text/javascript' })) };
  window.require.config({ paths: { vs: B + 'vs' } });
  window.require(['vs/editor/editor.main'], () => initMonaco(window.monaco));
}
function initMonaco(m: any) {
  mon = m;
  m.editor.defineTheme('vitral', {
    base: 'vs-dark', inherit: true,
    rules: [
      { token: '', foreground: 'EEFFFF' }, { token: 'comment', foreground: '676E95', fontStyle: 'italic' }, { token: 'keyword', foreground: 'C792EA' }, { token: 'string', foreground: 'C3E88D' }, { token: 'number', foreground: 'F78C6C' },
      { token: 'type', foreground: 'FFCB6B' }, { token: 'type.identifier', foreground: 'FFCB6B' }, { token: 'tag', foreground: 'F07178' }, { token: 'metatag', foreground: '89DDFF' }, { token: 'attribute.name', foreground: 'C792EA' },
      { token: 'attribute.value', foreground: 'C3E88D' }, { token: 'delimiter', foreground: '89DDFF' }, { token: 'operator', foreground: '89DDFF' }, { token: 'identifier', foreground: 'EEFFFF' }, { token: 'regexp', foreground: '89DDFF' },
      { token: 'attribute.value.number.css', foreground: 'F78C6C' }, { token: 'attribute.value.unit.css', foreground: 'F78C6C' }, { token: 'attribute.name.css', foreground: 'B2CCD6' }, { token: 'tag.css', foreground: 'FFCB6B' },
      { token: 'keyword.md', foreground: '82AAFF' }, { token: 'string.link.md', foreground: '82AAFF' }, { token: 'string.key.json', foreground: 'C792EA' }, { token: 'string.value.json', foreground: 'C3E88D' }, { token: 'variable', foreground: 'F07178' },
    ],
    colors: {
      'editor.background': '#00000000', 'editor.foreground': '#EEFFFF', 'editorGutter.background': '#00000000', 'minimap.background': '#00000000', 'editorStickyScroll.background': '#111118', 'editorStickyScrollHover.background': '#1a1a22',
      'editorLineNumber.foreground': '#3d4447', 'editorLineNumber.activeForeground': '#b0bec5', 'editor.lineHighlightBackground': '#ffffff07', 'editor.lineHighlightBorder': '#00000000', 'editor.selectionBackground': '#80cbc433', 'editor.inactiveSelectionBackground': '#80cbc41a',
      'editorCursor.foreground': '#ffcc00', 'editorIndentGuide.background1': '#ffffff0c', 'editorIndentGuide.activeBackground1': '#ffffff26', 'editorWhitespace.foreground': '#ffffff14', 'editorBracketMatch.border': '#80cbc4aa', 'editorBracketMatch.background': '#00000000',
      'editorWidget.background': '#16161cdd', 'editorWidget.border': '#ffffff14', 'editorSuggestWidget.background': '#16161cdd', 'editorSuggestWidget.border': '#ffffff14', 'editorSuggestWidget.selectedBackground': '#80cbc426', 'editorHoverWidget.background': '#16161cdd', 'editorHoverWidget.border': '#ffffff14',
      'scrollbarSlider.background': '#ffffff12', 'scrollbarSlider.hoverBackground': '#ffffff22', 'scrollbarSlider.activeBackground': '#ffffff30', 'scrollbar.shadow': '#00000000', 'editorOverviewRuler.border': '#00000000', focusBorder: '#80cbc455',
      'input.background': '#00000055', 'list.hoverBackground': '#ffffff0e', 'list.activeSelectionBackground': '#80cbc426', 'menu.background': '#16161cdd', 'menu.selectionBackground': '#80cbc433',
      'editorBracketHighlight.foreground1': '#ffd700', 'editorBracketHighlight.foreground2': '#da70d6', 'editorBracketHighlight.foreground3': '#87cefa',
    },
  });
  const ts = m.languages.typescript;
  const co = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.NodeJs, allowJs: true, jsx: ts.JsxEmit.Preserve, allowNonTsExtensions: true, esModuleInterop: true, strict: true };
  ts.typescriptDefaults.setCompilerOptions(co); ts.javascriptDefaults.setCompilerOptions(co);
  ts.typescriptDefaults.setDiagnosticsOptions({ noSemanticValidation: false, noSyntaxValidation: false, diagnosticCodesToIgnore: [2307, 2792, 7016] });
  ts.typescriptDefaults.setEagerModelSync(true);
  ed = m.editor.create($('#ed'), {
    theme: 'vitral', automaticLayout: true, fontFamily: '"JetBrains Mono", "SF Mono", Menlo, monospace', fontLigatures: true, fontSize: 13.5, lineHeight: 21,
    minimap: { enabled: true, renderCharacters: false }, smoothScrolling: true, cursorBlinking: 'smooth', cursorSmoothCaretAnimation: 'on', bracketPairColorization: { enabled: true },
    guides: { bracketPairs: 'active' }, padding: { top: 10 }, scrollBeyondLastLine: false, roundedSelection: true, renderLineHighlight: 'all', fixedOverflowWidgets: true,
    stickyScroll: { enabled: true }, scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false }, overviewRulerBorder: false, model: null, linkedEditing: true, formatOnPaste: true,
  });
  ed.updateOptions({ wordWrap: UI.wrap ? 'on' : 'off', minimap: { enabled: UI.minimap, renderCharacters: false } });
  ed.onDidBlurEditorText(() => { if (UI.autosave && S.active) saveDoc(S.active); });
  ed.onDidChangeCursorPosition((e: any) => { $('#spos').textContent = `Ln ${e.position.lineNumber}, Col ${e.position.column}`; });
  ed.addCommand(m.KeyMod.CtrlCmd | m.KeyCode.KeyK, openInline);
  ed.addAction({ id: 'vitral.inline', label: 'Editar com o Claude', keybindings: [], contextMenuGroupId: '0_claude', contextMenuOrder: 0, run: openInline });
  ed.addAction({ id: 'vitral.ask', label: 'Perguntar ao Claude sobre isto', contextMenuGroupId: '0_claude', contextMenuOrder: 1, run: focusChat });
  ed.addAction({ id: 'vitral.fix', label: 'Pedir para o Claude corrigir os erros deste arquivo', contextMenuGroupId: '0_claude', contextMenuOrder: 2, run: () => { const mk = m.editor.getModelMarkers({ resource: ed.getModel()?.uri }).slice(0, 20); ($('#q') as HTMLTextAreaElement).value = `Corrija os problemas de ${S.active}:\n` + (mk.length ? mk.map((x: any) => `- linha ${x.startLineNumber}: ${x.message}`).join('\n') : '(sem erros marcados — revise o arquivo e corrija bugs)'); send(); } });
  m.editor.onDidChangeMarkers(() => updateProblems());
  show();
  document.fonts?.ready.then(() => m.editor.remeasureFonts());
}
function updateProblems() {
  const n = mon ? mon.editor.getModelMarkers({}).filter((x: any) => x.severity >= 8).length : 0;
  const c = logs.filter((l) => l.t === 'error').length;
  $('#sprob').textContent = `${n + c} ${n + c === 1 ? 'problema' : 'problemas'}`;
  $('#errn').textContent = c ? String(c) : '';
  renderProblems();
}

// mudanças no disco (o Claude Code edita direto nos arquivos)
api.onFs(async (paths: string[]) => {
  let structural = false;
  for (const p of paths) {
    const d = docs.get(p);
    if (!d) { if (!S.files.includes(p)) structural = true; continue; }
    if (d.dirty) continue;
    let r: any; try { r = await api.read(p); } catch { structural = true; continue; }
    if (d.kind !== r.kind || r.kind !== 'text') { d.model?.dispose(); docs.set(p, r); if (S.active === p) show(); continue; }
    const cur = d.model ? d.model.getValue() : d.text;
    if (cur === r.text) continue;
    if (d.model) { syncing.add(p); d.model.pushStackElement(); d.model.pushEditOperations([], [{ range: d.model.getFullModelRange(), text: r.text }], () => null); d.model.pushStackElement(); syncing.delete(p); }
    else d.text = r.text;
    if (S.active !== p) flash.add(p);
  }
  if (structural || paths.some((p) => !S.files.includes(p))) refreshListSoon(); else renderTree();
  if (!paths.every((p) => p.startsWith('.git/'))) refreshGitSoon();
  if (sLast && UI.side && UI.view === 'search') { clearTimeout(sT); sT = setTimeout(runSearch, 600); }
});

// ---------------------------------------------------------------- edição inline (⌘K)
let inlBusy = false;
function openInline() {
  if (!ed || !S.active || isVault(S.active)) return;
  const sel = ed.getModel().getValueInRange(ed.getSelection());
  $('#inl').classList.add('show');
  $('#inlm').textContent = sel.trim() ? `Vai reescrever ${sel.split('\n').length} linha(s) selecionada(s) · Esc fecha` : 'Sem seleção: o código entra onde está o cursor · Esc fecha';
  ($('#inlq') as HTMLInputElement).value = ''; $('#inlq').focus();
}
function closeInline() { $('#inl').classList.remove('show'); ed?.focus(); }
$('#inlq').addEventListener('keydown', (e) => { if (e.key === 'Escape') closeInline(); });
($('#inlf') as HTMLFormElement).onsubmit = async (e) => {
  e.preventDefault();
  const ask = ($('#inlq') as HTMLInputElement).value.trim(); if (!ask || !ed || inlBusy) return;
  const model = ed.getModel(), range = ed.getSelection(), sel = model.getValueInRange(range), file = S.active!;
  inlBusy = true; ($('#inlgo') as HTMLButtonElement).disabled = true; $('#inlm').textContent = 'O Claude está escrevendo…';
  try {
    const text = await api.claudeInline({ file, lang: LNAME[lang(file)] || 'texto', full: model.getValue(), selection: sel, line: range.startLineNumber, ask, model: /opus|fable/.test(UI.model) ? 'claude-sonnet-5-6' : UI.model });
    if (ed.getModel() === model) { ed.pushUndoStop(); ed.executeEdits('claude', [{ range, text, forceMoveMarkers: true }]); ed.pushUndoStop(); }
    $('#inl').classList.remove('show'); ed.focus();
    toast('Trecho editado pelo Claude', () => { ed.focus(); ed.trigger('claude', 'undo', null); });
  } catch (err: any) { $('#inlm').textContent = 'Não deu certo: ' + String(err?.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); }
  inlBusy = false; ($('#inlgo') as HTMLButtonElement).disabled = false;
};

// ---------------------------------------------------------------- preview
let pvExternal: string | null = null;
let logs: { t: string; m: string }[] = [];
const staticBase = () => `http://127.0.0.1:${S.port}`;
const frame = $('#frame') as HTMLIFrameElement;
function defaultPage() { return S.files.includes('index.html') ? '/' : '/' + (S.files.find((f) => /\.html?$/i.test(f)) || ''); }
function pvGo(where: string) {
  if (!S.port && !/^https?:/.test(where)) return;
  if (/^https?:\/\//i.test(where)) { pvExternal = where; frame.src = where; }
  else { pvExternal = null; frame.src = staticBase() + (where.startsWith('/') ? where : '/' + where); }
  ($('#addr') as HTMLInputElement).value = pvExternal || where;
  $('#live').classList.toggle('ext', !!pvExternal);
  logs = []; renderLogs();
}
($('#addrf') as HTMLFormElement).onsubmit = (e) => { e.preventDefault(); const v = ($('#addr') as HTMLInputElement).value.trim(); if (!v) return; pvGo(/^(localhost|127\.0\.0\.1)(:\d+)?/.test(v) ? 'http://' + v : v); frame.focus(); };
$('#reload').onclick = () => { try { frame.contentWindow?.location.reload(); } catch { frame.src = frame.src; } };
$('#pvhome').onclick = () => pvGo(defaultPage());
$('#pvext').onclick = () => api.openExternal(pvExternal || staticBase() + (($('#addr') as HTMLInputElement).value || '/'));
addEventListener('message', (e) => {
  if (e.source !== frame.contentWindow || !e.data || e.data.__vitral !== 1) return;
  const { t, m } = e.data;
  if (t === 'loc') { if (!pvExternal) ($('#addr') as HTMLInputElement).value = String(m); return; }
  logs.push({ t: String(t), m: String(m).slice(0, 4000) }); if (logs.length > 500) logs.shift();
  renderLogs();
});
function renderLogs() {
  $('#logs').innerHTML = logs.length ? logs.map((l) => `<div class="${esc(l.t)}">${esc(l.m)}</div>`).join('') : '<div class="empty">Nada no console. console.log e erros do preview aparecem aqui.</div>';
  $('#logs').scrollTop = 1e9; updateProblems();
}
$('#devurl').onclick = () => { const u = $('#devurl').dataset.url!; pvGo(u); $('#devurl').hidden = true; if (UI.layout === 'code') setLayout('split'); };

// ---------------------------------------------------------------- terminal
let term: any = null, fit: any = null, termId = 0, termDead = false;
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07/g;
let lastUrl = '';
async function termEnsure() {
  if (term || !window.Terminal) return;
  term = new window.Terminal({
    fontFamily: '"JetBrains Mono", "SF Mono", Menlo, monospace', fontSize: 12.5, lineHeight: 1.25, cursorBlink: true, allowTransparency: true, macOptionIsMeta: true, scrollback: 5000,
    theme: { background: '#00000000', foreground: '#e9f2f3', cursor: '#ffcc00', cursorAccent: '#000000', selectionBackground: '#80cbc455', black: '#3b3f51', red: '#f07178', green: '#c3e88d', yellow: '#ffcb6b', blue: '#82aaff', magenta: '#c792ea', cyan: '#89ddff', white: '#d0d0d0', brightBlack: '#676e95', brightRed: '#ff8b92', brightGreen: '#ddffa7', brightYellow: '#ffe585', brightBlue: '#9cc4ff', brightMagenta: '#e1acff', brightCyan: '#a3f7ff', brightWhite: '#ffffff' },
  });
  fit = new window.FitAddon.FitAddon(); term.loadAddon(fit);
  term.open($('#termhost')); fit.fit();
  term.onData((d: string) => { if (termDead) { termRestart(); return; } api.termWrite(termId, d); });
  new ResizeObserver(() => termFit()).observe($('#termhost'));
  await termStart();
}
async function termStart() { termDead = false; termId = await api.termCreate(term.cols, term.rows); }
function termFit() { if (!term || !UI.panel || UI.ptab !== 'term') return; try { fit.fit(); api.termResize(termId, term.cols, term.rows); } catch { /* invisível */ } }
async function termRestart() { if (!term) return termEnsure(); const old = termId; termId = 0; if (old) await api.termKill(old); term.reset(); await termStart(); term.focus(); }
api.onTermData(({ id, d }: { id: number; d: string }) => {
  if (id !== termId || !term) return;
  term.write(d);
  const m = d.replace(ANSI, '').match(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):\d+\/?[^\s'"\x1b]*/);
  if (m && m[0] !== lastUrl) { lastUrl = m[0].replace('0.0.0.0', 'localhost'); $('#devurl').dataset.url = lastUrl; $('#devurl').innerHTML = `Abrir <b>${esc(lastUrl.replace(/^https?:\/\//, ''))}</b> no preview`; $('#devurl').hidden = false; }
});
api.onTermExit(({ id }: { id: number }) => { if (id === termId && term) { termDead = true; term.write('\r\n\x1b[90m[o terminal fechou — tecle algo para abrir outro]\x1b[0m\r\n'); } });


// ---------------------------------------------------------------- busca em todos os arquivos (⇧⌘F)
let sT: any, sLast: any = null; const sClosed = new Set<string>();
const sOpts = () => ({ regex: UI.sRe, cs: UI.sCase, word: UI.sWord, include: ($('#sinc') as HTMLInputElement).value });
async function runSearch() {
  const q = ($('#sq') as HTMLInputElement).value;
  if (!q || !S.root) { sLast = null; $('#sres').innerHTML = ''; $('#smeta').textContent = ''; return; }
  if (UI.sRe) { try { new RegExp(q); } catch { $('#smeta').textContent = 'Expressão regular inválida'; return; } }
  const r = await api.search(q, sOpts());
  if (($('#sq') as HTMLInputElement).value !== q) return;
  sLast = r; renderSearch();
}
function renderSearch() {
  const r = sLast; if (!r) return;
  $('#smeta').textContent = r.total ? `${r.total}${r.capped ? '+' : ''} ${r.total === 1 ? 'resultado' : 'resultados'} em ${r.results.length} ${r.results.length === 1 ? 'arquivo' : 'arquivos'}` : 'Nada encontrado.';
  const q = ($('#sq') as HTMLInputElement).value;
  let re: RegExp | null = null; try { re = new RegExp(UI.sRe ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), UI.sCase ? 'g' : 'gi'); } catch { re = null; }
  const mark = (t: string) => { if (!re) return esc(t); let out = '', i = 0; t.replace(re, (m: string, ...a: any[]) => { const at = a[a.length - 2] as number; out += esc(t.slice(i, at)) + '<mark>' + esc(m) + '</mark>'; i = at + m.length; return m; }); return out + esc(t.slice(i)); };
  $('#sres').innerHTML = r.results.map((f: any) => {
    const o = !sClosed.has(f.file);
    return `<div class="row dir" data-sf="${esc(f.file)}">${chev(o)}${icon(f.file)}<span>${esc(base(f.file))}<small>${esc(f.file.includes('/') ? f.file.slice(0, f.file.lastIndexOf('/')) : '')}</small></span><i class="cnt">${f.hits.length}</i></div>` +
      (o ? f.hits.map((h: any) => `<div class="row hit" data-hf="${esc(f.file)}" data-l="${h.line}" data-c="${h.col}" data-n="${h.len}" title="Linha ${h.line}"><span><i class="ln">${h.line}</i>${mark(h.text.trim())}</span></div>`).join('') : '');
  }).join('');
}
$('#sq').addEventListener('input', () => { clearTimeout(sT); sT = setTimeout(runSearch, 220); });
$('#sinc').addEventListener('input', () => { clearTimeout(sT); sT = setTimeout(runSearch, 300); });
$('#sq').addEventListener('keydown', (e) => { if (e.key === 'Enter') runSearch(); });
$$('.opt[data-o]').forEach((b) => (b.onclick = () => { (UI as any)[b.dataset.o!] = !(UI as any)[b.dataset.o!]; applyUI(); runSearch(); }));
$('#srclear').onclick = () => { ($('#sq') as HTMLInputElement).value = ''; ($('#sr') as HTMLInputElement).value = ''; runSearch(); $('#sq').focus(); };
$('#srtog').onclick = () => { const on = $('#srrow').hidden; $('#srrow').hidden = !on; $('#srtog').setAttribute('aria-expanded', String(on)); if (on) $('#sr').focus(); };
$('#sres').addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('.row'); if (!t) return;
  if (t.dataset.sf) { const f = t.dataset.sf; if (sClosed.has(f)) sClosed.delete(f); else sClosed.add(f); renderSearch(); return; }
  if (t.dataset.hf) openFile(t.dataset.hf, Number(t.dataset.l), Number(t.dataset.c), Number(t.dataset.n));
});
$('#sRall').onclick = async () => {
  const q = ($('#sq') as HTMLInputElement).value, repl = ($('#sr') as HTMLInputElement).value;
  if (!q || !sLast?.total) return;
  if (!confirm(`Substituir ${sLast.total} ${sLast.total === 1 ? 'ocorrência' : 'ocorrências'} de “${q}” por “${repl}” em ${sLast.results.length} ${sLast.results.length === 1 ? 'arquivo' : 'arquivos'}?`)) return;
  await saveAll();
  try { const n = await api.replace(q, sOpts(), repl, sLast.results.map((f: any) => f.file)); toast(`${n} ${n === 1 ? 'substituição feita' : 'substituições feitas'}. Use o Git para ver ou desfazer.`); runSearch(); }
  catch (err: any) { toast('Não deu para substituir: ' + (err.message || err)); }
};

// ---------------------------------------------------------------- Git (⌃⇧G)
let gitT: any, gitInfo: any = null, gitBusy = false;
async function refreshGit() {
  if (!S.root) return;
  try { gitInfo = await api.gitStatus(); } catch { gitInfo = { repo: false }; }
  S.git = {}; if (gitInfo.repo) for (const f of gitInfo.files) S.git[f.file] = f.code;
  $('#gitn').textContent = gitInfo.repo && gitInfo.files.length ? String(Math.min(gitInfo.files.length, 99)) : '';
  $('#sgit').hidden = !gitInfo.repo;
  if (gitInfo.repo) $('#sgit').innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="6" cy="5" r="2.2"/><circle cx="6" cy="19" r="2.2"/><circle cx="18" cy="9" r="2.2"/><path d="M6 7.2v9.6M18 11.2c0 4-6 3-11 5.6"/></svg>${esc(gitInfo.branch || 'main')}${gitInfo.files.length ? ' •' : ''}${gitInfo.ahead ? ` ↑${gitInfo.ahead}` : ''}${gitInfo.behind ? ` ↓${gitInfo.behind}` : ''}`;
  renderGit(); renderTree();
}
const refreshGitSoon = () => { clearTimeout(gitT); gitT = setTimeout(refreshGit, 700); };
// GitHub: publicar o projeto como repositório e enviar/sincronizar (usa o login do gh)
const GH = '<svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>';
let ghInfo: { installed: boolean; user: string | null } | null = null, ghBusy = '', ghForm = false;
function ghHTML(g: any) {
  if (!ghInfo) return '';
  if (!ghInfo.installed) return `<div class="ghc"><p>${GH}<span>Para publicar no GitHub, instale o GitHub CLI: <code>brew install gh</code></span></p></div>`;
  if (!ghInfo.user) return `<div class="ghc"><p>${GH}<span>Conecte sua conta do GitHub para criar repositórios daqui.</span></p><div class="gact"><button class="btn" id="ghlogin">Conectar ao GitHub</button><button class="btn ai" id="ghrecheck" title="Já conectei">↻</button></div></div>`;
  if (g.repo && g.remote) {
    const name = g.web ? g.web.replace('https://github.com/', '') : g.remote;
    const pend = !g.upstream ? 'Enviar' : g.ahead ? `Enviar ↑${g.ahead}` : 'Enviar';
    return `<div class="ghc"><p>${GH}<a href="#" data-url="${esc(g.web)}" title="Abrir no navegador">${esc(name)}</a></p><div class="gact"><button class="btn" id="ghpush"${ghBusy ? ' disabled' : ''}>${ghBusy === 'push' ? 'Enviando…' : esc(pend)}</button><button class="btn" id="ghsync"${ghBusy ? ' disabled' : ''} title="Baixa o que mudou no GitHub e envia o que mudou aqui">${ghBusy === 'sync' ? 'Sincronizando…' : 'Sincronizar'}</button></div></div>`;
  }
  if (!ghForm) return `<div class="ghc"><p>${GH}<span>Conta <b>${esc(ghInfo.user)}</b></span></p><div class="gact"><button class="btn pri" id="ghopen">Publicar no GitHub</button></div></div>`;
  const def = (S.name || 'meu-projeto').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '-').replace(/[^A-Za-z0-9._-]/g, '');
  return `<div class="ghc"><p>${GH}<span>Novo repositório em <b>${esc(ghInfo.user)}</b></span></p>
    <input id="ghname" value="${esc(def)}" spellcheck="false" aria-label="Nome do repositório">
    <input id="ghdesc" placeholder="Descrição (opcional)" spellcheck="false" aria-label="Descrição">
    <label class="tg"><input type="checkbox" id="ghpriv" checked><span><b>Privado</b><small>Só você vê. Desmarque para deixar público.</small></span></label>
    <div class="gact"><button class="btn pri" id="ghcreate"${ghBusy ? ' disabled' : ''}>${ghBusy === 'create' ? 'Criando…' : 'Criar e enviar'}</button><button class="btn ai" id="ghcancel">Cancelar</button></div>
    <p class="hint" style="word-break:normal">${g.repo ? 'O que não estiver no Git entra num commit antes de enviar.' : 'O Vitral inicia o Git, salva a primeira versão e envia.'} Arquivos como node_modules e .env ficam de fora.</p></div>`;
}
async function ghRun(kind: string, fn: () => Promise<any>, ok: (r: any) => void) {
  if (ghBusy) return; ghBusy = kind; renderGit();
  await saveAll();
  try { ok(await fn()); } catch (err: any) { toast(String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '').slice(0, 300)); }
  ghBusy = ''; await refreshGit();
}
function renderGit() {
  const g = gitInfo, b = $('#gbody'); if (!g) return;
  $('#gbranch').textContent = g.repo ? g.branch || '' : '';
  if (!g.repo) { b.innerHTML = ghHTML(g) + `<p class="gempty">Esta pasta ainda não usa Git. Com ele você guarda versões do projeto e volta atrás quando quiser.</p><div class="gact"><button class="btn" id="ginit">Só iniciar o Git aqui</button></div>`; return; }
  const msg = ($('#gmsg') as HTMLTextAreaElement | null)?.value || '';
  b.innerHTML = ghHTML(g) + `<textarea id="gmsg" placeholder="Mensagem do commit (⌘Enter para salvar a versão)">${esc(msg)}</textarea>
    <div class="gact"><button class="btn pri" id="gcommit"${g.files.length ? '' : ' disabled'}>Commit${g.files.length ? ` (${g.files.length})` : ''}</button><button class="btn ai" id="gai" title="O Claude escreve a mensagem a partir das mudanças"${g.files.length ? '' : ' disabled'}>✦ Gerar</button></div>
    <div class="glist">${g.files.length ? `<h5>Mudanças <span>${g.files.length}</span></h5>` + g.files.map((f: any) => `<div class="row${f.code === 'D' ? ' gd' : ''}" data-gf="${esc(f.file)}" data-gc="${f.code}" title="${esc(f.file)}">${icon(f.file)}<span>${esc(base(f.file))} <small style="color:var(--dim)">${esc(f.file.includes('/') ? f.file.slice(0, f.file.lastIndexOf('/')) : '')}</small></span><em class="gcode ${f.code}">${f.code}</em></div>`).join('') : '<p class="gempty">Nada mudou desde o último commit.</p>'}</div>`;
}
$('#gbody').addEventListener('click', async (e) => {
  const t = e.target as HTMLElement;
  const u = t.closest<HTMLElement>('[data-url]'); if (u) { e.preventDefault(); if (u.dataset.url) api.openExternal(u.dataset.url); return; }
  if (t.closest('#ghopen')) { ghForm = true; renderGit(); ($('#ghname') as HTMLInputElement)?.select(); return; }
  if (t.closest('#ghcancel')) { ghForm = false; renderGit(); return; }
  if (t.closest('#ghlogin')) { togglePanel('term'); setTimeout(async () => { await termEnsure(); api.termWrite(termId, 'gh auth login --web -h github.com -p https\r'); }, 300); toast('Siga os passos no terminal. Depois clique em ↻'); return; }
  if (t.closest('#ghrecheck')) { ghInfo = await api.ghStatus(true); renderGit(); return; }
  if (t.closest('#ghcreate')) {
    const name = ($('#ghname') as HTMLInputElement).value.trim(), priv = ($('#ghpriv') as HTMLInputElement).checked, description = ($('#ghdesc') as HTMLInputElement).value.trim();
    if (!name) { $('#ghname').focus(); return; }
    return ghRun('create', () => api.ghCreate({ name, private: priv, description }), (url: string) => { ghForm = false; toast('Repositório criado no GitHub', () => api.openExternal(url), 'Abrir'); });
  }
  if (t.closest('#ghpush')) return ghRun('push', () => api.gitSync('push'), () => toast('Enviado para o GitHub'));
  if (t.closest('#ghsync')) return ghRun('sync', () => api.gitSync('sync'), () => toast('Sincronizado com o GitHub'));
  if (t.closest('#ginit')) { try { await api.gitInit(); toast('Repositório Git criado'); } catch (err: any) { toast(err.message || String(err)); } refreshGit(); return; }
  if (t.closest('#gai')) {
    if (gitBusy) return; gitBusy = true; const btn = $('#gai') as HTMLButtonElement; btn.disabled = true; btn.textContent = 'Escrevendo…';
    try { await saveAll(); ($('#gmsg') as HTMLTextAreaElement).value = await api.gitMessage(); } catch (err: any) { toast('Não deu: ' + String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
    gitBusy = false; renderGit(); return;
  }
  if (t.closest('#gcommit')) return gitCommit();
  const r = t.closest<HTMLElement>('[data-gf]'); if (r) openDiff(r.dataset.gf!, r.dataset.gc!);
});
$('#gbody').addEventListener('keydown', (e) => { if ((e.target as HTMLElement).id === 'gmsg' && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); gitCommit(); } });
async function gitCommit() {
  const m = ($('#gmsg') as HTMLTextAreaElement).value.trim();
  if (!m) { toast('Escreva a mensagem do commit (ou clique em ✦ Gerar)'); $('#gmsg').focus(); return; }
  await saveAll();
  try { await api.gitCommit(m); ($('#gmsg') as HTMLTextAreaElement).value = ''; toast('Versão salva no Git'); } catch (err: any) { toast('Commit falhou: ' + String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
  refreshGit();
}
$('#grefresh').onclick = () => refreshGit();

// diferenças lado a lado (último commit ↔ agora)
let diffEd: any = null, diffOrig: any = null, diffFile = '';
async function openDiff(f: string, code: string) {
  if (!mon) return;
  const before = code === 'U' || code === 'A' ? '' : await api.gitHead(f);
  let after: any;
  if (code === 'D') after = mon.editor.createModel('', lang(f));
  else { try { await loadDoc(f); } catch { toast('Não deu para abrir ' + f); return; } after = ensureModel(f) || mon.editor.createModel('', lang(f)); }
  diffOrig?.dispose(); diffOrig = mon.editor.createModel(before, lang(f));
  $('#diffv').hidden = false; diffFile = f;
  $('#dtitle').innerHTML = `<b>${esc(base(f))}</b> · último commit ↔ agora${code === 'U' ? ' (arquivo novo)' : code === 'D' ? ' (apagado)' : ''}`;
  $('#dopen').hidden = code === 'D';
  if (!diffEd) diffEd = mon.editor.createDiffEditor($('#diffhost'), { theme: 'vitral', automaticLayout: true, originalEditable: false, renderSideBySide: true, useInlineViewWhenSpaceIsLimited: true, fontFamily: '"JetBrains Mono", "SF Mono", Menlo, monospace', fontSize: 13, minimap: { enabled: false }, scrollBeyondLastLine: false, renderOverviewRuler: false });
  diffEd.setModel({ original: diffOrig, modified: after });
}
function closeDiff() { $('#diffv').hidden = true; diffEd?.setModel(null); diffOrig?.dispose(); diffOrig = null; }
$('#dclose').onclick = closeDiff;
$('#dopen').onclick = () => { const f = diffFile; closeDiff(); openFile(f); };

// ---------------------------------------------------------------- problemas
function renderProblems() {
  const mk = mon ? mon.editor.getModelMarkers({}).filter((x: any) => x.severity >= 4).sort((a: any, b: any) => b.severity - a.severity) : [];
  const errs = logs.filter((l) => l.t === 'error');
  const keyOf = (u: any) => (u.scheme === 'cofre' ? 'cofre:' : u.scheme === 'mem' ? 'mem:' : '') + decodeURIComponent(u.path.slice(1));
  $('#probn').textContent = mk.length + errs.length ? String(mk.length + errs.length) : '';
  if (UI.ptab !== 'prob' || !UI.panel) return;
  $('#probs').innerHTML = mk.length + errs.length ? mk.map((x: any) => `<div class="row" data-pk="${esc(keyOf(x.resource))}" data-l="${x.startLineNumber}" data-c="${x.startColumn}"><span class="sev ${x.severity >= 8 ? 'e' : 'w'}">${x.severity >= 8 ? '✕' : '!'}</span><span>${esc(x.message)}<small>${esc(base(keyOf(x.resource)))} ${x.startLineNumber}:${x.startColumn}</small></span></div>`).join('') +
    errs.map((l) => `<div class="row" data-con="1"><span class="sev e">✕</span><span>${esc(l.m.split('\n')[0])}<small>console do preview</small></span></div>`).join('')
    : '<div class="empty">Nenhum problema encontrado no que está aberto.</div>';
}
$('#probs').addEventListener('click', (e) => { const r = (e.target as HTMLElement).closest<HTMLElement>('.row'); if (!r) return; if (r.dataset.con) { UI.ptab = 'con'; applyUI(); return; } openFile(r.dataset.pk!, Number(r.dataset.l), Number(r.dataset.c), 0); });

// ---------------------------------------------------------------- busca rápida e comandos
let palSel = 0, palItems: { label: string; sub?: string; ic: string; run: () => void }[] = [], palMode: 'files' | 'recent' = 'files';
const COMMANDS: [string, string][] = [['Buscar em todos os arquivos', 'search'], ['Substituir em todos os arquivos', 'search-replace'], ['Git: ver mudanças e fazer commit', 'view-git'], ['Modo foco (tela toda)', 'focus-mode'], ['Salvar automaticamente: ligar/desligar', 'toggle-autosave'], ['Formatar documento', 'format'], ['Ir para linha…', 'goto-line'], ['Ir para símbolo…', 'symbol'], ['Quebra de linha: ligar/desligar', 'wrap'], ['Minimapa: mostrar/ocultar', 'minimap'], ['Problemas', 'toggle-prob'], ['Atualizar lista de skills', 'reload-skills'], ['Citar arquivo aberto no chat', 'cite-active'], ['Conversar por voz', 'voice'], ['Novo arquivo', 'new-file'], ['Novo projeto…', 'new-project'], ['Abrir pasta…', 'open-folder'], ['Abrir projeto recente…', 'recent'], ['Terminal', 'toggle-term'], ['Console do preview', 'toggle-con'], ['Só código', 'layout-code'], ['Código e preview lado a lado', 'layout-split'], ['Só preview', 'layout-preview'], ['Nova conversa com o Claude', 'new-chat'], ['Mostrar no Finder', 'reveal'], ['Recarregar preview', 'reload'], ['Salvar tudo', 'save']];
function openPal(mode: 'files' | 'recent' = 'files', q = '') { palMode = mode; $('#pal').classList.add('show'); ($('#palq') as HTMLInputElement).value = q; ($('#palq') as HTMLInputElement).placeholder = mode === 'recent' ? 'Projeto…' : 'Nome do arquivo…   > comandos   : linha'; palSel = 0; renderPal(); $('#palq').focus(); }
const closePal = () => $('#pal').classList.remove('show');
async function renderPal() {
  const raw = ($('#palq') as HTMLInputElement).value;
  if (palMode === 'recent') {
    const info = await api.info(); const jv = await api.jarvisProjects();
    const all = [...info.recent.map((p: string) => ({ label: base(p), sub: p.replace(info.home, '~'), ic: folder(false), run: () => openProject(p) })), ...jv.filter((j: any) => !info.recent.includes(j.path)).map((j: any) => ({ label: j.name, sub: 'Meus projetos', ic: folder(false, 'Projetos'), run: () => openProject(j.path) })), { label: 'Abrir outra pasta…', sub: '', ic: CAT.search, run: () => cmd('open-folder') }];
    const q = raw.toLowerCase(); palItems = all.filter((x) => fuzzy(x.label + ' ' + x.sub, q) !== null);
  } else if (raw.startsWith(':')) {
    const n = parseInt(raw.slice(1), 10), max = ed?.getModel()?.getLineCount() || 0;
    palItems = ed?.getModel() ? [{ label: n ? `Ir para a linha ${n}` : `Digite o número da linha (1 a ${max})`, sub: S.active ? base(relOf(S.active)) : '', ic: CAT.edit, run: () => { if (!n) return; mdMode.set(S.active!, false); show(); const l = Math.min(Math.max(1, n), max); ed.revealLineInCenter(l); ed.setPosition({ lineNumber: l, column: 1 }); ed.focus(); } }] : [];
  } else if (raw.startsWith('>')) {
    const q = raw.slice(1).trim().toLowerCase();
    palItems = COMMANDS.filter(([l]) => fuzzy(l, q) !== null).map(([l, c]) => ({ label: l, ic: CAT.tool, run: () => cmd(c) }));
  } else {
    const q = raw.toLowerCase().replace(/\s/g, '');
    const cands = [...S.files.map((p) => ({ key: p, sub: p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '' })), ...S.mfiles.map((p) => ({ key: 'mem:' + p, sub: 'Memória/' + (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '') })), ...S.vfiles.map((p) => ({ key: 'cofre:' + p, sub: 'Cofre/' + (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '') }))];
    palItems = cands.map((c) => { const f = fuzzy(relOf(c.key), q), b = fuzzy(base(relOf(c.key)), q); return { c, s: f === null ? null : Math.min(f, b === null ? f : b - 40) + (isVault(c.key) ? 25 : 0) }; }).filter((x) => x.s !== null).sort((a, b) => a.s! - b.s!).slice(0, 60).map(({ c }) => ({ label: base(relOf(c.key)), sub: c.sub, ic: icon(relOf(c.key)), run: () => openFile(c.key) }));
  }
  palSel = Math.min(palSel, Math.max(0, palItems.length - 1));
  $('#pall').innerHTML = palItems.map((x, i) => `<div class="row${i === palSel ? ' on' : ''}" data-i="${i}">${x.ic}<span>${esc(x.label)}<small>${esc(x.sub || '')}</small></span></div>`).join('') || '<p style="padding:10px;color:var(--dim)">Nada encontrado.</p>';
  $('#pall .on')?.scrollIntoView({ block: 'nearest' });
}
$('#palq').addEventListener('input', () => { palSel = 0; renderPal(); });
$('#palq').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { palSel = Math.min(palSel + 1, palItems.length - 1); renderPal(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { palSel = Math.max(palSel - 1, 0); renderPal(); e.preventDefault(); }
  else if (e.key === 'Enter') { const it = palItems[palSel]; if (it) { closePal(); it.run(); } }
  else if (e.key === 'Escape') closePal();
});
$('#pall').onclick = (e) => { const r = (e.target as HTMLElement).closest<HTMLElement>('.row'); if (r) { closePal(); palItems[Number(r.dataset.i)]?.run(); } };
$('#pal').onclick = (e) => { if ((e.target as HTMLElement).id === 'pal') closePal(); };
$('#projbtn').onclick = () => openPal('recent');

async function cmd(c: string) {
  switch (c) {
    case 'new-file': { if (!S.root) return; const d = S.active && !isVault(S.active) && S.active.includes('/') ? S.active.slice(0, S.active.lastIndexOf('/') + 1) : ''; askName(d, (n) => newFile(n)); break; }
    case 'new-project': showWelcome(true); $('#newname').focus(); break;
    case 'open-folder': { const p = await api.pickFolder(); if (p) openProject(p); break; }
    case 'recent': openPal('recent'); break;
    case 'save': await saveAll(); break;
    case 'close-tab': if (S.active) closeTab(S.active); break;
    case 'reveal': api.reveal(S.active && !isVault(S.active) ? S.active : ''); break;
    case 'palette': openPal(); break;
    case 'toggle-side': toggleSide(); break;
    case 'focus-chat': focusChat(); break;
    case 'toggle-term': togglePanel('term'); break;
    case 'toggle-con': togglePanel('con'); break;
    case 'layout-code': case 'layout-split': case 'layout-preview': setLayout(c.slice(7)); break;
    case 'new-chat': newChat(); break;
    case 'reload': $('#reload').click(); break;
    case 'commands': openPal('files', '>'); break;
    case 'voice': $('#mic').click(); break;
    case 'search': if (UI.side && UI.view === 'search' && !UI.focus) { const i = $('#sq') as HTMLInputElement; const sel = ed?.hasTextFocus() && ed.getModel() ? ed.getModel().getValueInRange(ed.getSelection()) : ''; if (sel && !sel.includes('\n')) { i.value = sel; runSearch(); } i.focus(); i.select(); } else setView('search'); break;
    case 'search-replace': if (!(UI.side && UI.view === 'search')) setView('search'); $('#srrow').hidden = false; $('#srtog').setAttribute('aria-expanded', 'true'); $('#sr').focus(); break;
    case 'view-files': setView('files'); break;
    case 'view-git': setView('git'); break;
    case 'toggle-prob': togglePanel('prob'); break;
    case 'focus-mode': toggleFocus(); break;
    case 'toggle-autosave': UI.autosave = !UI.autosave; applyUI(); api.setAutosaveMenu(UI.autosave); if (UI.autosave) { await saveAll(); toast('Autosave ligado: tudo é salvo sozinho'); } else toast('Autosave desligado: salve com ⌘S'); break;
    case 'wrap': UI.wrap = !UI.wrap; saveUI(); ed?.updateOptions({ wordWrap: UI.wrap ? 'on' : 'off' }); break;
    case 'minimap': UI.minimap = !UI.minimap; saveUI(); ed?.updateOptions({ minimap: { enabled: UI.minimap, renderCharacters: false } }); break;
    case 'reload-skills': S.skills = null; loadSkills(true); toast('Atualizando a lista de skills…'); break;
    case 'cite-active': if (S.active) cite(S.active); break;
    case 'find': case 'replace': case 'format': case 'comment': case 'goto-line': case 'symbol': case 'definition': case 'next-problem': {
      const id = { find: 'actions.find', replace: 'editor.action.startFindReplaceAction', format: 'editor.action.formatDocument', comment: 'editor.action.commentLine', 'goto-line': 'editor.action.gotoLine', symbol: 'editor.action.quickOutline', definition: 'editor.action.revealDefinition', 'next-problem': 'editor.action.marker.nextInFiles' }[c]!;
      if (c === 'find' && !ed?.hasTextFocus() && document.activeElement && ['q', 'sq', 'addr'].includes(document.activeElement.id)) { document.execCommand('selectAll'); break; }
      if (!ed || !ed.getModel()) { if (c === 'goto-line') openPal('files', ':'); break; }
      if (S.active && mdOn(S.active)) { mdMode.set(S.active, false); show(); renderTabs(); }
      ed.focus(); ed.getAction(id)?.run(); break;
    }
    case 'undo': case 'redo': if (ed?.hasTextFocus()) ed.trigger('menu', c, null); else document.execCommand(c); break;
    case 'selectall': if (ed?.hasTextFocus()) ed.trigger('menu', 'editor.action.selectAll', null); else document.execCommand('selectAll'); break;
  }
}
api.onMenu((c: string) => cmd(c));
addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (V.state === 'speak') { hush(); listen(); } if (!$('#diffv').hidden && !ed?.hasTextFocus()) closeDiff(); closePal(); if ($('#inl').classList.contains('show')) closeInline(); $('#settings').hidden = true; } });

// ---------------------------------------------------------------- projetos
async function openProject(dir: string) {
  await saveAll();
  try {
    const r = await api.openProject(dir);
    for (const d of docs.values()) d.model?.dispose();
    docs.clear(); flash.clear();
    Object.assign(S, { root: r.root, name: r.name, port: r.port, files: r.files, dirs: r.dirs, open: [], active: null, collapsed: {}, git: {} });
    $('#projname').textContent = r.name; $('#sidetitle').textContent = r.name; $('#sproj').textContent = r.root.replace(S.info.home, '~');
    showWelcome(false);
    const st = load('vitral:proj:' + r.root, { open: [] as string[], active: null as string | null, collapsed: {} as Record<string, boolean> });
    S.collapsed = st.collapsed || {};
    if (!Object.keys(S.collapsed).length) S.files.forEach((p) => { const parts = p.split('/'); if (parts.length > 2) S.collapsed[parts.slice(0, 1).join('/')] ??= false; });
    S.chat = load('vitral:chat:' + r.root, { chat: [] as Msg[] }).chat || [];
    renderChat(); renderTree();
    const wanted = (st.open || []).filter((p) => S.files.includes(p) || (isVault(p) && notesOf(storeOf(p)).includes(relOf(p))));
    const first = wanted.length ? wanted : ['index.html', 'src/main.ts', 'README.md'].filter((p) => S.files.includes(p));
    for (const p of first) { try { await loadDoc(p); S.open.push(p); } catch { /* sumiu */ } }
    S.active = st.active && S.open.includes(st.active) ? st.active : S.open[0] || null;
    show(); renderTabs(); renderTree(); applyUI();
    pvGo(defaultPage()); $('#devurl').hidden = true; lastUrl = '';
    if (term) termRestart();
    closeDiff(); S.skills = null; sLast = null; $('#sres').innerHTML = ''; $('#smeta').textContent = ''; mdMode.clear();
    refreshGit();
  } catch (e: any) { toast('Não deu para abrir a pasta: ' + (e.message || e)); }
}
function saveProjState() { if (!S.root) return; try { localStorage.setItem('vitral:proj:' + S.root, JSON.stringify({ open: S.open, active: S.active, collapsed: S.collapsed })); } catch { /* cheio */ } }
async function showWelcome(on: boolean) {
  $('#welcome').hidden = !on; document.body.classList.toggle('welcome', on); if (!on) return;
  const info = await api.info(); S.info = info;
  $('#wrecent').innerHTML = info.recent.length ? info.recent.map((p: string) => `<button data-p="${esc(p)}"><b>${esc(base(p))}</b><small>${esc(p.replace(info.home, '~'))}</small></button>`).join('') : '<p>Nenhum ainda.</p>';
  const jv = await api.jarvisProjects();
  $('#wjarvis').innerHTML = jv.length ? jv.map((j: any) => `<button data-p="${esc(j.path)}"><b>${esc(j.name)}</b><small>Documentos/Vitral</small></button>`).join('') : '<p>Nenhum projeto ainda.</p>';
}
$('#welcome').addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-p]'); if (b) openProject(b.dataset.p!); else if ((e.target as HTMLElement).id === 'welcome' && S.root) showWelcome(false); });
($('#newf') as HTMLFormElement).onsubmit = async (e) => { e.preventDefault(); const n = ($('#newname') as HTMLInputElement).value.trim() || 'novo-projeto'; const dir = await api.createProject(n); ($('#newname') as HTMLInputElement).value = '';
  try { localStorage.removeItem('vitral:chat:' + dir); localStorage.removeItem('vitral:proj:' + dir); } catch { /* ok */ }
  if (($('#newgh') as HTMLInputElement).checked) { await openProject(dir); setView('git'); return ghRun('create', () => api.ghCreate({ name: base(dir), private: true }), (url: string) => toast('Projeto criado e publicado no GitHub (privado)', () => api.openExternal(url), 'Abrir')); } openProject(dir); };
$('#openf').onclick = () => cmd('open-folder');

// ---------------------------------------------------------------- Claude Code
let running = false, cur: Extract<Msg, { role: 'assistant' }> | null = null;
let atts: { name: string; path: string; thumb?: string }[] = [];
// mensagens que o Artur mandou com o Claude trabalhando e que ele ainda não leu
type Queued = { id: string; text: string; files: typeof atts };
let fila: Queued[] = [];
function md(s: string) {
  const inline = (x: string) => esc(x).replace(/\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g, (_m, a, b) => `<a href="#" class="wl" data-wl="${a}">${b || a}</a>`).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="#" data-url="$2">$1</a>');
  return String(s).split('```').map((x, i) => {
    if (i % 2) { const nl = x.indexOf('\n'); const lg = nl > 0 ? x.slice(0, nl).trim() : ''; const code = nl >= 0 ? x.slice(nl + 1) : x; return `<pre class="cb"><div class="cbh"><span>${esc(lg || 'código')}</span><button data-copy>Copiar</button></div><code>${esc(code.replace(/\n$/, ''))}</code></pre>`; }
    const out: string[] = []; let list: string | null = null;
    x.split('\n').forEach((l) => {
      const b = l.match(/^\s*[-*]\s+(.*)/), n = l.match(/^\s*\d+[.)]\s+(.*)/), h = l.match(/^#{1,4}\s+(.*)/);
      if (b || n) { const t = b ? 'ul' : 'ol'; if (list !== t) { if (list) out.push(`</${list}>`); out.push(`<${t}>`); list = t; } out.push(`<li>${inline((b || n)![1])}</li>`); return; }
      if (list) { out.push(`</${list}>`); list = null; }
      if (h) out.push(`<h4>${inline(h[1])}</h4>`); else if (l.trim()) out.push(`<p>${inline(l)}</p>`);
    });
    if (list) out.push(`</${list}>`);
    return out.join('');
  }).join('');
}
function partHTML(p: Part, mi: number, pi: number) {
  if (p.k === 'text') return p.t.trim() ? `<div class="md">${md(p.t)}</div>` : '';
  if (p.k === 'appr') {
    const st = p.state === 'wait' ? '' : ` done`;
    return `<div class="appr${st}"><p><b>O Claude quer:</b> ${esc(p.summary)}</p>${p.detail ? `<pre>${esc(p.detail)}</pre>` : ''}${p.state === 'wait' ? `<div class="ac"><button class="btn pri" data-appr="${esc(p.id)}" data-ok="1">Permitir</button><button class="btn" data-appr="${esc(p.id)}" data-ok="0">Negar</button></div>` : `<span class="meta">${p.state === 'yes' ? 'Permitido' : p.state === 'no' ? 'Negado' : 'Expirou'}</span>`}</div>`;
  }
  const st = p.ok === undefined ? '<i class="spin"></i>' : p.ok ? SVG.ok : SVG.no;
  const more = (p.detail || p.out) && p.open ? `${p.detail ? `<pre>${esc(p.detail)}</pre>` : ''}${p.out ? `<pre class="o">${esc(p.out)}</pre>` : ''}` : '';
  return `<div class="tool ${esc(p.cat)}"><button data-tool="${mi}:${pi}"><span class="ic">${CAT[p.cat] || CAT.tool}</span><span class="tx">${esc(p.summary)}</span>${p.file ? `<span class="fl" data-open="${esc(p.file)}">abrir</span>` : ''}<span class="st">${st}</span></button>${more}</div>`;
}
function msgHTML(m: Msg, i: number) {
  if (m.role === 'user') return `<div class="u">${m.atts?.length ? `<div class="thumbs">${m.atts.map((a) => (a.thumb ? `<img src="${esc(a.thumb)}" alt="${esc(a.name)}">` : `<span>📎 ${esc(a.name)}</span>`)).join('')}</div>` : ''}${esc(m.text).replace(/^\/[\w:.-]+/, (x) => `<span class="skl">${x}</span>`).replace(/(^|\s)(@(?:\\ |[^\s])+)/g, '$1<span class="ment">$2</span>')}</div>`;
  const parts = m.parts.map((p, pi) => partHTML(p, i, pi)).join('');
  const thinking = m.live && !m.parts.some((p) => (p.k === 'text' && p.t.trim()) || p.k !== 'text') ? '<div class="dots"><i></i><i></i><i></i></div>' : m.live && m.parts[m.parts.length - 1]?.k === 'tool' && (m.parts[m.parts.length - 1] as any).ok !== undefined ? '<div class="dots"><i></i><i></i><i></i></div>' : '';
  const ch = m.changes?.length ? `<div class="chg"><span>${m.undone ? 'Mudanças desfeitas' : `${m.changes.length} ${m.changes.length > 1 ? 'arquivos alterados' : 'arquivo alterado'}: ${esc(m.changes.slice(0, 3).map(base).join(', '))}${m.changes.length > 3 ? '…' : ''}`}</span>${!m.undone && m.turn ? `<button data-undo="${i}">Desfazer</button>` : ''}</div>` : '';
  return `<div class="a" data-i="${i}">${parts}${thinking}${m.err ? `<div class="err">${esc(m.err)}</div>` : ''}${ch}${m.meta ? `<div class="meta">${esc(m.meta)}</div>` : ''}</div>`;
}
function renderChat() {
  const box = $('#msgs');
  if (!S.chat.length) {
    box.innerHTML = `<div class="empty-chat"><h3>O que vamos construir?</h3><p>É o Claude Code de verdade aqui dentro: ele lê e edita o projeto, roda comandos no terminal, pesquisa na web, vê imagens que você anexa e guarda o que aprende na memória do Vitral. Clique no microfone para conversar por voz.</p><div class="sug">${['Deixa esse projeto com efeito de vidro líquido e animações suaves', 'Lê a sua memória e me diz o que já sabe de como eu programo', 'Cria um projeto Vite + TypeScript e sobe o servidor de desenvolvimento', 'Procura bugs no projeto e corrige'].map((s) => `<button data-sug="${esc(s)}">${esc(s)}</button>`).join('')}</div><div class="keys"><span><kbd>⌘K</kbd> editar trecho</span><span><kbd>⌘L</kbd> conversar</span><span><kbd>⌘P</kbd> arquivo</span><span><kbd>⌃\`</kbd> terminal</span></div></div>`;
    return;
  }
  const stick = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
  box.innerHTML = S.chat.map(msgHTML).join('');
  if (stick) box.scrollTop = 1e9;
}
let rq = 0;
function renderSoon() { if (rq) return; rq = requestAnimationFrame(() => { rq = 0; const i = S.chat.length - 1; const el = $('#msgs .a:last-child'); const m = S.chat[i]; if (!el || !m || m.role !== 'assistant') return renderChat(); const box = $('#msgs'); const stick = box.scrollHeight - box.scrollTop - box.clientHeight < 120; el.outerHTML = msgHTML(m, i); if (stick) box.scrollTop = 1e9; }); }
function saveChat() {
  if (!S.root) return;
  const slim = S.chat.slice(-60).map((m) => (m.role === 'user' ? { ...m, atts: m.atts?.map((a) => ({ name: a.name })) } : { ...m, live: false, parts: m.parts.map((p) => (p.k === 'tool' ? { ...p, detail: p.detail.slice(0, 1500), out: (p.out || '').slice(0, 1500), open: false } : p.k === 'appr' && p.state === 'wait' ? { ...p, state: 'gone' as const } : p)) }));
  try { localStorage.setItem('vitral:chat:' + S.root, JSON.stringify({ chat: slim })); } catch { /* cheio */ }
}
$('#msgs').addEventListener('click', async (e) => {
  const t = e.target as HTMLElement;
  const s = t.closest<HTMLElement>('[data-sug]'); if (s) { ($('#q') as HTMLTextAreaElement).value = s.dataset.sug!; send(); return; }
  const o = t.closest<HTMLElement>('[data-open]'); if (o) { e.stopPropagation(); openFile(o.dataset.open!); return; }
  const tl = t.closest<HTMLElement>('[data-tool]'); if (tl) { const [mi, pi] = tl.dataset.tool!.split(':').map(Number); const m = S.chat[mi]; if (m?.role === 'assistant') { const p = m.parts[pi] as any; p.open = !p.open; renderChat(); } return; }
  const c = t.closest<HTMLElement>('[data-copy]'); if (c) { const txt = c.closest('.cb')!.querySelector('code')!.textContent || ''; navigator.clipboard.writeText(txt).then(() => (c.textContent = 'Copiado'), () => (c.textContent = 'Não deu')); setTimeout(() => (c.textContent = 'Copiar'), 1500); return; }
  const a = t.closest<HTMLElement>('[data-url]'); if (a) { e.preventDefault(); api.openExternal(a.dataset.url); return; }
  const ap = t.closest<HTMLElement>('[data-appr]'); if (ap) { const ok = ap.dataset.ok === '1'; await api.claudeApprove(ap.dataset.appr, ok); for (const m of S.chat) if (m.role === 'assistant') for (const p of m.parts) if (p.k === 'appr' && p.id === ap.dataset.appr) p.state = ok ? 'yes' : 'no'; renderChat(); return; }
  const u = t.closest<HTMLElement>('[data-undo]'); if (u) { const m = S.chat[Number(u.dataset.undo)]; if (m?.role === 'assistant' && m.turn) { const ok = await api.claudeUndo(m.turn); m.undone = true; renderChat(); saveChat(); toast(ok ? 'Mudanças do Claude desfeitas' : 'Não há mais o que desfazer desta vez'); } }
});
const Q_HINT = ($('#q') as HTMLTextAreaElement).placeholder;
function setRun(r: boolean) {
  running = r; ($('#q') as HTMLTextAreaElement).placeholder = r ? 'Pode escrever: o Claude lê no meio do trabalho e ajusta' : Q_HINT;
  $('#sai').innerHTML = `<i class="dot ${r ? 'busy' : S.info?.claude ? '' : 'off'}"></i>${r ? 'Claude trabalhando…' : 'Claude Code'}`;
  updSend();
}
const ICO_STOP = '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="3"/></svg>';
const ICO_SEND = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 19V5m-6 6 6-6 6 6"/></svg>';
// trabalhando e com texto no campo, o botão manda para a fila; com o campo vazio, para o Claude
function updSend() {
  const b = $('#send') as HTMLButtonElement, has = !!($('#q') as HTMLTextAreaElement).value.trim() || !!atts.length, stop = running && !has;
  b.disabled = !running && !has;
  if (b.dataset.st === String(stop) && b.dataset.run === String(running)) return;
  b.dataset.st = String(stop); b.dataset.run = String(running);
  b.classList.toggle('stop', stop); b.innerHTML = stop ? ICO_STOP : ICO_SEND;
  b.title = stop ? 'Parar' : running ? 'Mandar agora: o Claude lê na próxima etapa' : 'Enviar'; b.setAttribute('aria-label', b.title);
}
function renderFila() {
  $('#fila').innerHTML = fila.map((m) => `<div class="qmsg"><i class="spin"></i><span title="${esc(m.text)}">${esc(m.text)}</span><small>${m.id ? 'na fila' : 'vai em seguida'}</small><button data-unq="${esc(m.id)}" aria-label="Tirar da fila" title="Tirar da fila">×</button></div>`).join('');
}
$('#fila').addEventListener('click', async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-unq]'); if (!b) return;
  if (!b.dataset.unq) { fila = fila.filter((m) => m.id); renderFila(); } else if (!(await api.claudeUnqueue(b.dataset.unq))) toast('O Claude já leu esta mensagem');
});
// o Claude leu a mensagem da fila: ela entra na conversa e a resposta continua embaixo dela
function readQueued(id: string) {
  const m = fila.find((x) => x.id === id); if (!m) return;
  fila = fila.filter((x) => x !== m); renderFila();
  const turn = cur?.turn;
  if (cur) { cur.live = false; if (!cur.parts.length) S.chat = S.chat.filter((x) => x !== cur); }
  S.chat.push({ role: 'user', text: m.text, atts: m.files.map((f) => ({ name: f.name, thumb: f.thumb })) });
  cur = { role: 'assistant', parts: [], live: true, turn }; S.chat.push(cur);
  renderChat(); saveChat();
}
function context() {
  const L: string[] = [];
  const a = S.active;
  if (a && !isVault(a) && UI.ctx) {
    const pos = ed?.getPosition();
    L.push(`Arquivo aberto no editor: ${a}${pos ? ` (cursor na linha ${pos.lineNumber})` : ''}`);
    const sel = ed && ed.getModel() ? ed.getModel().getValueInRange(ed.getSelection()) : '';
    if (sel.trim()) L.push('Trecho selecionado:\n```\n' + sel.slice(0, 6000) + '\n```');
  } else if (a && isVault(a)) L.push(`${isMem(a) ? 'Nota da sua memória aberta' : 'Nota do cofre do Jarvis aberta'}: ${isMem(a) ? S.info?.mem : S.info?.vault}/${relOf(a)}`);
  if (S.open.length > 1) L.push('Abas abertas: ' + S.open.map(mentionOf).join(', '));
  L.push('Preview mostrando: ' + (pvExternal || staticBase() + (($('#addr') as HTMLInputElement).value || '/')));
  const errs = logs.filter((l) => l.t === 'error').slice(-6);
  if (errs.length) L.push('Erros recentes no console do preview:\n' + errs.map((l) => '- ' + l.m).join('\n'));
  if (mon) { const mk = mon.editor.getModelMarkers({}).filter((x: any) => x.severity >= 8).slice(0, 10); if (mk.length) L.push('Erros que o editor marcou:\n' + mk.map((x: any) => `- ${x.resource.path.slice(1)}:${x.startLineNumber} ${x.message}`).join('\n')); }
  if (V.on) L.push('O Artur está conversando com você POR VOZ agora: a sua resposta final é lida em voz alta. Termine com 1 a 3 frases curtas e naturais dizendo o que fez ou a resposta, sem código, sem listas e sem caminhos de arquivo. Detalhes técnicos ficam nos arquivos.');
  return L.join('\n\n');
}
async function send() {
  const q = $('#q') as HTMLTextAreaElement;
  const text = q.value.trim(); if (!text && !atts.length) { if (running) stopClaude(); return; }
  if (!S.root && !/^\/gerador-prompts\b/.test(text)) { toast('Abra um projeto primeiro'); return; }
  await saveAll();
  const files = atts.splice(0); renderAtts();
  q.value = ''; autosize(); closeMention();
  await sendMsg(text, files);
}
async function sendMsg(text: string, files: typeof atts) {
  const cited = mentions(text);
  const body = (text || 'Veja os anexos.') + (cited.length ? '\n\nArquivos que citei com @ (leia antes de responder):\n' + cited.map((f) => '- ' + f).join('\n') : '') + (files.length ? '\n\nAnexei estes arquivos (abra com a ferramenta Read para ver):\n' + files.map((f) => '- ' + f.path).join('\n') : '') + (UI.think ? '\n\nultrathink' : '');
  if (running) { // o Claude está no meio do trabalho: vai para a fila dele, que lê entre uma etapa e outra
    const m: Queued = { id: '', text: text || '(anexos)', files };
    fila.push(m); renderFila();
    const id = await api.claudeSteer({ text: body, context: context() });
    if (id) m.id = id; // sem id, ele acabou de terminar: a mensagem sai no "done"
    renderFila();
    if (!running && fila.includes(m)) flushFila();
    return;
  }
  S.chat.push({ role: 'user', text: text || '(anexos)', atts: files.map((f) => ({ name: f.name, thumb: f.thumb })) });
  cur = { role: 'assistant', parts: [], live: true }; S.chat.push(cur);
  renderChat(); $('#msgs').scrollTop = 1e9; setRun(true);
  try { await api.claudeSend({ text: body, context: context(), model: UI.model, perm: UI.perm, chrome: UI.chrome, connectors: UI.conn, effort: UI.effort }); }
  catch (e: any) { cur.err = String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); cur.live = false; setRun(false); renderChat(); }
}
// o que sobrou na fila quando ele terminou vira uma mensagem normal
function flushFila() {
  if (running || !fila.length) return;
  const all = fila; fila = []; renderFila();
  sendMsg(all.map((m) => m.text).join('\n\n'), all.flatMap((m) => m.files));
}
let stopped = false;
function stopClaude() { stopped = true; api.claudeStop(); }
api.onClaude((ev: any) => {
  if (!cur && ev.type !== 'approval') return;
  const c = cur!;
  const lastText = () => { const l = c.parts[c.parts.length - 1]; if (l && l.k === 'text') return l; const n: Part = { k: 'text', t: '' }; c.parts.push(n); return n as { k: 'text'; t: string }; };
  switch (ev.type) {
    case 'start': c.turn = ev.turn; stopped = false; break;
    case 'msg_read': readQueued(ev.id); return;
    case 'msg_cancelled': fila = fila.filter((m) => m.id !== ev.id); renderFila(); return;
    case 'init': $('#cst').textContent = ev.model ? '· ' + String(ev.model).replace(/^claude-/, '') : ''; break;
    case 'text_delta': lastText().t += ev.text; break;
    case 'text': { const l = lastText(); l.t += (l.t ? '\n\n' : '') + ev.text; break; }
    case 'tool': c.parts.push({ k: 'tool', id: ev.id, name: ev.name, cat: ev.cat, summary: ev.summary, detail: ev.detail || '', file: ev.file }); if (ev.file) flash.add(ev.file); break;
    case 'tool_done': for (const p of S.chat.flatMap((m) => (m.role === 'assistant' ? m.parts : []))) if (p.k === 'tool' && p.id === ev.id) { p.ok = ev.ok; p.out = ev.output; if (ev.file) { p.file = ev.file; flash.add(ev.file); } if (!c.parts.includes(p)) renderChat(); } break;
    case 'approval': (cur || c).parts.push({ k: 'appr', id: ev.id, name: ev.name, summary: ev.summary, detail: ev.detail, state: 'wait' }); if (!UI.chatOpen) toggleChat(); if (V.on) api.voiceSay('Preciso que você aprove na tela: ' + speakable(ev.summary || '')); break;
    case 'approval_gone': for (const p of c.parts) if (p.k === 'appr' && p.id === ev.id && p.state === 'wait') p.state = 'gone'; break;
    case 'result': {
      const bits: string[] = [];
      if (ev.ms) bits.push((ev.ms / 1000).toFixed(ev.ms > 10000 ? 0 : 1) + ' s');
      if (ev.turns) bits.push(ev.turns + (ev.turns > 1 ? ' passos' : ' passo'));
      if (typeof ev.cost === 'number' && ev.cost > 0) bits.push('US$ ' + ev.cost.toFixed(2));
      c.meta = bits.join(' · ');
      if (ev.isError) c.err = ev.text || 'O Claude Code terminou com erro.';
      else if (!c.parts.some((p) => p.k === 'text' && p.t.trim()) && ev.text) c.parts.push({ k: 'text', t: ev.text });
      break;
    }
    case 'error': c.err = (c.err ? c.err + '\n' : '') + ev.text; break;
    case 'changes': c.changes = ev.files; c.turn = ev.turn; break;
    case 'done': {
      if (stopped && c.err) { c.err = undefined; c.meta = 'Parado'; }
      refreshPrompts(); c.live = false; for (const m of S.chat) if (m.role === 'assistant') for (const p of m.parts) if (p.k === 'tool' && p.ok === undefined) p.ok = true;
      cur = null; setRun(false); saveChat(); renderTree(); renderChat();
      if (stopped && fila.length) { // ele mandou parar: o que não foi lido volta para o campo
        const q = $('#q') as HTMLTextAreaElement; q.value = [...fila.map((m) => m.text), q.value.trim()].filter(Boolean).join('\n\n'); atts.push(...fila.flatMap((m) => m.files)); fila = []; renderFila(); renderAtts(); autosize();
      } else if (fila.length) { flushFila(); return; }
      voiceAfter(c); return;
    }
  }
  renderSoon();
});

// @ cita arquivos do projeto ou notas do cofre; / chama uma skill do Claude Code
let mp: { kind: '@' | '/'; start: number; items: { label: string; sub: string; ic: string; ins: string }[]; sel: number } | null = null;
let skillsLoading = false;
async function loadSkills(force = false) {
  if (skillsLoading || (!force && S.skills)) return;
  skillsLoading = true;
  try { S.skills = await api.skills(force); } catch { S.skills = []; }
  skillsLoading = false;
  if (mp?.kind === '/') updMention();
}
api.onSkills((sk: any) => { if (Array.isArray(sk) && sk.length) S.skills = sk; });
function fuzzy(s: string, q: string): number | null { s = s.toLowerCase(); let i = 0, sc = 0; for (const c of q) { const j = s.indexOf(c, i); if (j < 0) return null; sc += j - i; i = j + 1; } return sc + (s.includes(q) ? -50 : 0) + (s.startsWith(q) ? -30 : 0); }
function updMention() {
  const q = $('#q') as HTMLTextAreaElement; const before = q.value.slice(0, q.selectionStart);
  const m = before.match(/(^|\s)([@/])([^\s]*)$/);
  if (!m || (m[2] === '/' && before.length - m[3].length - 1 !== 0)) { closeMention(); return; }
  const kind = m[2] as '@' | '/', term = m[3].toLowerCase(), start = before.length - m[3].length - 1;
  let items: { label: string; sub: string; ic: string; ins: string }[] = [];
  if (kind === '@') {
    const cands = [...S.files.map((f) => ({ k: f, sub: f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : 'projeto', ic: icon(f) })), ...S.dirs.map((d) => ({ k: d + '/', sub: 'pasta vazia', ic: folder(false, base(d)) })), ...S.mfiles.map((f) => ({ k: 'Memória/' + f, sub: 'Memória do Vitral' + (f.includes('/') ? ' › ' + f.slice(0, f.lastIndexOf('/')) : ''), ic: icon(f) })), ...S.vfiles.map((f) => ({ k: 'Cofre/' + f, sub: 'Cofre do Jarvis' + (f.includes('/') ? ' › ' + f.slice(0, f.lastIndexOf('/')) : ''), ic: icon(f) }))];
    const dirs = [...new Set(S.files.filter((f) => f.includes('/')).map((f) => f.slice(0, f.lastIndexOf('/'))))].map((d) => ({ k: d + '/', sub: 'pasta', ic: folder(false, base(d)) }));
    const all = term ? [...cands, ...dirs] : [...(S.active ? [{ k: mentionOf(S.active), sub: 'aberto agora', ic: icon(relOf(S.active)) }] : []), ...S.open.filter((x) => x !== S.active).map((x) => ({ k: mentionOf(x), sub: 'aba aberta', ic: icon(relOf(x)) })), ...cands];
    const seen = new Set<string>();
    items = all.map((c) => { const f = term ? fuzzy(c.k, term) : 0; const b = term ? fuzzy(base(c.k.replace(/\/$/, '')), term) : null; return { c, s: f === null ? null : Math.min(f, b === null ? f : b - 40) + (c.k.startsWith('Cofre/') || c.k.startsWith('Memória/') ? 25 : 0) }; }).filter((x) => x.s !== null && !seen.has(x.c.k) && seen.add(x.c.k)).sort((a, b) => a.s! - b.s!).slice(0, 40)
      .map(({ c }) => ({ label: base(c.k.replace(/\/$/, '')) + (c.k.endsWith('/') ? '/' : ''), sub: c.sub, ic: c.ic, ins: '@' + c.k.replace(/ /g, '\\ ') }));
    $('#mhead').textContent = 'Citar arquivo, pasta ou nota do cofre';
  } else {
    if (!S.skills) { loadSkills(); $('#mhead').textContent = 'Carregando as skills do Claude Code…'; }
    else $('#mhead').textContent = S.skills.length ? 'Skills e comandos do Claude Code' : 'Nenhuma skill encontrada';
    const nice = (n: string) => { const [a, b] = n.includes(':') ? n.split(':') : ['', n]; return a && a !== b ? `${b}  · ${a}` : b; };
    items = (S.skills || []).map((k) => { const sn = fuzzy(k.name, term), sd = fuzzy(k.name + ' ' + k.desc, term); return { k, s: !term ? 0 : sn !== null ? sn - 100 : sd }; }).filter((x) => x.s !== null).sort((a, b) => a.s! - b.s!).slice(0, 80)
      .map(({ k }) => ({ label: '/' + nice(k.name), sub: k.desc, ic: `<i class="sk">${k.kind === 'cmd' ? '›' : '✦'}</i>`, ins: '/' + k.name }));
  }
  mp = { kind, start, items, sel: Math.min(mp?.kind === kind ? mp.sel : 0, Math.max(0, items.length - 1)) };
  $('#mpop').hidden = false;
  $('#mlist').innerHTML = items.map((x, i) => `<div class="row${i === mp!.sel ? ' on' : ''}" data-mi="${i}">${x.ic}<span>${esc(x.label)}<small>${esc(x.sub)}</small></span></div>`).join('') || (kind === '@' ? '<p class="gempty">Nada com esse nome.</p>' : '');
  $('#mlist .on')?.scrollIntoView({ block: 'nearest' });
}
function closeMention() { mp = null; $('#mpop').hidden = true; }
function pickMention(i: number) {
  if (!mp) return; const it = mp.items[i]; if (!it) return;
  const q = $('#q') as HTMLTextAreaElement; const end = q.selectionStart;
  q.value = q.value.slice(0, mp.start) + it.ins + ' ' + q.value.slice(end);
  const pos = mp.start + it.ins.length + 1; q.setSelectionRange(pos, pos);
  closeMention(); autosize(); q.focus();
}
$('#mlist').addEventListener('mousedown', (e) => { const r = (e.target as HTMLElement).closest<HTMLElement>('[data-mi]'); if (r) { e.preventDefault(); pickMention(Number(r.dataset.mi)); } });
$('#q').addEventListener('keydown', (e) => {
  if (!mp || !mp.items.length) { if (mp && e.key === 'Escape') { closeMention(); e.stopPropagation(); } return; }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopImmediatePropagation(); mp.sel = (mp.sel + (e.key === 'ArrowDown' ? 1 : -1) + mp.items.length) % mp.items.length; $$('#mlist .row').forEach((r, i) => r.classList.toggle('on', i === mp!.sel)); $('#mlist .on')?.scrollIntoView({ block: 'nearest' }); }
  else if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.stopImmediatePropagation(); pickMention(mp.sel); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeMention(); }
}, true);
$('#q').addEventListener('input', updMention);
$('#q').addEventListener('click', updMention);
$('#q').addEventListener('blur', () => setTimeout(closeMention, 120));
$('#atb').onclick = () => { const q = $('#q') as HTMLTextAreaElement; const p = q.selectionStart ?? q.value.length; const pre = q.value.slice(0, p); const ins = (pre && !/\s$/.test(pre) ? ' ' : '') + '@'; q.value = pre + ins + q.value.slice(p); q.focus(); q.setSelectionRange(p + ins.length, p + ins.length); updMention(); };
$('#slb').onclick = () => { const q = $('#q') as HTMLTextAreaElement; if (!q.value.startsWith('/')) q.value = '/' + q.value.replace(/^\s+/, ''); q.focus(); q.setSelectionRange(1, 1); updMention(); };
$('#skReload').onclick = () => { S.skills = null; loadSkills(true); toast('Atualizando a lista de skills…'); };
// arquivos citados viram caminhos completos para o Claude Code ler
function mentions(text: string) {
  const out: string[] = [];
  for (const m of text.matchAll(/(?:^|\s)@((?:\\ |[^\s])+)/g)) {
    const r = m[1].replace(/\\ /g, ' ').replace(/[.,;:!?)]+$/, '');
    if (r.startsWith('Cofre/') && S.info?.vault) { const f = r.slice(6); if (S.vfiles.includes(f)) out.push(`${S.info.vault}/${f}`); }
    else if (r.startsWith('Memória/') && S.info?.mem) { const f = r.slice(8); if (S.mfiles.includes(f)) out.push(`${S.info.mem}/${f}`); }
    else if (S.files.includes(r) || S.dirs.includes(r.replace(/\/$/, '')) || (r.endsWith('/') && S.files.some((f) => f.startsWith(r)))) out.push(`${S.root}/${r}`);
  }
  return [...new Set(out)];
}

// ---------------------------------------------------------------- conversa por voz (ouvido e voz do motor do Jarvis)
type VState = 'off' | 'listen' | 'stt' | 'wait' | 'speak';
const V = { on: false, state: 'off' as VState, waiting: false, stream: null as MediaStream | null, ctx: null as AudioContext | null, an: null as AnalyserNode | null, rec: null as MediaRecorder | null,
  noise: 0.01, voiced: 0, lastVoice: 0, start: 0, last: 0, audio: null as HTMLAudioElement | null, raf: 0 };
const VTXT: Record<VState, string> = { off: '', listen: 'Ouvindo… pode falar', stt: 'Entendendo…', wait: 'O Claude está trabalhando…', speak: 'Falando… clique no microfone para interromper' };
function vSet(st: VState) { V.state = st; $('#mic').dataset.st = st; $('#mic').setAttribute('aria-pressed', String(st !== 'off')); $('#vstat').hidden = st === 'off'; $('#vstat').textContent = VTXT[st]; }
async function voiceOn() {
  vSet('stt'); $('#vstat').textContent = 'Ligando a voz…';
  let c: any; try { c = await api.voiceCheck(); } catch { c = { ok: false, why: 'motor' }; }
  if (!c.ok) { vSet('off'); toast(c.why === 'mic' ? 'O Vitral precisa do microfone: Ajustes do Sistema › Privacidade › Microfone.' : 'A voz usa o motor do Jarvis e ele não abriu.'); return; }
  try { V.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
  catch { vSet('off'); toast('Não consegui abrir o microfone.'); return; }
  V.ctx = new AudioContext(); const src = V.ctx.createMediaStreamSource(V.stream); V.an = V.ctx.createAnalyser(); V.an.fftSize = 1024; src.connect(V.an);
  V.on = true; V.noise = 0.01; if (!UI.chatOpen) toggleChat(); listen(); vLoop();
}
function voiceOff() { V.on = false; V.waiting = false; vStopRec(true); hush(); V.stream?.getTracks().forEach((t) => t.stop()); V.ctx?.close(); V.stream = null; V.ctx = null; V.an = null; cancelAnimationFrame(V.raf); vSet('off'); }
function listen() { if (!V.on) return; vStartRec(); vSet('listen'); }
function vStartRec() {
  const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
  const rec = new MediaRecorder(V.stream!, mime ? { mimeType: mime } : undefined); const chunks: Blob[] = [];
  (rec as any).cancel = false;
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.onstop = () => { if (V.rec === rec) V.rec = null; if ((rec as any).cancel || !V.on) return; vHeard(new Blob(chunks, { type: rec.mimeType || 'audio/webm' })); };
  rec.start(); V.rec = rec; const t = performance.now(); V.start = t; V.last = t; V.lastVoice = t; V.voiced = 0;
}
function vStopRec(cancel: boolean) { if (V.rec && V.rec.state !== 'inactive') { (V.rec as any).cancel = cancel; V.rec.stop(); } }
const vbuf = new Float32Array(1024);
function vLoop() {
  if (!V.on) return; V.raf = requestAnimationFrame(vLoop); if (!V.an) return;
  V.an.getFloatTimeDomainData(vbuf); let sum = 0; for (let i = 0; i < vbuf.length; i++) sum += vbuf[i] * vbuf[i];
  const rms = Math.sqrt(sum / vbuf.length), t = performance.now();
  $('#mic').style.setProperty('--lv', String(V.state === 'listen' ? Math.min(1, rms * 14) : 0));
  if (V.state !== 'listen' || !V.rec) return;
  const dt = t - V.last; V.last = t; const thr = Math.max(0.015, V.noise * 3.5);
  if (rms > thr) { V.voiced += dt; V.lastVoice = t; } else V.noise = V.noise * 0.98 + rms * 0.02;
  const some = V.voiced > 250;
  if (some && t - V.lastVoice > 1300) vStopRec(false);           // parou de falar: manda
  else if (!some && t - V.start > 15000) { vStopRec(true); setTimeout(listen, 30); } // silêncio longo: recomeça sem mandar
  else if (t - V.start > 60000) vStopRec(false);
}
async function vHeard(blob: Blob) {
  if (blob.size < 1500) { listen(); return; }
  vSet('stt');
  let text = '';
  try { text = String(await api.voiceStt(await blob.arrayBuffer(), blob.type)).trim(); }
  catch (e: any) { toast('Não entendi o áudio: ' + String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
  if (!V.on) return;
  if (!text || text.replace(/[\s.,!?…]/g, '').length < 2) { listen(); return; }
  if (/^(desliga(r)? (a )?voz|para de ouvir|tchau)\b/i.test(text)) { voiceOff(); toast('Voz desligada'); return; }
  if (running && /^(para|pare|parar|cancela|chega)\b/i.test(text)) { stopClaude(); listen(); return; }
  const q = $('#q') as HTMLTextAreaElement; q.value = (q.value.trim() ? q.value.trim() + ' ' : '') + text; autosize();
  V.waiting = true; vSet('wait'); send();
}
function speakable(t: string) {
  return t.replace(/```[\s\S]*?```/g, ' ').replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/https?:\/\/\S+/g, 'o link')
    .replace(/(?:~|\/Users)\/\S+/g, 'o arquivo').replace(/^\s*[-*#>]+\s*/gm, '').replace(/[*_#|]/g, '').replace(/\n{2,}/g, '\n').trim();
}
async function speak(text: string) {
  let t = speakable(text); if (!t) { listen(); return; }
  if (t.length > 600) { const cut = t.slice(0, 600); t = cut.slice(0, Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('\n'), 200) + 1); }
  vSet('speak');
  try {
    const wav = await api.voiceTts(t);
    if (!V.on || V.state !== 'speak') return;
    if (wav) {
      const url = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' })); const a = new Audio(url); V.audio = a;
      a.onended = () => { URL.revokeObjectURL(url); if (V.audio === a) { V.audio = null; if (V.on && V.state === 'speak') listen(); } };
      await a.play(); return;
    }
    await api.voiceSay(t);
  } catch { /* sem voz */ }
  if (V.on && V.state === 'speak') listen();
}
function hush() { if (V.audio) { V.audio.pause(); V.audio = null; } api.voiceHush(); }
function voiceAfter(m: Extract<Msg, { role: 'assistant' }>) {
  if (!V.on || !V.waiting) return; V.waiting = false;
  const txt = m.err ? 'Deu um erro: ' + m.err.split('\n')[0] : m.parts.filter((p) => p.k === 'text').map((p: any) => p.t).join('\n').trim();
  const lastPara = txt.split(/\n{2,}/).filter((x) => x.trim()).slice(-3).join('\n\n');
  speak(lastPara || 'Pronto.');
}
$('#mic').onclick = () => { if (!V.on) voiceOn(); else if (V.state === 'speak') { hush(); listen(); } else voiceOff(); };
function newChat() { fila = []; renderFila(); if (running) stopClaude(); S.chat = []; api.claudeReset(); saveChat(); renderChat(); $('#cst').textContent = ''; $('#q').focus(); }
$('#newc').onclick = newChat;
$('#send').onclick = send;
const autosize = () => { const q = $('#q') as HTMLTextAreaElement; q.style.height = 'auto'; q.style.height = Math.min(200, q.scrollHeight) + 'px'; updSend(); };
$('#q').addEventListener('input', autosize);
$('#q').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
$('#ctxb').onclick = () => { UI.ctx = !UI.ctx; applyUI(); };
$('#model').onchange = (e) => { UI.model = (e.target as HTMLSelectElement).value; saveUI(); $('#cst').textContent = ''; };
$('#perm').onchange = (e) => { UI.perm = (e.target as HTMLSelectElement).value; saveUI(); if (UI.perm === 'all') toast('Liberar tudo: o Claude roda qualquer comando sem perguntar.'); };
$('#effort').onchange = (e) => { UI.effort = (e.target as HTMLSelectElement).value; saveUI(); };
$('#optThink').onchange = (e) => { UI.think = (e.target as HTMLInputElement).checked; saveUI(); };
$('#optConn').onchange = (e) => { UI.conn = (e.target as HTMLInputElement).checked; saveUI(); };
$('#optChrome').onchange = (e) => { UI.chrome = (e.target as HTMLInputElement).checked; saveUI(); };
$('#cset').onclick = () => { $('#settings').hidden = !$('#settings').hidden; };
document.addEventListener('click', (e) => { const s = $('#settings'); if (!s.hidden && !s.contains(e.target as Node) && !(e.target as HTMLElement).closest('#cset')) s.hidden = true; });
function focusChat() {
  if (!UI.chatOpen) { UI.chatOpen = true; applyUI(); }
  const q = $('#q') as HTMLTextAreaElement;
  const sel = ed && ed.hasTextFocus() && ed.getModel() ? ed.getModel().getValueInRange(ed.getSelection()) : '';
  if (sel.trim() && !q.value.includes(sel.slice(0, 40))) { q.value = (q.value ? q.value + '\n' : '') + `Sobre este trecho de ${S.active} (linha ${ed.getSelection().startLineNumber}):\n${sel.slice(0, 2000)}\n\n`; autosize(); }
  q.focus(); q.setSelectionRange(q.value.length, q.value.length);
}

// anexos: colar, arrastar ou escolher
function renderAtts() {
  $('#atts').innerHTML = atts.map((a, i) => `<div class="att">${a.thumb ? `<img src="${esc(a.thumb)}" alt="">` : icon(a.name)}<span>${esc(a.name)}</span><button data-rm="${i}" aria-label="Tirar ${esc(a.name)}">×</button></div>`).join('');
  updSend();
}
$('#atts').addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-rm]'); if (b) { atts.splice(Number(b.dataset.rm), 1); renderAtts(); } });
async function addFiles(list: FileList | File[]) {
  for (const f of [...list]) {
    let p = ''; try { p = api.pathOf(f); } catch { p = ''; }
    if (!p) p = await api.saveAttachment(f.name || 'colado.png', await f.arrayBuffer());
    atts.push({ name: f.name || base(p), path: p, thumb: f.type.startsWith('image/') ? URL.createObjectURL(f) : undefined });
  }
  renderAtts(); $('#q').focus();
}
$('#q').addEventListener('paste', (e) => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); addFiles(fs); } });
const comp = $('#comp');
['dragenter', 'dragover'].forEach((t) => $('#chat').addEventListener(t, (e) => { e.preventDefault(); comp.classList.add('drop'); }));
['dragleave', 'drop'].forEach((t) => $('#chat').addEventListener(t, () => comp.classList.remove('drop')));
$('#chat').addEventListener('drop', (e) => {
  e.preventDefault(); const dt = (e as DragEvent).dataTransfer;
  const inner = dt?.getData('text/vitral'); if (inner) { cite(keyOfMention(inner)); return; }
  if (dt?.files?.length) addFiles(dt.files);
});
$('#attb').onclick = async () => { const ps: string[] = await api.pickAttachments(); for (const p of ps) atts.push({ name: base(p), path: p, thumb: /\.(png|jpe?g|gif|webp)$/i.test(p) ? undefined : undefined }); renderAtts(); };
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => e.preventDefault());

// ---------------------------------------------------------------- início
(async () => {
  S.info = await api.info();
  $('#cinfo').textContent = S.info.claude ? 'Claude Code: ' + S.info.claude.replace(S.info.home, '~') : 'Claude Code não encontrado neste Mac.';
  setRun(false); applyUI(); renderChat(); renderLogs(); setSave('ok'); api.setAutosaveMenu(UI.autosave);
  api.ghStatus().then((r: any) => { ghInfo = r; renderGit(); });
  loadMonaco();
  if (UI.view === 'vault' && UI.side) loadVault();
  if (UI.view === 'prompts' && UI.side) loadPrompts(true);
  api.vaultList('jarvis').then((v: string[]) => { S.vfiles = v; }); api.vaultList('mem').then((v: string[]) => { S.mfiles = v; });
  if (S.info.last) await openProject(S.info.last); else showWelcome(true);
})();
