export type DepartmentType = 'beauty' | 'groceries';

export type CategoryType = 
  | 'all' 
  // Beauty Categories
  | 'skincare' 
  | 'makeup'
  | 'fragrances' 
  | 'body-care' 
  | 'beauty-tools'
  // Grocery Categories
  | 'rice-grains'
  | 'cooking-oils'
  | 'seasoning-spices'
  | 'beverages'
  | 'snacks-sweets'
  | 'household-care'
  | 'daily-essentials'
  // Special Curations
  | 'new-arrivals'
  | 'best-sellers'
  | 'offers';

export interface CategoryConfig {
  id: CategoryType;
  slug: string;
  name: string;
  department: DepartmentType;
  image: string;
  description: string;
  isActive: boolean;
}

export interface DepartmentConfig {
  id: DepartmentType;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  image: string;
}

export interface PromoCode {
  id: string;
  code: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number; // e.g. 10 for 10%, or 30 for GHS 30
  minSpend?: number;
  freeShipping?: boolean;
  isActive: boolean;
  usageCount: number;
  description: string;
  expiryDate?: string;
}

export interface FlashDeal {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  badgeText: string; // e.g. "⚡ MEGA FLASH DEAL"
  discountPercentage: number; // e.g. 70 for "UP TO 70% OFF"
  hoursRemaining: number;
  minutesRemaining: number;
  secondsRemaining: number;
  isActive: boolean;
  createdAt: string;
  expiresAt: string;
  backgroundGradient: string; // e.g. "from-[var(--accent)] via-[var(--violet)] to-[var(--olive)]"
  productIds?: string[];
}

export interface HomepageSectionVisibility {
  flashDeal: boolean;
  hero: boolean;
  categories: boolean;
  hotDeals: boolean;
  bestSellers: boolean;
  newArrivals: boolean;
  beauty: boolean;
  groceryFeed: boolean;
  recommendedForYou: boolean;
}

export interface StorefrontPageVisibility {
  home: boolean;
  beauty: boolean;
  groceries: boolean;
  shop: boolean;
  products: boolean;
  search: boolean;
  account: boolean;
  checkout: boolean;
  about: boolean;
  support: boolean;
  contact: boolean;
  offers: boolean;
  routineBuilder?: boolean;
  choice?: boolean;
}

export interface StoreSettings {
  storeName: string;
  storeTagline: string;
  heroHeadline: string;
  heroSubtitle: string;
  heroImage?: string;
  heroBadge: string;
  heroButtonText: string;
  heroSecondaryButtonText?: string;
  homepageFlashDealLabel?: string;
  homepageHotDealsTitle?: string;
  homepageNewArrivalsTitle?: string;
  homepageBeautyTitle?: string;
  homepageGroceryTitle?: string;
  navAllCategoriesLabel?: string;
  navOffersLabel?: string;
  navShopLabel?: string;
  navBeautyLabel?: string;
  navGroceriesLabel?: string;
  navAboutLabel?: string;
  announcementText: string;
  announcementVisible: boolean;
  announcementBg: string;
  homepageSections: HomepageSectionVisibility;
  pageVisibility: StorefrontPageVisibility;
  freeDeliveryThreshold: number; // in GHS
  currency: string;
  standardShippingFee: number;
  expressShippingFee: number;
  intercityShippingFee: number;
  storePhone: string;
  storeEmail: string;
  storeAddress: string;
  googleMapsUrl?: string;
  storeHours: string;
  whatsappNumber: string;
  supportPhone?: string;
  supportEmail?: string;
  maintenanceMode: boolean;
  bannerAlert: string | null;
  storeLogo?: string;
  productDeliveryMessage?: string;
  productProtectionMessage?: string;
  productReturnsMessage?: string;
  productShippingMessage?: string;
  productDealLabel?: string;
  productSaleHeading?: string;
  productWholesaleMessage?: string;
  productPricingNote?: string;
  productVoucherMessage?: string;
  deliveryZones?: Array<{ name: string; keywords: string[]; fee: number }>;
  deliveryPrices?: Array<{ region: string; town: string; fee: number }>;
}

export interface StoreSettingsRow {
  key: string;
  value: any;
}

export interface AdminSession {
  isLoggedIn: boolean;
  adminId?: string;
  adminName: string;
  adminRole: 'Super Admin' | 'Store Manager' | 'Inventory Dispatcher' | 'Cashier';
  email: string;
  phone?: string;
  avatar?: string;
}

export interface ProductReview {
  id: string;
  productId: string;
  authorName: string;
  rating: number;
  date: string;
  title: string;
  comment: string;
  verifiedPurchase: boolean;
  skinType?: string;
  images?: string[];
  helpfulCount: number;
  isApproved?: boolean;
  adminReply?: string;
}

export type RoutineStep = 'cleanse' | 'treat' | 'hydrate' | 'protect';

