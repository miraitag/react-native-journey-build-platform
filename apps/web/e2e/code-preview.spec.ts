import { expect, test } from '@playwright/test';

test('the screen code shows where each hook is declared and read', async ({ page }) => {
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

  await page.getByRole('tab', { name: 'Hooks' }).click();
  const hooks = page.getByRole('tabpanel', { name: 'Hooks' });
  await hooks.getByRole('searchbox').fill('useState');
  await hooks.getByRole('button', { name: 'Añadir useState a Inicio' }).click();
  const state = page
    .getByRole('tabpanel', { name: 'Lógica' })
    .getByRole('group', { name: 'useState' });
  await state.getByRole('combobox', { name: 'Tipo de initial' }).selectOption('number');
  const initial = state.getByRole('textbox', { name: 'initial de useState' });
  await initial.fill('0');
  await initial.press('Enter');
  const name = state.getByRole('textbox', { name: 'Nombre del resultado de useState' });
  await name.fill('count');
  await name.press('Enter');

  // The Chip reads count, connected from the inspector.
  await page.getByRole('tab', { name: 'Capas' }).click();
  await page
    .getByRole('list', { name: /^Árbol de nodos/ })
    .getByRole('button', { name: 'Chip', exact: true })
    .click();
  await page
    .getByRole('complementary', { name: 'Inspector' })
    .getByRole('button', { name: 'Conectar label a un hook o campo' })
    .click();
  await page.getByRole('menuitem', { name: /count/ }).click();

  // Layers lists count as a layer of the screen's logic, with the nodes that use it.
  const logicLayers = page.getByRole('group', { name: 'En esta pantalla' });
  await expect(logicLayers.getByTitle('Nodos que usan su resultado: 1')).toBeVisible();
  await logicLayers.getByTitle('Configurar useState en Lógica').hover();
  await logicLayers.getByRole('button', { name: 'Ver count en el código' }).click();

  const dialog = page.getByRole('dialog', { name: 'Código de «Inicio»' });
  await expect(dialog.getByRole('radio', { name: 'Pantalla' })).toBeChecked();
  await expect(dialog.getByText('const [count, setCount] = useState(0);')).toBeVisible();
  await expect(dialog.getByText('<Chip label={count} />')).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: /count\s*línea \d+ · usos en la pantalla: 1/ }),
  ).toBeVisible();
});
