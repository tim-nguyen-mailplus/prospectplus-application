import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import {
  SurveyQuestion,
  SurveyQuestionType,
  SurveyStatus,
  SurveyTargetAudience,
} from '@/lib/survey-types';

export interface ParsedSurveyDraft {
  title: string;
  description: string;
  targetAudience: SurveyTargetAudience;
  status: SurveyStatus;
  thankYouTitle?: string;
  thankYouMessage?: string;
  questions: SurveyQuestion[];
}

export interface SurveyImportResult {
  draft: ParsedSurveyDraft;
  warnings: string[];
}

const TYPE_ALIASES: Record<string, SurveyQuestionType> = {
  short_text: 'short_text',
  'short text': 'short_text',
  text: 'short_text',
  short: 'short_text',
  input: 'short_text',
  long_text: 'long_text',
  'long text': 'long_text',
  paragraph: 'long_text',
  textarea: 'long_text',
  comment: 'long_text',
  comments: 'long_text',
  multiple_choice: 'multiple_choice',
  'multiple choice': 'multiple_choice',
  radio: 'multiple_choice',
  single: 'multiple_choice',
  'single choice': 'multiple_choice',
  mcq: 'multiple_choice',
  checkboxes: 'checkboxes',
  checkbox: 'checkboxes',
  'multi select': 'checkboxes',
  multiselect: 'checkboxes',
  'multiple select': 'checkboxes',
  dropdown: 'dropdown',
  select: 'dropdown',
  rating: 'rating',
  star: 'rating',
  stars: 'rating',
  'star rating': 'rating',
  '1-5': 'rating',
  nps: 'nps',
  'net promoter': 'nps',
  'net promoter score': 'nps',
  '0-10': 'nps',
  yes_no: 'yes_no',
  'yes/no': 'yes_no',
  'yes no': 'yes_no',
  yesno: 'yes_no',
  boolean: 'yes_no',
  date: 'date',
  'date picker': 'date',
  matrix: 'matrix',
  grid: 'matrix',
  'rating grid': 'matrix',
  ranking: 'ranking',
  rank: 'ranking',
  order: 'ranking',
};

export function normalizeSurveyQuestionType(
  raw?: string | null,
  hasOptions = false
): { type: SurveyQuestionType; recognized: boolean } {
  const clean = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
  if (!clean) {
    return { type: hasOptions ? 'multiple_choice' : 'short_text', recognized: true };
  }
  const direct = TYPE_ALIASES[clean] || TYPE_ALIASES[clean.replace(/\s+/g, '_')];
  if (direct) {
    return { type: direct, recognized: true };
  }
  return { type: hasOptions ? 'multiple_choice' : 'short_text', recognized: false };
}

function parseBool(val: unknown): boolean {
  const s = String(val ?? '')
    .trim()
    .toLowerCase();
  return s === 'yes' || s === 'true' || s === '1' || s === 'y' || s === 'required' || s === '*';
}

function splitList(val: unknown): string[] {
  const s = String(val ?? '').trim();
  if (!s) return [];
  const sep = s.includes('|') ? '|' : s.includes(';') ? ';' : '\n';
  return s
    .split(sep)
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeAudience(raw?: string): SurveyTargetAudience {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('customer')) return 'customers';
  if (s.includes('lead') || s.includes('prospect')) return 'leads';
  if (s.includes('franchisee')) return 'franchisees';
  if (s.includes('all')) return 'all';
  return 'customers';
}

function normalizeStatus(raw?: string): SurveyStatus {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'active' || s === 'published') return 'active';
  if (s === 'closed') return 'closed';
  return 'draft';
}

