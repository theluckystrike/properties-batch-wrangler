import { type App, Modal } from 'obsidian';
import type PropertiesBatchWranglerPlugin from './main';
import type { PropertyInventoryItem } from './types';

export class RecipesModal extends Modal {
	private readonly plugin: PropertiesBatchWranglerPlugin;

	constructor(app: App, plugin: PropertiesBatchWranglerPlugin) {
		super(app);
		this.plugin = plugin;
	}

	onOpen(): void {
		this.modalEl.addClass('pbw-recipes-modal');
		this.render();
	}

	private render(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl('h2', { text: 'Saved wrangler recipes' });

		const recipes = this.plugin.settings.recipes;
		if (recipes.length === 0) {
			contentEl.createEl('p', { text: 'No saved recipes yet. Build a pipeline and click Save recipe.', cls: 'pbw-muted' });
		} else {
			const list = contentEl.createDiv({ cls: 'pbw-preview-list' });
			for (const recipe of recipes) {
				const item = list.createDiv({ cls: 'pbw-recipe-item' });
				const info = item.createDiv({ cls: 'pbw-recipe-info' });
				info.createDiv({ text: recipe.name, cls: 'pbw-preview-path' });
				info.createDiv({
					text: `Scope: ${recipe.scope.type}${recipe.scope.value ? ` (${recipe.scope.value})` : ''} · ${recipe.filters.length} filters · ${recipe.steps.length} steps`,
					cls: 'pbw-muted',
				});

				const actions = item.createDiv({ cls: 'pbw-recipe-actions' });
				const openBtn = actions.createEl('button', { text: 'Open in pipeline', cls: 'mod-cta' });
				openBtn.addEventListener('click', () => {
					this.close();
					this.plugin.openPipelineModal(recipe);
				});

				const delBtn = actions.createEl('button', { text: 'Delete' });
				delBtn.addEventListener('click', () => {
					void this.plugin.deleteRecipe(recipe.id).then(() => this.render());
				});
			}
		}

		const footer = contentEl.createDiv({ cls: 'pbw-btn-bar' });
		const newBtn = footer.createEl('button', { text: 'New pipeline' });
		newBtn.addEventListener('click', () => {
			this.close();
			this.plugin.openPipelineModal();
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export class PropertyInventoryModal extends Modal {
	private readonly plugin: PropertiesBatchWranglerPlugin;
	private readonly items: PropertyInventoryItem[];
	private readonly totalNotes: number;

	constructor(app: App, plugin: PropertiesBatchWranglerPlugin, items: PropertyInventoryItem[], totalNotes: number) {
		super(app);
		this.plugin = plugin;
		this.items = items;
		this.totalNotes = totalNotes;
	}

	onOpen(): void {
		this.modalEl.addClass('pbw-inventory-modal');
		const { contentEl } = this;
		contentEl.empty();

		contentEl.createEl('h2', { text: 'Vault property inventory' });
		contentEl.createEl('p', {
			text: `Found ${this.items.length} unique properties across ${this.totalNotes} Markdown notes.`,
			cls: 'pbw-muted',
		});

		if (this.items.length === 0) {
			contentEl.createEl('p', { text: 'No YAML frontmatter properties found in this vault.', cls: 'pbw-muted' });
			return;
		}

		const list = contentEl.createDiv({ cls: 'pbw-preview-list' });
		for (const item of this.items) {
			const row = list.createDiv({ cls: 'pbw-recipe-item' });
			const info = row.createDiv({ cls: 'pbw-recipe-info' });
			info.createDiv({ text: `${item.key} (${item.noteCount})`, cls: 'pbw-preview-path' });
			info.createDiv({
				text: `Types: ${item.types.join(', ') || 'empty'}${item.sampleValues.length > 0 ? ` · Samples: ${item.sampleValues.join(' | ')}` : ''}`,
				cls: 'pbw-muted',
			});

			const btn = row.createEl('button', { text: 'Wrangle' });
			btn.addEventListener('click', () => {
				this.close();
				this.plugin.openSingleActionModal(item.key);
			});
		}
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
