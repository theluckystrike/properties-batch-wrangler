import { type App, PluginSettingTab, type SettingDefinitionItem } from 'obsidian';
import { sponsorsSettingItemsWithWhatPro } from './license/github-obsidian';
import { helloSettingItems } from './hello/settings';
import type PropertiesBatchWranglerPlugin from './main';
import { PRO_UI } from './pro';
import type {
	FilterOperator,
	PipelineStep,
	PropertiesBatchWranglerSettings,
	PropertyFilter,
	PropertyValueType,
	ScopeType,
	WranglerRecipe,
} from './types';
import { FREE_NOTE_LIMIT, normalizeFolderPrefix, normalizeTag, VALID_PROPERTY_TYPES } from './wrangler';

export const DEFAULT_RECIPES: WranglerRecipe[] = [
	{
		id: 'normalize-project-dates',
		name: 'Normalize project dates and priority',
		scope: { type: 'folder', value: 'Projects' },
		filters: [{ key: 'due', operator: 'exists' }],
		steps: [
			{ kind: 'type-cast', key: 'due', targetType: 'date' },
			{ kind: 'type-cast', key: 'priority', targetType: 'number' },
		],
	},
];

export const DEFAULT_SETTINGS: PropertiesBatchWranglerSettings = {
	defaultScopeType: 'folder',
	defaultScopeValue: '',
	showStatusBar: true,
	confirmBeforeWrite: true,
	recipes: DEFAULT_RECIPES,
};

const VALID_TYPES = new Set<string>(VALID_PROPERTY_TYPES);
const VALID_OPS = new Set<string>(['exists', 'not-exists', 'equals', 'not-equals', 'contains', 'regex', 'type-is']);

function parseFilter(raw: unknown): PropertyFilter | null {
	if (!raw || typeof raw !== 'object') return null;
	const r = raw as Record<string, unknown>;
	const key = typeof r.key === 'string' ? r.key.trim() : '';
	if (!key) return null;
	const operator: FilterOperator =
		typeof r.operator === 'string' && VALID_OPS.has(r.operator) ? (r.operator as FilterOperator) : 'exists';
	const filter: PropertyFilter = { key, operator };
	if (typeof r.value === 'string') filter.value = r.value;
	return filter;
}

function parseStep(raw: unknown): PipelineStep | null {
	if (!raw || typeof raw !== 'object') return null;
	const r = raw as Record<string, unknown>;
	switch (r.kind) {
		case 'insert': {
			const key = typeof r.key === 'string' ? r.key.trim() : '';
			if (!key) return null;
			const value = typeof r.value === 'string' ? r.value : '';
			const valueType =
				typeof r.valueType === 'string' && VALID_TYPES.has(r.valueType)
					? (r.valueType as PropertyValueType)
					: undefined;
			return { kind: 'insert', key, value, valueType, overwrite: r.overwrite === true };
		}
		case 'rename': {
			const fromKey = typeof r.fromKey === 'string' ? r.fromKey.trim() : '';
			const toKey = typeof r.toKey === 'string' ? r.toKey.trim() : '';
			if (!fromKey || !toKey) return null;
			return { kind: 'rename', fromKey, toKey, overwrite: r.overwrite === true };
		}
		case 'delete': {
			const key = typeof r.key === 'string' ? r.key.trim() : '';
			if (!key) return null;
			return { kind: 'delete', key };
		}
		case 'type-cast': {
			const key = typeof r.key === 'string' ? r.key.trim() : '';
			if (!key) return null;
			const targetType: PropertyValueType =
				typeof r.targetType === 'string' && VALID_TYPES.has(r.targetType)
					? (r.targetType as PropertyValueType)
					: 'string';
			return { kind: 'type-cast', key, targetType };
		}
		case 'regex-replace': {
			const key = typeof r.key === 'string' ? r.key.trim() : '';
			const pattern = typeof r.pattern === 'string' ? r.pattern : '';
			if (!key || !pattern) return null;
			return {
				kind: 'regex-replace',
				key,
				pattern,
				flags: typeof r.flags === 'string' ? r.flags : 'g',
				replacement: typeof r.replacement === 'string' ? r.replacement : '',
			};
		}
		case 'merge-keys': {
			const targetKey = typeof r.targetKey === 'string' ? r.targetKey.trim() : '';
			const sourceKeys = Array.isArray(r.sourceKeys)
				? r.sourceKeys.filter((k): k is string => typeof k === 'string' && k.trim().length > 0).map((k) => k.trim())
				: [];
			if (!targetKey || sourceKeys.length === 0) return null;
			return {
				kind: 'merge-keys',
				sourceKeys,
				targetKey,
				mode: r.mode === 'join' ? 'join' : 'list',
				separator: typeof r.separator === 'string' ? r.separator : ', ',
				deleteSources: r.deleteSources === true,
			};
		}
		case 'split-key': {
			const sourceKey = typeof r.sourceKey === 'string' ? r.sourceKey.trim() : '';
			if (!sourceKey) return null;
			const targetKeys = Array.isArray(r.targetKeys)
				? r.targetKeys.filter((k): k is string => typeof k === 'string' && k.trim().length > 0).map((k) => k.trim())
				: [];
			return {
				kind: 'split-key',
				sourceKey,
				delimiter: typeof r.delimiter === 'string' && r.delimiter.length > 0 ? r.delimiter : ',',
				targetKeys,
				deleteSource: r.deleteSource === true,
			};
		}
		default:
			return null;
	}
}

