import { expect, test } from '@playwright/test';

/** §7.5: «Guardar como bloque» writes a blocks pack; the block is then added as one unit. */
test('a selection saved as a block can be added again as one unit', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Abrir Mini 06' }).first().click();
  const screens = page.getByRole('tabpanel', { name: 'Pantallas' });
  await screens.getByRole('button', { name: /^Inicio/ }).click();
  await page.getByRole('tab', { name: 'Catálogo' }).click();
  await page.getByRole('button', { name: /extraer/i }).click();
  const add = page.getByRole('button', { name: 'Añadir Chip a la pantalla' });
  await add.click();
  await add.click();

  await page.getByRole('tab', { name: 'Capas' }).click();
  const tree = page.getByRole('list', { name: /^Árbol de nodos/ });
  const chips = tree.getByRole('button', { name: 'Chip', exact: true });
  await chips.nth(0).click();
  await chips.nth(1).click({ modifiers: ['Shift'] });

  await page.getByRole('tab', { name: 'Bloques' }).click();
  const panel = page.getByRole('tabpanel', { name: 'Bloques' });
  const name = `Par ${Date.now()}`;
  await panel.getByRole('textbox', { name: 'Nombre del bloque' }).fill(name);
  await panel.getByRole('button', { name: 'Guardar como bloque' }).click();
  await expect(page.getByText(`Bloque «${name}» guardado`)).toBeVisible();

  // Adding it inserts an instance of the block's component, not a copy of its nodes.
  await panel.getByRole('button', { name: `Añadir ${name} a la pantalla` }).click();
  await expect(
    page
      .getByRole('region', { name: 'Lienzo del journey' })
      .getByRole('button', { name: /^◇ Par\d+ · 1 uso$/ }),
  ).toBeVisible();
  await page.getByRole('tab', { name: 'Capas' }).click();
  await expect(chips).toHaveCount(2);

  // The block itself can be renamed and deleted from its menu; deleting can be undone.
  await page.getByRole('tab', { name: 'Bloques' }).click();
  await panel.getByRole('button', { name: `Acciones de ${name}` }).click();
  await page.getByRole('menuitem', { name: 'Renombrar' }).click();
  const renamed = `${name} bis`;
  await panel.getByRole('textbox', { name: 'Renombrar' }).fill(renamed);
  await page.keyboard.press('Enter');
  const added = panel.getByRole('button', { name: `Añadir ${renamed} a la pantalla` });
  await expect(added).toBeVisible();

  await panel.getByRole('button', { name: `Acciones de ${renamed}` }).click();
  await page.getByRole('menuitem', { name: 'Eliminar' }).click();
  await expect(added).toBeHidden();
  await page
    .getByRole('listitem')
    .filter({ hasText: `Bloque «${renamed}» eliminado` })
    .getByRole('button', { name: 'Deshacer' })
    .click();
  await expect(added).toBeVisible();
});
