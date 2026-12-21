// Ponte de aprovação (servidor MCP por stdio): o Claude Code pergunta aqui antes de usar
// uma ferramenta que não está liberada, e o Vitral mostra um cartão Aprovar/Negar.
import * as http from 'http';

const PORT = Number(process.env.VITRAL_PORT || 0);
const TOKEN = process.env.VITRAL_TOKEN || '';

const out = (msg: unknown) => process.stdout.write(JSON.stringify(msg) + '\n');

function ask(params: any): Promise<any> {
  return new Promise((ok) => {
    const body = JSON.stringify(params || {});
    const req = http.request({ host: '127.0.0.1', port: PORT, path: '/aprovar', method: 'POST', headers: { 'Content-Type': 'application/json', 'x-vitral': TOKEN, 'Content-Length': Buffer.byteLength(body) } }, (res) => {
      let t = '';
      res.on('data', (c) => (t += c));
      res.on('end', () => { try { ok(JSON.parse(t)); } catch { ok({ behavior: 'deny', message: 'O Vitral não respondeu.' }); } });
    });
    req.on('error', () => ok({ behavior: 'deny', message: 'O Vitral está fechado.' }));
    req.end(body);
  });
}

async function onMessage(m: any) {
  const { id, method, params } = m;
  if (method === 'initialize') return out({ jsonrpc: '2.0', id, result: { protocolVersion: params?.protocolVersion || '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'vitral', version: '1.0.0' } } });
  if (method === 'tools/list') return out({ jsonrpc: '2.0', id, result: { tools: [{ name: 'aprovar', description: 'Pede ao usuário do Vitral permissão para usar uma ferramenta.', inputSchema: { type: 'object', properties: { tool_name: { type: 'string' }, input: { type: 'object' }, tool_use_id: { type: 'string' } }, required: ['tool_name', 'input'] } }] } });
  if (method === 'tools/call') {
    const decision = await ask(params?.arguments);
    return out({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(decision) }] } });
  }
  if (method === 'ping') return out({ jsonrpc: '2.0', id, result: {} });
  if (id !== undefined) out({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Método desconhecido: ' + method } });
}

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
process.stdin.on('end', () => process.exit(0));
