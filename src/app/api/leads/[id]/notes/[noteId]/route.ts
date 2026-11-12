import { PATCH as patchHandler, PUT as putHandler, DELETE as deleteHandler } from '@/app/api/v1/companies/[id]/notes/[noteId]/route';

export const dynamic = 'force-dynamic';

export { patchHandler as PATCH, putHandler as PUT, deleteHandler as DELETE };
