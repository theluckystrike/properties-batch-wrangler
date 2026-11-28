// Pro through GitHub Sponsors. product.yaml pro: holds the same values; fx check compares them.
// This file is the one Pro facade: every Pro check in the plugin calls isPro() or onProChange().
import type { SponsorsConfig, SponsorsManager } from './license/index';
import { showProNoticeWithWhatPro } from './license/github-obsidian';

export const SPONSORS: SponsorsConfig = {
	clientId: 'Ov23lic5UPGPZqhBlBGg',
	sponsorLogin: 'theluckystrike',
	minMonthlyUsd: 5,
	oneTimeUsd: 15,
	oneTimeMonths: 0,
	scope: 'read:user',
};

export const PRO_UI = {
	proSummary:
		'Pro adds unlimited vault-wide batches, chained multi-step property pipelines with type-casting, regex replace, merge/split keys, conditional filters, side-by-side diff previews, saved recipes, and one-click atomic undo.',
	priceText: 'Sponsor $5 a month, or $15 once. When you have paid $15 in total, Pro stays on.',
};

export type ProUpgradeSurface = 'free-limit' | 'pipeline' | 'diff' | 'recipes' | 'undo' | 'settings';

export function proUpgradeUrl(surface: ProUpgradeSurface): string {
	return `https://notemods.com/pro/go?p=properties-batch-wrangler&s=${surface}`;
}

let manager: SponsorsManager | null = null;
let whatPro: (() => void) | null = null;

export function bindPro(m: SponsorsManager | null): void {
	manager = m;
}

export function isPro(): boolean {
	return manager?.isPro() ?? false;
}

export function onProChange(cb: () => void): () => void {
	return manager ? manager.onChange(cb) : () => undefined;
}

export function bindWhatPro(open: (() => void) | null): void {
	whatPro = open;
}

export function proNotice(lead: string): void {
	showProNoticeWithWhatPro(manager, lead, () => whatPro?.());
}
