import { test, expect } from '@playwright/test';

test('mobile PWA login shell loads and manifest is installable', async ({ page, request }) => {
  await page.goto('/');
  await expect(page.getByText('Styles by Gathoni')).toBeVisible();
  await expect(page.getByText('Email or Phone')).toBeVisible();

  const manifestResponse = await request.get('/manifest.webmanifest');
  expect(manifestResponse.ok()).toBe(true);
  const manifest = await manifestResponse.json();
  expect(manifest.display).toBe('standalone');
  expect(manifest.icons.some((icon: { sizes: string }) => icon.sizes === '512x512')).toBe(true);
});