function parseRecipe(raw: unknown, idx: number): WranglerRecipe | null {
	if (!raw || typeof raw !== 'object') return null;
	const r = raw as Record<string, unknown>;
	const name = typeof r.name === 'string' && r.name.trim().length > 0 ? r.name.trim() : `Recipe ${idx + 1}`;
	const id = typeof r.id === 'string' && r.id.trim().length > 0 ? r.id.trim() : `recipe-${idx + 1}`;
	const rawScope = (r.scope && typeof r.scope === 'object' ? r.scope : {}) as Record<string, unknown>;
	const scopeType: ScopeType =
		rawScope.type === 'tag' || rawScope.type === 'vault' || rawScope.type === 'folder' ? rawScope.type : 'vault';
	const rawScopeVal = typeof rawScope.value === 'string' ? rawScope.value : '';
	const scopeValue =
		scopeType === 'tag'
			? normalizeTag(rawScopeVal)
			: scopeType === 'folder'
				? normalizeFolderPrefix(rawScopeVal)
				: '';

	const filters: PropertyFilter[] = [];
	if (Array.isArray(r.filters)) {
		for (const item of r.filters) {
			const f = parseFilter(item);
			if (f) filters.push(f);
		}
	}

	const steps: PipelineStep[] = [];
	if (Array.isArray(r.steps)) {
		for (const item of r.steps) {
			const st = parseStep(item);
			if (st) steps.push(st);
		}
	}
	if (steps.length === 0) return null;

	return { id, name, scope: { type: scopeType, value: scopeValue }, filters, steps };
}

export function normalizeSettings(
	saved: Partial<PropertiesBatchWranglerSettings> | null | undefined,
): PropertiesBatchWranglerSettings {
	const s = (saved ?? {}) as Record<string, unknown>;
	const defaultScopeType = s.defaultScopeType === 'tag' ? 'tag' : 'folder';
	const rawScopeVal = typeof s.defaultScopeValue === 'string' ? s.defaultScopeValue : '';
	const defaultScopeValue =
		defaultScopeType === 'tag' ? normalizeTag(rawScopeVal) : normalizeFolderPrefix(rawScopeVal);

	let recipes: WranglerRecipe[];
	if (Array.isArray(s.recipes)) {
		recipes = [];
		const seen = new Set<string>();
		for (let i = 0; i < s.recipes.length; i++) {
			const parsed = parseRecipe(s.recipes[i], i);
			if (parsed && !seen.has(parsed.id)) {
				seen.add(parsed.id);
				recipes.push(parsed);
			}
		}
	} else {
		recipes = DEFAULT_RECIPES.map((r) => ({
			...r,
			scope: { ...r.scope },
			filters: r.filters.map((f) => ({ ...f })),
			steps: r.steps.map((st) => ({ ...st })),
		}));
	}

	return {
		defaultScopeType,
		defaultScopeValue,
		showStatusBar: typeof s.showStatusBar === 'boolean' ? s.showStatusBar : DEFAULT_SETTINGS.showStatusBar,
		confirmBeforeWrite:
			typeof s.confirmBeforeWrite === 'boolean' ? s.confirmBeforeWrite : DEFAULT_SETTINGS.confirmBeforeWrite,
		recipes,
	};
}

