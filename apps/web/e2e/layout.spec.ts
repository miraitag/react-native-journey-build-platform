import { expect, test, type APIRequestContext } from '@playwright/test';

const SERVICE = 'http://127.0.0.1:4318';
const ORIGIN = 'http://127.0.0.1:4174';

/** Turns the team rule "layout first" on or off in `rnjb.team.json`, as the team would. */
async function layoutFirst(request: APIRequestContext, on: boolean) {
  const { token } = await (
    await request.post(`${SERVICE}/v1/session`, { headers: { origin: ORIGIN } })
  ).json();
  const headers = { origin: ORIGIN, authorization: `Bearer ${token}` };
  const file = await (
    await request.get(`${SERVICE}/v1/workspace/file?path=rnjb.team.json`, { headers })
  ).json();
  const team = { ...JSON.parse(file.contents), rules: { layoutFirst: on } };
  const written = await request.put(`${SERVICE}/v1/workspace/file`, {
    headers,
    data: { path: 'rnjb.team.json', contents: `${JSON.stringify(team, null, 2)}\n` },
  });
  expect(written.ok()).toBe(true);
}

test.afterEach(async ({ request }) => layoutFirst(request, false));

test('a screen is laid out first: components only go inside the layout, and resize in proportion', async ({
  page,
  request,
}) => {
  await layoutFirst(request, true);
  await page.goto('/');
  await page.getByRole('button', { name: 'Abrir Mini 33' }).first().click();
  const screens = page.getByRole('tabpanel', { name: 'Pantallas' });
  await screens.getByRole('button', { name: /^Inicio/ }).click();
  await page.getByRole('tab', { name: 'Catálogo' }).click();
  await page.getByRole('button', { name: /extraer/i }).click();
  const catalog = page.getByRole('tabpanel', { name: 'Catálogo' });
  const frame = page.frameLocator('iframe[title^="Vista previa de"]');

  // Without a layout a component has nowhere to go, and the catalog says how to start.
  await expect(catalog.getByText(/^Primero construye el layout/)).toBeVisible();
  await page.getByRole('button', { name: 'Añadir Chip a la pantalla' }).click();
  await expect(
    page.getByRole('listitem').filter({ hasText: 'Primero construye el layout' }),
  ).toBeVisible();
  await expect(frame.getByText('chip-real-a')).toHaveCount(0);

  // The empty screen offers the usual layouts; each empty area says where to drop.
  await expect(page.getByText('Empieza por el layout')).toBeVisible();
  await page.getByRole('button', { name: 'Encabezado, contenido con scroll y pie' }).click();
  await expect(frame.getByText(/suelta aquí$/)).toHaveCount(3, { timeout: 30_000 });
  await expect(page.getByText('Empieza por el layout')).toBeHidden();
  await expect(catalog.getByText(/^Primero construye el layout/)).toBeHidden();

  // The scroll takes the room the header and the footer leave.
  const overlay = page.locator('iframe[title^="Vista previa de"] + div');
  const content = overlay.locator('> button[aria-label="Contenido"]');
  const header = overlay.locator('> button[aria-label="Encabezado"]');
  const [contentBox, headerBox] = [await content.boundingBox(), await header.boundingBox()];
  expect(contentBox?.height ?? 0).toBeGreaterThan((headerBox?.height ?? 0) * 3);

  // Now the component has a place: inside the content.
  await page.getByRole('button', { name: 'Añadir Chip a la pantalla' }).dragTo(content);
  await expect(frame.getByText('chip-real-a')).toBeVisible();
  await expect(frame.getByText(/suelta aquí$/)).toHaveCount(2);

  // Rows and columns are always in the catalog, with the safe area and the scroll.
  for (const name of ['Área segura', 'Scroll', 'Fila', 'Columna'])
    await expect(
      catalog.getByRole('button', { name: `Añadir ${name} a la pantalla` }),
    ).toBeVisible();

  // The corner of the selection scales it in proportion.
  const chip = overlay.locator('> button[aria-label="Chip"]');
  const before = await chip.boundingBox();
  const handle = await page.getByRole('button', { name: 'Redimensionar Chip' }).boundingBox();
  if (!before || !handle) throw new Error('chip not laid out');
  const [x, y] = [handle.x + handle.width / 2, handle.y + handle.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - before.width / 2, y, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(async () => (await chip.boundingBox())?.width ?? 0)
    .toBeCloseTo(before.width / 2, -1);
  expect((await chip.boundingBox())?.height ?? 0).toBeCloseTo(before.height / 2, -1);

  // The grid: every container outlined on the phone, with a tag to select it and to grab it by.
  for (const name of ['SafeAreaView', 'Encabezado', 'Contenido', 'Pie'])
    await expect(page.getByRole('button', { name: `Mover ${name}` })).toBeVisible();

  // A row dragged from the Layout section to the top edge of the header goes before it.
  await page
    .getByRole('button', { name: 'Añadir Fila a la pantalla' })
    .dragTo(header, { targetPosition: { x: 200, y: 2 } });
  await page.getByRole('tab', { name: 'Capas' }).click();
  const rows = page.getByRole('list', { name: /^Árbol de nodos/ }).getByRole('listitem');
  const names = async () => (await rows.allInnerTexts()).map((text) => text.split('\n')[0]);
  await expect
    .poll(names)
    .toEqual(['View', 'SafeAreaView', 'Fila', 'Encabezado', 'Contenido', 'Chip', 'Pie']);

  // Grabbed by its tag, the footer moves above the header; Layers follows.
  await page
    .getByRole('button', { name: 'Mover Pie' })
    .dragTo(header, { targetPosition: { x: 200, y: 2 } });
  await expect
    .poll(names)
    .toEqual(['View', 'SafeAreaView', 'Fila', 'Pie', 'Encabezado', 'Contenido', 'Chip']);

  // A container is resized freely: dragged taller, it keeps its width.
  await page.getByRole('button', { name: 'Mover Encabezado' }).click();
  const tall = await header.boundingBox();
  const corner = await page.getByRole('button', { name: 'Redimensionar Encabezado' }).boundingBox();
  if (!tall || !corner) throw new Error('header not laid out');
  await page.mouse.move(corner.x + 3, corner.y + 3);
  await page.mouse.down();
  await page.mouse.move(corner.x + 3, corner.y + 43, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(async () => (await header.boundingBox())?.height ?? 0)
    .toBeCloseTo(tall.height + 40, -1);
  expect((await header.boundingBox())?.width ?? 0).toBeCloseTo(tall.width, 0);
  await page.screenshot({
    path: process.env.RNJB_SHOTS ? `${process.env.RNJB_SHOTS}/grid.png` : undefined,
  });

  await page.getByRole('button', { name: 'Retícula' }).click();
  await expect(page.getByRole('button', { name: 'Mover Encabezado' })).toBeHidden();
  await page.getByRole('button', { name: 'Retícula' }).click();

  // Size fields, typed freely and written to the layout of the .rnjb: a percentage of the
  // container, pixels or fill.
  await page.getByRole('button', { name: 'Mover Encabezado' }).click();
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const alto = inspector.getByRole('textbox', { name: 'Alto' });
  const ancho = inspector.getByRole('textbox', { name: 'Ancho' });
  const safeArea = overlay.locator('> button[aria-label="SafeAreaView"]');
  await alto.fill('25%');
  await alto.press('Enter');
  await expect(alto).toHaveValue('25%');
  await expect
    .poll(
      async () =>
        ((await header.boundingBox())?.height ?? 0) / ((await safeArea.boundingBox())?.height ?? 1),
    )
    .toBeCloseTo(0.25, 2);
  await ancho.fill('50 %');
  await ancho.press('Enter');
  await expect(ancho).toHaveValue('50%');
  await expect
    .poll(
      async () =>
        ((await header.boundingBox())?.width ?? 0) / ((await safeArea.boundingBox())?.width ?? 1),
    )
    .toBeCloseTo(0.5, 2);
  await ancho.fill('120px');
  await ancho.press('Enter');
  await expect(ancho).toHaveValue('120');
  // Not a size: nothing changes, and the reason is shown.
  await alto.fill('grande');
  await alto.press('Enter');
  await expect(page.getByText('«grande» no es una medida').first()).toBeVisible();
  await expect(alto).toHaveValue('25%');
  // Fill: flex 1 along the column, the fixed height goes away.
  await alto.fill('llenar');
  await alto.press('Enter');
  await expect(alto).toHaveValue('llenar');
  await inspector.getByRole('tab', { name: 'Layout' }).click();
  await expect(inspector.getByRole('textbox', { name: 'height', exact: true })).toHaveValue('');
  await expect(inspector.getByRole('textbox', { name: 'flex', exact: true })).toHaveValue('1');
  await expect(page.getByRole('radio', { name: '%' })).toHaveCount(0);

  // The size options are all offered, whatever the field holds.
  await page.getByRole('button', { name: 'Opciones de Ancho' }).click();
  await page.getByRole('menuitem', { name: '75%' }).click();
  await expect(ancho).toHaveValue('75%');

  // Alignment of a scrolling content: laid out by its content, as React Native requires.
  await page.getByRole('button', { name: 'Mover Contenido' }).click();
  await inspector.getByRole('button', { name: 'Alinear en medio, al centro' }).click();
  await expect(
    inspector.getByRole('button', { name: 'Alinear en medio, al centro' }),
  ).toHaveAttribute('aria-pressed', 'true');
  const chipBox = overlay.locator('> button[aria-label="Chip"]');
  await expect
    .poll(async () => {
      const [inner, outer] = [await chipBox.boundingBox(), await content.boundingBox()];
      return (
        (inner?.x ?? 0) + (inner?.width ?? 0) / 2 - ((outer?.x ?? 0) + (outer?.width ?? 0) / 2)
      );
    })
    .toBeCloseTo(0, 0);
  await inspector.getByRole('combobox', { name: 'Distribución' }).selectOption('space-between');
  await inspector.getByRole('tab', { name: 'Layout' }).click();
  await expect(
    inspector.getByRole('combobox', { name: 'justifyContent', exact: true }),
  ).toHaveValue('space-between');
  await expect(inspector.getByRole('combobox', { name: 'alignItems', exact: true })).toHaveValue(
    'center',
  );

  // Dragged far past the screen, the row stops at its parent: the corner is never lost.
  await page.getByRole('button', { name: 'Mover Fila' }).click();
  const row = overlay.locator('> button[aria-label="Fila"]');
  const screenBox = await overlay.boundingBox();
  const grab = async () => {
    const box = await page.getByRole('button', { name: 'Redimensionar Fila' }).boundingBox();
    if (!box) throw new Error('row corner not laid out');
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  let from = await grab();
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 2000, from.y + 2000, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(async () => {
      const box = await row.boundingBox();
      return (box?.x ?? 0) + (box?.width ?? 0);
    })
    .toBeLessThanOrEqual((screenBox?.x ?? 0) + (screenBox?.width ?? 0) + 1);
  await expect(page.getByRole('button', { name: 'Redimensionar Fila' })).toBeInViewport();
  await page.getByRole('button', { name: 'Deshacer' }).click();

  // Smart guides: 2 px short of the middle of the screen, the edge is drawn to it.
  from = await grab();
  const middle = (screenBox?.x ?? 0) + (screenBox?.width ?? 0) / 2;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(middle - 2, from.y, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(async () => {
      const box = await row.boundingBox();
      return (box?.x ?? 0) + (box?.width ?? 0);
    })
    .toBeCloseTo(middle, 0);
});
