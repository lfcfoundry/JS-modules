import assert from 'node:assert/strict';
import { validateNavigationUrl } from '../server.mjs';

assert.equal(validateNavigationUrl('about:blank'), 'about:blank');
assert.equal(validateNavigationUrl('https://example.test/path'), 'https://example.test/path');
for (const url of ['file:///etc/passwd', 'data:text/html,hello', 'javascript:alert(1)', 'https://user:pass@example.test/']) {
  assert.throws(() => validateNavigationUrl(url), undefined, url);
}
console.log('PASS navigation URL policy');
