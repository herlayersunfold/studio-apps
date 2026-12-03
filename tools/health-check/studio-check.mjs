// Diamond Art Studio — nightly health check.
// Tests the laptop version (diamond-dander/) and the iPad/Fold version (ipad/) from this repo,
// in a real headless Chrome. The Production Line is a stand-in window, so nothing real is sent.
// Usage: node tools/health-check/studio-check.mjs <path-to-studio-apps> [--out results.json]
// Exit code 0 = all green, 1 = something failed.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';

const repo = path.resolve(process.argv[2] || '.');
const outIdx = process.argv.indexOf('--out');
const outFile = outIdx > 0 ? process.argv[outIdx + 1] : null;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'das-health-'));
const LAP = 'Diamond Art Studio (laptop)', PAD = 'Diamond Art Studio (iPad/Fold)';
const results = { checkedAt: new Date().toISOString(), apps: { [LAP]: { ok: true, checks: [] }, [PAD]: { ok: true, checks: [] } } };
function record(name, check, ok, detail = '') {
  const a = (results.apps[name] ||= { ok: true, checks: [] });
  a.checks.push({ check, ok, detail: String(detail).slice(0, 400) });
  if (!ok) a.ok = false;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${name}] ${check}${detail ? ' — ' + String(detail).slice(0, 200) : ''}`);
}
function finish() {
  results.ok = Object.values(results.apps).every((a) => a.ok);
  results.summary = Object.fromEntries(Object.entries(results.apps).map(([k, a]) => [k, `${a.checks.filter((c) => c.ok).length}/${a.checks.length} passed`]));
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
  console.log(results.ok ? 'ALL GREEN' : 'SOMETHING FAILED');
  process.exit(results.ok ? 0 : 1);
}
setTimeout(() => { record(LAP, 'Check finished in time', false, 'The check ran over 14 minutes and was stopped'); finish(); }, 14 * 60 * 1000).unref();

// ---------- Local web server for the repo ----------
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let f = path.join(repo, p);
  if (!f.startsWith(repo)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' });
  res.end(fs.readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;

let chromium;
for (const p of ['playwright', '/opt/npm-tools/node_modules/playwright/index.mjs']) { try { ({ chromium } = await import(p)); break; } catch {} }
if (!chromium) { record(LAP, 'Test browser available', false, 'Playwright is not installed'); finish(); }
const exe = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));
const browser = await chromium.launch(exe ? { executablePath: exe, args: ['--no-sandbox'] } : { args: ['--no-sandbox'] });

// Stand-in for Craft Bully's Studio Link window.
const FAKE_PL = `<!doctype html><html><body>stand-in Production Line<script>
window.got=[];addEventListener('message',e=>{const d=e.data||{};
if(d.type==='cbStudioPing')e.source.postMessage({type:'cbStudioReady'},'*');
if(d.type==='cbStudioStockRequest')e.source.postMessage({type:'cbStudioStock',id:d.id,ok:true,colors:[{code:'310',shape:'round',status:'low',eta:'On order'}]},'*');
if(d.type==='cbStudioExport'){window.got.push([d.kind,d.name]);e.source.postMessage({type:'cbStudioAck',id:d.id,ok:true},'*');}});</script></body></html>`;

// ---------- Test pictures (drawn here, so the check needs no outside files) ----------
const pics = [];
{
  const page = await browser.newPage();
  for (let k = 0; k < 3; k++) {
    const b64 = await page.evaluate((k) => {
      const c = document.createElement('canvas'); c.width = 900; c.height = 1200; const x = c.getContext('2d');
      const g = x.createLinearGradient(0, 0, 900, 1200); g.addColorStop(0, ['#1b2853', '#7b001b', '#044d33'][k]); g.addColorStop(1, ['#ffc840', '#ff8cae', '#c7e666'][k]);
      x.fillStyle = g; x.fillRect(0, 0, 900, 1200);
      for (let i = 0; i < 40; i++) { x.fillStyle = `hsl(${(i * 37 + k * 90) % 360},70%,${30 + (i % 5) * 10}%)`; x.beginPath(); x.arc((i * 173) % 900, (i * 251) % 1200, 40 + (i % 7) * 12, 0, 7); x.fill(); }
      return c.toDataURL('image/png').split(',')[1];
    }, k);
    const f = path.join(work, `Test Design ${k + 1}.png`); fs.writeFileSync(f, Buffer.from(b64, 'base64')); pics.push(f);
  }
  await page.close();
}

async function alive(page, ms = 8000) {
  return Promise.race([page.evaluate(() => 1).then(() => true).catch(() => false), new Promise((r) => setTimeout(() => r(false), ms))]);
}
async function step(name, page, check, fn, errs) {
  const before = errs.length;
  try {
    const detail = await Promise.race([fn(), new Promise((_, rej) => setTimeout(() => rej(new Error('took over 90 seconds')), 90000))]);
    if (!(await alive(page))) { record(name, check, false, 'PAGE FROZE'); return false; }
    const newErrs = errs.slice(before);
    if (newErrs.length) { record(name, check, false, 'Page error: ' + newErrs[0]); return false; }
    record(name, check, true, detail || ''); return true;
  } catch (e) { record(name, check, false, e.message); return false; }
}
async function newPage(viewport, touch) {
  const ctx = await browser.newContext({ viewport, hasTouch: !!touch, acceptDownloads: true });
  await ctx.route('https://craft-bully-inventory.craftbully.workers.dev/**', (r) => r.fulfill({ body: FAKE_PL, contentType: 'text/html' }));
  const page = await ctx.newPage(); const errs = []; const dls = [];
  page.on('pageerror', (e) => errs.push(String(e.message || e).slice(0, 200)));
  page.on('download', (d) => dls.push(d.suggestedFilename()));
  page.on('dialog', (d) => d.accept().catch(() => {}));
  return { ctx, page, errs, dls };
}
const wait = (page, ms) => page.waitForTimeout(ms);
const ev = (page, js) => page.evaluate(js);
async function expect(page, js, msg) { const v = await ev(page, js); if (!v) throw new Error(msg); return v; }

async function coreTests(N, url, viewport, touch) {
  const { ctx, page, errs, dls } = await newPage(viewport, touch);
  if (!(await step(N, page, 'opens', async () => { await page.goto(ORIGIN + url, { waitUntil: 'load' }); await wait(page, 2500); await expect(page, "typeof generate==='function'", 'the Studio did not start'); }, errs))) { await ctx.close(); return null; }
  if (!(await step(N, page, 'upload a photo', async () => { await page.setInputFiles('#fileInput', pics[0]); await wait(page, 2500); await expect(page, '!!sourceImage', 'the photo did not load'); }, errs))) { await ctx.close(); return null; }
  await step(N, page, 'Generate', async () => { await ev(page, 'generate()'); await wait(page, 5000); return await expect(page, "indices.length>0&&gridW+'x'+gridH", 'no pattern was made'); }, errs);
  await step(N, page, 'Color Legend', async () => expect(page, "document.querySelectorAll('#legendList .leg-item').length", 'the legend is empty'), errs);
  await step(N, page, 'export canvas PNG, shopping list and PDF', async () => {
    dls.length = 0;
    await ev(page, "document.getElementById('saveCanvasBtn').click()"); await wait(page, 2500);
    await ev(page, "document.getElementById('exportTxtBtn').click()"); await wait(page, 1500);
    await ev(page, "document.getElementById('exportPdfBtn').click()"); await wait(page, 7000);
    if (dls.length < 3) throw new Error('only these downloaded: ' + (dls.join(', ') || 'nothing'));
    return dls.join(', ');
  }, errs);
  await step(N, page, 'Artwork → DMC: suggest colors', async () => { await ev(page, "document.getElementById('awAnalyzeBtn').click()"); await wait(page, 800); return (await expect(page, 'awState&&awState.codes.length', 'no colors were suggested')) + ' colors'; }, errs);
  await step(N, page, 'Artwork → DMC: generate from these colors', async () => {
    await ev(page, "document.getElementById('awGenBtn').click()"); await wait(page, 5000);
    await expect(page, "indices.length>0&&[...new Set(dmcMatches.map(d=>String(d.code)))].every(c=>restrictedCodes.has(c))", 'the pattern used colors that were not suggested');
    await ev(page, 'bqApplyRestrict(false,[])');
  }, errs);
  await step(N, page, 'Magic Generate', async () => {
    await ev(page, "(document.getElementById('magicGenerateBtn')||{click(){magicGenerate()}}).click()"); await wait(page, 10000);
    await expect(page, 'indices.length>0', 'no pattern after Magic Generate');
  }, errs);
  await step(N, page, 'save a project and open it again', async () => {
    await ev(page, "projectNameInput.value='Nightly Check';document.getElementById('saveLibraryBtn').click()"); await wait(page, 1500);
    const n = await ev(page, 'indices.length');
    await page.reload({ waitUntil: 'load' }); await wait(page, 3000);
    await ev(page, "[...document.querySelectorAll('.lib-item')].find(r=>r.querySelector('.lib-name').textContent.startsWith('Nightly Check')).querySelector('.lib-load').click()"); await wait(page, 3500);
    if ((await ev(page, 'indices.length')) !== n) throw new Error('the saved project did not come back the same');
  }, errs);
  await step(N, page, 'Production Line link and stock check', async () => {
    const [pl] = await Promise.all([ctx.waitForEvent('page'), ev(page, "document.getElementById('plLinkBtn').click()")]);
    await pl.waitForLoadState(); await wait(page, 2500);
    await expect(page, 'plLinked()', 'did not link');
    await expect(page, "plStock&&plStock.items.length===1", 'no stock answer');
    page._pl = pl;
  }, errs);
  await step(N, page, 'Health Check button', async () => {
    await ev(page, "document.getElementById('hcRunBtn').click()"); await wait(page, 2500);
    return await expect(page, "document.getElementById('hcReport').innerText.length>20&&document.getElementById('hcReport').innerText.split('\\n')[0]", 'no report');
  }, errs);
  return { ctx, page, errs };
}

async function batchTests(N, s) {
  const { page, errs } = s;
  if (!(await step(N, page, 'Batch: upload 3 designs for a customer', async () => {
    await page.setInputFiles('#bqFiles', pics); await page.fill('#bqCustomer', 'NIGHTLY Customer');
    await ev(page, "document.querySelectorAll('.bq-srow .bq-dname').forEach((e,i)=>{e.value='NIGHTLY Customer Design '+(i+1);e.dispatchEvent(new Event('input'))})");
    await ev(page, "document.getElementById('bqStart').click()"); await wait(page, 7000);
    await expect(page, "bqCustomerRecords('NIGHTLY Customer').then(r=>r.length===3)", 'the 3 designs were not saved');
  }, errs))) return;
  await step(N, page, 'Batch: first design opens with suggested colors', async () => expect(page, '!!currentBatch&&!!awState&&awState.approval', 'no suggestions waiting for approval'), errs);
  await step(N, page, 'Batch: approve colors & generate', async () => { await ev(page, "document.getElementById('awGenBtn').click()"); await wait(page, 5000); await expect(page, 'indices.length>0&&restrictPaletteEnabled', 'not generated with the approved colors'); }, errs);
  await step(N, page, 'Batch: Ready for Proof opens the next design', async () => { await ev(page, "document.getElementById('bqReadyBtn').click()"); await wait(page, 5000); await expect(page, "currentBatch&&currentBatch.status==='todo'", 'the next design did not open'); }, errs);
  await step(N, page, 'Batch: Tidy names', async () => { await ev(page, "void bqTidyNames('NIGHTLY Customer')"); await wait(page, 3000); await expect(page, "bqCustomerRecords('NIGHTLY Customer').then(r=>r.every(x=>!x.data.batch.design.startsWith('NIGHTLY')))", 'names not tidied'); }, errs);
  await step(N, page, 'Batch: re-uploading a design does not duplicate it', async () => {
    await page.setInputFiles('#bqFiles', [pics[0]]); await page.fill('#bqCustomer', 'NIGHTLY Customer');
    await ev(page, "document.querySelector('.bq-srow .bq-dname').value='Design 1';document.querySelector('.bq-srow .bq-dname').dispatchEvent(new Event('input'))");
    await ev(page, "document.getElementById('bqStart').click()"); await wait(page, 3500);
    await expect(page, "bqCustomerRecords('NIGHTLY Customer').then(r=>r.length===3)", 'a duplicate was made');
  }, errs);
  await step(N, page, 'Batch: Approved – Final sends photo, shopping list, PDF and canvas PNG', async () => {
    const id = await ev(page, "bqCustomerRecords('NIGHTLY Customer').then(r=>(r.find(x=>x.status==='proof')||{}).id)");
    if (!id) throw new Error('no design at Proof');
    await ev(page, `void bqApprove(${JSON.stringify(id)})`); await wait(page, 700);
    await ev(page, "document.querySelector('#bqModal .bq-choice[data-d=\"order\"]').click();document.getElementById('bqOrderIn').value='9999';document.querySelector('#bqModal .bq-ok').click()");
    await wait(page, 18000);
    const got = page._pl ? await page._pl.evaluate("window.got.filter(g=>/9999/.test(g[1])).map(g=>g[0]).join(',')") : '';
    if (!/image.*list.*image.*pdf/.test(got)) throw new Error('the Production Line received: ' + (got || 'nothing'));
    return got;
  }, errs);
  await step(N, page, 'Batch: all colors for the customer', async () => { await ev(page, "void bqShowCustomerColors('NIGHTLY Customer')"); await wait(page, 600); await expect(page, "!!document.getElementById('bqModal')", 'no list'); await ev(page, "document.getElementById('bqModal').remove()"); }, errs);
  await step(N, page, 'Batch: Download all proofs finishes', async () => { await ev(page, "void bqDownloadProofs('NIGHTLY Customer')"); await wait(page, 8000); await expect(page, '!bqBusyFlag', 'stuck on busy'); }, errs);
  await step(N, page, 'Batch: rename customer', async () => { await ev(page, "window.prompt=()=> 'NIGHTLY Renamed'"); await ev(page, "void bqRenameCustomer('NIGHTLY Customer')"); await wait(page, 3500); await expect(page, "bqCustomerRecords('NIGHTLY Renamed').then(r=>r.length===3)", 'not renamed'); }, errs);
  await step(N, page, 'Batch: queue is still there after reload', async () => { await page.reload({ waitUntil: 'load' }); await wait(page, 3500); await expect(page, "bqCustomers().then(c=>c.includes('NIGHTLY Renamed'))", 'the queue was lost'); }, errs);
}

try {
  const lap = await coreTests(LAP, '/diamond-dander/', { width: 1500, height: 1000 }, false);
  if (lap) { await batchTests(LAP, lap); await lap.ctx.close(); }
  const pad = await coreTests(PAD, '/ipad/', { width: 1180, height: 820 }, true);
  if (pad) await pad.ctx.close();
  const fold = await newPage({ width: 720, height: 900 }, true);
  await step(PAD, fold.page, 'opens on a Fold-size screen', async () => { await fold.page.goto(ORIGIN + '/ipad/', { waitUntil: 'load' }); await wait(fold.page, 2500); await expect(fold.page, "typeof generate==='function'", 'did not start'); }, fold.errs);
  await fold.ctx.close();
} catch (e) { record(LAP, 'Check ran to the end', false, e.message); }
await browser.close().catch(() => {});
server.close();
finish();
