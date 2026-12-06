import { type App, Modal, Notice } from 'obsidian';
import type PropertiesBatchWranglerPlugin from './main';
import { proUpgradeUrl, type ProUpgradeSurface } from './pro';
import type {
	BatchWranglePreview,
	FilterOperator,
	NoteScope,
	PipelineStep,
	PropertyFilter,
	PropertyValueType,
	ScopeType,
	WranglerRecipe,
} from './types';
import { FREE_NOTE_LIMIT, VALID_PROPERTY_TYPES } from './wrangler';

function formatValuePreview(val: unknown): string {
	if (val === undefined) return 'missing';
	if (val === null) return 'null';
	if (Array.isArray(val)) return `[${(val as unknown[]).map((v) => formatValuePreview(v)).join(', ')}]`;
	if (typeof val === 'string') return JSON.stringify(val);
	if (typeof val === 'number' || typeof val === 'boolean') return String(val);
	return JSON.stringify(val);
}

function renderUpgradeCard(
	container: HTMLElement,
	plugin: PropertiesBatchWranglerPlugin,
	surface: ProUpgradeSurface,
	headline: string,
	detail: string,
): void {
	const card = container.createDiv({ cls: 'pbw-upgrade-card' });
	card.createDiv({ text: headline, cls: 'pbw-upgrade-title' });
	card.createEl('p', { text: detail, cls: 'pbw-upgrade-desc' });
	const actions = card.createDiv({ cls: 'pbw-upgrade-actions' });

	const link = actions.createEl('a', {
		text: 'Upgrade to Pro',
		href: proUpgradeUrl(surface),
		cls: 'pbw-upgrade-link',
	});
	link.setAttr('href', proUpgradeUrl(surface));
	link.setAttr('target', '_blank');
	link.setAttr('rel', 'noopener noreferrer');

	const whatProBtn = actions.createEl('button', { text: 'What Pro adds' });
	whatProBtn.addEventListener('click', () => {
		plugin.openWhatPro();
	});
}

export class SingleActionWrangleModal extends Modal {
	private readonly plugin: PropertiesBatchWranglerPlugin;
	private scopeType: ScopeType;
	private scopeValue: string;
	private actionKind: 'insert' | 'rename' | 'delete' = 'insert';
	private key = '';
	private toKey = '';
	private insertValue = '';
	private insertType: PropertyValueType = 'string';
	private overwrite = false;
	private preview: BatchWranglePreview | null = null;
	private previewEl: HTMLElement | null = null;
	private applyBtn: HTMLButtonElement | null = null;
	private isApplying = false;

	constructor(app: App, plugin: PropertiesBatchWranglerPlugin, initialKey = '') {
		super(app);
		this.plugin = plugin;
		this.scopeType = plugin.settings.defaultScopeType;
		this.scopeValue = plugin.settings.defaultScopeValue;
		this.key = initialKey;
	}

	private invalidatePreview(): void {
		this.preview = null;
		this.previewEl?.empty();
		if (this.applyBtn) {
			this.applyBtn.disabled = this.plugin.settings.confirmBeforeWrite;
		}
	}

	private onModalKeyDown = (evt: KeyboardEvent): void => {
		if ((evt.metaKey || evt.ctrlKey) && evt.key === 'Enter') {
			if (!this.isApplying && this.applyBtn && !this.applyBtn.disabled) {
				evt.preventDefault();
				evt.stopPropagation();
				void this.runApply();
			}
		}
	};

