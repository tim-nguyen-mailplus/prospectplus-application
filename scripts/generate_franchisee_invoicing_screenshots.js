const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT_DIR = path.join(__dirname, '../docs/images');
if (!fs.existsSync(OUT_DIR)) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
}

const COMMON_STYLES = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&family=JetBrains+Mono:wght@400;500;600;700&display=swap');
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background-color: #d0dfcd;
    color: #0f172a;
    -webkit-font-smoothing: antialiased;
  }
  .mono { font-family: 'JetBrains Mono', monospace; }
  .callout {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border-radius: 9999px;
    background: #ef4444;
    color: #ffffff;
    font-weight: 800;
    font-size: 12px;
    border: 2px solid #ffffff;
    box-shadow: 0 3px 8px rgba(239, 68, 68, 0.55);
    z-index: 50;
    flex-shrink: 0;
  }
`;

// 1. Screenshot 1: Customer Invoicing Hub
const HTML_STEP_1 = `
<!DOCTYPE html>
<html>
<head>
<style>
  ${COMMON_STYLES}
  .app-shell {
    display: flex;
    min-height: 760px;
    background: #d0dfcd;
  }
  .sidebar {
    width: 230px;
    background: #095c7b;
    color: #ffffff;
    padding: 18px 14px;
    display: flex;
    flex-direction: column;
    gap: 18px;
    flex-shrink: 0;
  }
  .brand-box {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 8px 14px;
    border-bottom: 1px solid rgba(255,255,255,0.12);
  }
  .brand-logo {
    background: #eaf143;
    color: #095c7b;
    font-weight: 900;
    font-size: 15px;
    padding: 4px 8px;
    border-radius: 6px;
  }
  .brand-title {
    font-weight: 800;
    font-size: 14px;
    letter-spacing: -0.02em;
  }
  .nav-group-label {
    font-size: 11px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: rgba(255,255,255,0.75);
    padding: 0 8px;
    margin-bottom: 6px;
  }
  .nav-item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px 10px;
    border-radius: 8px;
    font-size: 12.5px;
    font-weight: 500;
    color: rgba(255,255,255,0.85);
    margin-bottom: 3px;
  }
  .nav-item.active {
    background: #eaf143;
    color: #095c7b;
    font-weight: 800;
    box-shadow: 0 2px 6px rgba(0,0,0,0.15);
  }
  .main-area {
    flex: 1;
    padding: 20px 24px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .hero-banner {
    background: linear-gradient(90deg, #095c7b 0%, #127fa8 100%);
    border-radius: 16px;
    padding: 20px 24px;
    color: white;
    display: flex;
    align-items: center;
    justify-content: space-between;
    box-shadow: 0 8px 20px rgba(9, 92, 123, 0.14);
  }
  .badge-yellow {
    background: #eaf143;
    color: #095c7b;
    font-weight: 700;
    font-size: 11px;
    padding: 3px 9px;
    border-radius: 6px;
  }
  .badge-glass {
    background: rgba(255,255,255,0.16);
    color: #ffffff;
    border: 1px solid rgba(255,255,255,0.25);
    font-size: 11px;
    font-weight: 500;
    padding: 3px 9px;
    border-radius: 6px;
  }
  .badge-amber-glass {
    background: rgba(251, 191, 36, 0.22);
    color: #fef3c7;
    border: 1px solid rgba(252, 211, 77, 0.35);
    font-size: 11px;
    font-weight: 500;
    padding: 3px 9px;
    border-radius: 6px;
  }
  .controls-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }
  .month-switcher {
    display: flex;
    align-items: center;
    background: rgba(255,255,255,0.12);
    border: 1px solid rgba(255,255,255,0.24);
    border-radius: 10px;
    padding: 6px 10px;
    gap: 8px;
    font-size: 11.5px;
    font-weight: 700;
    white-space: nowrap;
  }
  .btn-white {
    background: #ffffff;
    color: #095c7b;
    font-weight: 700;
    font-size: 11.5px;
    padding: 7px 12px;
    border-radius: 8px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
    box-shadow: 0 2px 4px rgba(0,0,0,0.08);
  }
  .btn-yellow {
    background: #eaf143;
    color: #095c7b;
    font-weight: 800;
    font-size: 11.5px;
    padding: 7px 12px;
    border-radius: 8px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
    box-shadow: 0 2px 6px rgba(0,0,0,0.12);
  }
  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 14px;
  }
  .card {
    background: #ffffff;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
    padding: 16px;
    box-shadow: 0 1px 3px rgba(0,0,0,0.04);
  }
  .card.active-ring {
    border: 1.5px solid #095c7b;
    box-shadow: 0 0 0 3px rgba(9, 92, 123, 0.12);
  }
  .kpi-label {
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #64748b;
  }
  .kpi-val {
    font-size: 24px;
    font-weight: 800;
    margin-top: 4px;
    color: #1e293b;
  }
  .kpi-sub {
    font-size: 11px;
    color: #64748b;
    margin-top: 2px;
  }
  .filter-card {
    background: #ffffff;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
    overflow: hidden;
  }
  .filter-header {
    background: #f8fafc;
    padding: 10px 16px;
    border-bottom: 1px solid #f1f5f9;
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .filter-grid {
    padding: 14px 16px;
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    gap: 12px;
  }
  .field-label {
    font-size: 11px;
    font-weight: 600;
    color: #334155;
    margin-bottom: 5px;
    display: block;
  }
  .fake-input {
    height: 34px;
    border: 1px solid #e2e8f0;
    border-radius: 7px;
    padding: 0 10px;
    font-size: 11.5px;
    color: #334155;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: #ffffff;
  }
  .fake-input.locked {
    background: #f8fafc;
    color: #475569;
    font-weight: 600;
  }
  .table-card {
    background: #ffffff;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
    overflow: hidden;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th {
    background: #f8fafc;
    text-align: left;
    padding: 10px 14px;
    font-size: 11px;
    font-weight: 700;
    color: #475569;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    border-bottom: 1px solid #e2e8f0;
  }
  td {
    padding: 11px 14px;
    border-bottom: 1px solid #f1f5f9;
    font-size: 12px;
    vertical-align: middle;
  }
  .row-invoiced {
    background: rgba(236, 253, 245, 0.45);
  }
  .id-pill {
    font-family: 'JetBrains Mono', monospace;
    font-weight: 700;
    font-size: 11px;
    background: #f1f5f9;
    border: 1px solid #e2e8f0;
    padding: 2px 7px;
    border-radius: 5px;
    color: #1e293b;
  }
  .status-invoiced {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background: #d1fae5;
    color: #065f46;
    border: 1px solid #6ee7b7;
    font-size: 11px;
    font-weight: 700;
    padding: 3px 8px;
    border-radius: 6px;
  }
  .status-pending {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background: #fffbeb;
    color: #92400e;
    border: 1px solid #fde68a;
    font-size: 11px;
    font-weight: 600;
    padding: 3px 8px;
    border-radius: 6px;
  }
  .btn-create {
    background: #095c7b;
    color: #ffffff;
    font-size: 11.5px;
    font-weight: 600;
    padding: 6px 12px;
    border-radius: 7px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .btn-view {
    background: #ecfdf5;
    color: #064e3b;
    border: 1px solid #6ee7b7;
    font-size: 11.5px;
    font-weight: 600;
    padding: 6px 12px;
    border-radius: 7px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
</style>
</head>
<body>
  <div class="app-shell">
    <!-- Left Sidebar -->
    <div class="sidebar">
      <div class="brand-box">
        <span class="brand-logo">MP</span>
        <div>
          <div class="brand-title">ProspectPlus</div>
          <div style="font-size: 10px; color: rgba(255,255,255,0.65);">Franchisee Portal</div>
        </div>
      </div>
      <div>
        <div class="nav-group-label">Franchise Workspace</div>
        <div class="nav-item">🏠 Franchisee Home</div>
        <div class="nav-item">🎯 Territory Leads</div>
        <div class="nav-item">⭐ Signed Customers</div>
        <div class="nav-item active" style="justify-content: space-between;">
          <span>💲 Customer Invoicing</span>
          <span class="callout">1</span>
        </div>
        <div class="nav-item">🏪 My Franchise</div>
      </div>
    </div>

    <!-- Main Content -->
    <div class="main-area">
      <!-- Top Hero Banner -->
      <div class="hero-banner">
        <div style="max-width: 620px;">
          <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px;">
            <span class="badge-yellow">Franchisee Invoicing Portal</span>
            <span class="badge-glass">Billing Period: September 2026</span>
            <span class="badge-amber-glass">🕒 Auto-selected previous month (1st 2 weeks of month)</span>
          </div>
          <h1 style="font-size: 24px; font-weight: 800; letter-spacing: -0.02em; margin-bottom: 6px;">
            Customer Invoicing — September 2026
          </h1>
          <p style="font-size: 12.5px; color: rgba(255,255,255,0.88); line-height: 1.45;">
            Review signed customers requiring invoicing for <strong>September 2026</strong>. Once an invoice is submitted for a customer, it is locked. When finished, click <strong>Complete Invoicing</strong> to reconcile uninvoiced accounts and notify Accounts.
          </p>
        </div>

        <div class="controls-row">
          <div class="btn-white">
            <span>▶ Continue Invoicing Queue</span>
            <span class="callout">3</span>
          </div>
          <div class="btn-yellow">
            <span>✉️ Complete Invoicing for September 2026</span>
            <span class="callout">4</span>
          </div>
          <div style="background: rgba(255,255,255,0.12); border: 1px solid rgba(255,255,255,0.22); color: #ffffff; padding: 7px 12px; border-radius: 9px; font-size: 11.5px; font-weight: 600;">
            ⬇ Export CSV
          </div>
          <div style="background: rgba(255,255,255,0.12); border: 1px solid rgba(255,255,255,0.22); color: #ffffff; padding: 7px 12px; border-radius: 9px; font-size: 11.5px; font-weight: 600;">
            ↻ Refresh
          </div>
        </div>
      </div>

      <!-- Mandatory Monthly Completion 3-Step Banner -->
      <div style="background: #ffffff; border: 1px solid #fcd34d; border-left: 5px solid #f59e0b; border-radius: 14px; padding: 14px 18px; display: flex; align-items: center; justify-content: space-between; gap: 16px; box-shadow: 0 2px 6px rgba(0,0,0,0.03);">
        <div style="display: flex; align-items: center; gap: 12px; flex: 1;">
          <div style="width: 36px; height: 36px; border-radius: 10px; background: #fef3c7; color: #b45309; display: flex; align-items: center; justify-content: center; font-size: 16px; flex-shrink: 0;">⚠️</div>
          <div style="flex: 1;">
            <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px;">
              <span style="background: #f59e0b; color: #ffffff; font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 5px; text-transform: uppercase;">Monthly Process In Progress</span>
              <span style="font-size: 11.5px; color: #64748b;">Territory: <strong style="color: #0f172a;">Waterloo Alexandria</strong></span>
            </div>
            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px;">
              <div style="background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 8px; padding: 6px 10px; display: flex; align-items: center; gap: 8px; font-size: 11px;">
                <span style="width: 20px; height: 20px; border-radius: 99px; background: #095c7b; color: #fff; font-weight: 800; display: flex; align-items: center; justify-content: center; font-size: 10px;">1</span>
                <div><strong style="color: #0c4a6e;">Invoice Customers</strong><div style="color: #0369a1; font-size: 10px;">14 / 28 invoiced</div></div>
              </div>
              <div style="background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 6px 10px; display: flex; align-items: center; gap: 8px; font-size: 11px;">
                <span style="width: 20px; height: 20px; border-radius: 99px; background: #f59e0b; color: #fff; font-weight: 800; display: flex; align-items: center; justify-content: center; font-size: 10px;">2</span>
                <div><strong style="color: #78350f;">Reconcile Uninvoiced</strong><div style="color: #b45309; font-size: 10px;">14 remaining to review</div></div>
              </div>
              <div style="background: #fff1f2; border: 1px solid #fecdd3; border-radius: 8px; padding: 6px 10px; display: flex; align-items: center; gap: 8px; font-size: 11px;">
                <span style="width: 20px; height: 20px; border-radius: 99px; background: #e11d48; color: #fff; font-weight: 800; display: flex; align-items: center; justify-content: center; font-size: 10px;">3</span>
                <div><strong style="color: #881337;">Mark Month Completed</strong><div style="color: #be123c; font-size: 10px;">Required for Accounts</div></div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 4 KPI Cards -->
      <div class="kpi-grid">
        <div class="card active-ring">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <div>
              <div class="kpi-label">Signed Customers</div>
              <div class="kpi-val">28</div>
              <div class="kpi-sub">Active signed accounts</div>
            </div>
            <div style="width: 42px; height: 42px; border-radius: 10px; background: #eff6ff; color: #095c7b; display: flex; align-items: center; justify-content: center; font-size: 18px; font-weight: 800;">🏢</div>
          </div>
        </div>

        <div class="card">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <div>
              <div class="kpi-label" style="color: #b45309;">Needs Invoicing (September 2026)</div>
              <div class="kpi-val" style="color: #d97706;">14</div>
              <div class="kpi-sub">Click to filter pending customers</div>
            </div>
            <span class="callout">5</span>
          </div>
        </div>

        <div class="card">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <div>
              <div class="kpi-label" style="color: #047857;">Invoiced (September 2026)</div>
              <div style="display: flex; align-items: baseline; gap: 6px;">
                <span class="kpi-val" style="color: #059669;">14</span>
                <span style="font-size: 12px; font-weight: 700; color: #047857;">($6,842.50)</span>
              </div>
              <div class="kpi-sub">Submitted & locked for period</div>
            </div>
            <div style="width: 42px; height: 42px; border-radius: 10px; background: #ecfdf5; color: #059669; display: flex; align-items: center; justify-content: center; font-size: 18px; font-weight: 800;">✓</div>
          </div>
        </div>

        <div class="card">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <div>
              <div class="kpi-label">Franchise Territory</div>
              <div class="kpi-val" style="font-size: 18px; margin-top: 6px;">Waterloo Alexandria</div>
              <div class="kpi-sub">50% invoiced for September 2026</div>
            </div>
            <div style="width: 42px; height: 42px; border-radius: 10px; background: #f0f9ff; color: #095c7b; display: flex; align-items: center; justify-content: center; font-size: 18px;">🏪</div>
          </div>
          <div style="margin-top: 10px; height: 6px; background: #f1f5f9; border-radius: 999px; overflow: hidden;">
            <div style="width: 50%; height: 100%; background: #10b981; border-radius: 999px;"></div>
          </div>
        </div>
      </div>

      <!-- Filter Bar -->
      <div class="filter-card">
        <div class="filter-header">
          <div style="font-size: 13px; font-weight: 700; color: #1e293b; display: flex; align-items: center; gap: 8px;">
            <span>⚙️ Filter Signed Customers & Billing Status</span>
          </div>
          <div style="display: flex; align-items: center; gap: 8px;">
            <div style="display: flex; gap: 6px; font-size: 11px; background: #ffffff; border: 1px solid #e2e8f0; padding: 3px; border-radius: 8px;">
              <span style="background: #095c7b; color: white; padding: 3px 9px; border-radius: 5px; font-weight: 600;">All (28)</span>
              <span style="color: #475569; padding: 3px 9px; font-weight: 600;">Needs Invoicing (14)</span>
              <span style="color: #475569; padding: 3px 9px; font-weight: 600;">Invoiced (14)</span>
            </div>
            <span style="background: #095c7b; color: #ffffff; padding: 5px 11px; border-radius: 7px; font-size: 11px; font-weight: 700;">✓ Apply Filters</span>
          </div>
        </div>
        <div class="filter-grid" style="grid-template-columns: repeat(7, 1fr);">
          <div>
            <span class="field-label" style="display:flex; align-items:center; gap:5px;">📅 Billing Month <span class="callout" style="width:18px; height:18px; font-size:10px;">2</span></span>
            <div class="fake-input" style="padding: 0 6px;"><span>‹</span><span style="font-weight:700; color:#095c7b;">Sep 2026</span><span>›</span></div>
          </div>
          <div>
            <span class="field-label">Franchisee</span>
            <div class="fake-input locked"><span>Waterloo Alexandria (28)</span><span>🔒</span></div>
          </div>
          <div>
            <span class="field-label">Select Customer</span>
            <div class="fake-input"><span>All Customers (28)</span><span>▾</span></div>
          </div>
          <div>
            <span class="field-label">Search Customer Name</span>
            <div class="fake-input"><span style="color:#94a3b8;">🔍 Type customer name...</span></div>
          </div>
          <div>
            <span class="field-label">Company ID / NetSuite ID</span>
            <div class="fake-input"><span style="color:#94a3b8;">🔍 e.g. 10425...</span></div>
          </div>
          <div>
            <span class="field-label">September 2026 Status</span>
            <div class="fake-input"><span>All Signed (28)</span><span>▾</span></div>
          </div>
          <div>
            <span class="field-label">Invoice Type</span>
            <div class="fake-input"><span>All Types ($6,842.50)</span><span>▾</span></div>
          </div>
        </div>
      </div>

      <!-- Signed Customers Table -->
      <div class="table-card">
        <div style="padding: 14px 16px; border-bottom: 1px solid #f1f5f9; display: flex; justify-content: space-between; align-items: center;">
          <div>
            <div style="font-size: 15px; font-weight: 800; color: #1e293b;">
              Signed Customers — September 2026 <span style="background:#f1f5f9; color:#334155; font-size:12px; padding:2px 8px; border-radius:99px; margin-left:6px;">28</span>
            </div>
            <div style="font-size: 11.5px; color: #64748b; margin-top: 2px;">
              Customers invoiced for September 2026 are locked from editing. Click any pending customer to open the invoicing workbench.
            </div>
          </div>
        </div>
        <table>
          <thead>
            <tr>
              <th>Company ID</th>
              <th>Company Name & Suburb</th>
              <th>Franchisee</th>
              <th>Services Configured</th>
              <th>September 2026 Status</th>
              <th>Last Invoice</th>
              <th style="text-align: right;">Action</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><span class="id-pill">71189402</span></td>
              <td>
                <div style="font-weight: 700; color: #0f172a; font-size: 13px;">Apex Architectural Glazing Pty Ltd</div>
                <div style="font-size: 11px; color: #64748b;">Alexandria, NSW • <span class="mono" style="font-size:10px;">ABN: 48 112 904 321</span></div>
              </td>
              <td><span style="background:#f0f9ff; color:#075985; border:1px solid #bae6fd; font-size:11px; font-weight:600; padding:2px 8px; border-radius:6px;">Waterloo Alexandria</span></td>
              <td>
                <div style="margin-bottom:3px;"><span style="background:#f0fdfa; color:#0f766e; border:1px solid #99f6e4; font-size:10px; font-weight:700; padding:1px 6px; border-radius:4px;">🔖 Template Saved</span></div>
                <span style="background:#f1f5f9; color:#334155; font-size:11px; padding:2px 6px; border-radius:4px; font-weight:500;">AMPO ($16.50)</span>
                <span style="background:#f1f5f9; color:#334155; font-size:11px; padding:2px 6px; border-radius:4px; font-weight:500;">PMPO ($16.50)</span>
              </td>
              <td>
                <div style="display:flex; flex-direction:column; align-items:flex-start; gap:4px;">
                  <span class="status-pending">🕒 Needs Invoicing</span>
                  <span style="background:#eef2ff; color:#3730a3; border:1px solid #c7d2fe; font-size:10px; font-weight:700; padding:2px 7px; border-radius:5px;">📦 MP Products: $145.00 (INV-409112)</span>
                </div>
              </td>
              <td>
                <div class="mono" style="font-size:11px; font-weight:700; color:#095c7b;">🧾 INV-398104</div>
                <div style="font-size:10.5px; color:#64748b;">31/08/2026 • <strong>$785.40</strong></div>
              </td>
              <td style="text-align: right;">
                <div style="display:inline-flex; align-items:center; gap:6px;">
                  <span class="callout">6</span>
                  <span class="btn-create"><span style="color:#eaf143;">⊕</span> Create Invoice</span>
                </div>
              </td>
            </tr>
            <tr class="row-invoiced">
              <td><span class="id-pill">71184119</span></td>
              <td>
                <div style="font-weight: 700; color: #0f172a; font-size: 13px;">Botany Bay Medical Supplies</div>
                <div style="font-size: 11px; color: #64748b;">Waterloo, NSW • <span class="mono" style="font-size:10px;">ABN: 61 098 221 890</span></div>
              </td>
              <td><span style="background:#f0f9ff; color:#075985; border:1px solid #bae6fd; font-size:11px; font-weight:600; padding:2px 8px; border-radius:6px;">Waterloo Alexandria</span></td>
              <td>
                <div style="margin-bottom:3px;"><span style="background:#f0fdfa; color:#0f766e; border:1px solid #99f6e4; font-size:10px; font-weight:700; padding:1px 6px; border-radius:4px;">🔖 Template Saved</span></div>
                <span style="background:#f1f5f9; color:#334155; font-size:11px; padding:2px 6px; border-radius:4px; font-weight:500;">AMPO ($18.00)</span>
                <span style="background:#f1f5f9; color:#334155; font-size:11px; padding:2px 6px; border-radius:4px; font-weight:500;">D2D ($22.00)</span>
              </td>
              <td>
                <span class="status-invoiced">🔒 Invoiced (INV-409281)</span>
                <div style="font-size:11px; font-weight:700; color:#047857; margin-top:2px;">$948.20 • Service</div>
              </td>
              <td>
                <div class="mono" style="font-size:11px; font-weight:700; color:#095c7b;">🧾 INV-409281</div>
                <div style="font-size:10.5px; color:#64748b;">30/09/2026 • <strong>$948.20</strong></div>
              </td>
              <td style="text-align: right;">
                <span class="btn-view">👁 View Submitted</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</body>
</html>
`;

// 2. Screenshot 2: Top Queue Command Bar & Sequential Customer Switcher Popover
const HTML_STEP_2 = `
<!DOCTYPE html>
<html>
<head>
<style>
  ${COMMON_STYLES}
  body { background: #d0dfcd; padding: 0; }
  .topbar {
    background: #ffffff;
    border-bottom: 1px solid #e2e8f0;
    padding: 12px 24px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    box-shadow: 0 2px 6px rgba(0,0,0,0.04);
  }
  .queue-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    background: #f1f5f9;
    border: 1px solid #e2e8f0;
    padding: 5px;
    border-radius: 12px;
  }
  .q-btn {
    height: 34px;
    padding: 0 10px;
    border-radius: 8px;
    font-size: 12px;
    font-weight: 600;
    color: #334155;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
    background: transparent;
  }
  .q-selector {
    height: 34px;
    padding: 0 12px;
    border-radius: 8px;
    background: #ffffff;
    border: 1px solid #cbd5e1;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    font-weight: 700;
    color: #0f172a;
    white-space: nowrap;
    box-shadow: 0 1px 2px rgba(0,0,0,0.05);
  }
  .q-next-uninv {
    height: 34px;
    padding: 0 12px;
    border-radius: 8px;
    background: #ffffff;
    border: 1px solid #bae6fd;
    color: #095c7b;
    font-size: 12px;
    font-weight: 700;
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .q-autonext {
    height: 34px;
    padding: 0 10px;
    border-radius: 8px;
    background: #059669;
    border: 1px solid #047857;
    color: #ffffff;
    font-size: 11.5px;
    font-weight: 700;
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .popover-wrap {
    margin: 14px auto 0;
    width: 390px;
    background: #ffffff;
    border: 1px solid #cbd5e1;
    border-radius: 12px;
    padding: 12px;
    box-shadow: 0 14px 30px rgba(15, 23, 42, 0.16);
  }
  .tab-strip {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    background: #f1f5f9;
    padding: 3px;
    border-radius: 8px;
    margin: 8px 0;
    font-size: 11px;
    font-weight: 700;
    text-align: center;
  }
  .q-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 10px;
    border-radius: 8px;
    font-size: 12px;
    border-bottom: 1px solid #f8fafc;
  }
  .q-item.current {
    background: rgba(9, 92, 123, 0.1);
    color: #095c7b;
    font-weight: 700;
  }
</style>
</head>
<body>
  <div class="topbar">
    <div style="display: flex; align-items: center; gap: 14px;">
      <div style="display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 700; color: #1e293b; background: #f8fafc; border: 1px solid #e2e8f0; padding: 6px 10px; border-radius: 8px;">
        <span>← Customer Invoicing</span>
        <span class="callout">1</span>
      </div>
      <div>
        <div style="display: flex; align-items: center; gap: 8px;">
          <span style="font-size: 16px; font-weight: 800; color: #0f172a;">Apex Architectural Glazing Pty Ltd</span>
          <span style="background: rgba(9,92,123,0.1); color: #095c7b; border: 1px solid rgba(9,92,123,0.28); font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 6px;">September 2026</span>
        </div>
        <div style="font-size: 11px; color: #64748b; margin-top: 2px;">
          Customer ID: <strong class="mono" style="color:#334155;">71189402</strong> • Territory: <strong style="color:#334155;">MailPlus Waterloo Alexandria</strong> • State: <strong style="color:#334155;">NSW</strong>
        </div>
      </div>
    </div>

    <!-- Center Queue Switcher -->
    <div class="queue-bar">
      <div class="q-btn">‹ Prev</div>
      <div class="q-selector">
        <span class="mono" style="background:#f1f5f9; color:#475569; font-size:10.5px; padding:2px 6px; border-radius:4px;">3/28</span>
        <span>Apex Architectural Glazing Pty Ltd</span>
        <span style="color:#94a3b8;">▴▾</span>
        <span class="callout">2</span>
      </div>
      <div class="q-btn">Next ›</div>
      <div class="q-next-uninv">
        <span>⏭ Next Uninvoiced</span>
        <span class="callout">3</span>
      </div>
      <div class="q-autonext">
        <span style="color:#eaf143;">⚡</span>
        <span>Auto-Next</span>
        <span class="mono" style="background:rgba(6,78,59,0.7); color:#eaf143; font-size:10px; padding:1px 5px; border-radius:4px;">ON</span>
        <span class="callout">4</span>
      </div>
    </div>

    <!-- Right Submit -->
    <div style="display: flex; align-items: center; gap: 8px;">
      <div style="border: 1px solid #e2e8f0; background: #ffffff; color: #475569; font-size: 12px; font-weight: 600; padding: 7px 12px; border-radius: 8px;">↺ Reset Defaults</div>
      <div style="background: #095c7b; color: #ffffff; font-size: 12px; font-weight: 700; padding: 7px 14px; border-radius: 8px; display: inline-flex; align-items: center; gap: 6px;">
        <span style="color:#eaf143;">✨</span> Submit Invoice ($817.19 AUD)
      </div>
    </div>
  </div>

  <!-- Open Customer Switcher Popover -->
  <div class="popover-wrap">
    <div style="display: flex; justify-content: space-between; font-size: 11.5px;">
      <span style="font-weight: 700; color: #1e293b;">Queue Progress: 14/28 Invoiced</span>
      <span class="mono" style="font-weight: 700; color: #047857;">50%</span>
    </div>
    <div class="tab-strip">
      <div style="background: #ffffff; color: #0f172a; padding: 5px; border-radius: 6px; box-shadow: 0 1px 2px rgba(0,0,0,0.06);">All (28)</div>
      <div style="color: #64748b; padding: 5px;">Pending (14)</div>
      <div style="color: #64748b; padding: 5px;">Done (14)</div>
    </div>
    <div style="border: 1px solid #e2e8f0; background: #f8fafc; border-radius: 7px; padding: 6px 10px; font-size: 11.5px; color: #94a3b8; margin-bottom: 8px;">
      🔍 Jump to customer name or ID...
    </div>
    <div>
      <div class="q-item">
        <div>
          <div style="font-weight: 600; color: #334155;">1. A1 Custom Print & Signage</div>
          <div class="mono" style="font-size: 10px; color: #94a3b8;">#71182010</div>
        </div>
        <span style="background:#d1fae5; color:#065f46; border:1px solid #a7f3d0; font-size:10px; font-weight:700; padding:2px 7px; border-radius:99px;">✓ Invoiced</span>
      </div>
      <div class="q-item">
        <div>
          <div style="font-weight: 600; color: #334155;">2. Alexandria Veterinary Hospital</div>
          <div class="mono" style="font-size: 10px; color: #94a3b8;">#71183920</div>
        </div>
        <span style="background:#d1fae5; color:#065f46; border:1px solid #a7f3d0; font-size:10px; font-weight:700; padding:2px 7px; border-radius:99px;">✓ Invoiced</span>
      </div>
      <div class="q-item current">
        <div>
          <div style="font-weight: 800; color: #095c7b;">3. Apex Architectural Glazing Pty Ltd</div>
          <div class="mono" style="font-size: 10px; color: #095c7b;">#71189402</div>
        </div>
        <span style="background:#fffbeb; color:#b45309; border:1px solid #fde68a; font-size:10px; font-weight:700; padding:2px 7px; border-radius:99px;">Pending</span>
      </div>
      <div class="q-item">
        <div>
          <div style="font-weight: 600; color: #334155;">4. Atlas Coffee Roasters</div>
          <div class="mono" style="font-size: 10px; color: #94a3b8;">#71190115</div>
        </div>
        <span style="background:#fffbeb; color:#b45309; border:1px solid #fde68a; font-size:10px; font-weight:700; padding:2px 7px; border-radius:99px;">Pending</span>
      </div>
    </div>
    <div style="margin-top: 8px; padding-top: 8px; border-top: 1px solid #f1f5f9; display: flex; justify-content: space-between; align-items: center; font-size: 10.5px; color: #64748b;">
      <span>Shortcuts: <strong>Alt+←/→</strong> • <strong>Alt+N</strong></span>
      <span style="background:#d1fae5; color:#065f46; border:1px solid #a7f3d0; padding:2px 8px; border-radius:99px; font-weight:700;">⚡ Auto-Advance: ON</span>
    </div>
  </div>
</body>
</html>
`;

// 3. Screenshot 3: Customer Information, Saved Address Switcher & Billing Period Cards
const HTML_STEP_3 = `
<!DOCTYPE html>
<html>
<head>
<style>
  ${COMMON_STYLES}
  body { background: #d0dfcd; padding: 20px; }
  .card {
    background: #ffffff;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
    padding: 18px;
    box-shadow: 0 1px 3px rgba(0,0,0,0.05);
    margin-bottom: 16px;
  }
  .section-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding-bottom: 10px;
    margin-bottom: 14px;
    border-bottom: 1px solid #f1f5f9;
  }
  .section-title {
    font-size: 12px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #1e293b;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .lbl {
    font-size: 11.5px;
    font-weight: 600;
    color: #334155;
    margin-bottom: 5px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .inp {
    height: 34px;
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    padding: 0 10px;
    font-size: 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: #ffffff;
    color: #0f172a;
  }
  .inp.locked {
    background: #f1f5f9;
    color: #475569;
    font-weight: 600;
  }
</style>
</head>
<body>
  <!-- Card 1: Customer Information -->
  <div class="card">
    <div class="section-head">
      <div class="section-title">🏢 Customer Information</div>
      <span style="font-size: 10px; color: #64748b; border: 1px solid #e2e8f0; padding: 2px 8px; border-radius: 99px;">Auto-synced</span>
    </div>

    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 14px;">
      <div>
        <div class="lbl"><span>Customer Name</span></div>
        <div class="inp" style="background:#f8fafc; font-weight:700;">Apex Architectural Glazing Pty Ltd</div>
      </div>
      <div>
        <div class="lbl">
          <span style="display:flex; align-items:center; gap:6px;">
            📍 Franchisee / Territory
            <span class="mono" style="background:#ecfdf5; color:#047857; border:1px solid #a7f3d0; font-size:10px; padding:1px 6px; border-radius:4px;">ID: 71187521</span>
          </span>
          <span style="font-size:10px; color:#94a3b8;">🔒 Locked</span>
        </div>
        <div class="inp locked">
          <span>MailPlus Waterloo Alexandria (71187521)</span>
          <span style="display:inline-flex; align-items:center; gap:6px;"><span class="callout">1</span> 🔒</span>
        </div>
      </div>
    </div>

    <div style="display: grid; grid-template-columns: 4fr 5fr 3fr; gap: 14px; margin-bottom: 16px;">
      <div>
        <div class="lbl"><span>Customer PO#</span><span class="callout">2</span></div>
        <div class="inp"><span>PO-98421</span></div>
      </div>
      <div>
        <div class="lbl"><span>Location / Dept</span></div>
        <div style="display:grid; grid-template-columns: 1fr 1fr; gap: 6px;">
          <div class="inp"><span>Warehouse B</span></div>
          <div class="inp"><span>Accounts Payable</span></div>
        </div>
      </div>
      <div>
        <div class="lbl"><span>Invoice Type</span><span style="font-size:10px; color:#94a3b8;">🔒 Locked</span></div>
        <div class="inp locked"><span>Service</span><span>🔒</span></div>
      </div>
    </div>

    <!-- Billing Address Section -->
    <div style="border-top: 1px solid #f1f5f9; padding-top: 12px;">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
        <div style="display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 700; color: #334155;">
          <span>📍 Billing Address on Invoice</span>
          <span style="background:#f8fafc; border:1px solid #e2e8f0; font-size:10px; padding:1px 6px; border-radius:4px; font-weight:800;">NSW</span>
        </div>
        <div style="display: flex; align-items: center; gap: 8px;">
          <span class="callout">3</span>
          <div style="border: 1px solid #cbd5e1; border-radius: 6px; padding: 4px 10px; font-size: 11px; font-weight: 600; color: #095c7b; background: #ffffff;">
            📍 Select Company Address (3) ▾
          </div>
          <div style="border: 1px solid #cbd5e1; border-radius: 6px; padding: 4px 10px; font-size: 11px; font-weight: 600; color: #334155; background: #ffffff;">
            ✏️ Edit Fields
          </div>
        </div>
      </div>
      <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; display: flex; justify-content: space-between; align-items: center; font-size: 12px;">
        <div style="color: #334155;">
          <strong style="color: #0f172a;">Apex Architectural Glazing Pty Ltd</strong> • PO BOX 7418 • 10-12 Ralph St • Alexandria NSW 2015 • ABN: 48 112 904 321
        </div>
        <span style="background: #ffffff; border: 1px solid #e2e8f0; color: #475569; font-size: 10px; font-weight: 600; padding: 2px 8px; border-radius: 99px;">Live on Invoice</span>
      </div>
    </div>
  </div>

  <!-- Card 2: Billing Period & Invoice Date -->
  <div class="card" style="margin-bottom: 0;">
    <div class="section-head">
      <div class="section-title">📅 Billing Period & Invoice Date</div>
      <div style="display:flex; align-items:center; gap:6px;">
        <span class="callout">4</span>
        <span style="background: #f1f5f9; border: 1px solid #cbd5e1; color: #334155; font-size: 11px; font-weight: 600; padding: 4px 10px; border-radius: 6px;">
          🔒 Billing Range Locked
        </span>
      </div>
    </div>
    <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px;">
      <div>
        <div class="lbl"><span>Start Date</span><span style="font-size:10px; color:#94a3b8;">DD/MM/YYYY</span></div>
        <div class="inp locked">01/09/2026</div>
      </div>
      <div>
        <div class="lbl"><span>End Date</span><span style="font-size:10px; color:#94a3b8;">DD/MM/YYYY</span></div>
        <div class="inp locked">30/09/2026</div>
      </div>
      <div>
        <div class="lbl"><span>Invoice Date</span><span style="font-size:10px; color:#94a3b8;">DD/MM/YYYY</span></div>
        <div class="inp locked">30/09/2026</div>
      </div>
      <div>
        <div class="lbl"><span>Payment Terms</span><span style="font-size:10px; color:#047857; font-weight:700;">Due: 15/10/2026</span></div>
        <div class="inp locked"><span>Net 15 Days</span><span>🔒</span></div>
      </div>
    </div>
    <div style="margin-top: 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px 10px; font-size: 11px; color: #64748b; display: flex; align-items: center; gap: 6px;">
      <span>🔒</span>
      <span>Billing period and invoice date are automatically defaulted and locked to the monthly cycle.</span>
    </div>
  </div>
</body>
</html>
`;

// 4. Screenshot 4: Line Items Editor, Weekday Frequency, Holiday Deduction, Templates & Fees
const HTML_STEP_4 = `
<!DOCTYPE html>
<html>
<head>
<style>
  ${COMMON_STYLES}
  body { background: #d0dfcd; padding: 20px; }
  .card {
    background: #ffffff;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
    overflow: hidden;
    box-shadow: 0 1px 3px rgba(0,0,0,0.05);
    margin-bottom: 14px;
  }
  .btn-sm {
    height: 28px;
    padding: 0 10px;
    border-radius: 6px;
    font-size: 11.5px;
    font-weight: 700;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background: #ffffff;
  }
  .day-btn {
    width: 25px;
    height: 25px;
    border-radius: 6px;
    font-size: 10.5px;
    font-weight: 800;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .day-btn.on { background: #095c7b; color: #ffffff; }
  .day-btn.off { background: #f1f5f9; color: #64748b; border: 1px solid #e2e8f0; }
  .calc-strip {
    display: flex;
    align-items: center;
    gap: 10px;
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    border-radius: 8px;
    padding: 5px 12px;
  }
  .mini-box {
    border: 1px solid #cbd5e1;
    background: #ffffff;
    border-radius: 5px;
    padding: 3px 8px;
    font-size: 12px;
    font-weight: 700;
    color: #0f172a;
  }
</style>
</head>
<body>
  <div class="card">
    <!-- Top Header -->
    <div style="background: #f8fafc; padding: 12px 16px; border-bottom: 1px solid #e2e8f0; display: flex; justify-content: space-between; align-items: center;">
      <div style="display: flex; align-items: center; gap: 8px;">
        <span style="font-size: 12px; font-weight: 800; text-transform: uppercase; color: #1e293b;">Line Items (3)</span>
        <span style="font-size: 11px; color: #64748b;">• Interactive weekday schedule</span>
      </div>
      <div style="display: flex; align-items: center; gap: 8px;">
        <span class="callout">1</span>
        <div class="btn-sm" style="border: 1px solid #cbd5e1; color: #095c7b;">+ Add Service ▾</div>
        <div class="btn-sm" style="border: 1px solid #fcd34d; color: #92400e; background: #fffbeb;">📚 Add Extra ▾</div>
      </div>
    </div>

    <!-- Saved Template Banner -->
    <div style="background: linear-gradient(90deg, #f0fdfa 0%, #f8fafc 50%, #eff6ff 100%); padding: 10px 16px; border-bottom: 1px solid #99f6e4; display: flex; justify-content: space-between; align-items: center;">
      <div style="display: flex; align-items: center; gap: 10px;">
        <div style="background: rgba(13,148,136,0.12); color: #0f766e; padding: 6px; border-radius: 6px; font-size: 13px;">🔖</div>
        <div>
          <div style="display: flex; align-items: center; gap: 6px;">
            <span style="font-size: 12px; font-weight: 700; color: #1e293b;">Saved Customer Invoice Template Applied</span>
            <span style="background: #ecfdf5; color: #047857; border: 1px solid #6ee7b7; font-size: 10px; font-weight: 700; padding: 1px 6px; border-radius: 4px;">Saved</span>
          </div>
          <div style="font-size: 10.5px; color: #64748b;">Last updated 31 Aug 2026, 4:15 pm by Waterloo Franchisee</div>
        </div>
      </div>
      <div style="display: flex; align-items: center; gap: 6px;">
        <span class="callout">2</span>
        <div class="btn-sm" style="border: 1px solid #5eead4; color: #115e59; height: 24px; font-size: 11px;">💾 Update Template</div>
        <div class="btn-sm" style="color: #475569; height: 24px; font-size: 11px;">↺ Reset to Defaults</div>
      </div>
    </div>

    <!-- Line 1 -->
    <div style="padding: 14px 16px; border-bottom: 1px solid #f1f5f9;">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
        <div style="display: flex; align-items: center; gap: 8px; flex: 1;">
          <span class="mono" style="font-size: 11px; font-weight: 700; color: #64748b; background: #f1f5f9; padding: 2px 7px; border-radius: 4px;">#1</span>
          <div style="border: 1px solid #cbd5e1; border-radius: 7px; padding: 5px 12px; font-size: 12.5px; font-weight: 700; color: #0f172a; min-width: 340px; display: flex; justify-content: space-between;">
            <span>AMPO - Morning Post Office Clear</span>
            <span style="color:#94a3b8;">▾</span>
          </div>
          <span style="background:#f0f9ff; color:#095c7b; border:1px solid #bae6fd; font-size:10px; font-weight:700; padding:2px 7px; border-radius:4px;">Service</span>
        </div>
        <div style="display: flex; align-items: center; gap: 6px;">
          <div style="border: 1px solid rgba(9,92,123,0.3); background: rgba(9,92,123,0.08); color: #095c7b; font-size: 10.5px; font-weight: 700; padding: 3px 8px; border-radius: 6px;">📝 Memo</div>
          <div style="color: #94a3b8; font-size: 14px; padding: 0 4px;">🗑</div>
        </div>
      </div>

      <div style="display: flex; justify-content: space-between; align-items: center; padding-top: 8px; border-top: 1px solid #f8fafc;">
        <div style="display: flex; align-items: center; gap: 8px;">
          <span class="callout">3</span>
          <div style="display: flex; gap: 4px;">
            <span class="day-btn on">M</span>
            <span class="day-btn on">T</span>
            <span class="day-btn on">W</span>
            <span class="day-btn on">T</span>
            <span class="day-btn on">F</span>
          </div>
          <span style="font-size: 11px; font-weight: 700; color: #095c7b; padding: 2px 6px;">Presets ▾</span>
          <span style="background: #fffbeb; color: #92400e; border: 1px solid #fde68a; font-size: 10.5px; font-weight: 600; padding: 2px 8px; border-radius: 6px;">
            ⚡ -1 NSW holiday(s) deducted
          </span>
        </div>

        <div class="calc-strip">
          <span class="callout">4</span>
          <div style="text-align: center;">
            <div style="font-size: 9px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">Days</div>
            <div class="mini-box mono">21</div>
          </div>
          <span style="color:#94a3b8; font-weight:700;">×</span>
          <div style="text-align: right;">
            <div style="font-size: 9px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">Rate (ex)</div>
            <div class="mini-box mono">$16.50</div>
            <div style="font-size: 9px; color: #64748b;">$18.15 inc</div>
          </div>
          <div style="text-align: center; padding-left: 8px; border-left: 1px solid #e2e8f0;">
            <div style="font-size: 9px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">GST</div>
            <div style="background: #ecfdf5; color: #047857; border: 1px solid #6ee7b7; font-size: 10.5px; font-weight: 800; padding: 3px 7px; border-radius: 5px;">10%</div>
            <div style="font-size: 9px; color: #64748b;">Taxable</div>
          </div>
          <span style="color:#94a3b8; font-weight:700;">=</span>
          <div style="text-align: right; min-width: 82px; padding-left: 8px; border-left: 1px solid #e2e8f0;">
            <div style="font-size: 9px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">Amount (ex)</div>
            <div class="mono" style="font-size: 13.5px; font-weight: 800; color: #0f172a;">$346.50</div>
            <div style="font-size: 9.5px; font-weight: 700; color: #475569;">$381.15 inc</div>
          </div>
        </div>
      </div>
    </div>

    <!-- Line 2 -->
    <div style="padding: 14px 16px;">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
        <div style="display: flex; align-items: center; gap: 8px;">
          <span class="mono" style="font-size: 11px; font-weight: 700; color: #64748b; background: #f1f5f9; padding: 2px 7px; border-radius: 4px;">#2</span>
          <div style="border: 1px solid #cbd5e1; border-radius: 7px; padding: 5px 12px; font-size: 12.5px; font-weight: 700; color: #0f172a; min-width: 340px; display: flex; justify-content: space-between;">
            <span>PMPO - Afternoon Post Office Delivery</span>
            <span style="color:#94a3b8;">▾</span>
          </div>
          <span style="background:#f0f9ff; color:#095c7b; border:1px solid #bae6fd; font-size:10px; font-weight:700; padding:2px 7px; border-radius:4px;">Service</span>
        </div>
        <div style="display: flex; align-items: center; gap: 6px;">
          <div style="border: 1px solid #e2e8f0; background: #f8fafc; color: #64748b; font-size: 10.5px; font-weight: 700; padding: 3px 8px; border-radius: 6px;">+ Memo</div>
          <div style="color: #94a3b8; font-size: 14px; padding: 0 4px;">🗑</div>
        </div>
      </div>

      <div style="display: flex; justify-content: space-between; align-items: center; padding-top: 8px; border-top: 1px solid #f8fafc;">
        <div style="display: flex; align-items: center; gap: 8px;">
          <div style="display: flex; gap: 4px;">
            <span class="day-btn on">M</span>
            <span class="day-btn off">T</span>
            <span class="day-btn on">W</span>
            <span class="day-btn off">T</span>
            <span class="day-btn on">F</span>
          </div>
          <span style="font-size: 11px; font-weight: 700; color: #095c7b; padding: 2px 6px;">Presets ▾</span>
          <span style="background: #fffbeb; color: #92400e; border: 1px solid #fde68a; font-size: 10.5px; font-weight: 600; padding: 2px 8px; border-radius: 6px;">
            ⚡ -1 NSW holiday(s) deducted
          </span>
        </div>

        <div class="calc-strip">
          <div style="text-align: center;">
            <div style="font-size: 9px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">Days</div>
            <div class="mini-box mono">13</div>
          </div>
          <span style="color:#94a3b8; font-weight:700;">×</span>
          <div style="text-align: right;">
            <div style="font-size: 9px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">Rate (ex)</div>
            <div class="mini-box mono">$16.50</div>
            <div style="font-size: 9px; color: #64748b;">$18.15 inc</div>
          </div>
          <div style="text-align: center; padding-left: 8px; border-left: 1px solid #e2e8f0;">
            <div style="font-size: 9px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">GST</div>
            <div style="background: #ecfdf5; color: #047857; border: 1px solid #6ee7b7; font-size: 10.5px; font-weight: 800; padding: 3px 7px; border-radius: 5px;">10%</div>
            <div style="font-size: 9px; color: #64748b;">Taxable</div>
          </div>
          <span style="color:#94a3b8; font-weight:700;">=</span>
          <div style="text-align: right; min-width: 82px; padding-left: 8px; border-left: 1px solid #e2e8f0;">
            <div style="font-size: 9px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">Amount (ex)</div>
            <div class="mono" style="font-size: 13.5px; font-weight: 800; color: #0f172a;">$214.50</div>
            <div style="font-size: 9.5px; font-weight: 700; color: #475569;">$235.95 inc</div>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- Card 4 & 5: Admin Fee & Fuel Surcharge -->
  <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px;">
    <div class="card" style="padding: 14px 16px; margin-bottom: 0; display: flex; justify-content: space-between; align-items: center;">
      <div style="display: flex; align-items: center; gap: 8px;">
        <span class="callout">5</span>
        <span style="background: #095c7b; color: white; width: 16px; height: 16px; border-radius: 4px; display: inline-flex; align-items: center; justify-content: center; font-size: 11px;">✓</span>
        <span style="font-size: 12px; font-weight: 700; color: #1e293b;">Include Account Administration Fee</span>
      </div>
      <div style="display: flex; align-items: center; gap: 8px; font-size: 12px;">
        <span style="color: #64748b;">Rate: $9.00 🔒</span>
        <strong style="color: #0f172a;">= $9.00</strong>
        <span style="font-size: 10.5px; color: #64748b;">($9.90 inc GST)</span>
      </div>
    </div>

    <div class="card" style="padding: 14px 16px; margin-bottom: 0; display: flex; justify-content: space-between; align-items: center;">
      <div style="display: flex; align-items: center; gap: 8px;">
        <span class="callout">6</span>
        <span style="background: #095c7b; color: white; width: 16px; height: 16px; border-radius: 4px; display: inline-flex; align-items: center; justify-content: center; font-size: 11px;">✓</span>
        <div>
          <div style="font-size: 12px; font-weight: 700; color: #1e293b;">Include Fuel Surcharge</div>
          <div style="font-size: 10px; color: #047857; font-weight: 600;">MailPlus Sep 2026 Rate (28.60%)</div>
        </div>
      </div>
      <div style="display: flex; align-items: center; gap: 8px; font-size: 12px;">
        <span style="border: 1px solid #cbd5e1; border-radius: 5px; padding: 2px 8px; font-weight: 700;">28.60 %</span>
        <strong style="color: #0f172a;">= $163.02</strong>
        <span style="font-size: 10.5px; color: #64748b;">($179.32 inc)</span>
      </div>
    </div>
  </div>
</body>
</html>
`;

// 5. Screenshot 5: Live NetSuite Tax Invoice Preview, Submit & Post-Submission Lock
const HTML_STEP_5 = `
<!DOCTYPE html>
<html>
<head>
<style>
  ${COMMON_STYLES}
  body { background: #d0dfcd; padding: 20px; }
  .layout {
    display: grid;
    grid-template-columns: 7fr 5fr;
    gap: 18px;
    align-items: start;
  }
  .invoice-paper {
    background: #ffffff;
    border: 1px solid #cbd5e1;
    border-radius: 10px;
    padding: 20px;
    box-shadow: 0 4px 12px rgba(0,0,0,0.06);
  }
  .inv-table {
    width: 100%;
    border-collapse: collapse;
    margin-top: 12px;
    border: 1px solid #e2e8f0;
  }
  .inv-table th {
    background: #4a4f54;
    color: #ffffff;
    font-size: 10px;
    text-transform: uppercase;
    padding: 6px 8px;
    text-align: left;
  }
  .inv-table td {
    padding: 7px 8px;
    border-bottom: 1px solid #f1f5f9;
    font-size: 11px;
    vertical-align: top;
  }
  .submit-btn {
    margin-top: 12px;
    width: 100%;
    height: 42px;
    background: #095c7b;
    color: #ffffff;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 800;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    box-shadow: 0 4px 10px rgba(9,92,123,0.25);
  }
  .locked-banner {
    background: #ecfdf5;
    border: 2px solid #6ee7b7;
    border-radius: 12px;
    padding: 16px;
    margin-bottom: 16px;
  }
  .sc-banner {
    background: linear-gradient(90deg, #ecfdf5 0%, #f0fdfa 50%, #eff6ff 100%);
    border: 1px solid #99f6e4;
    border-radius: 12px;
    padding: 16px;
  }
</style>
</head>
<body>
  <div class="layout">
    <!-- Left Column: Post-Submission Locked Banner + Special Customer Secure Cash Rule Preview -->
    <div>
      <div class="locked-banner">
        <div style="display: flex; align-items: flex-start; gap: 12px; margin-bottom: 12px;">
          <div style="width: 38px; height: 38px; border-radius: 10px; background: #059669; color: white; display: flex; align-items: center; justify-content: center; font-size: 18px; flex-shrink: 0;">🔒</div>
          <div>
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 14px; font-weight: 800; color: #064e3b;">Invoice Submitted & Locked for September 2026</span>
              <span class="mono" style="background: #059669; color: white; font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 5px;">#INV-409281</span>
              <span class="callout">3</span>
            </div>
            <p style="font-size: 11.5px; color: #065f46; margin-top: 4px; line-height: 1.45;">
              Once an invoice has been created for a billing period, it cannot be edited. Use the navigation controls below to continue invoicing your next customer.
            </p>
          </div>
        </div>
        <div style="display: flex; align-items: center; gap: 8px; padding-left: 50px;">
          <div style="background: #095c7b; color: white; font-size: 11.5px; font-weight: 700; padding: 8px 14px; border-radius: 8px; display: inline-flex; align-items: center; gap: 6px;">
            <span style="color:#eaf143;">⏭</span> Next Uninvoiced: Atlas Coffee Roasters
          </div>
          <div style="background: #047857; color: white; font-size: 11.5px; font-weight: 700; padding: 8px 14px; border-radius: 8px; display: inline-flex; align-items: center; gap: 6px;">
            ✉️ Complete Monthly Invoicing
          </div>
        </div>
      </div>

      <!-- Secure Cash Multi-Account Rule Box -->
      <div class="sc-banner">
        <div style="display: flex; align-items: flex-start; gap: 10px;">
          <div style="background: rgba(5,150,105,0.12); color: #047857; padding: 6px; border-radius: 6px;">🛡️</div>
          <div>
            <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 4px;">
              <span style="font-size: 12.5px; font-weight: 800; color: #0f172a;">Special Customer Rule: Secure Cash Multi-Account Billing</span>
              <span style="background: #d1fae5; color: #065f46; border: 1px solid #6ee7b7; font-size: 10px; font-weight: 700; padding: 1px 7px; border-radius: 4px;">Automatic Split</span>
              <span class="callout">4</span>
            </div>
            <p style="font-size: 11.5px; color: #334155; line-height: 1.45; margin-bottom: 10px;">
              For <strong>Secure Cash</strong> parent accounts, only <strong>Counter Banking</strong> services are billed to the Parent Account. Any additional services (e.g. AMPO, PMPO) or extras are automatically routed to the <strong>Linked End-Customer Account</strong> in a single submission.
            </p>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; background: #ffffff; padding: 6px; border-radius: 8px; border: 1px solid #cbd5e1; font-size: 11px; font-weight: 700; text-align: center;">
              <div style="background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; padding: 6px; border-radius: 6px;">🛡️ Parent Invoice (Counter Banking Only)</div>
              <div style="color: #095c7b; padding: 6px;">🔗 Linked Account Invoice (Other Services + Fee)</div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Right Column: Live NetSuite Tax Invoice Preview -->
    <div>
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
        <div style="font-size: 11.5px; font-weight: 800; text-transform: uppercase; color: #334155; display: flex; align-items: center; gap: 6px;">
          <span>👁 Live Tax Invoice Preview</span>
          <span class="callout">1</span>
        </div>
        <span style="background: #ecfdf5; color: #047857; border: 1px solid #6ee7b7; font-size: 10px; font-weight: 700; padding: 2px 8px; border-radius: 99px;">Live NetSuite Sync</span>
      </div>

      <div class="invoice-paper">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1px solid #f1f5f9; padding-bottom: 10px;">
          <div style="background: #4a4f54; padding: 4px 10px; border-radius: 4px; display: inline-flex; align-items: center;">
            <span style="color: #fcd34d; font-weight: 900; font-size: 14px;">mail</span>
            <span style="color: #ffffff; font-weight: 700; font-size: 14px; margin-left: 2px;">plus</span>
          </div>
          <div style="text-align: right;">
            <div style="font-size: 18px; font-weight: 300; color: #1e293b;">Tax Invoice</div>
            <span style="background: #fffbeb; color: #d97706; border: 1px solid #fde68a; font-size: 9.5px; font-weight: 700; padding: 1px 6px; border-radius: 4px;">Draft Preview</span>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 10px; font-size: 11px;">
          <div>
            <div style="font-size: 9.5px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">Bill To</div>
            <div style="font-weight: 700; color: #0f172a;">Apex Architectural Glazing Pty Ltd</div>
            <div style="color: #475569;">PO BOX 7418</div>
            <div style="color: #475569;">10-12 Ralph St, Alexandria NSW 2015</div>
            <div style="color: #095c7b; font-weight: 700; font-size: 10px; margin-top: 3px;">PO#: PO-98421</div>
          </div>
          <div style="text-align: right; color: #475569;">
            <div style="font-weight: 700; color: #0f172a;">Invoice #: <span class="mono" style="color:#64748b;">[Pending Submit]</span></div>
            <div>Date: <strong style="color:#1e293b;">30/09/2026</strong></div>
            <div>Due Date: <strong style="color:#1e293b;">15/10/2026</strong></div>
            <div>Type: <strong style="color:#1e293b;">Service</strong></div>
            <div>ABN: <strong style="color:#1e293b;">48 112 904 321</strong></div>
          </div>
        </div>

        <table class="inv-table">
          <thead>
            <tr>
              <th>Description</th>
              <th style="text-align:center;">Qty</th>
              <th style="text-align:right;">Rate</th>
              <th style="text-align:right;">Amount</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <div style="font-weight: 700; color: #0f172a;">AMPO - Morning Post Office Clear <span style="background:#ecfdf5; color:#047857; border:1px solid #a7f3d0; font-size:8.5px; padding:1px 4px; border-radius:3px;">10% GST</span></div>
                <div style="font-size: 9.5px; color: #095c7b;">Frequency: Mon,Tue,Wed,Thu,Fri (21 working days)</div>
              </td>
              <td style="text-align:center; font-weight:600;">21</td>
              <td style="text-align:right;">$16.50</td>
              <td style="text-align:right; font-weight:700;">$346.50</td>
            </tr>
            <tr>
              <td>
                <div style="font-weight: 700; color: #0f172a;">PMPO - Afternoon Post Office Delivery <span style="background:#ecfdf5; color:#047857; border:1px solid #a7f3d0; font-size:8.5px; padding:1px 4px; border-radius:3px;">10% GST</span></div>
                <div style="font-size: 9.5px; color: #095c7b;">Frequency: Mon,Wed,Fri (13 working days)</div>
              </td>
              <td style="text-align:center; font-weight:600;">13</td>
              <td style="text-align:right;">$16.50</td>
              <td style="text-align:right; font-weight:700;">$214.50</td>
            </tr>
            <tr style="background:#f8fafc;">
              <td><div style="font-weight: 700; color: #0f172a;">Account Administration Fee</div></td>
              <td style="text-align:center; font-weight:600;">1</td>
              <td style="text-align:right;">$9.00</td>
              <td style="text-align:right; font-weight:700;">$9.00</td>
            </tr>
            <tr style="background:#f8fafc;">
              <td><div style="font-weight: 700; color: #0f172a;">Fuel Surcharge (28.60%)</div></td>
              <td style="text-align:center; font-weight:600;">1</td>
              <td style="text-align:right;">$163.02</td>
              <td style="text-align:right; font-weight:700;">$163.02</td>
            </tr>
          </tbody>
        </table>

        <div style="display: flex; justify-content: flex-end; margin-top: 10px;">
          <div style="width: 210px; font-size: 11.5px;">
            <div style="display:flex; justify-content:space-between; color:#475569; margin-bottom:3px;">
              <span>Subtotal (Ex GST):</span><strong>$733.02</strong>
            </div>
            <div style="display:flex; justify-content:space-between; color:#475569; margin-bottom:5px;">
              <span>GST (10%):</span><strong>$73.30</strong>
            </div>
            <div style="display:flex; justify-content:space-between; border-top: 1px solid #cbd5e1; padding-top: 5px; font-size: 13px; font-weight: 900; color: #095c7b;">
              <span>Total (Inc GST):</span><span>$806.32 AUD</span>
            </div>
          </div>
        </div>

        <div class="submit-btn">
          <span style="color:#eaf143;">✨</span>
          <span>Submit Invoice ($806.32 AUD)</span>
          <span class="callout">2</span>
        </div>
      </div>
    </div>
  </div>
</body>
</html>
`;

// 6. Screenshot 6: Complete Monthly Invoicing & Uninvoiced Reconciliation Dialog
const HTML_STEP_6 = `
<!DOCTYPE html>
<html>
<head>
<style>
  ${COMMON_STYLES}
  body { background: #d0dfcd; padding: 20px; }
  .modal {
    max-width: 900px;
    margin: 0 auto;
    background: #ffffff;
    border: 1px solid #cbd5e1;
    border-radius: 14px;
    overflow: hidden;
    box-shadow: 0 20px 40px rgba(15, 23, 42, 0.18);
  }
  .modal-header {
    background: linear-gradient(90deg, #095c7b 0%, #074861 100%);
    padding: 18px 24px;
    color: #ffffff;
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .modal-body {
    padding: 18px 24px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .kpi-row {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 10px;
  }
  .kpi-box {
    border-radius: 10px;
    padding: 12px;
    border: 1px solid #e2e8f0;
  }
  .rec-row {
    border-radius: 10px;
    padding: 14px;
    border: 1px solid #e2e8f0;
  }
  .btn-act {
    height: 30px;
    padding: 0 11px;
    border-radius: 7px;
    font-size: 11.5px;
    font-weight: 700;
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .modal-footer {
    background: #f8fafc;
    border-top: 1px solid #e2e8f0;
    padding: 14px 24px;
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
</style>
</head>
<body>
  <div class="modal">
    <div class="modal-header">
      <div style="display: flex; align-items: center; gap: 12px;">
        <div style="width: 38px; height: 38px; border-radius: 10px; background: rgba(255,255,255,0.16); display: flex; align-items: center; justify-content: center; font-size: 18px;">✉️</div>
        <div>
          <div style="font-size: 17px; font-weight: 800;">Complete Monthly Invoicing — September 2026</div>
          <div style="font-size: 11.5px; color: #bae6fd;">
            Franchisee: <strong style="color:#fff;">MailPlus Waterloo Alexandria</strong> • Sends completion notification to <strong style="color:#fff;">accounts@mailplus.com.au</strong>
          </div>
        </div>
      </div>
      <span style="background: rgba(255,255,255,0.2); font-size: 12px; font-weight: 700; padding: 4px 12px; border-radius: 99px;">
        26 / 28 Invoiced
      </span>
    </div>

    <div class="modal-body">
      <div class="kpi-row">
        <div class="kpi-box" style="background: #f8fafc;">
          <div style="font-size: 10.5px; font-weight: 700; color: #64748b; text-transform: uppercase;">Signed Customers</div>
          <div style="font-size: 22px; font-weight: 800; color: #0f172a; margin-top: 2px;">28</div>
        </div>
        <div class="kpi-box" style="background: #ecfdf5; border-color: #a7f3d0;">
          <div style="font-size: 10.5px; font-weight: 700; color: #047857; text-transform: uppercase;">Invoiced (September 2026)</div>
          <div style="display: flex; justify-content: space-between; align-items: baseline; margin-top: 2px;">
            <span style="font-size: 22px; font-weight: 800; color: #047857;">26</span>
            <span style="font-size: 12px; font-weight: 700; color: #059669;">$14,920.80</span>
          </div>
        </div>
        <div class="kpi-box" style="background: #fffbeb; border-color: #fde68a;">
          <div style="font-size: 10.5px; font-weight: 700; color: #b45309; text-transform: uppercase;">Not Invoiced</div>
          <div style="font-size: 22px; font-weight: 800; color: #b45309; margin-top: 2px;">2</div>
        </div>
        <div class="kpi-box" style="background: #fff1f2; border-color: #fecdd3;">
          <div style="font-size: 10.5px; font-weight: 700; color: #be123c; text-transform: uppercase;">Marked to Cancel</div>
          <div style="display: flex; justify-content: space-between; align-items: baseline; margin-top: 2px;">
            <span style="font-size: 22px; font-weight: 800; color: #be123c;">1</span>
            <span style="font-size: 11px; font-weight: 600; color: #e11d48;">→ CS Requests</span>
          </div>
        </div>
      </div>

      <!-- Missing Company Quick-Add Card -->
      <div style="background: #ffffff; border: 1.5px solid #cbd5e1; border-radius: 12px; padding: 12px 14px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
          <div style="display: flex; align-items: center; gap: 10px;">
            <div style="width: 30px; height: 30px; border-radius: 8px; background: #e0f2fe; color: #095c7b; display: flex; align-items: center; justify-content: center; font-size: 15px;">🏢</div>
            <div>
              <div style="font-size: 13px; font-weight: 800; color: #0f172a;">Can't find a company in your list?</div>
              <div style="font-size: 11px; color: #64748b;">Enter any customer you serviced in September 2026 that isn't listed below so Accounts can add them for you.</div>
            </div>
          </div>
          <div style="display: flex; align-items: center; gap: 6px;">
            <span class="callout">1</span>
            <span style="background: #fef3c7; color: #92400e; border: 1px solid #fde68a; font-size: 10.5px; font-weight: 700; padding: 3px 8px; border-radius: 99px;">1 Missing Company Added</span>
          </div>
        </div>
        <div style="display: grid; grid-template-columns: 1.1fr 1.1fr 0.55fr; gap: 8px; align-items: end; margin-bottom: 8px;">
          <div>
            <div style="font-size: 10.5px; font-weight: 700; color: #334155; margin-bottom: 3px;">Company Name</div>
            <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 7px; padding: 6px 10px; font-size: 11px; color: #94a3b8;">Type missing company name...</div>
          </div>
          <div>
            <div style="font-size: 10.5px; font-weight: 700; color: #334155; margin-bottom: 3px;">Optional Details for Accounts</div>
            <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 7px; padding: 6px 10px; font-size: 11px; color: #94a3b8;">e.g. Suburb, ABN, or services provided...</div>
          </div>
          <div style="background: #095c7b; color: #ffffff; border-radius: 7px; padding: 7px 10px; font-size: 11px; font-weight: 700; text-align: center;">➕ Add Company</div>
        </div>
        <div style="border-top: 1px solid #f1f5f9; padding-top: 8px; display: grid; grid-template-columns: 1.1fr 1.1fr auto; gap: 8px; align-items: center;">
          <div style="display: flex; align-items: center; gap: 6px;">
            <span style="width: 18px; height: 18px; border-radius: 99px; background: #fef3c7; color: #92400e; font-size: 10px; font-weight: 800; display: flex; align-items: center; justify-content: center;">1</span>
            <div style="flex: 1; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 6px; padding: 5px 9px; font-size: 11px; font-weight: 700; color: #0f172a;">Sydney Harbour Couriers Pty Ltd</div>
          </div>
          <div style="background: #ffffff; border: 1px solid #cbd5e1; border-radius: 6px; padding: 5px 9px; font-size: 11px; color: #334155;">Daily AMPO in Alexandria, missing from list</div>
          <div style="color: #be123c; font-size: 11px; font-weight: 600; padding: 4px 8px;">🗑 Remove</div>
        </div>
      </div>

      <!-- Bulk Toolbar -->
      <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 14px; display: flex; justify-content: space-between; align-items: center;">
        <div style="border: 1px solid #cbd5e1; background: #ffffff; border-radius: 7px; padding: 6px 12px; font-size: 11.5px; color: #94a3b8; width: 220px;">
          🔍 Search uninvoiced customers...
        </div>
        <div style="display: flex; align-items: center; gap: 6px;">
          <span class="callout">2</span>
          <div style="background: #eef2ff; border: 1px solid #c7d2fe; color: #3730a3; font-size: 10.5px; font-weight: 700; padding: 6px 10px; border-radius: 7px;">
            📦 Mark 1 MP Products as "No Services"
          </div>
          <div style="background: #f0f9ff; border: 1px solid #bae6fd; color: #075985; font-size: 10.5px; font-weight: 700; padding: 6px 10px; border-radius: 7px;">
            ✨ Mark Unselected as "No Services"
          </div>
          <div style="color: #475569; font-size: 10.5px; font-weight: 600; padding: 6px 6px;">All No Services</div>
        </div>
      </div>

      <!-- Customer 1: No Services -->
      <div class="rec-row" style="background: rgba(240, 249, 255, 0.45); border-color: #bae6fd;">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
          <div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
              <span style="font-size: 13px; font-weight: 700; color: #0f172a;">🏢 GreenSquare Design Studio</span>
              <span class="mono" style="font-size: 10px; color: #64748b; border: 1px solid #cbd5e1; padding: 1px 6px; border-radius: 4px;">#71190441</span>
              <span style="background: #eef2ff; color: #3730a3; border: 1px solid #c7d2fe; font-size: 10px; font-weight: 700; padding: 1px 7px; border-radius: 5px;">📦 MP Products Invoiced ($145.00)</span>
            </div>
            <div style="font-size: 11px; color: #64748b; margin-top: 2px; padding-left: 22px;">14 Bourke Rd, Alexandria, NSW, 2015</div>
            <div style="font-size: 10.5px; color: #3730a3; margin-top: 2px; padding-left: 22px;">An MP Products invoice already exists for September 2026. Mark "No Services for Month" if no courier services were provided, or click "Invoice Now" to add a Service invoice.</div>
          </div>
          <div style="display: flex; align-items: center; gap: 6px;">
            <div class="btn-act" style="color: #095c7b;">➕ Invoice Now</div>
            <span class="callout">3</span>
            <div class="btn-act" style="background: #095c7b; color: #ffffff;">📅 No Services for Month ✓</div>
            <div class="btn-act" style="border: 1px solid #fecdd3; color: #be123c; background: #ffffff;">🚫 Need to Cancel</div>
          </div>
        </div>
        <div style="margin-top: 8px; padding-top: 8px; border-top: 1px solid #bae6fd; display: flex; align-items: center; gap: 10px; font-size: 11px;">
          <span style="color: #475569; font-weight: 600; width: 95px;">Optional Note:</span>
          <div style="flex: 1; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 6px; padding: 4px 10px; color: #1e293b;">
            Ad-hoc parcel client — no pickups requested during September 2026
          </div>
        </div>
      </div>

      <!-- Customer 2: Need to Cancel -->
      <div class="rec-row" style="background: rgba(255, 241, 242, 0.5); border-color: #fda4af;">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
          <div>
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 13px; font-weight: 700; color: #0f172a;">🏢 Redfern Auto Parts Pty Ltd</span>
              <span class="mono" style="font-size: 10px; color: #64748b; border: 1px solid #cbd5e1; padding: 1px 6px; border-radius: 4px;">#71186009</span>
            </div>
            <div style="font-size: 11px; color: #64748b; margin-top: 2px; padding-left: 22px;">88 Regent St, Redfern, NSW, 2016</div>
          </div>
          <div style="display: flex; align-items: center; gap: 6px;">
            <div class="btn-act" style="color: #095c7b;">➕ Invoice Now</div>
            <div class="btn-act" style="border: 1px solid #cbd5e1; color: #334155; background: #ffffff;">📅 No Services for Month</div>
            <span class="callout">4</span>
            <div class="btn-act" style="background: #e11d48; color: #ffffff;">🚫 Need to Cancel ✓</div>
          </div>
        </div>
        <div style="margin-top: 8px; padding-top: 8px; border-top: 1px solid #fecdd3;">
          <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; font-size: 11px;">
            <div>
              <div style="font-weight: 700; color: #881337; margin-bottom: 3px;">Cancellation Reason * (→ CS Requests)</div>
              <div style="background: #ffffff; border: 1px solid #fecdd3; border-radius: 6px; padding: 4px 10px; color: #0f172a; display: flex; justify-content: space-between;">
                <span>Business closed or relocated</span><span>▾</span>
              </div>
            </div>
            <div>
              <div style="font-weight: 700; color: #881337; margin-bottom: 3px;">Effective Last Service Date</div>
              <div style="background: #ffffff; border: 1px solid #fecdd3; border-radius: 6px; padding: 4px 10px; color: #0f172a;">
                30/09/2026
              </div>
            </div>
            <div>
              <div style="font-weight: 700; color: #881337; margin-bottom: 3px;">Additional Notes for CS Team</div>
              <div style="background: #ffffff; border: 1px solid #fecdd3; border-radius: 6px; padding: 4px 10px; color: #334155;">
                Warehouse closed end of Aug
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="modal-footer">
      <div style="font-size: 12px; font-weight: 600; color: #047857; display: flex; align-items: center; gap: 6px;">
        <span>✅ Ready to notify accounts@mailplus.com.au (1 No Services, 1 Cancel, 1 Missing)</span>
      </div>
      <div style="display: flex; align-items: center; gap: 8px;">
        <div style="border: 1px solid #cbd5e1; background: #ffffff; color: #334155; font-size: 12px; font-weight: 600; padding: 8px 14px; border-radius: 8px;">Cancel</div>
        <div style="background: #095c7b; color: #ffffff; font-size: 12px; font-weight: 700; padding: 8px 16px; border-radius: 8px; display: inline-flex; align-items: center; gap: 6px;">
          <span>📨 Confirm & Notify Accounts</span>
          <span class="callout">5</span>
        </div>
      </div>
    </div>
  </div>
</body>
</html>
`;

// 7. Visual Infographic: 6-Step Monthly Invoicing Journey
const HTML_OVERVIEW_FLOW = `
<!DOCTYPE html>
<html>
<head>
<style>
  ${COMMON_STYLES}
  body { background: #ffffff; padding: 20px; }
  .flow-wrap {
    background: linear-gradient(135deg, #f0f9ff 0%, #f8fafc 50%, #ecfdf5 100%);
    border: 1.5px solid #cbd5e1;
    border-radius: 18px;
    padding: 22px 24px;
  }
  .flow-title {
    text-align: center;
    font-size: 16px;
    font-weight: 800;
    color: #095c7b;
    margin-bottom: 4px;
  }
  .flow-sub {
    text-align: center;
    font-size: 12px;
    color: #64748b;
    margin-bottom: 18px;
  }
  .steps-grid {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    gap: 10px;
    align-items: stretch;
  }
  .step-card {
    background: #ffffff;
    border: 1.5px solid #e2e8f0;
    border-radius: 14px;
    padding: 14px 10px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    position: relative;
    box-shadow: 0 3px 8px rgba(15,23,42,0.04);
  }
  .step-num {
    width: 28px;
    height: 28px;
    border-radius: 99px;
    background: #095c7b;
    color: #eaf143;
    font-weight: 800;
    font-size: 13px;
    display: flex;
    align-items: center;
    justify-content: center;
    margin-bottom: 8px;
  }
  .step-icon {
    font-size: 24px;
    margin-bottom: 6px;
  }
  .step-name {
    font-size: 12px;
    font-weight: 800;
    color: #0f172a;
    margin-bottom: 4px;
    line-height: 1.25;
  }
  .step-desc {
    font-size: 10.5px;
    color: #475569;
    line-height: 1.35;
  }
</style>
</head>
<body>
  <div class="flow-wrap">
    <div class="flow-title">Your Monthly Invoicing Journey — At a Glance</div>
    <div class="flow-sub">Follow these 6 simple steps each month to invoice your customers and close off with Accounts</div>
    <div class="steps-grid">
      <div class="step-card" style="border-top: 4px solid #095c7b;">
        <div class="step-num">1</div>
        <div class="step-icon">🏠</div>
        <div class="step-name">Open Hub</div>
        <div class="step-desc">Check the billing month &amp; see who needs invoicing.</div>
      </div>
      <div class="step-card" style="border-top: 4px solid #0284c7;">
        <div class="step-num">2</div>
        <div class="step-icon">⚡</div>
        <div class="step-name">Start Queue</div>
        <div class="step-desc">Turn on <strong>Auto-Next</strong> to glide through customers.</div>
      </div>
      <div class="step-card" style="border-top: 4px solid #0d9488;">
        <div class="step-num">3</div>
        <div class="step-icon">📋</div>
        <div class="step-name">Check Details</div>
        <div class="step-desc">Confirm PO#, billing address &amp; payment terms.</div>
      </div>
      <div class="step-card" style="border-top: 4px solid #d97706;">
        <div class="step-num">4</div>
        <div class="step-icon">📅</div>
        <div class="step-name">Set Services</div>
        <div class="step-desc">Load template or pick M–F days (holidays auto-deduct!).</div>
      </div>
      <div class="step-card" style="border-top: 4px solid #059669;">
        <div class="step-num">5</div>
        <div class="step-icon">🧾</div>
        <div class="step-name">Preview &amp; Submit</div>
        <div class="step-desc">Check the live Tax Invoice &amp; click <strong>Submit</strong>.</div>
      </div>
      <div class="step-card" style="border-top: 4px solid #e11d48;">
        <div class="step-num">6</div>
        <div class="step-icon">✅</div>
        <div class="step-name">Complete Month</div>
        <div class="step-desc">Reconcile any left-over accounts &amp; notify Accounts.</div>
      </div>
    </div>
  </div>
</body>
</html>
`;

// 8. Visual Infographic: Completing Your Month (3 Simple Options)
const HTML_RECONCILIATION_GUIDE = `
<!DOCTYPE html>
<html>
<head>
<style>
  ${COMMON_STYLES}
  body { background: #ffffff; padding: 18px; }
  .rec-wrap {
    border: 1.5px solid #e2e8f0;
    border-radius: 16px;
    padding: 18px 20px;
    background: #f8fafc;
  }
  .rec-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 12px;
  }
  .rec-card {
    background: #ffffff;
    border-radius: 12px;
    padding: 14px 16px;
    border: 1.5px solid #e2e8f0;
  }
  .rec-head {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 800;
    margin-bottom: 6px;
  }
  .rec-body {
    font-size: 11.5px;
    color: #334155;
    line-height: 1.4;
    margin-bottom: 8px;
  }
  .rec-ex {
    font-size: 10.5px;
    font-weight: 600;
    padding: 4px 8px;
    border-radius: 6px;
    display: inline-block;
  }
</style>
</head>
<body>
  <div class="rec-wrap">
    <div style="text-align:center; font-size:15px; font-weight:800; color:#095c7b; margin-bottom:4px;">
      Wrapping Up Your Month: 3 Quick Things You Can Do
    </div>
    <div style="text-align:center; font-size:11.5px; color:#64748b; margin-bottom:14px;">
      Mark any uninvoiced customers, add anyone missing from your list, and click <strong>Confirm &amp; Notify Accounts</strong>.
    </div>
    <div class="rec-grid">
      <div class="rec-card" style="border-top: 4px solid #095c7b;">
        <div class="rec-head" style="color: #095c7b;">📅 1. No Services for Month</div>
        <div class="rec-body">The customer is still active, they just didn't have any pickups or billable jobs this month.</div>
        <div class="rec-ex" style="background: #f0f9ff; color: #075985;">e.g. Ad-hoc client or holiday pause</div>
      </div>
      <div class="rec-card" style="border-top: 4px solid #e11d48;">
        <div class="rec-head" style="color: #be123c;">🚫 2. Need to Cancel</div>
        <div class="rec-body">The customer has permanently stopped using MailPlus or closed their business.</div>
        <div class="rec-ex" style="background: #fff1f2; color: #9f1239;">Raises a CS Cancellation Request</div>
      </div>
      <div class="rec-card" style="border-top: 4px solid #d97706;">
        <div class="rec-head" style="color: #b45309;">🏢 3. Can't Find a Company?</div>
        <div class="rec-body">Serviced a customer this month who isn't in your list? Type their name at the top and click <strong>Add Company</strong>.</div>
        <div class="rec-ex" style="background: #fffbeb; color: #92400e;">Accounts will add them to your list</div>
      </div>
    </div>
  </div>
</body>
</html>
`;

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
  });

  const shots = [
    { name: 'franchisee_invoicing_overview_flow.png', html: HTML_OVERVIEW_FLOW, width: 1120, height: 290 },
    { name: 'franchisee_invoicing_step1_hub.png', html: HTML_STEP_1, width: 1460, height: 840 },
    { name: 'franchisee_invoicing_step2_queue.png', html: HTML_STEP_2, width: 1440, height: 470 },
    { name: 'franchisee_invoicing_step3_customer_details.png', html: HTML_STEP_3, width: 1080, height: 520 },
    { name: 'franchisee_invoicing_step4_line_items.png', html: HTML_STEP_4, width: 1080, height: 525 },
    { name: 'franchisee_invoicing_step5_preview_submit.png', html: HTML_STEP_5, width: 1240, height: 590 },
    { name: 'franchisee_invoicing_step6_complete_month.png', html: HTML_STEP_6, width: 1020, height: 780 },
    { name: 'franchisee_invoicing_reconciliation_guide.png', html: HTML_RECONCILIATION_GUIDE, width: 1020, height: 240 },
  ];

  for (const s of shots) {
    const page = await context.newPage();
    await page.setViewportSize({ width: s.width, height: s.height });
    await page.setContent(s.html, { waitUntil: 'networkidle' });
    const outPath = path.join(OUT_DIR, s.name);
    await page.screenshot({ path: outPath, fullPage: true });
    console.log('Saved screenshot:', outPath);
    await page.close();
  }

  await browser.close();
})();
