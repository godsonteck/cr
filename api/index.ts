import type { VercelRequest, VercelResponse } from '@vercel/node';
import auth from '../server-api/auth.js';
import cart from '../server-api/cart.js';
import catalog from '../server-api/catalog.js';
import emails from '../server-api/emails.js';
import flashDeals from '../server-api/flash-deals.js';
import productAi from '../server-api/product-ai.js';
import notifications from '../server-api/notifications.js';
import orders from '../server-api/orders.js';
import paystackWebhook from '../server-api/paystack-webhook.js';
import posShifts from '../POS/server-api/pos-shifts.js';
import products from '../server-api/products.js';
import promoCodes from '../server-api/promo-codes.js';
import r2Sign from '../server-api/r2-sign.js';
import reviews from '../server-api/reviews.js';
import settings from '../server-api/settings.js';
import users from '../server-api/users.js';

type Handler = (req: VercelRequest, res: VercelResponse) => unknown;
const handlers: Record<string, Handler> = { auth, cart, catalog, emails, 'flash-deals': flashDeals, 'product-ai': productAi, notifications, orders, 'paystack-webhook': paystackWebhook, 'pos-shifts': posShifts, products, 'promo-codes': promoCodes, 'r2-sign': r2Sign, reviews, settings, users };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const rawRoute = req.query.route;
  const route = Array.isArray(rawRoute) ? rawRoute.join('/') : rawRoute;
  const [resource, id] = typeof route === 'string' ? route.split('/') : [];
  if (resource === 'brands') {
    req.query.resource = 'brands';
    return catalog(req, res);
  }
  if (resource === 'categories') {
    req.query.resource = 'categories';
    return catalog(req, res);
  }
  if (resource === 'admin-accounts') {
    req.query.resource = 'admin-accounts';
    if (id) req.query.id = id;
    return settings(req, res);
  }
  if (resource === 'wishlist') {
    req.query.resource = 'wishlist';
    return cart(req, res);
  }
  if (resource === 'sitemap') {
    req.query.sitemap = '1';
    return products(req, res);
  }
  if (resource === 'orders' && id) req.query.id = id;
  if (resource === 'products' && id) req.query.id = id;
  const target = handlers[resource || ''];
  if (!target) return res.status(404).json({ error: 'API route not found' });
  return target(req, res);
}