	onOpen(): void {
		this.modalEl.addClass('pbw-single-modal');
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addEventListener('keydown', this.onModalKeyDown);

		contentEl.createEl('h2', { text: 'Batch wrangle a property' });
		contentEl.createEl('p', {
			text: this.plugin.isProActive()
				? 'Insert, rename, or delete a YAML frontmatter property with atomic writes.'
				: `Insert, rename, or delete a YAML frontmatter property across up to ${FREE_NOTE_LIMIT} notes in a folder or tag.`,
			cls: 'pbw-muted',
		});

		const form = contentEl.createDiv({ cls: 'pbw-form' });

		// Scope row
		const scopeRow = form.createDiv({ cls: 'pbw-row' });
		scopeRow.createEl('label', { text: 'Scope', attr: { for: 'pbw-scope-input' } });
		const scopeSel = scopeRow.createEl('select', { attr: { 'aria-label': 'Scope type' } });
		scopeSel.createEl('option', { value: 'folder', text: 'Folder' });
		scopeSel.createEl('option', { value: 'tag', text: 'Tag' });
		if (this.plugin.isProActive()) {
			scopeSel.createEl('option', { value: 'vault', text: 'Entire vault' });
		}
		scopeSel.value = this.scopeType;

		const scopeInput = scopeRow.createEl('input', {
			type: 'text',
			placeholder: this.scopeType === 'tag' ? 'Tag name (for example book)' : 'Folder prefix (for example Projects)',
			attr: { id: 'pbw-scope-input' },
		});
		scopeInput.value = this.scopeValue;
		scopeInput.disabled = this.scopeType === 'vault';
		scopeInput.addEventListener('input', () => {
			this.scopeValue = scopeInput.value;
			this.invalidatePreview();
		});
		scopeInput.addEventListener('keydown', (evt) => {
			if (evt.key === 'Enter' && !evt.shiftKey && !evt.metaKey && !evt.ctrlKey && !evt.altKey) {
				evt.preventDefault();
				evt.stopPropagation();
				void this.runPreview();
			}
		});

		scopeSel.addEventListener('change', () => {
			this.scopeType = scopeSel.value === 'tag' ? 'tag' : scopeSel.value === 'vault' ? 'vault' : 'folder';
			scopeInput.disabled = this.scopeType === 'vault';
			scopeInput.placeholder =
				this.scopeType === 'tag'
					? 'Tag name (for example book)'
					: this.scopeType === 'vault'
						? 'Entire vault'
						: 'Folder prefix (for example Projects)';
			this.invalidatePreview();
		});

		// Action row
		const actionRow = form.createDiv({ cls: 'pbw-row' });
		actionRow.createEl('label', { text: 'Action' });
		const actionSel = actionRow.createEl('select');
		actionSel.createEl('option', { value: 'insert', text: 'Insert property' });
		actionSel.createEl('option', { value: 'rename', text: 'Rename property' });
		actionSel.createEl('option', { value: 'delete', text: 'Delete property' });
		actionSel.value = this.actionKind;

		const dynamicFields = form.createDiv({ cls: 'pbw-dynamic-fields' });

		const renderActionFields = (): void => {
			dynamicFields.empty();

			const keyRow = dynamicFields.createDiv({ cls: 'pbw-row' });
			keyRow.createEl('label', {
				text: this.actionKind === 'rename' ? 'Old property key' : 'Property key',
				attr: { for: 'pbw-key-input' },
			});
			const keyInput = keyRow.createEl('input', {
				type: 'text',
				placeholder: 'status',
				attr: { id: 'pbw-key-input' },
			});
			keyInput.value = this.key;
			keyInput.addEventListener('input', () => {
				this.key = keyInput.value;
				this.invalidatePreview();
			});
			keyInput.addEventListener('keydown', (evt) => {
				if (evt.key === 'Enter' && !evt.shiftKey && !evt.metaKey && !evt.ctrlKey && !evt.altKey) {
					evt.preventDefault();
					evt.stopPropagation();
					void this.runPreview();
				}
			});

			if (this.actionKind === 'insert') {
				const valRow = dynamicFields.createDiv({ cls: 'pbw-row' });
				valRow.createEl('label', { text: 'Value' });
				const valInput = valRow.createEl('input', { type: 'text', placeholder: 'draft' });
				valInput.value = this.insertValue;
				valInput.addEventListener('input', () => {
					this.insertValue = valInput.value;
					this.invalidatePreview();
				});

				const typeSel = valRow.createEl('select');
				for (const t of VALID_PROPERTY_TYPES) {
					typeSel.createEl('option', { value: t, text: t });
				}
				typeSel.value = this.insertType;
				typeSel.addEventListener('change', () => {
					this.insertType = typeSel.value as PropertyValueType;
					this.invalidatePreview();
				});

				const owRow = dynamicFields.createDiv({ cls: 'pbw-row pbw-checkbox-row' });
				const owBox = owRow.createEl('input', { type: 'checkbox' });
				owBox.checked = this.overwrite;
				owBox.addEventListener('change', () => {
					this.overwrite = owBox.checked;
					this.invalidatePreview();
				});
				owRow.createSpan({ text: 'Overwrite existing values' });
			} else if (this.actionKind === 'rename') {
				const toRow = dynamicFields.createDiv({ cls: 'pbw-row' });
				toRow.createEl('label', { text: 'New property key' });
				const toInput = toRow.createEl('input', { type: 'text', placeholder: 'state' });
				toInput.value = this.toKey;
				toInput.addEventListener('input', () => {
					this.toKey = toInput.value;
					this.invalidatePreview();
				});

				const owRow = dynamicFields.createDiv({ cls: 'pbw-row pbw-checkbox-row' });
				const owBox = owRow.createEl('input', { type: 'checkbox' });
				owBox.checked = this.overwrite;
				owBox.addEventListener('change', () => {
					this.overwrite = owBox.checked;
					this.invalidatePreview();
				});
				owRow.createSpan({ text: 'Overwrite if target key exists' });
			}
		};

		actionSel.addEventListener('change', () => {
			this.actionKind = actionSel.value as 'insert' | 'rename' | 'delete';
			renderActionFields();
			this.invalidatePreview();
		});
		renderActionFields();

		const btnBar = contentEl.createDiv({ cls: 'pbw-btn-bar' });
		const previewBtn = btnBar.createEl('button', { text: 'Preview changes', cls: 'mod-cta' });
		const applyBtn = btnBar.createEl('button', { text: 'Apply batch' });
		applyBtn.disabled = this.plugin.settings.confirmBeforeWrite;
		this.applyBtn = applyBtn;

		if (!this.plugin.isProActive()) {
			const proBtn = btnBar.createEl('button', { text: 'Multi-step pipeline (Pro)' });
			proBtn.addEventListener('click', () => {
				this.close();
				this.plugin.openPipelineModal();
			});
		}

		this.previewEl = contentEl.createDiv({
			cls: 'pbw-preview',
			attr: { role: 'status', 'aria-live': 'polite' },
		});

		previewBtn.addEventListener('click', () => {
			void this.runPreview();
		});

		applyBtn.addEventListener('click', () => {
			void this.runApply();
		});
	}

