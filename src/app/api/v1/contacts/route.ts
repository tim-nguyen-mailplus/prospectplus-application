import { POST as postHandler, PATCH as patchHandler } from '@/app/api/contacts/route';

export const dynamic = 'force-dynamic';

export { postHandler as POST, patchHandler as PATCH };
