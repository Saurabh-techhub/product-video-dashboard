import test from 'node:test';
import assert from 'node:assert/strict';
import { assertSafeUrl } from '../src/services/safeUrl.js';

for (const u of ['http://localhost/x', 'http://127.0.0.1/', 'http://169.254.169.254/latest', 'http://10.0.0.5/', 'http://[::1]/', 'file:///etc/passwd', 'ftp://a.com', 'http://user:pw@example.com'])
  test(`blocks ${u}`, async () => { await assert.rejects(() => assertSafeUrl(u)); });
