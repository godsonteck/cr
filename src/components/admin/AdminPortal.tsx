import React, { Suspense, lazy, useState, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Activity,
  Boxes,
  ClipboardList,
  LogOut,
  X,
  Settings,
  Users,
  Truck,
  Flame,
  Tag,
  Bell,
  Mail,
  MessageSquare,
  Search,
  UserCheck,
  Layers,
  TrendingUp,
  ChevronRight,
  Plus,
  Sun,
  Moon,
  AlertTriangle,
  RefreshCw,
  PanelLeft,
  PanelLeftClose,
  ScanLine,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useAlert } from '../../context/AlertContext';
import { useTheme } from '../../context/ThemeContext';
import { AdminLoginView } from './AdminLoginView';
import { getGeneratedAdminNotifications } from './adminNotifications';
import logoImg from '../../assets/logo-optimized.jpeg';
import { AdminNotification, AdminSession, Product, Order, Customer } from '../../types';

const AdminDashboard = lazy(() => import('./screens/AdminDashboard').then(m => ({ default: m.AdminDashboard })));
const AdminProductsScreen = lazy(() => import('./screens/AdminProductsScreen').then(m => ({ default: m.AdminProductsScreen })));
const AdminOrdersScreen = lazy(() => import('./screens/AdminOrdersScreen').then(m => ({ default: m.AdminOrdersScreen })));
const AdminLiveOperationsScreen = lazy(() => import('./screens/AdminLiveOperationsScreen').then(m => ({ default: m.AdminLiveOperationsScreen })));
const AdminAccountsManagementScreen = lazy(() => import('./screens/AdminAccountsManagementScreen').then(m => ({ default: m.AdminAccountsManagementScreen })));
const AdminCustomersScreen = lazy(() => import('./screens/AdminOperationsScreens').then(m => ({ default: m.AdminCustomersScreen })));
const AdminFlashDealsScreen = lazy(() => import('./screens/AdminOperationsScreens').then(m => ({ default: m.AdminFlashDealsScreen })));
const AdminInventoryScreen = lazy(() => import('./screens/AdminOperationsScreens').then(m => ({ default: m.AdminInventoryScreen })));
const AdminNotificationsScreen = lazy(() => import('./screens/AdminOperationsScreens').then(m => ({ default: m.AdminNotificationsScreen })));
const AdminPromotionsScreen = lazy(() => import('./screens/AdminOperationsScreens').then(m => ({ default: m.AdminPromotionsScreen })));
const AdminSettingsScreen = lazy(() => import('./screens/AdminOperationsScreens').then(m => ({ default: m.AdminSettingsScreen })));
const AdminReviewsScreen = lazy(() => import('./screens/AdminReviewsScreen').then(m => ({ default: m.AdminReviewsScreen })));
const AdminEmailsScreen = lazy(() => import('./screens/AdminEmailsScreen').then(m => ({ default: m.AdminEmailsScreen })));
const AdminAnalyticsScreen = lazy(() => import('./screens/AdminCatalogReportsScreens').then(m => ({ default: m.AdminAnalyticsScreen })));
const AdminCategoriesScreen = lazy(() => import('./screens/AdminCatalogReportsScreens').then(m => ({ default: m.AdminCategoriesScreen })));
const AdminPOSWorkspace = lazy(() => import('../../../POS/components/AdminPOSWorkspace').then(m => ({ default: m.AdminPOSWorkspace })));
const ProductModal = lazy(() => import('./ProductModal').then(m => ({ default: m.ProductModal })));
const OrderDetailDrawer = lazy(() => import('./components/OrderDetailDrawer').then(m => ({ default: m.OrderDetailDrawer })));
const InvoicePrintModal = lazy(() => import('./components/InvoicePrintModal').then(m => ({ default: m.InvoicePrintModal })));
const GlobalCommandPalette = lazy(() => import('./components/GlobalCommandPalette').then(m => ({ default: m.GlobalCommandPalette })));
const AdminMyProfilePanel = lazy(() => import('./components/AdminMyProfilePanel').then(m => ({ default: m.AdminMyProfilePanel })));

