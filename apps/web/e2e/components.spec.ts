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

  // On its frame, the component is renamed (the name dialog starts with the current one) and
  // marked as general.
  await label.click();
  await inspector.getByRole('button', { name: 'Acciones de componente' }).click();
  await page.getByRole('menuitem', { name: 'Renombrar componente' }).click();
  const renaming = page.getByRole('dialog', { name: 'Renombrar componente' });
  const newName = renaming.getByRole('textbox', { name: 'Nombre del componente' });
  await expect(newName).toHaveValue('OfferCard');
  await newName.fill('OfferTile');
  await newName.press('Enter');
  await expect(board.getByRole('button', { name: '◇ OfferTile · 1 uso' })).toBeVisible();
  await inspector.getByRole('button', { name: 'Acciones de componente' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Usar como general' }).click();
  await inspector.getByRole('button', { name: 'Acciones de componente' }).click();
  await expect(page.getByRole('menuitemcheckbox', { name: 'Usar como general' })).toBeChecked();
  await page.keyboard.press('Escape');
  await inspector.getByRole('button', { name: 'Acciones de componente' }).click();
  await page.getByRole('menuitem', { name: 'Renombrar componente' }).click();
  await newName.fill('OfferCard');
  await newName.press('Enter');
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

  // OfferCard has no instances now: its name is taken, and the message says why.
  await page
    .getByRole('list', { name: /^Árbol de nodos/ })
    .getByRole('button', { name: 'Chip', exact: true })
    .click();
  await inspector.getByRole('button', { name: 'Acciones de componente' }).click();
  await page.getByRole('menuitem', { name: 'Crear componente' }).click();
  const again = page.getByRole('dialog', { name: 'Crear componente' });
  await again.getByRole('textbox', { name: 'Nombre del componente' }).fill('OfferCard');
  await again.getByRole('textbox', { name: 'Nombre del componente' }).press('Enter');
  await expect(page.getByText('Ya existe un componente oculto con ese nombre')).toBeVisible();
});

test('a block dropped twice is one component, its hook moves there and its code shows', async ({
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

  // Save the Chip as a block, then add the block twice.
  await page.getByRole('tab', { name: 'Capas' }).click();
  await page
    .getByRole('list', { name: /^Árbol de nodos/ })
    .getByRole('button', { name: 'Chip', exact: true })
    .click();
  await page.getByRole('tab', { name: 'Bloques' }).click();
  const panel = page.getByRole('tabpanel', { name: 'Bloques' });
  const name = `Oferta${Date.now()}`;
  await panel.getByRole('textbox', { name: 'Nombre del bloque' }).fill(name);
  await panel.getByRole('button', { name: 'Guardar como bloque' }).click();
  await expect(page.getByText(`Bloque «${name}» guardado`)).toBeVisible();
  const add = panel.getByRole('button', { name: `Añadir ${name} a la pantalla` });
  await add.click();
  await add.click();
  const board = page.getByRole('region', { name: 'Lienzo del journey' });
  await expect(
    board.getByRole('button', { name: new RegExp(`^◇ ${name} · 2 usos$`) }),
  ).toBeVisible();
  await expect(board.getByRole('button', { name: /^◇ / })).toHaveCount(1);

  // A useState added to the screen moves to the component.
  await page.getByRole('tab', { name: 'Hooks' }).click();
  const hooks = page.getByRole('tabpanel', { name: 'Hooks' });
  await hooks.getByRole('searchbox').fill('useState');
  await hooks.getByRole('button', { name: 'Añadir useState a Inicio' }).click();
  const logic = page.getByRole('tabpanel', { name: 'Lógica' });
  await expect(logic.getByText('Hooks de la pantalla Inicio')).toBeVisible();
  await logic.getByRole('button', { name: 'Mover useState a…' }).click();
  await page.getByRole('menuitem', { name: name }).click();
  await expect(logic.getByRole('group', { name: 'useState' })).toHaveCount(0);

  // Its code is in the component's tab of «Ver código».
  await logic.getByRole('button', { name: 'Ver código de la pantalla' }).click();
  const dialog = page.getByRole('dialog', { name: 'Código de «Inicio»' });
  await dialog.getByRole('radio', { name: new RegExp(`^${name}$`, 'i') }).click();
  await expect(dialog.getByText(/useState\(/)).toBeVisible();
  await page.keyboard.press('Escape');

  // Selecting the component's frame shows where its hooks live.
  await board.getByRole('button', { name: /^◇ / }).click();
  await expect(logic.getByText(`Hooks del componente ${name}`, { exact: false })).toBeVisible();
  await expect(logic.getByRole('group', { name: 'useState' })).toBeVisible();
});