export interface ProductVariant {
  id: string;
  name: string; // e.g. "30ml", "100ml", "5kg", "10kg"
  options?: Record<string, string>;
  price: number;
  wholesalePrice?: number;
  originalPrice?: number;
  image?: string;
  inStock: boolean;
  stockCount?: number;
  /** Admin-authored rich description for this exact variation. Never shown in POS. */
  description?: string;
  barcode?: string;
  /** Supplier or manufacturer identifier accepted by the POS scanner. */
  serialNumber?: string;
}

export interface ProductOption {
  name: string;
  values: string[];
}

export interface Product {
  id: string;
  createdAt?: string;
  /** Storefront-only fields for a variation shown as its own catalogue card. */
  listingParentId?: string;
  listingVariantId?: string;
  name: string;
  brand: string;
  department: DepartmentType;
  category: CategoryType;
  categoryLabel: string;
  price: number; // in GHS (retail price)
  wholesalePrice?: number; // optional wholesale price in GHS
  deliveryPrice?: number;
  originalPrice?: number;
  discountBadge?: string; // e.g. "-10%"
  unit: string; // e.g. "30ml Dropper Bottle", "5kg Bag", "400ml Bottle"
  barcode?: string;
  /** Supplier or manufacturer identifier accepted by the POS scanner. */
  serialNumber?: string;
  seoTitle?: string;
  seoDescription?: string;
  seoSlug?: string;
  image: string;
  images: string[];
  description: string;
  highlights: string[];
  badge?: 'Bestseller' | 'New In' | 'CR Exclusive' | 'Sale' | '100% Authentic' | 'Popular';
  inStock: boolean;
  /** Admin-only publication control. Unpublished products never appear in the customer storefront. */
  isPublished?: boolean;
  stockCount: number;
  options?: ProductOption[];
  rating: number;
  reviewCount: number;
  origin?: string;
  // Beauty Specific Metadata
  routineStep?: RoutineStep;
  skinType?: string[]; // e.g. ["All Skin Types", "Oily", "Combination"]
  skinConcern?: string[]; // e.g. ["Acne", "Hyperpigmentation", "Dullness"]
  // Grocery Specific Metadata
  packSize?: string; // e.g. "5kg", "1 Litre", "Pack of 6"
  storageInfo?: string;
  shelfLife?: string;
  variants?: ProductVariant[];
  details?: {
    howToUse?: string;
    ingredients?: string;
    benefits?: string;
    nutritionalInfo?: string;
  };
}

export interface CartItem {
  product: Product;
  quantity: number;
  selectedOption?: string;
  selectedVariant?: ProductVariant;
}

export interface RiderTrackingInfo {
  riderName?: string;
  riderPhone?: string;
  riderLocation?: string;
  estimatedArrival?: string;
  stageIndex?: number;
}

export type DeliveryMethod = 'accra-express' | 'standard-delivery' | 'intercity' | 'store-pickup';

export type PaymentMethod = 'momo-mtn' | 'momo-telecel' | 'momo-at' | 'cash-on-delivery' | 'card' | 'apple-pay' | 'paystack';

export interface ShippingAddress {
  id?: string;
  fullName: string;
  phone: string;
  altPhone?: string;
  email?: string;
  addressLine1?: string;
  city: string;
  region?: string;
  area: string;
  landmarkOrGps?: string;
  deliveryNotes?: string;
  isDefault?: boolean;
  tag?: 'Home' | 'Work' | 'Other';
}

export type OrderStatus = 'Confirmed' | 'Processing' | 'Packing Order' | 'Out for Delivery' | 'Delivered' | 'Refunded' | 'Cancelled';

export interface Order {
  id: string;
  userId?: string | null;
  orderNumber: string;
  createdAt: string;
  items: CartItem[];
  subtotal: number;
  shippingFee: number;
  discount: number;
  total: number;
  paymentMethod: PaymentMethod;
  paymentStatus: 'paid' | 'pending' | 'failed';
  orderSource?: 'website' | 'whatsapp' | 'pos';
  deliveryMethod: DeliveryMethod;
  shippingAddress: ShippingAddress;
  status: OrderStatus;
  estimatedDeliveryTime?: string;
  appliedPromoCode?: string;
  paymentReference?: string;
  paymentSenderPhone?: string;
  riderInfo?: RiderTrackingInfo;
  customerReceivedAt?: string | null;
  adminNotes?: Array<{
    note: string;
    status: OrderStatus;
    createdAt: string;
    adminName?: string;
  }>;
}

export interface SkinProfile {
  skinType?: 'Dry' | 'Oily' | 'Combination' | 'Sensitive' | 'Normal';
  concerns?: string[];
  preferredRoutine?: string[];
}

