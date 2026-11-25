import { NextRequest, NextResponse } from 'next/server';
import { requireSurveyManager } from '@/lib/survey-server';
import { parseExcelSurveyBuffer, parseWordSurveyBuffer } from '@/lib/survey-import-parser';

export const dynamic = 'force-dynamic';

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5MB

export async function POST(request: NextRequest) {
  const auth = await requireSurveyManager(request);
  if (auth instanceof NextResponse) return auth;

  try {
    const formData = await request.formData();
    const file = formData.get('file');

    if (!(file instanceof File)) {
      return NextResponse.json(
        { success: false, message: 'Please upload a Word (.docx) or Excel (.xlsx, .xls, .csv) file.' },
        { status: 400 }
      );
    }

    if (file.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { success: false, message: 'File size exceeds the 5 MB limit.' },
        { status: 400 }
      );
    }

    const fileName = file.name || 'survey';
    const lower = fileName.toLowerCase();
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    let result;
    if (lower.endsWith('.docx')) {
      result = await parseWordSurveyBuffer(buffer, fileName);
    } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
      result = parseExcelSurveyBuffer(buffer, fileName);
    } else {
      return NextResponse.json(
        {
          success: false,
          message: 'Unsupported file format. Please upload a .docx, .xlsx, .xls, or .csv file.',
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      draft: result.draft,
      warnings: result.warnings,
    });
  } catch (error: any) {
    console.error('[POST /api/marketing/surveys/import/parse] Error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to parse survey document.' },
      { status: 400 }
    );
  }
}
