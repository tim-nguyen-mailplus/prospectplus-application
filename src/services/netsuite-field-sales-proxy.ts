'use server';

import { resolveCancellationHierarchy } from '@/lib/cancellation-reasons-mapper';

/**
 * @fileoverview Server action to proxy Field Sales outcomes to NetSuite.
 */

export interface FieldSalesOutcomePayload {
  leadId: string;
  outcome: string;
  linkedSalesRep: string;
  processedBy?: string;
  cancellationTheme?: string;
  cancellationThemeId?: string;
  cancellationWhy?: string;
  cancellationWhyId?: string;
  cancellationReason?: string;
  cancellationReasonId?: string;
  cancellationDate?: string;
  cancellationNotes?: string;
}

interface NetSuiteResponse {
  success: boolean;
  message: string;
}

/**
 * Sends a processed field lead outcome to NetSuite.
 * @param payload The outcome details to transmit.
 */
export async function sendFieldSalesOutcomeToNetSuite(payload: FieldSalesOutcomePayload): Promise<NetSuiteResponse> {
    const { 
        leadId, 
        outcome, 
        linkedSalesRep, 
        processedBy,
        cancellationTheme,
        cancellationThemeId,
        cancellationWhy,
        cancellationWhyId,
        cancellationReason,
        cancellationReasonId,
        cancellationDate,
        cancellationNotes
    } = payload;
    
    if (!leadId || !outcome || !linkedSalesRep) {
        const errorMsg = 'Invalid payload: leadId, outcome, and linkedSalesRep are required.';
        console.error(`[Field Sales Proxy Error] ${errorMsg}`);
        return { success: false, message: errorMsg };
    }

    const baseUrl = "https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl";
    const params = new URLSearchParams({
        script: "2514",
        deploy: "1",
        compid: "1048144",
        "ns-at": "AAEJ7tMQJhlGIUNNmxKFwd5sprCqoBuWrh_H7J14_qzpLd1ajvg",
        leadId: leadId,
        outcome: outcome,
        salesRep: linkedSalesRep,
    });
    
    if (processedBy) {
        params.append("processedBy", processedBy);
    }

    // Resolve 3-tier cancellation hierarchy codes (NetSuite list IDs)
    const resolved = resolveCancellationHierarchy({
        theme: cancellationTheme,
        themeId: cancellationThemeId,
        why: cancellationWhy,
        whyId: cancellationWhyId,
        reason: cancellationReason,
        reasonId: cancellationReasonId,
    });

    const themeCode = cancellationThemeId || resolved.themeId || (cancellationTheme && /^\d+$/.test(cancellationTheme.trim()) ? cancellationTheme.trim() : '');
    const whyCode = cancellationWhyId || resolved.whyId || (cancellationWhy && /^\d+$/.test(cancellationWhy.trim()) ? cancellationWhy.trim() : '');
    const reasonCode = cancellationReasonId || resolved.reasonId || (cancellationReason && /^\d+$/.test(cancellationReason.trim()) ? cancellationReason.trim() : '');

    // Send NetSuite list option code/ID for custom select fields
    if (themeCode || cancellationTheme) {
        params.append("cancellationTheme", themeCode || cancellationTheme || '');
        if (themeCode) params.append("cancellationThemeId", themeCode);
    }
    if (whyCode || cancellationWhy) {
        params.append("cancellationWhy", whyCode || cancellationWhy || '');
        if (whyCode) params.append("cancellationWhyId", whyCode);
    }
    if (reasonCode || cancellationReason) {
        params.append("cancellationReason", reasonCode || cancellationReason || '');
        if (reasonCode) params.append("cancellationReasonId", reasonCode);
    }

    // Also supply human-readable names if resolved
    if (resolved.theme) params.append("cancellationThemeName", resolved.theme);
    if (resolved.why) params.append("cancellationWhyName", resolved.why);
    if (resolved.reason) params.append("cancellationReasonName", resolved.reason);

    if (cancellationDate) {
        params.append("cancellationDate", cancellationDate);
    }
    if (cancellationNotes) {
        params.append("cancellationNotes", cancellationNotes);
    }
    
    const url = `${baseUrl}?${params.toString()}`;

    console.log(`[Field Sales Proxy] Sending outcome "${outcome}" for lead ${leadId} to NetSuite...`);

    try {
        const response = await fetch(url, { method: 'GET' });

        if (!response.ok) {
            const errorBody = await response.text();
            console.error(`[Field Sales Proxy Error] Status: ${response.status}, URL: ${url}, Body: ${errorBody}`);
            return { success: false, message: `NetSuite API request failed with status ${response.status}.` };
        }

        console.log(`[Field Sales Proxy] Successfully sent request for lead ${leadId}.`);
        return { success: true, message: 'Outcome successfully synced with NetSuite.' };

    } catch (error: any) {
        console.error("[Field Sales Proxy] Fatal error during fetch:", error);
        return { success: false, message: `An unexpected error occurred: ${error.message}` };
    }
}
