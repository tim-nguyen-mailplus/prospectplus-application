/**
 * Client-safe helper to trigger MailPlus customer deactivation via server proxy
 * (/api/companies/deactivate-mailplus), keeping GENERAL_API_KEY strictly on the server.
 */
export async function deactivateMailPlusCustomerForLead(
  leadId?: string,
  nsId?: string,
  triggeredBy?: string
): Promise<{ success: boolean; nsId?: string; message?: string }> {
  try {
    if (typeof window === 'undefined') {
      const { deactivateMailPlusCustomerOnServer } = await import(
        '@/services/mailplus-customer-deactivation-server'
      );
      return await deactivateMailPlusCustomerOnServer({ leadId, nsId, triggeredBy });
    }

    const response = await fetch('/api/companies/deactivate-mailplus', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ leadId, nsId, triggeredBy }),
    });

    const data = await response.json().catch(() => ({}));
    return {
      success: Boolean(response.ok && data?.success),
      nsId: data?.nsId,
      message: data?.message || data?.error,
    };
  } catch (error: any) {
    console.error('[deactivateMailPlusCustomerForLead] Error:', error);
    return {
      success: false,
      message: error?.message || 'Failed to call MailPlus deactivation endpoint.',
    };
  }
}
