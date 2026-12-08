import type {
  CriteriaGroup,
  CriteriaRule,
  DatePresetValue,
  HighlightingRule,
  ReportCollectionSchema,
  ReportFieldSchema,
  ReportFieldType,
  ReportOutputRow,
  ReportRunResult,
  ResultColumn,
  RuntimeFilterValue,
  SavedReportDefinition,
} from './report-builder-types';

function resolvePath(doc: Record<string, any>, path: string): unknown {
  const parts = path.split('.');
  let current: any = doc;
  for (const part of parts) {
    if (current == null || typeof current !== 'object') {
      return undefined;
    }
    current = current[part];
  }
  return normalizeValue(current);
}

/**
 * Resolves a dot-path or direct key (plus any schema fallbackPaths) from a
 * Firestore document object, normalizing Firestore Timestamps to ISO strings.
 */
export function getFieldValue(doc: Record<string, any>, fieldKey: string, schema?: ReportCollectionSchema): unknown {
  const fieldDef = schema?.fields.find((f) => f.key === fieldKey);
  const candidatePaths = [
    fieldDef?.path || fieldKey,
    ...(fieldDef?.fallbackPaths || []),
  ];
  for (const p of candidatePaths) {
    const val = resolvePath(doc, p);
    if (val !== undefined && val !== null && val !== '') {
      return val;
    }
  }
  return resolvePath(doc, candidatePaths[0]);
}

export function normalizeValue(val: unknown): unknown {
  if (val == null) return null;
  if (typeof val === 'object') {
    const anyVal = val as any;
    if (typeof anyVal.toDate === 'function') {
      return anyVal.toDate().toISOString();
    }
    if (typeof anyVal.seconds === 'number' && typeof anyVal.nanoseconds === 'number') {
      return new Date(anyVal.seconds * 1000).toISOString();
    }
    if (val instanceof Date) {
      return val.toISOString();
    }
  }
  return val;
}

function toTimestampMs(val: unknown): number | null {
  if (val == null || val === '') return null;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const normalized = normalizeValue(val);
  if (typeof normalized === 'string') {
    const ms = Date.parse(normalized);
    return Number.isNaN(ms) ? null : ms;
  }
  return null;
}

