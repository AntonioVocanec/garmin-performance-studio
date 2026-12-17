import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
for(const width of [390,1366]){
  test('ECG history, keyboard selection and return from Lab '+width,async({page})=>{
    await page.setViewportSize({width,height:width===390?844:768});
    const {ecgDetailRequests}=await mockDashboardApi(page);
    await page.goto('/#ecg-exams');
    await expect(page.locator('#dashboard-tab-performance')).toHaveAttribute('aria-selected','true');
    const panel=page.locator('#dashboard-view-performance #ecg-exams');
    await expect(panel).toBeVisible();
    await expect(page.locator('.quick-nav [href="#ecg-exams"]')).toHaveAttribute('aria-current','location');
    const readings=panel.locator('.ecg-reading-row');
    const chart=panel.locator('#ecg-waveform-chart canvas').first();
    await expect(readings).toHaveCount(2);
    await expect(readings.first()).toHaveAttribute('aria-pressed','true');
    await expect(panel.locator('#ecg-heart-rate')).toHaveText('58 bpm');
    await expect(panel.locator('#ecg-hrv')).toHaveText('203 ms');
    await expect(chart).toBeVisible();
    const day=await page.locator('#date').inputValue();
    await readings.last().press('Enter');
    await expect(panel.locator('#ecg-rhythm')).toHaveText('Neodređen zapis');
    await expect(panel.locator('#ecg-date')).toContainText('10. 10.');
    await expect(panel.locator('#ecg-heart-rate')).toHaveText('60 bpm');
    await expect(panel.locator('#ecg-hrv')).toHaveText('190 ms');
    await expect(readings.first()).toHaveAttribute('aria-pressed','false');
    await expect(readings.last()).toHaveAttribute('aria-pressed','true');
    await expect(readings.last()).toBeFocused();
    await expect(chart).toBeVisible();
    expect(ecgDetailRequests).toEqual(['ecg-0']);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    await page.locator('#dashboard-tab-lab').click();
    await expect(page.locator('#dashboard-view-lab #blood-labs')).toBeVisible();
    await expect(page.locator('#dashboard-view-lab #ecg-exams')).toHaveCount(0);
    await expect(page.locator('.quick-nav [href="#ecg-exams"]')).toBeHidden();
    await page.goBack();
    await expect(page).toHaveURL(/#ecg-exams$/);
    await expect(page.locator('#date')).toHaveValue(day);
    await expect(panel).toBeVisible();
    await expect(readings.last()).toHaveAttribute('aria-pressed','true');
    await expect(panel.locator('#ecg-heart-rate')).toHaveText('60 bpm');
    await expect(chart).toBeVisible();
    await readings.first().click();
    await expect(panel.locator('#ecg-heart-rate')).toHaveText('58 bpm');
    await expect(chart).toBeVisible();
    expect(ecgDetailRequests).toEqual(['ecg-0']);
  });
}
