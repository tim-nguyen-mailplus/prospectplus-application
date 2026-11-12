import { PUT as putHandler, PATCH as patchHandler, DELETE as deleteHandler } from '@/app/api/operators/[internalId]/route';

export const dynamic = 'force-dynamic';

export { putHandler as PUT, patchHandler as PATCH, deleteHandler as DELETE };
