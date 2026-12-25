import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcrypt';
import dbConnect from '@/lib/mongodb';
import Property from '@/lib/models/Property';
import Inspector from '@/lib/models/Inspector';

/**
 * Inbound Webhook from PropCheck Backend
 * Receives the full lifecycle of a lead/inspection:
 * 1. BOOKING_CREATED / BOOKING_SCHEDULED
 * 2. ENGINEER_ASSIGNED
 * 3. POSTPONED
 * 4. CANCELLED
 * 5. INSPECTION_DONE
 * 6. VALIDATION_DONE
 * 7. REPORT_SENT
 */
export async function POST(req: NextRequest) {
  try {
    await dbConnect();
    const body = await req.json();

    const {
      event,
      leadId,
      bookingId,
      phone,
      ownerPhone,
      email,
      ownerEmail,
      customerName,
      ownerName,
      city,
      address,
      projectName,
      unitNo,
      flatNo,
      bhkType,
      bedroom,
      inspectionDate,
      inspectionTime,
      slotTime,
      slot,
      engineerName,
      engineerEmail,
      engineerPhone,
      engineerCity,
      engineerId,
      remark,
      postponeReason,
      cancelReason,
      validatorRemarks,
      validatorName,
      validatorEmail,
      validatorNumber,
      validatorCity,
      validatedAt,
      reportUrl,
      sentAt,
      inspectionCost,
      reInspectionCost,
    } = body;

    const contactPhone = phone || ownerPhone;
    const contactEmail = email || ownerEmail;
    const contactName = customerName || ownerName || 'Valued Customer';
    const chosenCity = city || 'Hyderabad';
    const chosenUnit = flatNo || unitNo || '';
    const chosenProject = projectName || '';
    const chosenAddress = address || (chosenProject ? `${chosenProject}, Flat ${chosenUnit}` : chosenCity);

    // Build flexible query to match existing property in MongoDB
    const queryConditions: any[] = [];
    if (leadId) queryConditions.push({ leadId });
    if (bookingId) queryConditions.push({ bookingId });
    if (contactPhone) {
      const cleanDigits = String(contactPhone).replace(/\D/g, '').slice(-10);
      if (cleanDigits.length >= 10) {
        const spacedPattern = cleanDigits.split('').join('\\D*') + '$';
        queryConditions.push({ ownerPhone: { $regex: spacedPattern } });
      }
    }
    if (contactEmail) {
      queryConditions.push({
        ownerEmail: { $regex: new RegExp(`^${String(contactEmail).trim()}$`, 'i') },
      });
    }

    let property: any = null;
    if (queryConditions.length > 0) {
      property = await Property.findOne({ $or: queryConditions }).sort({ updatedAt: -1 });
    }

    // 1. EVENT: BOOKING_CREATED / BOOKING_SCHEDULED
    if (event === 'BOOKING_CREATED' || event === 'BOOKING_SCHEDULED') {
      const parsedDate = inspectionDate ? new Date(inspectionDate) : new Date();
      const timeStr = inspectionTime || slotTime || slot || '09:30';

      if (!property) {
        // Create new Property in MongoDB
        property = new Property({
          propertyName: chosenProject || `Inspection for ${contactName}`,
          propertyType: 'Apartment',
          address: chosenAddress,
          city: chosenCity,
          ownerName: contactName,
          ownerPhone: contactPhone || '',
          ownerEmail: contactEmail || '',
          projectName: chosenProject,
          unitNo: chosenUnit,
          bedroom: bhkType || bedroom || '3 BHK',
          amount: String(inspectionCost || 0),
          inspectionType: 'Full Inspection',
          inspectionDate: parsedDate,
          inspectionTime: timeStr,
          bookingStatus: 'Booked',
          status: 'Active',
          leadId,
          bookingId,
        });
        await property.save();

        // Ensure inspectionNumber is set
        if (!property.inspectionNumber && property.shortId) {
          const inspectionNumber = `B2C${property.shortId}`;
          await Property.findByIdAndUpdate(property._id, { inspectionNumber });
          property.inspectionNumber = inspectionNumber;
        }

        console.log(`[Admin Portal] Created new Property #${property.inspectionNumber || property._id} for ${contactName}`);
      } else {
        // Update existing property schedule
        property.inspectionDate = parsedDate;
        property.inspectionTime = timeStr;
        property.bookingStatus = 'Booked';
        property.set('inspectorId', null);
        if (leadId) property.leadId = leadId;
        if (bookingId) property.bookingId = bookingId;
        await property.save();
        console.log(`[Admin Portal] Updated Property #${property._id} schedule to ${parsedDate.toISOString().slice(0, 10)} ${timeStr}`);
      }

      return NextResponse.json({
        status: true,
        message: 'Booking successfully synced to Admin Portal',
        propertyId: property._id,
        inspectionNumber: property.inspectionNumber || property.shortId,
        bookingStatus: property.bookingStatus,
      });
    }

    // For subsequent events, property must exist
    if (!property) {
      return NextResponse.json(
        { status: false, message: 'Property matching identifiers not found in Admin Portal' },
        { status: 404 }
      );
    }

    // 2. EVENT: ENGINEER_ASSIGNED
    if (event === 'ENGINEER_ASSIGNED') {
      // Find matching inspector in MongoDB (check both name & userName)
      if (engineerEmail || engineerPhone || engineerName) {
        const inspectorQuery: any[] = [];
        if (engineerEmail) inspectorQuery.push({ email: { $regex: new RegExp(`^${engineerEmail.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } });
        if (engineerPhone) {
          const cleanPhone = String(engineerPhone).replace(/\D/g, '').slice(-10);
          if (cleanPhone.length >= 10) inspectorQuery.push({ phone: { $regex: cleanPhone + '$' } });
        }
        if (engineerName) {
          const escapedName = engineerName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          inspectorQuery.push({ name: { $regex: new RegExp(`^${escapedName}$`, 'i') } });
          inspectorQuery.push({ userName: { $regex: new RegExp(`^${escapedName}$`, 'i') } });
          inspectorQuery.push({ name: { $regex: new RegExp(escapedName, 'i') } });
          inspectorQuery.push({ userName: { $regex: new RegExp(escapedName, 'i') } });
        }

        let matchedInspector = await Inspector.findOne({ $or: inspectorQuery });
        if (!matchedInspector && (engineerName || engineerEmail)) {
          const safeName = (engineerName || engineerEmail || 'Inspector').trim();
          const fallbackEmail = engineerEmail && engineerEmail.trim()
            ? engineerEmail.trim().toLowerCase()
            : `${safeName.toLowerCase().replace(/[^a-z0-9]/g, '.')}@propcheck.in`;
          const hashedPassword = await bcrypt.hash('123456', 10);
          const fallbackPhone = engineerPhone && !String(engineerPhone).trim().startsWith('0')
            ? String(engineerPhone).trim()
            : `9${String(Date.now()).slice(-9)}`;
          matchedInspector = await Inspector.create({
            name: safeName,
            userName: safeName,
            email: fallbackEmail,
            phone: fallbackPhone,
            password: hashedPassword,
            city: engineerCity || chosenCity || 'Hyderabad',
            status: 'Enable',
            role: 'Inspector',
          });
          console.log(`[Admin Portal] Auto-created missing Inspector '${safeName}' (${matchedInspector._id})`);
        }
        if (matchedInspector) {
          property.inspectorId = matchedInspector._id;
        }
      }

      property.bookingStatus = 'Assigned';
      await property.save();
      console.log(`[Admin Portal] Assigned engineer to Property #${property._id} (${property.bookingStatus})`);
      return NextResponse.json({
        status: true,
        message: 'Engineer assignment synced to Admin Portal',
        propertyId: property._id,
        bookingStatus: property.bookingStatus,
      });
    }

    // 2B. EVENT: VALIDATOR_ASSIGNED (City Lead allots a City Lead or another Engineer as Validator)
    if (event === 'VALIDATOR_ASSIGNED') {
      if (!property) {
        return NextResponse.json({ status: false, message: 'Property not found for validator assignment' }, { status: 404 });
      }
      const valName = (validatorName || validatorEmail || 'Validator').trim();
      const valEmail = validatorEmail && String(validatorEmail).trim()
        ? String(validatorEmail).trim().toLowerCase()
        : `${valName.toLowerCase().replace(/[^a-z0-9]/g, '.')}@propcheck.in`;

      const vQuery: any[] = [];
      if (validatorEmail) vQuery.push({ email: { $regex: new RegExp(`^${String(validatorEmail).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } });
      if (validatorName) {
        const esc = String(validatorName).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        vQuery.push({ name: { $regex: new RegExp(esc, 'i') } });
        vQuery.push({ userName: { $regex: new RegExp(esc, 'i') } });
      }

      let matchedValidator = vQuery.length
        ? (await Inspector.findOne({ $or: vQuery, role: 'Validator' })) || (await Inspector.findOne({ $or: vQuery }))
        : null;
      if (!matchedValidator) {
        const hashedPassword = await bcrypt.hash('123456', 10);
        const fallbackPhone = `9${String(Date.now()).slice(-9)}`;
        matchedValidator = await Inspector.create({
          name: valName,
          userName: valName,
          email: valEmail,
          phone: fallbackPhone,
          password: hashedPassword,
          city: validatorCity || chosenCity || 'Hyderabad',
          status: 'Enable',
          role: 'Inspector',
        });
      }

      if (property.inspectorId && String(property.inspectorId) === String(matchedValidator._id)) {
        return NextResponse.json(
          { status: false, message: 'The engineer who performed the inspection cannot be appointed as Validator for the same inspection.' },
          { status: 400 }
        );
      }

      property.validatorId = matchedValidator._id;
      await property.save();
      console.log(`[Admin Portal] Assigned validator '${valName}' to Property #${property._id}`);
      return NextResponse.json({
        status: true,
        message: 'Validator assignment synced to Admin Portal',
        propertyId: property._id,
        validatorId: matchedValidator._id,
      });
    }

    // 3. EVENT: POSTPONED -> On Hold
    if (event === 'POSTPONED') {
      property.bookingStatus = 'On Hold';
      property.validatorRemarks = postponeReason || remark || 'Put on hold by customer/operations';
      await property.save();
      console.log(`[Admin Portal] Property #${property._id} marked as On Hold`);
      return NextResponse.json({
        status: true,
        message: 'On Hold status synced to Admin Portal',
        propertyId: property._id,
        bookingStatus: property.bookingStatus,
      });
    }

    // 4. EVENT: CANCELLED
    if (event === 'CANCELLED') {
      property.bookingStatus = 'Cancelled';
      property.validatorRemarks = cancelReason || remark || 'Cancelled by customer/operations';
      await property.save();
      console.log(`[Admin Portal] Property #${property._id} marked as Cancelled`);
      return NextResponse.json({
        status: true,
        message: 'Cancellation synced to Admin Portal',
        propertyId: property._id,
        bookingStatus: property.bookingStatus,
      });
    }

    // 5. EVENT: INSPECTION_DONE
    if (event === 'INSPECTION_DONE') {
      property.bookingStatus = 'Inspection Done';
      if (reportUrl) property.reportUrl = reportUrl;
      await property.save();
      console.log(`[Admin Portal] Property #${property._id} marked as Inspection Done`);
      return NextResponse.json({
        status: true,
        message: 'Inspection completed status synced to Admin Portal',
        propertyId: property._id,
        bookingStatus: property.bookingStatus,
      });
    }

    // 6. EVENT: VALIDATION_DONE
    if (event === 'VALIDATION_DONE') {
      property.bookingStatus = 'Validated';
      property.isValidated = true;
      property.validatedAt = validatedAt ? new Date(validatedAt) : new Date();
      if (validatorRemarks) {
        property.validatorRemarks = validatorRemarks;
      }
      await property.save();
      console.log(`[Admin Portal] Property #${property._id} marked as Validated by ${validatorName || 'Validator'}`);
      return NextResponse.json({
        status: true,
        message: 'Property validation status updated in Admin Portal',
        propertyId: property._id,
        bookingStatus: property.bookingStatus,
      });
    }

    // 7. EVENT: REPORT_SENT
    if (event === 'REPORT_SENT') {
      property.isReportSent = true;
      property.reportSentAt = sentAt ? new Date(sentAt) : new Date();
      if (reportUrl) {
        property.reportUrl = reportUrl;
      }
      property.bookingStatus = 'Completed';
      await property.save();
      console.log(`[Admin Portal] Property #${property._id} marked as Report Sent`);
      return NextResponse.json({
        status: true,
        message: 'Property report sent status updated in Admin Portal',
        propertyId: property._id,
        bookingStatus: property.bookingStatus,
      });
    }

    return NextResponse.json({
      status: true,
      message: 'Webhook received, no status change required',
      propertyId: property._id,
    });
  } catch (error: any) {
    console.error('[Admin Portal Webhook Error]', error);
    return NextResponse.json({ status: false, message: error.message }, { status: 500 });
  }
}
