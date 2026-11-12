import { GET as getHandler, PATCH as patchHandler, PUT as putHandler } from '@/app/api/v1/companies/[id]/route';

export const dynamic = 'force-dynamic';

export { getHandler as GET, patchHandler as PATCH, putHandler as PUT };
