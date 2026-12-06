import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, Modal, Notice, TFile } from 'obsidian-test-mocks/obsidian';
import PropertiesBatchWranglerPlugin from '../src/main';
import { SingleActionWrangleModal } from '../src/modals';
import { bindPro, proUpgradeUrl } from '../src/pro';
import { DEFAULT_SETTINGS, normalizeSettings, PropertiesBatchWranglerSettingTab } from '../src/settings';
import type { WranglerRecipe } from '../src/types';
import manifest from '../manifest.json';
import whatsNew from '../src/whats-new.json';

const plugins: PropertiesBatchWranglerPlugin[] = [];
afterEach(() => {
	for (const p of plugins.splice(0)) p.onunload();
	document.body.empty();
	vi.restoreAllMocks();
});

const proStub = (on: boolean) =>
	({
		isPro: () => on,
		getState: () => ({ status: on ? 'pro' : 'signed-out', lastAttemptAt: 0 }),
		hasToken: () => on,
		isChecking: () => false,
		config: {
			sponsorLogin: 'theluckystrike',
			oneTimeUsd: 15,
			minMonthlyUsd: 5,
			oneTimeMonths: 0,
			clientId: 'Ov23lic5UPGPZqhBlBGg',
			scope: 'read:user',
		},
		onChange: () => () => undefined,
		refresh: async () => undefined,
		refreshNow: async () => undefined,
		init: () => undefined,
		dispose: () => undefined,
		signOut: () => undefined,
	}) as never;

async function setup(files: Record<string, string> = {}, pro = false) {
	const app = App.createConfigured__({ files });
	const vaultAny = app.vault as unknown as {
		process?: (file: TFile, fn: (data: string) => string) => Promise<string>;
	};
	if (typeof vaultAny.process !== 'function') {
		vaultAny.process = async (file: TFile, fn: (data: string) => string): Promise<string> => {
			const current = await app.vault.read(file as never);
			const next = fn(current);
			if (next !== current) {
				await app.vault.modify(file as never, next);
			}
			return next;
		};
	}
	const plugin = new PropertiesBatchWranglerPlugin(app as never, manifest as never);
	plugins.push(plugin);
	const saved: Record<string, unknown> = {};
	plugin.loadData = vi.fn(async () => saved.data ?? null);
	plugin.saveData = vi.fn(async (data: unknown) => {
		saved.data = data;
	});
	await plugin.onload();
	plugin.pro = proStub(pro);
	bindPro(plugin.pro);
	const notices: string[] = [];
	vi.spyOn(Notice.prototype, 'constructor__').mockImplementation((m: DocumentFragment | string) => {
		notices.push(String(typeof m === 'string' ? m : m.textContent));
	});
	return { app, plugin, notices };
}

describe('settings and metadata', () => {
	it('normalizes settings and cleans malformed recipes', () => {
		const norm = normalizeSettings({
			defaultScopeType: 'tag',
			defaultScopeValue: '##Book ',
			showStatusBar: false,
			confirmBeforeWrite: false,
			recipes: [
				{
					id: 'r1',
					name: 'Clean books',
					scope: { type: 'tag', value: '#book' },
					filters: [{ key: 'rating', operator: 'exists' }],
					steps: [{ kind: 'type-cast', key: 'rating', targetType: 'number' }],
				},
			],
		});
		expect(norm.defaultScopeType).toBe('tag');
		expect(norm.defaultScopeValue).toBe('book');
		expect(norm.showStatusBar).toBe(false);
		expect(norm.confirmBeforeWrite).toBe(false);
		expect(norm.recipes).toHaveLength(1);
	});

	it('falls back to DEFAULT_SETTINGS when saved data is null', () => {
		const norm = normalizeSettings(null);
		expect(norm.defaultScopeType).toBe(DEFAULT_SETTINGS.defaultScopeType);
		expect(norm.showStatusBar).toBe(DEFAULT_SETTINGS.showStatusBar);
		expect(norm.recipes.length).toBeGreaterThanOrEqual(1);
	});

	it('has synced whats-new metadata and upgrade URL routing', () => {
		expect(whatsNew.version).toBe(manifest.version);
		expect(proUpgradeUrl('free-limit')).toBe('https://notemods.com/pro/go?p=properties-batch-wrangler&s=free-limit');
		expect(proUpgradeUrl('pipeline')).toBe('https://notemods.com/pro/go?p=properties-batch-wrangler&s=pipeline');
	});

	it('exposes setting definitions including Pro items', async () => {
		const { app, plugin } = await setup();
		const tab = new PropertiesBatchWranglerSettingTab(app as never, plugin);
		tab.plugin = plugin;
		const defs = tab.productSettingDefinitions() as Array<{ name?: string; heading?: string }>;
		expect(defs[0]?.name).toBe('Default batch scope type');
		expect(defs.some((d) => d.heading === 'Pipelines and automation (Pro)')).toBe(true);
	});
});

