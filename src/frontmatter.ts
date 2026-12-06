import type { PropertyValueType } from './types';

export interface FrontmatterBlock {
	kind: 'raw' | 'key';
	key?: string;
	rawLines: string[];
}

export interface ParsedFrontmatter {
	hasFrontmatter: boolean;
	bom: string;
	eol: '\n' | '\r\n';
	rawFrontmatter: string;
	body: string;
	keys: string[];
	data: Record<string, unknown>;
	blocks: FrontmatterBlock[];
	opaqueKeys: Set<string>;
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOOSE_DATE_RE = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/;
const ISO_DATETIME_RE = /^(\d{4}-\d{2}-\d{2})[T ]\d{2}:\d{2}/;

export function isValidIsoDate(value: string): boolean {
	const match = ISO_DATE_RE.exec(value);
	if (!match) return false;
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	if (month < 1 || month > 12 || day < 1 || day > 31) return false;
	const dt = new Date(Date.UTC(year, month - 1, day));
	return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

export function normalizeDateString(raw: string): string | null {
	const trimmed = raw.trim();
	if (isValidIsoDate(trimmed)) return trimmed;
	const loose = LOOSE_DATE_RE.exec(trimmed);
	if (loose) {
		const candidate = `${loose[1]}-${loose[2]!.padStart(2, '0')}-${loose[3]!.padStart(2, '0')}`;
		return isValidIsoDate(candidate) ? candidate : null;
	}
	const dt = ISO_DATETIME_RE.exec(trimmed);
	if (dt && dt[1] && isValidIsoDate(dt[1])) {
		return dt[1];
	}
	return null;
}

export function isValidPropertyKey(key: string): boolean {
	const trimmed = key.trim();
	if (trimmed.length === 0) return false;
	if (/[:\r\n]/.test(trimmed)) return false;
	if (/^[-#?[\]{},&*!|>'"%@`]/.test(trimmed)) return false;
	return true;
}

export function unquoteYamlScalar(raw: string): string {
	if (raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')) {
		return raw.slice(1, -1).replace(/\\(["\\nrt])/g, (_, ch: string) => {
			if (ch === 'n') return '\n';
			if (ch === 'r') return '\r';
			if (ch === 't') return '\t';
			return ch;
		});
	}
	if (raw.length >= 2 && raw.startsWith("'") && raw.endsWith("'")) {
		return raw.slice(1, -1).replace(/''/g, "'");
	}
	return raw;
}

function stripInlineYamlComment(raw: string): string {
	let quote: '"' | "'" | null = null;
	let escaped = false;
	for (let i = 0; i < raw.length; i++) {
		const ch = raw[i]!;
		if (quote === '"') {
			if (escaped) {
				escaped = false;
			} else if (ch === '\\') {
				escaped = true;
			} else if (ch === '"') {
				quote = null;
			}
			continue;
		}
		if (quote === "'") {
			if (ch === "'" && raw[i + 1] === "'") {
				i++;
			} else if (ch === "'") {
				quote = null;
			}
			continue;
		}
		if (ch === '"' || ch === "'") {
			quote = ch;
			continue;
		}
		if (ch === '#' && i > 0 && (raw[i - 1] === ' ' || raw[i - 1] === '\t')) {
			return raw.slice(0, i).trimEnd();
		}
	}
	return raw;
}

export function parseYamlScalar(raw: string): unknown {
	const trimmed = stripInlineYamlComment(raw.trim()).trim();
	if (trimmed === '' || trimmed === 'null' || trimmed === '~') return null;
	if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
		return unquoteYamlScalar(trimmed);
	}
	if (trimmed === 'true') return true;
	if (trimmed === 'false') return false;
	if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(trimmed)) {
		const num = Number(trimmed);
		if (Number.isFinite(num)) return num;
	}
	if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
		const inner = trimmed.slice(1, -1).trim();
		if (inner === '') return [];
		return splitFlowItems(inner).map((item) => parseYamlScalar(item));
	}
	return trimmed;
}

function splitFlowItems(inner: string): string[] {
	const items: string[] = [];
	let current = '';
	let quote: '"' | "'" | null = null;
	let escaped = false;
	let bracketDepth = 0;
	for (let i = 0; i < inner.length; i++) {
		const ch = inner[i]!;
		if (quote === '"') {
			current += ch;
			if (escaped) {
				escaped = false;
			} else if (ch === '\\') {
				escaped = true;
			} else if (ch === '"') {
				quote = null;
			}
			continue;
		}
		if (quote === "'") {
			current += ch;
			if (ch === "'" && inner[i + 1] === "'") {
				current += inner[i + 1]!;
				i++;
			} else if (ch === "'") {
				quote = null;
			}
			continue;
		}
		if (ch === '"' || ch === "'") {
			quote = ch;
			current += ch;
			continue;
		}
		if (ch === '[' || ch === '{') {
			bracketDepth += 1;
			current += ch;
			continue;
		}
		if ((ch === ']' || ch === '}') && bracketDepth > 0) {
			bracketDepth -= 1;
			current += ch;
			continue;
		}
		if (ch === ',' && bracketDepth === 0) {
			items.push(current.trim());
			current = '';
			continue;
		}
		current += ch;
	}
	if (current.trim().length > 0) {
		items.push(current.trim());
	}
	return items;
}

function hasUnquotedNestedFlow(inner: string): boolean {
	let quote: '"' | "'" | null = null;
	let escaped = false;
	for (let i = 0; i < inner.length; i++) {
		const ch = inner[i]!;
		if (quote === '"') {
			if (escaped) {
				escaped = false;
			} else if (ch === '\\') {
				escaped = true;
			} else if (ch === '"') {
				quote = null;
			}
			continue;
		}
		if (quote === "'") {
			if (ch === "'" && inner[i + 1] === "'") {
				i++;
			} else if (ch === "'") {
				quote = null;
			}
			continue;
		}
		if (ch === '"' || ch === "'") {
			quote = ch;
			continue;
		}
		if (ch === '[' || ch === '{') {
			return true;
		}
	}
	return false;
}

function isBlockScalarHeader(rest: string): boolean {
	return /^[|>][+-]?\d*(?:\s+#.*)?$/.test(rest.trim());
}

/** Locate exact frontmatter boundaries in raw content without altering body line endings. */
function sliceFrontmatterRaw(content: string): {
	hasFrontmatter: boolean;
	bom: string;
	eol: '\n' | '\r\n';
	fmLines: string[];
	body: string;
} {
	const bom = content.startsWith('\uFEFF') ? '\uFEFF' : '';
	const src = bom ? content.slice(1) : content;

	const openMatch = /^---[ \t]*(\r?\n)/.exec(src);
	if (!openMatch) {
		return {
			hasFrontmatter: false,
			bom,
			eol: src.includes('\r\n') ? '\r\n' : '\n',
			fmLines: [],
			body: src,
		};
	}

	const eol: '\n' | '\r\n' = openMatch[1] === '\r\n' ? '\r\n' : '\n';
	let pos = openMatch[0].length;
	const fmLines: string[] = [];

	while (pos <= src.length) {
		const nextLf = src.indexOf('\n', pos);
		const lineEnd = nextLf === -1 ? src.length : nextLf;
		const hasCr = lineEnd > pos && src[lineEnd - 1] === '\r';
		const line = src.slice(pos, hasCr ? lineEnd - 1 : lineEnd);
		const nextPos = nextLf === -1 ? src.length : nextLf + 1;

		if (/^(?:---|\.\.\.)[ \t]*$/.test(line)) {
			return {
				hasFrontmatter: true,
				bom,
				eol,
				fmLines,
				body: src.slice(nextPos),
			};
		}

		fmLines.push(line);
		if (nextLf === -1) break;
		pos = nextPos;
	}

	return {
		hasFrontmatter: false,
		bom,
		eol,
		fmLines: [],
		body: src,
	};
}

export function parseFrontmatter(content: string): ParsedFrontmatter {
	const sliced = sliceFrontmatterRaw(content);
	if (!sliced.hasFrontmatter) {
		return {
			hasFrontmatter: false,
			bom: sliced.bom,
			eol: sliced.eol,
			rawFrontmatter: '',
			body: sliced.body,
			keys: [],
			data: {},
			blocks: [],
			opaqueKeys: new Set<string>(),
		};
	}

	const { bom, eol, fmLines, body } = sliced;
	const rawFrontmatter = fmLines.join('\n');

	const keys: string[] = [];
	const data: Record<string, unknown> = {};
	const blocks: FrontmatterBlock[] = [];
	const opaqueKeys = new Set<string>();

	let i = 0;
	while (i < fmLines.length) {
		const line = fmLines[i]!;
		const trimmed = line.trim();
		if (trimmed === '' || trimmed.startsWith('#')) {
			blocks.push({ kind: 'raw', rawLines: [line] });
			i++;
			continue;
		}

		const kvMatch = /^([^:\s-][^:]*?)\s*:(?:\s(.*))?$/.exec(line);
		if (!kvMatch) {
			blocks.push({ kind: 'raw', rawLines: [line] });
			i++;
			continue;
		}

		const key = kvMatch[1]!.trim();
		const rest = kvMatch[2] ?? '';
		const restTrimmed = rest.trim();

		// Block scalar (| or >)
		if (restTrimmed.length > 0 && isBlockScalarHeader(restTrimmed)) {
			const rawLines = [line];
			const scalarLines: string[] = [];
			let j = i + 1;
			while (j < fmLines.length) {
				const nextLine = fmLines[j]!;
				if (nextLine.trim() === '' || /^[ \t]/.test(nextLine)) {
					rawLines.push(nextLine);
					scalarLines.push(nextLine);
					j++;
					continue;
				}
				break;
			}
			while (rawLines.length > 1 && rawLines[rawLines.length - 1]!.trim() === '') {
				rawLines.pop();
				scalarLines.pop();
				j--;
			}
			const indents = scalarLines
				.filter((l) => l.trim().length > 0)
				.map((l) => (/^([ \t]+)/.exec(l)?.[1]?.length ?? 0));
			const minIndent = indents.length > 0 ? Math.min(...indents) : 0;
			const dedented = scalarLines.map((l) => (l.length >= minIndent ? l.slice(minIndent) : l.trim()));
			const joined = restTrimmed.startsWith('>') ? dedented.join(' ').trim() : dedented.join('\n');
			if (!keys.includes(key)) keys.push(key);
			data[key] = joined;
			opaqueKeys.add(key);
			blocks.push({ kind: 'key', key, rawLines });
			i = j;
			continue;
		}

		if (restTrimmed.length > 0) {
			const rawLines = [line];
			let j = i + 1;
			while (j < fmLines.length) {
				const nextLine = fmLines[j]!;
				if (/^[ \t]/.test(nextLine) && nextLine.trim() !== '') {
					rawLines.push(nextLine);
					j++;
					continue;
				}
				break;
			}
			if (!keys.includes(key)) keys.push(key);
			const isInlineMap = restTrimmed.startsWith('{');
			const isNestedFlow = restTrimmed.startsWith('[') && hasUnquotedNestedFlow(restTrimmed.slice(1, -1));
			const isMultilineWrapped = rawLines.length > 1;
			if (isInlineMap || isNestedFlow || isMultilineWrapped) {
				data[key] = rawLines.join('\n');
				opaqueKeys.add(key);
			} else {
				data[key] = parseYamlScalar(rest);
			}
			blocks.push({ kind: 'key', key, rawLines });
			i = j;
			continue;
		}

		// Collect indented lines OR zero-indented YAML sequence items (`- item`)
		const rawLines = [line];
		const listItems: unknown[] = [];
		const nestedLines: string[] = [];
		let isComplexList = false;
		let j = i + 1;
		while (j < fmLines.length) {
			const nextLine = fmLines[j]!;
			if (nextLine.trim() === '') {
				rawLines.push(nextLine);
				j++;
				continue;
			}
			const isIndented = /^[ \t]/.test(nextLine);
			const zeroListMatch = /^-\s+(.*)$/.exec(nextLine);
			if (!isIndented && !zeroListMatch) {
				break;
			}
			rawLines.push(nextLine);
			const listMatch = /^[ \t]*-\s*(.*)$/.exec(nextLine);
			if (listMatch) {
				const itemText = (listMatch[1] ?? '').trim();
				const isQuoted = itemText.startsWith('"') || itemText.startsWith("'");
				if (!isQuoted && (/^[^:\s][^:]*:\s/.test(itemText) || /^[^:\s][^:]*:$/.test(itemText))) {
					isComplexList = true;
				}
				listItems.push(parseYamlScalar(itemText));
			} else {
				nestedLines.push(nextLine);
			}
			j++;
		}

		while (rawLines.length > 1 && rawLines[rawLines.length - 1]!.trim() === '') {
			rawLines.pop();
			j--;
		}

		if (!keys.includes(key)) keys.push(key);
		if (listItems.length > 0 && nestedLines.length === 0 && !isComplexList) {
			data[key] = listItems;
		} else if (nestedLines.length > 0 || isComplexList) {
			data[key] = rawLines.slice(1).join('\n');
			opaqueKeys.add(key);
		} else {
			data[key] = null;
		}
		blocks.push({ kind: 'key', key, rawLines });
		i = j;
	}

	return {
		hasFrontmatter: true,
		bom,
		eol,
		rawFrontmatter,
		body,
		keys,
		data,
		blocks,
		opaqueKeys,
	};
}

function needsYamlQuotes(str: string): boolean {
	if (str === '') return true;
	if (/^\s|\s$/.test(str)) return true;
	const lower = str.toLowerCase();
	if (
		lower === 'true' ||
		lower === 'false' ||
		lower === 'null' ||
		lower === 'yes' ||
		lower === 'no' ||
		lower === '~' ||
		/^[+-]?\.(?:inf|nan)$/.test(lower)
	) {
		return true;
	}
	if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(str)) return true;
	if (/^[+-]?0[xXoObB][0-9a-fA-F_]+$/.test(str)) return true;
	if (/^[[{}\],&*!|>'"%@`?#-]/.test(str)) return true;
	if (str.includes(': ') || str.endsWith(':') || str.includes(' #') || str.includes('\n')) return true;
	return false;
}

export function formatYamlScalar(value: unknown): string {
	if (value === null || value === undefined) return '';
	if (typeof value === 'boolean') return value ? 'true' : 'false';
	if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '""';
	if (typeof value === 'string') {
		if (needsYamlQuotes(value)) {
			const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
			return `"${escaped}"`;
		}
		return value;
	}
	return JSON.stringify(value);
}

function formatKeyLines(key: string, val: unknown): string[] {
	if (Array.isArray(val)) {
		if (val.length === 0) return [`${key}: []`];
		return [`${key}:`, ...(val as unknown[]).map((item) => `  - ${formatYamlScalar(item)}`)];
	}
	if (val === null || val === undefined) {
		return [`${key}:`];
	}
	return [`${key}: ${formatYamlScalar(val)}`];
}

export function serializeFrontmatter(keys: string[], data: Record<string, unknown>): string {
	const lines: string[] = [];
	const seen = new Set<string>();
	const orderedKeys = [...keys, ...Object.keys(data)];
	for (const key of orderedKeys) {
		if (seen.has(key)) continue;
		if (!Object.prototype.hasOwnProperty.call(data, key)) continue;
		seen.add(key);
		lines.push(...formatKeyLines(key, data[key]));
	}
	return lines.join('\n');
}

export function rebuildNoteContent(
	parsed: ParsedFrontmatter,
	nextKeys: string[],
	nextData: Record<string, unknown>,
	touchedKeys?: Set<string>,
	renamedFromTo?: Map<string, string>,
	renamedOpaqueSource?: Map<string, string>,
): { afterFrontmatter: string; nextContent: string } {
	const activeKeys = nextKeys.filter((k) => Object.prototype.hasOwnProperty.call(nextData, k));
	const eol = parsed.eol;

	if (activeKeys.length === 0 && parsed.blocks.every((b) => b.kind === 'key')) {
		return { afterFrontmatter: '', nextContent: `${parsed.bom}${parsed.body}` };
	}

	const rawByOrigKey = new Map<string, string[]>();
	for (const block of parsed.blocks) {
		if (block.kind === 'key' && block.key) {
			rawByOrigKey.set(block.key, block.rawLines);
		}
	}

	const lines: string[] = [];
	const emitted = new Set<string>();

	for (const block of parsed.blocks) {
		if (block.kind === 'raw') {
			lines.push(...block.rawLines);
			continue;
		}
		const origKey = block.key!;
		const mappedKey = renamedFromTo?.get(origKey) ?? origKey;

		if (!Object.prototype.hasOwnProperty.call(nextData, mappedKey)) {
			continue;
		}
		const opaqueSrcKey = renamedOpaqueSource?.get(mappedKey);
		const isUntouched =
			mappedKey === origKey && !opaqueSrcKey && (!touchedKeys || !touchedKeys.has(mappedKey));

		if (emitted.has(mappedKey)) {
			// Preserve duplicate blocks of untouched keys verbatim
			if (isUntouched) {
				lines.push(...block.rawLines);
			}
			continue;
		}
		emitted.add(mappedKey);

		if (opaqueSrcKey) {
			const srcLines = rawByOrigKey.get(opaqueSrcKey);
			const firstLine = srcLines?.[0] ?? '';
			const colonIdx = firstLine.indexOf(':');
			if (srcLines && colonIdx !== -1) {
				lines.push(`${mappedKey}${firstLine.slice(colonIdx)}`, ...srcLines.slice(1));
			} else {
				lines.push(...formatKeyLines(mappedKey, nextData[mappedKey]));
			}
		} else if (isUntouched) {
			lines.push(...block.rawLines);
		} else if (mappedKey !== origKey && (!touchedKeys || !touchedKeys.has(mappedKey))) {
			const firstLine = block.rawLines[0] ?? '';
			const colonIdx = firstLine.indexOf(':');
			if (colonIdx !== -1) {
				lines.push(`${mappedKey}${firstLine.slice(colonIdx)}`, ...block.rawLines.slice(1));
			} else {
				lines.push(...formatKeyLines(mappedKey, nextData[mappedKey]));
			}
		} else {
			lines.push(...formatKeyLines(mappedKey, nextData[mappedKey]));
		}
	}

	for (const key of activeKeys) {
		if (emitted.has(key)) continue;
		emitted.add(key);
		lines.push(...formatKeyLines(key, nextData[key]));
	}

	const afterFrontmatter = lines.join('\n');
	if (afterFrontmatter.trim() === '' && activeKeys.length === 0) {
		return { afterFrontmatter: '', nextContent: `${parsed.bom}${parsed.body}` };
	}

	const fmBlock = `${parsed.bom}---${eol}${afterFrontmatter.replace(/\n/g, eol)}${eol}---`;
	if (parsed.body.length === 0) {
		return { afterFrontmatter, nextContent: `${fmBlock}${eol}` };
	}
	return { afterFrontmatter, nextContent: `${fmBlock}${eol}${parsed.body}` };
}

export function detectPropertyType(value: unknown): PropertyValueType {
	if (Array.isArray(value)) return 'list';
	if (typeof value === 'boolean') return 'boolean';
	if (typeof value === 'number') return 'number';
	if (typeof value === 'string' && isValidIsoDate(value.trim())) return 'date';
	return 'string';
}

function stripMarkdownCode(body: string): string {
	return body
		.replace(/```[\s\S]*?```/g, ' ')
		.replace(/~~~[\s\S]*?~~~/g, ' ')
		.replace(/`[^`\n]+`/g, ' ');
}

export function extractInlineAndFrontmatterTags(parsed: ParsedFrontmatter, extraTags?: string[]): string[] {
	const tags = new Set<string>();
	const addTag = (raw: string): void => {
		const cleaned = raw.trim().replace(/^#+/, '').toLowerCase();
		if (cleaned.length > 0 && !/^\d+$/.test(cleaned)) {
			tags.add(cleaned);
		}
	};

	if (extraTags) {
		for (const t of extraTags) addTag(t);
	}

	const fmTags = parsed.data.tags ?? parsed.data.tag;
	if (typeof fmTags === 'string') {
		for (const part of fmTags.split(/[,\s]+/)) {
			addTag(part);
		}
	} else if (Array.isArray(fmTags)) {
		for (const item of fmTags as unknown[]) {
			if (typeof item === 'string') addTag(item);
		}
	}

	const cleanedBody = stripMarkdownCode(parsed.body);
	const inlineRe = /(?:^|[\s])#([\p{L}\p{N}_/-]+)/gu;
	let match: RegExpExecArray | null = inlineRe.exec(cleanedBody);
	while (match !== null) {
		if (match[1]) addTag(match[1]);
		match = inlineRe.exec(cleanedBody);
	}

	return [...tags];
}
