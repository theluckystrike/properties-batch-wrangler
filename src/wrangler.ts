import {
	detectPropertyType,
	extractInlineAndFrontmatterTags,
	isValidPropertyKey,
	normalizeDateString,
	parseFrontmatter,
	parseYamlScalar,
	rebuildNoteContent,
} from './frontmatter';
import type {
	BatchWranglePreview,
	DiffLine,
	NoteInput,
	NoteScope,
	NoteWranglePlan,
	PipelineStep,
	PropertyChangeSummary,
	PropertyFilter,
	PropertyInventoryItem,
	PropertyValueType,
} from './types';

export const FREE_NOTE_LIMIT = 25;

export const VALID_PROPERTY_TYPES: readonly PropertyValueType[] = ['string', 'number', 'boolean', 'date', 'list'];

function scalarToString(v: unknown): string {
	if (typeof v === 'string') return v;
	if (typeof v === 'number' || typeof v === 'boolean') return String(v);
	if (v === null || v === undefined) return '';
	return JSON.stringify(v);
}

export function normalizeFolderPrefix(raw: string): string {
	return raw.trim().replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
}

export function normalizeTag(raw: string): string {
	return raw.trim().replace(/^#+/, '').toLowerCase();
}

export function matchesScope(note: NoteInput, scope: NoteScope): boolean {
	if (scope.type === 'vault') return true;
	if (scope.type === 'folder') {
		const prefix = normalizeFolderPrefix(scope.value).toLowerCase();
		if (prefix === '') return false;
		const pathLower = note.path.replace(/^\/+/, '').toLowerCase();
		return pathLower.startsWith(`${prefix}/`);
	}
	const targetTag = normalizeTag(scope.value);
	if (targetTag === '') return false;
	const parsed = parseFrontmatter(note.content);
	const tags = extractInlineAndFrontmatterTags(parsed, note.tags);
	return tags.some((t) => t === targetTag || t.startsWith(`${targetTag}/`));
}

export function matchesFilters(
	data: Record<string, unknown>,
	filters: PropertyFilter[],
	opaqueKeys?: Set<string>,
): boolean {
	for (const filter of filters) {
		const key = filter.key.trim();
		if (key === '') continue;
		const exists = Object.prototype.hasOwnProperty.call(data, key) && data[key] !== undefined && data[key] !== null;
		const isOpaque = opaqueKeys?.has(key) ?? false;
		const val = data[key];
		const expected = filter.value ?? '';

		switch (filter.operator) {
			case 'exists':
				if (!exists) return false;
				break;
			case 'not-exists':
				if (exists) return false;
				break;
			case 'equals':
				if (!exists || isOpaque) return false;
				if (Array.isArray(val)) {
					if (!(val as unknown[]).map((v) => scalarToString(v)).includes(expected)) return false;
				} else if (scalarToString(val) !== expected) {
					return false;
				}
				break;
			case 'not-equals':
				if (exists) {
					if (Array.isArray(val)) {
						if ((val as unknown[]).map((v) => scalarToString(v)).includes(expected)) return false;
					} else if (scalarToString(val) === expected) {
						return false;
					}
				}
				break;
			case 'contains':
				if (!exists) return false;
				if (Array.isArray(val)) {
					if (!(val as unknown[]).some((v) => scalarToString(v).toLowerCase().includes(expected.toLowerCase()))) return false;
				} else if (!scalarToString(val).toLowerCase().includes(expected.toLowerCase())) {
					return false;
				}
				break;
			case 'regex': {
				if (!exists) return false;
				try {
					const re = new RegExp(expected);
					if (Array.isArray(val)) {
						if (!(val as unknown[]).some((v) => re.test(scalarToString(v)))) return false;
					} else if (!re.test(scalarToString(val))) {
						return false;
					}
				} catch {
					return false;
				}
				break;
			}
			case 'type-is':
				if (!exists) return false;
				if (detectPropertyType(val) !== expected) return false;
				break;
		}
	}
	return true;
}

export function castPropertyValue(value: unknown, targetType: PropertyValueType): { ok: boolean; value: unknown } {
	if (value === undefined || value === null) return { ok: false, value };

	switch (targetType) {
		case 'string': {
			if (Array.isArray(value)) {
				return { ok: true, value: (value as unknown[]).map((v) => scalarToString(v)).join(', ') };
			}
			return { ok: true, value: scalarToString(value) };
		}
		case 'number': {
			if (typeof value === 'number') return { ok: Number.isFinite(value), value };
			if (typeof value === 'boolean') return { ok: true, value: value ? 1 : 0 };
			if (typeof value === 'string') {
				const trimmed = value.trim();
				if (trimmed === '') return { ok: false, value };
				const num = Number(trimmed);
				return Number.isFinite(num) ? { ok: true, value: num } : { ok: false, value };
			}
			return { ok: false, value };
		}
		case 'boolean': {
			if (typeof value === 'boolean') return { ok: true, value };
			if (typeof value === 'number') return { ok: true, value: value !== 0 };
			if (typeof value === 'string') {
				const lower = value.trim().toLowerCase();
				if (lower === 'true' || lower === 'yes' || lower === '1') return { ok: true, value: true };
				if (lower === 'false' || lower === 'no' || lower === '0') return { ok: true, value: false };
			}
			return { ok: false, value };
		}
		case 'date': {
			if (typeof value === 'string') {
				const norm = normalizeDateString(value);
				return norm ? { ok: true, value: norm } : { ok: false, value };
			}
			return { ok: false, value };
		}
		case 'list': {
			if (Array.isArray(value)) return { ok: true, value: [...(value as unknown[])] };
			if (typeof value === 'string') {
				const trimmed = value.trim();
				if (trimmed === '') return { ok: true, value: [] };
				if (trimmed.includes(',')) {
					return {
						ok: true,
						value: trimmed
							.split(',')
							.map((p) => p.trim())
							.filter((p) => p.length > 0),
					};
				}
				return { ok: true, value: [trimmed] };
			}
			return { ok: true, value: [value] };
		}
	}
}

export function parseTypedInput(raw: string, valueType?: PropertyValueType): { ok: boolean; value: unknown } {
	if (!valueType) return { ok: true, value: parseYamlScalar(raw) };
	if (valueType === 'string') return { ok: true, value: raw };
	return castPropertyValue(raw, valueType);
}

function valuesEqual(a: unknown, b: unknown): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}

