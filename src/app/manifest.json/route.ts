import { NextResponse } from 'next/server';
import manifest from '../manifest';

export const dynamic = 'force-static';

export function GET() {
  return NextResponse.json(manifest(), {
    headers: {
      'Content-Type': 'application/manifest+json',
    },
  });
}
