import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import dbConnect from '@/lib/mongodb';
import Property from '@/lib/models/Property';
import { getInspectorFromRequest, getAllInspectorObjectIds } from '@/lib/inspectorAuth';

export async function GET(req: NextRequest) {
  try {
    const inspector = await getInspectorFromRequest(req);
    if (!inspector?.id) {
      return NextResponse.json({ statusCode: 401, status: false, message: 'Unauthorized' }, { status: 401 });
    }

    await dbConnect();
    const role = req.nextUrl.searchParams.get('role') || 'Inspector';
    const inspectorOids = await getAllInspectorObjectIds(inspector);
    const roleField = role === 'Validator' ? 'validatorId' : 'inspectorId';

    const [bookedList, reportList, recheckList] = await Promise.all([
      Property.countDocuments({
        [roleField]: { $in: inspectorOids },
        status: { $ne: 'Delete' },
        bookingStatus: { $in: ['Booked', 'Assigned', 'Confirmed', 'Rescheduled', 'InProgress'] },
      }),
      Property.countDocuments({
        [roleField]: { $in: inspectorOids },
        status: { $ne: 'Delete' },
        bookingStatus: 'Completed',
      }),
      Property.countDocuments({
        [roleField]: { $in: inspectorOids },
        status: { $ne: 'Delete' },
        bookingStatus: 'Recheck',
      }),
    ]);

    return NextResponse.json({
      statusCode: 200,
      status: true,
      bookedList,
      reportList,
      recheckList,
    });
  } catch (error: any) {
    console.error('[countPropertiesList]', error);
    return NextResponse.json({ statusCode: 500, status: false, message: error.message }, { status: 500 });
  }
}
