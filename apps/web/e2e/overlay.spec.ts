import { expect, test } from '@playwright/test';

test('a sheet dropped on the screen shows, is measured as the sheet, and takes components', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Abrir Mini 29' }).first().click();
  const screens = page.getByRole('tabpanel', { name: 'Pantallas' });
  await screens.getByRole('button', { name: /^Inicio/ }).click();
  await page.getByRole('tab', { name: 'Catálogo' }).click();
  await page.getByRole('button', { name: /extraer/i }).click();

  // Presented from the start, in the variant that shows children.
  await page.getByRole('button', { name: 'Añadir Sheet a la pantalla' }).click();
  const frame = page.frameLocator('iframe[title^="Vista previa de"]');
  const body = frame.getByTestId('sheet-body');
  await expect(body).toBeVisible({ timeout: 30_000 });

  // Its hit area is the sheet at the bottom, not the dimmed backdrop over the whole screen.
  const overlay = page.locator('iframe[title^="Vista previa de"] + div');
  const sheet = overlay.locator('> button[aria-label="Sheet"]');
  await expect(sheet).toBeVisible();
  const [area, screen] = [await sheet.boundingBox(), await overlay.boundingBox()];
  expect(area?.height ?? 0).toBeLessThan((screen?.height ?? 0) / 2);
  expect((area?.y ?? 0) + (area?.height ?? 0)).toBeCloseTo(
    (screen?.y ?? 0) + (screen?.height ?? 0),
    0,
  );

  // A component dragged onto the sheet lands inside it.
  await page.getByRole('button', { name: 'Añadir Chip a la pantalla' }).dragTo(sheet);
  await expect(body.getByText('chip-real-a')).toBeVisible();
  await expect(overlay.locator('> button[aria-label="Chip"]')).toBeVisible();
});
