import { getAllTags, Notice, Plugin, TFile } from 'obsidian';
import type { SponsorsManager } from './license/index';
import { WHAT_PRO_TITLE, createGitHubSponsors, type WhatProModal } from './license/github-obsidian';
import { setupHello } from './hello/index';
import WHATS_NEW from './whats-new.json';
import { PipelineWrangleModal, SingleActionWrangleModal } from './modals';
import { PropertyInventoryModal, RecipesModal } from './secondary-modals';
import { bindPro, bindWhatPro, isPro, onProChange, proNotice, SPONSORS } from './pro';
import { DEFAULT_SETTINGS, normalizeSettings, PropertiesBatchWranglerSettingTab } from './settings';
import type {
	BatchWranglePreview,
	NoteInput,
	NoteScope,
	PipelineStep,
	PropertiesBatchWranglerSettings,
	PropertyFilter,
	UndoFileSnapshot,
	WranglerRecipe,
} from './types';
import { UndoStack } from './undo';
import { openWhatPro } from './what-pro';
import { buildPropertyInventory, normalizeFolderPrefix, normalizeTag, planBatchWrangle } from './wrangler';

const PRO_TICK_MS = 6 * 60 * 60 * 1000;

export default class PropertiesBatchWranglerPlugin extends Plugin {
	settings: PropertiesBatchWranglerSettings = normalizeSettings(DEFAULT_SETTINGS);
	pro: SponsorsManager | null = null;
	readonly undoStack = new UndoStack();
	private settingTab: PropertiesBatchWranglerSettingTab | null = null;
	private statusBarEl: HTMLElement | null = null;

	async onload(): Promise<void> {
		setupHello(this, WHATS_NEW);
		await this.loadSettings();

		const pro = createGitHubSponsors(this.app, this.manifest.id, SPONSORS, this);
		pro.init();
		this.pro = pro;
		bindPro(pro);
		bindWhatPro(() => this.openWhatPro());
		this.register(
			onProChange(() => {
				this.updateSettingTab();
				this.refreshStatusBar();
			}),
		);

		this.settingTab = new PropertiesBatchWranglerSettingTab(this.app, this);
		this.addSettingTab(this.settingTab);

		this.statusBarEl = this.addStatusBarItem();
		this.statusBarEl.addClass('pbw-status-bar');
		this.statusBarEl.setAttr('role', 'button');
		this.statusBarEl.setAttr('tabindex', '0');
		this.statusBarEl.setAttr('aria-label', 'Batch wrangle a property');
		this.registerDomEvent(this.statusBarEl, 'click', () => {
			this.openSingleActionModal();
		});
		this.registerDomEvent(this.statusBarEl, 'keydown', (evt: KeyboardEvent) => {
			if (evt.key === 'Enter' || evt.key === ' ') {
				evt.preventDefault();
				this.openSingleActionModal();
			}
		});
		this.refreshStatusBar();

		this.addRibbonIcon('sliders-horizontal', 'Batch wrangle a property', () => {
			this.openSingleActionModal();
		});

		this.addCommand({
			id: 'batch-wrangle-property',
			name: 'Batch wrangle a property',
			callback: () => {
				this.openSingleActionModal();
			},
		});
		this.addCommand({
			id: 'inspect-property-inventory',
			name: 'Inspect vault property inventory',
			callback: () => {
				void this.openPropertyInventoryModal();
			},
		});
		this.addCommand({
			id: 'unlimited-vault-batch',
			name: 'Run unlimited vault-wide batch',
			callback: () => {
				this.openUnlimitedVaultBatch();
			},
		});
		this.addCommand({
			id: 'open-property-pipeline',
			name: 'Open multi-step property pipeline',
			callback: () => {
				this.openPipelineModal();
			},
		});
		this.addCommand({
			id: 'open-wrangler-recipes',
			name: 'Manage saved wrangler recipes',
			callback: () => {
				this.openRecipesModal();
			},
		});
		this.addCommand({
			id: 'undo-last-batch',
			name: 'Undo last batch',
			callback: () => {
				void this.undoLastBatch();
			},
		});
		this.addCommand({ id: 'what-pro-adds', name: WHAT_PRO_TITLE, callback: () => this.openWhatPro() });

		this.registerInterval(
			window.setInterval(() => {
				void this.pro?.refresh();
			}, PRO_TICK_MS),
		);
	}

