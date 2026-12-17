// Tingyuyuan offline render driver (run on a GPU machine: Colab T4 / ModelScope AMD).
// Usage: node render.mjs <htmlPath> <outDir> [chunkSec] [sub] [res]
// Renders target=all in chunks, skips chunks already on disk (resume-safe).
import { spawn } from 'node:child_process';
import { writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const [htmlPath, outDir, chunkSecS = '30', subS = '8', res = '1080p'] = process.argv.slice(2);
const chunkSec = +chunkSecS, sub = +subS;
mkdirSync(outDir, { recursive: true });
const CHROME = process.env.CHROME_BIN || 'google-chrome';
const port = 9400 + Math.floor(Math.random() * 300);
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);

const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
  '--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist',
  '--enable-gpu-rasterization', '--enable-zero-copy',
  `--remote-debugging-port=${port}`, '--window-size=1280,720',
  '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required',
  '--user-data-dir=/tmp/tyy-chrome-profile', 'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] });
chrome.stderr.on('data', d => { const s = String(d); if (/GPU|gpu|error/i.test(s)) log('chrome:', s.slice(0, 200)); });

async function getWs() {
  for (let i = 0; i < 90; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find(t => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await new Promise(r => setTimeout(r, 1000));
  }
  throw new Error('no CDP page');
}
const ws = new WebSocket(await getWs());
await new Promise((res2, rej) => { ws.onopen = res2; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  else if (m.method === 'Runtime.consoleAPICalled') {
    const txt = (m.params.args || []).map(a => a.value ?? a.description ?? '').join(' ');
    if (txt) log('console:', txt.slice(0, 250));
  } else if (m.method === 'Runtime.exceptionThrown') {
    log('EXCEPTION:', JSON.stringify(m.params.exceptionDetails?.exception?.description || '').slice(0, 300));
  }
};
const send = (method, params = {}) => new Promise(res2 => {
  const i = ++id; pending.set(i, res2);
  ws.send(JSON.stringify({ id: i, method, params }));
});
async function evaluate(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
  return r.result?.result?.value;
}
await send('Page.enable'); await send('Runtime.enable');
const url = 'file://' + htmlPath + '?tour=0';
log('navigate', url);
await send('Page.navigate', { url });

// wait for garden generation
let ready = false, last = '';
const deadline = Date.now() + 25 * 60 * 1000;
while (Date.now() < deadline) {
  await new Promise(r => setTimeout(r, 5000));
  try {
    const st = await evaluate(`JSON.stringify({cine:!!window.__ctx?.cinecam,video:!!window.__ctx?.video,loading:!!document.getElementById('loading'),txt:document.getElementById('loading')?.innerText?.replace(/\\n/g,' | ').slice(0,140),err:document.getElementById('err')?.innerText?.slice(0,200)})`);
    if (st !== last) { log('state', st); last = st; }
    const o = JSON.parse(st);
    if (o.cine && o.video && !o.loading) { ready = true; break; }
    if (o.err) throw new Error('page err: ' + o.err);
  } catch (e) { if (String(e).includes('page err')) throw e; }
}
if (!ready) throw new Error('garden generation timeout');
log('READY');

const gpu = await evaluate(`(()=>{const c=document.createElement('canvas');const gl=c.getContext('webgl2');const e=gl.getExtension('WEBGL_debug_renderer_info');return e?gl.getParameter(e.UNMASKED_RENDERER_WEBGL):'unknown'})()`);
log('WebGL renderer:', gpu);
if (/swiftshader|llvmpipe|software/i.test(gpu)) log('WARNING: software rendering, will be very slow');

const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(join(outDir, 'ready.png'), Buffer.from(shot.result.data, 'base64'));
log('ready.png saved');

const probe = await evaluate(`window.__ctx.video.probe('${res}',24,true).then(p=>JSON.stringify(p))`);
log('probe', probe);
const total = await evaluate(`window.__ctx.cinecam.sequence.duration`);
log('sequence duration (s):', total);

async function renderChunk(from, to, file) {
  log(`render ${from}s -> ${to}s -> ${file}`);
  const started = await evaluate(`(()=>{window.__renderState='running';window.__renderErr=null;
    window.__ctx.video.render({target:'all',from:${from},to:${to},res:'${res}',fps:24,preset:'rt',sub:${sub},letterbox:true,handheld:true,fade:false,format:'mp4',audio:true})
    .then(r=>{window.__renderResult=r;window.__renderState='done'})
    .catch(e=>{window.__renderErr=String(e&&e.message||e);window.__renderState='error'});
    return 'started'})()`);
  log(started);
  let lastP = '';
  while (true) {
    await new Promise(r => setTimeout(r, 10000));
    const st = await evaluate(`JSON.stringify({s:window.__renderState,e:window.__renderErr,p:window.__ctx.video.progress})`);
    if (st !== lastP) { log('progress', st.slice(0, 300)); lastP = st; }
    const o = JSON.parse(st);
    if (o.s === 'done') break;
    if (o.s === 'error') throw new Error('render error: ' + o.e);
  }
  const meta = await evaluate(`JSON.stringify({name:window.__renderResult.name,bytes:window.__renderResult.blob.size,frames:window.__renderResult.frames,duration:window.__renderResult.duration,width:window.__renderResult.width,height:window.__renderResult.height,codec:window.__renderResult.codec,audio:!!window.__renderResult.audio})`);
  log('result', meta);
  // pull blob in 4MB base64 slices
  const size = JSON.parse(meta).bytes;
  const chunks = [];
  for (let off = 0; off < size; off += 4 * 1024 * 1024) {
    const b64 = await evaluate(`window.__renderResult.blob.slice(${off},${Math.min(size, off + 4 * 1024 * 1024)}).arrayBuffer().then(b=>{let s='';const u=new Uint8Array(b);for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode.apply(null,u.subarray(i,i+32768));return btoa(s)})`);
    chunks.push(Buffer.from(b64, 'base64'));
    log(`downloaded ${Math.min(size, off + 4 * 1024 * 1024)}/${size}`);
  }
  writeFileSync(file, Buffer.concat(chunks));
  log('saved', file, statSync(file).size);
}

for (let from = 0, i = 0; from < total; from += chunkSec, i++) {
  const to = Math.min(total, from + chunkSec);
  const file = join(outDir, `chunk-${String(i).padStart(2, '0')}-${from}-${to}.mp4`);
  if (existsSync(file) && statSync(file).size > 100000) { log('skip existing', file); continue; }
  await renderChunk(from, to, file);
}
log('ALL DONE');
ws.close(); chrome.kill('SIGKILL');
