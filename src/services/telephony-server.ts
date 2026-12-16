import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import type { TelephonySettings, TelephonyProviderType } from '@/lib/types';
import { testDialpadConnection } from './telephony/dialpad-provider';
import { testTelcodeConnection } from './telephony/telcode-provider';
import { test8x8Connection } from './telephony/eight-by-eight-provider';

const db = getFirestore(adminApp);
const SETTINGS_DOC_PATH = 'system_settings/telephony';

let cachedSettings: TelephonySettings | null = null;
let cacheExpiry = 0;

/**
 * Gets the current telephony settings from Firestore with a 30-second server cache.
 */
export async function getTelephonySettingsServer(forceFresh = false): Promise<TelephonySettings> {
  const now = Date.now();
  if (!forceFresh && cachedSettings && now < cacheExpiry) {
    return cachedSettings;
  }

  try {
    const snap = await db.doc(SETTINGS_DOC_PATH).get();
    if (snap.exists) {
      const data = snap.data() as TelephonySettings;
      const resolvedActive: TelephonyProviderType =
        data.activeProvider && data.activeProvider !== 'aircall'
          ? data.activeProvider
          : 'telcode';
      cachedSettings = {
        activeProvider: resolvedActive,
        // AirCall licenses suspended: force disabled
        aircall: {
          enabled: false,
          apiId: '',
          apiToken: '',
          webhookSecret: '',
        },
        dialpad: {
          enabled: data.dialpad?.enabled !== false,
          apiKey: data.dialpad?.apiKey || process.env.DIALPAD_API_KEY || '',
          webhookSecret: data.dialpad?.webhookSecret || process.env.WEBHOOK_SECRET || '',
          webhookId: data.dialpad?.webhookId || '',
          officeId: data.dialpad?.officeId || '',
        },
        telcode: {
          enabled: data.telcode?.enabled !== false,
          apiKey: data.telcode?.apiKey || process.env.TELCODE_API_KEY || '',
          apiSecret: data.telcode?.apiSecret || process.env.TELCODE_API_SECRET || '',
          baseUrl: data.telcode?.baseUrl || process.env.TELCODE_API_BASE_URL || '',
          webhookSecret: data.telcode?.webhookSecret || process.env.TELCODE_WEBHOOK_SECRET || process.env.WEBHOOK_SECRET || '',
          webhookId: data.telcode?.webhookId || '',
          dialerScheme: data.telcode?.dialerScheme || 'telcode',
          outboundMode: data.telcode?.outboundMode || 'api',
          allowedIps: Array.isArray(data.telcode?.allowedIps)
            ? data.telcode.allowedIps
            : (process.env.TELCODE_ALLOWED_IPS || '').split(',').map((s) => s.trim()).filter(Boolean),
        },
        eightByEight: {
          enabled: data.eightByEight?.enabled !== false && Boolean(data.eightByEight?.apiKey || process.env.EIGHT_BY_EIGHT_API_KEY),
          pbxId: data.eightByEight?.pbxId || process.env.EIGHT_BY_EIGHT_PBX_ID || 'arrowvoiceanddata791',
          apiKey: data.eightByEight?.apiKey || process.env.EIGHT_BY_EIGHT_API_KEY || '',
          apiSecret: data.eightByEight?.apiSecret || process.env.EIGHT_BY_EIGHT_API_SECRET || '',
          webhookSecret: data.eightByEight?.webhookSecret || process.env.EIGHT_BY_EIGHT_WEBHOOK_SECRET || process.env.WEBHOOK_SECRET || '',
          allowedIps: Array.isArray(data.eightByEight?.allowedIps)
            ? data.eightByEight.allowedIps
            : (process.env.EIGHT_BY_EIGHT_ALLOWED_IPS || '').split(',').map((s) => s.trim()).filter(Boolean),
        },
        updatedAt: data.updatedAt,
        updatedBy: data.updatedBy,
      };
    } else {
      // Default initial state
      cachedSettings = {
        activeProvider: 'telcode',
        // AirCall licenses suspended:
        aircall: {
          enabled: false,
          apiId: '',
          apiToken: '',
          webhookSecret: '',
        },
        dialpad: {
          enabled: true,
          apiKey: process.env.DIALPAD_API_KEY || '',
          webhookSecret: process.env.WEBHOOK_SECRET || '',
          webhookId: '',
        },
        telcode: {
          enabled: Boolean(process.env.TELCODE_API_KEY),
          apiKey: process.env.TELCODE_API_KEY || '',
          apiSecret: process.env.TELCODE_API_SECRET || '',
          baseUrl: process.env.TELCODE_API_BASE_URL || '',
          webhookSecret: process.env.TELCODE_WEBHOOK_SECRET || process.env.WEBHOOK_SECRET || '',
          dialerScheme: 'telcode',
          outboundMode: 'api',
          allowedIps: (process.env.TELCODE_ALLOWED_IPS || '').split(',').map((s) => s.trim()).filter(Boolean),
        },
        eightByEight: {
          enabled: Boolean(process.env.EIGHT_BY_EIGHT_API_KEY),
          pbxId: process.env.EIGHT_BY_EIGHT_PBX_ID || 'arrowvoiceanddata791',
          apiKey: process.env.EIGHT_BY_EIGHT_API_KEY || '',
          apiSecret: process.env.EIGHT_BY_EIGHT_API_SECRET || '',
          webhookSecret: process.env.EIGHT_BY_EIGHT_WEBHOOK_SECRET || process.env.WEBHOOK_SECRET || '',
          allowedIps: (process.env.EIGHT_BY_EIGHT_ALLOWED_IPS || '').split(',').map((s) => s.trim()).filter(Boolean),
        },
        updatedAt: new Date().toISOString(),
        updatedBy: 'system',
      };
    }
  } catch (err) {
    console.warn('[Telephony Server] Failed to fetch settings from Firestore, fallback to env:', err);
    cachedSettings = {
      activeProvider: 'telcode',
      // AirCall licenses suspended:
      aircall: {
        enabled: false,
        apiId: '',
        apiToken: '',
        webhookSecret: '',
      },
      dialpad: {
        enabled: true,
        apiKey: process.env.DIALPAD_API_KEY || '',
        webhookSecret: process.env.WEBHOOK_SECRET || '',
      },
      telcode: {
        enabled: Boolean(process.env.TELCODE_API_KEY),
        apiKey: process.env.TELCODE_API_KEY || '',
        apiSecret: process.env.TELCODE_API_SECRET || '',
        baseUrl: process.env.TELCODE_API_BASE_URL || '',
        webhookSecret: process.env.TELCODE_WEBHOOK_SECRET || process.env.WEBHOOK_SECRET || '',
        dialerScheme: 'telcode',
        outboundMode: 'api',
        allowedIps: (process.env.TELCODE_ALLOWED_IPS || '').split(',').map((s) => s.trim()).filter(Boolean),
      },
      eightByEight: {
        enabled: Boolean(process.env.EIGHT_BY_EIGHT_API_KEY),
        pbxId: process.env.EIGHT_BY_EIGHT_PBX_ID || 'arrowvoiceanddata791',
        apiKey: process.env.EIGHT_BY_EIGHT_API_KEY || '',
        apiSecret: process.env.EIGHT_BY_EIGHT_API_SECRET || '',
        webhookSecret: process.env.EIGHT_BY_EIGHT_WEBHOOK_SECRET || process.env.WEBHOOK_SECRET || '',
        allowedIps: (process.env.EIGHT_BY_EIGHT_ALLOWED_IPS || '').split(',').map((s) => s.trim()).filter(Boolean),
      },
      updatedAt: new Date().toISOString(),
      updatedBy: 'fallback',
    };
  }

  cacheExpiry = now + 30000; // 30s cache
  return cachedSettings;
}

