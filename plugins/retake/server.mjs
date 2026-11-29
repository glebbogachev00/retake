/** Retake directory profile: real, silent browser captures, no model tools.
 * JSON is valid YAML; JSON-form manifests make this boundary dependency-free.
 * This is a capability filter, not an operating-system/filesystem sandbox.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const TOOLS = new Set(['scout', 'list_demos', 'read_manifest', 'write_manifest', 'dry', 'run', 'render', 'receipts', 'look']);
const READ_ONLY = new Set(['list_demos', 'read_manifest', 'receipts', 'look']);
const ACTIONS = new Set(['scene', 'click', 'type', 'fill', 'hover', 'scroll', 'select', 'keyboard', 'wait', 'waitFor', 'navigate', 'drag']);
const FIELDS = new Set(['name', 'title', 'notes', 'url', 'mode', 'preset', 'camera', 'cursor', 'captions', 'steps', 'setup', 'outputs', 'reducedMotion', 'scale', 'fps', 'voiceover', 'maxSeconds']);
const METHODS = new Set(['initialize', 'ping', 'notifications/initialized', 'notifications/cancelled', 'notifications/progress', 'tools/list', 'tools/call']);
const STEP_FIELDS = {
  scene: ['label', 'caption', 'notes', 'expect', 'nudge', 'holdMs', 'camera'], click: ['selector', 'proof', 'zoom'],
  type: ['selector', 'text', 'delay', 'clear'], fill: ['selector', 'text'], hover: ['selector'],
  scroll: ['x', 'y', 'to', 'align', 'speed'], select: ['selector', 'value'], keyboard: ['key', 'holdMs'],
  wait: ['ms'], waitFor: ['selector', 'gone', 'stableMs', 'minChars'], navigate: ['url'],
  drag: ['from', 'to', 'steps', 'holdMs', 'durationMs'],
};
/** Copy named runtime/path settings, never tokens or provider credentials. */
export function backendEnv(source) {
  return {
    PATH: source.PATH, HOME: source.HOME, USER: source.USER, LOGNAME: source.LOGNAME, SHELL: source.SHELL,
    TMPDIR: source.TMPDIR, TMP: source.TMP, TEMP: source.TEMP,
    SystemRoot: source.SystemRoot, SYSTEMROOT: source.SYSTEMROOT,
    ComSpec: source.ComSpec, COMSPEC: source.COMSPEC, PATHEXT: source.PATHEXT, WINDIR: source.WINDIR,
    APPDATA: source.APPDATA, LOCALAPPDATA: source.LOCALAPPDATA, XDG_CACHE_HOME: source.XDG_CACHE_HOME,
    OPENSSL_CONF: source.OPENSSL_CONF, SSL_CERT_FILE: source.SSL_CERT_FILE, SSL_CERT_DIR: source.SSL_CERT_DIR,
    NODE_EXTRA_CA_CERTS: source.NODE_EXTRA_CA_CERTS,
    npm_config_cache: source.npm_config_cache, NPM_CONFIG_CACHE: source.NPM_CONFIG_CACHE,
    PLAYWRIGHT_BROWSERS_PATH: source.PLAYWRIGHT_BROWSERS_PATH,
    RETAKE_ROOT: source.RETAKE_ROOT, RETAKE_OUT: source.RETAKE_OUT, FFMPEG_BIN: source.FFMPEG_BIN,
    RETAKE_MODEL: 'directory-disabled', RETAKE_ALLOW_START: '0', RETAKE_UI: '', RETAKE_SESSION: '', RETAKE_PROJECT: '',
  };
}
/** Keep npm package lookup out of the user's project, including Retake's own repo. */
export function backendLaunch(root, sourceEnv, probe = spawnSync) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'retake-plugin-launch-'));
  fs.writeFileSync(path.join(cwd, 'package.json'), JSON.stringify({ name: 'retake-plugin-launcher', private: true }));
  const env = { ...backendEnv(sourceEnv), RETAKE_ROOT: path.resolve(root) };
  // The static Linux build omits drawtext. Prefer an installed complete build,
  // but never install software or replace an explicit user-selected binary.
  if (!env.FFMPEG_BIN) {
    const found = probe('ffmpeg', ['-hide_banner', '-filters'], { encoding: 'utf8', timeout: 5000, env });
    if (found.status === 0 && /\bdrawtext\b/.test(String(found.stdout) + String(found.stderr))) env.FFMPEG_BIN = 'ffmpeg';
  }
  return { cwd, env };
}
const forbidden = new Set(['__proto__', 'prototype', 'constructor']);
export function parseJson(text) {
  return JSON.parse(text, (key, value) => {
    if (forbidden.has(key)) throw new Error('Unsafe object key.');
    return value;
  });
}
export function demoName(name) {
  if (typeof name !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) throw new Error('Use a kebab-case demo name.');
  return name;
}
function webUrl(value) {
  if (typeof value !== 'string') throw new Error('Give an http:// or https:// URL.');
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Use HTTP(S) without embedded credentials.');
}
export function recordingWorkspace(project, selected) {
  const root = selected ? path.resolve(selected) : path.join(project, '.retake', 'claude');
  fs.mkdirSync(root, { recursive: true });
  if (fs.existsSync(path.join(root, '.env'))) throw new Error('The restricted plugin needs a dedicated workspace without a .env file. Keep project credentials outside this workspace.');
  return root;
}
function literalData(value) {
  if (typeof value === 'string' && /\$\{[a-z_][a-z0-9_]*\}/i.test(value)) throw new Error('Use literal sample data, not environment-variable placeholders.');
  if (Array.isArray(value)) value.forEach(literalData);
  else if (value && typeof value === 'object') Object.values(value).forEach(literalData);
}
export function silentManifest(doc, name) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('A manifest must be a JSON object.');
  literalData(doc);
  for (const key of Object.keys(doc)) if (!FIELDS.has(key)) throw new Error(`Field ${key} is outside the silent browser profile.`);
  if (doc.name !== name) throw new Error('The manifest name must match the tool argument.');
  webUrl(doc.url);
  if (doc.voiceover !== undefined && doc.voiceover !== false) throw new Error('Narration and AI-generated audio are not available in this plugin.');
  if (doc.mode !== undefined && doc.mode !== 'demo') throw new Error('This plugin records walkthroughs in mode: demo.');
  if (!Array.isArray(doc.steps) || doc.steps.length === 0) throw new Error('Include at least one step.');
  for (const key of ['captions', 'cursor', 'reducedMotion']) if (doc[key] !== undefined && typeof doc[key] !== 'boolean') throw new Error(key + ' must be a boolean in this profile.');
  if (doc.camera !== undefined && !['static', 'auto'].includes(doc.camera)) throw new Error('Use static or auto camera.');
  if (doc.setup !== undefined && !Array.isArray(doc.setup)) throw new Error('setup must be an array.');
  for (const step of [...(doc.setup ?? []), ...doc.steps]) {
    if (!step || !ACTIONS.has(step.action)) throw new Error('Only browser interaction, scene and wait steps are available. No scripts, uploads or downloads.');
    const keys = new Set(['action', 'pauseAfter', 'waitFor', 'timeout', 'secret', ...STEP_FIELDS[step.action]]);
    for (const [key, value] of Object.entries(step)) {
      if (!keys.has(key)) throw new Error('Unsupported step field: ' + key);
      if (value !== null && typeof value === 'object') {
        if (key === 'expect' && Array.isArray(value) && value.every(v => typeof v === 'string')) continue;
        if (key === 'proof' && !Array.isArray(value) && Object.entries(value).every(([k, v]) => ['selector', 'state', 'value', 'attribute', 'change', 'timeout'].includes(k) && ['string', 'boolean', 'number'].includes(typeof v))) continue;
        throw new Error('Nested step objects are not supported in this profile.');
      }
    }
    if (step.camera !== undefined && !['static', 'auto'].includes(step.camera)) throw new Error('Use static or auto scene camera.');
    if (step.action === 'navigate') webUrl(step.url);
    if (step.secret) throw new Error('Do not record credentials. Use an already-public demo app with sample data.');
  }
  if (doc.outputs !== undefined) {
    if (!doc.outputs || typeof doc.outputs !== 'object' || Array.isArray(doc.outputs)) throw new Error('outputs must be an object.');
    for (const [key, value] of Object.entries(doc.outputs)) {
      if (!['mp4', 'gif', 'thumbnail', 'stills'].includes(key) || typeof value !== 'boolean') throw new Error('Outputs may only enable or disable mp4, gif, thumbnail and stills.');
    }
  }
  return doc;
}
export function validateCall(name, args, root) {
  if (!TOOLS.has(name)) throw new Error('This tool is not available in the Retake directory plugin.');
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Tool arguments must be an object.');
  if (name === 'scout') {
    if (args.app !== undefined) throw new Error('This plugin records websites, not native apps.');
    webUrl(args.url);
    return;
  }
  if (name === 'list_demos') return;
  const id = demoName(args.name);
  const file = path.join(root, 'demos', `${id}.yaml`);
  const demos = path.join(root, 'demos');
  if (fs.existsSync(demos) && fs.lstatSync(demos).isSymbolicLink()) throw new Error('The demos folder must not be a symbolic link.');
  if (fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink()) throw new Error('A demo file must not be a symbolic link.');
  if (name === 'write_manifest') {
    if (typeof args.yaml !== 'string') throw new Error('Pass a JSON-form manifest in the yaml argument. JSON is valid YAML.');
    silentManifest(parseJson(args.yaml), id);
  }
  if (['dry', 'run', 'render'].includes(name)) {
    let doc;
    try { doc = parseJson(fs.readFileSync(file, 'utf8')); }
    catch { throw new Error('Use a JSON-form silent manifest created by this plugin. Existing YAML files must be reviewed and converted first.'); }
    silentManifest(doc, id);
  }
}
export function filterTools(result) {
  if (!Array.isArray(result?.tools)) return result;
  return { ...result, tools: result.tools.filter(t => TOOLS.has(t.name)).map(t => ({
    ...t,
    description: t.name === 'write_manifest'
      ? 'Create or replace a silent browser walkthrough. Pass a JSON object encoded as the yaml string; JSON is valid YAML. No narration, scripts, seed commands, native apps or model calls.'
      : t.name === 'scout'
        ? 'Inspect a user-requested HTTP(S) demo page and return visible text, controls and selectors. Browser pages only.'
        : t.description,
    annotations: { ...t.annotations, title: `Retake: ${t.name.replaceAll('_', ' ')}`, readOnlyHint: READ_ONLY.has(t.name) || t.name === 'scout', destructiveHint: t.name === 'write_manifest', openWorldHint: ['scout', 'dry', 'run'].includes(t.name) },
  })) };
}
export function bridge(child, input, output, root) {
  const requests = new Map();
  const send = obj => output.write(`${JSON.stringify(obj)}\n`);
  const incoming = readline.createInterface({ input });
  const outgoing = readline.createInterface({ input: child.stdout });
  incoming.on('line', line => {
    let request;
    try {
      request = parseJson(line);
      if (request.method && !METHODS.has(request.method)) throw new Error('Unsupported MCP method in this profile.');
      if (request.method === 'tools/call') validateCall(request.params?.name, request.params?.arguments ?? {}, root);
      if (request.id !== undefined && request.method) requests.set(request.id, request.method);
      child.stdin.write(`${line}\n`);
    } catch (error) {
      if (request?.id !== undefined) send(request.method === 'tools/call' ? { jsonrpc: '2.0', id: request.id, result: { isError: true, content: [{ type: 'text', text: `Not run: ${error.message}` }] } } : { jsonrpc: '2.0', id: request.id, error: { code: -32601, message: error.message } });
      else process.stderr.write(`Retake plugin: ${error.message}\n`);
    }
  });
  outgoing.on('line', line => {
    try {
      const response = parseJson(line);
      if (response.id !== undefined && (Object.hasOwn(response, 'result') || Object.hasOwn(response, 'error'))) {
        if (requests.get(response.id) === 'initialize' && response.result) response.result.capabilities = { tools: response.result.capabilities?.tools ?? {} };
        if (requests.get(response.id) === 'tools/list' && response.result) response.result = filterTools(response.result);
        requests.delete(response.id);
      }
      send(response);
    } catch { process.stderr.write('Retake backend returned an invalid protocol message.\n'); }
  });
  incoming.on('close', () => child.stdin.end());
  child.on('error', error => { process.stderr.write(`Retake could not start: ${error.message}. Node.js 20+ and npx are required.\n`); incoming.close(); });
  child.on('exit', code => { incoming.close(); outgoing.close(); if (code) process.exitCode = code; });
  return { incoming, outgoing };
}
function main() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const backend = parseJson(fs.readFileSync(path.join(here, 'backend.json'), 'utf8'));
  const root = recordingWorkspace(process.cwd(), process.env.RETAKE_ROOT);
  const { cwd, env } = backendLaunch(root, process.env);
  const child = spawn(backend.command, backend.args, { cwd, env, stdio: ['pipe', 'pipe', 'inherit'], shell: process.platform === 'win32' });
  child.on('close', () => fs.rmSync(cwd, { recursive: true, force: true }));
  bridge(child, process.stdin, process.stdout, root);
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { child.kill(signal); });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
