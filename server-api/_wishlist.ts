import type { VercelRequest, VercelResponse } from '@vercel/node';
import { db } from '../src/database.js';
import { wishlists } from '../src/db/schema.js';
import { eq, and } from 'drizzle-orm';
import { z } from 'zod';
import { requireAuth } from './_auth.js';

const wishlistAddSchema = z.object({
  productId: z.string().min(1),
});

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'private, no-store');
  const { method, query, body, headers } = req;

  let userId: string | undefined;
  const rawSessionId = headers['x-session-id'];
  const sessionId = typeof rawSessionId === 'string' ? rawSessionId.trim() : undefined;

  if (headers.authorization) {
    const auth = await requireAuth(req, res);
    if (!auth) return;
    userId = auth.role === 'customer' ? auth.sub : undefined;
  }

  if (!userId) {
    if (!sessionId) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!/^[A-Za-z0-9_-]{12,100}$/.test(sessionId)) {
      return res.status(400).json({ error: 'Invalid session identifier' });
    }
  }

  try {
    if (method === 'GET') {
      const conditions = [];
      if (userId) {
        conditions.push(eq(wishlists.userId, userId));
      } else {
        conditions.push(eq(wishlists.sessionId, sessionId!));
      }

      const results = await db.select().from(wishlists).where(and(...conditions));
      return res.status(200).json(results);
    }

    if (method === 'POST') {
      const parsed = wishlistAddSchema.safeParse(body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid wishlist data', details: parsed.error.flatten() });
      }

      const conditions = [];
      if (userId) {
        conditions.push(eq(wishlists.userId, userId));
      } else {
        conditions.push(eq(wishlists.sessionId, sessionId!));
      }
      conditions.push(eq(wishlists.productId, parsed.data.productId));

      const [existing] = await db.select().from(wishlists).where(and(...conditions)).limit(1);

      if (existing) {
        // Already in wishlist, remove it (toggle)
        await db.delete(wishlists).where(and(...conditions));
        return res.status(200).json({ success: true, inWishlist: false });
      } else {
        const [newItem] = await db.insert(wishlists).values({
          userId: userId || null,
          sessionId: sessionId || null,
          productId: parsed.data.productId,
        }).returning();
        return res.status(201).json({ success: true, inWishlist: true, item: newItem });
      }
    }

    if (method === 'DELETE') {
      const { productId } = query;
      if (!productId || typeof productId !== 'string') {
        return res.status(400).json({ error: 'Product ID is required' });
      }

      const conditions = [];
      if (userId) {
        conditions.push(eq(wishlists.userId, userId));
      } else {
        conditions.push(eq(wishlists.sessionId, sessionId!));
      }
      conditions.push(eq(wishlists.productId, productId));

      await db.delete(wishlists).where(and(...conditions));
      return res.status(200).json({ success: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (error) {
    console.error('Wishlist API error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}