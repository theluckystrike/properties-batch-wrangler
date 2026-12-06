import { describe, expect, it } from 'vitest';
import vectors from './vectors/properties-batch-wrangler.json';
import {
	extractInlineAndFrontmatterTags,
	isValidIsoDate,
	normalizeDateString,
	parseFrontmatter,
	unquoteYamlScalar,
} from '../src/frontmatter';
import type { NoteInput, NoteScope, PipelineStep, PropertyFilter } from '../src/types';
import {
	buildPropertyInventory,
	castPropertyValue,
	FREE_NOTE_LIMIT,
	planBatchWrangle,
	planSingleNotePipeline,
} from '../src/wrangler';

describe('golden spec vectors', () => {
	for (const c of vectors.cases) {
		it(c.name, () => {
			const [path, content, scope, filters, steps] = c.args as [
				string,
				string,
				NoteScope,
				PropertyFilter[],
				PipelineStep[],
			];
			const actual = planSingleNotePipeline(path, content, scope, filters, steps);
			expect(actual).toEqual(c.expected);
		});
	}
});

describe('frontmatter parsing and dates', () => {
	it('validates calendar dates and rejects impossible dates', () => {
		expect(isValidIsoDate('2026-11-26')).toBe(true);
		expect(isValidIsoDate('2024-02-29')).toBe(true);
		expect(isValidIsoDate('2026-02-30')).toBe(false);
		expect(normalizeDateString('2026/1/5')).toBe('2026-01-05');
		expect(normalizeDateString('2026-11-26T10:30:00Z')).toBe('2026-11-26');
		expect(normalizeDateString('2026/02/30')).toBeNull();
	});

	it('creates frontmatter cleanly when inserting into a note without frontmatter', () => {
		const plan = planSingleNotePipeline(
			'Projects/Plain.md',
			'# Heading\nParagraph text.\n',
			{ type: 'folder', value: 'Projects' },
			[],
			[{ kind: 'insert', key: 'status', value: 'draft', valueType: 'string', overwrite: false }],
		);
		expect(plan.changed).toBe(true);
		expect(plan.nextContent).toBe('---\nstatus: draft\n---\n# Heading\nParagraph text.\n');
	});

	it('preserves CRLF line endings when modifying frontmatter', () => {
		const parsed = parseFrontmatter('---\r\ntitle: Test\r\n---\r\nBody\r\n');
		expect(parsed.eol).toBe('\r\n');
		const plan = planSingleNotePipeline(
			'Projects/Win.md',
			'---\r\ntitle: Test\r\n---\r\nBody\r\n',
			{ type: 'folder', value: 'Projects' },
			[],
			[{ kind: 'insert', key: 'reviewed', value: 'true', valueType: 'boolean', overwrite: false }],
		);
		expect(plan.nextContent).toBe('---\r\ntitle: Test\r\nreviewed: true\r\n---\r\nBody\r\n');
	});
});

describe('type casting and regex safety', () => {
	it('casts across string, number, boolean, date, and list', () => {
		expect(castPropertyValue('42', 'number')).toEqual({ ok: true, value: 42 });
		expect(castPropertyValue('yes', 'boolean')).toEqual({ ok: true, value: true });
		expect(castPropertyValue('0', 'boolean')).toEqual({ ok: true, value: false });
		expect(castPropertyValue('2026/07/04', 'date')).toEqual({ ok: true, value: '2026-07-04' });
		expect(castPropertyValue('a, b, c', 'list')).toEqual({ ok: true, value: ['a', 'b', 'c'] });
		expect(castPropertyValue(['x', 'y'], 'string')).toEqual({ ok: true, value: 'x, y' });
		expect(castPropertyValue('not-a-num', 'number').ok).toBe(false);
	});

	it('handles invalid regex patterns gracefully without throwing', () => {
		const plan = planSingleNotePipeline(
			'Projects/Re.md',
			'---\nstatus: draft\n---\n',
			{ type: 'vault', value: '' },
			[],
			[{ kind: 'regex-replace', key: 'status', pattern: '[unclosed', flags: 'g', replacement: 'x' }],
		);
		expect(plan.changed).toBe(false);
		expect(plan.error).toContain('Invalid regular expression');
	});

	it('applies regex-replace to list items as well as strings', () => {
		const plan = planSingleNotePipeline(
			'Projects/List.md',
			'---\ntags:\n  - old-alpha\n  - old-beta\n---\n',
			{ type: 'vault', value: '' },
			[],
			[{ kind: 'regex-replace', key: 'tags', pattern: '^old-', flags: '', replacement: 'new-' }],
		);
		expect(plan.changed).toBe(true);
		expect(plan.afterFrontmatter).toContain('  - new-alpha');
		expect(plan.afterFrontmatter).toContain('  - new-beta');
	});
});

