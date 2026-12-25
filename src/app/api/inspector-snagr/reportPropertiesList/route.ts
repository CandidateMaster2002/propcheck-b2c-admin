import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import dbConnect from '@/lib/mongodb';
import Property from '@/lib/models/Property';
import Inspector from '@/lib/models/Inspector';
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

    const query: any = {
      status: { $ne: 'Delete' },
      $or: [
        { bookingStatus: { $in: ['Completed', 'Inspection Complete', 'Complete', 'Validated'] } },
        { isInspected: true },
      ],
    };

    if (role === 'Validator') {
      query.validatorId = { $in: inspectorOids };
    } else {
      query.inspectorId = { $in: inspectorOids };
    }

    const properties: any[] = await Property.find(query)
      .select('-inspectionData')
      .sort({ _id: -1 })
      .limit(50)
      .lean();

    const inspectorIds = properties.map((p) => p.inspectorId).filter(Boolean);
    const inspectors: any[] = inspectorIds.length
      ? await Inspector.find({ _id: { $in: inspectorIds } }).select('name userName email phone').lean()
      : [];
    const inspMap: Record<string, any> = {};
    inspectors.forEach((ins) => { inspMap[String(ins._id)] = ins; });

    const enriched = properties.map((p) => ({
      ...p,
      propertyId: p.propertyId || String(p._id),
      inspectionId: p.inspectionId || String(p._id),
      inspectorData: p.inspectorId ? (inspMap[String(p.inspectorId)] || { _id: p.inspectorId }) : null,
    }));

    return NextResponse.json({
      statusCode: 200,
      status: true,
      message: 'Completed properties fetched',
      data: enriched,
    });
  } catch (error: any) {
    console.error('[reportPropertiesList]', error);
    return NextResponse.json({ statusCode: 500, status: false, message: error.message }, { status: 500 });
  }
}
