import { NextRequest, NextResponse } from 'next/server';
import dbConnect from '@/lib/mongodb';
import Property from '@/lib/models/Property';
import { getInspectorFromRequest } from '@/lib/inspectorAuth';

/**
 * POST /api/inspector-snagr/properties/approve
 * Called by the mobile app (ValidatorDetails) when the assigned Validator marks an inspection validated.
 */
export async function POST(req: NextRequest) {
  try {
    const inspector = await getInspectorFromRequest(req);
    if (!inspector?.id) {
      return NextResponse.json({ statusCode: 401, status: false, message: 'Unauthorized' }, { status: 401 });
    }

    await dbConnect();
    const body = await req.json();
    const propertyId = body.inspectionId || body.propertyId || body._id || body.id;

    if (!propertyId) {
      return NextResponse.json({ statusCode: 400, status: false, message: 'propertyId is required' }, { status: 400 });
    }

    const existing: any = await Property.findById(propertyId).lean();
    if (!existing) {
      return NextResponse.json({ statusCode: 404, status: false, message: 'Property not found' }, { status: 404 });
    }

    if (existing.inspectorId && String(existing.inspectorId) === String(inspector.id)) {
      return NextResponse.json(
        { statusCode: 403, status: false, message: 'The engineer who performed the inspection cannot validate the same inspection.' },
        { status: 403 }
      );
    }

    if (existing.validatorId && String(existing.validatorId) !== String(inspector.id)) {
      return NextResponse.json(
        { statusCode: 403, status: false, message: 'Only the allotted Validator can validate this inspection.' },
        { status: 403 }
      );
    }

    const validatorRemarks = String(body.remarks || body.validatorRemarks || body.comment || 'Validated via Mobile App').trim();

    const updated: any = await Property.findByIdAndUpdate(
      propertyId,
      {
        $set: {
          isValidated: true,
          validatedAt: new Date(),
          validatorRemarks,
          validatorId: existing.validatorId || inspector.id,
          updatedAt: new Date(),
        },
      },
      { new: true }
    ).lean();

    // Notify PropCheck Backend (propcheck-be) of VALIDATION_DONE
    const baseWebhook =
      process.env.PROPCHECK_WEBHOOK_URL ||
      'https://propcheck-be.onrender.com/api/bookings/webhooks/completed';
    const validatedWebhookUrl = baseWebhook.replace(/\/completed\/?$/, '/validated');

    try {
      await fetch(validatedWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadId: updated.leadId || null,
          bookingId: updated.bookingId || null,
          validatorRemarks,
          status: 'VALIDATION_DONE',
        }),
      });
    } catch (webhookErr: any) {
      console.warn('[approve] Failed to notify PropCheck validated webhook:', webhookErr?.message);
    }

    return NextResponse.json({
      statusCode: 200,
      status: true,
      success: true,
      inspectionId: String(updated._id),
      message: 'Inspection validated and synced to PropCheck',
      data: updated,
    });
  } catch (error: any) {
    console.error('[inspector-snagr/properties/approve]', error);
    return NextResponse.json({ statusCode: 500, status: false, message: error.message }, { status: 500 });
  }
}
