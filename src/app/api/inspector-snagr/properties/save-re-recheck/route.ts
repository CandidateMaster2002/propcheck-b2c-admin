import { NextRequest, NextResponse } from 'next/server';
import dbConnect from '@/lib/mongodb';
import Property from '@/lib/models/Property';
import { getInspectorFromRequest } from '@/lib/inspectorAuth';
import { notifyPropCheckWebhook } from '@/lib/propcheckWebhook';

export async function POST(req: NextRequest) {
  try {
    const inspector = await getInspectorFromRequest(req);
    if (!inspector?.id) {
      return NextResponse.json({ statusCode: 401, status: false, message: 'Unauthorized' }, { status: 401 });
    }
    await dbConnect();
    const body = await req.json().catch(() => ({}));
    const propertyId = body.inspectionId || body.propertyId || body._id || body.id;
    if (!propertyId) {
      return NextResponse.json({ statusCode: 400, status: false, message: 'propertyId is required' }, { status: 400 });
    }
    const updateSet: any = {
      bookingStatus: 'Completed',
      isInspected: true,
      updatedAt: new Date(),
    };
    if (body.inspectionData || body.data) {
      updateSet.inspectionData = body.inspectionData || body.data;
    }
    if (body.inspectionDetail) {
      updateSet.inspectionDetail = body.inspectionDetail;
    }
    const updated: any = await Property.findByIdAndUpdate(
      propertyId,
      { $set: updateSet },
      { new: true }
    ).lean();
    if (!updated) {
      return NextResponse.json({ statusCode: 404, status: false, message: 'Property not found' }, { status: 404 });
    }
    await notifyPropCheckWebhook(updated);
    return NextResponse.json({
      statusCode: 200,
      status: true,
      message: 'Recheck saved and synced',
      data: updated,
    });
  } catch (error: any) {
    return NextResponse.json({ statusCode: 500, status: false, message: error.message }, { status: 500 });
  }
}
