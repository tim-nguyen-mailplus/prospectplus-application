import { firestore } from '@/lib/firebase';
import { doc, getDoc, setDoc, deleteDoc, updateDoc } from 'firebase/firestore';
import type { CustomerInvoiceTemplate } from '@/lib/types';

/**
 * Fetches the single invoice template for a customer/company.
 * Checks /companies/{companyId}/invoice_templates/default first, falling back to /leads/{companyId}.
 */
export async function getCustomerInvoiceTemplate(companyId: string): Promise<CustomerInvoiceTemplate | null> {
  if (!companyId || !companyId.trim()) return null;

  const cleanId = companyId.trim();

  try {
    // 1. Check companies collection
    const compTemplateRef = doc(firestore, 'companies', cleanId, 'invoice_templates', 'default');
    const compSnap = await getDoc(compTemplateRef);
    if (compSnap.exists()) {
      return compSnap.data() as CustomerInvoiceTemplate;
    }

    // 2. Fallback to leads collection
    const leadTemplateRef = doc(firestore, 'leads', cleanId, 'invoice_templates', 'default');
    const leadSnap = await getDoc(leadTemplateRef);
    if (leadSnap.exists()) {
      return leadSnap.data() as CustomerInvoiceTemplate;
    }

    return null;
  } catch (err) {
    console.error(`[CustomerInvoiceTemplate] Error fetching template for ${cleanId}:`, err);
    return null;
  }
}

/**
 * Saves or updates the single invoice template for a customer/company.
 * Uses deterministic document ID 'default' so exactly one template exists per customer.
 */
export async function saveCustomerInvoiceTemplate(
  companyId: string,
  templateData: Omit<CustomerInvoiceTemplate, 'id' | 'createdAt' | 'updatedAt'>,
  userContext?: { uid?: string; name?: string; email?: string; role?: string }
): Promise<CustomerInvoiceTemplate> {
  if (!companyId || !companyId.trim()) {
    throw new Error('Valid companyId is required to save an invoice template.');
  }

  const cleanId = companyId.trim();
  const nowIso = new Date().toISOString();

  // Check if existing to preserve createdAt
  const existing = await getCustomerInvoiceTemplate(cleanId);
  const createdAt = existing?.createdAt || nowIso;

  const payload: CustomerInvoiceTemplate = {
    ...templateData,
    id: 'default',
    companyId: cleanId,
    createdAt,
    updatedAt: nowIso,
    updatedBy: {
      uid: userContext?.uid || existing?.updatedBy?.uid || '',
      name: userContext?.name || existing?.updatedBy?.name || 'Administrator',
      email: userContext?.email || existing?.updatedBy?.email || '',
      role: userContext?.role || existing?.updatedBy?.role || 'Admin',
    }
  };

  try {
    // 1. Save to companies subcollection
    const compDocRef = doc(firestore, 'companies', cleanId);
    const compTemplateRef = doc(firestore, 'companies', cleanId, 'invoice_templates', 'default');
    await setDoc(compTemplateRef, payload, { merge: false });

    // Mark parent company doc with template flag for fast list-level checks
    updateDoc(compDocRef, {
      hasInvoiceTemplate: true,
      invoiceTemplateUpdatedAt: nowIso
    }).catch(() => {
      // Non-blocking if parent doc doesn't exist under companies
    });

    // 2. Mirror to leads subcollection if exists
    try {
      const leadDocRef = doc(firestore, 'leads', cleanId);
      const leadSnap = await getDoc(leadDocRef);
      if (leadSnap.exists()) {
        const leadTemplateRef = doc(firestore, 'leads', cleanId, 'invoice_templates', 'default');
        await setDoc(leadTemplateRef, payload, { merge: false });
        await updateDoc(leadDocRef, {
          hasInvoiceTemplate: true,
          invoiceTemplateUpdatedAt: nowIso
        });
      }
    } catch {
      // Ignore mirror failures
    }

    return payload;
  } catch (err: any) {
    console.error(`[CustomerInvoiceTemplate] Failed to save template for ${cleanId}:`, err);
    throw new Error(err?.message || 'Failed to save customer invoice template.');
  }
}

/**
 * Deletes the invoice template for a customer/company.
 */
export async function deleteCustomerInvoiceTemplate(companyId: string): Promise<void> {
  if (!companyId || !companyId.trim()) return;

  const cleanId = companyId.trim();

  try {
    // 1. Delete from companies subcollection
    const compTemplateRef = doc(firestore, 'companies', cleanId, 'invoice_templates', 'default');
    await deleteDoc(compTemplateRef);

    // Update parent doc flag
    const compDocRef = doc(firestore, 'companies', cleanId);
    updateDoc(compDocRef, {
      hasInvoiceTemplate: false,
      invoiceTemplateUpdatedAt: null
    }).catch(() => {});

    // 2. Delete from leads subcollection if present
    const leadTemplateRef = doc(firestore, 'leads', cleanId, 'invoice_templates', 'default');
    deleteDoc(leadTemplateRef).catch(() => {});

    const leadDocRef = doc(firestore, 'leads', cleanId);
    updateDoc(leadDocRef, {
      hasInvoiceTemplate: false,
      invoiceTemplateUpdatedAt: null
    }).catch(() => {});
  } catch (err: any) {
    console.error(`[CustomerInvoiceTemplate] Failed to delete template for ${cleanId}:`, err);
    throw new Error(err?.message || 'Failed to delete customer invoice template.');
  }
}
