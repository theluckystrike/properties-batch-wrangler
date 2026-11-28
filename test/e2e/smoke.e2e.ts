import { browser, expect } from '@wdio/globals';
import { obsidianPage } from 'wdio-obsidian-service';
import { pluginId, reloadPlugin } from './load';

async function setPro(on: boolean): Promise<void> {
	await browser.executeObsidian(
		async ({ app }, id, value) => {
			interface Pro {
				opts: { http: unknown };
				refreshNow(): Promise<void>;
				signOut(): void;
			}
			const p = (app as unknown as { plugins: { plugins: Record<string, { pro: Pro }> } }).plugins.plugins[id]!;
			if (!value) {
				p.pro.signOut();
				return;
			}
			const reply = {
				status: 200,
				json: {
					data: {
						viewer: { login: 'demo-reader' },
						user: {
							sponsorshipForViewerAsSponsor: {
								isActive: true,
								isOneTimePayment: false,
								tier: { name: '$5 a month', monthlyPriceInCents: 500 },
							},
						},
					},
				},
			};
			p.pro.opts.http = () => Promise.resolve(reply);
			app.secretStorage.setSecret(`${id}-github-token`, `gho_${'0'.repeat(36)}`);
			await p.pro.refreshNow();
		},
		pluginId,
		on,
	);
}

