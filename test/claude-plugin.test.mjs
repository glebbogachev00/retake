import test from 'node:test';
import YAML from 'yaml';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { bridge, backendEnv, backendLaunch, recordingWorkspace, TOOLS, demoName, parseJson, silentManifest, validateCall, filterTools } from '../plugins/retake/server.mjs';
const plugin = new URL('../plugins/retake/', import.meta.url);
const fixture = () => ({ name: 'sample-demo', url: 'http://127.0.0.1:3000', mode: 'demo', voiceover: false, steps: [{ action: 'scene', label: 'Result', caption: 'Sample data' }, { action: 'click', selector: '#demo' }, { action: 'wait', ms: 1000 }], outputs: { mp4: true, stills: true, thumbnail: true } });
const workspace = () => fs.mkdtempSync(path.join(os.tmpdir(), 'retake-plugin-test-'));

test('package metadata and exact release pin are well-formed', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('.claude-plugin/plugin.json', plugin)));
  assert.equal(manifest.name, 'retake'); assert.equal(manifest.license, 'MIT');
  const server = JSON.parse(fs.readFileSync(new URL('.mcp.json', plugin))).retake;
  assert.equal(server.command, 'node'); assert.deepEqual(server.args, ['${CLAUDE_PLUGIN_ROOT}/server.mjs']);
  const backend = JSON.parse(fs.readFileSync(new URL('backend.json', plugin)));
  assert.equal(backend.command, 'npx'); assert.match(backend.args[1], /^retake-demos@\d+\.\d+\.\d+$/);
  assert.deepEqual(backend.args.filter(a => a !== backend.args[1]), ['--yes', 'mcp']);
});
test('all plugin files fit directory size and symlink rules', () => {
  const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]);
  const files = walk(fileURLToPath(plugin)); assert.ok(files.length <= 512);
  for (const file of files) { assert.equal(fs.lstatSync(file).isSymbolicLink(), false); assert.ok(fs.statSync(file).size < (file.endsWith('.png') ? 5 * 1024 * 1024 : 256 * 1024)); }
  for (const file of ['README.md', 'PRIVACY.md', 'LICENSE', 'skills/demo/SKILL.md']) assert.ok(fs.existsSync(new URL(file, plugin)));
});
import { fileURLToPath } from 'node:url';
test('silent browser manifest and harmless URL accepted', () => {
  assert.equal(silentManifest(fixture(), 'sample-demo').name, 'sample-demo');
  const root = workspace(); try { validateCall('scout', { url: 'https://example.com' }, root); validateCall('write_manifest', { name: 'sample-demo', yaml: JSON.stringify(fixture()) }, root); } finally { fs.rmSync(root, { recursive: true }); }
});
test('names, URLs and prototype-pollution keys rejected', () => {
  for (const name of ['../demo', 'demo/one', '', 'UPPER', '..', 'demo--one']) assert.throws(() => demoName(name));
  for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'https://name:secret@example.com']) assert.throws(() => silentManifest({ ...fixture(), url }, 'sample-demo'));
  for (const key of ['__proto__', 'constructor', 'prototype']) assert.throws(() => parseJson(`{"${key}":{}}`));
});
test('narration, native apps, model workflows, music and seeds rejected', () => {
  for (const value of [true, {}, { voice: 'en-US-JennyNeural' }, 'false', 1]) assert.throws(() => silentManifest({ ...fixture(), voiceover: value }, 'sample-demo'));
  for (const [key, value] of Object.entries({ app: 'TextEdit', music: 'song.mp3', seed: [], stub: [], auth: {}, card: {}, launch: 'fresh' })) assert.throws(() => silentManifest({ ...fixture(), [key]: value }, 'sample-demo'));
  assert.throws(() => silentManifest({ ...fixture(), mode: 'launch' }, 'sample-demo'));
  for (const tool of ['draft', 'ideas', 'edit', 'verify', 'sense', 'sweep', 'start_app', 'login', 'secrets', 'watch', 'share', 'done']) assert.throws(() => validateCall(tool, {}, '/tmp'));
});
test('scripts, secret input, upload/download and unsafe outputs rejected', () => {
  for (const action of ['evaluate', 'upload', 'download', 'stub', 'command']) assert.throws(() => silentManifest({ ...fixture(), steps: [{ action, script: 'anything' }] }, 'sample-demo'));
  assert.throws(() => silentManifest({ ...fixture(), setup: [{ action: 'fill', selector: '#password', text: 'secret', secret: true }] }, 'sample-demo'));
  for (const outputs of [{ cover: {} }, { mp4: '/tmp/file.mp4' }, []]) assert.throws(() => silentManifest({ ...fixture(), outputs }, 'sample-demo'));
});
test('execution rechecks disk, so external narration edits cannot run', () => {
  const root = workspace(); fs.mkdirSync(path.join(root, 'demos'));
  const file = path.join(root, 'demos/sample-demo.yaml');
  try {
    for (const tool of ['dry', 'run', 'render']) {
      fs.writeFileSync(file, JSON.stringify(fixture())); validateCall(tool, { name: 'sample-demo' }, root);
      fs.writeFileSync(file, JSON.stringify({ ...fixture(), voiceover: true })); assert.throws(() => validateCall(tool, { name: 'sample-demo' }, root));
      fs.writeFileSync(file, 'name: sample-demo\nvoiceover: true\n'); assert.throws(() => validateCall(tool, { name: 'sample-demo' }, root));
    }
    fs.rmSync(file); fs.symlinkSync('/dev/null', file); assert.throws(() => validateCall('run', { name: 'sample-demo' }, root));
  } finally { fs.rmSync(root, { recursive: true }); }
});
test('tools/list advertises only nine approved tools and annotations', () => {
  const result = filterTools({ tools: [...TOOLS, 'draft', 'verify', 'login'].map(name => ({ name, description: 'upstream', inputSchema: { type: 'object' } })) });
  assert.equal(result.tools.length, 9); assert.deepEqual(result.tools.map(t => t.name), [...TOOLS]);
  for (const tool of result.tools) { assert.equal(typeof tool.annotations.title, 'string'); assert.equal(typeof tool.annotations.readOnlyHint, 'boolean'); }
  assert.equal(result.tools.find(t => t.name === 'write_manifest').annotations.destructiveHint, true);
});
test('stdio bridge forwards handshake, filters list and never forwards blocked calls', async () => {
  const root = workspace(); const child = new EventEmitter(); child.stdout = new PassThrough(); child.stdin = new PassThrough();
  const input = new PassThrough(), output = new PassThrough(); let sent = '', received = '';
  child.stdin.on('data', chunk => sent += chunk); output.on('data', chunk => received += chunk);
  const streams = bridge(child, input, output, root);
  try {
    input.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) + '\n');
    input.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) + '\n');
    input.write(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'draft', arguments: {} } }) + '\n');
    input.write(JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'resources/read', params: { uri: 'file:///private' } }) + '\n');
    child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2024-11-05' } }) + '\n');
    child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 2, result: { tools: [{ name: 'scout' }, { name: 'draft' }] } }) + '\n');
    await new Promise(resolve => setImmediate(resolve));
    const forwarded = sent.trim().split('\n').map(JSON.parse), replies = received.trim().split('\n').map(JSON.parse);
    assert.deepEqual(forwarded.map(m => m.id), [1, 2]);
    assert.equal(replies.find(m => m.id === 3).result.isError, true);
    assert.equal(replies.find(m => m.id === 4).error.code, -32601);
    assert.deepEqual(replies.find(m => m.id === 2).result.tools.map(t => t.name), ['scout']);
    assert.equal(replies.find(m => m.id === 1).result.protocolVersion, '2024-11-05');
  } finally { streams.incoming.close(); streams.outgoing.close(); input.destroy(); output.destroy(); child.stdin.destroy(); child.stdout.destroy(); fs.rmSync(root, { recursive: true }); }
});