	private buildStep(): PipelineStep | null {
		const key = this.key.trim();
		if (!key) return null;
		if (this.actionKind === 'insert') {
			return {
				kind: 'insert',
				key,
				value: this.insertValue,
				valueType: this.insertType,
				overwrite: this.overwrite,
			};
		}
		if (this.actionKind === 'rename') {
			const toKey = this.toKey.trim();
			if (!toKey) return null;
			return { kind: 'rename', fromKey: key, toKey, overwrite: this.overwrite };
		}
		return { kind: 'delete', key };
	}

	async runPreview(): Promise<void> {
		if (this.scopeType !== 'vault' && this.scopeValue.trim() === '') {
			new Notice('Enter a folder prefix or tag name first.');
			return;
		}
		const step = this.buildStep();
		if (!step) {
			new Notice('Enter a valid property key first.');
			return;
		}
		try {
			const scope: NoteScope = { type: this.scopeType, value: this.scopeValue };
			this.preview = await this.plugin.buildPreview(scope, [], [step]);
			const hasError = this.preview.plans.some((p) => Boolean(p.error));
			if (this.applyBtn) {
				this.applyBtn.disabled = hasError || this.preview.changedCount === 0;
			}
			this.renderPreview();
		} catch {
			new Notice('Could not build preview. Check vault permissions and try again.');
		}
	}

	private renderPreview(): void {
		if (!this.previewEl || !this.preview) return;
		this.previewEl.empty();

		const summary = this.previewEl.createDiv({ cls: 'pbw-summary' });
		summary.createSpan({
			text: `Matched ${this.preview.totalMatched} notes · ${this.preview.changedCount} to modify · ${this.preview.unchangedCount} unchanged${this.preview.skippedByFreeLimit > 0 ? ` · ${this.preview.skippedByFreeLimit} skipped (free cap)` : ''}`,
		});

		const firstError = this.preview.plans.find((p) => p.error)?.error;
		if (firstError) {
			this.previewEl.createDiv({ text: firstError, cls: 'pbw-error-banner' });
			return;
		}

		if (this.preview.cappedByFreeLimit) {
			renderUpgradeCard(
				this.previewEl,
				this.plugin,
				'free-limit',
				`Free tier capped at ${this.preview.freeLimit} notes (${this.preview.skippedByFreeLimit} more skipped)`,
				'Upgrade to Pro for unlimited notes across the entire vault, chained multi-step pipelines, side-by-side diffs, saved recipes, and one-click atomic undo.',
			);
		}

		const list = this.previewEl.createDiv({ cls: 'pbw-preview-list' });
		const changedPlans = this.preview.plans.filter((p) => p.changed);
		const unchangedPlans = this.preview.plans.filter((p) => !p.changed);
		const skippedPaths = this.preview.skippedPaths ?? [];

		if (changedPlans.length === 0 && unchangedPlans.length === 0 && skippedPaths.length === 0) {
			list.createEl('p', { text: 'No notes matched this scope.', cls: 'pbw-muted' });
			return;
		}

		for (const plan of changedPlans) {
			const item = list.createDiv({ cls: 'pbw-preview-item' });
			item.createDiv({ text: plan.path, cls: 'pbw-preview-path' });
			for (const ch of plan.changes) {
				item.createDiv({
					text: `${ch.action}: ${ch.key} (${formatValuePreview(ch.before)} -> ${formatValuePreview(ch.after)})`,
					cls: 'pbw-preview-change',
				});
			}
			for (const dl of plan.diffLines) {
				if (dl.kind === 'same') continue;
				if (dl.beforeLine) {
					item.createDiv({ text: `- ${dl.beforeLine}`, cls: 'pbw-diff-line pbw-diff-removed' });
				}
				if (dl.afterLine) {
					item.createDiv({ text: `+ ${dl.afterLine}`, cls: 'pbw-diff-line pbw-diff-added' });
				}
			}
		}

		for (const plan of unchangedPlans) {
			const item = list.createDiv({ cls: 'pbw-preview-item' });
			item.createDiv({ text: plan.path, cls: 'pbw-preview-path' });
			item.createDiv({ text: 'unchanged (already matches or key absent)', cls: 'pbw-muted' });
		}

		for (const skippedPath of skippedPaths) {
			const item = list.createDiv({ cls: 'pbw-preview-item' });
			item.createDiv({ text: skippedPath, cls: 'pbw-preview-path' });
			item.createDiv({ text: `skipped (${this.preview.freeLimit}-note free cap)`, cls: 'pbw-muted' });
		}
	}

