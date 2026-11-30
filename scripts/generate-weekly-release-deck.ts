import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

interface CommitEntry {
  hash: string;
  isoDate: string;
  sydneyDateKey: string; // YYYY-MM-DD in Australia/Sydney
  sydneyDateLabel: string; // e.g. "Dec 1" or "Nov 30"
  subject: string;
  repoKey: 'prospectplus' | 'localmile' | 'lpo' | 'website';
  repoLabel: string;
  domain: string;
  pillar: string;
}

interface RepoConfig {
  key: CommitEntry['repoKey'];
  label: string;
  dir: string;
  badgeClass: string;
}

interface WeeklyDeckSummary {
  periodLabel: string;
  windowLongLabel: string;
  attachmentName: string;
  totalCount: number;
  generatedAt: string;
  repos: {
    prospectplus: { count: number; summary: string };
    localmile: { count: number; summary: string };
    lpo: { count: number; summary: string };
    website: { count: number; summary: string };
  };
}

function getSevenDayWindowSydney() {
  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const fmtShort = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Sydney',
    day: 'numeric',
    month: 'short',
  });
  const fmtFull = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Sydney',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const fmtLong = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Sydney',
    day: 'numeric',
    month: 'long',
  });
  const fmtLongFull = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Sydney',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const startStr = fmtShort.format(sevenDaysAgo);
  const endStr = fmtFull.format(now);
  const rangeLabel = `${startStr} – ${endStr}`;
  const windowLongLabel = `${fmtLong.format(sevenDaysAgo)} – ${fmtLongFull.format(now)}`;
  const slug = `${startStr}-${endStr}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  const days: { key: string; label: string }[] = [];
  for (let d = 7; d >= 0; d--) {
    const dt = new Date(now.getTime() - d * 24 * 60 * 60 * 1000);
    const key = formatSydneyDateKey(dt);
    const label = formatSydneyMonthDay(dt);
    if (!days.some((existing) => existing.key === key)) {
      days.push({ key, label });
    }
  }

  return {
    now,
    sevenDaysAgo,
    rangeLabel,
    windowLongLabel,
    attachmentName: `mailplus-weekly-release-deck-${slug}.html`,
    days,
  };
}

function formatSydneyDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Sydney',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

function formatSydneyMonthDay(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Australia/Sydney',
    month: 'short',
    day: 'numeric',
  }).formatToParts(date);
  const month = parts.find((p) => p.type === 'month')?.value ?? '';
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  return `${month} ${day}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function classifyProspectPlusCommit(subject: string): { domain: string; pillar: string } {
  const lower = subject.toLowerCase();

  if (
    lower.includes('debt') ||
    lower.includes('snooze') ||
    lower.includes('unallocated') ||
    lower.includes('invoice pdf')
  ) {
    return { domain: 'Debt & Collections', pillar: 'CRM: Debt, PDF Invoices & Tasks' };
  }

  if (
    lower.includes('invoic') ||
    lower.includes('cogs') ||
    lower.includes('mp shop') ||
    lower.includes('proration') ||
    lower.includes('special-customer') ||
    lower.includes('admin fee')
  ) {
    return { domain: 'Invoicing & Billing', pillar: 'CRM: Invoicing, Proration & MP Shop' };
  }

  if (
    lower.includes('rta') ||
    lower.includes('netsuite') ||
    lower.includes('extras') ||
    lower.includes('fee rule') ||
    lower.includes('localmile')
  ) {
    return { domain: 'RTA, NetSuite & Sync', pillar: 'CRM: RTA, NetSuite & Sync' };
  }

  if (
    lower.includes('cancel') ||
    lower.includes('enquir') ||
    lower.includes('resell') ||
    lower.includes('quote') ||
    lower.includes('survey') ||
    lower.includes('call') ||
    lower.includes('telephony') ||
    lower.includes('campaign') ||
    lower.includes('leave') ||
    lower.includes('export')
  ) {
    return { domain: 'CS, Retention & Reporting', pillar: 'CRM: Cancellations, Enquiries & Exports' };
  }

  return { domain: 'Platform, RBAC & UI', pillar: 'CRM: Platform, Permissions & UI' };
}

