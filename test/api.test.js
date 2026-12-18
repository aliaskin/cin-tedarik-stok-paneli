import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guard } from '../api/_lib.js';

function mockRes() {
  return { statusCode: 200, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
}

test('PANEL_TOKEN yoksa okuma serbest (Vercel girişi korur)', () => {
  delete process.env.PANEL_TOKEN;
  assert.equal(guard({ headers: {} }, mockRes()), true);
});

test('PANEL_TOKEN tanımlıysa yanlış anahtar 401', () => {
  process.env.PANEL_TOKEN = 'gizli-anahtar';
  const res = mockRes();
  assert.equal(guard({ headers: { 'x-panel-token': 'yanlis' } }, res), false);
  assert.equal(res.statusCode, 401);
  assert.equal(guard({ headers: { 'x-panel-token': 'gizli-anahtar' } }, mockRes()), true);
  delete process.env.PANEL_TOKEN;
});

test('başka siteden yazma isteği 403', () => {
  const res = mockRes();
  assert.equal(guard({ headers: { origin: 'https://kotu.site', host: 'panel.vercel.app', 'content-type': 'application/json' } }, res, { write: true }), false);
  assert.equal(res.statusCode, 403);
  assert.equal(guard({ headers: { origin: 'https://panel.vercel.app', host: 'panel.vercel.app', 'content-type': 'application/json' } }, mockRes(), { write: true }), true);
});

test('JSON olmayan yazma isteği 415', () => {
  const res = mockRes();
  assert.equal(guard({ headers: { host: 'a', 'content-type': 'text/plain' } }, res, { write: true }), false);
  assert.equal(res.statusCode, 415);
});