export function computeFrontmatterDiff(before: string, after: string): DiffLine[] {
	const a = before === '' ? [] : before.split('\n');
	const b = after === '' ? [] : after.split('\n');
	const m = a.length;
	const n = b.length;

	// Standard LCS table for clean line alignment
	const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
	for (let i = m - 1; i >= 0; i--) {
		for (let j = n - 1; j >= 0; j--) {
			if (a[i] === b[j]) {
				dp[i]![j] = dp[i + 1]![j + 1]! + 1;
			} else {
				dp[i]![j] = Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
			}
		}
	}

	const raw: Array<{ op: 'same' | 'del' | 'add'; line: string }> = [];
	let i = 0;
	let j = 0;
	while (i < m && j < n) {
		if (a[i] === b[j]) {
			raw.push({ op: 'same', line: a[i]! });
			i++;
			j++;
		} else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
			raw.push({ op: 'del', line: a[i]! });
			i++;
		} else {
			raw.push({ op: 'add', line: b[j]! });
			j++;
		}
	}
	while (i < m) {
		raw.push({ op: 'del', line: a[i]! });
		i++;
	}
	while (j < n) {
		raw.push({ op: 'add', line: b[j]! });
		j++;
	}

	// Pair adjacent del+add runs into side-by-side 'changed' rows
	const diff: DiffLine[] = [];
	let idx = 0;
	while (idx < raw.length) {
		const cur = raw[idx]!;
		if (cur.op === 'same') {
			diff.push({ kind: 'same', beforeLine: cur.line, afterLine: cur.line });
			idx++;
			continue;
		}
		const dels: string[] = [];
		const adds: string[] = [];
		while (idx < raw.length && raw[idx]!.op !== 'same') {
			if (raw[idx]!.op === 'del') dels.push(raw[idx]!.line);
			else adds.push(raw[idx]!.line);
			idx++;
		}
		const maxRun = Math.max(dels.length, adds.length);
		for (let k = 0; k < maxRun; k++) {
			const bl = dels[k] ?? '';
			const al = adds[k] ?? '';
			if (bl !== '' && al !== '') {
				diff.push({ kind: 'changed', beforeLine: bl, afterLine: al });
			} else if (bl !== '') {
				diff.push({ kind: 'removed', beforeLine: bl, afterLine: '' });
			} else {
				diff.push({ kind: 'added', beforeLine: '', afterLine: al });
			}
		}
	}
	return diff;
}