function mapRowsToQuestions(
  rows: Array<Record<string, unknown>>,
  warnings: string[]
): SurveyQuestion[] {
  const questions: SurveyQuestion[] = [];

  rows.forEach((rawRow, idx) => {
    const normalized: Record<string, unknown> = {};
    Object.entries(rawRow).forEach(([k, v]) => {
      normalized[String(k || '').trim().toLowerCase()] = v;
    });

    const prompt = String(
      normalized['question'] ??
        normalized['prompt'] ??
        normalized['question text'] ??
        normalized['title'] ??
        ''
    ).trim();

    if (!prompt) {
      return;
    }

    const options = splitList(normalized['options'] ?? normalized['choices'] ?? '');
    const rowsList = splitList(normalized['rows'] ?? '');
    const colsList = splitList(normalized['columns'] ?? '');
    const rawType = String(normalized['type'] ?? normalized['question type'] ?? '').trim();
    const { type, recognized } = normalizeSurveyQuestionType(rawType, options.length > 0);

    if (rawType && !recognized) {
      warnings.push(
        `Row ${idx + 2}: Unrecognized type "${rawType}" for "${prompt.slice(0, 40)}". Defaulted to ${type}.`
      );
    }

    const pageNum = Number(normalized['page'] ?? 1);
    const q: SurveyQuestion = {
      id: `q-imp-${Date.now()}-${idx}`,
      type,
      title: prompt,
      description: String(
        normalized['section'] ?? normalized['section / description'] ?? normalized['description'] ?? ''
      ).trim(),
      required: parseBool(normalized['required']),
      page: !Number.isNaN(pageNum) && pageNum >= 1 ? Math.floor(pageNum) : 1,
    };

    if (
      type === 'multiple_choice' ||
      type === 'checkboxes' ||
      type === 'dropdown' ||
      type === 'ranking'
    ) {
      q.options = options.length > 0 ? options : ['Option 1', 'Option 2'];
      if (options.length === 0) {
        warnings.push(`Row ${idx + 2}: "${prompt.slice(0, 40)}" had no options listed; added placeholders.`);
      }
    } else if (type === 'matrix') {
      q.rows = rowsList.length > 0 ? rowsList : ['Item 1', 'Item 2'];
      q.columns = colsList.length > 0 ? colsList : ['Poor', 'Fair', 'Good', 'Excellent'];
    } else if (type === 'rating' || type === 'nps') {
      const minLabel = String(normalized['min label'] ?? '').trim();
      const maxLabel = String(normalized['max label'] ?? '').trim();
      q.minLabel = minLabel || (type === 'nps' ? 'Not at all likely' : 'Poor');
      q.maxLabel = maxLabel || (type === 'nps' ? 'Extremely likely' : 'Excellent');
    }

    questions.push(q);
  });

  return questions;
}

