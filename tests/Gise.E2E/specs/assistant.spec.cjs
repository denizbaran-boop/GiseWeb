const { test, expect } = require('@playwright/test');

async function ask(page, message) {
  await page.locator('#aiIn').fill(message);
  await page.locator('#aiIn').press('Enter');
  await expect(page.locator('#aiIn')).toBeEnabled();
  return page.locator('#aiBody .b-ai').last();
}

test('Local catalog keeps ordinal references, rejects unrelated questions and clears context', async ({ page }) => {
  await page.goto('/');
  await page.click('[data-ai=aiOpen]');
  await ask(page, 'Konserleri göster');
  await expect(page.locator('.opts .opt')).toHaveCount(3);
  const title = await page.locator('.opt-title').nth(1).textContent();
  await expect(await ask(page, 'İkincisi nerede?')).toContainText(title);
  await expect(await ask(page, 'Ona 2 tam bilet al')).toContainText(title);
  await expect(await ask(page, 'Bana makarna tarifi yaz')).toContainText('Gişe');
  await page.click('[data-ai=aiNew]');
  await expect(page.locator('.b-me')).toHaveCount(0);
  await expect(await ask(page, 'İkincisi nerede?')).toContainText('Hangi etkinliği');
  await expect(await ask(page, '4242 4242 4242 4242')).toContainText('paylaşma');
  await expect(page.locator('#aiBody')).not.toContainText('4242');
});

test('OpenRouter selection uses live cards and bounded history, including after reload', async ({ page }) => {
  const requests = [];
  await page.route('**/api/assistant', async route => {
    const body = route.request().postDataJSON();
    requests.push(body);
    const plan = body.message === 'Konser' ? { intent: 'list', ids: [2, 1] } :
      body.message === 'İkincisi?' ? { intent: 'detail', ids: [1] } : { intent: 'scope', ids: [] };
    await route.fulfill({ json: { source: 'openrouter', plan } });
  });
  await page.goto('/');
  await page.click('[data-ai=aiOpen]');
  await ask(page, 'Konser');
  const title = await page.locator('.opt-title').nth(1).textContent();
  await page.reload();
  await expect(await ask(page, 'İkincisi?')).toContainText(title);
  expect(requests[1].lastIds).toEqual([2, 1]);
  expect(requests[1].history.map(t => t.role)).toEqual(['user', 'assistant']);
  for (let i = 0; i < 4; i++) await ask(page, 'Bana şiir yaz');
  expect(requests.at(-1).history).toHaveLength(8);
  expect(requests.at(-1).focusId).toBe(1);
  await page.click('[data-ai=aiNew]');
  await ask(page, 'Konser');
  expect(requests.at(-1).history).toEqual([]);
  expect(requests.at(-1).lastIds).toEqual([]);
});

test('Guest recommendations explain the fallback', async ({ page }) => {
  await page.goto('/');
  await page.click('[data-ai=aiOpen]');
  await expect(await ask(page, 'bana gore oner')).toContainText('Yaklaşan etkinliklerden');
  await expect(page.locator('.opt')).toHaveCount(3);
});
