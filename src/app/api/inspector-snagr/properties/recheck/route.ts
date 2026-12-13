import { NextRequest, NextResponse } from 'next/server';
import dbConnect from '@/lib/mongodb';
import Property from '@/lib/models/Property';
import { getInspectorFromRequest } from '@/lib/inspectorAuth';

export async function POST(req: NextRequest) {
  try {
    const inspector = await getInspectorFromRequest(req);
    if (!inspector?.id) {
      return NextResponse.json({ statusCode: 401, status: false, message: 'Unauthorized' }, { status: 401 });
    }
    await dbConnect();
    const body = await req.json().catch(() => ({}));
    const propertyId = body.propertyId || body.inspectionId || body._id || body.id;
    if (!propertyId) {
      return NextResponse.json({ statusCode: 400, status: false, message: 'propertyId is required' }, { status: 400 });
    }
    const existing: any = await Property.findById(propertyId).lean();
    if (!existing) {
      return NextResponse.json({ statusCode: 404, status: false, message: 'Property not found' }, { status: 404 });
    }
    if (existing.validatorId && String(existing.validatorId) !== String(inspector.id)) {
      return NextResponse.json({ statusCode: 403, status: false, message: 'Only the allotted Validator can send for recheck.' }, { status: 403 });
    }
    const updated: any = await Property.findByIdAndUpdate(
      propertyId,
      {
        $set: {
          bookingStatus: 'Recheck',
          isValidated: false,
          validatorRemarks: body.remarks || body.comment || body.validationComments || 'Sent for recheck by Validator',
          updatedAt: new Date(),
        },
      },
      { new: true }
    ).lean();
    return NextResponse.json({
      statusCode: 200,
      status: true,
      message: 'Sent for recheck to inspector',
      data: updated,
    });
  } catch (error: any) {
    return NextResponse.json({ statusCode: 500, status: false, message: error.message }, { status: 500 });
  }
}