export interface PreferredPayment {
  method?: 'momo-mtn' | 'momo-telecel' | 'momo-at' | 'card' | 'cash-on-delivery';
  phone?: string;
  accountName?: string;
}

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  profileImage?: string;
  role?: 'customer' | 'super_admin' | 'admin' | 'manager';
  savedAddresses: ShippingAddress[];
  orders: Order[];
  savedItemIds: string[];
  loyaltyPoints?: number;
  isWholesale?: boolean;
  skinProfile?: SkinProfile;
  preferredPayment?: PreferredPayment;
  isActive?: boolean;
  hasPassword?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminAccount {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: 'super_admin' | 'admin' | 'manager' | 'cashier';
  avatar?: string;
  profileImage?: string;
}

export interface InventoryMovement {
  id: string;
  productId: string;
  productName: string;
  productImage: string;
  previousQuantity: number;
  adjustment: number;
  newQuantity: number;
  reason: 'Stock received' | 'Sale' | 'Damaged' | 'Expired' | 'Manual adjustment' | 'Returned' | 'Correction';
  actor: string;
  timestamp: string;
  notes?: string;
}

export interface Customer {
  id: string;
  fullName: string;
  profileImage?: string;
  email: string;
  phone: string;
  ordersCount: number;
  totalSpent: number;
  lastOrderDate?: string;
  segment: 'High Value' | 'Returning' | 'New' | 'Inactive';
  status: 'Active' | 'Blocked';
  isWholesale?: boolean;
  addresses: ShippingAddress[];
  notes?: string;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actor: string;
  action: string;
  entity: string;
  entityId?: string;
  timestamp: string;
  details: string;
}

export interface AdminNotification {
  id: string;
  type: 'order' | 'inventory' | 'customer' | 'system';
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  actionUrl?: string;
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: 'Super Admin' | 'Store Manager' | 'Catalog Manager' | 'Order Manager' | 'Marketing Manager' | 'Inventory Dispatcher';
  isActive: boolean;
  lastLoginAt?: string;
  createdAt: string;
}

export type EmailAudienceId = 'all' | 'customers' | 'buyers' | 'guests' | 'wholesale';
export type EmailRecurrence = 'none' | 'weekly' | 'monthly';
export type ScheduleOperation = 'pause' | 'resume' | 'cancel';

export interface EmailAudienceCounts extends Record<EmailAudienceId, number> {
  suppressed: number;
}

export interface EmailStatus {
  provider: 'resend';
  configured: boolean;
  from: string;
  replyTo: string;
  storeEmail: string;
  siteUrl: string;
  adminEmail: string;
  migrationRequired: boolean;
  audiences: EmailAudienceCounts;
  stats: {
    sent30d: number;
    failed30d: number;
    campaigns: number;
    scheduled: number;
    monthlyLimit: number;
    monthlyUsed: number;
    monthlyRemaining: number;
  };
}

export interface EmailCampaignSummary {
  id: string;
  subject: string;
  previewText: string | null;
  ctaLabel: string | null;
  ctaUrl: string | null;
  audience: EmailAudienceId;
  status: string;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  recurrence: EmailRecurrence;
  scheduledAt: string | null;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastRunStatus: string | null;
  lastError: string | null;
  includeStoreCopy: boolean;
  createdBy: string | null;
  createdAt: string | null;
  completedAt: string | null;
}

export interface EmailLogEntry {
  id: string;
  campaignId: string | null;
  userId: string | null;
  orderId: string | null;
  recipient: string;
  recipientName: string | null;
  subject: string;
  kind: string;
  status: string;
  resendId: string | null;
  error: string | null;
  createdBy: string | null;
  createdAt: string | null;
}

export interface EmailHistoryResponse {
  migrationRequired: boolean;
  campaigns: EmailCampaignSummary[];
  logs: EmailLogEntry[];
}

export interface EmailComposePayload {
  subject: string;
  previewText?: string;
  message: string;
  ctaLabel?: string;
  ctaUrl?: string;
}

export interface SendEmailPayload extends EmailComposePayload {
  to: string;
  name?: string;
  orderId?: string;
}

export interface SendTestEmailPayload extends EmailComposePayload {
  to?: string;
}

export interface CampaignSendPayload extends EmailComposePayload {
  audience: EmailAudienceId;
  includeStoreCopy?: boolean;
}

export interface CampaignSendResponse {
  ok: boolean;
  campaignId: string;
  audience: EmailAudienceId;
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  status: string;
  failures: Array<{ recipient: string; error: string }>;
  storeCopy: { ok: boolean; id?: string; error?: string } | null;
}

export interface CampaignSchedulePayload extends CampaignSendPayload {
  scheduledAt: string;
  recurrence: EmailRecurrence;
}

export interface CampaignScheduleResponse {
  ok: boolean;
  campaignId: string;
  audience: EmailAudienceId;
  total: number;
  status: string;
  scheduledAt: string | null;
  nextRunAt: string | null;
  recurrence: EmailRecurrence;
}

export interface ScheduleControlPayload {
  id: string;
  operation: ScheduleOperation;
}

export interface ScheduleControlResponse {
  ok: boolean;
  campaign: EmailCampaignSummary;
}

export interface SingleEmailResponse {
  ok: boolean;
  id: string | null;
  to: string;
}

