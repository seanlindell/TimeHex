import { resolve } from "node:path";
import type { Bucket } from "../shared/types/service/Bucket";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./support/fixtures";

test('Toggl CSV upload, map, preview, confirm, retry @mobile', async ({ page, nav }) => {
    await nav.open('/settings');
    await page.getByRole('link', { name: 'Import from Toggl' }).click();
    await expect(page.getByRole('heading', { name: 'Import from Toggl' })).toBeVisible();
    await page.getByLabel('Toggl CSV file').setInputFiles(resolve('test/fixtures/toggl-detailed.csv'));
    await page.getByRole('button', { name: 'Upload and map' }).click();
    await expect(page.getByRole('heading', { name: 'Map projects and tags' })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    for (const [name, code] of [['Personal', 'PER'], ['Website', 'WEB'], ['deep work', 'DEEP'], ['planning', 'PLAN'], ['review', 'REV']]) {
        await page.getByLabel(`Code for ${name}`, { exact: true }).fill(code!);
    }
    await page.getByRole('button', { name: 'Review import' }).click();
    await expect(page.getByRole('heading', { name: 'Confirm import', exact: true })).toBeVisible();
    await expect(page.getByText('2 entries ready.', { exact: false })).toBeVisible();
    const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
    expect(scan.violations).toEqual([]);
    await page.getByRole('checkbox', { name: 'I reviewed the timezone' }).check();
    await page.getByRole('button', { name: 'Confirm import', exact: true }).click();
    await expect(page.getByText('2 entries imported. 0 duplicate rows skipped.')).toBeVisible();
    const buckets = await (await page.request.get('/api/bucket/all')).json() as Bucket[];
    const website = buckets.find(bucket => bucket.Name === 'Website')!;
    const edited = await page.request.post('/api/bucket/edit', { data: { id: website.Id, name: 'Renamed after import', code: website.Code, color: website.Color } });
    expect((await edited.json()).Success).toBe(true);
    await page.getByRole('button', { name: 'Import another file' }).click();
    await page.getByLabel('Toggl CSV file').setInputFiles(resolve('test/fixtures/toggl-detailed.csv'));
    await page.getByRole('button', { name: 'Upload and map' }).click();
    await expect(page.getByRole('heading', { name: 'Map projects and tags' })).toBeVisible();
    await expect(page.getByText('Website: already imported; no mapping needed.')).toBeVisible();
    await expect(page.getByLabel('Code for Website', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Review import' }).click();
    await expect(page.getByText('0 entries ready. 2 duplicate rows will be skipped.', { exact: false })).toBeVisible();
    await page.getByRole('checkbox', { name: 'I reviewed the timezone' }).check();
    await page.getByRole('button', { name: 'Confirm import', exact: true }).click();
    await expect(page.getByText('0 entries imported. 2 duplicate rows skipped.')).toBeVisible();
});


test('Toggl mappings offer soft-deleted buckets @mobile', async ({ page, nav, api }) => {
    const bucket = await api.createBucket({ name: 'Archived import target' });
    await nav.open('/settings');
    const removed = await page.request.post('/api/bucket/delete', { data: { id: bucket.Id } });
    expect((await removed.json()).Success).toBe(true);
    await page.getByRole('link', { name: 'Import from Toggl' }).click();
    await page.getByLabel('Toggl CSV file').setInputFiles({ name: 'toggl.csv', mimeType: 'text/csv', buffer: Buffer.from('Project,Start date,Start time,End date,End time\nDifferent source project,2024-01-01,09:00,2024-01-01,10:00') });
    await page.getByRole('button', { name: 'Upload and map' }).click();
    await expect(page.getByRole('heading', { name: 'Map projects and tags' })).toBeVisible();
    await page.getByRole('combobox', { name: 'Different source project', exact: true }).click();
    await page.getByRole('option', { name: `${bucket.Code} ${bucket.Name} (deleted)` }).click();
    await page.getByRole('button', { name: 'Review import' }).click();
    await expect(page.getByRole('heading', { name: 'Confirm import', exact: true })).toBeVisible();
});