function toNumber(val: unknown): number | null {
  if (val == null || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const parsed = Number(String(val).replace(/[$,%\s,]/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

export function resolveDatePresetRange(
  preset: DatePresetValue,
  now: Date = new Date()
): { startMs: number; endMs: number } {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

  const todayStart = startOfDay(now);
  const todayEnd = endOfDay(now);

  switch (preset) {
    case 'today':
      return { startMs: todayStart.getTime(), endMs: todayEnd.getTime() };
    case 'yesterday': {
      const y = new Date(todayStart);
      y.setDate(y.getDate() - 1);
      return { startMs: startOfDay(y).getTime(), endMs: endOfDay(y).getTime() };
    }
    case 'this_week': {
      const day = todayStart.getDay();
      const diffToMon = day === 0 ? 6 : day - 1;
      const mon = new Date(todayStart);
      mon.setDate(mon.getDate() - diffToMon);
      return { startMs: mon.getTime(), endMs: todayEnd.getTime() };
    }
    case 'last_week': {
      const day = todayStart.getDay();
      const diffToMon = day === 0 ? 6 : day - 1;
      const thisMon = new Date(todayStart);
      thisMon.setDate(thisMon.getDate() - diffToMon);
      const lastMon = new Date(thisMon);
      lastMon.setDate(lastMon.getDate() - 7);
      const lastSun = new Date(thisMon);
      lastSun.setDate(lastSun.getDate() - 1);
      return { startMs: startOfDay(lastMon).getTime(), endMs: endOfDay(lastSun).getTime() };
    }
    case 'this_month': {
      const mStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      return { startMs: mStart.getTime(), endMs: todayEnd.getTime() };
    }
    case 'last_month': {
      const mStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
      const mEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
      return { startMs: mStart.getTime(), endMs: mEnd.getTime() };
    }
    case 'last_7_days': {
      const s = new Date(todayStart);
      s.setDate(s.getDate() - 6);
      return { startMs: s.getTime(), endMs: todayEnd.getTime() };
    }
    case 'last_30_days': {
      const s = new Date(todayStart);
      s.setDate(s.getDate() - 29);
      return { startMs: s.getTime(), endMs: todayEnd.getTime() };
    }
    case 'last_90_days': {
      const s = new Date(todayStart);
      s.setDate(s.getDate() - 89);
      return { startMs: s.getTime(), endMs: todayEnd.getTime() };
    }
    case 'this_year': {
      const yStart = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
      return { startMs: yStart.getTime(), endMs: todayEnd.getTime() };
    }
    default:
      return { startMs: 0, endMs: todayEnd.getTime() };
  }
}

export function evaluateCriteriaRule(
  doc: Record<string, any>,
  rule: Omit<CriteriaRule, 'id' | 'kind'>,
  schema?: ReportCollectionSchema,
  now: Date = new Date()
): boolean {
  const raw = getFieldValue(doc, rule.field, schema);
  const fieldDef: ReportFieldSchema | undefined = schema?.fields.find((f) => f.key === rule.field);
  const fieldType: ReportFieldType = fieldDef?.type || 'string';

  const isEmpty =
    raw === null ||
    raw === undefined ||
    raw === '' ||
    (Array.isArray(raw) && raw.length === 0);

  if (rule.operator === 'is_empty') return isEmpty;
  if (rule.operator === 'is_not_empty') return !isEmpty;

  if (rule.operator === 'date_preset') {
    const docMs = toTimestampMs(raw);
    if (docMs == null) return false;
    const { startMs, endMs } = resolveDatePresetRange(String(rule.value || 'this_month') as DatePresetValue, now);
    return docMs >= startMs && docMs <= endMs;
  }

  if (fieldType === 'date') {
    const docMs = toTimestampMs(raw);
    const valMs = toTimestampMs(rule.value);
    if (docMs == null || valMs == null) return false;
    const dayStart = (ms: number) => {
      const d = new Date(ms);
      return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
    };
    const dayEnd = (ms: number) => {
      const d = new Date(ms);
      return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();
    };
    switch (rule.operator) {
      case 'equals':
        return docMs >= dayStart(valMs) && docMs <= dayEnd(valMs);
      case 'not_equals':
        return docMs < dayStart(valMs) || docMs > dayEnd(valMs);
      case 'gt':
        return docMs > dayEnd(valMs);
      case 'gte':
        return docMs >= dayStart(valMs);
      case 'lt':
        return docMs < dayStart(valMs);
      case 'lte':
        return docMs <= dayEnd(valMs);
      case 'between': {
        const valToMs = toTimestampMs(rule.valueTo);
        if (valToMs == null) return false;
        return docMs >= dayStart(valMs) && docMs <= dayEnd(valToMs);
      }
      default:
        return false;
    }
  }

  if (fieldType === 'number' || fieldType === 'currency') {
    const docNum = toNumber(raw);
    const valNum = toNumber(rule.value);
    if (docNum == null || valNum == null) return false;
    switch (rule.operator) {
      case 'equals':
        return docNum === valNum;
      case 'not_equals':
        return docNum !== valNum;
      case 'gt':
        return docNum > valNum;
      case 'gte':
        return docNum >= valNum;
      case 'lt':
        return docNum < valNum;
      case 'lte':
        return docNum <= valNum;
      case 'between': {
        const valToNum = toNumber(rule.valueTo);
        if (valToNum == null) return false;
        return docNum >= valNum && docNum <= valToNum;
      }
      default:
        return false;
    }
  }

  if (fieldType === 'boolean') {
    const docBool = raw === true || String(raw).toLowerCase() === 'true';
    const targetBool = rule.value === true || String(rule.value).toLowerCase() === 'true';
    return rule.operator === 'not_equals' ? docBool !== targetBool : docBool === targetBool;
  }

  if (Array.isArray(raw)) {
    const items = raw.map((x) => String(x).toLowerCase());
    const target = String(rule.value ?? '').toLowerCase().trim();
    if (rule.operator === 'contains') return items.some((x) => x.includes(target));
    if (rule.operator === 'not_contains') return !items.some((x) => x.includes(target));
    return false;
  }

  const docStr = String(raw ?? '').toLowerCase();
  const targetStr = String(rule.value ?? '').toLowerCase().trim();

  switch (rule.operator) {
    case 'equals':
      return docStr === targetStr;
    case 'not_equals':
      return docStr !== targetStr;
    case 'contains':
      return docStr.includes(targetStr);
    case 'not_contains':
      return !docStr.includes(targetStr);
    case 'starts_with':
      return docStr.startsWith(targetStr);
    case 'in': {
      const list = Array.isArray(rule.value)
        ? rule.value.map((v) => String(v).toLowerCase().trim())
        : String(rule.value ?? '')
            .split(',')
            .map((v) => v.toLowerCase().trim())
            .filter(Boolean);
      return list.includes(docStr);
    }
    default:
      return false;
  }
}

export function evaluateCriteriaGroup(
  doc: Record<string, any>,
  group: CriteriaGroup,
  schema?: ReportCollectionSchema,
  now: Date = new Date()
): boolean {
  if (!group || !Array.isArray(group.items) || group.items.length === 0) {
    return true;
  }
  if (group.logic === 'OR') {
    return group.items.some((item) =>
      item.kind === 'group'
        ? evaluateCriteriaGroup(doc, item, schema, now)
        : evaluateCriteriaRule(doc, item, schema, now)
    );
  }
  return group.items.every((item) =>
    item.kind === 'group'
      ? evaluateCriteriaGroup(doc, item, schema, now)
      : evaluateCriteriaRule(doc, item, schema, now)
  );
}

/**
 * Safe recursive-descent arithmetic & formula evaluator.
 * Supports:
 *  - Field placeholders: `{fieldKey}`
 *  - Arithmetic: `+`, `-`, `*`, `/`, `( ... )`
 *  - `CONCAT(a, b, ...)`
 *  - `CASE WHEN {field} = 'Value' THEN 'A' ELSE 'B' END`
 */
export function evaluateFormulaColumn(
  doc: Record<string, any>,
  expression: string,
  schema?: ReportCollectionSchema
): unknown {
  const expr = String(expression || '').trim();
  if (!expr) return null;

  // Handle CASE WHEN <cond> THEN <thenVal> ELSE <elseVal> END
  const caseMatch = expr.match(
    /^CASE\s+WHEN\s+(.+?)\s+THEN\s+(.+?)\s+ELSE\s+(.+?)\s+END$/i
  );
  if (caseMatch) {
    const [, condStr, thenStr, elseStr] = caseMatch;
    const condResult = evaluateSimpleCondition(doc, condStr.trim(), schema);
    return evaluateFormulaAtom(doc, (condResult ? thenStr : elseStr).trim(), schema);
  }

  // Handle CONCAT(...)
  const concatMatch = expr.match(/^CONCAT\((.+)\)$/i);
  if (concatMatch) {
    const args = splitTopLevelCommas(concatMatch[1]);
    return args.map((arg) => String(evaluateFormulaAtom(doc, arg.trim(), schema) ?? '')).join('');
  }

  // Otherwise evaluate arithmetic expression
  return evaluateArithmetic(doc, expr, schema);
}

function splitTopLevelCommas(str: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quote: string | null = null;
  let depth = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      current += ch;
    } else if (ch === '(') {
      depth++;
      current += ch;
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current) parts.push(current);
  return parts;
}

function evaluateSimpleCondition(
  doc: Record<string, any>,
  condStr: string,
  schema?: ReportCollectionSchema
): boolean {
  const ops = ['!=', '>=', '<=', '=', '>', '<'] as const;
  for (const op of ops) {
    const idx = condStr.indexOf(op);
    if (idx > 0) {
      const leftRaw = condStr.slice(0, idx).trim();
      const rightRaw = condStr.slice(idx + op.length).trim();
      const leftVal = evaluateFormulaAtom(doc, leftRaw, schema);
      const rightVal = evaluateFormulaAtom(doc, rightRaw, schema);
      const leftNum = toNumber(leftVal);
      const rightNum = toNumber(rightVal);

      if (leftNum != null && rightNum != null) {
        if (op === '=') return leftNum === rightNum;
        if (op === '!=') return leftNum !== rightNum;
        if (op === '>') return leftNum > rightNum;
        if (op === '>=') return leftNum >= rightNum;
        if (op === '<') return leftNum < rightNum;
        if (op === '<=') return leftNum <= rightNum;
      }

      const lStr = String(leftVal ?? '').toLowerCase();
      const rStr = String(rightVal ?? '').toLowerCase();
      if (op === '=') return lStr === rStr;
      if (op === '!=') return lStr !== rStr;
      return false;
    }
  }
  return false;
}

function evaluateFormulaAtom(
  doc: Record<string, any>,
  token: string,
  schema?: ReportCollectionSchema
): unknown {
  if (
    (token.startsWith("'") && token.endsWith("'")) ||
    (token.startsWith('"') && token.endsWith('"'))
  ) {
    return token.slice(1, -1);
  }
  const fieldMatch = token.match(/^\{([a-zA-Z0-9_.]+)\}$/);
  if (fieldMatch) {
    return getFieldValue(doc, fieldMatch[1], schema);
  }
  const num = Number(token);
  if (token !== '' && Number.isFinite(num)) {
    return num;
  }
  // Try arithmetic if it contains operators
  if (/[+\-*/]/.test(token)) {
    return evaluateArithmetic(doc, token, schema);
  }
  return token;
}

function evaluateArithmetic(
  doc: Record<string, any>,
  expr: string,
  schema?: ReportCollectionSchema
): number | null {
  // Replace {fieldKey} with numeric value (default 0 if null/empty)
  const substituted = expr.replace(/\{([a-zA-Z0-9_.]+)\}/g, (_, key) => {
    const val = toNumber(getFieldValue(doc, key, schema));
    return String(val ?? 0);
  });

  // Tokenize numbers, operators, parens
  const tokens = substituted.match(/(\d+(?:\.\d+)?|[+\-*/()])/g);
  if (!tokens) return null;

  let pos = 0;
  function parseExpr(): number {
    let val = parseTerm();
    while (pos < tokens!.length && (tokens![pos] === '+' || tokens![pos] === '-')) {
      const op = tokens![pos++];
      const right = parseTerm();
      val = op === '+' ? val + right : val - right;
    }
    return val;
  }

  function parseTerm(): number {
    let val = parseFactor();
    while (pos < tokens!.length && (tokens![pos] === '*' || tokens![pos] === '/')) {
      const op = tokens![pos++];
      const right = parseFactor();
      if (op === '/') {
        val = right === 0 ? 0 : val / right;
      } else {
        val = val * right;
      }
    }
    return val;
  }

  function parseFactor(): number {
    const tok = tokens![pos];
    if (tok === '(') {
      pos++;
      const val = parseExpr();
      if (tokens![pos] === ')') pos++;
      return val;
    }
    if (tok === '-') {
      pos++;
      return -parseFactor();
    }
    pos++;
    const n = Number(tok);
    return Number.isFinite(n) ? n : 0;
  }

  const result = parseExpr();
  return Number.isFinite(result) ? Math.round(result * 100) / 100 : null;
}

function compareValues(a: unknown, b: unknown, direction: 'asc' | 'desc'): number {
  const mult = direction === 'desc' ? -1 : 1;
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;

  const aNum = typeof a === 'number' ? a : null;
  const bNum = typeof b === 'number' ? b : null;
  if (aNum != null && bNum != null) {
    return (aNum - bNum) * mult;
  }

  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' }) * mult;
}

function resolveColumnType(col: ResultColumn, schema?: ReportCollectionSchema): ReportFieldType {
  if (col.summaryType === 'count') return 'number';
  if (col.isFormula) return col.formulaType || 'number';
  return schema?.fields.find((f) => f.key === col.field)?.type || 'string';
}

function resolveColumnLabel(col: ResultColumn, schema?: ReportCollectionSchema): string {
  if (col.customLabel?.trim()) return col.customLabel.trim();
  if (col.isFormula) return 'Formula';
  const baseLabel =
    schema?.fields.find((f) => f.key === col.field)?.label ||
    col.field
      .split('.')
      .map((seg) =>
        seg
          .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
          .replace(/[_-]+/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase())
          .trim()
      )
      .join(' → ');
  if (col.summaryType && col.summaryType !== 'none' && col.summaryType !== 'group') {
    const prefix = col.summaryType.charAt(0).toUpperCase() + col.summaryType.slice(1);
    return `${prefix} of ${baseLabel}`;
  }
  return baseLabel;
}

export function executeReportPipeline(params: {
  docs: Array<Record<string, any> & { id?: string }>;
  definition: SavedReportDefinition;
  schema?: ReportCollectionSchema;
  runtimeFilters?: RuntimeFilterValue[];
  truncated?: boolean;
  now?: Date;
}): ReportRunResult {
  const start = Date.now();
  const { docs, definition, schema, runtimeFilters = [], truncated = false, now = new Date() } = params;

  // 1. Filter docs by Criteria + Runtime Filters
  const matchedDocs = docs.filter((doc) => {
    if (!evaluateCriteriaGroup(doc, definition.criteria, schema, now)) {
      return false;
    }
    for (const rf of runtimeFilters) {
      if (
        rf.operator !== 'is_empty' &&
        rf.operator !== 'is_not_empty' &&
        (rf.value === undefined || rf.value === '' || (Array.isArray(rf.value) && rf.value.length === 0))
      ) {
        continue;
      }
      if (!evaluateCriteriaRule(doc, rf, schema, now)) {
        return false;
      }
    }
    return true;
  });

  const activeColumns: ResultColumn[] =
    definition.columns.length > 0
      ? definition.columns
      : (schema?.fields.slice(0, 5) || []).map((f, idx) => ({
          id: `col_${idx}`,
          field: f.key,
          summaryType: 'none',
        }));

  const isGrouped = activeColumns.some((c) => c.summaryType !== 'none');

  // 2. Compute raw cell values per matched doc (including formulas)
  const rawRows = matchedDocs.map((doc, idx) => {
    const cells: Record<string, unknown> = {};
    for (const col of activeColumns) {
      const outKey = col.id;
      if (col.isFormula && col.formulaExpression) {
        cells[outKey] = evaluateFormulaColumn(doc, col.formulaExpression, schema);
      } else {
        cells[outKey] = getFieldValue(doc, col.field, schema);
      }
    }
    return {
      rowId: String(doc.id || `row_${idx}`),
      rawDoc: doc,
      cells,
    };
  });

  // 3. Apply Group By & Aggregations if any column has summaryType !== 'none'
  let outputRows: Array<{ rowId: string; cells: Record<string, unknown>; rawDoc?: Record<string, any> }>;

  if (isGrouped) {
    const groupCols = activeColumns.filter((c) => c.summaryType === 'group');
    const buckets = new Map<string, typeof rawRows>();

    for (const row of rawRows) {
      const groupKey =
        groupCols.length > 0
          ? groupCols.map((gc) => String(row.cells[gc.id] ?? '(Blank)')).join('||')
          : '__ALL__';
      const bucket = buckets.get(groupKey);
      if (bucket) {
        bucket.push(row);
      } else {
        buckets.set(groupKey, [row]);
      }
    }

    outputRows = Array.from(buckets.entries()).map(([groupKey, bucketRows], idx) => {
      const cells: Record<string, unknown> = {};
      for (const col of activeColumns) {
        if (col.summaryType === 'group') {
          cells[col.id] = bucketRows[0]?.cells[col.id] ?? null;
        } else if (col.summaryType === 'count') {
          cells[col.id] = bucketRows.length;
        } else if (col.summaryType === 'sum' || col.summaryType === 'avg') {
          const nums = bucketRows
            .map((r) => toNumber(r.cells[col.id]))
            .filter((n): n is number => n !== null);
          const sum = nums.reduce((acc, n) => acc + n, 0);
          cells[col.id] =
            col.summaryType === 'sum'
              ? Math.round(sum * 100) / 100
              : nums.length > 0
                ? Math.round((sum / nums.length) * 100) / 100
                : 0;
        } else if (col.summaryType === 'min' || col.summaryType === 'max') {
          const vals = bucketRows.map((r) => r.cells[col.id]).filter((v) => v != null);
          if (vals.length === 0) {
            cells[col.id] = null;
          } else {
            vals.sort((a, b) => compareValues(a, b, 'asc'));
            cells[col.id] = col.summaryType === 'min' ? vals[0] : vals[vals.length - 1];
          }
        } else {
          // Non-summary column in a grouped report shows first value
          cells[col.id] = bucketRows[0]?.cells[col.id] ?? null;
        }
      }
      return {
        rowId: `group_${idx}_${groupKey}`,
        cells,
      };
    });
  } else {
    outputRows = rawRows.map(({ rowId, cells, rawDoc }) => ({ rowId, cells, rawDoc }));
  }

  // 4. Multi-column Sort
  const sortCols = activeColumns
    .filter((c) => c.sortDirection === 'asc' || c.sortDirection === 'desc')
    .sort((a, b) => (a.sortPriority ?? 99) - (b.sortPriority ?? 99));

  if (sortCols.length > 0) {
    outputRows.sort((a, b) => {
      for (const sc of sortCols) {
        const cmp = compareValues(a.cells[sc.id], b.cells[sc.id], sc.sortDirection!);
        if (cmp !== 0) return cmp;
      }
      return 0;
    });
  }

  // 5. Evaluate Conditional Row Highlighting
  const finalRows: ReportOutputRow[] = outputRows.map((row) => {
    let highlight: ReportOutputRow['highlight'] = null;
    for (const rule of definition.highlighting || []) {
      const targetDoc = row.rawDoc || row.cells;
      // Map cell ids back to field keys if grouped
      const evalDoc: Record<string, any> = { ...targetDoc };
      for (const col of activeColumns) {
        if (!col.isFormula && evalDoc[col.field] === undefined) {
          evalDoc[col.field] = row.cells[col.id];
        }
      }
      if (evaluateCriteriaRule(evalDoc, rule, schema, now)) {
        highlight = {
          color: rule.color,
          bold: rule.bold,
          ruleLabel: rule.label,
        };
        break;
      }
    }
    return {
      rowId: row.rowId,
      cells: row.cells,
      highlight,
    };
  });

  const outputColumns = activeColumns.map((col) => ({
    id: col.id,
    key: col.field,
    label: resolveColumnLabel(col, schema),
    type: resolveColumnType(col, schema),
    summaryType: col.summaryType,
    isFormula: col.isFormula,
  }));

  return {
    columns: outputColumns,
    rows: finalRows,
    totalMatched: matchedDocs.length,
    rawDocsScanned: docs.length,
    truncated,
    executionMs: Date.now() - start,
    isGrouped,
  };
}

function formatObjectSummaryForCsv(item: Record<string, any>): string {
  const title =
    item.name ||
    item.serviceName ||
    item.title ||
    item.label ||
    item.contactName ||
    item.email ||
    item.id;
  const parts: string[] = [];
  if (title) parts.push(String(title));
  if (item.rate !== undefined && item.rate !== null) {
    parts.push(`$${Number(item.rate).toFixed(2)}`);
  }
  if (Array.isArray(item.frequency) && item.frequency.length > 0) {
    parts.push(item.frequency.join('/'));
  } else if (typeof item.frequency === 'string' && item.frequency) {
    parts.push(item.frequency);
  }
  if (parts.length > 0) return parts.join(' - ');
  return Object.entries(item)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .slice(0, 4)
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join('/') : String(v)}`)
    .join(', ');
}

function escapeCsvCell(val: unknown): string {
  if (val == null) return '';
  let str: string;
  if (Array.isArray(val)) {
    str = val
      .map((item) =>
        item && typeof item === 'object' ? formatObjectSummaryForCsv(item) : String(item ?? '')
      )
      .join('; ');
  } else if (typeof val === 'object') {
    str = formatObjectSummaryForCsv(val as Record<string, any>);
  } else {
    str = String(val);
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function serializeReportToCsv(
  columns: ReportRunResult['columns'],
  rows: ReportOutputRow[]
): string {
  const header = columns.map((c) => escapeCsvCell(c.label)).join(',');
  const lines = rows.map((row) =>
    columns.map((c) => escapeCsvCell(row.cells[c.id])).join(',')
  );
  return [header, ...lines].join('\r\n');
}

function formatSubFieldLabel(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function extractArrayObjectColumns(
  columns: ReportRunResult['columns'],
  rows: ReportOutputRow[]
): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const col of columns) {
    const keys = new Set<string>();
    let hasObjectArray = false;
    for (const row of rows) {
      const val = row.cells[col.id];
      if (Array.isArray(val)) {
        for (const item of val) {
          if (item && typeof item === 'object' && !Array.isArray(item)) {
            hasObjectArray = true;
            for (const [k, v] of Object.entries(item)) {
              if (k !== 'id' && v !== undefined && v !== null && v !== '') {
                keys.add(k);
              }
            }
          }
        }
      }
    }
    if (hasObjectArray && keys.size > 0) {
      map.set(col.id, Array.from(keys));
    }
  }
  return map;
}

/**
 * Unwinds array-of-objects columns (e.g. `services`) into 1 row per item with
 * dedicated typed sub-columns (`Services → Name`, `Services → Rate`, etc.),
 * repeating parent columns on each row (NetSuite line-level export style).
 */
export function serializeReportToExplodedCsv(
  columns: ReportRunResult['columns'],
  rows: ReportOutputRow[]
): string {
  const arrayColMap = extractArrayObjectColumns(columns, rows);
  if (arrayColMap.size === 0) {
    return serializeReportToCsv(columns, rows);
  }

  // Use the first array-of-objects column as the primary unwind target
  const [primaryColId, subKeys] = Array.from(arrayColMap.entries())[0];

  const expandedHeaders: string[] = [];
  for (const col of columns) {
    if (col.id === primaryColId) {
      for (const sk of subKeys) {
        expandedHeaders.push(`${col.label} → ${formatSubFieldLabel(sk)}`);
      }
    } else {
      expandedHeaders.push(col.label);
    }
  }

  const lines: string[] = [expandedHeaders.map((h) => escapeCsvCell(h)).join(',')];

  for (const row of rows) {
    const rawVal = row.cells[primaryColId];
    const objItems = Array.isArray(rawVal)
      ? rawVal.filter((i): i is Record<string, any> => Boolean(i && typeof i === 'object'))
      : [];

    const itemsToEmit = objItems.length > 0 ? objItems : [null];
    for (const item of itemsToEmit) {
      const rowCells: unknown[] = [];
      for (const col of columns) {
        if (col.id === primaryColId) {
          for (const sk of subKeys) {
            const subVal = item ? item[sk] : '';
            rowCells.push(Array.isArray(subVal) ? subVal.join(', ') : (subVal ?? ''));
          }
        } else {
          rowCells.push(row.cells[col.id]);
        }
      }
      lines.push(rowCells.map((v) => escapeCsvCell(v)).join(','));
    }
  }

  return lines.join('\r\n');
}

function formatCellForSheet(val: unknown): string | number | boolean {
  if (val == null) return '';
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  if (Array.isArray(val)) {
    return val
      .map((item) =>
        item && typeof item === 'object' ? formatObjectSummaryForCsv(item) : String(item ?? '')
      )
      .join('; ');
  }
  if (typeof val === 'object') {
    return formatObjectSummaryForCsv(val as Record<string, any>);
  }
  return String(val);
}

/**
 * Builds structured sheet data for a multi-sheet Excel (.xlsx) workbook:
 *  - Sheet 1 ("Summary"): 1 row per record
 *  - Detail sheets: 1 normalized sheet per array-of-objects column, linked by
 *    the first 2 identifying scalar columns (e.g. Prospect Plus Id, Company Name).
 */
export function buildMultiSheetWorkbookData(
  columns: ReportRunResult['columns'],
  rows: ReportOutputRow[]
): {
  summarySheet: { name: string; rows: Array<Array<string | number | boolean>> };
  detailSheets: Array<{ name: string; rows: Array<Array<string | number | boolean>> }>;
} {
  const summaryHeaders = columns.map((c) => c.label);
  const summaryBody = rows.map((row) =>
    columns.map((c) => formatCellForSheet(row.cells[c.id]))
  );

  const arrayColMap = extractArrayObjectColumns(columns, rows);
  const idCols = columns.filter((c) => !arrayColMap.has(c.id)).slice(0, 2);

  const detailSheets: Array<{ name: string; rows: Array<Array<string | number | boolean>> }> = [];
  const usedNames = new Set<string>(['Summary']);

  for (const [colId, subKeys] of arrayColMap.entries()) {
    const colDef = columns.find((c) => c.id === colId)!;
    const baseName = colDef.label.replace(/[\\/?*[\]:]/g, '').trim().slice(0, 28) || 'Details';
    let sheetName = baseName;
    let counter = 2;
    while (usedNames.has(sheetName)) {
      sheetName = `${baseName.slice(0, 25)}_${counter++}`;
    }
    usedNames.add(sheetName);

    const headers = [
      ...idCols.map((c) => c.label),
      ...subKeys.map((sk) => formatSubFieldLabel(sk)),
    ];
    const sheetRows: Array<Array<string | number | boolean>> = [headers];

    for (const row of rows) {
      const rawVal = row.cells[colId];
      if (!Array.isArray(rawVal)) continue;
      for (const item of rawVal) {
        if (!item || typeof item !== 'object') continue;
        const idVals = idCols.map((c) => formatCellForSheet(row.cells[c.id]));
        const subVals = subKeys.map((sk) => {
          const v = (item as Record<string, any>)[sk];
          if (v == null) return '';
          if (typeof v === 'number' || typeof v === 'boolean') return v;
          if (Array.isArray(v)) return v.join(', ');
          return String(v);
        });
        sheetRows.push([...idVals, ...subVals]);
      }
    }

    detailSheets.push({ name: sheetName, rows: sheetRows });
  }

  return {
    summarySheet: {
      name: 'Summary',
      rows: [summaryHeaders, ...summaryBody],
    },
    detailSheets,
  };
}
