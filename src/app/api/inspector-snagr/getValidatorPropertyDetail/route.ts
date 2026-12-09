import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import dbConnect from '@/lib/mongodb';
import Property from '@/lib/models/Property';
import Inspector from '@/lib/models/Inspector';
import { getInspectorFromRequest } from '@/lib/inspectorAuth';

/**
 * GET /api/inspector-snagr/getValidatorPropertyDetail?inspectionId=...&role=Validator
 * Returns the full property + inspectionDetail for the ValidatorDetails screen in the mobile app.
 */
export async function GET(req: NextRequest) {
  try {
    const inspector = await getInspectorFromRequest(req);
    if (!inspector?.id) {
      return NextResponse.json({ statusCode: 401, status: false, message: 'Unauthorized' }, { status: 401 });
    }

    const inspectionId = req.nextUrl.searchParams.get('inspectionId');
    if (!inspectionId || !mongoose.Types.ObjectId.isValid(inspectionId)) {
      return NextResponse.json({ statusCode: 400, status: false, message: 'Valid inspectionId is required' }, { status: 400 });
    }

    await dbConnect();

    const property: any = await Property.findById(inspectionId).lean();
    if (!property) {
      return NextResponse.json({ statusCode: 404, status: false, message: 'Property not found' }, { status: 404 });
    }

    const inspectionDetail =
      property.inspectionData?.inspectionDetail ||
      (Array.isArray(property.inspectionDetail) ? property.inspectionDetail : []);

    let inspectorData = null;
    if (property.inspectorId) {
      inspectorData = await Inspector.findById(property.inspectorId)
        .select('name userName email phone')
        .lean();
    }

    return NextResponse.json({
      statusCode: 200,
      status: true,
      message: 'Validator property detail fetched',
      data: {
        ...property,
        inspectorData: inspectorData || (property.inspectorId ? { _id: property.inspectorId } : null),
        inspectionDetail,
      },
    });
  } catch (error: any) {
    console.error('[getValidatorPropertyDetail]', error);
    return NextResponse.json({ statusCode: 500, status: false, message: error.message }, { status: 500 });
  }
}
