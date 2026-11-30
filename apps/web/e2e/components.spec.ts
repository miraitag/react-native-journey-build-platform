import { expect, test } from '@playwright/test';

test('a selection becomes a component, its prop is set on the instance, and it detaches', async ({
  page,
}) => {
  await page.goto('/');
  // Mini 19 uses the exporting profile.
  await page.getByRole('button', { name: 'Abrir Mini 19' }).first().click();
  await page
    .getByRole('tabpanel', { name: 'Pantallas' })
    .getByRole('button', { name: /^Inicio/ })
    .click();
  await page.getByRole('tab', { name: 'Catálogo' }).click();
  await page.getByRole('button', { name: /extraer/i }).click();
  await page.getByRole('button', { name: 'Añadir Chip a la pantalla' }).click();

  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const board = page.getByRole('region', { name: 'Lienzo del journey' });
  const frame = page.frameLocator('iframe[title="Vista previa de Inicio"]');

  // The new Chip is selected: make it a component named OfferCard.
  await inspector.getByRole('button', { name: 'Acciones de componente' }).click();
  await page.getByRole('menuitem', { name: 'Crear componente' }).click();
  const naming = page.getByRole('dialog', { name: 'Crear componente' });
  await naming.getByRole('textbox', { name: 'Nombre del componente' }).fill('OfferCard');
  await naming.getByRole('textbox', { name: 'Nombre del componente' }).press('Enter');
  const label = board.getByRole('button', { name: '◇ OfferCard · 1 uso' });
  await expect(label).toBeVisible();

  // In its frame, the Chip's label becomes the prop `title`.
  await label.click();
  await page.getByRole('tab', { name: 'Capas' }).click();
  await page
    .getByRole('list', { name: /^Árbol de nodos/ })
    .getByRole('button', { name: 'Chip', exact: true })
    .click();
  await inspector.getByRole('button', { name: 'Conectar label a un hook o campo' }).click();
  await page.getByRole('menuitem', { name: 'Hacer prop del componente' }).click();
  const exposing = page.getByRole('dialog', { name: 'Hacer prop del componente' });
  const propName = exposing.getByRole('textbox', { name: 'Nombre de la prop' });
  await expect(propName).toHaveValue('label');
  await propName.fill('title');
  await exposing.getByRole('button', { name: 'Crear' }).click();
  await expect(inspector.getByText('{title}')).toBeVisible();
  await expect(inspector.getByRole('button', { name: 'Dejar fija' })).toBeVisible();

  // On the instance, the prop takes "Hola".
  await page.getByRole('tab', { name: 'Pantallas' }).click();
  await page
    .getByRole('tabpanel', { name: 'Pantallas' })
    .getByRole('button', { name: /^Inicio/ })
    .click();
  await page.getByRole('tab', { name: 'Capas' }).click();
  await page
    .getByRole('list', { name: /^Árbol de nodos/ })
    .getByRole('button', { name: 'OfferCard', exact: true })
    .click();
  await expect(inspector.getByText('Props de OfferCard')).toBeVisible();
  await inspector.getByRole('button', { name: 'Asignar title' }).click();
  const title = inspector.getByRole('textbox', { name: 'title' });
  await title.fill('Hola');
  await title.press('Enter');
  await expect(frame.getByText('Hola').first()).toBeVisible({ timeout: 30_000 });
  await expect(label).toBeVisible();

  // Detached, the Chip keeps "Hola" and the component's frame is gone.
  await inspector.getByRole('button', { name: 'Acciones de componente' }).click();
  await page.getByRole('menuitem', { name: 'Separar del componente' }).click();
  await expect(board.getByRole('button', { name: /◇ OfferCard/ })).toHaveCount(0);
  await expect(
    page
      .getByRole('list', { name: /^Árbol de nodos/ })
      .getByRole('button', { name: 'Chip', exact: true }),
  ).toBeVisible();
  await expect(frame.getByText('Hola').first()).toBeVisible();
});