describe('free 25-note cap and property inventory', () => {
	it('caps Free batches at 25 notes and unlocks all notes in Pro', () => {
		const notes: NoteInput[] = Array.from({ length: 30 }, (_, i) => ({
			path: `Projects/Note-${i + 1}.md`,
			content: '---\nstatus: draft\n---\nBody\n',
		}));
		const steps: PipelineStep[] = [
			{ kind: 'insert', key: 'reviewed', value: 'true', valueType: 'boolean', overwrite: false },
		];

		const freePreview = planBatchWrangle(notes, { type: 'folder', value: 'Projects' }, [], steps, false);
		expect(freePreview.totalMatched).toBe(30);
		expect(freePreview.cappedByFreeLimit).toBe(true);
		expect(freePreview.freeLimit).toBe(FREE_NOTE_LIMIT);
		expect(freePreview.changedCount).toBe(25);
		expect(freePreview.skippedByFreeLimit).toBe(5);

		const proPreview = planBatchWrangle(notes, { type: 'vault', value: '' }, [], steps, true);
		expect(proPreview.cappedByFreeLimit).toBe(false);
		expect(proPreview.changedCount).toBe(30);
		expect(proPreview.skippedByFreeLimit).toBe(0);
	});

	it('builds a sorted property inventory with detected types and sample values', () => {
		const notes: NoteInput[] = [
			{ path: 'A.md', content: '---\nstatus: active\npriority: 1\ndue: 2026-12-01\n---\n' },
			{ path: 'B.md', content: '---\nstatus: draft\npriority: "2"\nempty_key:\n---\n' },
		];
		const inv = buildPropertyInventory(notes, { type: 'vault', value: '' });
		expect(inv.map((i) => i.key)).toEqual(['priority', 'status', 'due', 'empty_key']);
		const priority = inv.find((i) => i.key === 'priority');
		expect(priority?.noteCount).toBe(2);
		expect(priority?.types).toEqual(['number', 'string']);
		const emptyKey = inv.find((i) => i.key === 'empty_key');
		expect(emptyKey?.types).toEqual([]);
	});
});