	async runApply(): Promise<void> {
		if (this.isApplying) return;
		this.isApplying = true;
		if (this.applyBtn) this.applyBtn.disabled = true;
		let closed = false;
		try {
			if (!this.preview) {
				const step = this.buildStep();
				if (!step) {
					new Notice('Enter a valid property key first.');
					return;
				}
				this.preview = await this.plugin.buildPreview({ type: this.scopeType, value: this.scopeValue }, [], [step]);
			}
			if (this.preview.plans.some((p) => Boolean(p.error))) {
				new Notice('Fix validation errors before applying.');
				return;
			}
			if (this.preview.changedCount === 0) {
				new Notice('No notes need changes.');
				return;
			}
			const count = await this.plugin.applyPreview(this.preview, `Batch ${this.actionKind} "${this.key.trim()}"`);
			new Notice(`Updated ${count} ${count === 1 ? 'note' : 'notes'} atomically.`);
			closed = true;
			this.close();
		} catch {
			new Notice('Batch write failed before finishing. Review your notes and try again.');
		} finally {
			this.isApplying = false;
			if (!closed && this.applyBtn) {
				const hasError = this.preview?.plans.some((p) => Boolean(p.error)) ?? false;
				this.applyBtn.disabled = hasError || (this.preview ? this.preview.changedCount === 0 : this.plugin.settings.confirmBeforeWrite);
			}
		}
	}

	onClose(): void {
		this.contentEl.removeEventListener('keydown', this.onModalKeyDown);
		this.contentEl.empty();
	}
}

export class PipelineWrangleModal extends Modal {
	private readonly plugin: PropertiesBatchWranglerPlugin;
	private editingRecipeId: string | null = null;
	private scopeType: ScopeType = 'vault';
	private scopeValue = '';
	private filters: PropertyFilter[] = [];
	private steps: PipelineStep[] = [{ kind: 'insert', key: '', value: '', valueType: 'string', overwrite: false }];
	private recipeName = '';
	private preview: BatchWranglePreview | null = null;
	private previewEl: HTMLElement | null = null;
	private applyBtn: HTMLButtonElement | null = null;
	private isApplying = false;

	constructor(app: App, plugin: PropertiesBatchWranglerPlugin, recipe?: WranglerRecipe) {
		super(app);
		this.plugin = plugin;
		if (recipe) {
			this.editingRecipeId = recipe.id;
			this.scopeType = recipe.scope.type;
			this.scopeValue = recipe.scope.value;
			this.filters = recipe.filters.map((f) => ({ ...f }));
			this.steps = recipe.steps.map((s) => ({ ...s }));
			this.recipeName = recipe.name;
		}
	}

	private invalidatePreview(): void {
		this.preview = null;
		this.previewEl?.empty();
		if (this.applyBtn) {
			this.applyBtn.disabled = true;
		}
	}

