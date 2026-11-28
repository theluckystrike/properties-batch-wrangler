export type ScopeType = 'folder' | 'tag' | 'vault';

export interface NoteScope {
	type: ScopeType;
	value: string;
}

export type PropertyValueType = 'string' | 'number' | 'boolean' | 'date' | 'list';

export type FilterOperator =
	| 'exists'
	| 'not-exists'
	| 'equals'
	| 'not-equals'
	| 'contains'
	| 'regex'
	| 'type-is';

export interface PropertyFilter {
	key: string;
	operator: FilterOperator;
	value?: string;
}

export type PipelineStep =
	| {
			kind: 'insert';
			key: string;
			value: string;
			valueType?: PropertyValueType;
			overwrite: boolean;
	  }
	| {
			kind: 'rename';
			fromKey: string;
			toKey: string;
			overwrite: boolean;
	  }
	| {
			kind: 'delete';
			key: string;
	  }
	| {
			kind: 'type-cast';
			key: string;
			targetType: PropertyValueType;
	  }
	| {
			kind: 'regex-replace';
			key: string;
			pattern: string;
			flags: string;
			replacement: string;
	  }
	| {
			kind: 'merge-keys';
			sourceKeys: string[];
			targetKey: string;
			mode: 'list' | 'join';
			separator: string;
			deleteSources: boolean;
	  }
	| {
			kind: 'split-key';
			sourceKey: string;
			delimiter: string;
			targetKeys: string[];
			deleteSource: boolean;
	  };

export interface WranglerRecipe {
	id: string;
	name: string;
	scope: NoteScope;
	filters: PropertyFilter[];
	steps: PipelineStep[];
}

export interface NoteInput {
	path: string;
	content: string;
	tags?: string[];
}

export interface PropertyChangeSummary {
	key: string;
	action: 'inserted' | 'renamed' | 'deleted' | 'updated';
	before: unknown;
	after: unknown;
}

export interface DiffLine {
	kind: 'same' | 'removed' | 'added' | 'changed';
	beforeLine: string;
	afterLine: string;
}

export interface NoteWranglePlan {
	path: string;
	matchedScope: boolean;
	matchedFilters: boolean;
	changed: boolean;
	beforeFrontmatter: string;
	afterFrontmatter: string;
	nextContent: string;
	changes: PropertyChangeSummary[];
	diffLines: DiffLine[];
	error?: string;
}

export interface BatchWranglePreview {
	scope: NoteScope;
	totalScanned: number;
	totalMatched: number;
	cappedByFreeLimit: boolean;
	freeLimit: number;
	skippedByFreeLimit: number;
	plannedCount: number;
	changedCount: number;
	unchangedCount: number;
	plans: NoteWranglePlan[];
	skippedPaths?: string[];
	originalContentByPath?: Record<string, string>;
}

export interface PropertyInventoryItem {
	key: string;
	noteCount: number;
	types: PropertyValueType[];
	sampleValues: string[];
}

export interface UndoFileSnapshot {
	path: string;
	before: string;
	after: string;
}

export interface UndoBatchEntry {
	id: string;
	label: string;
	timestamp: number;
	files: UndoFileSnapshot[];
}

export interface PropertiesBatchWranglerSettings {
	defaultScopeType: 'folder' | 'tag';
	defaultScopeValue: string;
	showStatusBar: boolean;
	confirmBeforeWrite: boolean;
	recipes: WranglerRecipe[];
}
