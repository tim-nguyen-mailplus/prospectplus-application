/**
 * One-off script to interact with MailPlus Services API v2
 *
 * Endpoint: https://app.mailplus.com.au/api/v2/services
 * Supports: POST (send services), PUT, GET (list / by document_id), DELETE (soft delete)
 *
 * Usage examples:
 *   # 1. Send services for single document_id (POST):
 *   npx tsx scripts/send-services.ts 1818655
 *
 *   # 2. Send services for multiple document IDs (POST):
 *   npx tsx scripts/send-services.ts 1818655 1818656
 *
 *   # 3. Custom JSON payload:
 *   npx tsx scripts/send-services.ts --data='[{"document_id": 1818655}]'
 *
 *   # 4. GET list of services:
 *   npx tsx scripts/send-services.ts --method=GET
 *
 *   # 5. GET service by document_id:
 *   npx tsx scripts/send-services.ts --method=GET --id=1818655
 *
 *   # 6. PUT (update services):
 *   npx tsx scripts/send-services.ts --method=PUT --data='[{"document_id": 1818655, "status": "active"}]'
 *
 *   # 7. DELETE (soft delete service):
 *   npx tsx scripts/send-services.ts --method=DELETE --id=1818655
 */

import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';

// Automatically load .env.local and .env
dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config();

const BASE_URL = 'https://app.mailplus.com.au/api/v2/services';

function printHelp() {
  console.log(`
MailPlus Services API Caller
============================
Base Endpoint: ${BASE_URL}

Usage:
  npx tsx scripts/send-services.ts [document_ids...] [options]

Options:
  --method=<POST|GET|PUT|DELETE>  HTTP method (default: POST)
  --id=<document_id>              Document ID for GET or DELETE
  --data='<json_string>'          Custom JSON payload string
  --file=<path_to_json_file>      Read JSON payload from file
  --api-key=<key>                 Override API key (defaults to GENERAL_API_KEY from .env.local)
  --endpoint=<url>                Override base URL
  --dry-run                       Print request details without making the actual HTTP call
  -h, --help                      Show this help message

Examples:
  npx tsx scripts/send-services.ts 1818655
  npx tsx scripts/send-services.ts 1818655 1818656
  npx tsx scripts/send-services.ts --method=GET
  npx tsx scripts/send-services.ts --method=GET --id=1818655
  npx tsx scripts/send-services.ts --method=DELETE --id=1818655
  npx tsx scripts/send-services.ts --method=PUT --data='[{"document_id": 1818655}]'
`);
}

function maskKey(key: string): string {
  if (!key || key.length < 8) return '****';
  return `${key.slice(0, 4)}...${key.slice(-4)}`;
}