describe(`${pluginId} smoke test`, function () {
	it('is enabled and reloads with no console errors', async function () {
		const state = await reloadPlugin(pluginId);
		expect(state).toEqual({ enabled: true, reloaded: true, errors: [] });
	});

	it('runs Free batch insert with preview and atomic vault.process write', async function () {
		await setPro(false);
		const notePath = 'Projects/FreeBatch.md';
		await obsidianPage.write(notePath, '---\ntitle: Free Batch\n---\n# Free batch\nBody content stays intact.\n');

		await browser.executeObsidianCommand(`${pluginId}:batch-wrangle-property`);
		await browser.$('.modal.pbw-single-modal').waitForExist({ timeout: 5000 });

		await browser.execute(() => {
			const modal = document.querySelector('.modal.pbw-single-modal');
			if (!modal) return;
			const inputs = Array.from(modal.querySelectorAll<HTMLInputElement>('input[type="text"]'));
			if (inputs[0]) {
				inputs[0].value = 'Projects';
				inputs[0].dispatchEvent(new Event('input'));
			}
			if (inputs[1]) {
				inputs[1].value = 'status';
				inputs[1].dispatchEvent(new Event('input'));
			}
			if (inputs[2]) {
				inputs[2].value = 'draft';
				inputs[2].dispatchEvent(new Event('input'));
			}
			const btns = Array.from(modal.querySelectorAll<HTMLButtonElement>('button'));
			btns.find((b) => b.textContent === 'Preview changes')?.click();
		});

		await browser.waitUntil(
			async () =>
				browser.execute(() =>
					(document.querySelector('.modal.pbw-single-modal .pbw-preview')?.textContent ?? '').includes(
						'Projects/FreeBatch.md',
					),
				),
			{ timeout: 5000, timeoutMsg: 'expected preview list to include Projects/FreeBatch.md' },
		);

		await browser.execute(() => {
			const btns = Array.from(document.querySelectorAll<HTMLButtonElement>('.modal.pbw-single-modal button'));
			btns.find((b) => b.textContent === 'Apply batch')?.click();
		});
		await browser.$('.modal.pbw-single-modal').waitForExist({ timeout: 5000, reverse: true });

		await browser.waitUntil(
			async () => {
				const content = await obsidianPage.read(notePath);
				return content.includes('status: draft') && content.includes('Body content stays intact.');
			},
			{ timeout: 5000, timeoutMsg: 'expected Free batch insert to update Projects/FreeBatch.md' },
		);
	});

	it('runs Pro multi-step pipeline with side-by-side diff preview and 1-click atomic undo', async function () {
		await setPro(true);
		const targetPath = 'Projects/PipelineTarget.md';
		const origContent = '---\npriority: "7"\nstatus: draft\n---\n# Pipeline target\n';
		await obsidianPage.write(targetPath, origContent);

		await browser.executeObsidianCommand(`${pluginId}:open-property-pipeline`);
		await browser.$('.modal.pbw-pipeline-modal').waitForExist({ timeout: 5000 });

		await browser.execute(() => {
			const modal = document.querySelector('.modal.pbw-pipeline-modal');
			if (!modal) return;
			const stepCard = modal.querySelector('.pbw-step-card');
			const kindSel = stepCard?.querySelector<HTMLSelectElement>('select');
			if (kindSel) {
				kindSel.value = 'type-cast';
				kindSel.dispatchEvent(new Event('change'));
			}
			const updatedCard = modal.querySelector('.pbw-step-card');
			const keyInput = updatedCard?.querySelector<HTMLInputElement>('input[type="text"]');
			if (keyInput) {
				keyInput.value = 'priority';
				keyInput.dispatchEvent(new Event('input'));
			}
			const btns = Array.from(modal.querySelectorAll<HTMLButtonElement>('button'));
			btns.find((b) => b.textContent === 'Dry-run diff preview')?.click();
		});

		await browser.waitUntil(
			async () =>
				browser.execute(() => Boolean(document.querySelector('.modal.pbw-pipeline-modal .pbw-diff-grid'))),
			{ timeout: 5000, timeoutMsg: 'expected side-by-side diff preview to render' },
		);

		const diffText = await browser.execute(
			() => document.querySelector('.modal.pbw-pipeline-modal .pbw-diff-list')?.textContent ?? '',
		);
		expect(diffText).toContain('Projects/PipelineTarget.md');
		expect(diffText).toContain('priority: 7');

		await browser.execute(() => {
			const btns = Array.from(document.querySelectorAll<HTMLButtonElement>('.modal.pbw-pipeline-modal button'));
			btns.find((b) => b.textContent === 'Apply pipeline')?.click();
		});
		await browser.$('.modal.pbw-pipeline-modal').waitForExist({ timeout: 5000, reverse: true });

		await browser.waitUntil(
			async () => (await obsidianPage.read(targetPath)).includes('priority: 7'),
			{ timeout: 5000, timeoutMsg: 'expected pipeline to cast priority to number' },
		);

		// 1-click atomic undo
		await browser.executeObsidianCommand(`${pluginId}:undo-last-batch`);
		await browser.waitUntil(
			async () => (await obsidianPage.read(targetPath)) === origContent,
			{ timeout: 5000, timeoutMsg: 'expected undo to restore original note content' },
		);

		await setPro(false);
	});

	it('opens the settings tab and renders controls cleanly without error', async function () {
		const settingsCheck = await browser.executeObsidian(async ({ app }, id) => {
			interface SettingApi {
				open(): void;
				openTabById(tabId: string): void;
				close(): void;
			}
			const setting = (app as unknown as { setting: SettingApi }).setting;
			const errors: string[] = [];
			const originalError = console.error;
			console.error = (...args: unknown[]) => {
				errors.push(args.map(String).join(' '));
				originalError(...args);
			};
			try {
				setting.open();
				setting.openTabById(id);
				await new Promise((r) => setTimeout(r, 350));
				const content = activeDocument.querySelector<HTMLElement>(
					'.modal.mod-settings .vertical-tab-content, .vertical-tab-content',
				);
				const text = content?.textContent ?? '';
				const controls = content?.querySelectorAll('input, select, button, .checkbox-container').length ?? 0;
				return {
					hasContent: Boolean(content),
					hasScopeSetting: text.includes('Default batch scope type'),
					hasStatusBarSetting: text.includes('Show status bar summary'),
					hasBatchSection: text.includes('Batch wrangle a property'),
					hasProSection: text.includes('Pro'),
					controlsCount: controls,
					errors,
				};
			} finally {
				console.error = originalError;
				setting.close();
			}
		}, pluginId);

		expect(settingsCheck.hasContent).toBe(true);
		expect(settingsCheck.hasScopeSetting).toBe(true);
		expect(settingsCheck.hasStatusBarSetting).toBe(true);
		expect(settingsCheck.hasBatchSection).toBe(true);
		expect(settingsCheck.hasProSection).toBe(true);
		expect(settingsCheck.controlsCount).toBeGreaterThanOrEqual(4);
		expect(settingsCheck.errors).toEqual([]);
	});
});