export function planSingleNotePipeline(
	path: string,
	content: string,
	scope: NoteScope,
	filters: PropertyFilter[],
	steps: PipelineStep[],
	extraTags?: string[],
): NoteWranglePlan {
	const note: NoteInput = { path, content, tags: extraTags };
	const parsed = parseFrontmatter(content);
	const matchedScope = matchesScope(note, scope);

	if (!matchedScope) {
		return {
			path,
			matchedScope: false,
			matchedFilters: false,
			changed: false,
			beforeFrontmatter: parsed.rawFrontmatter,
			afterFrontmatter: parsed.rawFrontmatter,
			nextContent: content,
			changes: [],
			diffLines: [],
		};
	}

	for (const filter of filters) {
		if (filter.operator === 'regex' && filter.key.trim() !== '') {
			try {
				new RegExp(filter.value ?? '');
			} catch {
				return {
					path,
					matchedScope: true,
					matchedFilters: true,
					changed: false,
					beforeFrontmatter: parsed.rawFrontmatter,
					afterFrontmatter: parsed.rawFrontmatter,
					nextContent: content,
					changes: [],
					diffLines: [],
					error: `Invalid filter regular expression: ${filter.value ?? ''}`,
				};
			}
		}
	}

	const matchedFilters = matchesFilters(parsed.data, filters, parsed.opaqueKeys);
	if (!matchedFilters) {
		return {
			path,
			matchedScope: true,
			matchedFilters: false,
			changed: false,
			beforeFrontmatter: parsed.rawFrontmatter,
			afterFrontmatter: parsed.rawFrontmatter,
			nextContent: content,
			changes: [],
			diffLines: [],
		};
	}

	const nextKeys = [...parsed.keys];
	const nextData: Record<string, unknown> = {};
	for (const k of Object.keys(parsed.data)) {
		const v = parsed.data[k];
		nextData[k] = Array.isArray(v) ? [...(v as unknown[])] : v;
	}

	const changes: PropertyChangeSummary[] = [];
	const touchedKeys = new Set<string>();
	const renamedFromTo = new Map<string, string>();
	const renamedOpaqueSource = new Map<string, string>();
	const opaqueKeys = new Set<string>(parsed.opaqueKeys);

	const makeErrorPlan = (error: string): NoteWranglePlan => ({
		path,
		matchedScope: true,
		matchedFilters: true,
		changed: false,
		beforeFrontmatter: parsed.rawFrontmatter,
		afterFrontmatter: parsed.rawFrontmatter,
		nextContent: content,
		changes: [],
		diffLines: [],
		error,
	});

	for (const step of steps) {
		switch (step.kind) {
			case 'insert': {
				const key = step.key.trim();
				if (key === '') break;
				if (!isValidPropertyKey(key)) return makeErrorPlan(`Invalid property key: ${key}`);
				const hasKey =
					Object.prototype.hasOwnProperty.call(nextData, key) &&
					nextData[key] !== null &&
					nextData[key] !== undefined;
				if (hasKey && !step.overwrite) break;
				const parsedInput = parseTypedInput(step.value, step.valueType);
				if (!parsedInput.ok) {
					return makeErrorPlan(`Invalid ${step.valueType ?? 'property'} value for "${key}": ${step.value}`);
				}
				const before = nextData[key];
				const nextVal = parsedInput.value;
				if (hasKey && valuesEqual(before, nextVal)) break;
				if (!nextKeys.includes(key)) nextKeys.push(key);
				nextData[key] = nextVal;
				opaqueKeys.delete(key);
				touchedKeys.add(key);
				changes.push({
					key,
					action: hasKey ? 'updated' : 'inserted',
					before,
					after: nextVal,
				});
				break;
			}
			case 'rename': {
				const fromKey = step.fromKey.trim();
				const toKey = step.toKey.trim();
				if (fromKey === '' || toKey === '' || fromKey === toKey) break;
				if (!isValidPropertyKey(toKey)) return makeErrorPlan(`Invalid target property key: ${toKey}`);
				if (!Object.prototype.hasOwnProperty.call(nextData, fromKey)) break;
				const hasTarget = Object.prototype.hasOwnProperty.call(nextData, toKey);
				if (hasTarget && !step.overwrite) break;
				const val = nextData[fromKey];
				const idx = nextKeys.indexOf(fromKey);
				delete nextData[fromKey];
				if (idx !== -1) {
					nextKeys.splice(idx, 1, toKey);
				} else if (!nextKeys.includes(toKey)) {
					nextKeys.push(toKey);
				}
				nextData[toKey] = val;
				const wasOpaque = opaqueKeys.has(fromKey);
				if (wasOpaque) {
					opaqueKeys.delete(fromKey);
					opaqueKeys.add(toKey);
				}
				let origKey = fromKey;
				for (const [orig, cur] of renamedFromTo.entries()) {
					if (cur === fromKey) {
						origKey = orig;
						break;
					}
				}
				renamedFromTo.set(origKey, toKey);
				if (wasOpaque) {
					renamedOpaqueSource.set(toKey, origKey);
					touchedKeys.delete(fromKey);
					touchedKeys.delete(toKey);
				} else if (hasTarget || touchedKeys.has(fromKey)) {
					touchedKeys.delete(fromKey);
					touchedKeys.add(toKey);
				}
				changes.push({
					key: `${fromKey} -> ${toKey}`,
					action: 'renamed',
					before: val,
					after: val,
				});
				break;
			}
			case 'delete': {
				const key = step.key.trim();
				if (key === '' || !Object.prototype.hasOwnProperty.call(nextData, key)) break;
				const before = nextData[key];
				delete nextData[key];
				const idx = nextKeys.indexOf(key);
				if (idx !== -1) nextKeys.splice(idx, 1);
				opaqueKeys.delete(key);
				touchedKeys.add(key);
				changes.push({
					key,
					action: 'deleted',
					before,
					after: undefined,
				});
				break;
			}
			case 'type-cast': {
				const key = step.key.trim();
				if (key === '' || !Object.prototype.hasOwnProperty.call(nextData, key)) break;
				if (opaqueKeys.has(key)) break;
				const before = nextData[key];
				const res = castPropertyValue(before, step.targetType);
				if (!res.ok || valuesEqual(before, res.value)) break;
				nextData[key] = res.value;
				touchedKeys.add(key);
				changes.push({
					key,
					action: 'updated',
					before,
					after: res.value,
				});
				break;
			}
			case 'regex-replace': {
				const key = step.key.trim();
				if (key === '' || step.pattern === '') break;
				let re: RegExp;
				try {
					re = new RegExp(step.pattern, step.flags);
				} catch {
					return makeErrorPlan(`Invalid regular expression: ${step.pattern}`);
				}
				if (!Object.prototype.hasOwnProperty.call(nextData, key) || opaqueKeys.has(key)) break;
				const before = nextData[key];
				let after: unknown = before;
				if (typeof before === 'string') {
					after = before.replace(re, step.replacement);
				} else if (Array.isArray(before)) {
					after = (before as unknown[]).map((item): unknown =>
						typeof item === 'string' ? item.replace(re, step.replacement) : item,
					);
				}
				if (valuesEqual(before, after)) break;
				nextData[key] = after;
				touchedKeys.add(key);
				changes.push({
					key,
					action: 'updated',
					before,
					after,
				});
				break;
			}
			case 'merge-keys': {
				const targetKey = step.targetKey.trim();
				const sources = step.sourceKeys.map((k) => k.trim()).filter((k) => k.length > 0);
				if (targetKey === '' || sources.length === 0) break;
				if (!isValidPropertyKey(targetKey)) return makeErrorPlan(`Invalid target property key: ${targetKey}`);
				const presentSources = sources.filter(
					(k) => Object.prototype.hasOwnProperty.call(nextData, k) && !opaqueKeys.has(k),
				);
				if (presentSources.length === 0) break;

				const beforeTarget = nextData[targetKey];
				let merged: unknown;
				if (step.mode === 'list') {
					const acc: unknown[] = [];
					const seen = new Set<string>();
					for (const src of presentSources) {
						const v = nextData[src];
						const items: unknown[] = Array.isArray(v) ? (v as unknown[]) : v === null || v === undefined ? [] : [v];
						for (const item of items) {
							const sig = JSON.stringify(item);
							if (!seen.has(sig)) {
								seen.add(sig);
								acc.push(item);
							}
						}
					}
					merged = acc;
				} else {
					const parts: string[] = [];
					for (const src of presentSources) {
						const v = nextData[src];
						if (Array.isArray(v)) {
							parts.push(...(v as unknown[]).map((x) => scalarToString(x)));
						} else if (v !== null && v !== undefined && scalarToString(v) !== '') {
							parts.push(scalarToString(v));
						}
					}
					merged = parts.join(step.separator);
				}

				if (!nextKeys.includes(targetKey)) nextKeys.push(targetKey);
				nextData[targetKey] = merged;
				opaqueKeys.delete(targetKey);
				touchedKeys.add(targetKey);

				if (step.deleteSources) {
					for (const src of presentSources) {
						if (src === targetKey) continue;
						delete nextData[src];
						const idx = nextKeys.indexOf(src);
						if (idx !== -1) nextKeys.splice(idx, 1);
						touchedKeys.add(src);
					}
				}

				changes.push({
					key: targetKey,
					action: beforeTarget === undefined ? 'inserted' : 'updated',
					before: beforeTarget,
					after: merged,
				});
				break;
			}
			case 'split-key': {
				const sourceKey = step.sourceKey.trim();
				if (sourceKey === '' || !Object.prototype.hasOwnProperty.call(nextData, sourceKey)) break;
				if (opaqueKeys.has(sourceKey)) break;
				const rawVal = nextData[sourceKey];
				if (typeof rawVal !== 'string') break;
				const delimiter = step.delimiter === '' ? ',' : step.delimiter;
				const parts = rawVal
					.split(delimiter)
					.map((p) => p.trim())
					.filter((p) => p.length > 0);
				const targets = step.targetKeys.map((k) => k.trim()).filter((k) => k.length > 0);
				for (const tKey of targets) {
					if (!isValidPropertyKey(tKey)) return makeErrorPlan(`Invalid target property key: ${tKey}`);
				}

				if (targets.length === 0) {
					if (!valuesEqual(rawVal, parts)) {
						nextData[sourceKey] = parts;
						touchedKeys.add(sourceKey);
						changes.push({
							key: sourceKey,
							action: 'updated',
							before: rawVal,
							after: parts,
						});
					}
				} else {
					for (let i = 0; i < targets.length; i++) {
						const tKey = targets[i]!;
						const partVal = parts[i];
						if (partVal === undefined) continue;
						const prev = nextData[tKey];
						if (!nextKeys.includes(tKey)) nextKeys.push(tKey);
						nextData[tKey] = partVal;
						opaqueKeys.delete(tKey);
						touchedKeys.add(tKey);
						changes.push({
							key: tKey,
							action: prev === undefined ? 'inserted' : 'updated',
							before: prev,
							after: partVal,
						});
					}
					if (step.deleteSource && !targets.includes(sourceKey)) {
						delete nextData[sourceKey];
						const idx = nextKeys.indexOf(sourceKey);
						if (idx !== -1) nextKeys.splice(idx, 1);
						touchedKeys.add(sourceKey);
						changes.push({
							key: sourceKey,
							action: 'deleted',
							before: rawVal,
							after: undefined,
						});
					}
				}
				break;
			}
		}
	}

	if (changes.length === 0) {
		return {
			path,
			matchedScope: true,
			matchedFilters: true,
			changed: false,
			beforeFrontmatter: parsed.rawFrontmatter,
			afterFrontmatter: parsed.rawFrontmatter,
			nextContent: content,
			changes: [],
			diffLines: [],
		};
	}

	const { afterFrontmatter, nextContent } = rebuildNoteContent(
		parsed,
		nextKeys,
		nextData,
		touchedKeys,
		renamedFromTo,
		renamedOpaqueSource,
	);
	const changed = nextContent !== content;

	return {
		path,
		matchedScope: true,
		matchedFilters: true,
		changed,
		beforeFrontmatter: parsed.rawFrontmatter,
		afterFrontmatter,
		nextContent,
		changes: changed ? changes : [],
		diffLines: changed ? computeFrontmatterDiff(parsed.rawFrontmatter, afterFrontmatter) : [],
	};
}