function readRepoCommits(repo: RepoConfig, sinceIso: string, untilIso: string): CommitEntry[] {
  if (!fs.existsSync(repo.dir)) {
    console.warn(`[Generate Release Deck] Repo directory not found, skipping: ${repo.dir}`);
    return [];
  }

  const cmd = `git -C "${repo.dir}" log --since="${sinceIso}" --until="${untilIso}" --format="%h|%aI|%s"`;
  let output = '';
  try {
    output = execSync(cmd, { encoding: 'utf-8' }).trim();
  } catch (err) {
    console.warn(`[Generate Release Deck] Failed to read git log for ${repo.label}:`, err);
    return [];
  }

  if (!output) return [];

  const entries: CommitEntry[] = [];
  for (const line of output.split('\n')) {
    const firstSep = line.indexOf('|');
    const secondSep = line.indexOf('|', firstSep + 1);
    if (firstSep === -1 || secondSep === -1) continue;

    const hash = line.slice(0, firstSep).trim();
    const isoDate = line.slice(firstSep + 1, secondSep).trim();
    const subject = line.slice(secondSep + 1).trim();

    if (!hash || !subject) continue;
    // Exclude weekly release-deck housekeeping commits so prior week's deck commit is not counted
    if (/^(feat|chore|docs)\(release-deck/i.test(subject)) continue;

    const dt = new Date(isoDate);
    const sydneyDateKey = formatSydneyDateKey(dt);
    const sydneyDateLabel = formatSydneyMonthDay(dt);

    let domain = 'Platform Update';
    let pillar = repo.label;
    if (repo.key === 'prospectplus') {
      const classified = classifyProspectPlusCommit(subject);
      domain = classified.domain;
      pillar = classified.pillar;
    } else if (repo.key === 'website') {
      const lower = subject.toLowerCase();
      domain = lower.includes('surcharge')
        ? 'Fuel Surcharges'
        : lower.includes('validation')
          ? 'Form Validation'
          : 'Territories & UI';
      pillar = 'MailPlus Website';
    } else if (repo.key === 'localmile') {
      domain = 'Last-Mile & Proofs';
      pillar = 'LocalMile Plus';
    } else if (repo.key === 'lpo') {
      domain = 'LPO Connect';
      pillar = 'LPO Plus';
    }

    entries.push({
      hash,
      isoDate,
      sydneyDateKey,
      sydneyDateLabel,
      subject,
      repoKey: repo.key,
      repoLabel: repo.label,
      domain,
      pillar,
    });
  }

  return entries;
}

function cleanCommitTitle(subject: string): string {
  return subject.replace(/^[a-z]+(\([^)]+\))?:\s*/i, '').replace(/^\w/, (c) => c.toUpperCase());
}

function buildPillarHighlights(commits: CommitEntry[], maxItems = 4): string {
  if (commits.length === 0) {
    return '<li><strong>No changes in this window:</strong> No production deployments recorded in this category during the last 7 days.</li>';
  }
  return commits
    .slice(0, maxItems)
    .map((c) => {
      const title = escapeHtml(cleanCommitTitle(c.subject));
      return `<li><strong>${escapeHtml(c.sydneyDateLabel)} (<code>${escapeHtml(c.hash)}</code>):</strong> ${title}</li>`;
    })
    .join('\n                            ');
}

function summarizeRepo(commits: CommitEntry[], emptyText: string): string {
  if (commits.length === 0) return emptyText;
  const top = commits
    .slice(0, 3)
    .map((c) => cleanCommitTitle(c.subject))
    .join('; ');
  return commits.length > 3 ? `${top}; plus ${commits.length - 3} additional updates.` : `${top}.`;
}

