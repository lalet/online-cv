const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const root = path.resolve('_site');
const pages = fs.readdirSync(root, { recursive: true })
  .filter(f => f.endsWith('.html') && !f.startsWith('pr-preview'))
  .map(f => '/' + f.split(path.sep).join('/'));

// serve _site straight from disk so no web server is needed
test.beforeEach(async ({ page }) => {
  await page.route('http://site.test/**', route => {
    let p = decodeURIComponent(new URL(route.request().url()).pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(root, p);
    if (fs.existsSync(file)) return route.fulfill({ path: file });
    if (fs.existsSync(file + '.html')) return route.fulfill({ path: file + '.html' });
    return route.fulfill({ status: 404, body: '' });
  });
});

for (const p of pages) {
  test(`page ${p} renders`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const res = await page.goto(`http://site.test${p}`);
    expect(res.status()).toBe(200);
    await page.screenshot({ path: `shots${p}.png`, fullPage: true });
    expect(errors).toEqual([]);
  });
}