async function main() {
  const args = process.argv.slice(2);

  if (args.includes('-h') || args.includes('--help')) {
    printHelp();
    process.exit(0);
  }

  // Parse arguments and flags
  let method = 'POST';
  let documentIdFromFlag: string | number | null = null;
  let customDataStr: string | null = null;
  let filePath: string | null = null;
  let customApiKey: string | null = null;
  let endpoint = BASE_URL;
  let dryRun = false;
  const positionalDocIds: number[] = [];

  for (const arg of args) {
    if (arg.startsWith('--method=')) {
      method = arg.split('=')[1].toUpperCase();
    } else if (arg.startsWith('--id=')) {
      documentIdFromFlag = arg.split('=')[1];
    } else if (arg.startsWith('--data=')) {
      customDataStr = arg.slice('--data='.length);
    } else if (arg.startsWith('--file=')) {
      filePath = arg.split('=')[1];
    } else if (arg.startsWith('--api-key=')) {
      customApiKey = arg.split('=')[1];
    } else if (arg.startsWith('--endpoint=')) {
      endpoint = arg.split('=')[1];
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (/^\d+$/.test(arg)) {
      positionalDocIds.push(Number(arg));
    }
  }

  // Determine API Key
  const apiKey =
    customApiKey ||
    process.env.GENERAL_API_KEY ||
    process.env.MAILPLUS_GENERAL_API_KEY ||
    process.env.RTA_GENERAL_API_KEY ||
    '';

  if (!apiKey) {
    console.error('❌ Error: GENERAL-API-KEY is missing.');
    console.error('Please configure GENERAL_API_KEY in .env.local or pass --api-key=<key>');
    process.exit(1);
  }

  // Resolve target URL and payload
  let targetUrl = endpoint;
  let bodyPayload: any = null;

  if (filePath) {
    const fullPath = path.resolve(process.cwd(), filePath);
    if (!fs.existsSync(fullPath)) {
      console.error(`❌ Error: File not found at ${fullPath}`);
      process.exit(1);
    }
    const content = fs.readFileSync(fullPath, 'utf-8');
    bodyPayload = JSON.parse(content);
  } else if (customDataStr) {
    try {
      bodyPayload = JSON.parse(customDataStr);
    } catch (err: any) {
      console.error(`❌ Error parsing JSON from --data: ${err.message}`);
      process.exit(1);
    }
  } else if (method === 'POST' || method === 'PUT') {
    // Collect doc IDs from positional args or --id, default to 1818655 if none given
    let idsToSend: number[] = [];
    if (positionalDocIds.length > 0) {
      idsToSend = positionalDocIds;
    } else if (documentIdFromFlag) {
      idsToSend = [Number(documentIdFromFlag)];
    } else {
      idsToSend = [1818655];
      console.log('ℹ️  No document_id provided; defaulting to document_id 1818655.');
    }

    bodyPayload = idsToSend.map((id) => ({
      document_id: id,
    }));
  }

  // Handle GET / DELETE URL formatting when document_id is provided
  if ((method === 'GET' || method === 'DELETE') && (documentIdFromFlag || positionalDocIds.length > 0)) {
    const docId = documentIdFromFlag || positionalDocIds[0];
    // Check if endpoint should append path or query param
    // Standard REST convention: /services/{id} or /services?document_id={id}
    // We append query parameter or path depending on what user prefers, defaulting to /<id>
    targetUrl = `${endpoint}/${docId}`;
  }

  console.log('\n========================================');
  console.log('🚀 MailPlus Services API Request');
  console.log('========================================');
  console.log(`Method:          ${method}`);
  console.log(`URL:             ${targetUrl}`);
  console.log(`GENERAL-API-KEY: ${maskKey(apiKey)}`);
  if (bodyPayload) {
    console.log(`Payload:`);
    console.log(JSON.stringify(bodyPayload, null, 2));
  }
  console.log('========================================\n');

  if (dryRun) {
    console.log('🔍 [DRY RUN] Request was NOT dispatched. Remove --dry-run to send.');
    return;
  }

  const headers: Record<string, string> = {
    'GENERAL-API-KEY': apiKey,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  const fetchOptions: RequestInit = {
    method,
    headers,
  };

  if (bodyPayload && (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE')) {
    fetchOptions.body = JSON.stringify(bodyPayload);
  }

  const startTime = Date.now();
  try {
    const response = await fetch(targetUrl, fetchOptions);
    const duration = Date.now() - startTime;

    console.log(`📡 Response Status: ${response.status} ${response.statusText} (${duration}ms)`);

    const contentType = response.headers.get('content-type') || '';
    const responseText = await response.text();

    if (contentType.includes('application/json')) {
      try {
        const jsonResponse = JSON.parse(responseText);
        console.log('\n📦 Response Body:');
        console.log(JSON.stringify(jsonResponse, null, 2));
      } catch {
        console.log('\n📦 Response Body (raw):', responseText);
      }
    } else {
      console.log('\n📦 Response Body:', responseText);
    }

    if (response.ok) {
      console.log(`\n✅ Request completed successfully.`);
    } else {
      console.error(`\n❌ Request returned non-2xx status code (${response.status}).`);
      process.exitCode = 1;
    }
  } catch (error: any) {
    console.error(`\n❌ Network/Fetch Error:`, error.message || error);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
