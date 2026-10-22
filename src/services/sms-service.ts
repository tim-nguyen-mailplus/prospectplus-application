'use server';

/**
 * Service for sending SMS messages via the MailPlus SMS Conversations API.
 * Endpoint: https://app.mailplus.com.au/api/v1/general/sms_conversations
 */

const MAILPLUS_SMS_API_URL = 'https://app.mailplus.com.au/api/v1/general/sms_conversations';

/**
 * Normalizes a phone number to international E.164 format (+61... for AU or preserves valid intl numbers).
 * Handles spaces, typical prefixes (04, +61, 61), and non-numeric characters.
 */
export async function formatAustralianMobile(phone: string): Promise<string | null> {
  if (!phone) return null;
  
  // Strip all whitespace and punctuation except leading +
  let cleaned = phone.replace(/[\s\-\(\)\.]/g, '');

  // If already standard E.164 international format (starts with + followed by 8 to 15 digits)
  if (/^\+[1-9]\d{7,14}$/.test(cleaned)) {
    // If it's an Australian international number (+614XXXXXXXX)
    if (cleaned.startsWith('+61')) {
      return cleaned.length === 12 ? cleaned : null;
    }
    // Return other valid international numbers as-is
    return cleaned;
  }

  // Handle Australian numbers without leading +
  const digits = cleaned.replace(/\D/g, '');

  // If starts with 614... (length 11)
  if (digits.startsWith('614') && digits.length === 11) {
    return '+' + digits;
  }

  // If starts with 6104... (length 12 accidental double prefix)
  if (digits.startsWith('6104') && digits.length === 12) {
    return '+614' + digits.slice(4);
  }

  // If starts with 04... (length 10 standard AU mobile)
  if (digits.startsWith('04') && digits.length === 10) {
    return '+61' + digits.substring(1);
  }

  // If 9 digits starting with 4 (AU mobile without trunk '0')
  if (digits.startsWith('4') && digits.length === 9) {
    return '+61' + digits;
  }

  return null;
}

// In-memory cache to deduplicate rapid accidental identical SMS dispatches (5-second window)
const recentDispatches = new Map<string, number>();

function cleanRecentDispatches() {
  const now = Date.now();
  recentDispatches.forEach((timestamp, key) => {
    if (now - timestamp > 30000) {
      recentDispatches.delete(key);
    }
  });
}

/**
 * Sends an SMS to a single recipient using the MailPlus SMS Conversations API.
 */
export async function sendSms(
  phone: string,
  text: string,
  senderRole?: string
): Promise<{ success: boolean; message?: string; apiPayload?: any; apiResponse?: any }> {
  if (senderRole && (senderRole === 'user' || senderRole.toLowerCase() === 'user')) {
    return { success: false, message: 'Users with the role "user" are not allowed to send SMS.' };
  }

  if (!text || text.trim() === '') {
    return { success: false, message: 'SMS text cannot be empty.' };
  }

  const formattedPhone = await formatAustralianMobile(phone);
  if (!formattedPhone) {
    return { success: false, message: 'Invalid mobile number format.' };
  }

  return sendBulkSms([formattedPhone], text, senderRole);
}

/**
 * Sends an SMS to multiple recipients in a single request using the MailPlus SMS Conversations API.
 */