test('nested unsupported fields cannot smuggle scripts or audio options', () => {
  for (const extra of [{ captions: { script: 'x' } }, { camera: { voiceover: true } }, { cursor: {} }]) assert.throws(() => silentManifest({ ...fixture(), ...extra }, 'sample-demo'));
  for (const step of [{ action: 'click', selector: '#x', evaluate: 'x' }, { action: 'scene', label: 'x', camera: { script: 'x' } }, { action: 'click', selector: '#x', proof: { script: 'x' } }]) assert.throws(() => silentManifest({ ...fixture(), steps: [step] }, 'sample-demo'));
});
test('backend environment drops parent provider credentials and enables no model', () => {
  const env = backendEnv({ PATH: '/bin', HOME: '/home/demo', OPENSSL_CONF: '/tmp/openssl.cnf', OPENAI_API_KEY: 'test-value', GROQ_API_KEY: 'test-value', ANTHROPIC_API_KEY: 'test-value', RETAKE_MODEL: 'groq', RETAKE_ALLOW_START: '1', RETAKE_UI: 'https://example.com', RETAKE_SESSION: 'abc', RETAKE_PROJECT: '/private' });
  assert.equal(env.PATH, '/bin'); assert.equal(env.OPENSSL_CONF, '/tmp/openssl.cnf');
  for (const key of ['OPENAI_API_KEY', 'GROQ_API_KEY', 'ANTHROPIC_API_KEY']) assert.equal(env[key], undefined);
  assert.equal(env.RETAKE_MODEL, 'directory-disabled'); assert.equal(env.RETAKE_ALLOW_START, '0'); assert.equal(env.RETAKE_UI, ''); assert.equal(env.RETAKE_PROJECT, '');
});

