// The Pro features of this plugin, one line each. The "What Pro adds" window, the README Pro section and notemods.com
// use these lines word for word. Each gate is a text of the Pro check in src; tests/what-pro.test.ts checks it.
// No imports with code: tools and tests read this file as plain data.
import type { WhatProFeature } from './license/github-obsidian';

export const PRO_FEATURES: WhatProFeature[] = [
	{
		id: 'unlimited',
		line: 'Wrangle unlimited notes across your entire vault without the 25-note free limit or folder restriction.',
		gate: { file: 'src/main.ts', text: "if (!this.needPro('Unlimited vault-wide wrangling')) return;" },
	},
	{
		id: 'pipeline',
		line: 'Chain multi-step property pipelines with type-casting, regex replace, merge/split keys, filters, and side-by-side diffs.',
		gate: { file: 'src/main.ts', text: "if (!this.needPro('Multi-step property pipelines')) return;" },
	},
	{
		id: 'recipes',
		line: 'Save, edit, and run reusable multi-step wrangler recipes in one click from settings or the command palette.',
		gate: { file: 'src/main.ts', text: "if (!this.needPro('Saved wrangler recipes')) return;" },
	},
	{
		id: 'undo',
		line: 'Revert an entire batch atomically in one click while automatically skipping notes edited after the batch.',
		gate: { file: 'src/main.ts', text: "if (!this.needPro('One-click batch undo')) return 0;" },
	},
];
