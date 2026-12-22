import { NextRequest, NextResponse } from 'next/server';
import AWS from 'aws-sdk';
import { getInspectorFromRequest } from '@/lib/inspectorAuth';

function getR2Client() {
  const endpoint = process.env.R2_ENDPOINT;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  if (!endpoint || !accessKeyId || !secretAccessKey) {
    return null;
  }
  return new AWS.S3({
    endpoint,
    accessKeyId,
    secretAccessKey,
    region: 'auto',
    s3ForcePathStyle: true,
    signatureVersion: 'v4',
  });
}

function sanitizeSegment(val: string): string {
  return String(val || 'file').replace(/[^a-zA-Z0-9._-]/g, '_');
}

export async function POST(req: NextRequest) {
  try {
    const inspector = await getInspectorFromRequest(req);
    if (!inspector?.id) {
      return NextResponse.json({ statusCode: 401, status: false, message: 'Unauthorized' }, { status: 401 });
    }

    const s3 = getR2Client();
    const bucket = process.env.R2_BUCKET || 'propchk-uploads';
    const publicBase = (process.env.R2_PUBLIC_URL || '').replace(/\/+$/, '');

    if (!s3 || !publicBase) {
      return NextResponse.json(
        { statusCode: 500, status: false, message: 'Cloudflare R2 storage is not configured on server' },
        { status: 500 }
      );
    }

    const contentType = req.headers.get('content-type') || '';
    const items: Array<{ buffer: Buffer; fileName: string; mimeType: string }> = [];
    let inspectionNumber = 'general';

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      inspectionNumber = sanitizeSegment(String(formData.get('inspectionNumber') || 'general'));
      const files = formData.getAll('files');
      const single = formData.get('file');
      const allEntries = single ? [...files, single] : files;

      for (const entry of allEntries) {
        if (entry && typeof entry === 'object' && 'arrayBuffer' in entry) {
          const fileObj = entry as File;
          const ab = await fileObj.arrayBuffer();
          items.push({
            buffer: Buffer.from(ab),
            fileName: sanitizeSegment(fileObj.name || `img_${Date.now()}.jpg`),
            mimeType: fileObj.type || 'image/jpeg',
          });
        }
      }
    } else {
      const body = await req.json();
      inspectionNumber = sanitizeSegment(body?.inspectionNumber || 'general');
      const arr = Array.isArray(body?.images) ? body.images : [];
      for (const img of arr) {
        if (!img?.base64) continue;
        const raw = String(img.base64).replace(/^data:[^;]+;base64,/, '');
        items.push({
          buffer: Buffer.from(raw, 'base64'),
          fileName: sanitizeSegment(img.fileName || `img_${Date.now()}.jpg`),
          mimeType: img.mimeType || 'image/jpeg',
        });
      }
    }

    if (items.length === 0) {
      return NextResponse.json({ statusCode: 400, status: false, message: 'No image files provided' }, { status: 400 });
    }

    const uploadedUrls: string[] = [];
    for (const item of items) {
      const key = `inspections/${inspectionNumber}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}_${item.fileName}`;
      await s3
        .putObject({
          Bucket: bucket,
          Key: key,
          Body: item.buffer,
          ContentType: item.mimeType,
        })
        .promise();
      uploadedUrls.push(`${publicBase}/${key}`);
    }

    return NextResponse.json({
      statusCode: 200,
      status: true,
      success: true,
      message: `Uploaded ${uploadedUrls.length} image(s)`,
      location: uploadedUrls[0],
      locations: uploadedUrls,
      urls: uploadedUrls,
    });
  } catch (error: any) {
    console.error('[upload-batch]', error);
    return NextResponse.json(
      { statusCode: 500, status: false, message: error?.message || 'Image upload failed' },
      { status: 500 }
    );
  }
}
