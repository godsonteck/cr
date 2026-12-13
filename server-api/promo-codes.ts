import type { VercelRequest, VercelResponse } from '@vercel/node';
import { db } from '../src/database.js';
import { promoCodes } from '../src/db/schema.js';
import { and, desc, eq, gt, isNull, or } from 'drizzle-orm';
import { z } from 'zod';
import { requireAdmin } from './_auth.js';

const promoCreateSchema = z.object({
  id: z.string().optional(),
  code: z.string().min(1).max(50).toUpperCase(),
  discountType: z.enum(['percentage', 'fixed']),
  discountValue: z.number().positive(),
  minSpend: z.number().min(0).optional(),
  freeShipping: z.boolean().default(false),
  isActive: z.boolean().default(true),
  maxUsage: z.number().int().positive().optional(),
  description: z.string().optional(),
  expiryDate: z.string().datetime().optional().nullable(),
});

function validatePromoCode(code: string, subtotal: number, promos: any[]) {
  const cleanCode = code.trim().toUpperCase();
  const matched = promos.find(p => p.code.toUpperCase() === cleanCode);

  if (!matched) {
    return { valid: false, discountAmount: 0, freeShipping: false, message: 'Invalid promo code' };
  }

  if (!matched.isActive) {
    return { valid: false, discountAmount: 0, freeShipping: false, message: 'This promo code is currently disabled.' };
  }

  if (matched.expiryDate && new Date(matched.expiryDate) < new Date()) {
    return { valid: false, discountAmount: 0, freeShipping: false, message: 'This promo code has expired.' };
  }

  if (matched.maxUsage && matched.usageCount >= matched.maxUsage) {
    return { valid: false, discountAmount: 0, freeShipping: false, message: 'This promo code has reached its usage limit.' };
  }

  if (matched.minSpend && subtotal < matched.minSpend) {
    return {
      valid: false,
      discountAmount: 0,
      freeShipping: false,
      message: `Requires minimum order of GHS ${matched.minSpend.toFixed(2)}`,
    };
  }

  let discountAmount = 0;
  if (matched.discountType === 'percentage') {
    discountAmount = (subtotal * matched.discountValue) / 100;
  } else {
    discountAmount = matched.discountValue;
  }

  const { usageCount: _usageCount, maxUsage: _maxUsage, ...publicPromo } = matched;
  return {
    valid: true,
    discountAmount,
    freeShipping: !!matched.freeShipping,
    message: `${matched.code} applied! ${matched.description || ''}`,
    promo: publicPromo,
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const { method, query, body } = req;

  try {
    if (method === 'GET') {
      const { code, active, validate, subtotal } = query;
      
      if (code && typeof code === 'string') {
        const cleanCode = code.trim().toUpperCase();
        const isAdminReq = Boolean(req.headers.authorization);
        let isManager = false;
        if (isAdminReq) {
          const adminAuth = await requireAdmin(req, res, ['Super Admin', 'Store Manager']);
          if (!adminAuth) return;
          isManager = true;
        }

        const [promo] = await db.select().from(promoCodes).where(eq(promoCodes.code, cleanCode)).limit(1);
        if (!promo) {
          return res.status(404).json({ error: 'Promo code not found' });
        }

        if (validate === 'true' && subtotal) {
          const parsedSubtotal = parseFloat(subtotal as string);
          if (!Number.isFinite(parsedSubtotal) || parsedSubtotal < 0) {
            return res.status(400).json({ error: 'Invalid subtotal' });
          }
          const result = validatePromoCode(cleanCode, parsedSubtotal, [promo]);
          return res.status(200).json(result);
        }

        if (!isManager) {
          return res.status(403).json({ error: 'Admin authorization is required to inspect promo details' });
        }
        res.setHeader('Cache-Control', 'private, no-store');
        return res.status(200).json(promo);
      }

      // Admin: full listing with usage counts and all fields
      if (req.headers.authorization) {
        const adminAuth = await requireAdmin(req, res);
        if (!adminAuth) return;
        if (['Super Admin', 'Store Manager'].includes(adminAuth.adminRole || '')) {
          res.setHeader('Cache-Control', 'private, no-store');
          const conditions = [];
          if (active !== undefined) {
            conditions.push(eq(promoCodes.isActive, active === 'true'));
          }
          const results = conditions.length > 0
            ? await db.select().from(promoCodes).where(conditions[0]).orderBy(desc(promoCodes.createdAt))
            : await db.select().from(promoCodes).orderBy(desc(promoCodes.createdAt));
          return res.status(200).json(results);
        }
      }

      // Public: only active, non-expired codes — no usage counts exposed
      const now = new Date();
      const publicResults = await db
        .select({
          id: promoCodes.id,
          code: promoCodes.code,
          discountType: promoCodes.discountType,
          discountValue: promoCodes.discountValue,
          minSpend: promoCodes.minSpend,
          freeShipping: promoCodes.freeShipping,
          isActive: promoCodes.isActive,
          description: promoCodes.description,
          expiryDate: promoCodes.expiryDate,
        })
        .from(promoCodes)
        .where(and(
          eq(promoCodes.isActive, true),
          or(isNull(promoCodes.expiryDate), gt(promoCodes.expiryDate, now)),
        ))
        .orderBy(desc(promoCodes.createdAt));
      return res.status(200).json(publicResults);
    }

    if (method === 'POST') {
      const auth = await requireAdmin(req, res, ['Super Admin', 'Store Manager']);
      if (!auth) return;

      const parsed = promoCreateSchema.safeParse(body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid promo code data', details: parsed.error.flatten() });
      }

      const [newPromo] = await db.insert(promoCodes).values({
        ...parsed.data,
        id: parsed.data.id || `promo-${Date.now()}`,
        discountValue: parsed.data.discountValue.toString(),
        minSpend: parsed.data.minSpend?.toString(),
        expiryDate: parsed.data.expiryDate ? new Date(parsed.data.expiryDate) : null,
      }).returning();

      return res.status(201).json(newPromo);
    }

    if (method === 'PATCH') {
      const auth = await requireAdmin(req, res, ['Super Admin', 'Store Manager']);
      if (!auth) return;

      const { id } = query;
      if (!id || typeof id !== 'string') {
        return res.status(400).json({ error: 'Promo code ID is required' });
      }

      const parsed = z.object({
        isActive: z.boolean().optional(),
        discountType: z.enum(['percentage', 'fixed']).optional(),
        discountValue: z.number().positive().optional(),
        minSpend: z.number().min(0).optional(),
        expiryDate: z.string().datetime().optional().nullable(),
        code: z.string().min(1).max(50).optional(),
      }).safeParse(body);

      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid promo update', details: parsed.error.flatten() });
      }

      const updateData = {
        ...parsed.data,
        discountValue: parsed.data.discountValue !== undefined ? parsed.data.discountValue.toString() : undefined,
        minSpend: parsed.data.minSpend !== undefined ? parsed.data.minSpend.toString() : undefined,
        expiryDate: parsed.data.expiryDate !== undefined ? (parsed.data.expiryDate ? new Date(parsed.data.expiryDate) : null) : undefined,
        updatedAt: new Date(),
      };

      const [updated] = await db.update(promoCodes).set(updateData).where(eq(promoCodes.id, id)).returning();
      if (!updated) {
        return res.status(404).json({ error: 'Promo code not found' });
      }
      return res.status(200).json(updated);
    }

    if (method === 'DELETE') {
      const auth = await requireAdmin(req, res, ['Super Admin', 'Store Manager']);
      if (!auth) return;

      const { id } = query;
      if (!id || typeof id !== 'string') {
        return res.status(400).json({ error: 'Promo code ID is required' });
      }

      const [deleted] = await db.delete(promoCodes).where(eq(promoCodes.id, id)).returning({ id: promoCodes.id });
      if (!deleted) {
        return res.status(404).json({ error: 'Promo code not found' });
      }
      return res.status(200).json({ success: true, id: deleted.id });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (error) {
    console.error('Promo Codes API error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}