export function planBatchWrangle(
	notes: NoteInput[],
	scope: NoteScope,
	filters: PropertyFilter[],
	steps: PipelineStep[],
	proActive: boolean,
): BatchWranglePreview {
	const matched: NoteInput[] = [];
	for (const note of notes) {
		if (matchesScope(note, scope)) {
			matched.push(note);
		}
	}

	matched.sort((a, b) => a.path.localeCompare(b.path));

	const allPlans: NoteWranglePlan[] = [];
	for (const note of matched) {
		const plan = planSingleNotePipeline(note.path, note.content, scope, filters, steps, note.tags);
		if (plan.matchedFilters) {
			allPlans.push(plan);
		}
	}

	const changedPlans = allPlans.filter((p) => p.changed);
	const unchangedPlans = allPlans.filter((p) => !p.changed);

	const cappedByFreeLimit = !proActive && changedPlans.length > FREE_NOTE_LIMIT;
	const eligibleChanged = cappedByFreeLimit ? changedPlans.slice(0, FREE_NOTE_LIMIT) : changedPlans;
	const skippedPaths = cappedByFreeLimit ? changedPlans.slice(FREE_NOTE_LIMIT).map((p) => p.path) : [];
	const skippedByFreeLimit = skippedPaths.length;

	const plans: NoteWranglePlan[] = [...eligibleChanged, ...unchangedPlans];
	const originalContentByPath: Record<string, string> = {};
	const contentLookup = new Map<string, string>(matched.map((n) => [n.path, n.content]));
	for (const plan of eligibleChanged) {
		const orig = contentLookup.get(plan.path);
		if (orig !== undefined) originalContentByPath[plan.path] = orig;
	}

	return {
		scope,
		totalScanned: notes.length,
		totalMatched: matched.length,
		cappedByFreeLimit,
		freeLimit: FREE_NOTE_LIMIT,
		skippedByFreeLimit,
		plannedCount: plans.length,
		changedCount: eligibleChanged.length,
		unchangedCount: unchangedPlans.length,
		plans,
		skippedPaths,
		originalContentByPath,
	};
}

