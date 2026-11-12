import { GET as getHandler, POST as postHandler } from '@/app/api/v1/companies/[id]/notes/route';

export const dynamic = 'force-dynamic';

export { getHandler as GET, postHandler as POST };
