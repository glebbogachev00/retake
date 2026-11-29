/** Local sample-data integration check. No AI model or TTS calls.
 * Run --protocol-only where this host cannot launch Chromium.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const require = createRequire(import.meta.url);
const protocolOnly = process.argv.includes('--protocol-only');
const root = process.env.RETAKE_SMOKE_ROOT || fs.mkdtempSync(path.join(os.tmpdir(), 'retake-plugin-smoke-'));
fs.mkdirSync(root, { recursive: true });
const plugin = fileURLToPath(new URL('../plugins/retake/server.mjs', import.meta.url));
const out = path.join(root, 'outputs/plugin-smoke');
const takeFile = path.join(out, 'take.json');
const sha256 = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
let fixtureVersion = 1;
const server = http.createServer((_req, res) => {
  const button = fixtureVersion === 1 ? 'find' : 'find-v2';
  const label = fixtureVersion === 1 ? 'Find item' : 'Search items';
  res.setHeader('content-type', 'text/html');
  res.end(`<!doctype html><meta charset="utf-8"><title>Retake plugin test fixture</title><style>body{font:26px system-ui;background:#f4f2ed;color:#153f36;margin:100px}main{max-width:800px}input,button{font:inherit;padding:16px;border-radius:10px;border:1px solid #153f36}button{background:#153f36;color:white}#result{padding:28px;background:white;border-radius:12px;margin-top:24px}small{font-size:18px;color:#666}</style><main><small>LOCAL TEST FIXTURE / SAMPLE DATA / VERSION ${fixtureVersion}</small><h1>Find a sample item</h1><label for="search">Search</label><br><input id="search" name="search" placeholder="Item name"><button id="${button}">${label}</button><div id="result" hidden></div></main><script>document.querySelector('#${button}').onclick=()=>{const el=document.querySelector('#result');el.textContent='Found sample item: '+document.querySelector('#search').value;el.hidden=false}</script>`);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}`;
const env = Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'OPENSSL_CONF', 'npm_config_cache', 'NPM_CONFIG_CACHE', 'PLAYWRIGHT_BROWSERS_PATH', 'FFMPEG_BIN'].filter(k => process.env[k]).map(k => [k, process.env[k]]));
const transport = new StdioClientTransport({ command: process.execPath, args: [plugin], cwd: root, env: { ...env, RETAKE_ROOT: root }, stderr: 'inherit' });
const client = new Client({ name: 'retake-plugin-smoke', version: '0.1.0' });
const report = {
  root, url, testedAt: new Date().toISOString(),
  runner: { platform: process.platform, arch: process.arch, node: process.version },
  checks: [], publishedBackend: JSON.parse(fs.readFileSync(new URL('../plugins/retake/backend.json', import.meta.url))),
};
const text = result => result.content?.filter(x => x.type === 'text').map(x => x.text).join('\n') || '';
async function call(name, args) {
  const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 600000 });
  const summary = text(result);
  console.log(`${name}: ${summary}`);
  assert.notEqual(result.isError, true, `${name}: ${summary}`);
  report.checks.push({ tool: name, text: summary });
  return result;
}
async function write(manifest) {
  const result = await call('write_manifest', { name: manifest.name, yaml: JSON.stringify(manifest, null, 2) });
  assert.match(text(result), /^written: demos\/plugin-smoke\.yaml/);
}
async function frame(file) {
  const result = await call('look', { name: 'plugin-smoke', scene: 'Result' });
  const image = result.content.find(c => c.type === 'image');
  assert.ok(image, 'look must return an actual scene image');
  fs.writeFileSync(path.join(root, file), Buffer.from(image.data, 'base64'));
}
function inspectMp4(file) {
  let ffmpeg = process.env.FFMPEG_BIN;
  if (!ffmpeg) {
    try { const bundled = require('ffmpeg-static'); if (fs.existsSync(bundled)) ffmpeg = bundled; } catch { /* try PATH */ }
  }
  const probe = spawnSync(ffmpeg || 'ffmpeg', ['-hide_banner', '-i', file], { encoding: 'utf8' });
  if (probe.error) throw probe.error;
  const details = String(probe.stderr);
  assert.match(details, /Video:/, 'final MP4 must contain video');
  assert.match(details, /1920x1080/, 'post-landscape must have its expected dimensions');
  assert.doesNotMatch(details, /Audio:/, 'the delivered walkthrough must contain no audio stream');
  return { width: 1920, height: 1080, audioStream: false, bytes: fs.statSync(file).size, sha256: sha256(file) };
}
async function recordPreview() {
  assert.match(text(await call('dry', { name: 'plugin-smoke' })), /^ok: all \d+ steps resolve/);
  assert.match(text(await call('run', { name: 'plugin-smoke', preview: true, fresh: true })), /check: pass/);
  const take = JSON.parse(fs.readFileSync(takeFile, 'utf8'));
  assert.equal(take.ok, true, 'the browser take must pass, not merely produce a file');
  assert.ok(take.timeline.every(step => step.ok !== false));
  return { take, rawHash: sha256(take.video) };
}
async function finalRender() {
  assert.match(text(await call('render', { name: 'plugin-smoke', preset: 'post-landscape', no_master: true })), /check: pass/);
  assert.match(text(await call('receipts', { name: 'plugin-smoke' })), /final post-landscape/);
  const preview = JSON.parse(fs.readFileSync(path.join(out, 'preview.json'), 'utf8'));
  assert.equal(preview.captureCount, 1);
  assert.equal(preview.finalPreset, 'post-landscape');
  return inspectMp4(path.join(out, 'demo.mp4'));
}
try {
  await client.connect(transport, { timeout: 600000 });
  const listed = await client.listTools();
  assert.equal(listed.tools.length, 9);
  report.checks.push({ check: 'nine tools advertised', names: listed.tools.map(t => t.name) });
  const blocked = await client.callTool({ name: 'draft', arguments: {} });
  assert.equal(blocked.isError, true);
  report.checks.push({ check: 'model drafting blocked', text: text(blocked) });
  await call('list_demos', {});
  const manifest = {
    name: 'plugin-smoke', title: 'Local plugin test fixture', url,
    mode: 'demo', voiceover: false, captions: true, camera: 'static',
    steps: [
      { action: 'scene', label: 'Search', caption: 'Search sample data' },
      { action: 'fill', selector: '#search', text: 'Example' },
      { action: 'click', selector: '#find', proof: { selector: '#result', state: 'text', value: 'Found sample item: Example', change: true } },
      { action: 'waitFor', selector: '#result' },
      { action: 'scene', label: 'Result', caption: 'The sample result appears' },
      { action: 'wait', ms: 4000 },
    ],
    outputs: { mp4: true, stills: true, thumbnail: true },
  };
  const invalid = await client.callTool({ name: 'write_manifest', arguments: { name: 'plugin-smoke', yaml: JSON.stringify({ ...manifest, voiceover: true }) } });
  assert.equal(invalid.isError, true);
  report.checks.push({ check: 'narration rejected', text: text(invalid) });
  await write(manifest);
  assert.deepEqual(JSON.parse(text(await call('read_manifest', { name: 'plugin-smoke' }))), manifest);
  if (!protocolOnly) {
    assert.match(text(await call('scout', { url })), /find/);
    const first = await recordPreview();
    manifest.steps[4].caption = 'The matching sample item appears';
    await write(manifest);
    const firstVideo = await finalRender();
    assert.equal(sha256(first.take.video), first.rawHash, 'caption editing must not recapture the raw video');
    await frame('result-before-ui-change.jpg');
    fs.copyFileSync(path.join(out, 'demo.mp4'), path.join(root, 'first-final.mp4'));
    report.checks.push({ check: 'caption edit reuses the original capture', rawSha256: first.rawHash, finalVideo: firstVideo });

    fixtureVersion = 2;
    assert.match(text(await call('scout', { url })), /find-v2/);
    manifest.steps[2].selector = '#find-v2';
    await write(manifest);
    const second = await recordPreview();
    assert.notEqual(second.rawHash, first.rawHash, 'a changed browser flow must produce a new take');
    const secondVideo = await finalRender();
    await frame('result.jpg');
    report.checks.push({ check: 'saved walkthrough reruns after the UI changes', changedSelector: '#find-v2', rawSha256: second.rawHash, finalVideo: secondVideo });
    report.status = 'browser recording, caption-only rerender, silent MP4 and UI-change rerun passed';
  } else report.status = 'protocol and manifest checks passed; browser recording not run';
  fs.writeFileSync(path.join(root, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`SMOKE: ${report.status}. Report: ${path.join(root, 'report.json')}`);
} catch (error) {
  report.status = 'failed or blocked';
  report.error = String(error.message);
  fs.writeFileSync(path.join(root, 'report.json'), JSON.stringify(report, null, 2));
  throw error;
} finally {
  await client.close().catch(() => {});
  server.close();
}