/**
 * Updates the telephony settings in Firestore (Superadmin action).
 */
export async function updateTelephonySettingsServer(
  updates: Partial<TelephonySettings>,
  updatedBy: string
): Promise<TelephonySettings> {
  const current = await getTelephonySettingsServer(true);
  const merged: TelephonySettings = {
    ...current,
    ...updates,
    aircall: {
      ...current.aircall,
      ...(updates.aircall || {}),
    },
    dialpad: {
      ...current.dialpad,
      ...(updates.dialpad || {}),
    },
    telcode: {
      ...current.telcode,
      ...(updates.telcode || {}),
    },
    eightByEight: {
      ...current.eightByEight,
      ...(updates.eightByEight || {}),
    },
    updatedAt: new Date().toISOString(),
    updatedBy,
  };

  await db.doc(SETTINGS_DOC_PATH).set(merged, { merge: true });
  cachedSettings = merged;
  cacheExpiry = Date.now() + 30000;
  return merged;
}

/**
 * Tests the connection for the specified telephony provider.
 */
export async function testProviderConnectionServer(
  provider: TelephonyProviderType,
  customApiKey?: string
): Promise<{ success: boolean; message: string; details?: any }> {
  if (provider === 'telcode') {
    const settings = await getTelephonySettingsServer();
    const res = await testTelcodeConnection(customApiKey, settings.telcode?.baseUrl);
    if (res.success) {
      return {
        success: true,
        message: `Successfully connected to Telcode API!${typeof res.userCount === 'number' ? ` (Found ${res.userCount} items)` : ''}`,
        details: res,
      };
    }
    return {
      success: false,
      message: res.error || 'Failed to connect to Telcode API',
      details: res,
    };
  } else if (provider === 'dialpad') {
    const res = await testDialpadConnection(customApiKey);
    if (res.success) {
      return {
        success: true,
        message: `Successfully connected to Dialpad API! (Found ${res.userCount ?? 0} active users)`,
        details: res,
      };
    } else {
      return {
        success: false,
        message: res.error || 'Failed to connect to Dialpad API',
        details: res,
      };
    }
  } else if (provider === '8x8') {
    const settings = await getTelephonySettingsServer();
    const res = await test8x8Connection(customApiKey, settings.eightByEight?.pbxId);
    if (res.success) {
      return {
        success: true,
        message: `Successfully connected to 8x8 Work Analytics API (PBX: ${res.pbxId}, recent CDRs: ${res.cdrCount ?? 0}).`,
        details: res,
      };
    }
    return {
      success: false,
      message: res.error || 'Failed to connect to 8x8 Work API',
      details: res,
    };
  } else {
    // AirCall licenses suspended:
    return { success: false, message: 'AirCall integration has been suspended.' };
    /*
    const settings = await getTelephonySettingsServer();
    if (settings.aircall?.enabled === false) {
      return { success: false, message: 'AirCall is disabled in telephony settings.' };
    }
    const apiId = process.env.AIRCALL_API_ID || '';
    const apiToken = process.env.AIRCALL_API_TOKEN || '';
    if (!apiId || !apiToken) {
      return { success: false, message: 'AirCall credentials missing in environment.' };
    }
    try {
      const creds = Buffer.from(`${apiId}:${apiToken}`).toString('base64');
      const res = await fetch('https://api.aircall.io/v1/ping', {
        headers: { Authorization: `Basic ${creds}` },
      });
      if (res.ok) {
        return { success: true, message: 'Successfully connected to AirCall API!' };
      }
      return { success: false, message: `AirCall API returned status ${res.status}` };
    } catch (err: any) {
      return { success: false, message: err.message || 'Error connecting to AirCall' };
    }
    */
  }
}
