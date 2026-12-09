import { NextResponse } from 'next/server';

export async function POST() {
  return NextResponse.json(
    {
      success: false,
      message: 'This unauthenticated email relay endpoint has been disabled.',
    },
    { status: 410 }
  );
}
