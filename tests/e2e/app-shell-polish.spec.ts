import { expect, test } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

test('connection status stays inside the content area on mobile and desktop', async ({page, context}) => {
  await page.setViewportSize({width:320,height:740});
  await mockDashboardApi(page);
  await page.goto('/#nutrition-overview');
  const dock = page.locator('.navigation-dock');
  const banner = page.locator('.connectivity');
  await expect(dock.getByRole('tab', {name:'Prehrana'})).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', {name:'Dodaj unos · Ručak'})).toBeVisible();
  await context.setOffline(true);
  await expect(banner).toBeVisible();
  for (const [width, height] of [[320,740],[390,844],[1366,768]]) {
    await page.setViewportSize({width,height});
    await expect(page.locator('#app-content .connectivity')).toBeVisible();
    await expect(dock.getByRole('tab', {name:'Laboratorij'})).toBeInViewport({ratio:1});
  }
  await context.setOffline(false);
  await expect(banner).toHaveCount(0);
});

test('the diary defers recipe and inventory tools until their views open', async ({page}) => {
  await mockDashboardApi(page);
  const loaded: string[] = [];
  page.on('request', request => loaded.push(new URL(request.url()).pathname));
  await page.goto('/#nutrition-overview');
  await expect(page.getByRole('button', {name:'Dodaj unos · Ručak'})).toBeVisible();
  const deferred = (path: string) => /\/(?:AiRecipePreferences|AiIngredientSubstitution|RecipeCookingGuide|RecipeScalePreview|SavedRecipeNutrition|NutritionConsumption)-/.test(path);
  expect(loaded.filter(deferred)).toEqual([]);
  await page.goto('/#nutrition-ai-recipes');
  await expect.poll(() => loaded.some(path => path.includes('/AiRecipePreferences-'))).toBe(true);
});
