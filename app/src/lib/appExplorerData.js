/**
 * CRM-APP-EXPLORER-UI-01 / REVISION-02:
 * App Explorer & Business Data Completeness Engine
 *
 * Five primary sections:
 *   1. Field Assist (mobileFieldStaff)
 *   2. Shubh Labh Order App (shubhlabh-order)
 *   3. Labour Hisaab (LabourHisaab)
 *   4. Website & CMS (PublicWebsite + /website-cms)
 *   5. Shubh Labh CRM Core (Central Business Management System — shared modules owned here only)
 *
 * Companion sections (excluded from active app completion %):
 *   - External Integrations (connection-health indicators only)
 *   - Planned & Legacy Systems
 *
 * Strictly read-only: never mutates business records, never fabricates 100%
 * for empty datasets, and respects RLS using the authenticated Supabase client.
 */

export const MODULE_STATUS = {
  COMPLETE: 'Complete',
  INCOMPLETE: 'Incomplete',
  NEEDS_REVIEW: 'Needs Review',
  NOT_CONNECTED: 'Not Connected',
};

export const INTEGRATION_STATUS = {
  CONNECTED: 'Connected',
  DEGRADED: 'Degraded',
  UNREACHABLE: 'Unreachable',
  NOT_VERIFIED: 'Not Verified',
  MANUAL: 'Manual Import',
  CLIENT_ONLY: 'Mobile Client Only',
};

const isValidIndianPhone = (val) => {
  if (!val) return false;
  const digits = String(val).replace(/\D/g, '');
  const ten =
    digits.length === 12 && digits.startsWith('91')
      ? digits.slice(2)
      : digits.length === 11 && digits.startsWith('0')
      ? digits.slice(1)
      : digits;
  return /^[6-9]\d{9}$/.test(ten);
};

const hasText = (val) => Boolean(val && String(val).trim().length > 0);

/**
 * Authoritative 5-section catalog grounded in actual CRM routes and Supabase tables.
 * Shared CRM Core modules live exclusively under `crm-core` (no double counting).
 */