export function parseExcelSurveyBuffer(
  buffer: Buffer,
  fileName = 'survey.xlsx'
): SurveyImportResult {
  const warnings: string[] = [];
  const wb = XLSX.read(buffer, { type: 'buffer' });

  const baseTitle = fileName.replace(/\.(xlsx|xls|csv)$/i, '').replace(/[_-]+/g, ' ').trim();
  let title = baseTitle || 'Imported Survey';
  let description = '';
  let targetAudience: SurveyTargetAudience = 'customers';
  let status: SurveyStatus = 'draft';
  let thankYouTitle: string | undefined;
  let thankYouMessage: string | undefined;

  // Check optional Metadata sheet
  const metaSheetName = wb.SheetNames.find((n) => n.toLowerCase() === 'metadata' || n.toLowerCase() === 'settings');
  if (metaSheetName) {
    const metaRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[metaSheetName], {
      defval: '',
    });
    metaRows.forEach((row) => {
      const entries = Object.values(row);
      const key = String(row['Field'] ?? row['Key'] ?? entries[0] ?? '').trim().toLowerCase();
      const val = String(row['Value'] ?? entries[1] ?? '').trim();
      if (!val) return;
      if (key === 'title' || key === 'survey title') title = val;
      else if (key === 'description') description = val;
      else if (key === 'target audience' || key === 'audience') targetAudience = normalizeAudience(val);
      else if (key === 'status') status = normalizeStatus(val);
      else if (key === 'thank you title') thankYouTitle = val;
      else if (key === 'thank you message') thankYouMessage = val;
    });
  }

  const questionsSheetName =
    wb.SheetNames.find((n) => n.toLowerCase() === 'questions') ||
    wb.SheetNames.find((n) => n !== metaSheetName) ||
    wb.SheetNames[0];

  if (!questionsSheetName) {
    throw new Error('The uploaded spreadsheet has no readable sheets.');
  }

  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[questionsSheetName], {
    defval: '',
  });
  const questions = mapRowsToQuestions(rows, warnings);

  if (questions.length === 0) {
    throw new Error(
      'No questions found. Make sure your sheet has a "Question" column with at least one question row.'
    );
  }

  return {
    draft: {
      title,
      description,
      targetAudience,
      status,
      ...(thankYouTitle ? { thankYouTitle } : {}),
      ...(thankYouMessage ? { thankYouMessage } : {}),
      questions,
    },
    warnings,
  };
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function extractTextFromXmlFragment(xml: string): string {
  const runs = xml.match(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g) || [];
  return decodeXmlEntities(
    runs.map((r) => r.replace(/<w:t(?:\s[^>]*)?>/, '').replace(/<\/w:t>/, '')).join('')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

export async function parseWordSurveyBuffer(
  buffer: Buffer,
  fileName = 'survey.docx'
): Promise<SurveyImportResult> {
  const warnings: string[] = [];
  const zip = await JSZip.loadAsync(buffer);
  const docXmlFile = zip.file('word/document.xml');
  if (!docXmlFile) {
    throw new Error('Invalid Word document: word/document.xml not found.');
  }

  const xml = await docXmlFile.async('string');
  const baseTitle = fileName.replace(/\.docx$/i, '').replace(/[_-]+/g, ' ').trim();
  let title = baseTitle || 'Imported Survey';
  let description = '';
  let targetAudience: SurveyTargetAudience = 'customers';
  let status: SurveyStatus = 'draft';

  // 1. Check for structured tables (<w:tbl>...</w:tbl>)
  const tables = xml.match(/<w:tbl\b[\s\S]*?<\/w:tbl>/g) || [];
  for (const tbl of tables) {
    const rowXmls = tbl.match(/<w:tr\b[\s\S]*?<\/w:tr>/g) || [];
    if (rowXmls.length < 2) continue;

    const matrixRows = rowXmls.map((r) => {
      const cells = r.match(/<w:tc\b[\s\S]*?<\/w:tc>/g) || [];
      return cells.map((c) => extractTextFromXmlFragment(c));
    });

    const headers = matrixRows[0].map((h) => h.trim().toLowerCase());
    if (headers.some((h) => h === 'question' || h === 'prompt' || h === 'question text')) {
      const rowObjects = matrixRows.slice(1).map((cells) => {
        const obj: Record<string, unknown> = {};
        headers.forEach((h, i) => {
          if (h) obj[h] = cells[i] ?? '';
        });
        return obj;
      });
      const tableQuestions = mapRowsToQuestions(rowObjects, warnings);
      if (tableQuestions.length > 0) {
        // Also scan paragraphs before the table for Title: / Description: / Audience:
        const preTableXml = xml.split(tbl)[0] || '';
        const preParas = preTableXml.match(/<w:p\b[\s\S]*?<\/w:p>/g) || [];
        preParas.forEach((p) => {
          const line = extractTextFromXmlFragment(p);
          if (/^title\s*:/i.test(line)) title = line.replace(/^title\s*:/i, '').trim() || title;
          else if (/^description\s*:/i.test(line)) description = line.replace(/^description\s*:/i, '').trim();
          else if (/^(target\s*)?audience\s*:/i.test(line)) {
            targetAudience = normalizeAudience(line.replace(/^(target\s*)?audience\s*:/i, ''));
          } else if (/^status\s*:/i.test(line)) {
            status = normalizeStatus(line.replace(/^status\s*:/i, ''));
          } else if (/w:val="Heading1"/i.test(p) && line) {
            title = line;
          }
        });

        return {
          draft: { title, description, targetAudience, status, questions: tableQuestions },
          warnings,
        };
      }
    }
  }

  // 2. Fallback: Natural Outline / Heading Format
  const paragraphs = xml.match(/<w:p\b[\s\S]*?<\/w:p>/g) || [];
  let currentSection = '';
  const questions: SurveyQuestion[] = [];

  for (const p of paragraphs) {
    const text = extractTextFromXmlFragment(p);
    if (!text) continue;

    const isHeading1 = /w:val="Heading1"/i.test(p) || /w:val="Title"/i.test(p);
    const isHeading2 = /w:val="Heading2"/i.test(p);
    const isListBullet = /<w:numPr>/i.test(p) || /^[-•*]\s+/.test(text) || /^Option\s+\d+\s*:/i.test(text);

    if (/^title\s*:/i.test(text)) {
      title = text.replace(/^title\s*:/i, '').trim() || title;
      continue;
    }
    if (isHeading1 && questions.length === 0) {
      title = text;
      continue;
    }
    if (/^description\s*:/i.test(text)) {
      description = text.replace(/^description\s*:/i, '').trim();
      continue;
    }
    if (/^(target\s*)?audience\s*:/i.test(text)) {
      targetAudience = normalizeAudience(text.replace(/^(target\s*)?audience\s*:/i, ''));
      continue;
    }
    if (/^status\s*:/i.test(text)) {
      status = normalizeStatus(text.replace(/^status\s*:/i, ''));
      continue;
    }

    // Section heading (e.g., "1. Participation and territory coverage" or Heading2)
    if (
      isHeading2 ||
      (/^\d+\.\s+[A-Z]/.test(text) && !text.endsWith('?') && !/\[.+\]/.test(text))
    ) {
      currentSection = text;
      continue;
    }

    // Bullet / Option line attached to the previous question
    if (isListBullet && questions.length > 0 && !text.endsWith('?')) {
      const lastQ = questions[questions.length - 1];
      const cleanOpt = text.replace(/^[-•*]\s+/, '').trim();
      if (!lastQ.options) lastQ.options = [];
      lastQ.options.push(cleanOpt);
      if (lastQ.type === 'short_text' || lastQ.type === 'long_text') {
        lastQ.type = 'multiple_choice';
      }
      continue;
    }

    // Question line: strip optional [type] and [required] / * tags
    let prompt = text;
    let required = false;
    let explicitType: string | undefined;

    if (/\[\s*required\s*\]/i.test(prompt) || /\*\s*$/.test(prompt)) {
      required = true;
      prompt = prompt.replace(/\[\s*required\s*\]/gi, '').replace(/\*\s*$/, '').trim();
    }

    const typeMatch = prompt.match(/\[([^\]]+)\]/);
    if (typeMatch) {
      explicitType = typeMatch[1].trim();
      prompt = prompt.replace(typeMatch[0], '').trim();
    }

    const { type, recognized } = normalizeSurveyQuestionType(explicitType, false);
    if (explicitType && !recognized) {
      warnings.push(
        `Unrecognized tag "[${explicitType}]" on "${prompt.slice(0, 40)}". Defaulted to ${type}.`
      );
    }

    questions.push({
      id: `q-doc-${Date.now()}-${questions.length}`,
      type,
      title: prompt,
      description: currentSection,
      required,
      page: 1,
      ...(type === 'rating' ? { minLabel: 'Poor', maxLabel: 'Excellent' } : {}),
      ...(type === 'nps' ? { minLabel: 'Not at all likely', maxLabel: 'Extremely likely' } : {}),
    });
  }

  if (questions.length === 0) {
    throw new Error(
      'No questions found in the Word document. Use either a table with a "Question" column or numbered sections with question lines.'
    );
  }

  return {
    draft: { title, description, targetAudience, status, questions },
    warnings,
  };
}
