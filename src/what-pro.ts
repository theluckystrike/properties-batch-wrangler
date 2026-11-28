// "What Pro adds" for this plugin: each Pro feature runs the real pipeline, recipe, diff, or undo code
// on sample in-memory data. Demos never read or write vault files and never turn Pro on.
import type { App } from 'obsidian';
import type { SponsorsManager } from './license/index';
import { demoText, showWhatProAdds, type WhatProDemoFeature, type WhatProModal } from './license/github-obsidian';
import { PRO_UI, SPONSORS } from './pro';
import { PRO_FEATURES } from './pro-features';
import { UndoStack } from './undo';
import type { NoteInput, PipelineStep, PropertyFilter, WranglerRecipe } from './types';
import { planBatchWrangle } from './wrangler';

export const SAMPLE_WRANGLER_DATA: {
	notes: NoteInput[];
	filters: PropertyFilter[];
	steps: PipelineStep[];
	recipe: WranglerRecipe;
} = {
	notes: [
		{
			path: 'Projects/Q4 Launch.md',
			content: '---\nstatus: draft-v1\npriority: "2"\ndue: 2026/12/01\nowner_first: Ada\nowner_last: Lovelace\n---\n# Q4 launch\n',
		},
		{
			path: 'Projects/Mobile App.md',
			content: '---\nstatus: draft-v2\npriority: "1"\ndue: 2026/11/30\nowner_first: Grace\nowner_last: Hopper\n---\n# Mobile app\n',
		},
		{
			path: 'Archive/Old Note.md',
			content: '---\nstatus: archived\npriority: "5"\n---\n# Old note\n',
		},
	],
	filters: [{ key: 'status', operator: 'contains', value: 'draft' }],
	steps: [
		{ kind: 'type-cast', key: 'priority', targetType: 'number' },
		{ kind: 'type-cast', key: 'due', targetType: 'date' },
		{ kind: 'regex-replace', key: 'status', pattern: '^draft-v\\d+$', flags: 'i', replacement: 'in-progress' },
		{
			kind: 'merge-keys',
			sourceKeys: ['owner_first', 'owner_last'],
			targetKey: 'owner',
			mode: 'join',
			separator: ' ',
			deleteSources: true,
		},
	],
	recipe: {
		id: 'normalize-projects',
		name: 'Normalize project properties',
		scope: { type: 'vault', value: '' },
		filters: [{ key: 'status', operator: 'contains', value: 'draft' }],
		steps: [
			{ kind: 'type-cast', key: 'priority', targetType: 'number' },
			{ kind: 'type-cast', key: 'due', targetType: 'date' },
		],
	},
};

const DEMOS: Record<string, (el: HTMLElement) => void> = {
	unlimited: (el) => {
		const bigSet: NoteInput[] = Array.from({ length: 32 }, (_, i) => ({
			path: `Projects/Note-${i + 1}.md`,
			content: '---\nstatus: draft\n---\nBody\n',
		}));
		const freePreview = planBatchWrangle(
			bigSet,
			{ type: 'folder', value: 'Projects' },
			[],
			[{ kind: 'insert', key: 'reviewed', value: 'true', valueType: 'boolean', overwrite: false }],
			false,
		);
		const proPreview = planBatchWrangle(
			bigSet,
			{ type: 'vault', value: '' },
			[],
			[{ kind: 'insert', key: 'reviewed', value: 'true', valueType: 'boolean', overwrite: false }],
			true,
		);
		const lines = [
			`Free mode: ${freePreview.changedCount} planned, ${freePreview.skippedByFreeLimit} skipped (25-note cap)`,
			`Pro mode: ${proPreview.changedCount} planned across entire vault, 0 skipped`,
		];
		demoText(el, 'Pro lifts the 25-note cap and unlocks full-vault scope:', lines.join('\n'));
	},
	pipeline: (el) => {
		const preview = planBatchWrangle(
			SAMPLE_WRANGLER_DATA.notes,
			{ type: 'vault', value: '' },
			SAMPLE_WRANGLER_DATA.filters,
			SAMPLE_WRANGLER_DATA.steps,
			true,
		);
		const first = preview.plans[0];
		const lines = first
			? [
					`Matched ${preview.changedCount} of ${preview.totalScanned} notes (filtered out Archive/Old Note.md)`,
					`Diff for ${first.path}:`,
					...first.diffLines.map((d) =>
						d.kind === 'same' ? `  ${d.beforeLine}` : `- ${d.beforeLine || '(none)'}  |  + ${d.afterLine || '(removed)'}`,
					),
				]
			: ['No changes'];
		demoText(el, 'Chained pipeline (type-cast + regex + merge keys) dry-run diff:', lines.join('\n'));
	},
	recipes: (el) => {
		const r = SAMPLE_WRANGLER_DATA.recipe;
		const lines = [
			`Recipe: ${r.name} (scope: ${r.scope.type})`,
			`Filters: ${r.filters.map((f) => `${f.key} ${f.operator} "${f.value ?? ''}"`).join(' AND ')}`,
			`Steps: ${r.steps.length} chained operations ready for one-click execution`,
		];
		demoText(el, 'Saved wrangler recipe ready to run anytime:', lines.join('\n'));
	},
	undo: (el) => {
		const stack = new UndoStack();
		const preview = planBatchWrangle(
			SAMPLE_WRANGLER_DATA.notes,
			{ type: 'vault', value: '' },
			SAMPLE_WRANGLER_DATA.filters,
			SAMPLE_WRANGLER_DATA.steps,
			true,
		);
		const snapshots = preview.plans
			.filter((p) => p.changed)
			.map((p) => {
				const orig = SAMPLE_WRANGLER_DATA.notes.find((n) => n.path === p.path)!;
				return { path: p.path, before: orig.content, after: p.nextContent };
			});
		stack.push('Normalize project properties', snapshots);
		const popped = stack.pop();
		const lines = [
			`Recorded ${snapshots.length} note snapshots before atomic write`,
			`One-click undo restores ${popped?.files.length ?? 0} notes: ${(popped?.files ?? []).map((f) => f.path).join(', ')}`,
		];
		demoText(el, 'Atomic batch undo stack simulation:', lines.join('\n'));
	},
};

export function whatProFeatures(): WhatProDemoFeature[] {
	return PRO_FEATURES.map((f) => ({
		...f,
		demo:
			DEMOS[f.id] ??
			((el: HTMLElement) => {
				el.createEl('p', { text: f.line });
			}),
	}));
}

export function openWhatPro(
	app: App,
	pro: SponsorsManager | null,
	pluginId: string,
	pluginName: string,
): WhatProModal {
	return showWhatProAdds(
		app,
		pro,
		{ pluginId, pluginName, features: whatProFeatures(), priceText: PRO_UI.priceText },
		SPONSORS,
	);
}
