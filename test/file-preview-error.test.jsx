// A failed preview says the server's own short message only when the host asked for it, and only as one short line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LOAD_FAILED, loadFailure, serverMessage } from '../src/components/previewError.js';

const answer = (body, type = 'application/json', status = 503) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: type ? { 'content-type': type } : {} });
const said = 'This document needs too much memory to preview.';

test('error.message, else detail', async () => {
  assert.equal(await serverMessage(answer({ error: { message: said } })), said);
  assert.equal(await serverMessage(answer({ detail: said })), said);
  assert.equal(await serverMessage(answer({ error: { message: said }, detail: 'other' })), said);
  assert.equal(await serverMessage(answer({ error: { message: '  ' }, detail: said })), said);
  assert.equal(await serverMessage(answer({ detail: said }, 'application/problem+json; charset=utf-8')), said);
});

test('anything but a string in JSON says nothing', async () => {
  for (const body of [{}, null, [], 'null', '"text"', '{broken', '', { detail: [{ msg: 'x' }] }, { detail: { a: 1 } },
    { detail: 5 }, { error: 'text' }, { error: { message: ['x'] } }, { message: said }]) {
    assert.equal(await serverMessage(answer(body)), '', JSON.stringify(body));
  }
  assert.equal(await serverMessage(answer({ detail: said }, 'text/html')), '');
  assert.equal(await serverMessage(answer({ detail: said }, 'text/plain; was=application/json')), '');
  assert.equal(await serverMessage({ headers: new Headers({ 'content-type': 'application/json' }), json: async () => { throw new Error('cut'); } }), '');
});

test('one line, at most 200 characters, no hidden characters', async () => {
  assert.equal(await serverMessage(answer({ detail: ' a\n\n b\t\u202Ec\u0000d ' })), 'a b c d');
  assert.equal(await serverMessage(answer({ detail: 'x'.repeat(200) })), 'x'.repeat(200));
  assert.equal(await serverMessage(answer({ detail: 'x'.repeat(201) })), `${'x'.repeat(199)}…`);
  const wide = Array.from(await serverMessage(answer({ detail: '😀'.repeat(300) })));
  assert.equal(wide.length, 200);
  assert.ok(wide.slice(0, 199).every((c) => c === '😀'));
});

test('off by default: the body is not even read', async () => {
  const res = answer({ detail: said });
  const e = await loadFailure(res, false);
  assert.equal(e.shown, ''); assert.equal(e.message, '503'); assert.equal(res.bodyUsed, false);
  assert.equal((await loadFailure(answer({ detail: said }), true)).shown, said);
});

test('both requests of the preview use it, and the general sentence stays', () => {
  const src = readFileSync(new URL('../src/components/FilePreview.jsx', import.meta.url), 'utf8');
  assert.match(src, /if \(!res\.ok\) throw await loadFailure\(res, showServerError\)/);
  assert.match(src, /if \(!r\.ok\) throw await loadFailure\(r, showServerError\)/);
  assert.match(src, /error: e\?\.shown \|\| LOAD_FAILED/);
  assert.match(src, /showServerError = false/);
  assert.equal(LOAD_FAILED, 'Could not load this file.');
});

test('ArtifactPanel hands showServerError on, and both types name it', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const panel = read('src/agent-chat/artifacts.jsx');
  assert.match(panel, /onDownload, showServerError, className,\s*\} = props/);
  assert.match(panel, /<FilePreview [^>]*(?:=>[^>]*)*showServerError=\{showServerError\}/s);
  const types = read('src/agent-chat/index.d.ts');
  assert.match(types.match(/interface ArtifactPanelProps \{[\s\S]*?\n\}/)[0], /showServerError\?: boolean;/);
  assert.match(types.match(/export function FilePreview\(props: \{[\s\S]*?\n?\}\)/)[0], /showServerError\?: boolean;/);
});