export function buildPropertyInventory(notes: NoteInput[], scope: NoteScope): PropertyInventoryItem[] {
	const map = new Map<string, { count: number; types: Set<PropertyValueType>; samples: Set<string> }>();

	for (const note of notes) {
		if (!matchesScope(note, scope)) continue;
		const parsed = parseFrontmatter(note.content);
		for (const key of parsed.keys) {
			const val = parsed.data[key];
			let entry = map.get(key);
			if (!entry) {
				entry = { count: 0, types: new Set<PropertyValueType>(), samples: new Set<string>() };
				map.set(key, entry);
			}
			entry.count++;
			if (val !== null && val !== undefined) {
				entry.types.add(detectPropertyType(val));
				if (entry.samples.size < 3) {
					const sample = Array.isArray(val)
						? `[${(val as unknown[]).map((x) => scalarToString(x)).join(', ')}]`
						: scalarToString(val);
					if (sample.trim().length > 0) entry.samples.add(sample.slice(0, 48));
				}
			}
		}
	}

	return [...map.entries()]
		.map(([key, info]) => ({
			key,
			noteCount: info.count,
			types: [...info.types].sort(),
			sampleValues: [...info.samples],
		}))
		.sort((a, b) => b.noteCount - a.noteCount || a.key.localeCompare(b.key));
}
