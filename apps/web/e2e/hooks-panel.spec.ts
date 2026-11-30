import { expect, test } from '@playwright/test';

test('hooks are listed by library and dragged onto a screen of the board', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Abrir Mini 16' }).first().click();
  const screens = page.getByRole('tabpanel', { name: 'Pantallas' });
  await screens.getByRole('button', { name: /^Inicio/ }).click();

  await page.getByRole('tab', { name: 'Hooks' }).click();
  const panel = page.getByRole('tabpanel', { name: 'Hooks' });
  const react = panel.getByRole('region', { name: 'react', exact: true });
  await expect(react.getByText('integrado')).toBeVisible();
  await expect(panel.getByRole('region', { name: '@react-navigation/native' })).toBeVisible();

  await panel.getByRole('searchbox', { name: 'Buscar hooks' }).fill('useWindow');
  const hook = panel.getByRole('listitem').filter({ hasText: 'useWindowDimensions' });
  await expect(hook).toContainText('Ancho, alto y escala');
  // The frame body lies under its label; the drop layer only exists once the drag starts.
  const label = await page
    .getByRole('button', { name: /^Inicio/ })
    .last()
    .boundingBox();
  if (!label) throw new Error('no frame label');
  await hook.hover();
  await page.mouse.down();
  await page.mouse.move(label.x + 40, label.y + label.height + 120, { steps: 8 });
  await page.mouse.move(label.x + 44, label.y + label.height + 124, { steps: 2 });
  await page.mouse.up();

  // Dropping opens Logic on the new hook and says where it went.
  const logic = page.getByRole('tabpanel', { name: 'Lógica' });
  await expect(logic.getByRole('group', { name: 'useWindowDimensions' })).toBeVisible();
  await expect(page.getByText('useWindowDimensions añadido a «Inicio»')).toBeVisible();
  await expect(logic.getByLabel('Código que se generará')).toHaveText(
    'const windowdimensionsResult = useWindowDimensions();',
  );

  // A hook with parameters asks for each one; the generated call follows.
  await page.getByRole('tab', { name: 'Hooks' }).click();
  await panel.getByRole('searchbox', { name: 'Buscar hooks' }).fill('useState');
  await panel.getByRole('button', { name: 'Añadir useState a Inicio' }).click();
  const state = logic.getByRole('group', { name: 'useState' });
  // Each argument says what it is; the editor writes the code, quotes included.
  await state.getByRole('combobox', { name: 'Tipo de initial' }).selectOption('number');
  const initial = state.getByRole('textbox', { name: 'initial de useState' });
  await initial.fill('0');
  await initial.press('Enter');
  const name = state.getByRole('textbox', { name: 'Nombre del resultado de useState' });
  await name.fill('count');
  await name.press('Enter');
  await expect(state.getByLabel('Código que se generará')).toHaveText(
    'const [count, setCount] = useState(0);',
  );
  await state.getByRole('combobox', { name: 'Tipo de initial' }).selectOption('text');
  await initial.fill('hola');
  await initial.press('Enter');
  await expect(state.getByLabel('Código que se generará')).toHaveText(
    'const [count, setCount] = useState("hola");',
  );

  // Closed, so both rows fit on screen for the drag.
  await state.getByRole('button', { expanded: true }).click();
  await logic
    .getByRole('group', { name: 'useWindowDimensions' })
    .getByRole('button', { expanded: true })
    .click();
  // Dragged above useWindowDimensions, useState now runs first.
  const dragOnto = async (
    from: ReturnType<typeof page.locator>,
    to: ReturnType<typeof page.locator>,
  ) => {
    const box = await to.boundingBox();
    if (!box) throw new Error('no drop target');
    await from.hover();
    await page.mouse.down();
    await page.mouse.move(box.x + 30, box.y + 4, { steps: 6 });
    await page.mouse.move(box.x + 32, box.y + 3, { steps: 2 });
    await page.mouse.up();
  };
  const groups = logic
    .getByRole('group')
    .filter({ has: page.getByTitle('Arrastra para cambiar el orden') });
  await dragOnto(
    state.getByTitle('Arrastra para cambiar el orden'),
    logic.getByRole('group', { name: 'useWindowDimensions' }),
  );
  await expect(groups.first()).toHaveAccessibleName('useState');

  // Layers lists the screen's hooks, reorders them by dragging and opens them in Logic.
  await page.getByRole('tab', { name: 'Capas' }).click();
  const onScreen = page.getByRole('group', { name: 'En esta pantalla' });
  const windowRow = onScreen.getByTitle('Configurar useWindowDimensions en Lógica');
  await expect(onScreen.getByTitle('Configurar useState en Lógica')).toBeVisible();
  await dragOnto(windowRow, onScreen.getByTitle('Configurar useState en Lógica'));
  await windowRow.click();
  await expect(groups.first()).toHaveAccessibleName('useWindowDimensions');

  await logic.getByRole('button', { name: 'Quitar useWindowDimensions' }).click();
  await expect(logic.getByRole('group', { name: 'useWindowDimensions' })).toHaveCount(0);
});