export const APP_CATALOG = [
  {
    id: 'field-assist',
    name: 'Field Assist',
    description: 'Field team, attendance, visits, mobility and follow-ups.',
    accentColor: '#16A34A',
    accentBg: '#DCFCE7',
    isCore: false,
    modules: [
      {
        id: 'fa-staff',
        name: 'Employees and Field Staff',
        route: '/attendance',
        table: 'app_users',
        select: 'id, display_name, email, role, is_active',
        description: 'Active field staff profiles with display names, emails, and roles.',
        validateRow: (row) => {
          const missing = [];
          if (!hasText(row.display_name)) missing.push('display_name');
          if (!hasText(row.email)) missing.push('email');
          if (!hasText(row.role)) missing.push('role');
          return { missing, review: [] };
        },
        rowLabel: (r) => r.display_name || r.email || r.id,
      },
      {
        id: 'fa-attendance',
        name: 'Employee Attendance',
        route: '/attendance',
        table: 'staff_attendance',
        select: 'id, user_id, business_date, check_in_at, status',
        limit: 500,
        description: 'Daily attendance check-in records and timestamps.',
        validateRow: (row) => {
          const missing = [];
          if (!row.user_id) missing.push('user_id');
          if (!row.business_date) missing.push('business_date');
          if (!row.check_in_at) missing.push('check_in_at');
          return { missing, review: [] };
        },
        rowLabel: (r) => `${r.business_date || 'No date'} (${String(r.user_id || '').slice(0, 8)})`,
      },
      {
        id: 'fa-mobility',
        name: 'Field Mobility and Travel',
        route: '/field-mobility',
        table: 'vw_field_session_reconciliation',
        select: 'id, user_id, session_date, status',
        limit: 300,
        description: 'Field travel sessions and expense reconciliation.',
        validateRow: (row) => {
          const missing = [];
          if (!row.user_id) missing.push('user_id');
          if (!row.session_date) missing.push('session_date');
          return { missing, review: [] };
        },
        rowLabel: (r) => `${r.session_date || 'Session'} (${String(r.user_id || '').slice(0, 8)})`,
      },
      {
        id: 'fa-visits',
        name: 'Visits and Activities',
        route: '/activity',
        table: 'activity_logs',
        select: 'id, module, action_type, summary, created_at',
        limit: 500,
        description: 'Field and CRM activity logs with action summaries.',
        validateRow: (row) => {
          const missing = [];
          if (!hasText(row.module)) missing.push('module');
          if (!hasText(row.action_type)) missing.push('action_type');
          if (!hasText(row.summary)) missing.push('summary');
          return { missing, review: [] };
        },
        rowLabel: (r) => r.summary || r.action_type || r.id,
      },
      {
        id: 'fa-followups',
        name: 'Customer Follow-ups',
        route: '/follow-ups',
        table: 'follow_ups',
        select: 'id, party_id, due_at, status',
        limit: 500,
        description: 'Scheduled customer follow-ups with due dates and linked customers.',
        validateRow: (row) => {
          const missing = [];
          const review = [];
          if (!row.party_id) missing.push('party_id');
          if (!row.due_at) missing.push('due_at');
          if (!hasText(row.status)) missing.push('status');
          if (row.status === 'Pending' && row.due_at && new Date(row.due_at) < new Date()) {
            review.push('overdue');
          }
          return { missing, review };
        },
        rowLabel: (r) => `Follow-up ${String(r.id).slice(0, 8)} (${r.status || 'Unknown'})`,
      },
      {
        id: 'fa-messages',
        name: 'Staff Messages',
        route: '/staff-messages',
        table: 'staff_messages',
        select: 'id, sender_id, message_text, created_at',
        limit: 300,
        description: 'Internal staff messages and notifications.',
        validateRow: (row) => {
          const missing = [];
          if (!row.sender_id) missing.push('sender_id');
          if (!hasText(row.message_text)) missing.push('message_text');
          return { missing, review: [] };
        },
        rowLabel: (r) => (r.message_text || '').slice(0, 40) || r.id,
      },
      {
        id: 'fa-visitors',
        name: 'Visitor Register',
        route: '/visitors',
        table: 'visitor_register',
        select: 'id, visitor_name, mobile, purpose, status',
        limit: 300,
        description: 'Plant & office visitor passes and check-in logs.',
        validateRow: (row) => {
          const missing = [];
          if (!hasText(row.visitor_name)) missing.push('visitor_name');
          if (!hasText(row.purpose)) missing.push('purpose');
          return { missing, review: [] };
        },
        rowLabel: (r) => r.visitor_name || r.id,
      },
    ],
  },
  {
    id: 'order-app',
    name: 'Shubh Labh Order App',
    description: 'Buyer access, published prices, reward schemes and app releases.',
    accentColor: '#2563EB',
    accentBg: '#DBEAFE',
    isCore: false,
    modules: [
      {
        id: 'oa-buyer-access',
        name: 'Buyer App Access & Provisioning',
        route: '/customer-access',
        table: 'customer_app_sessions',
        select: 'id, user_id, status, last_seen_at',
        limit: 500,
        description: 'Provisioned buyer sessions and Order App access status.',
        validateRow: (row) => {
          const missing = [];
          if (!row.user_id) missing.push('user_id');
          if (!hasText(row.status)) missing.push('status');
          return { missing, review: [] };
        },
        rowLabel: (r) => `Buyer ${String(r.user_id || r.id).slice(0, 8)} (${r.status || 'Unknown'})`,
      },
      {
        id: 'oa-published-prices',
        name: 'Customer Price Publishing',
        route: '/customer-price-publishing',
        table: 'customer_published_prices',
        select: 'id, item_name, published_rate, is_active',
        limit: 500,
        description: 'Buyer-facing published market & product rates.',
        validateRow: (row) => {
          const missing = [];
          if (!hasText(row.item_name)) missing.push('item_name');
          if (!(Number(row.published_rate) > 0)) missing.push('published_rate');
          return { missing, review: [] };
        },
        rowLabel: (r) => `${r.item_name || 'Item'} (₹${r.published_rate || 0})`,
      },
      {
        id: 'oa-rewards',
        name: 'Reward Schemes & Slabs',
        route: '/dealer-control',
        table: 'dealer_schemes',
        select: 'id, title, is_active',
        limit: 200,
        description: 'Active buyer reward schemes and target slabs.',
        validateRow: (row) => {
          const missing = [];
          const review = [];
          if (!hasText(row.title)) missing.push('title');
          if (row.is_active === false) review.push('inactive_scheme');
          return { missing, review };
        },
        rowLabel: (r) => r.title || r.id,
      },
      {
        id: 'oa-updates',
        name: 'Business Updates',
        route: '/customer-updates',
        table: 'business_updates',
        select: 'id, title, status',
        limit: 200,
        description: 'Announcements and updates published to the Order App.',
        validateRow: (row) => {
          const missing = [];
          const review = [];
          if (!hasText(row.title)) missing.push('title');
          if (row.status && row.status !== 'published') review.push('unpublished');
          return { missing, review };
        },
        rowLabel: (r) => r.title || r.id,
      },
      {
        id: 'oa-release',
        name: 'App Distribution & Releases',
        route: '/order-app',
        table: 'app_release_config',
        select: 'id, version_name, download_url, is_active',
        limit: 50,
        description: 'Order App APK release version and download metadata.',
        validateRow: (row) => {
          const missing = [];
          if (!hasText(row.version_name)) missing.push('version_name');
          if (!hasText(row.download_url)) missing.push('download_url');
          return { missing, review: [] };
        },
        rowLabel: (r) => r.version_name || r.id,
      },
    ],
  },
  {
    id: 'labour-hisaab',
    name: 'Labour Hisaab',
    description: 'Labour records, wages, payments, approvals and sync.',
    accentColor: '#D97706',
    accentBg: '#FEF3C7',
    isCore: false,
    modules: [
      {
        id: 'lh-labourers',
        name: 'Labour Master',
        route: '/labour-hisaab',
        table: 'labourers',
        select: 'id, contractor_id, local_id, name, join_date, active_status',
        limit: 1000,
        description: 'Registered labourers with name, local ID, and join date.',
        validateRow: (row) => {
          const missing = [];
          if (!hasText(row.name)) missing.push('name');
          if (!hasText(row.local_id)) missing.push('local_id');
          if (!row.join_date) missing.push('join_date');
          return { missing, review: [] };
        },
        rowLabel: (r) => `${r.name || 'Unnamed'} (${r.local_id || 'No ID'})`,
      },
      {
        id: 'lh-entries',
        name: 'Daily Work Entries',
        route: '/labour-hisaab',
        table: 'daily_work_entries',
        select: 'id, work_date, work_type, calculated_labour_amount',
        limit: 1000,
        description: 'Daily work entries with valid work date, type, and non-negative wage pool.',
        validateRow: (row) => {
          const missing = [];
          if (!row.work_date) missing.push('work_date');
          if (!hasText(row.work_type)) missing.push('work_type');
          if (
            row.calculated_labour_amount === null ||
            row.calculated_labour_amount === undefined ||
            Number(row.calculated_labour_amount) < 0
          ) {
            missing.push('calculated_labour_amount');
          }
          return { missing, review: [] };
        },
        rowLabel: (r) => `${r.work_date || 'No date'} - ${r.work_type || 'Work'}`,
      },
      {
        id: 'lh-attendance',
        name: 'Daily Labour Attendance & Status',
        route: '/labour-hisaab',
        table: 'labour_daily_labourer_status',
        select: 'id, work_date, labourer_id, is_active',
        limit: 1000,
        description: 'Date-wise active/inactive status persisted per labourer.',
        validateRow: (row) => {
          const missing = [];
          if (!row.work_date) missing.push('work_date');
          if (!row.labourer_id) missing.push('labourer_id');
          return { missing, review: [] };
        },
        rowLabel: (r) => `${r.work_date || 'No date'} (${String(r.labourer_id || '').slice(0, 8)})`,
      },
      {
        id: 'lh-allocations',
        name: 'Wage Distribution',
        route: '/labour-hisaab',
        table: 'v_labour_work_lines',
        select: 'allocation_id, work_entry_id, labourer_id, allocated_amount',
        limit: 1000,
        description: 'Per-labourer daily wage allocation lines.',
        validateRow: (row) => {
          const missing = [];
          if (!row.work_entry_id) missing.push('work_entry_id');
          if (!row.labourer_id) missing.push('labourer_id');
          if (row.allocated_amount === null || Number(row.allocated_amount) < 0) missing.push('allocated_amount');
          return { missing, review: [] };
        },
        rowLabel: (r) => `Alloc ${String(r.allocation_id || '').slice(0, 8)}`,
      },
      {
        id: 'lh-payments',
        name: 'Payment Transactions',
        route: '/labour-hisaab',
        table: 'labour_payments',
        select: 'id, labourer_id, payment_date, amount',
        limit: 1000,
        description: 'Recorded wage payments to labourers.',
        validateRow: (row) => {
          const missing = [];
          if (!row.labourer_id) missing.push('labourer_id');
          if (!row.payment_date) missing.push('payment_date');
          if (!(Number(row.amount) > 0)) missing.push('amount');
          return { missing, review: [] };
        },
        rowLabel: (r) => `${r.payment_date || 'No date'} (₹${r.amount || 0})`,
      },
      {
        id: 'lh-approvals',
        name: 'Approvals Queue',
        route: '/labour-hisaab/approvals',
        table: 'labour_daily_registers',
        select: 'id, work_date, status',
        limit: 500,
        description: 'Daily register approval queue (Pending / Approved / Rejected).',
        validateRow: (row) => {
          const missing = [];
          const review = [];
          if (!row.work_date) missing.push('work_date');
          if (row.status === 'Pending') review.push('pending_approval');
          return { missing, review };
        },
        rowLabel: (r) => `${r.work_date || 'No date'} (${r.status || 'Unknown'})`,
      },
    ],
  },
  {
    id: 'website-cms',
    name: 'Website & CMS',
    description: 'Unified public website, product catalog, research library and leads.',
    accentColor: '#7C3AED',
    accentBg: '#EDE9FE',
    isCore: false,
    modules: [
      {
        id: 'wc-pages',
        name: 'Page Sections',
        route: '/website-cms',
        table: 'website_site_sections',
        select: 'section_key, title, is_published',
        limit: 100,
        description: 'Published landing sections (Hero, About, Dealer, Trust Strip).',
        validateRow: (row) => {
          const missing = [];
          const review = [];
          if (!hasText(row.section_key)) missing.push('section_key');
          if (!hasText(row.title)) missing.push('title');
          if (row.is_published === false) review.push('unpublished');
          return { missing, review };
        },
        rowLabel: (r) => r.title || r.section_key,
      },
      {
        id: 'wc-products',
        name: 'Website Product Catalog',
        route: '/website-cms',
        table: 'website_products',
        select: 'id, name, slug, status',
        limit: 500,
        description: 'Website product showcase entries.',
        validateRow: (row) => {
          const missing = [];
          const review = [];
          if (!hasText(row.name)) missing.push('name');
          if (!hasText(row.slug)) missing.push('slug');
          if (row.status !== 'published') review.push('not_published');
          return { missing, review };
        },
        rowLabel: (r) => r.name || r.slug || r.id,
      },
      {
        id: 'wc-articles',
        name: 'Knowledge & Research Library',
        route: '/website-cms',
        table: 'website_knowledge_articles',
        select: 'id, title, category, status',
        limit: 200,
        description: 'Published farmer research and knowledge articles.',
        validateRow: (row) => {
          const missing = [];
          const review = [];
          if (!hasText(row.title)) missing.push('title');
          if (!hasText(row.category)) missing.push('category');
          if (row.status !== 'published') review.push('not_published');
          return { missing, review };
        },
        rowLabel: (r) => r.title || r.id,
      },
      {
        id: 'wc-leads',
        name: 'Website Leads & Enquiries',
        route: '/leads',
        table: 'website_leads',
        select: 'id, name, phone, status',
        limit: 500,
        description: 'Inbound website enquiries and dealership leads.',
        validateRow: (row) => {
          const missing = [];
          const review = [];
          if (!hasText(row.name)) missing.push('name');
          if (!hasText(row.phone)) missing.push('phone');
          if (row.status === 'New') review.push('unreviewed_lead');
          return { missing, review };
        },
        rowLabel: (r) => r.name || r.phone || r.id,
      },
      {
        id: 'wc-contact',
        name: 'Site Settings & Contact Info',
        route: '/website-cms',
        table: 'website_site_settings',
        select: 'setting_key, setting_value, setting_group',
        limit: 100,
        description: 'Public phone, WhatsApp, email, and postal address.',
        filterRows: (rows) =>
          rows.filter((r) => ['phone_number', 'whatsapp_number', 'public_email', 'postal_address'].includes(r.setting_key)),
        validateRow: (row) => {
          const missing = [];
          if (!hasText(row.setting_value)) missing.push('setting_value');
          return { missing, review: [] };
        },
        rowLabel: (r) => r.setting_key,
      },
      {
        id: 'wc-seo',
        name: 'Navigation & SEO',
        route: '/website-cms',
        table: 'website_site_settings',
        select: 'setting_key, setting_value, setting_group',
        limit: 100,
        description: 'Meta title and meta description for search engines.',
        filterRows: (rows) => rows.filter((r) => ['meta_title', 'meta_description'].includes(r.setting_key)),
        validateRow: (row) => {
          const missing = [];
          if (!hasText(row.setting_value)) missing.push('setting_value');
          return { missing, review: [] };
        },
        rowLabel: (r) => r.setting_key,
      },
    ],
  },
  {
    id: 'crm-core',
    name: 'Shubh Labh CRM Core',
    description: 'Central business management system & authoritative shared masters.',
    accentColor: '#0D9488',
    accentBg: '#CCFBF1',
    isCore: true,
    modules: [
      {
        id: 'core-customers',
        name: 'Customer Master',
        route: '/customers',
        table: 'v_customer_master',
        select: 'id, name, phone, mobile, city',
        limit: 1000,
        description: 'Authoritative customer records with name, valid 10-digit mobile, and city.',
        validateRow: (row) => {
          const missing = [];
          const review = [];
          if (!hasText(row.name)) missing.push('name');
          const ph = row.mobile || row.phone;
          if (!hasText(ph)) missing.push('mobile');
          else if (!isValidIndianPhone(ph)) review.push('invalid_mobile');
          if (!hasText(row.city)) missing.push('city');
          return { missing, review };
        },
        rowLabel: (r) => r.name || r.id,
      },
      {
        id: 'core-products',
        name: 'Product Master',
        route: '/website-cms',
        table: 'website_product_categories',
        select: 'id, name, slug',
        limit: 200,
        description: 'Product categories and core catalog structure shared across CRM and apps.',
        validateRow: (row) => {
          const missing = [];
          if (!hasText(row.name)) missing.push('name');
          if (!hasText(row.slug)) missing.push('slug');
          return { missing, review: [] };
        },
        rowLabel: (r) => r.name || r.slug || r.id,
      },
      {
        id: 'core-raw-materials',
        name: 'Raw Material Master & Prices',
        route: '/raw-material-prices',
        table: 'raw_material_master',
        select: 'id, name, unit, is_active',
        limit: 300,
        description: 'Raw material definitions with name and measurement unit.',
        validateRow: (row) => {
          const missing = [];
          if (!hasText(row.name)) missing.push('name');
          if (!hasText(row.unit)) missing.push('unit');
          return { missing, review: [] };
        },
        rowLabel: (r) => r.name || r.id,
      },
      {
        id: 'core-requirements',
        name: 'Requirements and Orders',
        route: '/requirements',
        table: 'requirements',
        select: 'id, customer_name, party_id, quantity, status',
        limit: 1000,
        description: 'Central order & requirement pipeline shared across CRM, Field Assist, and Order App.',
        validateRow: (row) => {
          const missing = [];
          if (!row.party_id && !hasText(row.customer_name)) missing.push('customer');
          if (!(Number(row.quantity) > 0)) missing.push('quantity');
          if (!hasText(row.status)) missing.push('status');
          return { missing, review: [] };
        },
        rowLabel: (r) => `${r.customer_name || 'Order'} (${r.quantity || 0})`,
      },
      {
        id: 'core-dispatches',
        name: 'Dispatches and Transporters',
        route: '/dispatches',
        table: 'requirement_dispatches',
        select: 'id, requirement_id, transporter_name, driver_mobile, quantity, status',
        limit: 1000,
        description: 'Dispatched orders with transporter name, valid mobile, and quantity.',
        validateRow: (row) => {
          const missing = [];
          const review = [];
          if (row.status === 'Cancelled') return { missing, review };
          if (!hasText(row.transporter_name)) missing.push('transporter_name');
          if (!hasText(row.driver_mobile)) missing.push('driver_mobile');
          else if (!isValidIndianPhone(row.driver_mobile)) review.push('invalid_mobile');
          if (!(Number(row.quantity) > 0)) missing.push('quantity');
          return { missing, review };
        },
        rowLabel: (r) => `${r.transporter_name || 'Dispatch'} (${r.driver_mobile || 'No mobile'})`,
      },
      {
        id: 'core-transporters',
        name: 'Transporter Directory',
        route: '/logistics',
        table: 'transporter_metadata',
        select: 'transporter_name, contact_number, is_fraud',
        limit: 500,
        description: 'Transporter directory with valid 10-digit contact numbers.',
        validateRow: (row) => {
          const missing = [];
          const review = [];
          if (!hasText(row.transporter_name)) missing.push('transporter_name');
          if (!hasText(row.contact_number)) missing.push('contact_number');
          else if (!isValidIndianPhone(row.contact_number)) review.push('invalid_contact');
          if (row.is_fraud) review.push('flagged_fraud');
          return { missing, review };
        },
        rowLabel: (r) => r.transporter_name || 'Unnamed Transporter',
      },
      {
        id: 'core-data-quality',
        name: 'Tally Data Import & Quality',
        route: '/data/quality',
        table: 'v_data_quality_issues',
        select: 'id, issue_type',
        limit: 500,
        description: 'Tally ledger/voucher import hygiene and unresolved data quality flags.',
        validateRow: (row) => {
          const review = [];
          if (row.issue_type) review.push(row.issue_type);
          return { missing: [], review };
        },
        rowLabel: (r) => r.issue_type || String(r.id || ''),
      },
      {
        id: 'core-control-room',
        name: 'Operations Control Room',
        route: '/control-room',
        table: 'payments',
        select: 'id, party_id, amount, status',
        limit: 500,
        description: 'Payment collections and operations control readiness.',
        validateRow: (row) => {
          const missing = [];
          if (!row.party_id) missing.push('party_id');
          if (!(Number(row.amount) > 0)) missing.push('amount');
          return { missing, review: [] };
        },
        rowLabel: (r) => `Payment ${String(r.id || '').slice(0, 8)} (₹${r.amount || 0})`,
      },
    ],
  },
];

