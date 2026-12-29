const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../src/index.js'), 'utf8');
// Exercise exact parser and middleware callback without loading database or secrets.
const parser = source.match(/function parseCorsOrigins\(\) \{[\s\S]*?\n\}/)[0];
const callback = source.match(/origin\(origin, cb\) \{([\s\S]*?)\n      \},\n      credentials: false,/)[1];
const build = (env, production = true) => {
  return vm.runInNewContext(parser+'\nconst origins = parseCorsOrigins();\nconst corsProd = '+production+';\nconst corsWildcard = origins.includes("*");\n({ origins, allowed(origin) { return (function(origin, cb) { '+callback+' })(origin, (err, ok) => ok) } })', { process: { env } });
};
const brand = 'https://cafes.kedialabs.com';
const old = 'https://cafeqr-five.vercel.app';
const preview = 'https://cafes-git-feature-aman-42f1.vercel.app';
const blocked = ['http://cafes.kedialabs.com', 'https://cafes.kedialabs.com.evil.test', 'https://www.cafes.kedialabs.com', 'https://kedialabs.com', 'https://cafes.kedialabs.com:8443', 'https://unrelated.vercel.app'];
test('plural config: add exact branded origin alongside preconfigured entries; preserve preview, no-origin and deny policy', () => {
  const policy = build({ CORS_ORIGINS: ' '+old+', https://owner.example.test, ', CORS_ORIGIN: 'https://not-effective.example' });
  assert.deepEqual([...policy.origins], [old, 'https://owner.example.test', brand]);
  for (const origin of [brand, old, 'https://owner.example.test', preview, undefined]) assert.equal(policy.allowed(origin), true, String(origin));
  for (const origin of [...blocked, 'https://not-effective.example']) assert.equal(policy.allowed(origin), false, origin);
});
test('singular fallback and built-in defaults remain allowed', () => {
  const singular = build({ CORS_ORIGIN: old });
  assert.equal(singular.allowed(old), true);
  assert.equal(singular.allowed(brand), true);
  for (const origin of blocked) assert.equal(singular.allowed(origin), false, origin);
  const defaults = build({});
  for (const origin of [old, brand, 'https://cafes.vercel.app', 'https://cafeqred-staff.vercel.app', 'http://localhost:8081']) assert.equal(defaults.allowed(origin), true, origin);
});
test('production wildcard remains denied; local-dev wildcard remains unchanged', () => {
  const prod = build({ CORS_ORIGINS: '*,'+old });
  assert.equal(prod.allowed(brand), true);
  assert.equal(prod.allowed(old), true);
  for (const origin of blocked) assert.equal(prod.allowed(origin), false, origin);
  const dev = build({ CORS_ORIGINS: '*' }, false);
  assert.equal(dev.allowed('https://unrelated.example'), true);
});