export async function sendBulkSms(
  phones: string[],
  text: string,
  senderRole?: string
): Promise<{ success: boolean; message?: string; sentCount?: number; apiPayload?: any; apiResponse?: any }> {
  if (senderRole && (senderRole === 'user' || senderRole.toLowerCase() === 'user')) {
    return { success: false, message: 'Users with the role "user" are not allowed to send SMS.' };
  }

  if (!text || text.trim() === '') {
    return { success: false, message: 'SMS text cannot be empty.' };
  }

  if (!phones || phones.length === 0) {
    return { success: false, message: 'No recipient phone numbers provided.' };
  }

  // Normalize all provided phone numbers
  const validPhones: string[] = [];
  for (const phone of phones) {
    const formatted = await formatAustralianMobile(phone);
    if (formatted && !validPhones.includes(formatted)) {
      validPhones.push(formatted);
    }
  }

  if (validPhones.length === 0) {
    return { success: false, message: 'No valid phone numbers found to dispatch.' };
  }

  // Deduplicate identical dispatches to the same numbers within 5 seconds
  cleanRecentDispatches();
  const now = Date.now();
  const dedupeKey = `${validPhones.slice().sort().join(',')}:${text.trim()}`;
  const lastSent = recentDispatches.get(dedupeKey);
  if (lastSent && now - lastSent < 5000) {
    console.warn(`[SMS Service] Deduplicating identical SMS to ${JSON.stringify(validPhones)} (sent ${now - lastSent}ms ago). Suppressed duplicate dispatch.`);
    return { success: true, message: 'SMS already dispatched.' };
  }
  recentDispatches.set(dedupeKey, now);

  const apiKey = process.env.GENERAL_API_KEY || process.env.MAILPLUS_SMS_API_KEY;
  if (!apiKey) {
    console.error('[SMS Service] Missing GENERAL_API_KEY / MAILPLUS_SMS_API_KEY environment variable.');
    return { success: false, message: 'SMS service is not configured. Missing API key.' };
  }

  const requestPayload = {
    body: text.trim(),
    phone_numbers: validPhones
  };

  try {
    console.log(`\n================== [SMS SERVICE: OUTGOING REQUEST] ==================`);
    console.log(`URL:     ${MAILPLUS_SMS_API_URL}`);
    console.log(`Headers: { 'Content-Type': 'application/json', 'GENERAL-API-KEY': '***' }`);
    console.log(`Payload:\n${JSON.stringify(requestPayload, null, 2)}`);
    console.log(`====================================================================\n`);

    const response = await fetch(MAILPLUS_SMS_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'GENERAL-API-KEY': apiKey
      },
      body: JSON.stringify(requestPayload)
    });

    if (!response.ok) {
      let errorBody: any = null;
      let errorMessage = `API returned HTTP ${response.status}`;
      try {
        errorBody = await response.json();
        if (Array.isArray(errorBody.errors) && errorBody.errors.length > 0) {
          errorMessage = errorBody.errors.join('; ');
        } else if (errorBody.message) {
          errorMessage = errorBody.message;
        }
      } catch {
        const errorText = await response.text();
        errorBody = errorText;
        if (errorText) errorMessage = errorText;
      }

      console.error(`\n================== [SMS SERVICE: ERROR RESPONSE] ===================`);
      console.error(`Status:  HTTP ${response.status}`);
      console.error(`Details:\n${typeof errorBody === 'object' ? JSON.stringify(errorBody, null, 2) : errorBody}`);
      console.error(`====================================================================\n`);

      return { 
        success: false, 
        message: `Failed to dispatch SMS: ${errorMessage}`,
        apiPayload: requestPayload,
        apiResponse: errorBody
      };
    }

    const data = await response.json();
    console.log(`\n================== [SMS SERVICE: SUCCESS RESPONSE] =================`);
    console.log(`Status:  HTTP ${response.status}`);
    console.log(`Response:\n${JSON.stringify(data, null, 2)}`);
    console.log(`====================================================================\n`);

    const sentCount = Array.isArray(data.phone_numbers_sent) ? data.phone_numbers_sent.length : validPhones.length;
    return { 
      success: true, 
      message: data.message === 'done' ? 'SMS sent successfully.' : (data.message || 'SMS sent successfully.'),
      sentCount,
      apiPayload: requestPayload,
      apiResponse: data
    };

  } catch (error: any) {
    console.error('[SMS Service] Network or unexpected error sending SMS:', error);
    return { success: false, message: `An unexpected error occurred: ${error.message}` };
  }
}
