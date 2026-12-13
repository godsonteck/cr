import type { AdminNotification, Order, Product } from '../../types';

export function getGeneratedAdminNotifications(
  products: Product[],
  orders: Order[],
  notifications: AdminNotification[] = [],
): AdminNotification[] {
  const result: AdminNotification[] = [];

  const low = products.filter(product => product.stockCount <= 5);
  if (low.length) {
    result.push({
      id: 'low-stock',
      type: 'inventory',
      title: `${low.length} products need attention`,
      message: `${low.filter(product => product.stockCount === 0).length} are out of stock and should be replenished.`,
      timestamp: new Date().toISOString(),
      read: false,
    });
  }

  const pending = orders.filter(order => order.status !== 'Delivered');
  if (pending.length) {
    result.push({
      id: 'pending-orders',
      type: 'order',
      title: `${pending.length} orders in progress`,
      message: 'Review fulfillment status and delivery handoffs.',
      timestamp: new Date().toISOString(),
      read: false,
    });
  }

  return [...notifications, ...result];
}