test('own marketplace resolves to the same plugin and version', () => {
  const catalog = JSON.parse(fs.readFileSync(new URL('../.claude-plugin/marketplace.json', import.meta.url)));
  const entry = catalog.plugins.find(p => p.name === 'retake');
  assert.equal(catalog.name, 'retake-tools'); assert.ok(catalog.description); assert.ok(entry);
  assert.equal(entry.source, './plugins/retake');
  const manifest = JSON.parse(fs.readFileSync(new URL('.claude-plugin/plugin.json', plugin)));
  assert.equal(entry.version, manifest.version); assert.equal(entry.name, manifest.name);
});

test('npm lookup is isolated while the real recording workspace is preserved', () => {
  const root = workspace(); const launch = backendLaunch(root, { PATH: '/bin', RETAKE_ROOT: '/wrong' });
  try {
    assert.notEqual(launch.cwd, root); assert.equal(launch.env.RETAKE_ROOT, path.resolve(root));
    const pkg = JSON.parse(fs.readFileSync(path.join(launch.cwd, 'package.json')));
    assert.equal(pkg.name, 'retake-plugin-launcher'); assert.equal(pkg.private, true);
  } finally { fs.rmSync(root, { recursive: true }); fs.rmSync(launch.cwd, { recursive: true }); }
});

test('CI schedules both real recording jobs and initializes runner paths in a step', () => {
  const workflow = YAML.parse(fs.readFileSync(new URL('../.github/workflows/claude-plugin.yml', import.meta.url), 'utf8'));
  const job = workflow.jobs.plugin;
  assert.deepEqual(job.strategy.matrix.os, ['ubuntu-latest', 'macos-latest']);
  for (const value of Object.values(job.env ?? {})) assert.doesNotMatch(String(value), /runner\./);
  assert.ok(job.steps.some(step => step.name === 'Set isolated runtime paths' && step.run.includes('$GITHUB_ENV')));
  assert.ok(job.steps.some(step => step.run === 'node test/claude-plugin.smoke.mjs'));
  assert.ok(job.steps.some(step => step.run?.includes('plugin:retake:retake.*Connected')));
});

test('a full installed ffmpeg is selected without installing or forwarding credentials', () => {
  const root = workspace(); let probeCalled = false;
  const launch = backendLaunch(root, { PATH: '/bin', GROQ_API_KEY: 'test-value' }, (command, args) => {
    probeCalled = true; assert.equal(command, 'ffmpeg'); assert.deepEqual(args, ['-hide_banner', '-filters']);
    return { status: 0, stdout: ' T.C drawtext V->V Draw text', stderr: '' };
  });
  try { assert.equal(probeCalled, true); assert.equal(launch.env.FFMPEG_BIN, 'ffmpeg'); assert.equal(launch.env.GROQ_API_KEY, undefined); }
  finally { fs.rmSync(root, { recursive: true }); fs.rmSync(launch.cwd, { recursive: true }); }
});
test('an explicitly selected ffmpeg is preserved and missing drawtext is not claimed supported', () => {
  const root = workspace();
  const chosen = backendLaunch(root, { FFMPEG_BIN: '/user/chosen/ffmpeg' }, () => { throw new Error('must not probe'); });
  const absent = backendLaunch(root, {}, () => ({ status: 0, stdout: 'scale pad', stderr: '' }));
  try { assert.equal(chosen.env.FFMPEG_BIN, '/user/chosen/ffmpeg'); assert.equal(absent.env.FFMPEG_BIN, undefined); }
  finally { fs.rmSync(root, { recursive: true }); fs.rmSync(chosen.cwd, { recursive: true }); fs.rmSync(absent.cwd, { recursive: true }); }
});

test('the default workspace is separate from the project dotenv and refuses its own dotenv', () => {
  const project = workspace();
  try {
    fs.writeFileSync(path.join(project, '.env'), 'SAMPLE_ONLY=not-read');
    const root = recordingWorkspace(project);
    assert.equal(root, path.join(project, '.retake', 'claude'));
    fs.writeFileSync(path.join(root, '.env'), 'SAMPLE_ONLY=must-refuse');
    assert.throws(() => recordingWorkspace(project), /without a .env file/);
  } finally { fs.rmSync(project, { recursive: true }); }
});
test('environment interpolation cannot be used to turn a browser step into credential input', () => {
  const doc = fixture(); doc.steps = [{ action: 'fill', selector: '#sample', text: '$' + '{SAMPLE_ENV_VALUE}' }];
  assert.throws(() => silentManifest(doc, 'sample-demo'), /literal sample data/);
});

test('directory links identify an accessible reviewed policy, documentation and support', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('.claude-plugin/plugin.json', plugin)));
  assert.match(manifest.privacyPolicyUrl, /^https:\/\/github\.com\/glebbogachev00\/retake\/blob\/[a-f0-9]{40}\/plugins\/retake\/PRIVACY\.md$/);
  assert.equal(manifest.documentationUrl, manifest.privacyPolicyUrl.replace('/PRIVACY.md', '/README.md'));
  assert.equal(manifest.supportUrl, 'https://github.com/glebbogachev00/retake/issues');
});
