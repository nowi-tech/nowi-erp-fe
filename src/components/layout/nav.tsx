import {
  LayoutDashboard,
  Users,
  Search,
  BarChart3,
  TrendingUp,
  LineChart,
  HeartPulse,
  Factory,
  Inbox,
  Boxes,
  Scissors,
  Sparkles,
  Shirt,
  Container,
  Layers,
  ShoppingCart,
  Database,
  Undo2,
  ClipboardCheck,
  FileText,
} from 'lucide-react';
import {
  ALTERATION_READ_ROLES,
  RETURNS_QC_READ_ROLES,
  DISPATCH_VIEW_ROLES,
  PRODUCTION_BOARD_READ_ROLES,
  PRODUCTION_READ_ROLES,
} from '@/lib/userRoles';
import { FACTORY_MODE, HIDDEN_PATHS, HIDDEN_SECTIONS } from '@/lib/instance';
import type { UserRole } from '@/api/types';

export interface NavItem {
  to: string;
  end?: boolean;
  icon: React.ReactNode;
  labelKey: string;
  roles: UserRole[];
}

export interface NavSection {
  /** Stable id — used as the i18n key and the collapse-state key. */
  id: string;
  /** i18n key for the small uppercase section header. */
  titleKey: string;
  items: NavItem[];
}

/* Nav follows the simplified post-redesign IA (docs/DASHBOARD_REDESIGN.md):
   Dashboard · Sampling · Production · Users · Master Data, plus China Import +
   Fabric Library, plus the floor/stage drop-in surfaces for super_admin. GRN
   (the dispatch ledger + production challans tab) sits in Overview, not
   Analytics — it is day-to-day work, not a report. Role-gating is unchanged: an
   item only renders for roles its route's ProtectedRoute permits. */

// Office roles that see the unified Home (`/`). Mirrors OFFICE_HOME_ROLES in
// App.tsx and the Home allow-list in docs/DASHBOARD_REDESIGN.md.
const OFFICE_ROLES: UserRole[] = [
  'admin',
  'viewer',
  'sampling_editor',
  'sampling_lead',
  'production_lead',
  'cataloguer',
  'fabric_manager',
];

const PD_ROLES: UserRole[] = [
  'admin',
  'sampling_editor',
  'sampling_lead',
  'production_lead',
];

const GRN_ITEM: NavItem = { to: '/admin/dispatches', icon: <Container size={18} />, labelKey: 'admin.nav.grn', roles: [...DISPATCH_VIEW_ROLES] };

