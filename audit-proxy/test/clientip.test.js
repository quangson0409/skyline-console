import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientIp, normalizePath } from '../src/proxy.js';

const req = (peer, headers = {}) => ({ socket: { remoteAddress: peer }, headers });

test('clientIp trusts x-real-ip only from loopback or private peers', () => {
  assert.equal(clientIp(req('8.8.4.4', { 'x-real-ip': '9.9.9.9' })), '8.8.4.4');
  assert.equal(clientIp(req('::ffff:10.1.2.3', { 'x-real-ip': '9.9.9.9' })), '9.9.9.9');
  assert.equal(clientIp(req('172.32.0.1', { 'x-real-ip': '9.9.9.9' })), '172.32.0.1');
  assert.equal(clientIp(req('172.16.0.1', { 'x-real-ip': '9.9.9.9' })), '9.9.9.9');
  assert.equal(clientIp(req('fd00::1', { 'x-real-ip': '9.9.9.9' })), '9.9.9.9');
  assert.equal(clientIp(req('127.0.0.1', {})), '127.0.0.1');
  assert.equal(clientIp(req('127.0.0.1', { 'x-forwarded-for': '1.2.3.4' })), '127.0.0.1');
});

test('normalizePath decodes, collapses slashes and resolves dots', () => {
  assert.equal(normalizePath('/a/%6Cogin'), '/a/login');
  assert.equal(normalizePath('/a//login'), '/a/login');
  assert.equal(normalizePath('/a/./b/../login'), '/a/login');
  assert.equal(normalizePath('/a%2Flogin'), '/a/login');
  assert.equal(normalizePath('/a/%zz'), null);
});
