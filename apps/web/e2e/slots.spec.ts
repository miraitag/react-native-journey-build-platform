import { expect, test } from '@playwright/test';

test('a component dropped on one that takes icons fills its props, one after another', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Abrir Mini 30' }).first().click();
  const screens = page.getByRole('tabpanel', { name: 'Pantallas' });
  await screens.getByRole('button', { name: /^Inicio/ }).click();
  await page.getByRole('tab', { name: 'Catálogo' }).click();
  await page.getByRole('button', { name: /extraer/i }).click();

  await page.getByRole('button', { name: 'Añadir Field a la pantalla' }).click();
  const frame = page.frameLocator('iframe[title^="Vista previa de"]');
  await expect(frame.getByTestId('field')).toBeVisible({ timeout: 30_000 });

  const overlay = page.locator('iframe[title^="Vista previa de"] + div');
  const field = overlay.locator('> button[aria-label="Field"]');
  const chip = page.getByRole('button', { name: 'Añadir Chip a la pantalla' });

  // Its label row: the middle of the field (its edges mean before or after it), clear of the
  // spacing handles and of the chips it will hold.
  const onField = async () => {
    const box = await field.boundingBox();
    const rows = (box?.height ?? 18) > 30 ? 0.5 : 0.6;
    return { targetPosition: { x: (box?.width ?? 200) * 0.75, y: (box?.height ?? 18) * rows } };
  };

  // `leadingIcon` takes an element; `trailingIcon`, a component type.
  await chip.dragTo(field, await onField());
  await expect(frame.getByTestId('field-leading').getByText('chip-real-a')).toBeVisible();
  await chip.dragTo(field, await onField());
  await expect(frame.getByTestId('field-trailing').getByText('chip-real-a')).toBeVisible();

  // Both props used: the next one, dropped on a chip inside, goes after the field as a sibling.
  await chip.dragTo(overlay.locator('> button[aria-label="Chip"]').last());
  await expect(frame.getByText('chip-real-a')).toHaveCount(3);
  await expect(frame.getByTestId('field').getByText('chip-real-a')).toHaveCount(2);

  // Layers shows which prop each one fills, and the inspector can move it out.
  await page.getByRole('tab', { name: 'Capas' }).click();
  const tree = page.getByRole('list', { name: /^Árbol de nodos/ });
  await expect(tree.getByText('→ leadingIcon')).toBeVisible();
  await expect(tree.getByText('→ trailingIcon')).toBeVisible();

  await tree.getByRole('button', { name: 'Chip', exact: true }).first().click();
  const where = page.getByRole('complementary', { name: 'Inspector' }).getByLabel('Va en');
  await expect(where).toHaveValue('leadingIcon');
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(frame.getByText('chip-real-a')).toHaveCount(0);
});

test('choosing an icon name from another category moves the category with it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Abrir Mini 31' }).first().click();
  const screens = page.getByRole('tabpanel', { name: 'Pantallas' });
  await screens.getByRole('button', { name: /^Inicio/ }).click();
  await page.getByRole('tab', { name: 'Catálogo' }).click();
  await page.getByRole('button', { name: /extraer/i }).click();

  // It starts in a combination the library admits, so it is drawn.
  await page.getByRole('button', { name: 'Añadir Icon a la pantalla' }).click();
  const frame = page.frameLocator('iframe[title^="Vista previa de"]');
  await expect(frame.getByText('icon-nav-Home')).toBeVisible({ timeout: 30_000 });

  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  await inspector.getByRole('combobox', { name: 'name' }).selectOption('Help');
  await expect(frame.getByText('icon-action-Help')).toBeVisible();
  await expect(inspector.getByRole('combobox', { name: 'category' })).toHaveValue('action');

  // One step: a single undo brings both back.
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(frame.getByText('icon-nav-Home')).toBeVisible();
});

test('a double click on any text of a component edits the prop that holds it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Abrir Mini 32' }).first().click();
  const screens = page.getByRole('tabpanel', { name: 'Pantallas' });
  await screens.getByRole('button', { name: /^Inicio/ }).click();
  await page.getByRole('tab', { name: 'Catálogo' }).click();
  await page.getByRole('button', { name: /extraer/i }).click();
  await page.getByRole('button', { name: 'Añadir Field a la pantalla' }).click();

  // Two texts in one component: its label and, smaller, a hint.
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  await inspector.getByRole('button', { name: 'Asignar label' }).click();
  await inspector.getByRole('button', { name: 'Asignar hint' }).click();
  const hint = inspector.getByRole('textbox', { name: 'hint' });
  await hint.fill('una pista');
  await hint.press('Enter');
  const frame = page.frameLocator('iframe[title^="Vista previa de"]');
  await expect(frame.getByText('una pista')).toBeVisible({ timeout: 30_000 });

  // The hint is not the main text; double clicking it edits it, right where it is drawn.
  const drawn = await frame.getByText('una pista').boundingBox();
  if (!drawn) throw new Error('hint not laid out');
  await page.mouse.dblclick(drawn.x + drawn.width / 2, drawn.y + drawn.height / 2);
  const editor = page.getByRole('textbox', { name: 'Editar texto' });
  await expect(editor).toHaveValue('una pista');
  const box = await editor.boundingBox();
  expect(Math.abs((box?.y ?? 0) - drawn.y)).toBeLessThan(3);
  await editor.fill('otra pista');
  await editor.press('Enter');
  await expect(frame.getByText('otra pista')).toBeVisible();
  await expect(inspector.getByRole('textbox', { name: 'hint' })).toHaveValue('otra pista');
  await expect(inspector.getByRole('textbox', { name: 'label' })).toHaveValue('Field');
});