	onOpen(): void {
		this.modalEl.addClass('pbw-pipeline-modal');
		const { contentEl } = this;
		contentEl.empty();

		contentEl.createEl('h2', { text: 'Multi-step property pipeline' });
		contentEl.createEl('p', {
			text: 'Filter notes, chain multiple property transformations, inspect side-by-side YAML diffs, and apply atomically.',
			cls: 'pbw-muted',
		});

		const form = contentEl.createDiv({ cls: 'pbw-form' });

		// Scope selector
		const scopeRow = form.createDiv({ cls: 'pbw-row' });
		scopeRow.createEl('label', { text: 'Scope' });
		const scopeSel = scopeRow.createEl('select');
		scopeSel.createEl('option', { value: 'vault', text: 'Entire vault' });
		scopeSel.createEl('option', { value: 'folder', text: 'Folder' });
		scopeSel.createEl('option', { value: 'tag', text: 'Tag' });
		scopeSel.value = this.scopeType;

		const scopeInput = scopeRow.createEl('input', { type: 'text', placeholder: 'Optional folder or tag' });
		scopeInput.value = this.scopeValue;
		scopeInput.disabled = this.scopeType === 'vault';
		scopeSel.addEventListener('change', () => {
			this.scopeType = scopeSel.value as ScopeType;
			scopeInput.disabled = this.scopeType === 'vault';
			this.invalidatePreview();
		});
		scopeInput.addEventListener('input', () => {
			this.scopeValue = scopeInput.value;
			this.invalidatePreview();
		});

		// Filters section
		form.createEl('h3', { text: 'Conditional filters (all must match)' });
		const filtersBox = form.createDiv({ cls: 'pbw-list-box' });
		const renderFilters = (): void => {
			filtersBox.empty();
			if (this.filters.length === 0) {
				filtersBox.createEl('p', { text: 'No filters added. All notes in scope will be processed.', cls: 'pbw-muted' });
			}
			this.filters.forEach((f, idx) => {
				const row = filtersBox.createDiv({ cls: 'pbw-row' });
				const keyIn = row.createEl('input', { type: 'text', placeholder: 'key' });
				keyIn.value = f.key;
				keyIn.addEventListener('input', () => {
					f.key = keyIn.value;
					this.invalidatePreview();
				});

				const opSel = row.createEl('select');
				const ops: FilterOperator[] = ['exists', 'not-exists', 'equals', 'not-equals', 'contains', 'regex', 'type-is'];
				for (const op of ops) {
					opSel.createEl('option', { value: op, text: op });
				}
				opSel.value = f.operator;
				opSel.addEventListener('change', () => {
					f.operator = opSel.value as FilterOperator;
					this.invalidatePreview();
				});

				const valIn = row.createEl('input', { type: 'text', placeholder: 'value (if needed)' });
				valIn.value = f.value ?? '';
				valIn.addEventListener('input', () => {
					f.value = valIn.value;
					this.invalidatePreview();
				});

				const rmBtn = row.createEl('button', { text: 'Remove' });
				rmBtn.addEventListener('click', () => {
					this.filters.splice(idx, 1);
					renderFilters();
					this.invalidatePreview();
				});
			});
		};
		renderFilters();

		const addFilterBtn = form.createEl('button', { text: 'Add filter' });
		addFilterBtn.addEventListener('click', () => {
			this.filters.push({ key: 'status', operator: 'exists', value: '' });
			renderFilters();
			this.invalidatePreview();
		});

		// Steps section
		form.createEl('h3', { text: 'Pipeline steps' });
		const stepsBox = form.createDiv({ cls: 'pbw-list-box' });

		const renderSteps = (): void => {
			stepsBox.empty();
			this.steps.forEach((step, idx) => {
				const card = stepsBox.createDiv({ cls: 'pbw-step-card' });
				const top = card.createDiv({ cls: 'pbw-row' });
				top.createEl('strong', { text: `Step ${idx + 1}` });
				const kindSel = top.createEl('select');
				const kinds: Array<{ v: PipelineStep['kind']; t: string }> = [
					{ v: 'insert', t: 'Insert property' },
					{ v: 'rename', t: 'Rename property' },
					{ v: 'delete', t: 'Delete property' },
					{ v: 'type-cast', t: 'Type cast' },
					{ v: 'regex-replace', t: 'Regex replace' },
					{ v: 'merge-keys', t: 'Merge keys' },
					{ v: 'split-key', t: 'Split key' },
				];
				for (const k of kinds) {
					kindSel.createEl('option', { value: k.v, text: k.t });
				}
				kindSel.value = step.kind;
				kindSel.addEventListener('change', () => {
					const nextKind = kindSel.value as PipelineStep['kind'];
					this.steps[idx] = this.defaultStepFor(nextKind);
					renderSteps();
					this.invalidatePreview();
				});

				const rmBtn = top.createEl('button', { text: 'Remove' });
				rmBtn.addEventListener('click', () => {
					this.steps.splice(idx, 1);
					renderSteps();
					this.invalidatePreview();
				});

				const detail = card.createDiv({ cls: 'pbw-row' });
				this.renderStepInputs(detail, step);
			});
		};
		renderSteps();

		const addStepBtn = form.createEl('button', { text: 'Add step' });
		addStepBtn.addEventListener('click', () => {
			this.steps.push({ kind: 'insert', key: '', value: '', valueType: 'string', overwrite: false });
			renderSteps();
			this.invalidatePreview();
		});

		// Save recipe row
		const recipeRow = form.createDiv({ cls: 'pbw-row' });
		recipeRow.createEl('label', { text: 'Recipe name' });
		const recipeInput = recipeRow.createEl('input', { type: 'text', placeholder: 'Optional recipe name to save' });
		recipeInput.value = this.recipeName;
		recipeInput.addEventListener('input', () => {
			this.recipeName = recipeInput.value;
		});
		const saveRecipeBtn = recipeRow.createEl('button', { text: 'Save recipe' });
		saveRecipeBtn.addEventListener('click', () => {
			void this.saveAsRecipe();
		});

		// Action buttons
		const btnBar = contentEl.createDiv({ cls: 'pbw-btn-bar' });
		const previewBtn = btnBar.createEl('button', { text: 'Dry-run diff preview', cls: 'mod-cta' });
		const applyBtn = btnBar.createEl('button', { text: 'Apply pipeline' });
		applyBtn.disabled = true;
		this.applyBtn = applyBtn;

		this.previewEl = contentEl.createDiv({
			cls: 'pbw-preview',
			attr: { role: 'status', 'aria-live': 'polite' },
		});

		previewBtn.addEventListener('click', () => {
			void this.runPreview();
		});
		applyBtn.addEventListener('click', () => {
			void this.runApply();
		});
	}

