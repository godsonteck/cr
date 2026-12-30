import type { VercelRequest, VercelResponse } from '@vercel/node';
import { db } from '../src/database.js';
import { reviews, products, orders, reviewHelpfulVotes } from '../src/db/schema.js';
import { eq, desc, and, sql, avg, count } from 'drizzle-orm';
import { z } from 'zod';
import { requireAdmin, requireAuth } from './_auth.js';
import { enforceRateLimits, getClientIp, standardLimitSpecs } from './_ratelimit.js';

const safeReviewImageSchema = z.string().trim().max(2_800_000).refine(
  value => /^https:\/\/[^\s<>"]+$/i.test(value) || /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value),
  'Review image must be an HTTPS image URL or JPG/PNG/WEBP/GIF upload',
);

const reviewCreateSchema = z.object({
  productId: z.string().min(1),
  rating: z.number().int().min(1).max(5),
  title: z.string().max(200).optional(),
  comment: z.string().min(1).max(5000),
  skinType: z.string().max(50).optional(),
  images: z.array(safeReviewImageSchema).max(5).optional().default([]),
});

function stripReviewUserId<T extends { userId?: string | null }>(review: T): Omit<T, 'userId'> {
  const { userId: _omit, ...safeReview } = review;
  return safeReview;
}

const reviewUpdateSchema = z.object({
  isApproved: z.boolean().optional(),
  adminReply: z.string().optional(),
  // Accepts boolean or client's projected count; server always increments atomically by 1
  helpfulCount: z.literal(true).optional(),
}).partial();

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const { method, query, body } = req;

  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    if (method === 'GET') {
      const { productId, id, approved, me } = query;

      if (me === 'true') {
        const auth = await requireAuth(req, res);
        if (!auth) return;
        const results = await db
          .select()
          .from(reviews)
          .where(eq(reviews.userId, auth.sub))
          .orderBy(desc(reviews.createdAt));
        return res.status(200).json({ reviews: results });
      }

      if (id && typeof id === 'string') {
        const isAdminReq = Boolean(req.headers.authorization);
        let isModerator = false;
        if (isAdminReq) {
          const auth = await requireAdmin(req, res, ['Super Admin', 'Store Manager']);
          if (!auth) return;
          isModerator = true;
        }
        const [review] = await db.select().from(reviews).where(eq(reviews.id, id)).limit(1);
        if (!review || (!isModerator && !review.isApproved)) {
          return res.status(404).json({ error: 'Review not found' });
        }
        return res.status(200).json(isModerator ? review : stripReviewUserId(review));
      }

      if (productId && typeof productId === 'string') {
        let isModerator = false;
        if (approved !== undefined && approved !== 'true') {
          const auth = await requireAdmin(req, res, ['Super Admin', 'Store Manager']);
          if (!auth) return;
          isModerator = true;
        }
        if (!isModerator && (approved === undefined || approved === 'true')) {
          res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
          res.removeHeader('Pragma');
          res.removeHeader('Expires');
        }
        const conditions = [eq(reviews.productId, productId)];
        if (approved !== undefined) {
          conditions.push(eq(reviews.isApproved, approved === 'true'));
        } else {
          conditions.push(eq(reviews.isApproved, true));
        }

        const results = await db
          .select()
          .from(reviews)
          .where(and(...conditions))
          .orderBy(desc(reviews.createdAt));

        const statsResult = await db
          .select({
            avgRating: avg(reviews.rating),
            totalReviews: count(),
          })
          .from(reviews)
          .where(and(eq(reviews.productId, productId), eq(reviews.isApproved, true)));

        const stats = statsResult[0];
        const totalReviews = Number(stats?.totalReviews ?? 0);
        const avgRating = totalReviews > 0 && stats?.avgRating ? Number(parseFloat(stats.avgRating).toFixed(1)) : 0;
        
        const distribution = results.reduce<Record<number, number>>((counts, review) => {
          counts[review.rating] = (counts[review.rating] || 0) + 1;
          return counts;
        }, { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 });

        return res.status(200).json({
          reviews: isModerator ? results : results.map(stripReviewUserId),
          stats: {
            averageRating: avgRating,
            totalReviews,
            distribution,
          },
        });
      }

      if (query.public === 'true') {
        res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
        res.removeHeader('Pragma');
        res.removeHeader('Expires');
        const results = await db
          .select({
            id: reviews.id,
            productId: reviews.productId,
            rating: reviews.rating,
            title: reviews.title,
            comment: reviews.comment,
            skinType: reviews.skinType,
            images: reviews.images,
            authorName: reviews.authorName,
            verifiedPurchase: reviews.verifiedPurchase,
            helpfulCount: reviews.helpfulCount,
            adminReply: reviews.adminReply,
            date: reviews.createdAt,
            productName: products.name,
            productImage: products.image,
            productBrand: products.brand,
          })
          .from(reviews)
          .leftJoin(products, eq(reviews.productId, products.id))
          .where(eq(reviews.isApproved, true))
          .orderBy(desc(reviews.createdAt));

        const totalReviews = results.length;
        const averageRating = totalReviews > 0
          ? Number((results.reduce((sum, review) => sum + review.rating, 0) / totalReviews).toFixed(1))
          : 0;

        return res.status(200).json({ reviews: results, stats: { averageRating, totalReviews } });
      }

      if (query.admin === 'true') {
        const auth = await requireAdmin(req, res, ['Super Admin', 'Store Manager']);
        if (!auth) return;
        const results = await db.select().from(reviews).orderBy(desc(reviews.createdAt));
        return res.status(200).json({ reviews: results });
      }

      return res.status(400).json({ error: 'Product ID is required' });
    }

    if (method === 'POST') {
      const auth = await requireAuth(req, res);
      if (!auth) return;

      const parsed = reviewCreateSchema.safeParse(body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid review data', details: parsed.error.flatten() });
      }

      // 2 reviews per product and 5 per account per hour regardless of IP,
      // plus per-IP and endpoint-wide caps to stop rating manipulation.
      const reviewDecision = await enforceRateLimits(standardLimitSpecs({
        action: 'review-create',
        ip: getClientIp(req.headers),
        ipMax: 10,
        windowMs: 60 * 60 * 1000,
        globalMax: 100,
        targets: [
          { name: 'account', target: auth.sub, max: 5 },
          { name: 'account-product', target: `${auth.sub}:${parsed.data.productId}`, max: 2 },
        ],
      }));
      if (!reviewDecision.allowed) {
        res.setHeader('Retry-After', String(reviewDecision.retryAfterSeconds));
        return res.status(429).json({ error: 'Too many review submissions. Please try again later.' });
      }

      const [product] = await db.select({ id: products.id }).from(products).where(eq(products.id, parsed.data.productId)).limit(1);
      if (!product) return res.status(404).json({ error: 'Product not found' });

      const isCustomer = auth.role === 'customer';
      const authorName = (isCustomer ? auth.name : (auth.adminName || auth.name)) || auth.email.split('@')[0] || 'CR Customer';
      const userId = isCustomer ? auth.sub : null;
      const [purchase] = isCustomer
        ? await db
            .select({ id: orders.id })
            .from(orders)
            .where(and(
              eq(orders.userId, auth.sub),
              eq(orders.paymentStatus, 'paid'),
              eq(orders.status, 'Delivered'),
              sql`exists (
                select 1
                from jsonb_array_elements(${orders.items}) as order_item(item)
                where order_item.item -> 'product' ->> 'id' = ${parsed.data.productId}
              )`,
            ))
            .limit(1)
        : [];

      const [newReview] = await db.insert(reviews).values({
        productId: parsed.data.productId,
        rating: parsed.data.rating,
        title: parsed.data.title || null,
        comment: parsed.data.comment,
        skinType: parsed.data.skinType || null,
        images: parsed.data.images || [],
        userId,
        authorName,
        verifiedPurchase: Boolean(purchase),
        isApproved: true,
      }).returning();

      const stats = await db
        .select({
          avgRating: avg(reviews.rating),
          cnt: count(),
        })
        .from(reviews)
        .where(and(eq(reviews.productId, parsed.data.productId), eq(reviews.isApproved, true)));

      const totalReviews = Number(stats[0]?.cnt ?? 0);
      const avgRating = totalReviews > 0 && stats[0]?.avgRating ? Number(parseFloat(stats[0].avgRating).toFixed(1)) : 0;

      await db
        .update(products)
        .set({
          rating: avgRating > 0 ? avgRating.toFixed(1) : '0.0',
          reviewCount: totalReviews,
          updatedAt: new Date(),
        })
        .where(eq(products.id, parsed.data.productId));

      return res.status(201).json({
        ...newReview,
        productRating: avgRating,
        productReviewCount: totalReviews,
      });
    }

    if (method === 'PATCH') {
      const { id } = query;
      if (!id || typeof id !== 'string') {
        return res.status(400).json({ error: 'Review ID is required' });
      }

      const parsed = reviewUpdateSchema.safeParse(body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid review data', details: parsed.error.flatten() });
      }

      if (parsed.data.helpfulCount !== undefined) {
        if (parsed.data.adminReply !== undefined || parsed.data.isApproved !== undefined) {
          return res.status(400).json({ error: 'Helpful votes cannot be combined with administrative updates' });
        }

        const auth = await requireAuth(req, res);
        if (!auth) return;
        if (auth.role !== 'customer') {
          return res.status(403).json({ error: 'Customer access required' });
        }

        const result = await db.transaction(async (tx) => {
          const [review] = await tx
            .select({ id: reviews.id })
            .from(reviews)
            .where(eq(reviews.id, id))
            .for('update')
            .limit(1);
          if (!review) return { status: 'not-found' as const };

          const [vote] = await tx
            .insert(reviewHelpfulVotes)
            .values({ reviewId: id, userId: auth.sub })
            .onConflictDoNothing()
            .returning({ reviewId: reviewHelpfulVotes.reviewId });
          if (!vote) return { status: 'already-voted' as const };

          const [updated] = await tx
            .update(reviews)
            .set({ helpfulCount: sql`${reviews.helpfulCount} + 1`, updatedAt: new Date() })
            .where(eq(reviews.id, id))
            .returning();
          return { status: 'updated' as const, review: updated };
        });

        if (result.status === 'not-found') return res.status(404).json({ error: 'Review not found' });
        if (result.status === 'already-voted') return res.status(409).json({ error: 'You have already marked this review as helpful' });
        return res.status(200).json(result.review);
      }

      // All non-helpful-vote review updates require admin authorization
      const auth = await requireAdmin(req, res, ['Super Admin', 'Store Manager']);
      if (!auth) return;
      if (parsed.data.adminReply === undefined && parsed.data.isApproved === undefined) {
        return res.status(400).json({ error: 'At least one review field is required' });
      }

      const updateValues: Partial<typeof reviews.$inferInsert> = { updatedAt: new Date() };
      if (parsed.data.adminReply !== undefined) updateValues.adminReply = parsed.data.adminReply;
      if (parsed.data.isApproved !== undefined) updateValues.isApproved = parsed.data.isApproved;

      const [updated] = await db
        .update(reviews)
        .set(updateValues)
        .where(eq(reviews.id, id))
        .returning();

      if (!updated) {
        return res.status(404).json({ error: 'Review not found' });
      }

      if (parsed.data.isApproved !== undefined) {
        const stats = await db
          .select({
            avgRating: avg(reviews.rating),
            cnt: count(),
          })
          .from(reviews)
          .where(and(eq(reviews.productId, updated.productId), eq(reviews.isApproved, true)));

        const totalReviews = Number(stats[0]?.cnt ?? 0);
        const avgRating = totalReviews > 0 && stats[0]?.avgRating ? Number(parseFloat(stats[0].avgRating).toFixed(1)) : 0;

        await db
          .update(products)
          .set({
            rating: avgRating > 0 ? avgRating.toFixed(1) : '0.0',
            reviewCount: totalReviews,
            updatedAt: new Date(),
          })
          .where(eq(products.id, updated.productId));
      }

      return res.status(200).json(updated);
    }

    if (method === 'DELETE') {
      const auth = await requireAdmin(req, res, ['Super Admin', 'Store Manager']);
      if (!auth) return;

      const { id } = query;
      if (!id || typeof id !== 'string') {
        return res.status(400).json({ error: 'Review ID is required' });
      }

      const [deleted] = await db.delete(reviews).where(eq(reviews.id, id)).returning({ id: reviews.id, productId: reviews.productId });
      if (!deleted) {
        return res.status(404).json({ error: 'Review not found' });
      }

      const stats = await db
        .select({
          avgRating: avg(reviews.rating),
          cnt: count(),
        })
        .from(reviews)
        .where(and(eq(reviews.productId, deleted.productId), eq(reviews.isApproved, true)));

      const totalReviews = Number(stats[0]?.cnt ?? 0);
      const avgRating = totalReviews > 0 && stats[0]?.avgRating ? Number(parseFloat(stats[0].avgRating).toFixed(1)) : 0;

      await db
        .update(products)
        .set({
          rating: avgRating > 0 ? avgRating.toFixed(1) : '0.0',
          reviewCount: totalReviews,
          updatedAt: new Date(),
        })
        .where(eq(products.id, deleted.productId));

      return res.status(200).json({ success: true, id: deleted.id });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (error) {
    console.error('Reviews API error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}