describe('free modal and contextual upgrade surface', () => {
	it('opens SingleActionWrangleModal, previews > 25 notes with contextual upgrade card, and applies 25 notes', async () => {
		const files: Record<string, string> = {};
		for (let i = 1; i <= 27; i++) {
			files[`Projects/Note-${i}.md`] = '---\ntitle: Item\n---\nBody\n';
		}
		const { app, plugin } = await setup(files, false);

		const modals: Modal[] = [];
		const origCtor = Modal.prototype.constructor__;
		vi.spyOn(Modal.prototype, 'constructor__').mockImplementation(function (this: Modal, ...args: unknown[]) {
			modals.push(this);
			return origCtor.apply(this, args as [never]);
		});

		plugin.openSingleActionModal('status');
		expect(modals).toHaveLength(1);
		const modal = modals[0] as unknown as {
			contentEl: HTMLElement;
			runPreview(): Promise<void>;
			runApply(): Promise<void>;
		};
		const el = modal.contentEl;

		const inputs = Array.from(el.querySelectorAll('input[type="text"]')) as HTMLInputElement[];
		inputs[0]!.value = 'Projects';
		inputs[0]!.dispatchEvent(new Event('input'));
		inputs[1]!.value = 'status';
		inputs[1]!.dispatchEvent(new Event('input'));
		inputs[2]!.value = 'draft';
		inputs[2]!.dispatchEvent(new Event('input'));

		await modal.runPreview();

		expect(el.querySelector('.pbw-summary')?.textContent).toContain('Matched 27 notes');
		const link = el.querySelector<HTMLAnchorElement>('.pbw-upgrade-link');
		expect(link?.getAttribute('href')).toBe('https://notemods.com/pro/go?p=properties-batch-wrangler&s=free-limit');
		expect(el.textContent).toContain('Free tier capped at 25 notes (2 more skipped)');
		expect(el.textContent).toContain('skipped (25-note free cap)');

		const applyBtn = Array.from(el.querySelectorAll('button')).find((b) => b.textContent === 'Apply batch');
		expect(applyBtn?.disabled).toBe(false);

		// Modifying form input invalidates stale preview and re-disables Apply batch
		inputs[2]!.value = 'active';
		inputs[2]!.dispatchEvent(new Event('input'));
		expect(applyBtn?.disabled).toBe(true);
		await modal.runPreview();
		expect(applyBtn?.disabled).toBe(false);

		await modal.runApply();
		let updatedCount = 0;
		for (let i = 1; i <= 27; i++) {
			const f = app.vault.getAbstractFileByPath(`Projects/Note-${i}.md`) as TFile;
			if ((await app.vault.read(f as never)).includes('status: active')) updatedCount++;
		}
		expect(updatedCount).toBe(25);
	});
});