	private defaultStepFor(kind: PipelineStep['kind']): PipelineStep {
		switch (kind) {
			case 'insert':
				return { kind: 'insert', key: '', value: '', valueType: 'string', overwrite: false };
			case 'rename':
				return { kind: 'rename', fromKey: '', toKey: '', overwrite: false };
			case 'delete':
				return { kind: 'delete', key: '' };
			case 'type-cast':
				return { kind: 'type-cast', key: '', targetType: 'number' };
			case 'regex-replace':
				return { kind: 'regex-replace', key: '', pattern: '', flags: 'g', replacement: '' };
			case 'merge-keys':
				return { kind: 'merge-keys', sourceKeys: [''], targetKey: '', mode: 'list', separator: ', ', deleteSources: false };
			case 'split-key':
				return { kind: 'split-key', sourceKey: '', delimiter: ',', targetKeys: [], deleteSource: false };
		}
	}

	private renderStepInputs(container: HTMLElement, step: PipelineStep): void {
		switch (step.kind) {
			case 'insert': {
				const k = container.createEl('input', { type: 'text', placeholder: 'key' });
				k.value = step.key;
				k.addEventListener('input', () => {
					step.key = k.value;
					this.invalidatePreview();
				});
				const v = container.createEl('input', { type: 'text', placeholder: 'value' });
				v.value = step.value;
				v.addEventListener('input', () => {
					step.value = v.value;
					this.invalidatePreview();
				});
				const t = container.createEl('select');
				for (const vt of VALID_PROPERTY_TYPES) t.createEl('option', { value: vt, text: vt });
				t.value = step.valueType ?? 'string';
				t.addEventListener('change', () => {
					step.valueType = t.value as PropertyValueType;
					this.invalidatePreview();
				});
				const ow = container.createEl('input', { type: 'checkbox' });
				ow.checked = step.overwrite;
				ow.addEventListener('change', () => {
					step.overwrite = ow.checked;
					this.invalidatePreview();
				});
				container.createSpan({ text: 'Overwrite' });
				break;
			}
			case 'rename': {
				const f = container.createEl('input', { type: 'text', placeholder: 'from key' });
				f.value = step.fromKey;
				f.addEventListener('input', () => {
					step.fromKey = f.value;
					this.invalidatePreview();
				});
				const t = container.createEl('input', { type: 'text', placeholder: 'to key' });
				t.value = step.toKey;
				t.addEventListener('input', () => {
					step.toKey = t.value;
					this.invalidatePreview();
				});
				const ow = container.createEl('input', { type: 'checkbox' });
				ow.checked = step.overwrite;
				ow.addEventListener('change', () => {
					step.overwrite = ow.checked;
					this.invalidatePreview();
				});
				container.createSpan({ text: 'Overwrite' });
				break;
			}
			case 'delete': {
				const k = container.createEl('input', { type: 'text', placeholder: 'key to delete' });
				k.value = step.key;
				k.addEventListener('input', () => {
					step.key = k.value;
					this.invalidatePreview();
				});
				break;
			}
			case 'type-cast': {
				const k = container.createEl('input', { type: 'text', placeholder: 'property key' });
				k.value = step.key;
				k.addEventListener('input', () => {
					step.key = k.value;
					this.invalidatePreview();
				});
				const t = container.createEl('select');
				for (const vt of VALID_PROPERTY_TYPES) t.createEl('option', { value: vt, text: vt });
				t.value = step.targetType;
				t.addEventListener('change', () => {
					step.targetType = t.value as PropertyValueType;
					this.invalidatePreview();
				});
				break;
			}
			case 'regex-replace': {
				const k = container.createEl('input', { type: 'text', placeholder: 'key' });
				k.value = step.key;
				k.addEventListener('input', () => {
					step.key = k.value;
					this.invalidatePreview();
				});
				const p = container.createEl('input', { type: 'text', placeholder: 'regex pattern' });
				p.value = step.pattern;
				p.addEventListener('input', () => {
					step.pattern = p.value;
					this.invalidatePreview();
				});
				const fl = container.createEl('input', { type: 'text', placeholder: 'flags (g, i)' });
				fl.value = step.flags;
				fl.addEventListener('input', () => {
					step.flags = fl.value;
					this.invalidatePreview();
				});
				const r = container.createEl('input', { type: 'text', placeholder: 'replacement' });
				r.value = step.replacement;
				r.addEventListener('input', () => {
					step.replacement = r.value;
					this.invalidatePreview();
				});
				break;
			}
			case 'merge-keys': {
				const s = container.createEl('input', { type: 'text', placeholder: 'source keys (comma-separated)' });
				s.value = step.sourceKeys.join(', ');
				s.addEventListener('input', () => {
					step.sourceKeys = s.value
						.split(',')
						.map((x) => x.trim())
						.filter((x) => x.length > 0);
					this.invalidatePreview();
				});
				const t = container.createEl('input', { type: 'text', placeholder: 'target key' });
				t.value = step.targetKey;
				t.addEventListener('input', () => {
					step.targetKey = t.value;
					this.invalidatePreview();
				});
				const m = container.createEl('select');
				m.createEl('option', { value: 'list', text: 'List' });
				m.createEl('option', { value: 'join', text: 'Join string' });
				m.value = step.mode;
				const sep = container.createEl('input', { type: 'text', placeholder: 'separator' });
				sep.value = step.separator;
				sep.disabled = step.mode !== 'join';
				m.addEventListener('change', () => {
					step.mode = m.value === 'join' ? 'join' : 'list';
					sep.disabled = step.mode !== 'join';
					this.invalidatePreview();
				});
				sep.addEventListener('input', () => {
					step.separator = sep.value;
					this.invalidatePreview();
				});
				const del = container.createEl('input', { type: 'checkbox' });
				del.checked = step.deleteSources;
				del.addEventListener('change', () => {
					step.deleteSources = del.checked;
					this.invalidatePreview();
				});
				container.createSpan({ text: 'Delete sources' });
				break;
			}
			case 'split-key': {
				const s = container.createEl('input', { type: 'text', placeholder: 'source key' });
				s.value = step.sourceKey;
				s.addEventListener('input', () => {
					step.sourceKey = s.value;
					this.invalidatePreview();
				});
				const d = container.createEl('input', { type: 'text', placeholder: 'delimiter (,)' });
				d.value = step.delimiter;
				d.addEventListener('input', () => {
					step.delimiter = d.value || ',';
					this.invalidatePreview();
				});
				const t = container.createEl('input', { type: 'text', placeholder: 'target keys (blank = list)' });
				t.value = step.targetKeys.join(', ');
				t.addEventListener('input', () => {
					step.targetKeys = t.value
						.split(',')
						.map((x) => x.trim())
						.filter((x) => x.length > 0);
					this.invalidatePreview();
				});
				const del = container.createEl('input', { type: 'checkbox' });
				del.checked = step.deleteSource;
				del.addEventListener('change', () => {
					step.deleteSource = del.checked;
					this.invalidatePreview();
				});
				container.createSpan({ text: 'Delete source' });
				break;
			}
		}
	}