export class PropertiesBatchWranglerSettingTab extends PluginSettingTab {
	declare plugin: PropertiesBatchWranglerPlugin;

	constructor(app: App, plugin: PropertiesBatchWranglerPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		return [...this.productSettingDefinitions(), ...helloSettingItems()];
	}

	productSettingDefinitions(): SettingDefinitionItem[] {
		const p = this.plugin;
		const limitSummary = p.isProActive()
			? 'Unlimited notes across the entire vault (Pro).'
			: `Up to ${FREE_NOTE_LIMIT} notes per folder or tag batch in Free.`;

		const items: SettingDefinitionItem[] = [
			{
				name: 'Default batch scope type',
				desc: `Choose whether new batches default to a folder prefix or a tag. ${limitSummary}`,
				control: {
					type: 'dropdown',
					key: 'defaultScopeType',
					defaultValue: DEFAULT_SETTINGS.defaultScopeType,
					options: {
						folder: 'Folder',
						tag: 'Tag',
					},
				},
			},
			{
				name: 'Default scope value',
				desc: 'Optional default folder path (for example Projects) or tag name (for example book) pre-filled in batch modals.',
				control: {
					type: 'text',
					key: 'defaultScopeValue',
					defaultValue: DEFAULT_SETTINGS.defaultScopeValue,
					placeholder: 'Projects',
				},
			},
			{
				name: 'Show status bar summary',
				desc: 'Display the quick-launch batch wrangler button and undo count in the Obsidian status bar.',
				control: {
					type: 'toggle',
					key: 'showStatusBar',
					defaultValue: DEFAULT_SETTINGS.showStatusBar,
				},
			},
			{
				name: 'Require preview before writing',
				desc: 'Always generate and display the note preview list before enabling the apply button.',
				control: {
					type: 'toggle',
					key: 'confirmBeforeWrite',
					defaultValue: DEFAULT_SETTINGS.confirmBeforeWrite,
				},
			},
			{
				type: 'group',
				heading: 'Batch actions',
				items: [
					{
						name: 'Batch wrangle a property',
						desc: 'Insert, rename, or delete a single YAML property across a folder or tag with live preview.',
						action: () => {
							p.openSingleActionModal();
						},
					},
					{
						name: 'Inspect vault property inventory',
						desc: 'List all frontmatter keys, note counts, and detected value types across your vault.',
						action: () => {
							void p.openPropertyInventoryModal();
						},
					},
				],
			},
			{
				type: 'group',
				heading: 'Pipelines and automation (Pro)',
				items: [
					{
						name: 'Open multi-step property pipeline',
						desc: 'Chain type-cast, regex replace, merge/split keys, and conditional filters with side-by-side diffs (Pro).',
						action: () => {
							p.openPipelineModal();
						},
					},
					{
						name: 'Manage saved wrangler recipes',
						desc: `Run or manage ${p.settings.recipes.length} saved multi-step property recipes (Pro).`,
						action: () => {
							p.openRecipesModal();
						},
					},
					{
						name: 'Undo last batch',
						desc: `Atomically restore files from the last applied batch (${p.undoStack.size()} available, Pro).`,
						action: () => {
							void p.undoLastBatch();
						},
					},
				],
			},
		];

		if (p.pro) {
			items.push(...sponsorsSettingItemsWithWhatPro(p.pro, PRO_UI, () => p.openWhatPro()));
		}
		return items;
	}

	getControlValue(key: string): unknown {
		return (this.plugin.settings as unknown as Record<string, unknown>)[key];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		await this.plugin.setSetting(key, value);
	}
}