describe('Pro gates, atomic writes, recipes, and undo stack', () => {
	it('blocks Pro pipeline, recipes, and undo for free users', async () => {
		const { plugin, notices } = await setup({}, false);
		plugin.openPipelineModal();
		plugin.openRecipesModal();
		expect(await plugin.undoLastBatch()).toBe(0);
		expect(notices.some((n) => n.includes('Multi-step property pipelines'))).toBe(true);
		expect(notices.some((n) => n.includes('Saved wrangler recipes'))).toBe(true);
		expect(notices.some((n) => n.includes('One-click batch undo'))).toBe(true);
	});

	it('applies batch atomically via vault.process and restores cleanly via undo stack', async () => {
		const origA = '---\nstatus: draft-v1\npriority: "2"\n---\n# A\n';
		const origB = '---\nstatus: draft-v2\npriority: "1"\n---\n# B\n';
		const { app, plugin } = await setup({ 'Projects/A.md': origA, 'Projects/B.md': origB }, true);

		const preview = await plugin.buildPreview(
			{ type: 'vault', value: '' },
			[{ key: 'status', operator: 'contains', value: 'draft' }],
			[
				{ kind: 'type-cast', key: 'priority', targetType: 'number' },
				{ kind: 'regex-replace', key: 'status', pattern: '^draft-v\\d+$', flags: 'i', replacement: 'active' },
			],
		);
		expect(preview.changedCount).toBe(2);

		const applied = await plugin.applyPreview(preview, 'Normalize drafts');
		expect(applied).toBe(2);
		expect(plugin.undoStack.size()).toBe(1);

		const fileA = app.vault.getAbstractFileByPath('Projects/A.md') as TFile;
		const fileB = app.vault.getAbstractFileByPath('Projects/B.md') as TFile;
		expect(await app.vault.read(fileA as never)).toContain('priority: 2');
		expect(await app.vault.read(fileB as never)).toContain('status: active');

		const restored = await plugin.undoLastBatch();
		expect(restored).toBe(2);
		expect(plugin.undoStack.size()).toBe(0);
		expect(await app.vault.read(fileA as never)).toBe(origA);
		expect(await app.vault.read(fileB as never)).toBe(origB);
	});

	it('skips files edited after a batch during undo so post-batch edits are never lost', async () => {
		const origA = '---\npriority: "3"\n---\n# A\n';
		const { app, plugin, notices } = await setup({ 'Projects/A.md': origA }, true);

		const preview = await plugin.buildPreview(
			{ type: 'vault', value: '' },
			[],
			[{ kind: 'type-cast', key: 'priority', targetType: 'number' }],
		);
		await plugin.applyPreview(preview, 'Cast priority');

		const fileA = app.vault.getAbstractFileByPath('Projects/A.md') as TFile;
		const postEdit = `${await app.vault.read(fileA as never)}\nManual edit after batch.`;
		await app.vault.modify(fileA as never, postEdit);

		const restored = await plugin.undoLastBatch();
		expect(restored).toBe(0);
		expect(await app.vault.read(fileA as never)).toBe(postEdit);
		expect(notices.some((n) => n.includes('skipped 1'))).toBe(true);
	});

	it('saves, edits in place via PipelineWrangleModal, displays regex errors, and deletes recipes', async () => {
		const { plugin } = await setup({ 'Projects/A.md': '---\nstatus: draft\n---\nBody\n' }, true);
		const initialCount = plugin.settings.recipes.length;
		const recipe: WranglerRecipe = {
			id: 'custom-1',
			name: 'Custom cleanup',
			scope: { type: 'vault', value: '' },
			filters: [],
			steps: [{ kind: 'delete', key: 'obsolete' }],
		};
		expect(await plugin.saveRecipe(recipe)).toBe(true);
		expect(plugin.settings.recipes).toHaveLength(initialCount + 1);

		const modals: Modal[] = [];
		const origCtor = Modal.prototype.constructor__;
		vi.spyOn(Modal.prototype, 'constructor__').mockImplementation(function (this: Modal, ...args: unknown[]) {
			modals.push(this);
			return origCtor.apply(this, args as [never]);
		});

		plugin.openPipelineModal(recipe);
		const pModal = modals[0] as unknown as {
			contentEl: HTMLElement;
			saveAsRecipe(): Promise<void>;
			runPreview(): Promise<void>;
		};
		// Re-saving preserves recipe id instead of duplicating
		await pModal.saveAsRecipe();
		expect(plugin.settings.recipes).toHaveLength(initialCount + 1);

		// Invalid regex error is displayed in dry-run preview
		plugin.openPipelineModal({
			id: 'bad-re',
			name: 'Bad regex',
			scope: { type: 'vault', value: '' },
			filters: [],
			steps: [{ kind: 'regex-replace', key: 'status', pattern: '[unclosed', flags: 'g', replacement: 'x' }],
		});
		const errModal = modals[1] as unknown as { contentEl: HTMLElement; runPreview(): Promise<void> };
		await errModal.runPreview();
		expect(errModal.contentEl.querySelector('.pbw-error-banner')?.textContent).toContain('Invalid regular expression');

		await plugin.deleteRecipe('custom-1');
		expect(plugin.settings.recipes).toHaveLength(initialCount);
	});

	it('skips files modified concurrently between preview and apply', async () => {
		const origA = '---\npriority: "3"\n---\n# A\n';
		const { app, plugin, notices } = await setup({ 'Projects/A.md': origA }, true);
		const preview = await plugin.buildPreview(
			{ type: 'vault', value: '' },
			[],
			[{ kind: 'type-cast', key: 'priority', targetType: 'number' }],
		);
		const fileA = app.vault.getAbstractFileByPath('Projects/A.md') as TFile;
		const concurrent = '---\npriority: "3"\n---\n# A\nEdited by sync.\n';
		await app.vault.modify(fileA as never, concurrent);

		const applied = await plugin.applyPreview(preview, 'Cast priority');
		expect(applied).toBe(0);
		expect(await app.vault.read(fileA as never)).toBe(concurrent);
		expect(notices.some((n) => n.includes('Skipped 1 note modified since preview'))).toBe(true);
	});

	it('renders RecipesModal and PropertyInventoryModal cleanly', async () => {
		const { plugin } = await setup({ 'Projects/A.md': '---\nstatus: draft\npriority: 2\n---\nBody\n' }, true);
		const modals: Modal[] = [];
		const origCtor = Modal.prototype.constructor__;
		vi.spyOn(Modal.prototype, 'constructor__').mockImplementation(function (this: Modal, ...args: unknown[]) {
			modals.push(this);
			return origCtor.apply(this, args as [never]);
		});

		plugin.openRecipesModal();
		expect(modals[0]?.contentEl.textContent).toContain('Saved wrangler recipes');
		expect(modals[0]?.contentEl.textContent).toContain('Normalize project dates and priority');

		await plugin.openPropertyInventoryModal();
		expect(modals[1]?.contentEl.textContent).toContain('Vault property inventory');
		expect(modals[1]?.contentEl.textContent).toContain('status (1)');
		expect(modals[1]?.contentEl.textContent).toContain('priority (1)');
	});

	it('keeps remaining undo snapshots on the stack if vault.process throws mid-undo', async () => {
		const origA = '---\npriority: "1"\n---\n# A\n';
		const origB = '---\npriority: "2"\n---\n# B\n';
		const { app, plugin } = await setup({ 'Projects/A.md': origA, 'Projects/B.md': origB }, true);

		const preview = await plugin.buildPreview(
			{ type: 'vault', value: '' },
			[],
			[{ kind: 'type-cast', key: 'priority', targetType: 'number' }],
		);
		await plugin.applyPreview(preview, 'Cast priority');
		expect(plugin.undoStack.size()).toBe(1);

		const origProcess = app.vault.process.bind(app.vault);
		let calls = 0;
		vi.spyOn(app.vault, 'process').mockImplementation(async (file, fn) => {
			calls++;
			if (calls === 2) throw new Error('disk busy');
			return origProcess(file, fn);
		});

		const restored = await plugin.undoLastBatch();
		expect(restored).toBe(1);
		expect(plugin.undoStack.size()).toBe(1);
		expect(plugin.undoStack.peek()?.files).toHaveLength(1);
	});

	it('skips unreadable notes in collectVaultNotes, exposes modal ARIA live regions, and cleans up on unload', async () => {
		const { app, plugin } = await setup(
			{
				'Projects/Good.md': '---\nstatus: draft\n---\n# Good\n',
				'Projects/Bad.md': '---\nstatus: draft\n---\n# Bad\n',
			},
			false,
		);

		const origCachedRead = app.vault.cachedRead.bind(app.vault);
		vi.spyOn(app.vault, 'cachedRead').mockImplementation(async (file) => {
			if (file.path === 'Projects/Bad.md') throw new Error('EACCES');
			return origCachedRead(file);
		});

		const notes = await plugin.collectVaultNotes({ type: 'folder', value: 'Projects' });
		expect(notes.map((n) => n.path)).toEqual(['Projects/Good.md']);

		const modal = new SingleActionWrangleModal(app, plugin, 'status');
		modal.onOpen();
		expect(modal.contentEl.querySelector('.pbw-preview')?.getAttribute('role')).toBe('status');
		expect(modal.contentEl.querySelector('.pbw-preview')?.getAttribute('aria-live')).toBe('polite');
		expect(modal.contentEl.querySelector('label[for="pbw-scope-input"]')).not.toBeNull();
		expect(modal.contentEl.querySelector('label[for="pbw-key-input"]')).not.toBeNull();

		modal.onClose();
		plugin.onunload();
		expect(plugin.pro).toBeNull();
	});
});
