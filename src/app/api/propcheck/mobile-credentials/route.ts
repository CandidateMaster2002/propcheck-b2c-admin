import { NextRequest, NextResponse } from 'next/server';
import dbConnect from '@/lib/mongodb';
import Inspector from '@/lib/models/Inspector';

const SYNC_SECRET = process.env.PROPCHECK_SYNC_SECRET || 'propcheck_internal_sync_2026';

/**
 * GET /api/propcheck/mobile-credentials
 * Internal endpoint for PropCheck Admin UI to list mobile-app user login credentials.
 */
export async function GET(req: NextRequest) {
  try {
    const secret = req.headers.get('x-propcheck-secret') || req.nextUrl.searchParams.get('secret');
    if (secret !== SYNC_SECRET) {
      return NextResponse.json({ status: false, message: 'Unauthorized' }, { status: 401 });
    }

    await dbConnect();

    const inspectors: any[] = await Inspector.find({ status: { $ne: 'Delete' } })
      .select('name userName email phone city role status updatedAt')
      .sort({ name: 1, userName: 1 })
      .lean();

    const list = inspectors.map((d) => ({
      id: String(d._id),
      name: d.name || d.userName || '—',
      phone: d.phone || '',
      email: d.email || '',
      city: d.city || '',
      role: Array.isArray(d.role) ? d.role[0] : (d.role || 'Inspector'),
      status: d.status || 'Enable',
      password: '123456',
    }));

    return NextResponse.json({ status: true, data: list, total: list.length });
  } catch (error: any) {
    console.error('[propcheck/mobile-credentials]', error);
    return NextResponse.json({ status: false, message: error.message }, { status: 500 });
  }
}
