import { NextRequest } from 'next/server';
import mongoose from 'mongoose';
import { verifyToken } from '@/lib/auth';
import Inspector from '@/lib/models/Inspector';

export async function getInspectorFromRequest(req: NextRequest) {
  const token =
    req.headers.get('x-access-token') ||
    req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return null;
  return await verifyToken(token);
}

/**
 * Resolves all Inspector ObjectIds sharing the same email as the logged-in user
 * (handles engineers who have both Inspector and Validator records with one email).
 */
export async function getAllInspectorObjectIds(inspector: any): Promise<mongoose.Types.ObjectId[]> {
  const primaryOid = new mongoose.Types.ObjectId(String(inspector.id));
  if (!inspector?.email) return [primaryOid];
  try {
    const escaped = String(inspector.email).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const docs: any[] = await Inspector.find({
      email: { $regex: new RegExp(`^${escaped}$`, 'i') },
      status: { $ne: 'Delete' },
    })
      .select('_id')
      .lean();
    const ids = docs.map((d) => new mongoose.Types.ObjectId(String(d._id)));
    if (!ids.some((id) => String(id) === String(primaryOid))) {
      ids.push(primaryOid);
    }
    return ids;
  } catch {
    return [primaryOid];
  }
}