function main() {
  const rootDir = process.cwd();
  const parentDir = path.resolve(rootDir, '..');

  const repos: RepoConfig[] = [
    { key: 'prospectplus', label: 'ProspectPlus CRM', dir: rootDir, badgeClass: '' },
    {
      key: 'localmile',
      label: 'LocalMile Plus',
      dir: path.join(parentDir, 'localmile-plus'),
      badgeClass: 'badge-amber',
    },
    {
      key: 'lpo',
      label: 'LPO Plus',
      dir: path.join(parentDir, 'lpo-connect'),
      badgeClass: 'badge-green',
    },
    {
      key: 'website',
      label: 'MailPlus Website',
      dir: path.join(parentDir, 'mailplus-website'),
      badgeClass: 'badge-purple',
    },
  ];

  const { now, sevenDaysAgo, rangeLabel, windowLongLabel, attachmentName, days } =
    getSevenDayWindowSydney();

  const sinceIso = sevenDaysAgo.toISOString();
  const untilIso = now.toISOString();

  const allCommits: CommitEntry[] = [];
  for (const repo of repos) {
    allCommits.push(...readRepoCommits(repo, sinceIso, untilIso));
  }

  allCommits.sort((a, b) => new Date(b.isoDate).getTime() - new Date(a.isoDate).getTime());

  const prospectCommits = allCommits.filter((c) => c.repoKey === 'prospectplus');
  const localmileCommits = allCommits.filter((c) => c.repoKey === 'localmile');
  const lpoCommits = allCommits.filter((c) => c.repoKey === 'lpo');
  const websiteCommits = allCommits.filter((c) => c.repoKey === 'website');

  const totalCount = allCommits.length;

  const pillarNames = [
    'CRM: Invoicing, Proration & MP Shop',
    'CRM: RTA, NetSuite & Sync',
    'CRM: Debt, PDF Invoices & Tasks',
    'CRM: Cancellations, Enquiries & Exports',
    'CRM: Platform, Permissions & UI',
    'MailPlus Website',
    'LocalMile Plus',
    'LPO Plus',
  ];

  const pillarCounts = pillarNames.map((name) => allCommits.filter((c) => c.pillar === name).length);
  const dailyLabels = days.map((d) => d.label);
  const dailyCounts = days.map((d) => allCommits.filter((c) => c.sydneyDateKey === d.key).length);

  const invoicingCommits = prospectCommits.filter((c) => c.pillar === pillarNames[0]);
  const rtaCommits = prospectCommits.filter((c) => c.pillar === pillarNames[1]);
  const debtCommits = prospectCommits.filter((c) => c.pillar === pillarNames[2]);
  const csCommits = prospectCommits.filter((c) => c.pillar === pillarNames[3]);
  const platformCommits = prospectCommits.filter((c) => c.pillar === pillarNames[4]);

  const badgeByRepo: Record<CommitEntry['repoKey'], string> = {
    prospectplus: '',
    localmile: 'badge-amber',
    lpo: 'badge-green',
    website: 'badge-purple',
  };

  const logRowsHtml = allCommits
    .map(
      (c) => `                            <tr>
                                <td><strong>${escapeHtml(c.sydneyDateLabel)}</strong></td>
                                <td><span class="badge ${badgeByRepo[c.repoKey]}">${escapeHtml(c.repoLabel)}</span></td>
                                <td>${escapeHtml(c.domain)}</td>
                                <td>${escapeHtml(cleanCommitTitle(c.subject))}</td>
                                <td><code>${escapeHtml(c.hash)}</code></td>
                            </tr>`
    )
    .join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">

<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="release-deck-period" content="${escapeHtml(rangeLabel)}">
    <title>MailPlus Digital Ecosystem — Weekly Release Deck (${escapeHtml(rangeLabel)})</title>
    <script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js"></script>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link
        href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Space+Grotesk:wght@600;700&display=swap"
        rel="stylesheet">
    <style>
        :root {
            --color-background: #d0dfcd;
            --color-card: #ffffff;
            --color-primary: #095c7b;
            --color-primary-dark: #064259;
            --color-primary-light: #e6f2f6;
            --color-accent-gold: #eab308;
            --color-accent-green: #15803d;
            --color-text-main: #0f172a;
            --color-text-muted: #475569;
            --color-border: #cbd5e1;
            --shadow-card: 0 10px 25px -5px rgba(9, 92, 123, 0.08), 0 4px 10px -2px rgba(9, 92, 123, 0.04);
            --typography-font-heading: 'Space Grotesk', 'Inter', system-ui, sans-serif;
            --typography-font-body: 'Inter', system-ui, -apple-system, sans-serif;
        }

        * { margin: 0; padding: 0; box-sizing: border-box; }

        body {
            background-color: var(--color-background);
            color: var(--color-text-main);
            font-family: var(--typography-font-body);
            overflow: hidden;
            -webkit-font-smoothing: antialiased;
        }

        .progress-bar {
            position: fixed;
            top: 0;
            left: 0;
            height: 5px;
            background: linear-gradient(90deg, #095c7b, #0ea5e9, #15803d);
            transition: width 0.35s cubic-bezier(0.4, 0, 0.2, 1);
            z-index: 1000;
        }

        .deck-topbar {
            position: fixed;
            top: 14px;
            left: 32px;
            right: 32px;
            display: flex;
            align-items: center;
            justify-content: space-between;
            z-index: 950;
            pointer-events: none;
        }

        .brand-pill {
            pointer-events: auto;
            display: inline-flex;
            align-items: center;
            gap: 12px;
            background: #095c7b;
            color: #ffffff;
            padding: 8px 18px;
            border-radius: 999px;
            box-shadow: 0 4px 12px rgba(9, 92, 123, 0.2);
            font-size: 13px;
            font-weight: 600;
            letter-spacing: 0.02em;
        }

        .brand-pill img { height: 22px; width: auto; display: block; }

        .topbar-actions { pointer-events: auto; display: flex; align-items: center; gap: 10px; }

        .action-btn {
            background: #ffffff;
            color: var(--color-primary);
            border: 1px solid rgba(9, 92, 123, 0.2);
            border-radius: 999px;
            padding: 8px 16px;
            font-size: 13px;
            font-weight: 600;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            gap: 6px;
            box-shadow: 0 2px 8px rgba(15, 23, 42, 0.06);
            transition: all 0.2s ease;
        }

        .action-btn:hover { background: var(--color-primary); color: #ffffff; transform: translateY(-1px); }

        .slide-deck { width: 100vw; height: 100vh; position: relative; }

        .slide {
            position: absolute;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            display: flex;
            flex-direction: column;
            justify-content: center;
            align-items: center;
            padding: 68px 48px 72px;
            opacity: 0;
            visibility: hidden;
            transform: translateY(12px);
            transition: opacity 0.45s cubic-bezier(0.22, 1, 0.36, 1), transform 0.45s cubic-bezier(0.22, 1, 0.36, 1), visibility 0.45s;
        }

        .slide.active { opacity: 1; visibility: visible; transform: translateY(0); z-index: 10; }

        .slide-content {
            width: 100%;
            max-width: 1220px;
            max-height: 100%;
            display: flex;
            flex-direction: column;
            gap: 18px;
        }

        .slide-header {
            display: flex;
            align-items: flex-end;
            justify-content: space-between;
            border-bottom: 2px solid rgba(9, 92, 123, 0.14);
            padding-bottom: 12px;
        }

        .eyebrow {
            display: inline-block;
            font-size: 11px;
            font-weight: 800;
            text-transform: uppercase;
            letter-spacing: 0.1em;
            color: var(--color-primary);
            margin-bottom: 4px;
        }

        h2.slide-h2 {
            font-family: var(--typography-font-heading);
            font-size: clamp(22px, 2.3vw, 32px);
            font-weight: 700;
            color: var(--color-text-main);
            line-height: 1.15;
        }

        .slide-subtitle { font-size: 13.5px; color: var(--color-text-muted); font-weight: 500; text-align: right; max-width: 360px; }

        .card {
            background: var(--color-card);
            border-radius: 16px;
            padding: 20px 22px;
            box-shadow: var(--shadow-card);
            border: 1px solid rgba(203, 213, 225, 0.7);
        }

        .card-navy {
            background: linear-gradient(135deg, #095c7b 0%, #064259 100%);
            color: #ffffff;
            border: none;
            box-shadow: 0 20px 40px -10px rgba(9, 92, 123, 0.35);
        }

        .card-title {
            font-family: var(--typography-font-heading);
            font-size: 16px;
            font-weight: 700;
            color: var(--color-primary);
            margin-bottom: 12px;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
        }

        .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; }
        .grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; }
        .grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }

        .kpi-card {
            background: #ffffff;
            border-radius: 14px;
            padding: 18px 20px;
            border-left: 4px solid var(--color-primary);
            box-shadow: var(--shadow-card);
        }

        .kpi-value {
            font-family: var(--typography-font-heading);
            font-size: clamp(24px, 2.2vw, 32px);
            font-weight: 700;
            color: var(--color-primary);
            line-height: 1.1;
        }

        .kpi-label {
            font-size: 12.5px;
            font-weight: 700;
            color: var(--color-text-main);
            margin-top: 6px;
            text-transform: uppercase;
            letter-spacing: 0.04em;
        }

        .kpi-desc { font-size: 12px; color: var(--color-text-muted); margin-top: 4px; line-height: 1.4; }

        ul.feature-list { list-style: none; display: flex; flex-direction: column; gap: 8px; }

        ul.feature-list li {
            font-size: 13px;
            line-height: 1.45;
            color: #334155;
            padding-left: 18px;
            position: relative;
        }

        ul.feature-list li::before {
            content: "✓";
            position: absolute;
            left: 0;
            top: 0;
            color: var(--color-accent-green);
            font-weight: 800;
        }

        .badge {
            display: inline-block;
            padding: 3px 9px;
            border-radius: 999px;
            font-size: 11px;
            font-weight: 700;
            background: var(--color-primary-light);
            color: var(--color-primary);
            white-space: nowrap;
        }

        .badge-green { background: #dcfce7; color: #166534; }
        .badge-amber { background: #fef9c3; color: #854d0e; }
        .badge-purple { background: #f3e8ff; color: #6b21a8; }

        .release-table-wrap {
            max-height: calc(100vh - 240px);
            overflow-y: auto;
            border-radius: 12px;
            border: 1px solid var(--color-border);
            background: #ffffff;
        }

        table.release-table { width: 100%; border-collapse: collapse; font-size: 12px; }

        table.release-table th {
            position: sticky;
            top: 0;
            background: #095c7b;
            color: #ffffff;
            text-align: left;
            padding: 10px 12px;
            font-weight: 700;
            font-size: 11px;
            text-transform: uppercase;
            letter-spacing: 0.05em;
            z-index: 2;
        }

        table.release-table td {
            padding: 8px 12px;
            border-bottom: 1px solid #e2e8f0;
            color: #1e293b;
            vertical-align: top;
        }

        table.release-table tr:nth-child(even) td { background: #f8fafc; }

        .nav-controls {
            position: fixed;
            bottom: 16px;
            left: 50%;
            transform: translateX(-50%);
            display: flex;
            align-items: center;
            gap: 14px;
            background: rgba(255, 255, 255, 0.96);
            backdrop-filter: blur(8px);
            padding: 8px 18px;
            border-radius: 999px;
            box-shadow: 0 8px 25px rgba(15, 23, 42, 0.12);
            border: 1px solid rgba(9, 92, 123, 0.15);
            z-index: 950;
        }

        .nav-btn {
            background: var(--color-primary-light);
            color: var(--color-primary);
            border: none;
            width: 32px;
            height: 32px;
            border-radius: 50%;
            cursor: pointer;
            font-size: 15px;
            font-weight: 700;
            display: flex;
            align-items: center;
            justify-content: center;
            transition: all 0.2s;
        }

        .nav-btn:hover { background: var(--color-primary); color: #ffffff; }

        .slide-dots { display: flex; gap: 7px; align-items: center; }

        .dot {
            width: 8px;
            height: 8px;
            border-radius: 50%;
            background: #cbd5e1;
            cursor: pointer;
            transition: all 0.25s;
        }

        .dot.active { width: 22px; border-radius: 999px; background: var(--color-primary); }

        .slide-counter { font-size: 12px; font-weight: 700; color: var(--color-primary); min-width: 44px; text-align: center; }

        @page { size: landscape; margin: 0; }

        @media print {
            body { overflow: visible !important; background: #d0dfcd !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
            .progress-bar, .nav-controls, .topbar-actions { display: none !important; }
            .deck-topbar { position: static; padding: 12px 24px 0; }
            .slide-deck { height: auto; }
            .slide {
                position: relative !important;
                opacity: 1 !important;
                visibility: visible !important;
                transform: none !important;
                height: 100vh !important;
                page-break-after: always !important;
                break-after: page !important;
                padding: 36px 40px !important;
            }
            .release-table-wrap { max-height: none; overflow: visible; }
        }
    </style>
</head>

<body>
    <div class="progress-bar" id="progressBar"></div>

    <div class="deck-topbar">
        <div class="brand-pill">
            <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" />
            <span>MailPlus Digital Ecosystem • Weekly Release Report (Last 7 Days)</span>
        </div>
        <div class="topbar-actions">
            <button class="action-btn" onclick="window.print()" title="Save as PDF or Print">
                🖨️ Export PDF / Print Deck
            </button>
        </div>
    </div>

    <div class="slide-deck">

        <!-- SLIDE 1: Cover / Title Slide -->
        <div class="slide active">
            <div class="slide-content" style="max-width: 1160px;">
                <div class="card-navy" style="padding: 44px 50px; border-radius: 24px;">
                    <div
                        style="display: inline-flex; align-items: center; gap: 10px; background: rgba(255,255,255,0.14); padding: 6px 16px; border-radius: 999px; font-size: 12px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 18px;">
                        <span>📅 Weekly Sprint Window: ${escapeHtml(windowLongLabel)} (Last 7 Days)</span>
                    </div>
                    <h1
                        style="font-family: var(--typography-font-heading); font-size: clamp(32px, 4vw, 52px); font-weight: 700; line-height: 1.1; margin-bottom: 16px;">
                        MailPlus Digital Platforms<br />
                        <span style="color: #93c5fd;">Weekly Engineering &amp; Product Updates</span>
                    </h1>
                    <p
                        style="font-size: clamp(15px, 1.4vw, 18.5px); color: #e2e8f0; max-width: 920px; line-height: 1.55; margin-bottom: 30px;">
                        Executive summary of <strong>${totalCount} production deployments</strong> shipped over the <strong>last 7
                            days (${escapeHtml(rangeLabel)})</strong> across <strong>ProspectPlus CRM</strong>,
                        <strong>LocalMile Plus</strong>, <strong>LPO Plus</strong>, and the <strong>MailPlus Corporate
                            Website</strong>.
                    </p>
                    <div class="grid-4" style="gap: 14px;">
                        <div
                            style="background: rgba(255,255,255,0.1); padding: 16px 18px; border-radius: 14px; border: 1px solid rgba(255,255,255,0.15);">
                            <div style="font-size: 28px; font-weight: 800; color: #ffffff;">${prospectCommits.length}</div>
                            <div style="font-size: 12.5px; color: #93c5fd; font-weight: 700;">ProspectPlus CRM</div>
                            <div style="font-size: 11px; color: #cbd5e1; margin-top: 2px;">Invoicing, Debt, NetSuite &amp; CS</div>
                        </div>
                        <div
                            style="background: rgba(255,255,255,0.1); padding: 16px 18px; border-radius: 14px; border: 1px solid rgba(255,255,255,0.15);">
                            <div style="font-size: 28px; font-weight: 800; color: #fde047;">${localmileCommits.length}</div>
                            <div style="font-size: 12.5px; color: #fde047; font-weight: 700;">LocalMile Plus</div>
                            <div style="font-size: 11px; color: #cbd5e1; margin-top: 2px;">${localmileCommits.length === 0 ? 'No new releases this window' : 'Last-Mile &amp; Proofs'}</div>
                        </div>
                        <div
                            style="background: rgba(255,255,255,0.1); padding: 16px 18px; border-radius: 14px; border: 1px solid rgba(255,255,255,0.15);">
                            <div style="font-size: 28px; font-weight: 800; color: #86efac;">${lpoCommits.length}</div>
                            <div style="font-size: 12.5px; color: #86efac; font-weight: 700;">LPO Plus</div>
                            <div style="font-size: 11px; color: #cbd5e1; margin-top: 2px;">${lpoCommits.length === 0 ? 'No new releases this window' : 'LPO Connect Updates'}</div>
                        </div>
                        <div
                            style="background: rgba(255,255,255,0.1); padding: 16px 18px; border-radius: 14px; border: 1px solid rgba(255,255,255,0.15);">
                            <div style="font-size: 28px; font-weight: 800; color: #f9a8d4;">${websiteCommits.length}</div>
                            <div style="font-size: 12.5px; color: #f9a8d4; font-weight: 700;">MailPlus Website</div>
                            <div style="font-size: 11px; color: #cbd5e1; margin-top: 2px;">Surcharges, Forms &amp; Territories</div>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <!-- SLIDE 2: Last 7 Days Executive Overview -->
        <div class="slide">
            <div class="slide-content">
                <div class="slide-header">
                    <div>
                        <span class="eyebrow">01 • Weekly Ecosystem Overview (Last 7 Days)</span>
                        <h2 class="slide-h2">7-Day Delivery Velocity &amp; Scope (${escapeHtml(rangeLabel)})</h2>
                    </div>
                    <div class="slide-subtitle">4 Connected Platforms • ${totalCount} Production Releases in the Last 7 Days</div>
                </div>

                <div class="grid-4">
                    <div class="kpi-card">
                        <div class="kpi-value">${prospectCommits.length}</div>
                        <div class="kpi-label">ProspectPlus CRM</div>
                        <div class="kpi-desc">Invoicing Completion, Debt PDF &amp; Allocation, NetSuite Sync, Enquiries &amp; Cancellations</div>
                    </div>
                    <div class="kpi-card" style="border-left-color: #0284c7;">
                        <div class="kpi-value" style="color: #0284c7;">${localmileCommits.length}</div>
                        <div class="kpi-label">LocalMile Plus</div>
                        <div class="kpi-desc">${escapeHtml(summarizeRepo(localmileCommits, 'No new production releases in this 7-day window.'))}</div>
                    </div>
                    <div class="kpi-card" style="border-left-color: #15803d;">
                        <div class="kpi-value" style="color: #15803d;">${lpoCommits.length}</div>
                        <div class="kpi-label">LPO Plus (LPO Connect)</div>
                        <div class="kpi-desc">${escapeHtml(summarizeRepo(lpoCommits, 'No new production releases in this 7-day window.'))}</div>
                    </div>
                    <div class="kpi-card" style="border-left-color: #7c3aed;">
                        <div class="kpi-value" style="color: #7c3aed;">${websiteCommits.length}</div>
                        <div class="kpi-label">MailPlus Website</div>
                        <div class="kpi-desc">${escapeHtml(summarizeRepo(websiteCommits, 'No new production releases in this 7-day window.'))}</div>
                    </div>
                </div>

                <div class="grid-2">
                    <div class="card">
                        <div class="card-title">
                            <span>📊 7-Day Releases by Functional Pillar</span>
                            <span class="badge">${escapeHtml(rangeLabel)}</span>
                        </div>
                        <div style="height: 280px; width: 100%; position: relative;">
                            <canvas id="pillarChart"></canvas>
                        </div>
                    </div>
                    <div class="card">
                        <div class="card-title">
                            <span>📈 Daily Deployment Cadence (Last 7 Days)</span>
                            <span class="badge badge-green">${totalCount} Total Commits</span>
                        </div>
                        <div style="height: 280px; width: 100%; position: relative;">
                            <canvas id="velocityChart"></canvas>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <!-- SLIDE 3: Invoicing Completion, Proration & MP Shop -->
        <div class="slide">
            <div class="slide-content">
                <div class="slide-header">
                    <div>
                        <span class="eyebrow">02 • ProspectPlus CRM — Invoicing &amp; Billing Automation</span>
                        <h2 class="slide-h2">Invoicing Completion, MP Shop &amp; COGS Validation</h2>
                    </div>
                    <div class="slide-subtitle">${invoicingCommits.length} invoicing releases covering completion workflows, exports, proration &amp; validation</div>
                </div>

                <div class="grid-2">
                    <div class="card" style="border-top: 4px solid #095c7b;">
                        <div class="card-title">
                            <span>🧾 Monthly Invoicing Completion &amp; Exports</span>
                            <span class="badge">${invoicingCommits.length} Updates</span>
                        </div>
                        <ul class="feature-list">
                            ${buildPillarHighlights(invoicingCommits, 5)}
                        </ul>
                    </div>

                    <div class="card" style="border-top: 4px solid #15803d;">
                        <div class="card-title">
                            <span>✅ Line Validation, Proration &amp; MP Shop</span>
                            <span class="badge badge-green">Billing Integrity</span>
                        </div>
                        <ul class="feature-list">
                            ${buildPillarHighlights(invoicingCommits.slice(5), 5)}
                        </ul>
                    </div>
                </div>
            </div>
        </div>

        <!-- SLIDE 4: RTA, NetSuite & Daily Services -->
        <div class="slide">
            <div class="slide-content">
                <div class="slide-header">
                    <div>
                        <span class="eyebrow">03 • ProspectPlus CRM — NetSuite, RTA &amp; Mobile Extras</span>
                        <h2 class="slide-h2">NetSuite Sync Scaling, Fee Rules &amp; Captured Extras</h2>
                    </div>
                    <div class="slide-subtitle">${rtaCommits.length} integration releases across NetSuite, RTA batches &amp; mobile extras</div>
                </div>

                <div class="grid-2">
                    <div class="card" style="border-top: 4px solid #095c7b;">
                        <div class="card-title">
                            <span>🔗 NetSuite &amp; RTA Sync Enhancements</span>
                            <span class="badge">${rtaCommits.length} Updates</span>
                        </div>
                        <ul class="feature-list">
                            ${buildPillarHighlights(rtaCommits, 4)}
                        </ul>
                    </div>

                    <div class="card" style="border-top: 4px solid #7c3aed;">
                        <div class="card-title">
                            <span>📱 Mobile Extras &amp; Fee Rule Imports</span>
                            <span class="badge badge-purple">Automation</span>
                        </div>
                        <ul class="feature-list">
                            ${buildPillarHighlights(rtaCommits.slice(4), 4)}
                        </ul>
                    </div>
                </div>
            </div>
        </div>

        <!-- SLIDE 5: Debt Management, PDF Invoices & Tasks -->
        <div class="slide">
            <div class="slide-content">
                <div class="slide-header">
                    <div>
                        <span class="eyebrow">04 • ProspectPlus CRM — Debt &amp; Collections</span>
                        <h2 class="slide-h2">Debt Allocation Engine, Invoice PDFs &amp; Task Snooze</h2>
                    </div>
                    <div class="slide-subtitle">${debtCommits.length} releases empowering collections, NetSuite payment matching &amp; templates</div>
                </div>

                <div class="grid-2">
                    <div class="card" style="border-top: 4px solid #095c7b;">
                        <div class="card-title">
                            <span>💳 Debt Workbench, PDFs &amp; Allocations</span>
                            <span class="badge">${debtCommits.length} Updates</span>
                        </div>
                        <ul class="feature-list">
                            ${buildPillarHighlights(debtCommits, 4)}
                        </ul>
                    </div>

                    <div class="card" style="border-top: 4px solid #15803d;">
                        <div class="card-title">
                            <span>⏰ Task Snooze, Templates &amp; Unallocated Payments</span>
                            <span class="badge badge-green">Workflows</span>
                        </div>
                        <ul class="feature-list">
                            ${buildPillarHighlights(debtCommits.slice(4), 4)}
                        </ul>
                    </div>
                </div>
            </div>
        </div>

        <!-- SLIDE 6: Cancellations, Enquiries, Surveys & Platform -->
        <div class="slide">
            <div class="slide-content">
                <div class="slide-header">
                    <div>
                        <span class="eyebrow">05 • ProspectPlus CRM — CS, Retention, Exports &amp; Platform</span>
                        <h2 class="slide-h2">Retention History, Enquiries, Surveys &amp; Export Controls</h2>
                    </div>
                    <div class="slide-subtitle">${csCommits.length + platformCommits.length} releases across CS retention, surveys, permissions &amp; UI</div>
                </div>

                <div class="grid-2">
                    <div class="card">
                        <div class="card-title">
                            <span>📉 Cancellations, Enquiries &amp; Surveys</span>
                            <span class="badge badge-green">${csCommits.length} Updates</span>
                        </div>
                        <ul class="feature-list">
                            ${buildPillarHighlights(csCommits, 5)}
                        </ul>
                    </div>

                    <div class="card">
                        <div class="card-title">
                            <span>🔐 Platform, Permissions, 2FA &amp; UI Polish</span>
                            <span class="badge">${platformCommits.length} Updates</span>
                        </div>
                        <ul class="feature-list">
                            ${buildPillarHighlights(platformCommits, 5)}
                        </ul>
                    </div>
                </div>
            </div>
        </div>

        <!-- SLIDE 7: LocalMile Plus, LPO Plus & MailPlus Website -->
        <div class="slide">
            <div class="slide-content">
                <div class="slide-header">
                    <div>
                        <span class="eyebrow">06 • Partner, Last-Mile &amp; Web Platforms (${escapeHtml(rangeLabel)})</span>
                        <h2 class="slide-h2">LocalMile Plus, LPO Plus &amp; MailPlus Website Updates</h2>
                    </div>
                    <div class="slide-subtitle">Cross-ecosystem production status across companion platforms</div>
                </div>

                <div class="grid-3">
                    <div class="card" style="border-top: 4px solid #0284c7;">
                        <div class="card-title">
                            <span>🚚 LocalMile Plus</span>
                            <span class="badge">${localmileCommits.length} Releases</span>
                        </div>
                        <ul class="feature-list">
                            ${buildPillarHighlights(localmileCommits, 4)}
                        </ul>
                    </div>

                    <div class="card" style="border-top: 4px solid #15803d;">
                        <div class="card-title">
                            <span>🏤 LPO Plus</span>
                            <span class="badge badge-green">${lpoCommits.length} Releases</span>
                        </div>
                        <ul class="feature-list">
                            ${buildPillarHighlights(lpoCommits, 4)}
                        </ul>
                    </div>

                    <div class="card" style="border-top: 4px solid #7c3aed;">
                        <div class="card-title">
                            <span>🌐 MailPlus Website</span>
                            <span class="badge badge-purple">${websiteCommits.length} Releases</span>
                        </div>
                        <ul class="feature-list">
                            ${buildPillarHighlights(websiteCommits, 4)}
                        </ul>
                    </div>
                </div>
            </div>
        </div>

        <!-- SLIDE 8: Complete 7-Day Cross-Platform Chronological Release Log -->
        <div class="slide">
            <div class="slide-content">
                <div class="slide-header">
                    <div>
                        <span class="eyebrow">07 • 7-Day Release Audit Log</span>
                        <h2 class="slide-h2">Chronological Deployment Log (${escapeHtml(rangeLabel)})</h2>
                    </div>
                    <div class="slide-subtitle">All ${totalCount} production deployments across ProspectPlus CRM, LocalMile Plus,
                        LPO Plus &amp; MailPlus Website</div>
                </div>

                <div class="release-table-wrap">
                    <table class="release-table">
                        <thead>
                            <tr>
                                <th style="width: 80px;">Date</th>
                                <th style="width: 145px;">Project</th>
                                <th style="width: 175px;">Domain</th>
                                <th>Key Deliverable / Update (Last 7 Days)</th>
                                <th style="width: 85px;">Commit</th>
                            </tr>
                        </thead>
                        <tbody>
${logRowsHtml}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>

    </div><!-- /.slide-deck -->

    <div class="nav-controls">
        <button class="nav-btn" onclick="prevSlide()" title="Previous Slide (Left Arrow)">←</button>
        <div class="slide-dots" id="slideDots"></div>
        <span class="slide-counter"><span id="current">1</span> / <span id="total">8</span></span>
        <button class="nav-btn" onclick="nextSlide()" title="Next Slide (Right Arrow)">→</button>
    </div>

    <script>
        const slides = document.querySelectorAll('.slide');
        const total = slides.length;
        let current = 1;

        document.getElementById('total').textContent = total;
        const dotsContainer = document.getElementById('slideDots');

        for (let i = 1; i <= total; i++) {
            const dot = document.createElement('div');
            dot.className = 'dot' + (i === 1 ? ' active' : '');
            dot.onclick = (e) => {
                e.stopPropagation();
                showSlide(i);
            };
            dotsContainer.appendChild(dot);
        }

        function showSlide(n) {
            if (n < 1) n = 1;
            if (n > total) n = total;
            current = n;
            slides.forEach((s, i) => s.classList.toggle('active', i === n - 1));
            document.querySelectorAll('.dot').forEach((d, i) => d.classList.toggle('active', i === n - 1));
            document.getElementById('current').textContent = n;
            document.getElementById('progressBar').style.width = (n / total * 100) + '%';
        }

        function nextSlide() { showSlide(current + 1); }
        function prevSlide() { showSlide(current - 1); }

        document.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
                e.preventDefault();
                nextSlide();
            }
            if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
                e.preventDefault();
                prevSlide();
            }
        });

        showSlide(1);

        const pillarCtx = document.getElementById('pillarChart');
        if (pillarCtx) {
            new Chart(pillarCtx, {
                type: 'bar',
                data: {
                    labels: ${JSON.stringify(pillarNames)},
                    datasets: [{
                        label: 'Releases (Last 7 Days)',
                        data: ${JSON.stringify(pillarCounts)},
                        backgroundColor: ['#095c7b', '#15803d', '#0284c7', '#eab308', '#475569', '#7c3aed', '#0d9488', '#16a34a'],
                        borderRadius: 6
                    }]
                },
                options: {
                    indexAxis: 'y',
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        x: { beginAtZero: true, ticks: { stepSize: 3, color: '#475569', font: { size: 11 } }, grid: { color: '#f1f5f9' } },
                        y: { ticks: { color: '#0f172a', font: { size: 11, weight: '600' } }, grid: { display: false } }
                    }
                }
            });
        }

        const velocityCtx = document.getElementById('velocityChart');
        if (velocityCtx) {
            new Chart(velocityCtx, {
                type: 'line',
                data: {
                    labels: ${JSON.stringify(dailyLabels)},
                    datasets: [{
                        label: 'Daily Ecosystem Deployments (Last 7 Days)',
                        data: ${JSON.stringify(dailyCounts)},
                        borderColor: '#095c7b',
                        backgroundColor: 'rgba(9, 92, 123, 0.12)',
                        borderWidth: 3,
                        pointBackgroundColor: '#095c7b',
                        pointRadius: 4,
                        fill: true,
                        tension: 0.35
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        x: { ticks: { color: '#475569', font: { size: 11, weight: '600' } }, grid: { display: false } },
                        y: { beginAtZero: true, ticks: { stepSize: 3, color: '#475569', font: { size: 11 } }, grid: { color: '#f1f5f9' } }
                    }
                }
            });
        }
    </script>
</body>

</html>`;

  const docsHtmlPath = path.resolve(rootDir, 'docs/november-2026-release-deck.html');
  const publicHtmlPath = path.resolve(rootDir, 'public/november-2026-release-deck.html');
  const summaryJsonPath = path.resolve(rootDir, 'docs/weekly-release-deck-summary.json');

  fs.writeFileSync(docsHtmlPath, html, 'utf-8');
  fs.writeFileSync(publicHtmlPath, html, 'utf-8');

  const summary: WeeklyDeckSummary = {
    periodLabel: rangeLabel,
    windowLongLabel,
    attachmentName,
    totalCount,
    generatedAt: now.toISOString(),
    repos: {
      prospectplus: {
        count: prospectCommits.length,
        summary: summarizeRepo(prospectCommits, 'No new releases in this 7-day window.'),
      },
      localmile: {
        count: localmileCommits.length,
        summary: summarizeRepo(localmileCommits, 'No new releases in this 7-day window.'),
      },
      lpo: {
        count: lpoCommits.length,
        summary: summarizeRepo(lpoCommits, 'No new releases in this 7-day window.'),
      },
      website: {
        count: websiteCommits.length,
        summary: summarizeRepo(websiteCommits, 'No new releases in this 7-day window.'),
      },
    },
  };

  fs.writeFileSync(summaryJsonPath, JSON.stringify(summary, null, 2), 'utf-8');

  console.log(
    `[Generate Release Deck] Generated ${rangeLabel} deck (${totalCount} releases: CRM=${prospectCommits.length}, LocalMile=${localmileCommits.length}, LPO=${lpoCommits.length}, Website=${websiteCommits.length})`
  );
  console.log(`  - ${docsHtmlPath}`);
  console.log(`  - ${publicHtmlPath}`);
  console.log(`  - ${summaryJsonPath}`);
}

main();
