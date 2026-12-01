import { expect, test } from '@playwright/test';
import { hydrated } from './hydrated';

// The dev-only lab page of `@books/ui` (routed in preview builds, so e2e can reach it).
test.beforeEach(async ({ page }) => {
  await page.goto('/en/lab/ui');
  await hydrated(page);
});

test('the dropdown opens and moves with the keyboard and closes with Esc, focus back on its trigger', async ({ page }) => {
  const trigger = page.getByRole('button', { name: 'Options' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  // WAI-ARIA menu button: opening with Enter focuses the first item, arrows move between items
  await expect(page.getByRole('menuitem', { name: 'Share' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Duplicate' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
});

for (const side of ['bottom', 'right']) {
  test(`the sheet from the ${side} traps focus and closes with Esc, focus back on its trigger`, async ({ page }) => {
    const trigger = page.getByRole('button', { name: `Sheet from the ${side}` });
    await trigger.click();
    const sheet = page.getByRole('dialog', { name: 'About this Book' });
    await expect(sheet).toBeVisible();
    const inside = () => sheet.evaluate((el) => el.contains(document.activeElement));
    // three focusable controls inside (Write to us, Done, Close): more Tabs than that must wrap around;
    // Base UI moves focus from its edge guard back in on the next frame, hence the poll
    for (const key of ['Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
      await page.keyboard.press(key);
      await expect.poll(inside).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(trigger).toBeFocused();
  });
}

test('every control is at least 44×44, in the menu and the sheet too', async ({ page }) => {
  const atLeast44 = async (selector: string) => {
    // layout size, so the open animation's scale does not count
    const sizes = await page.locator(selector).evaluateAll((els) => els.map((el) => [(el as HTMLElement).offsetWidth, (el as HTMLElement).offsetHeight]));
    expect(sizes.length).toBeGreaterThan(0);
    for (const [width, height] of sizes) {
      expect(width).toBeGreaterThanOrEqual(44);
      expect(height).toBeGreaterThanOrEqual(44);
    }
  };
  await atLeast44('main button');
  await page.getByRole('button', { name: 'Options' }).click();
  await expect(page.getByRole('menu')).toBeVisible();
  await atLeast44('[role^=menuitem]');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await page.getByRole('button', { name: 'Sheet from the right' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await atLeast44('[role=dialog] button');
});