/**
 * External integrations inventory (connection-health indicators only — never data completeness %).
 */
export const EXTERNAL_INTEGRATIONS = [
  {
    id: 'int-supabase',
    name: 'Supabase',
    category: 'Backend, Auth, Realtime & Storage',
    status: INTEGRATION_STATUS.NOT_VERIFIED,
    detail: 'Verified at runtime via read-only query.',
  },
  {
    id: 'int-whatsapp',
    name: 'WhatsApp Business API',
    category: 'Webhook & Owner Notifications',
    status: INTEGRATION_STATUS.NOT_VERIFIED,
    detail: 'Edge Function secrets (WHATSAPP_API_URL / META_VERIFY_TOKEN) are server-side.',
  },
  {
    id: 'int-fcm',
    name: 'Firebase Cloud Messaging',
    category: 'Push Notifications (Calling)',
    status: INTEGRATION_STATUS.NOT_VERIFIED,
    detail: 'notify-incoming-call configured; send-fcm-notification missing in functions.',
  },
  {
    id: 'int-tally',
    name: 'Tally ERP',
    category: 'Ledger & Voucher Sync',
    status: INTEGRATION_STATUS.MANUAL,
    detail: 'Manual CSV/XLS/PDF import via /data/import.',
  },
  {
    id: 'int-open-meteo',
    name: 'Open-Meteo',
    category: 'Weather Forecast API',
    status: INTEGRATION_STATUS.CLIENT_ONLY,
    detail: 'Client-side REST forecast inside Shubh Labh Order App.',
  },
];

