import {expect, type APIRequestContext} from '@playwright/test';
import {workerTest} from './isolated-api';

export {expect};
export type {APIRequestContext, Locator, Page} from '@playwright/test';

// Archive totals and comparison groups span all reports. Parallel tests need
// independent archives, while both browser contexts in a test share one.
export const test = workerTest.extend({
  request: async ({request, baseURL, isolatedOrigin}, use) => {
    expect(baseURL).toBe(isolatedOrigin);
    const checkEmpty = async () => {
      const response = await request.get('/api/lab-reports');
      expect(response.status()).toBe(200);
      expect((await response.json()).reports).toEqual([]);
    };
    await checkEmpty();
    await use(request);
    await checkEmpty();
  },
});

// Only for teardown of a report created by this test. Never retry a conflict.
// The application and stale-delete tests send their own displayed revision.
export async function removeTestReport(request: APIRequestContext, path: string) {
  expect(path).toMatch(/^\/api\/lab-reports\/[a-f0-9]{32}$/);
  const response = await request.get('/api/lab-reports');
  expect(response.status()).toBe(200);
  const {reports} = await response.json();
  const report = reports.find((r: {id:string}) => path === '/api/lab-reports/'+r.id);
  if (!report) return request.delete(path);
  expect(report.revision).toMatch(/^[a-f0-9]{64}$/);
  return request.delete(path, {headers:{'X-Studio-Report-Revision':report.revision}});
}