	async saveAsRecipe(): Promise<void> {
		const name = this.recipeName.trim();
		if (!name) {
			new Notice('Enter a recipe name before saving.');
			return;
		}
		if (this.steps.length === 0) {
			new Notice('Add at least one pipeline step before saving.');
			return;
		}
		const id = this.editingRecipeId ?? `recipe-${Date.now()}`;
		const recipe: WranglerRecipe = {
			id,
			name,
			scope: { type: this.scopeType, value: this.scopeValue },
			filters: this.filters.map((f) => ({ ...f })),
			steps: this.steps.map((s) => ({ ...s })),
		};
		const saved = await this.plugin.saveRecipe(recipe);
		if (!saved) {
			new Notice('Complete at least one valid pipeline step before saving.');
			return;
		}
		this.editingRecipeId = id;
		new Notice(`Saved recipe "${name}".`);
	}

	async runPreview(): Promise<void> {
		if (this.steps.length === 0) {
			new Notice('Add at least one pipeline step.');
			return;
		}
		try {
			const scope: NoteScope = { type: this.scopeType, value: this.scopeValue };
			this.preview = await this.plugin.buildPreview(scope, this.filters, this.steps);
			const hasError = this.preview.plans.some((p) => Boolean(p.error));
			if (this.applyBtn) {
				this.applyBtn.disabled = hasError || this.preview.changedCount === 0;
			}
			this.renderDiffPreview();
		} catch {
			new Notice('Could not build pipeline preview. Check vault permissions and try again.');
		}
	}

