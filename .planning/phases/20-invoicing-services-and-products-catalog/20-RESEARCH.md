# Phase 20: Customer Invoicing Services & Products Catalog — Research & Architecture Analysis

**Date:** 2026-11-14  
**Status:** Complete  
**Scope:** Invoicing catalog naming, dedicated/combined navigation, RBAC permission enforcement (View vs Edit), and API route security.

---

## 1. Executive Summary & Objective

In MailPlus ProspectPlus, the current page located at `/admin/services` is titled *"Service Line Items & Commission Catalog"* and labeled in the sidemenu as *"Service Commissions"*. This naming is misleading because this catalog is not just a commission calculator; it is the **authoritative list of billable services and line items used when creating and generating invoices for customers**.

Furthermore:
1. **Products Catalog Visibility:** Products currently exist as a tab inside `/admin/services?tab=products`, but lack first-class page and navigation presence. Users need a clear, dedicated experience for Products similar to Services, while retaining the convenient option to switch between both from a unified interface.
2. **RBAC Permission Granularity:**
   - **View & Sidemenu Access:** Must be restricted to `admins`, `superadmins`, `finance`, and `finance managers`.
   - **Edit & Management Access:** Must be restricted **strictly** to `admins`, `superadmins`, and `finance managers`. Users with the `finance` role must have **read-only** visibility and cannot create, modify, import, or toggle services or products.

---

## 2. Current Codebase Analysis

### 2.1 Existing Routes & Components
- **Page Route:** `src/app/admin/services/page.tsx`
  - Currently renders a tabbed view switching between `<ServiceLineItemsManager />` and `<ProductsCatalogManager />`.
  - Accessible via `canAccessAccountingAndFinance(...)`.
- **Services Manager Component:** `src/components/admin/service-line-items-manager.tsx`
  - Manages items in Firestore collection `services`.
  - Displays list of services, categories (Postal, Courier, Ancillary Extras, Pickups, etc.), base prices, GST status, and franchise commission models.
  - Used by customer invoice generation: `src/components/create-invoice-dialog.tsx`, `src/components/manage-services-dialog.tsx`, and `src/components/invoice-details-dialog.tsx`.
- **Products Manager Component:** `src/components/admin/products-catalog-manager.tsx`
  - Manages items in Firestore collection `products`.
  - Manages delivery speeds, price plans, carrier mappings, and product margin/commission rules.
- **Dedicated Products Route:**
  - Currently does **not** exist (`src/app/admin/products/page.tsx` is missing). Users reach it only via `/admin/services?tab=products` or links in `src/app/admin/data/page.tsx`.

### 2.2 API Endpoints
- `src/app/api/admin/services/route.ts` & `src/app/api/admin/services/[id]/route.ts`:
  - `GET`: Reads services from Firestore `services`.
  - `POST` / `PUT` / `DELETE`: Modifies service records.
  - Current auth check: Uses loose `allowedRoles` array including `finance`, allowing `finance` users to mutate records.
- `src/app/api/admin/products/route.ts` & `src/app/api/admin/products/[id]/route.ts`:
  - `GET`: Reads products from Firestore `products`.
  - `POST` / `PUT` / `DELETE`: Modifies products.
  - Current auth check: Also allows broad roles including `finance`, `operations`, etc.

### 2.3 Navigation & Sidemenu (`src/app/app-layout.tsx`)
- Appears under the "Finance & Accounting" section:
  - Line 1213: `financeItems.push({ href: '/admin/services', label: 'Service Commissions', icon: Package });`
  - Line 2125: `<Link href="/admin/services"><span>Service Commissions</span></Link>`
  - Line 3314: `<Link href="/admin/services"><span>Services &amp; Commissions</span></Link>`
  - Header route mapping (Line 4040): `if (path === '/admin/services') return 'Service Commissions & GL';`

---

## 3. RBAC Requirements & Role Matrix

| User Role | Sidemenu Visibility | Can View Services & Products | Can Add / Edit / Delete / Import |
| :--- | :---: | :---: | :---: |
| **SuperAdmin** | Yes | Yes | **Yes** |
| **Admin** | Yes | Yes | **Yes** |
| **Finance Manager** | Yes | Yes | **Yes** |
| **Finance** | Yes | Yes | **No (Read-Only)** |
| **Franchisee / User / Sales / Others** | No | No (Redirect to /leads) | **No** |

### Key Distinction:
`finance` users can view prices, GL codes, commission rates, and product details to support customer invoicing questions and ledger reconciliations. However, only `admins`, `superadmins`, and `finance managers` have authorization to alter pricing, commission rates, or create/delete line items.

---

## 4. Architectural Decisions

### Decision 1: Naming & Navigation Model
- **Primary Labels:**
  - Services: **"Invoicing Services"** (Full title: *"Customer Invoicing Services Catalog"*)
  - Products: **"Invoicing Products"** (Full title: *"Customer Invoicing Products Catalog"*)
- **Combined Page + Dedicated Routing:**
  - Both `/admin/services` and `/admin/products` routes will be active.
  - Navigating to `/admin/services` displays the Invoicing Services view (with a tab switcher to Products).
  - Navigating to `/admin/products` displays the Invoicing Products view (with a tab switcher to Services).
  - Sidemenu provides direct access under **Finance & Accounting**:
    - **Invoicing Services** (`/admin/services`)
    - **Invoicing Products** (`/admin/products`)
  - Subtitle on both pages explicitly describes their role in customer invoicing: *"Authoritative master catalog of billable services and line items used for customer invoicing and revenue splits."*

### Decision 2: Permission Helpers in `src/lib/lead-permissions.ts`
- Introduce `canManageInvoicingCatalog(userProfile, isSuperAdmin, fallbackUid)`:
  - Checks for `admin`, `superadmin`, `super admin`, `super_admin`, `super user`, `finance manager`, `finanace manager`.
- Keep `canAccessAccountingAndFinance(...)` for view permissions (which already covers `admins, superadmins, finance, finance managers`).

### Decision 3: UI Read-Only State for `finance` Role
- Pass `canEdit = canManageInvoicingCatalog(userProfile, isSuperAdmin, user?.uid)` into both `ServiceLineItemsManager` and `ProductsCatalogManager`.
- When `canEdit === false`:
  - Hide or disable "New Service Line Item" / "New Product" buttons.
  - Hide or disable "Bulk Import CSV" buttons.
  - Disable "Edit" action buttons in tables, showing a tooltip: *"Editing requires Admin or Finance Manager permissions."*
  - Disable status toggle switches (`isActive`).
  - Disable commission matrix override edits.
  - Display a clean banner/badge at the top of the manager: *"Read-Only View — Editing restricted to Finance Managers & Admins."*

### Decision 4: Backend API Security Hardening
- Create helper `checkCatalogEditAuth(requestorUid: string): Promise<boolean>` in `services` and `products` route files.
- Reject any mutating request (`POST`, `PUT`, `DELETE`) with `403 Forbidden` if `requestorUid` does not have `admin`, `superadmin`, or `finance manager` role.
- Allow `GET` requests for anyone passing `checkCatalogViewAuth(requestorUid)`.

---

## 5. UI/UX Rules Adherence
- Page background must strictly use `#d0dfcd` (MailPlus sage green).
- Cards, dialogs, and tables must use crisp white `#ffffff` surfaces.
- Table filters and dropdowns must be searchable and sorted alphabetically where applicable.