	onunload(): void {
		this.statusBarEl = null;
		this.settingTab = null;
		this.pro?.dispose();
		this.pro = null;
		bindPro(null);
		bindWhatPro(null);
	}

	isProActive(): boolean {
		return isPro();
	}

	needPro(feature: string): boolean {
		if (this.isProActive()) return true;
		proNotice(`${feature} is a Pro feature.`);
		return false;
	}

	openWhatPro(): WhatProModal {
		return openWhatPro(this.app, this.pro, this.manifest.id, this.manifest.name);
	}

	async loadSettings(): Promise<void> {
		const raw = (await this.loadData()) as Partial<PropertiesBatchWranglerSettings> | null;
		this.settings = normalizeSettings(raw);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	async setSetting(key: string, value: unknown): Promise<void> {
		const next: Partial<PropertiesBatchWranglerSettings> = {
			...this.settings,
			[key]: value,
		};
		this.settings = normalizeSettings(next);
		await this.saveSettings();
		this.refreshStatusBar();
	}

	private updateSettingTab(): void {
		const tab = this.settingTab as { update?: () => void } | null;
		if (tab && typeof tab.update === 'function') {
			tab.update();
		}
	}

	refreshStatusBar(): void {
		if (!this.statusBarEl) return;
		if (!this.settings.showStatusBar) {
			this.statusBarEl.setText('');
			this.statusBarEl.hide();
			return;
		}
		this.statusBarEl.show();
		const undoCount = this.isProActive() ? this.undoStack.size() : 0;
		this.statusBarEl.setText(undoCount > 0 ? `Properties: ${undoCount} undo` : 'Properties: ready');
	}

	async collectVaultNotes(scope?: NoteScope): Promise<NoteInput[]> {
		const files = this.app.vault.getMarkdownFiles();
		const folderPrefix =
			scope && scope.type === 'folder' ? normalizeFolderPrefix(scope.value).toLowerCase() : '';
		const targetTag = scope && scope.type === 'tag' ? normalizeTag(scope.value) : '';
		const vaultRead = (file: TFile): Promise<string> =>
			typeof this.app.vault.cachedRead === 'function'
				? this.app.vault.cachedRead(file)
				: this.app.vault.read(file);

		const notes: NoteInput[] = [];
		for (const file of files) {
			if (folderPrefix !== '') {
				const pathLower = file.path.replace(/^\/+/, '').toLowerCase();
				if (!pathLower.startsWith(`${folderPrefix}/`)) continue;
			}
			const cache = this.app.metadataCache.getFileCache(file);
			const cachedTags = cache ? getAllTags(cache) ?? [] : [];
			if (targetTag !== '' && cache) {
				const normTags = cachedTags.map((t) => normalizeTag(t));
				if (!normTags.some((t) => t === targetTag || t.startsWith(`${targetTag}/`))) continue;
			}
			let content: string;
			try {
				content = await vaultRead(file);
			} catch {
				continue;
			}
			notes.push({ path: file.path, content, tags: cachedTags });
		}
		return notes;
	}

	async buildPreview(scope: NoteScope, filters: PropertyFilter[], steps: PipelineStep[]): Promise<BatchWranglePreview> {
		const notes = await this.collectVaultNotes(scope);
		return planBatchWrangle(notes, scope, filters, steps, this.isProActive());
	}

	async applyPreview(preview: BatchWranglePreview, label: string): Promise<number> {
		const snapshots: UndoFileSnapshot[] = [];
		let updated = 0;
		let skippedConcurrent = 0;

		try {
			for (const plan of preview.plans) {
				if (!plan.changed) continue;
				const abstract = this.app.vault.getAbstractFileByPath(plan.path);
				if (!abstract || !(abstract instanceof TFile)) continue;

				const expectedBefore = preview.originalContentByPath?.[plan.path];
				let before = '';
				let after = '';
				let didWrite = false;

				await this.app.vault.process(abstract, (current) => {
					if (expectedBefore !== undefined && current !== expectedBefore) {
						return current;
					}
					before = current;
					after = plan.nextContent;
					didWrite = current !== plan.nextContent;
					return plan.nextContent;
				});

				if (didWrite) {
					snapshots.push({ path: plan.path, before, after });
					updated++;
				} else if (expectedBefore !== undefined) {
					skippedConcurrent++;
				}
			}
		} finally {
			if (snapshots.length > 0 && this.isProActive()) {
				this.undoStack.push(label, snapshots);
				this.refreshStatusBar();
				this.updateSettingTab();
			}
		}

		if (skippedConcurrent > 0) {
			new Notice(`Skipped ${skippedConcurrent} ${skippedConcurrent === 1 ? 'note' : 'notes'} modified since preview.`);
		}

		return updated;
	}

	openSingleActionModal(initialKey = ''): void {
		new SingleActionWrangleModal(this.app, this, initialKey).open();
	}

	async openPropertyInventoryModal(): Promise<void> {
		const notes = await this.collectVaultNotes();
		const items = buildPropertyInventory(notes, { type: 'vault', value: '' });
		new PropertyInventoryModal(this.app, this, items, notes.length).open();
	}

	openUnlimitedVaultBatch(): void {
		if (!this.needPro('Unlimited vault-wide wrangling')) return;
		new PipelineWrangleModal(this.app, this).open();
	}

	openPipelineModal(recipe?: WranglerRecipe): void {
		if (!this.needPro('Multi-step property pipelines')) return;
		new PipelineWrangleModal(this.app, this, recipe).open();
	}

	openRecipesModal(): void {
		if (!this.needPro('Saved wrangler recipes')) return;
		new RecipesModal(this.app, this).open();
	}

	async saveRecipe(recipe: WranglerRecipe): Promise<boolean> {
		const normalized = normalizeSettings({ ...this.settings, recipes: [recipe] }).recipes[0];
		if (!normalized) return false;
		const existingIdx = this.settings.recipes.findIndex((r) => r.id === normalized.id);
		if (existingIdx >= 0) {
			this.settings.recipes[existingIdx] = normalized;
		} else {
			this.settings.recipes.push(normalized);
		}
		await this.saveSettings();
		this.updateSettingTab();
		return true;
	}

	async deleteRecipe(id: string): Promise<void> {
		this.settings.recipes = this.settings.recipes.filter((r) => r.id !== id);
		await this.saveSettings();
		this.updateSettingTab();
	}

	async undoLastBatch(): Promise<number> {
		if (!this.needPro('One-click batch undo')) return 0;
		const entry = this.undoStack.peek();
		if (!entry) {
			new Notice('No recent batch to undo.');
			return 0;
		}

		let restored = 0;
		let skipped = 0;
		const remaining: UndoFileSnapshot[] = [];

		for (let i = 0; i < entry.files.length; i++) {
			const snap = entry.files[i]!;
			const abstract = this.app.vault.getAbstractFileByPath(snap.path);
			if (!abstract || !(abstract instanceof TFile)) {
				skipped++;
				continue;
			}
			try {
				let didRestore = false;
				await this.app.vault.process(abstract, (current) => {
					if (current !== snap.after) {
						return current;
					}
					didRestore = true;
					return snap.before;
				});
				if (didRestore) {
					restored++;
				} else {
					skipped++;
				}
			} catch {
				remaining.push(...entry.files.slice(i));
				break;
			}
		}

		if (remaining.length > 0) {
			entry.files = remaining;
			this.refreshStatusBar();
			this.updateSettingTab();
			new Notice(
				`Restored ${restored} ${restored === 1 ? 'note' : 'notes'} before an error; ${remaining.length} ${remaining.length === 1 ? 'snapshot remains' : 'snapshots remain'} on the undo stack.`,
			);
			return restored;
		}

		this.undoStack.pop();
		this.refreshStatusBar();
		this.updateSettingTab();
		if (skipped > 0) {
			new Notice(
				`Restored ${restored} ${restored === 1 ? 'note' : 'notes'} and skipped ${skipped} modified after the batch.`,
			);
		} else {
			new Notice(`Restored ${restored} ${restored === 1 ? 'note' : 'notes'} from "${entry.label}".`);
		}
		return restored;
	}
}

export const NOTEMODS_TIER2_META = { cutoff: '2026-12-04T00:00:00Z', oneTimeTier: 690565, monthlyTier: 690564, oneTimeUsd: 29, monthlyUsd: 9 };
