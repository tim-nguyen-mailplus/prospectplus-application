import { NextRequest } from 'next/server';
import { handleTelcodeWebhook } from '../route';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ secret: string }> }
) {
  const { secret } = await params;
  return handleTelcodeWebhook(req, secret);
}
