const { test, expect } = require('@playwright/test');

const password = 'Gise2026!';

async function signIn(page, login) {
  await page.goto('/giris');
  await page.locator('#Login').fill(login);
  await page.locator('#Password').fill(password);
  await page.locator('button[type=submit]').click();
  await expect(page).not.toHaveURL(/\/giris/);
}

for (const width of [375, 1440, 2560]) {
  test(`TC-15 keşfet, birleşik filtreler ve kalıcı tema · ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Keşfet' })).toBeVisible();
    const list = await (await page.request.get('/api/events')).json();
    const event = list[0];
    await page.getByLabel('Şehir').selectOption(event.city);
    await page.locator('#q').fill(event.title);
    await page.locator('#filterMenu summary').click();
    await page.locator('[name=baslangic]').fill(event.date);
    await page.locator('[name=bitis]').fill(event.date);
    await expect(page.locator('#count')).toHaveText('1 etkinlik');
    await expect(page.locator('#grid').getByText(event.title, { exact: true })).toBeVisible();
    await page.locator('.theme-btn').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', /^(dark|light)$/);
    const state = await page.locator('html').getAttribute('data-theme');
    expect(['dark', 'light']).toContain(state);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', state);
    await expect(page.locator('#count')).toHaveText('1 etkinlik');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
}

test('TC-16 bölge, sürükleyerek rezervasyon bırakma, demo ödeme ve PDF', async ({ page }, info) => {
  const user = { Chrome: 'elifkaya', Edge: 'aysecelik', Firefox: 'selinozturk', WebKit: 'defney' }[info.project.name];
  await signIn(page, user);
  if (user === 'elifkaya') await checkPersonalPicks(page);
  test.setTimeout(120_000);
  for (const width of [375, 1440, 2560]) {
    await test.step(`${width}px`, async () => {
      await page.setViewportSize({ width, height: 900 });
      const events = await (await page.request.get('/api/events')).json();
      const event = events.find(e => e.tiers.some(t => t.available > 5));
      await page.goto(event.url);
      const zone = page.locator('[data-zone]:enabled').first();
      await zone.click();
      await expect(zone).toHaveAttribute('aria-pressed', 'true');
      await page.locator('#checkoutBtn').click();
      await expect(page.locator('#payForm')).toBeVisible();
      await page.locator('.sheet').evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
      const handle = await page.locator('.sheet .grabber').boundingBox();
      const x = handle.x + handle.width / 2;
      const y = handle.y + handle.height / 2;
      const released = page.waitForResponse(response => response.request().method() === 'DELETE' && response.url().includes('/api/orders/'));
      const distance = Math.min(420, 899 - y);
      if (info.project.name === 'Chrome' && width === 375) {
        const devtools = await page.context().newCDPSession(page);
        await devtools.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        for (let step = 1; step <= 8; step++)
          await devtools.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + distance * step / 8 }] });
        await devtools.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await devtools.detach();
      } else {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x, y + distance, { steps: 8 });
        await page.mouse.up();
      }
      expect((await released).status()).toBe(204);
      await expect(page.locator('#payForm')).not.toBeVisible();
      await page.locator('#checkoutBtn').click();
      await page.locator('#cardName').fill('Demo Katılımcı');
      await page.locator('#cardNumber').fill('4242424242424242');
      const year = String(new Date().getUTCFullYear() + 2).slice(-2);
      await page.locator('#expiry').fill('12' + year);
      await page.locator('#cvc').fill('123');
      await page.getByText('Demo fatura bilgileri (isteğe bağlı)').click();
      await page.locator('#invoiceName').fill('Demo Alıcı');
      await page.locator('#invoiceAddress').fill('Örnek adres');
      await page.locator('#payBtn').click();
      await expect(page.getByRole('heading', { name: 'Biletlerin hazır' })).toBeVisible();
      await expect(page.getByText(/Demo fatura · Demo Alıcı/)).toBeVisible();
      const pdf = await page.request.get(await page.getByRole('link', { name: /PDF indir/i }).first().getAttribute('href'));
      expect(pdf.headers()['content-type']).toBe('application/pdf');
    });
  }
});

test('TC-17 QR kamera yedeği ve organizatör tarama ekranı', async ({ page }, info) => {
  // Force the same decoder branch used by browsers without BarcodeDetector.
  await page.addInitScript(() => { Object.defineProperty(window, 'BarcodeDetector', { value: undefined, configurable: true }); });
  await signIn(page, 'sahnekolektif');
  await checkSuggestions(page);
  await page.goto('/giris-kontrol');
  for (const width of [375, 1440, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator('#scanBtn')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  }
  const version = await page.evaluate(() => typeof window.jsQR);
  expect(version).toBe('function');

  // Use an actual signed seed ticket QR from the attendee order and feed its pixels to jsQR.
  if (info.project.name === 'Chrome') {
    const viewer = await page.context().browser().newPage({ baseURL: 'http://127.0.0.1:5187' });
    await signIn(viewer, 'elifkaya');
    await viewer.goto('/profil');
    const trigger = viewer.locator(".stub").filter({ hasText: "Senfonik Film Müzikleri" }).locator('[data-act="showPass"]');
    await trigger.click();
    const svg = await viewer.locator('.sheet .qr svg').evaluate(node => new XMLSerializer().serializeToString(node));
    await viewer.close();
    const event = (await (await page.request.get('/api/events')).json()).find(item => item.title === 'Senfonik Film Müzikleri');
    await page.goto(`/giris-kontrol?etkinlik=${event.id}`);
    const decoded = await page.evaluate(async xml => {
      const blob = new Blob([xml], { type: 'image/svg+xml' });
      const url = URL.createObjectURL(blob);
      try {
        const image = new Image();
        image.src = url;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 320;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, 320, 320);
        ctx.drawImage(image, 20, 20, 280, 280);
        const frame = ctx.getImageData(0, 0, 320, 320);
        const stream = canvas.captureStream(12);
        // Send a fresh frame after the scanner attaches the stream to its video.
        navigator.mediaDevices.getUserMedia = async () => {
          setTimeout(() => ctx.drawImage(image, 20, 20, 280, 280), 100);
          return stream;
        };
        return window.jsQR(frame.data, frame.width, frame.height)?.data;
      } finally { URL.revokeObjectURL(url); }
    }, svg);
    expect(decoded).toMatch(/^GISE:/);
    await page.locator('#scanBtn').click();
    await expect(page.locator('#ciResult')).toContainText('Giriş onaylandı');
    await expect(page.locator('#cam')).toBeHidden();
    await page.locator('#code').fill(decoded);
    await page.locator('#checkinForm button[type=submit]').click();
    await expect(page.locator('#ciResult')).toContainText('zaten kullanıldı');
    await page.goto('/etkinlik/yeni');
    await page.locator('#Title').fill('Acoustic Evening');
    await page.locator('#Category').selectOption('Rock');
    await page.locator('#Artist').fill('Duman');
    await page.locator('#Venue').fill('Zorlu PSM');
    await page.locator('#District').fill('Beşiktaş');
    await page.locator('#Latitude').fill('41,066');
    await page.locator('#Longitude').fill('29.017');
    await page.locator('#aiCopy').click();
    await expect(page.locator('#Description')).not.toHaveValue('');
    await expect(page.locator('#Tags')).not.toHaveValue('');
    await page.locator('[data-f=price]').first().fill('300');
    await page.locator('[data-f=cap]').first().fill('150');
    await page.locator('[data-intent=publish]').click();
    await expect(page.locator('a[href*="mlat=41.066"]')).toBeVisible();
    await page.getByText('Düzenle', {exact:true}).click();
    await expect(page.locator('#Longitude')).toHaveValue('29.017');
  }
});

test('Platform ayarları, vitrin ve kategori yönetimi', async ({ page }, info) => {
  if (info.project.name !== 'Chrome') {
    await page.goto('/yonetim/platform');
    await expect(page).toHaveURL(/giris/);
    return;
  }
  await page.setViewportSize({ width: 375, height: 860 });
  await signIn(page, 'zeynep');
  await page.goto('/yonetim/platform');
  const categories = page.locator('#Categories');
  const original = await categories.inputValue();
  const id = await page.locator('#FeaturedEventId option').nth(1).getAttribute('value');
  await categories.fill(original + ', Opera');
  await page.locator('#FeaturedEventId').selectOption(id);
  await page.locator('#TaxPercent').fill('15');
  await page.getByText('Ayarları kaydet').click();
  await expect(page.locator('#TaxPercent')).toHaveValue('15');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await page.goto('/');
  await expect(page.locator('#featured')).toHaveAttribute('href', '/etkinlik/' + id);
  await expect(page.locator('[data-cat="Opera"]')).toBeVisible();
  await page.goto('/yonetim/platform');
  await categories.fill(original);
  await page.locator('#TaxPercent').fill('');
  await page.locator('#FeaturedEventId').selectOption('');
  await page.getByText('Ayarları kaydet').click();
  await page.goto('/');
  await expect(page.locator('#featured')).toHaveCount(0);
});

async function checkSuggestions(page) {
  await page.goto('/etkinlik/yeni');
  await page.fill('#Title', 'Acoustic Evening');
  const requests = [];
  await page.route('**/api/organizer/copy', route => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({json: {source:'llm', category:'Rock', ageSuggestion:'+16',
      description:'Acoustic Evening\n\nAkustik konser', tags:'#Rock #Akustik', rules:'Giriş koşulları'}});
  });
  await page.click('#aiCopy');
  await expect(page.locator('#Category')).toHaveValue('Rock');
  await expect(page.locator('#AgeLimit')).toHaveValue('Herkes');
  await page.click('#acceptAge');
  await expect(page.locator('#AgeLimit')).toHaveValue('+16');
  await page.selectOption('#Category','Tiyatro');
  await page.fill('#Tags','#Sahne');
  await page.click('#aiCopy');
  await expect(page.locator('#aiCopy')).toBeEnabled();
  expect(requests[1]).toMatchObject({category:'Tiyatro', ageLimit:'+16'});
  await expect(page.locator('#Category')).toHaveValue('Tiyatro');
  await expect(page.locator('#Tags')).toHaveValue('#Sahne');
  await page.unroute('**/api/organizer/copy');
}

async function checkPersonalPicks(page) {
  async function ask(page, message) {
    await page.fill('#aiIn', message);
    await page.press('#aiIn','Enter');
    await expect(page.locator('#aiIn')).toBeEnabled();
    return page.locator('#aiBody .b-ai').last();
  }
  const picks = await page.locator('#recommendations a[href^="/etkinlik/"]').evaluateAll(items => items.slice(0,3).map(a => a.href));
  expect(picks.length).toBeGreaterThan(0);
  await page.click('[data-ai=aiOpen]');
  await expect(await ask(page, 'Bana göre öner')).toContainText('bilet geçmişinle');
  expect(await page.locator('.opt').evaluateAll(items => items.map(a => a.href))).toEqual(picks);
  const first = await page.locator('.opt-title').first().textContent();
  await expect(await ask(page, 'İlki nerede?')).toContainText(first);
  await page.click('[data-ai=aiClose]');
}