export const NAV_SECTIONS: NavSection[] = [
  {
    id: 'overview',
    titleKey: 'admin.nav.sections.overview',
    items: [
      // Unified office Home — every office role lands here.
      { to: '/', end: true, icon: <LayoutDashboard size={18} />, labelKey: 'admin.nav.dashboard', roles: OFFICE_ROLES },
      // Old Sampling registry (the legacy Styles page). RETIRED from the nav —
      // the Dashboard ("Sampling") is now the single sampling surface. The
      // /styles ROUTE stays (the dashboard drill-down + intake still use it),
      // only the nav entry is hidden via empty roles. No further development is
      // needed on this page; leave it as-is until it's removed for good.
      // ponytail: empty roles = hidden from all (roles.some(...) is false).
      { to: '/styles', end: true, icon: <Shirt size={18} />, labelKey: 'admin.nav.styles', roles: [] },
      // Locator (labelled "Production") is RETIRED from the nav — it collided
      // with the Production pipeline board above, which is the surface
      // production work actually starts from. The /admin/locator ROUTE stays
      // live (SKU drill-down still links to it); only the entry is hidden.
      // ponytail: empty roles = hidden from all (roles.some(...) is false).
      { to: '/admin/locator', icon: <Search size={18} />, labelKey: 'admin.nav.production', roles: [] },
    ],
  },
  {
    id: 'productDevelopment',
    titleKey: 'admin.nav.sections.productDevelopment',
    items: [
      // A factory's work starts from a brand's PO.
      ...(FACTORY_MODE ? [{ to: '/purchase-orders', icon: <FileText size={18} />, labelKey: 'admin.nav.purchaseOrders', roles: [...PRODUCTION_READ_ROLES] }] : []),
      // Production board and GRN lead the section; the section sits under
      // Overview so both stay in the mobile bottom nav's first 4 items.
      { to: '/admin/production', icon: <Factory size={18} />, labelKey: 'admin.nav.productionPipeline', roles: [...PRODUCTION_BOARD_READ_ROLES] },
      ...(FACTORY_MODE ? [] : [GRN_ITEM]),
      // China Import is a simple, separate flow for NW- prefixed imported
      // styles. HIDDEN from the nav (empty roles) alongside the retired Styles
      // registry — but the /china-import ROUTE stays live (unlike sampling, it
      // has no Dashboard replacement: it's the only place to list AND create
      // china_import styles). Reachable by direct URL; restore roles to unhide.
      // ponytail: empty roles = hidden from all (roles.some(...) is false).
      { to: '/china-import', icon: <Container size={18} />, labelKey: 'admin.nav.chinaImport', roles: [] },
      // Fabric Library = the master fabric catalogue used across styles.
      // fabric_manager is added inline (not via PD_ROLES) so the fabric desk
      // sees the fabric library without gaining the other PD_ROLES nav links.
      { to: '/fabric-library', icon: <Layers size={18} />, labelKey: 'admin.nav.fabricLibrary', roles: [...PD_ROLES, 'fabric_manager'] },
      { to: '/fabric-orders', icon: <ShoppingCart size={18} />, labelKey: 'admin.nav.fabricOrders', roles: [...PD_ROLES, 'fabric_manager'] },
      // A factory has no phone bottom bar to keep GRN in, so it closes the section.
      ...(FACTORY_MODE ? [GRN_ITEM] : []),
    ],
  },
  {
    id: 'analytics',
    titleKey: 'admin.nav.sections.analytics',
    items: [
      // Inventory Health leads the section (the priority screen). Note the mobile
      // bottom nav shows only the first 4 role-visible items across ALL sections,
      // so everything from Production KPIs down already lives in "More".
      { to: '/admin/analytics/inventory-health', icon: <HeartPulse size={18} />, labelKey: 'admin.nav.inventoryHealth', roles: [...PRODUCTION_READ_ROLES] },
      // Hidden from the nav on request; the /admin/production-kpis route stays live for direct URLs.
      // ponytail: empty roles = hidden from all (roles.some(...) is false).
      { to: '/admin/production-kpis', icon: <BarChart3 size={18} />, labelKey: 'admin.nav.productionKpis', roles: [] },
      { to: '/admin/sales-kpis', icon: <TrendingUp size={18} />, labelKey: 'admin.nav.salesKpis', roles: ['admin', 'viewer'] },
      { to: '/admin/analytics/fulfilment', icon: <LineChart size={18} />, labelKey: 'admin.nav.analyticsFulfilment', roles: ['admin', 'viewer'] },
    ],
  },
  {
    id: 'returns',
    titleKey: 'admin.nav.sections.returns',
    items: [
      { to: '/admin/returns', icon: <Undo2 size={18} />, labelKey: 'admin.nav.alteration', roles: [...ALTERATION_READ_ROLES] },
      { to: '/admin/returns-qc', icon: <ClipboardCheck size={18} />, labelKey: 'admin.nav.returnsQc', roles: [...RETURNS_QC_READ_ROLES] },
    ],
  },
  {
    id: 'production',
    titleKey: 'admin.nav.sections.production',
    items: [
      // Floor surfaces — drop-in links for the owner only. The routes still
      // permit 'admin' / floor roles in ProtectedRoute; this hides the nav
      // entries (and with them the whole section) from everyone but super_admin.
      { to: '/floor', icon: <Boxes size={18} />, labelKey: 'admin.nav.floor', roles: ['super_admin'] },
      { to: '/stitching', icon: <Scissors size={18} />, labelKey: 'admin.nav.stitching', roles: ['super_admin'] },
      { to: '/finishing', icon: <Sparkles size={18} />, labelKey: 'admin.nav.finishing', roles: ['super_admin'] },
    ],
  },
  {
    id: 'administration',
    titleKey: 'admin.nav.sections.administration',
    items: [
      { to: '/admin/edit-requests', icon: <Inbox size={18} />, labelKey: 'admin.nav.editRequests', roles: ['admin'] },
      { to: '/admin/users', icon: <Users size={18} />, labelKey: 'admin.nav.users', roles: ['admin'] },
      // Master-data hub for production_lead (+ admin). Hosts future master-data
      // tables (vendors / skus / settings).
      { to: '/data', icon: <Database size={18} />, labelKey: 'admin.nav.masterData', roles: ['admin', 'production_lead'] },
    ],
  },
];

const matches = (path: string, to: string) => {
  const p = to.split('?')[0];
  return p !== '/' && (path === p || path.startsWith(p + '/'));
};

/** Hidden for this deployment: a nav item in a hidden section, or a hidden path. */
export function isNavItemHidden(sectionId: string, to: string): boolean {
  return HIDDEN_SECTIONS.has(sectionId) || [...HIDDEN_PATHS].some((h) => matches(to, h));
}

/** A page under any hidden nav item or hidden path — these redirect home. */
export function isHiddenPage(path: string): boolean {
  return (
    [...HIDDEN_PATHS].some((h) => matches(path, h)) ||
    NAV_SECTIONS.some((s) => HIDDEN_SECTIONS.has(s.id) && s.items.some((it) => matches(path, it.to)))
  );
}
