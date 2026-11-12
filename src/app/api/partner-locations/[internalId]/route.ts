import { GET as getHandler, PATCH as patchHandler, PUT as putHandler, DELETE as deleteHandler } from '@/app/api/v1/partner-locations/[internalId]/route';

export const dynamic = 'force-dynamic';

export { getHandler as GET, patchHandler as PATCH, putHandler as PUT, deleteHandler as DELETE };