/**
 * Planned & legacy systems (strictly excluded from active app completion %).
 */
export const PLANNED_LEGACY_SYSTEMS = [
  {
    id: 'pl-production',
    name: 'Production Batch Management',
    classification: 'Planned / Incomplete',
    detail: 'Migration 260_sprint_SL_PRODUCTION_STATUS_01.sql exists; no connected production_batches UI.',
  },
  {
    id: 'pl-php-cms',
    name: 'ShubhLabhWebsite PHP CMS',
    classification: 'Legacy / External Hosting Unverified',
    detail: 'Standalone PHP/MySQL admin in ShubhLabhWebsite/public/admin/; superseded by CRM Website CMS.',
  },
  {
    id: 'pl-mobile-proto',
    name: 'Old Mobile Prototype (mobile/)',
    classification: 'Superseded',
    detail: 'Earlier com.anonymous.mobile Expo prototype replaced by mobileFieldStaff (Field Assist).',
  },
];

/**
 * Pure validation engine for one module.
 * Never returns 100% for empty datasets.
 */
export function assessModuleRecords({ moduleDef, rows = null, error = null }) {
  if (!moduleDef.table || error) {
    const errMsg = error?.message || '';
    const notConnected = !moduleDef.table || /does not exist|schema cache|PGRST205|42P01/i.test(errMsg);
    return {
      ...moduleDef,
      status: MODULE_STATUS.NOT_CONNECTED,
      totalChecked: 0,
      invalidCount: 0,
      missingCount: 0,
      reviewCount: 0,
      passedChecks: 0,
      totalMandatoryChecks: 0,
      completenessPct: null,
      issueSummary: notConnected
        ? 'Data source not connected or table not provisioned yet.'
        : `Access error: ${errMsg || 'Permission denied'}`,
      affectedRecords: [],
    };
  }

  const scopedRows = typeof moduleDef.filterRows === 'function' ? moduleDef.filterRows(rows || []) : rows || [];

  if (scopedRows.length === 0) {
    return {
      ...moduleDef,
      status: MODULE_STATUS.INCOMPLETE,
      totalChecked: 0,
      invalidCount: 0,
      missingCount: 1,
      reviewCount: 0,
      passedChecks: 0,
      totalMandatoryChecks: 1,
      completenessPct: 0,
      issueSummary: 'No records exist yet. Add initial records to complete this module.',
      affectedRecords: [],
    };
  }

  let missingCount = 0;
  let reviewCount = 0;
  let totalMandatoryChecks = 0;
  let passedChecks = 0;
  const affectedRecords = [];

  for (const row of scopedRows) {
    const { missing = [], review = [] } = moduleDef.validateRow ? moduleDef.validateRow(row) : { missing: [], review: [] };
    totalMandatoryChecks += 1;
    if (missing.length === 0) {
      passedChecks += 1;
    } else {
      missingCount += 1;
    }
    if (review.length > 0) {
      reviewCount += 1;
    }
    if (missing.length > 0 || review.length > 0) {
      if (affectedRecords.length < 15) {
        affectedRecords.push({
          label: moduleDef.rowLabel ? moduleDef.rowLabel(row) : String(row.id || ''),
          missing,
          review,
        });
      }
    }
  }

  const completenessPct = totalMandatoryChecks > 0 ? Math.round((passedChecks / totalMandatoryChecks) * 100) : 0;

  let status = MODULE_STATUS.COMPLETE;
  let issueSummary = `All ${scopedRows.length} checked records pass mandatory validation.`;

  if (missingCount > 0) {
    status = MODULE_STATUS.INCOMPLETE;
    issueSummary = `${missingCount} of ${scopedRows.length} records have missing mandatory fields.`;
  } else if (reviewCount > 0) {
    status = MODULE_STATUS.NEEDS_REVIEW;
    issueSummary = `${reviewCount} of ${scopedRows.length} records require review (duplicates, invalid format, or pending).`;
  }

  return {
    ...moduleDef,
    status,
    totalChecked: scopedRows.length,
    invalidCount: missingCount + reviewCount,
    missingCount,
    reviewCount,
    passedChecks,
    totalMandatoryChecks,
    completenessPct,
    issueSummary,
    affectedRecords,
  };
}