const AdminTabFallback = () => (
  <div className="flex min-h-[45vh] items-center justify-center text-stone-500">
    <div className="flex items-center gap-2.5 text-xs font-semibold">
      <div className="h-5 w-5 animate-spin rounded-full border-2 border-stone-200 border-t-[#B27A52]" />
      <span>Loading workspace…</span>
    </div>
  </div>
);

type AdminTab =
  | 'overview'
  | 'live'
  | 'pos'
  | 'products'
  | 'orders'
  | 'inventory'
  | 'customers'
  | 'emails'
  | 'accounts'
  | 'promos'
  | 'flash'
  | 'categories'
  | 'analytics'
  | 'notifications'
  | 'reviews'
  | 'settings';

interface NavItem {
  id: AdminTab;
  label: string;
  icon: React.ElementType;
  group: 'main' | 'shop' | 'system';
}

const navItems: NavItem[] = [
  { id: 'overview',       label: 'Dashboard',  icon: BarChart3,      group: 'main'   },
  { id: 'live',           label: 'Orders & sales', icon: Activity,    group: 'main'   },
  { id: 'pos',            label: 'Point of Sale', icon: ScanLine,    group: 'main'   },
  { id: 'products',       label: 'Products',   icon: Boxes,          group: 'shop'   },
  { id: 'orders',         label: 'Orders',     icon: ClipboardList,  group: 'shop'   },
  { id: 'inventory',      label: 'Stock',      icon: Truck,          group: 'shop'   },
  { id: 'customers',      label: 'Customers',  icon: Users,          group: 'shop'   },
  { id: 'emails',         label: 'Customer Emails', icon: Mail,      group: 'shop'   },
  { id: 'promos',         label: 'Discounts',  icon: Tag,            group: 'shop'   },
  { id: 'flash',          label: 'Deals',      icon: Flame,          group: 'shop'   },
  { id: 'categories',     label: 'Categories', icon: Layers,         group: 'shop'   },
  { id: 'analytics',      label: 'Analytics',  icon: TrendingUp,     group: 'main'   },
  { id: 'accounts',       label: 'Team',       icon: UserCheck,      group: 'system' },
  { id: 'reviews',        label: 'Reviews',    icon: MessageSquare,  group: 'system' },
  { id: 'settings',       label: 'Settings',   icon: Settings,       group: 'system' },
];

const navGroups: { key: NavItem['group']; label: string }[] = [
  { key: 'main',   label: 'Start here' },
  { key: 'shop',   label: 'Store'     },
  { key: 'system', label: 'Manage'    },
];

const roleAccess: Record<AdminSession['adminRole'], AdminTab[]> = {
  'Super Admin': ['overview', 'live', 'pos', 'products', 'orders', 'inventory', 'customers', 'emails', 'promos', 'flash', 'categories', 'analytics', 'accounts', 'notifications', 'reviews', 'settings'],
  'Store Manager': ['overview', 'live', 'pos', 'products', 'orders', 'inventory', 'customers', 'emails', 'promos', 'flash', 'categories', 'analytics', 'notifications', 'reviews', 'settings'],
  'Inventory Dispatcher': ['overview', 'live', 'products', 'orders', 'inventory', 'notifications'],
  'Cashier': ['pos'],
};

const tabLabels: Record<AdminTab, string> = {
  overview:      'Dashboard',
  live:          'Orders & sales',
  pos:           'Point of Sale',
  products:      'Products',
  orders:        'Orders',
  inventory:     'Inventory',
  customers:     'Customers',
  emails:        'Customer Emails',
  promos:        'Promotions',
  flash:         'Flash Deals',
  categories:    'Categories',
  analytics:     'Analytics',
  accounts:      'Admin Accounts',
  notifications: 'Alerts & Messages',
  reviews:       'Reviews',
  settings:      'Settings',
};

