/**
 * Standalone Barcode Ticket & Notes Extractor CLI Script
 *
 * Extracts tickets, complete notes (root, staffNotes, actions), and scan history
 * for barcodes based on customer, ticket date range, or scan date range.
 *
 * Usage:
 *   npx tsx --env-file=.env.local scripts/extract-barcode-tickets.ts \
 *     --customer="MP-10294" \
 *     --output="customer-audit.csv"
 *
 * Flags:
 *   --customer=<name_or_acc>   Customer Company Name or Account Number (e.g. MP-10294)
 *   --ticket-from=<YYYY-MM-DD> Ticket creation start date
 *   --ticket-to=<YYYY-MM-DD>   Ticket creation end date
 *   --scan-from=<YYYY-MM-DD>   Barcode scan event start date
 *   --scan-to=<YYYY-MM-DD>     Barcode scan event end date
 *   --barcodes=<codes>         Comma-separated list of barcodes or connotes
 *   --barcodes-file=<path>     Path to text file containing barcodes (one per line)
 *   --limit=<N>                Max tickets to extract (default: 200)
 *   --output=<path>            Target CSV output file (default: stdout or ./barcode-extract-YYYYMMDD.csv)
 *   --json                     Output JSON instead of CSV
 *   --stdout                   Print to console instead of file
 */

import fs from 'fs';
import path from 'path';
import {
  extractTicketsAndNotes,
  convertExtractedTicketsToCsv,
  ExtractTicketsFilter,
} from '../src/lib/ticket-extractor';

// Parse command line arguments
const args = process.argv.slice(2);

function getArgVal(name: string): string | undefined {
  const prefix = `--${name}=`;
  const match = args.find((a) => a.startsWith(prefix));
  if (match) return match.substring(prefix.length).trim();

  const idx = args.indexOf(`--${name}`);
  if (idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith('--')) {
    return args[idx + 1].trim();
  }
  return undefined;
}

const customer = getArgVal('customer');
const ticketFrom = getArgVal('ticket-from');
const ticketTo = getArgVal('ticket-to');
const scanFrom = getArgVal('scan-from');
const scanTo = getArgVal('scan-to');
let barcodesArg = getArgVal('barcodes');
const barcodesFile = getArgVal('barcodes-file');
const limitStr = getArgVal('limit');
let outputPath = getArgVal('output');
const isJson = args.includes('--json');
const isStdout = args.includes('--stdout');

if (barcodesFile && fs.existsSync(barcodesFile)) {
  const fileContent = fs.readFileSync(barcodesFile, 'utf-8');
  barcodesArg = barcodesArg ? `${barcodesArg}\n${fileContent}` : fileContent;
}

const filters: ExtractTicketsFilter = {
  customerQuery: customer,
  ticketDateFrom: ticketFrom,
  ticketDateTo: ticketTo,
  scanDateFrom: scanFrom,
  scanDateTo: scanTo,
  barcodes: barcodesArg,
  limit: limitStr ? parseInt(limitStr, 10) : 250,
  includeSubcollections: true,
};

async function main() {
  console.log('====================================================');
  console.log('   MailPlus Barcode Ticket & Notes Extractor CLI   ');
  console.log('====================================================');
  console.log('Parameters:');
  if (customer) console.log(`  • Customer:        ${customer}`);
  if (ticketFrom || ticketTo) console.log(`  • Ticket Date:     ${ticketFrom || 'Any'} -> ${ticketTo || 'Any'}`);
  if (scanFrom || scanTo) console.log(`  • Scan Date:       ${scanFrom || 'Any'} -> ${scanTo || 'Any'}`);
  if (barcodesArg) console.log(`  • Barcodes:        Provided directly / via file`);
  console.log(`  • Ticket Limit:    ${filters.limit}`);
  console.log('----------------------------------------------------');
  console.log('Extracting from Firestore...');

  const startTime = Date.now();
  const result = await extractTicketsAndNotes(filters);
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);

  console.log(`Extraction complete in ${elapsed}s!`);
  console.log(`  ✓ Total Tickets:     ${result.totalTickets}`);
  console.log(`  ✓ Unique Barcodes:   ${result.uniqueBarcodes}`);

  const totalStaffNotes = result.tickets.reduce((acc, t) => acc + t.staffNotes.length, 0);
  const totalActions = result.tickets.reduce((acc, t) => acc + t.actions.length, 0);
  console.log(`  ✓ Notes Retrieved:   ${totalStaffNotes} staff notes, ${totalActions} actions`);

  if (result.tickets.length === 0) {
    console.log('\nNo tickets found matching the given parameters.');
    return;
  }

  if (isStdout) {
    if (isJson) {
      console.log(JSON.stringify(result.tickets, null, 2));
    } else {
      console.log(convertExtractedTicketsToCsv(result.tickets));
    }
    return;
  }

  // Determine output path
  if (!outputPath) {
    const dateTag = new Date().toISOString().split('T')[0];
    const ext = isJson ? 'json' : 'csv';
    outputPath = path.join(process.cwd(), `barcode-tickets-export-${dateTag}.${ext}`);
  }

  if (isJson) {
    fs.writeFileSync(outputPath, JSON.stringify(result.tickets, null, 2), 'utf-8');
  } else {
    const csvContent = convertExtractedTicketsToCsv(result.tickets);
    fs.writeFileSync(outputPath, csvContent, 'utf-8');
  }

  const stat = fs.statSync(outputPath);
  console.log(`\nExport successfully written to:`);
  console.log(`  -> ${outputPath} (${(stat.size / 1024).toFixed(1)} KB)`);
  console.log('====================================================\n');
}

main().catch((err) => {
  console.error('\nExtraction failed:', err);
  process.exit(1);
});