	private renderDiffPreview(): void {
		if (!this.previewEl || !this.preview) return;
		this.previewEl.empty();

		const summary = this.previewEl.createDiv({ cls: 'pbw-summary' });
		summary.createSpan({
			text: `Scanned ${this.preview.totalScanned} notes · ${this.preview.changedCount} to modify · ${this.preview.unchangedCount} unchanged`,
		});

		const firstError = this.preview.plans.find((p) => p.error)?.error;
		if (firstError) {
			this.previewEl.createDiv({ text: firstError, cls: 'pbw-error-banner' });
			return;
		}

		const changedPlans = this.preview.plans.filter((p) => p.changed);
		if (changedPlans.length === 0) {
			this.previewEl.createEl('p', { text: 'No notes matched with pending changes.', cls: 'pbw-muted' });
			return;
		}

		const diffList = this.previewEl.createDiv({ cls: 'pbw-diff-list' });
		for (const plan of changedPlans) {
			const block = diffList.createDiv({ cls: 'pbw-diff-block' });
			block.createDiv({ text: plan.path, cls: 'pbw-preview-path' });

			const grid = block.createDiv({ cls: 'pbw-diff-grid' });
			const beforeCol = grid.createDiv({ cls: 'pbw-diff-col' });
			beforeCol.createDiv({ text: 'Before', cls: 'pbw-diff-header' });
			const afterCol = grid.createDiv({ cls: 'pbw-diff-col' });
			afterCol.createDiv({ text: 'After', cls: 'pbw-diff-header' });

			for (const line of plan.diffLines) {
				const bCls =
					line.kind === 'removed' || line.kind === 'changed' ? 'pbw-diff-line pbw-diff-removed' : 'pbw-diff-line';
				const aCls =
					line.kind === 'added' || line.kind === 'changed' ? 'pbw-diff-line pbw-diff-added' : 'pbw-diff-line';
				beforeCol.createDiv({ text: line.beforeLine || ' ', cls: bCls });
				afterCol.createDiv({ text: line.afterLine || ' ', cls: aCls });
			}
		}
	}

	async runApply(): Promise<void> {
		if (this.isApplying) return;
		this.isApplying = true;
		if (this.applyBtn) this.applyBtn.disabled = true;
		let closed = false;
		try {
			if (!this.preview) {
				if (this.plugin.settings.confirmBeforeWrite) {
					new Notice('Run dry-run diff preview first.');
					return;
				}
				const scope: NoteScope = { type: this.scopeType, value: this.scopeValue };
				this.preview = await this.plugin.buildPreview(scope, this.filters, this.steps);
			}
			if (this.preview.plans.some((p) => Boolean(p.error))) {
				new Notice('Fix pipeline errors before applying.');
				return;
			}
			if (this.preview.changedCount === 0) {
				new Notice('No notes matched with pending changes.');
				return;
			}
			const label = this.recipeName.trim() || `Pipeline (${this.steps.length} steps)`;
			const count = await this.plugin.applyPreview(this.preview, label);
			new Notice(`Applied pipeline to ${count} ${count === 1 ? 'note' : 'notes'} atomically.`);
			closed = true;
			this.close();
		} catch {
			new Notice('Pipeline write failed before finishing. Use Undo last batch if partial updates occurred.');
		} finally {
			this.isApplying = false;
			if (!closed && this.applyBtn) {
				const hasError = this.preview?.plans.some((p) => Boolean(p.error)) ?? false;
				this.applyBtn.disabled = hasError || (this.preview ? this.preview.changedCount === 0 : this.plugin.settings.confirmBeforeWrite);
			}
		}
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
