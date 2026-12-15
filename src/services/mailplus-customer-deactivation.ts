/**
 * Client-safe helpers to trigger MailPlus / RTA (ShipMate) customer deactivation
 * and reactivation via server proxies, keeping GENERAL_API_KEY strictly on the server.
 */
async function callMailPlusCustomerEndpoint(
  mode: 'deactivate' | 'activate',
  leadId?: string,
  nsId?: string,
  triggeredBy?: string,
  options?: { deactivateStaff?: boolean }
): Promise<{ success: boolean; nsId?: string; message?: string }> {
  try {
    if (typeof window === 'undefined') {
      const serverModule = await import('@/services/mailplus-customer-deactivation-server');
      return mode === 'deactivate'
        ? await serverModule.deactivateMailPlusCustomerOnServer({
            leadId,
            nsId,
            triggeredBy,
            deactivateStaff: options?.deactivateStaff,
          })
        : await serverModule.activateMailPlusCustomerOnServer({ leadId, nsId, triggeredBy });
    }

    const endpoint =
      mode === 'deactivate'
        ? '/api/companies/deactivate-mailplus'
        : '/api/companies/activate-mailplus';

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        leadId,
        nsId,
        triggeredBy,
        ...(mode === 'deactivate' && options?.deactivateStaff ? { deactivateStaff: true } : {}),
      }),
    });

    const data = await response.json().catch(() => ({}));
    return {
      success: Boolean(response.ok && data?.success),
      nsId: data?.nsId,
      message: data?.message || data?.error,
    };
  } catch (error: any) {
    console.error(`[${mode}MailPlusCustomerForLead] Error:`, error);
    return {
      success: false,
      message: error?.message || `Failed to call MailPlus ${mode} endpoint.`,
    };
  }
}

export async function deactivateMailPlusCustomerForLead(
  leadId?: string,
  nsId?: string,
  triggeredBy?: string,
  options?: { deactivateStaff?: boolean }
): Promise<{ success: boolean; nsId?: string; message?: string }> {
  return callMailPlusCustomerEndpoint('deactivate', leadId, nsId, triggeredBy, options);
}

export async function activateMailPlusCustomerForLead(
  leadId?: string,
  nsId?: string,
  triggeredBy?: string
): Promise<{ success: boolean; nsId?: string; message?: string }> {
  return callMailPlusCustomerEndpoint('activate', leadId, nsId, triggeredBy);
}

export async function changeMailPlusCustomerCompanyNameForLead(
  leadId: string | undefined,
  companyName: string,
  nsId?: string,
  idToken?: string
): Promise<{ success: boolean; nsId?: string; message?: string }> {
  try {
    if (typeof window === 'undefined') {
      const serverModule = await import('@/services/mailplus-customer-deactivation-server');
      return await serverModule.changeMailPlusCustomerCompanyNameOnServer({
        leadId,
        nsId,
        companyName,
      });
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (idToken) {
      headers.Authorization = `Bearer ${idToken}`;
    }

    const response = await fetch('/api/companies/change-company-name', {
      method: 'POST',
      headers,
      body: JSON.stringify({ leadId, nsId, companyName }),
    });

    const data = await response.json().catch(() => ({}));
    return {
      success: Boolean(response.ok && data?.success),
      nsId: data?.nsId,
      message: data?.message || data?.error,
    };
  } catch (error: any) {
    console.error('[changeMailPlusCustomerCompanyNameForLead] Error:', error);
    return {
      success: false,
      message: error?.message || 'Failed to call MailPlus change_company_name endpoint.',
    };
  }
}