describe('lossless YAML frontmatter preservation and edge cases', () => {
	it('preserves zero-indented lists, block scalars, nested maps, lists of objects, and comments', () => {
		const original = [
			'---',
			'# Header comment',
			'tags:',
			'- book',
			'- sci-fi',
			'summary: |',
			'  Line one',
			'  Line two',
			'meta:',
			'  author: Ada',
			'  year: 1843',
			'people:',
			'  - name: Ada',
			'    role: lead',
			'---',
			'# Note body',
			'',
		].join('\n');

		const plan = planSingleNotePipeline(
			'Reading/Ada.md',
			original,
			{ type: 'tag', value: 'book' },
			[],
			[{ kind: 'insert', key: 'reviewed', value: 'true', valueType: 'boolean', overwrite: false }],
		);

		expect(plan.matchedScope).toBe(true);
		expect(plan.changed).toBe(true);
		expect(plan.nextContent).toContain('# Header comment');
		expect(plan.nextContent).toContain('tags:\n- book\n- sci-fi');
		expect(plan.nextContent).toContain('summary: |\n  Line one\n  Line two');
		expect(plan.nextContent).toContain('meta:\n  author: Ada\n  year: 1843');
		expect(plan.nextContent).toContain('people:\n  - name: Ada\n    role: lead');
		expect(plan.nextContent).toContain('reviewed: true');
		expect(plan.nextContent.endsWith('# Note body\n')).toBe(true);
	});

	it('unescapes escaped backslashes without mangling sequences and ignores non-tags in code/links', () => {
		expect(unquoteYamlScalar('"a\\\\nb"')).toBe('a\\nb');
		expect(unquoteYamlScalar('"line1\\nline2"')).toBe('line1\nline2');

		const parsed = parseFrontmatter(
			'---\ntags: [book]\n---\nSee [section](#anchor) and `#in-code` and #123 and #café\n```\n#fenced\n```\n',
		);
		const tags = extractInlineAndFrontmatterTags(parsed);
		expect(tags).toContain('book');
		expect(tags).toContain('café');
		expect(tags).not.toContain('anchor');
		expect(tags).not.toContain('in-code');
		expect(tags).not.toContain('123');
		expect(tags).not.toContain('fenced');
	});

	it('supports case-insensitive folder scope, overwrite true, all 7 filter operators, list merge dedup, and split to list', () => {
		const note = '---\nstatus: draft\nrating: 4\ntags: [alpha, beta]\nextra: [beta, gamma]\ncsv: one, two, three\n---\nBody\n';
		const plan = planSingleNotePipeline(
			'projects/Item.md',
			note,
			{ type: 'folder', value: 'PROJECTS' },
			[
				{ key: 'status', operator: 'exists' },
				{ key: 'missing', operator: 'not-exists' },
				{ key: 'status', operator: 'equals', value: 'draft' },
				{ key: 'status', operator: 'not-equals', value: 'done' },
				{ key: 'status', operator: 'contains', value: 'raf' },
				{ key: 'status', operator: 'regex', value: '^dr' },
				{ key: 'rating', operator: 'type-is', value: 'number' },
			],
			[
				{ kind: 'insert', key: 'status', value: 'published', valueType: 'string', overwrite: true },
				{ kind: 'merge-keys', sourceKeys: ['tags', 'extra'], targetKey: 'all_tags', mode: 'list', separator: ', ', deleteSources: false },
				{ kind: 'split-key', sourceKey: 'csv', delimiter: ',', targetKeys: [], deleteSource: false },
			],
		);
		expect(plan.matchedScope).toBe(true);
		expect(plan.matchedFilters).toBe(true);
		expect(plan.changed).toBe(true);
		expect(plan.afterFrontmatter).toContain('status: published');
		expect(plan.afterFrontmatter).toContain('all_tags:\n  - alpha\n  - beta\n  - gamma');
		expect(plan.afterFrontmatter).toContain('csv:\n  - one\n  - two\n  - three');
	});

	it('renames with overwrite true when target key appears earlier than source key without data loss', () => {
		const note = '---\nstate: old-value\ntitle: Doc\nstatus: new-value\n---\nBody\n';
		const plan = planSingleNotePipeline(
			'Projects/Doc.md',
			note,
			{ type: 'vault', value: '' },
			[],
			[{ kind: 'rename', fromKey: 'status', toKey: 'state', overwrite: true }],
		);
		expect(plan.changed).toBe(true);
		expect(plan.nextContent).toBe('---\nstate: new-value\ntitle: Doc\n---\nBody\n');
	});

	it('quotes leading hash strings, supports single-occurrence regex replace with empty flags, and flags invalid filter regex', () => {
		const hashPlan = planSingleNotePipeline(
			'Projects/Color.md',
			'---\ntitle: Color\n---\nBody\n',
			{ type: 'vault', value: '' },
			[],
			[
				{ kind: 'insert', key: 'color', value: '#ff5500', valueType: 'string', overwrite: false },
				{ kind: 'insert', key: 'flag', value: 'Yes', valueType: 'string', overwrite: false },
			],
		);
		expect(hashPlan.afterFrontmatter).toContain('color: "#ff5500"');
		expect(hashPlan.afterFrontmatter).toContain('flag: "Yes"');

		const singleRe = planSingleNotePipeline(
			'Projects/Slug.md',
			'---\nslug: a-b-c\n---\n',
			{ type: 'vault', value: '' },
			[],
			[{ kind: 'regex-replace', key: 'slug', pattern: '-', flags: '', replacement: '_' }],
		);
		expect(singleRe.afterFrontmatter).toBe('slug: a_b-c');

		const badFilter = planSingleNotePipeline(
			'Projects/Slug.md',
			'---\nslug: a-b-c\n---\n',
			{ type: 'vault', value: '' },
			[{ key: 'slug', operator: 'regex', value: '[bad' }],
			[{ kind: 'delete', key: 'slug' }],
		);
		expect(badFilter.changed).toBe(false);
		expect(badFilter.error).toContain('Invalid filter regular expression');
	});

	it('rejects invalid typed inserts and invalid property keys and quotes numeric edge literals', () => {
		const badDate = planSingleNotePipeline(
			'Projects/D.md',
			'---\ntitle: D\n---\n',
			{ type: 'vault', value: '' },
			[],
			[{ kind: 'insert', key: 'due', value: '2026-02-30', valueType: 'date', overwrite: false }],
		);
		expect(badDate.changed).toBe(false);
		expect(badDate.error).toContain('Invalid date value');

		const badNum = planSingleNotePipeline(
			'Projects/D.md',
			'---\ntitle: D\n---\n',
			{ type: 'vault', value: '' },
			[],
			[{ kind: 'insert', key: 'priority', value: 'abc', valueType: 'number', overwrite: false }],
		);
		expect(badNum.changed).toBe(false);
		expect(badNum.error).toContain('Invalid number value');

		const badKey = planSingleNotePipeline(
			'Projects/D.md',
			'---\ntitle: D\n---\n',
			{ type: 'vault', value: '' },
			[],
			[{ kind: 'insert', key: 'a: b', value: 'x', valueType: 'string', overwrite: false }],
		);
		expect(badKey.changed).toBe(false);
		expect(badKey.error).toContain('Invalid property key');

		const edgeStrings = planSingleNotePipeline(
			'Projects/D.md',
			'---\nstatus: draft # inline comment\n---\n',
			{ type: 'vault', value: '' },
			[],
			[
				{ kind: 'insert', key: 'sci', value: '1e3', valueType: 'string', overwrite: false },
				{ kind: 'insert', key: 'hex', value: '0x1F', valueType: 'string', overwrite: false },
				{ kind: 'insert', key: 'inf', value: '.inf', valueType: 'string', overwrite: false },
			],
		);
		expect(edgeStrings.afterFrontmatter).toContain('sci: "1e3"');
		expect(edgeStrings.afterFrontmatter).toContain('hex: "0x1F"');
		expect(edgeStrings.afterFrontmatter).toContain('inf: ".inf"');
		expect(parseFrontmatter('---\nstatus: draft # inline comment\n---\n').data.status).toBe('draft');
	});

	it('preserves UTF-8 BOM, rejects empty folder scope, and aligns LCS diff when deleting top key', () => {
		const bomPlan = planSingleNotePipeline(
			'Projects/Bom.md',
			'\uFEFF---\ntitle: Bom\n---\nBody\n',
			{ type: 'folder', value: 'Projects' },
			[],
			[{ kind: 'insert', key: 'status', value: 'ok', valueType: 'string', overwrite: false }],
		);
		expect(bomPlan.changed).toBe(true);
		expect(bomPlan.nextContent).toBe('\uFEFF---\ntitle: Bom\nstatus: ok\n---\nBody\n');

		const emptyFolder = planSingleNotePipeline(
			'Projects/Bom.md',
			'---\ntitle: Bom\n---\n',
			{ type: 'folder', value: '' },
			[],
			[{ kind: 'delete', key: 'title' }],
		);
		expect(emptyFolder.matchedScope).toBe(false);

		const delTop = planSingleNotePipeline(
			'Projects/Del.md',
			'---\nobsolete: true\ntitle: Keep\nstatus: active\n---\n',
			{ type: 'vault', value: '' },
			[],
			[{ kind: 'delete', key: 'obsolete' }],
		);
		expect(delTop.diffLines).toEqual([
			{ kind: 'removed', beforeLine: 'obsolete: true', afterLine: '' },
			{ kind: 'same', beforeLine: 'title: Keep', afterLine: 'title: Keep' },
			{ kind: 'same', beforeLine: 'status: active', afterLine: 'status: active' },
		]);
	});

	it('handles trailing spaces on closing frontmatter delimiter, loose dates, and quoted wikilinks in flow lists', () => {
		const parsed = parseFrontmatter('---\ntitle: Spaces\nlinks: [alpha, "[[Doe, Jane]]", beta]\n---   \nBody\n');
		expect(parsed.hasFrontmatter).toBe(true);
		expect(parsed.data.title).toBe('Spaces');
		expect(parsed.body).toBe('Body\n');
		expect(parsed.data.links).toEqual(['alpha', '[[Doe, Jane]]', 'beta']);

		expect(normalizeDateString('2026-4-5')).toBe('2026-04-05');
		expect(normalizeDateString('2026.4.5')).toBe('2026-04-05');
		expect(normalizeDateString('2026.02.30')).toBeNull();
	});
});