class AdminTabErrorBoundary extends React.Component<
  { children: React.ReactNode; tabName: string; onReset: () => void },
  { hasError: boolean; error: Error | null }
> {
  state = { hasError: false, error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }
  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('Error in Admin Tab:', error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-2xl border border-red-200 dark:border-red-900/50 bg-red-50/50 dark:bg-red-950/20 p-6 text-center max-w-xl mx-auto my-8">
          <div className="w-12 h-12 rounded-2xl bg-red-100 dark:bg-red-900/50 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto mb-3">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-bold text-stone-900 dark:text-stone-100 mb-1">
            Failed to load {this.props.tabName}
          </h3>
          <p className="text-sm text-stone-600 dark:text-stone-400 mb-3">
            An unexpected error occurred while loading this view:
          </p>
          <p className="font-mono text-xs text-red-600 dark:text-red-400 bg-white dark:bg-stone-900 p-2.5 rounded-xl border border-red-200 dark:border-red-900/50 mb-5 break-words text-left">
            {this.state.error?.message || 'Unknown error'}
          </p>
          <div className="flex gap-2 justify-center">
            <button
              onClick={() => this.setState({ hasError: false, error: null })}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1E1719] dark:bg-stone-200 text-white dark:text-stone-900 text-xs font-semibold hover:opacity-90 transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Try Again
            </button>
            <button
              onClick={this.props.onReset}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-300 text-xs font-semibold hover:bg-stone-50 transition"
            >
              Back to Overview
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export const AdminPortal: React.FC = () => {
  const store = useStore();
  const { showAlert } = useAlert();
  const location = useLocation();
  const navigate = useNavigate();
  const { isDarkMode, toggleTheme } = useTheme();

  // Default sidebar closed on mobile, open on desktop
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    try {
      const saved = localStorage.getItem('cr_admin_sidebar_open');
      return window.innerWidth >= 768 && (saved === null || saved === 'true');
    } catch {
      return window.innerWidth >= 768;
    }
  });
  const requestedTab = new URLSearchParams(location.search).get('tab');
  const accessibleTabs = roleAccess[store.adminSession.adminRole] || roleAccess['Inventory Dispatcher'];
  const currentTab: AdminTab = accessibleTabs.includes(requestedTab as AdminTab) ? requestedTab as AdminTab : 'overview';
  const visibleNavItems = navItems.filter(item => accessibleTabs.includes(item.id));
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [productToEdit, setProductToEdit] = useState<Product | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  // Always derive the live order from the store so status updates reflect immediately
  const selectedOrder = selectedOrderId ? (store.orders || []).find(o => o.id === selectedOrderId) ?? null : null;
  const [orderToPrint, setOrderToPrint] = useState<Order | null>(null);
  // Inline logout confirm state
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [profilePanelOpen, setProfilePanelOpen] = useState(false);
  const [reviewedNotifications, setReviewedNotifications] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('cr_admin_reviewed_notifications') || '[]');
    } catch {
      return [];
    }
  });

  // Derive customers from orders for search and quick navigation
  const derivedCustomers = useMemo<Customer[]>(() => {
    const map = new Map<string, Customer>();
    (store.orders || []).forEach(order => {
      const email = order.shippingAddress?.email?.trim().toLowerCase() || '';
      const phone = order.shippingAddress?.phone?.trim() || '';
      const name = order.shippingAddress?.fullName?.trim() || 'Valued Customer';
      const key = email || phone || name;
      if (!key) return;

      const existing = map.get(key);
      const total = Number(order.total) || 0;
      if (!existing) {
        map.set(key, {
          id: 'cust-' + (email ? String(email).replace(/[^a-z0-9]/g, '-') : String(phone || '').replace(/[^0-9]/g, '')),
          fullName: name,
          email: email || `${String(phone || '').replace(/[^0-9]/g, '')}@customer.cr`,
          phone: phone || '',
          ordersCount: 1,
          totalSpent: total,
          segment: total >= 500 ? 'High Value' : 'New',
          status: 'Active',
          addresses: [order.shippingAddress],
          createdAt: order.createdAt,
        });
      } else {
        existing.ordersCount += 1;
        existing.totalSpent += total;
        existing.segment = existing.totalSpent >= 500 ? 'High Value' : 'Returning';
      }
    });
    return Array.from(map.values());
  }, [store.orders]);

  const unreadNotifications = useMemo(() => {
    const alerts = getGeneratedAdminNotifications(store.products || [], store.orders || []);
    const serverUnread = (store.adminNotifications || []).filter(alert => !alert.read).length;
    return serverUnread + alerts.filter(alert => !reviewedNotifications.includes(alert.id)).length;
  }, [reviewedNotifications, store.adminNotifications, store.products, store.orders]);

  const updateReviewedNotifications = (ids: string[]) => {
    setReviewedNotifications(ids);
    localStorage.setItem('cr_admin_reviewed_notifications', JSON.stringify(ids));
    const serverIds = (store.adminNotifications || []).filter(notification => ids.includes(notification.id) && !notification.read).map(notification => notification.id);
    serverIds.forEach(id => { void store.markAdminNotificationsRead(id); });
  };

  const refreshAdminData = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      // These endpoints all open a database-backed serverless request. Keep
      // refreshes serial to avoid an otherwise unnecessary connection burst
      // (especially while the 500-product admin catalog is being returned).
      const productResult = await Promise.allSettled([store.fetchProducts({ includeUnpublished: true })]);
      const orderResult = await Promise.allSettled([store.fetchOrders()]);
      const notificationResult = await Promise.allSettled([store.fetchAdminNotifications()]);
      const results = [productResult[0], orderResult[0], notificationResult[0]];
      if (results.some(result => result.status === 'rejected')) {
        showAlert('Some portal data could not be refreshed. Please try again.', 'error');
      } else {
        showAlert('Portal data refreshed.', 'success');
      }
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleLogout = () => {
    if (confirmLogout) {
      store.logoutAdmin();
      showAlert('Logged out successfully', 'success');
    } else {
      setConfirmLogout(true);
      // Auto-cancel after 4 seconds if no second click
      setTimeout(() => setConfirmLogout(false), 4000);
    }
  };

  const handleAddProduct = () => {
    setProductToEdit(null);
    setProductModalOpen(true);
  };

  const handleEditProduct = (product: Product) => {
    setProductToEdit(product);
    setProductModalOpen(true);
  };

  const handleViewProduct = (product: Product) => {
    navigate(`/product/${product.seoSlug || product.id}`);
  };

  const handleViewOrder = (order: Order) => {
    setSelectedOrderId(order.id);
  };

  const handleTabChange = (tab: AdminTab) => {
    if (!accessibleTabs.includes(tab)) return;
    const params = new URLSearchParams(location.search);
    params.set('tab', tab);
    navigate({ pathname: location.pathname, search: `?${params.toString()}` }, { replace: true });
    // Close sidebar on mobile after navigation
    if (window.innerWidth < 768) setSidebarOpen(false);
  };

  const toggleSidebar = () => {
    setSidebarOpen(previous => {
      const next = !previous;
      if (window.innerWidth >= 768) localStorage.setItem('cr_admin_sidebar_open', String(next));
      return next;
    });
  };

  React.useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const syncBodyScroll = () => {
      document.body.style.overflow = sidebarOpen && window.innerWidth < 768 ? 'hidden' : previousOverflow;
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && window.innerWidth < 768 && sidebarOpen) setSidebarOpen(false);
    };

    syncBodyScroll();
    window.addEventListener('resize', syncBodyScroll);
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('resize', syncBodyScroll);
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [sidebarOpen]);

  React.useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  // Keep all hooks above this gate so login does not change hook order.
  if (!store.adminSession.isLoggedIn) {
    return <AdminLoginView onSuccess={() => {}} />;
  }

  if (store.loadingAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50 text-stone-600">
        <div className="text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-stone-200 border-t-[#B27A52]" />
          <p className="mt-3 text-sm font-semibold">Opening admin portal...</p>
        </div>
      </div>
    );
  }

  if (currentTab === 'pos') {
    return (
      <Suspense fallback={<AdminTabFallback />}>
        <div className="pos-app-frame min-h-screen bg-[#f6f7f5] px-4 py-4 text-[#171b18] dark:bg-[#151313] dark:text-stone-100">
          <AdminPOSWorkspace />
        </div>
      </Suspense>
    );
  }

  return (
    <div className="admin-portal-canvas min-h-screen flex selection:bg-[#B27A52] selection:text-white">
      {/* Sidebar */}
      <aside
        aria-label="Admin sidebar"
        className={`admin-sidebar fixed md:sticky md:top-0 z-40 h-screen flex-shrink-0 bg-[#f7f2f0] dark:bg-[#151012] border-r border-white/60 dark:border-white/5 shadow-[8px_0_30px_rgba(45,30,35,0.05)] dark:shadow-[8px_0_30px_rgba(0,0,0,0.5)] transition-all duration-300 flex flex-col ${
          sidebarOpen ? 'w-72 translate-x-0' : 'w-0 -translate-x-full md:w-20 md:translate-x-0'
        }`}
      >
        {/* Sidebar inner */}
        <div className="flex h-full min-h-0 flex-col overflow-hidden">
          {/* Store Logo & Branding */}
          <div className={`border-b border-stone-200/60 dark:border-stone-800/60 py-5 flex items-center min-w-0 ${sidebarOpen ? 'px-4 gap-3' : 'justify-center px-2'}`}>
            <div className="clay-icon-pod h-10 w-10 p-1 flex-shrink-0">
              <img
                src={store.storeSettings.storeLogo || logoImg}
                alt={store.storeSettings.storeName}
                className="w-full h-full rounded-full object-cover"
                onError={(e) => { (e.target as HTMLImageElement).src = logoImg; }}
              />
            </div>
            {sidebarOpen && (
              <div className="min-w-0 flex-1">
                <p className="font-bold text-stone-900 dark:text-stone-50 text-sm leading-tight line-clamp-2">
                  {store.storeSettings.storeName}
                </p>
                <p className="mt-1 truncate text-xs font-bold text-stone-700 dark:text-stone-200">{store.adminSession.adminName}</p>
                <p className="truncate text-[10px] font-medium uppercase tracking-wider text-[#B27A52] dark:text-[#d49970]">{store.adminSession.adminRole}</p>
              </div>
            )}
            {sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-stone-500 transition-all hover:bg-stone-200/60 dark:text-stone-400 dark:hover:bg-white/10 md:hidden"
                aria-label="Close navigation"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Navigation */}
          <nav aria-label="Admin navigation" className="min-h-0 flex-1 overflow-y-auto no-scrollbar py-5 px-3 space-y-1">
            {navGroups.map(group => {
              const groupItems = visibleNavItems.filter(item => item.group === group.key);
              return (
                <div key={group.key} className="mb-4">
                  {sidebarOpen && (
                    <p className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-stone-400 dark:text-stone-500">
                      {group.label}
                    </p>
                  )}
                  {groupItems.map(item => {
                    const Icon = item.icon;
                    const isActive = currentTab === item.id;
                    return (
                      <button
                        key={item.id}
                        onClick={() => handleTabChange(item.id)}
                        aria-current={isActive ? 'page' : undefined}
                        title={!sidebarOpen ? item.label : undefined}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl transition-all text-left font-medium text-sm my-0.5 ${
                          isActive
                            ? 'bg-gradient-to-r from-[#2c1c21] to-[#1c1316] text-white shadow-[0_6px_18px_rgba(30,20,25,0.25),inset_1.5px_1.5px_2px_rgba(255,255,255,0.25),inset_-1px_-1px_2px_rgba(0,0,0,0.3)] dark:from-[#d28c5e] dark:to-[#b3683c] dark:text-stone-950 dark:shadow-[0_8px_20px_rgba(210,140,94,0.35),inset_1.5px_1.5px_2px_rgba(255,255,255,0.4)] font-bold scale-[1.02]'
                            : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-white/70 dark:hover:bg-white/5'
                        } ${!sidebarOpen ? 'justify-center px-2' : ''}`}
                      >
                        <Icon className="w-4 h-4 flex-shrink-0" />
                        {sidebarOpen && <span className="truncate">{item.label}</span>}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </nav>

          {/* Logout & Profile Section */}
          <div className="border-t border-stone-200/60 dark:border-stone-800/60 p-3 space-y-2">
            {/* My Profile Button */}
            <button
              type="button"
              onClick={() => setProfilePanelOpen(true)}
              title={!sidebarOpen ? 'My Profile & Password' : undefined}
              className={`w-full flex items-center gap-3 p-2 clay-card-sm hover:scale-[1.01] transition-all text-left ${
                !sidebarOpen ? 'justify-center p-1.5' : ''
              }`}
            >
              <div className="h-8 w-8 rounded-xl overflow-hidden bg-amber-500/10 text-amber-700 dark:text-amber-400 flex items-center justify-center font-bold text-xs shrink-0 neu-sunken-sm">
                {store.adminSession.avatar ? (
                  <img src={store.adminSession.avatar} alt="" className="h-full w-full object-cover" />
                ) : (
                  <span>{(store.adminSession.adminName || 'A').charAt(0).toUpperCase()}</span>
                )}
              </div>
              {sidebarOpen && (
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-stone-900 dark:text-stone-100 truncate leading-snug">
                    {store.adminSession.adminName}
                  </p>
                  <p className="text-[10px] text-[#B27A52] dark:text-[#d49970] font-semibold truncate leading-tight">
                    Manage Profile & PIN
                  </p>
                </div>
              )}
            </button>
            {confirmLogout ? (
              <div className={`flex gap-1.5 ${!sidebarOpen ? 'flex-col' : ''}`}>
                <button
                  onClick={handleLogout}
                  className="flex-1 clay-btn-danger py-2 text-xs"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  {sidebarOpen && <span>Logout</span>}
                </button>
                <button
                  onClick={() => setConfirmLogout(false)}
                  className="flex-1 clay-btn-secondary py-2 text-xs"
                >
                  <X className="w-3.5 h-3.5" />
                  {sidebarOpen && <span>Cancel</span>}
                </button>
              </div>
            ) : (
              <button
                onClick={handleLogout}
                title={!sidebarOpen ? 'Logout' : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-stone-500 dark:text-stone-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50/80 dark:hover:bg-rose-950/20 transition-all text-xs font-semibold ${
                  !sidebarOpen ? 'justify-center px-2' : ''
                }`}
              >
                <LogOut className="w-4 h-4 flex-shrink-0" />
                {sidebarOpen && <span>Sign Out</span>}
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="admin-topbar sticky top-0 z-30 flex flex-wrap items-center justify-between gap-y-3 px-4 py-3 sm:px-8 sm:py-4 bg-[#f8f4f2]/85 dark:bg-[#151012]/85 backdrop-blur-md border-b border-white/60 dark:border-white/5 shadow-[0_4px_20px_rgba(45,30,35,0.03)] sm:flex-nowrap">
          <div className="flex min-w-0 w-full items-center gap-3 sm:w-auto sm:gap-4">
            {/* Sidebar toggle */}
            <button
              onClick={toggleSidebar}
              className="clay-card-sm p-2 text-stone-600 dark:text-stone-300 hover:scale-105 transition-transform flex-shrink-0"
              title={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
              aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
              aria-expanded={sidebarOpen}
            >
              {sidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeft className="w-4 h-4" />}
            </button>

            {/* Page Title */}
            <h2 className="text-xl font-bold font-serif text-stone-900 dark:text-stone-50 truncate">
              {tabLabels[currentTab] || 'Dashboard'}
            </h2>
          </div>

          {/* Right Actions */}
          <div className="ml-auto flex w-full flex-shrink-0 flex-wrap items-center justify-end gap-2 sm:w-auto sm:flex-nowrap sm:gap-2.5">
            {currentTab === 'products' && (
              <button
                onClick={handleAddProduct}
                className="clay-btn-primary"
              >
                <Plus className="w-4 h-4" />
                <span className="hidden sm:inline">Add product</span>
              </button>
            )}
            <button
              onClick={() => setSearchOpen(true)}
              className="clay-card-sm p-2.5 text-stone-600 dark:text-stone-400 hover:scale-105 transition-transform"
              title="Search (Ctrl+K)"
              aria-label="Search products, orders, and customers"
            >
              <Search className="w-4 h-4" />
            </button>
            {accessibleTabs.includes('notifications') && (
              <button
                onClick={() => handleTabChange('notifications')}
                aria-label={unreadNotifications ? `Alerts, ${unreadNotifications} unread` : 'Alerts'}
                aria-current={currentTab === 'notifications' ? 'page' : undefined}
                className={`clay-card-sm relative p-2.5 text-stone-600 dark:text-stone-300 hover:scale-105 transition-transform ${currentTab === 'notifications' ? 'ring-2 ring-cyan-700/25 dark:ring-cyan-300/25' : ''}`}
                title={unreadNotifications ? `${unreadNotifications} unread alerts` : 'Alerts'}
              >
                <Bell className="w-4 h-4" />
                {unreadNotifications > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-bold leading-none text-white shadow-sm">
                    {unreadNotifications > 99 ? '99+' : unreadNotifications}
                  </span>
                )}
              </button>
            )}
            <button
              onClick={() => void refreshAdminData()}
              disabled={isRefreshing}
              className="clay-card-sm p-2.5 text-stone-600 dark:text-stone-300 hover:scale-105 transition-transform disabled:cursor-not-allowed disabled:opacity-60"
              title="Refresh portal data"
              aria-label="Refresh portal data"
            >
              <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            </button>
            <div className="neu-sunken-sm p-1 flex items-center">
              <button
                onClick={toggleTheme}
                className="clay-card-sm p-1.5 text-stone-600 dark:text-stone-300 hover:scale-105 transition-transform"
                title="Toggle dark mode"
              >
                {isDarkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-stone-600" />}
              </button>
            </div>

            {/* User Profile Trigger Button */}
            <button
              type="button"
              onClick={() => setProfilePanelOpen(true)}
              className="clay-card-sm flex items-center gap-2.5 px-3 py-1.5 hover:scale-[1.02] transition-all ml-1 cursor-pointer"
              title="My Account, Profile & Password"
            >
              <div className="h-7 w-7 rounded-xl overflow-hidden bg-amber-500/10 text-amber-700 dark:text-amber-400 flex items-center justify-center font-bold text-xs neu-sunken-sm shrink-0">
                {store.adminSession.avatar ? (
                  <img src={store.adminSession.avatar} alt="" className="h-full w-full object-cover" />
                ) : (
                  <span>{(store.adminSession.adminName || 'A').charAt(0).toUpperCase()}</span>
                )}
              </div>
              <div className="hidden sm:block text-left max-w-[120px]">
                <p className="text-xs font-bold text-stone-800 dark:text-stone-200 truncate leading-tight">
                  {store.adminSession.adminName}
                </p>
                <p className="text-[10px] text-[#B27A52] dark:text-[#d49970] truncate leading-tight font-medium">
                  {store.adminSession.adminRole}
                </p>
              </div>
            </button>
          </div>
        </header>

        {/* Page Content */}
        <div className="min-w-0 flex-1 overflow-auto p-4 sm:p-8">
          <div className="max-w-[1500px] mx-auto">
            <AdminTabErrorBoundary
              key={currentTab}
              tabName={tabLabels[currentTab] || currentTab}
              onReset={() => handleTabChange('overview')}
            >
              <Suspense fallback={<AdminTabFallback />}>
                {currentTab === 'overview' && <AdminDashboard onNavigate={handleTabChange} />}
                {currentTab === 'live' && <AdminLiveOperationsScreen onViewOrder={handleViewOrder} />}
                {currentTab === 'products' && (
                  <AdminProductsScreen
                    onAddProduct={handleAddProduct}
                    onEditProduct={handleEditProduct}
                    onViewProduct={handleViewProduct}
                  />
                )}
                {currentTab === 'orders'        && <AdminOrdersScreen onViewOrder={handleViewOrder} />}
                {currentTab === 'inventory'     && <AdminInventoryScreen onAddProduct={handleAddProduct} />}
                {currentTab === 'customers'     && <AdminCustomersScreen />}
                {currentTab === 'emails'        && <AdminEmailsScreen />}
                {currentTab === 'accounts'      && <AdminAccountsManagementScreen />}
                {currentTab === 'promos'        && <AdminPromotionsScreen />}
                {currentTab === 'flash'         && <AdminFlashDealsScreen />}
                {currentTab === 'categories'    && <AdminCategoriesScreen />}
                {currentTab === 'analytics'     && <AdminAnalyticsScreen />}
                {currentTab === 'notifications' && (
                  <AdminNotificationsScreen
                    notifications={store.adminNotifications}
                    reviewed={reviewedNotifications}
                    onReviewed={updateReviewedNotifications}
                  />
                )}
                {currentTab === 'reviews'       && <AdminReviewsScreen />}
                {currentTab === 'settings'      && <AdminSettingsScreen />}
              </Suspense>
            </AdminTabErrorBoundary>
          </div>
        </div>
      </div>

      {/* Modals & Drawers */}
      <Suspense fallback={null}>
        {productModalOpen && (
          <ProductModal
            isOpen={productModalOpen}
            onClose={() => setProductModalOpen(false)}
            productToEdit={productToEdit}
            onSelectExistingProduct={(existing) => setProductToEdit(existing)}
          />
        )}
        {selectedOrder && (
          <OrderDetailDrawer
            order={selectedOrder}
            isOpen={!!selectedOrder}
            onClose={() => setSelectedOrderId(null)}
            onUpdateStatus={(orderId, status, riderInfo, estimatedDeliveryTime, adminNote) => store.updateOrderStatus(orderId, status, riderInfo, estimatedDeliveryTime, adminNote)}
            onUpdatePayment={(orderId, paymentStatus) => store.updatePaymentStatus(orderId, paymentStatus)}
            onDeleteOrder={(orderId) => store.deleteOrder(orderId)}
            onPrintReceipt={(order) => setOrderToPrint(order)}
          />
        )}
        {orderToPrint && (
          <InvoicePrintModal
            order={orderToPrint}
            storeSettings={store.storeSettings}
            isOpen={!!orderToPrint}
            onClose={() => setOrderToPrint(null)}
          />
        )}
        {searchOpen && (
          <GlobalCommandPalette
            isOpen={searchOpen}
            onClose={() => { setSearchOpen(false); setSearchQuery(''); }}
            products={store.products}
            orders={store.orders}
            customers={derivedCustomers}
            onSelectProduct={handleEditProduct}
            onSelectOrder={handleViewOrder}
            onSelectCustomer={() => handleTabChange('customers')}
            onNavigateTab={(tabId) => {
              if (tabId === 'products-new') handleAddProduct();
              else handleTabChange(tabId as AdminTab);
            }}
          />
        )}
        {profilePanelOpen && (
          <AdminMyProfilePanel
            isOpen={profilePanelOpen}
            onClose={() => setProfilePanelOpen(false)}
          />
        )}
      </Suspense>

      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 z-30 bg-[#102e37]/35 backdrop-blur-[2px] md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}
    </div>
  );
};
