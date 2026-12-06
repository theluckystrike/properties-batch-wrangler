import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PRO_VALUE_HEADLINE, missingGates, whatProModel, whatProMonthlyUrl, whatProUrl } from '../src/license/github-obsidian';
import { TIER2_CUTOFF_MS } from '../src/license/github';
import { PRO_FEATURES } from '../src/pro-features';
import { PRO_UI, SPONSORS } from '../src/pro';
import { SAMPLE_WRANGLER_DATA, whatProFeatures } from '../src/what-pro';
import manifest from '../manifest.json';

const ROOT = join(import.meta.dirname, '..');
const read = (file: string): string | null => {
	try {
		return readFileSync(join(ROOT, file), 'utf8');
	} catch {
		return null;
	}
};

const runDemo = (id: string): HTMLElement => {
	const el = document.createElement('div');
	const f = whatProFeatures().find((x) => x.id === id);
	if (!f) throw new Error(`no feature ${id}`);
	f.demo(el);
	return el;
};

describe('What Pro adds: feature list', () => {
	it('lists the 4 Pro features of the plugin, one line each', () => {
		expect(PRO_FEATURES.map((f) => f.id)).toEqual(['unlimited', 'pipeline', 'recipes', 'undo']);
		for (const f of PRO_FEATURES) expect(f.line).toMatch(/^[A-Z].{20,160}\.$/);
		expect(whatProFeatures().map((f) => f.line)).toEqual(PRO_FEATURES.map((f) => f.line));
	});

	it('each listed feature has its Pro gate in src', () => {
		expect(missingGates(PRO_FEATURES, read)).toEqual([]);
	});

	it('negative control: a listed feature without a gate in src fails the gate check', () => {
		const ghost = {
			id: 'ghost',
			line: 'Sync properties to an external cloud database.',
			gate: { file: 'src/main.ts', text: "if (!this.needPro('Cloud sync')) return;" },
		};
		expect(missingGates([...PRO_FEATURES, ghost], read)).toEqual(['ghost']);
	});

	it('the README Pro section has the same lines and the same price text', () => {
		const readme = read('README.md') ?? '';
		const section = readme.slice(readme.indexOf('\n## Pro\n'));
		expect(section.startsWith('\n## Pro\n')).toBe(true);
		for (const f of PRO_FEATURES) expect(section).toContain(`\n- ${f.line}\n`);
		expect(section).toContain(PRO_UI.priceText);
	});
});

describe('What Pro adds: price and button', () => {
	it('builds one-time ($29) and monthly ($9/mo) Sponsor buttons with metadata_source=<plugin id>-whatpro', () => {
		const m = whatProModel(null, { pluginId: manifest.id, features: PRO_FEATURES, priceText: PRO_UI.priceText }, SPONSORS);
		expect(m.sponsorText).toBe('Sponsor $29 once');
		expect(m.sponsorUrl).toBe(
			'https://github.com/sponsors/theluckystrike/sponsorships?tier_id=690565&frequency=one-time&metadata_source=properties-batch-wrangler-whatpro-all',
		);
		expect(m.sponsorUrl).toBe(whatProUrl(SPONSORS, manifest.id));
		expect(m.monthlySponsorText).toBe('Sponsor $9/mo (cancel anytime)');
		expect(m.monthlySponsorUrl).toBe(
			'https://github.com/sponsors/theluckystrike/sponsorships?tier_id=690564&frequency=recurring&metadata_source=properties-batch-wrangler-whatpro-all',
		);
		expect(m.monthlySponsorUrl).toBe(whatProMonthlyUrl(SPONSORS, manifest.id));
		expect(m.priceText).toBe(PRO_UI.priceText);
		expect(TIER2_CUTOFF_MS).toBe(Date.parse('2026-12-04T00:00:00Z'));
		expect(PRO_VALUE_HEADLINE).toContain('278+');
	});
});

describe('What Pro adds: interactive demos', () => {
	const codes = (el: HTMLElement): string[] => [...el.querySelectorAll('code')].map((c) => c.textContent ?? '');

	it('runs all 4 demos cleanly without mutating SAMPLE_WRANGLER_DATA', () => {
		const snapshot = JSON.stringify(SAMPLE_WRANGLER_DATA);
		for (const f of PRO_FEATURES) {
			const el = runDemo(f.id);
			expect(codes(el).length).toBeGreaterThan(0);
			expect(el.textContent).not.toContain('could not run');
		}
		expect(JSON.stringify(SAMPLE_WRANGLER_DATA)).toBe(snapshot);
	});

	it('pipeline demo shows exact type-cast, regex, and merge-key diff output', () => {
		const out = codes(runDemo('pipeline')).join('\n');
		expect(out).toContain('priority: 1');
		expect(out).toContain('due: 2026-11-30');
		expect(out).toContain('owner: Grace Hopper');
	});

	it('unlimited demo contrasts the 25-note free cap with Pro full-vault scope', () => {
		const out = codes(runDemo('unlimited')).join('\n');
		expect(out).toContain('25 planned');
		expect(out).toContain('32 planned');
	});
});

describe('What Pro adds: entry points', () => {
	const main = read('src/main.ts') ?? '';
	const settings = read('src/settings.ts') ?? '';

	it('has one command and opens the window only from a user action', () => {
		expect(main).toContain("this.addCommand({ id: 'what-pro-adds', name: WHAT_PRO_TITLE, callback: () => this.openWhatPro() });");
		const onload = main.slice(main.indexOf('async onload()'), main.indexOf('onunload()'));
		expect(onload.match(/openWhatPro\(\)/g)).toHaveLength(2);
		expect(onload).toContain('bindWhatPro(() => this.openWhatPro());');
	});

	it('has the settings button and the notice link', () => {
		expect(settings).toContain('sponsorsSettingItemsWithWhatPro(p.pro, PRO_UI, () => p.openWhatPro())');
		expect(read('src/pro.ts')).toContain('showProNoticeWithWhatPro(manager, lead, () => whatPro?.());');
	});
});