/**
 * Aggregates module assessments into an application-level summary.
 */
export function computeAppSummary(appDef, assessedModules = []) {
  const totalModules = assessedModules.length;
  const completeModules = assessedModules.filter((m) => m.status === MODULE_STATUS.COMPLETE).length;
  const incompleteModules = assessedModules.filter((m) => m.status === MODULE_STATUS.INCOMPLETE).length;
  const needsReviewModules = assessedModules.filter((m) => m.status === MODULE_STATUS.NEEDS_REVIEW).length;
  const notConnectedModules = assessedModules.filter((m) => m.status === MODULE_STATUS.NOT_CONNECTED).length;

  const assessedWithPct = assessedModules.filter((m) => typeof m.completenessPct === 'number');
  const completenessPct =
    assessedWithPct.length > 0
      ? Math.round(assessedWithPct.reduce((s, m) => s + m.completenessPct, 0) / assessedWithPct.length)
      : null;

  return {
    ...appDef,
    modules: assessedModules,
    totalModules,
    completeModules,
    incompleteModules,
    needsReviewModules,
    notConnectedModules,
    completenessPct,
  };
}

/**
 * Fetches live read-only assessment from Supabase (deduplicating table queries).
 */
export async function fetchAppExplorerAssessment(supabase, targetAppId = null) {
  const appsToAssess = targetAppId ? APP_CATALOG.filter((a) => a.id === targetAppId) : APP_CATALOG;

  const tableSpecs = new Map();
  for (const app of appsToAssess) {
    for (const mod of app.modules) {
      if (!mod.table) continue;
      if (!tableSpecs.has(mod.table)) {
        tableSpecs.set(mod.table, { table: mod.table, select: mod.select || '*', limit: mod.limit || 500 });
      }
    }
  }

  const tableResults = new Map();
  await Promise.all(
    [...tableSpecs.values()].map(async (spec) => {
      try {
        const { data, error } = await supabase.from(spec.table).select(spec.select).limit(spec.limit);
        tableResults.set(spec.table, { rows: data || [], error: error || null });
      } catch (err) {
        tableResults.set(spec.table, { rows: [], error: err });
      }
    })
  );

  return appsToAssess.map((app) => {
    const assessedModules = app.modules.map((mod) => {
      if (!mod.table) {
        return assessModuleRecords({ moduleDef: mod, rows: null, error: null });
      }
      const res = tableResults.get(mod.table) || { rows: [], error: new Error('Not queried') };
      return assessModuleRecords({ moduleDef: mod, rows: res.rows, error: res.error });
    });
    return computeAppSummary(app, assessedModules);
  });
}

/**
 * Checks live Supabase connectivity for External Integrations without fabricating server-side secret status.
 */
export async function fetchExternalIntegrations(supabase) {
  let supabaseStatus = INTEGRATION_STATUS.UNREACHABLE;
  let supabaseDetail = 'Could not reach Supabase.';
  try {
    const { error } = await supabase.from('app_users').select('id').limit(1);
    if (!error) {
      supabaseStatus = INTEGRATION_STATUS.CONNECTED;
      supabaseDetail = 'Authenticated read-only query succeeded.';
    } else {
      supabaseStatus = INTEGRATION_STATUS.DEGRADED;
      supabaseDetail = error.message || 'Query returned an error.';
    }
  } catch (err) {
    supabaseStatus = INTEGRATION_STATUS.UNREACHABLE;
    supabaseDetail = err?.message || 'Connection failed.';
  }

  return EXTERNAL_INTEGRATIONS.map((item) =>
    item.id === 'int-supabase'
      ? { ...item, status: supabaseStatus, detail: supabaseDetail }
      : item
  );
}
