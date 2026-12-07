import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientIp, normalizePath, isLoginRequest } from '../src/proxy.js';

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

test('isLoginRequest: login, login/totp, keystone auth/tokens (POST) and fail-closed paths', () => {
  const V1 = '/api/openstack/skyline/api/v1';
  assert.equal(isLoginRequest(`${V1}/login`, 'POST'), true);
  assert.equal(isLoginRequest(`${V1}/login/`, 'POST'), true);
  assert.equal(isLoginRequest(`${V1}/login/totp`, 'POST'), true);
  assert.equal(isLoginRequest(`${V1}/login/totp/`, 'POST'), true);
  assert.equal(isLoginRequest(`${V1}/profile`, 'GET'), false);
  assert.equal(isLoginRequest('/api/openstack/regionone/keystone/v3/auth/tokens', 'POST'), true);
  assert.equal(isLoginRequest('/api/openstack/regionone/keystone/v3/auth/tokens/', 'POST'), true);
  assert.equal(isLoginRequest('/api/openstack/regionone/keystone/v3/auth/tokens', 'GET'), false);
  assert.equal(isLoginRequest('/api/openstack/regionone/keystone/v3/users', 'POST'), false);
  // padding past the 500-char audit path must not hide the login
  assert.equal(isLoginRequest('/api' + '/'.repeat(600) + 'openstack/skyline/api/v1/login', 'POST'), true);
  // fail closed: undecodable or overlong
  assert.equal(isLoginRequest('/api/%zz', 'GET'), true);
  assert.equal(isLoginRequest('/api/' + 'a'.repeat(2048), 'GET'), true);
  assert.equal(isLoginRequest('/api/' + 'a'.repeat(2000), 'GET'), false);
});
