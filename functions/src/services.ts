import * as functions from "firebase-functions/v1";
import * as admin from "firebase-admin";

/**
 * Categorizes a service based on its name or code.
 */
function categorizeService(code: string, name: string): string {
  const c = code.toLowerCase();
  const n = name.toLowerCase();

  // Mail & PO
  if (
    c.includes("ampo") ||
    c.includes("pmpo") ||
    c.includes("amstreet") ||
    n.includes("mail processing") ||
    n.includes("redirection")
  ) {
    return "Mail & PO";
  }

  // Banking
  if (
    c === "cb" ||
    c === "eb" ||
    c.includes("billpay") ||
    c === "mb"
  ) {
    return "Banking";
  }

  // Hand to Hand & Delivery
  if (
    c.includes("h2h") ||
    n.includes("goods delivery") ||
    n.includes("on demand")
  ) {
    return "Hand to Hand & Delivery";
  }

  // Bundled Packages
  if (n.startsWith("package:") || n.startsWith("neopost package:")) {
    return "Bundled Packages";
  }

  return "Other";
}

function resolveGstApplicable(gstApplicable: any, taxCode?: any): string | null {
  const taxStr = taxCode !== undefined && taxCode !== null ? String(taxCode).trim().toLowerCase() : "";
  if (taxStr === "gtfr" || taxStr === "gstfr") return "No";

  const gstStr = gstApplicable !== undefined && gstApplicable !== null ? String(gstApplicable).trim() : "";
  const gstLower = gstStr.toLowerCase();
  if (gstLower === "gtfr" || gstLower === "gstfr" || gstLower === "no" || gstLower === "false" || gstLower === "0" || gstLower === "n") {
    return "No";
  }
  if (gstLower === "yes" || gstLower === "true" || gstLower === "1" || gstLower === "y") {
    return "Yes";
  }
  if (taxStr) return "Yes";
  return gstStr || null;
}

export const bulkImportServices = functions
  .region("australia-southeast1")
  .runWith({ timeoutSeconds: 540, memory: "1GB" })
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "The function must be called while authenticated."
      );
    }

    const SUPER_ADMIN_UIDS = [
      'ncyhwLtOG1W7TZ43PkYCcObeCAf2',
      'xmvOICErk9WvpS8Psc9Geys2QQ62',
      'L3hjsZYldoVjVr8MAFRJt0bSGL12'
    ];

    const uid = context.auth.uid;
    let isAuthorized = SUPER_ADMIN_UIDS.includes(uid);

    if (!isAuthorized) {
      try {
        const userDoc = await admin.firestore().collection("users").doc(uid).get();
        if (userDoc.exists) {
          const uData = userDoc.data() || {};
          const role = String(uData.role || uData.activeRole || uData.defaultRole || "").trim().toLowerCase();
          const assignedRoles = Array.isArray(uData.assignedRoles)
            ? uData.assignedRoles.map((r: any) => String(r).trim().toLowerCase())
            : [];
          const allowedRoles = ["admin", "super_admin", "super admin", "super user"];

          if (
            uData.isSuperAdmin === true ||
            allowedRoles.includes(role) ||
            assignedRoles.some(r => allowedRoles.includes(r))
          ) {
            isAuthorized = true;
          }
        }
      } catch (err) {
        functions.logger.warn("Error verifying admin status:", err);
      }
    }

    if (!isAuthorized) {
      throw new functions.https.HttpsError(
        "permission-denied",
        "Unauthorized: Only Super Admins and Admins can upload services."
      );
    }

    const services = data.services;
    const importMode: "upsert_match" | "create_only" | "replace_all" =
      data.importMode === "create_only" || data.importMode === "replace_all"
        ? data.importMode
        : "upsert_match";
    if (!services || !Array.isArray(services)) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "The function must be called with a list of 'services'."
      );
    }

    const db = admin.firestore();
    const batchSize = 400; // Safe limit under the 500 max
    const batches = [];
    let currentBatch = db.batch();
    let currentBatchCount = 0;
    const errors: any[] = [];

    const importedIds = new Set<string>();

    const existingAllSnap = await db.collection("services").get();
    const existingById = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
    const existingByNsId = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
    const existingByNsName = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
    const existingByCode = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();

    for (const existingDoc of existingAllSnap.docs) {
      existingById.set(existingDoc.id, existingDoc);
      const ed = existingDoc.data();
      const nsIdKey = String(ed.netsuiteItemId || "").trim();
      const nsNameKey = String(ed.netsuiteItemName || "").trim().toLowerCase();
      const codeKey = String(ed.code || "").trim().toLowerCase();
      if (nsIdKey && !existingByNsId.has(nsIdKey)) existingByNsId.set(nsIdKey, existingDoc);
      if (nsNameKey && !existingByNsName.has(nsNameKey)) existingByNsName.set(nsNameKey, existingDoc);
      if (codeKey && !existingByCode.has(codeKey)) existingByCode.set(codeKey, existingDoc);
    }

    if (importMode === "replace_all" && !existingAllSnap.empty) {
      const deleteBatches = [];
      let deleteBatch = db.batch();
      let deleteBatchCount = 0;

      for (const existingDoc of existingAllSnap.docs) {
        deleteBatch.delete(existingDoc.ref);
        deleteBatchCount++;
        if (deleteBatchCount === batchSize) {
          deleteBatches.push(deleteBatch);
          deleteBatch = db.batch();
          deleteBatchCount = 0;
        }
      }
      if (deleteBatchCount > 0) {
        deleteBatches.push(deleteBatch);
      }
      for (const batch of deleteBatches) {
        await batch.commit();
      }
      existingById.clear();
      existingByNsName.clear();
      existingByCode.clear();
    }

    for (const service of services) {
      const code = String(service.code || service.netsuiteItemName || "").trim();
      const netsuiteItemName = String(service.netsuiteItemName || service.code || "").trim();
      if (!code && !netsuiteItemName) {
        errors.push({ service, error: "Missing required fields (code or netsuiteItemName)" });
        continue;
      }

      const providedId = service.id !== undefined && service.id !== null ? String(service.id).trim() : "";
      const nsItemIdStr = service.netsuiteItemId ? String(service.netsuiteItemId).trim() : "";
      const isLegacy = providedId ? Boolean(service.isLegacy) : true;

      let idStr = "";
      if (importMode === "create_only") {
        idStr =
          providedId && !existingById.has(providedId) && !importedIds.has(providedId)
            ? providedId
            : db.collection("services").doc().id;
      } else if (importMode === "replace_all") {
        idStr = providedId && !importedIds.has(providedId) ? providedId : db.collection("services").doc().id;
      } else {
        const matchedDoc =
          (providedId ? existingById.get(providedId) : undefined) ||
          (nsItemIdStr ? existingByNsId.get(nsItemIdStr) : undefined) ||
          existingByNsName.get(netsuiteItemName.toLowerCase()) ||
          existingByCode.get(code.toLowerCase());

        idStr = matchedDoc ? matchedDoc.id : providedId || db.collection("services").doc().id;
      }

      importedIds.add(idStr);

      const docRef = db.collection("services").doc(idStr);
      const category = service.category || categorizeService(code, netsuiteItemName);

      const partnerCommissionAccount = service.partnerCommissionAccount ?? null;
      const partnerCommissionModel = service.partnerCommissionModel ?? null;
      const partnerCommissionRate = service.partnerCommissionRate !== undefined && service.partnerCommissionRate !== "" ? service.partnerCommissionRate : null;
      const basePrice = service.basePrice !== undefined && service.basePrice !== "" ? (isNaN(Number(service.basePrice)) ? service.basePrice : Number(service.basePrice)) : null;
      const gstApplicable = resolveGstApplicable(service.gstApplicable, service.taxCode);

      currentBatch.set(docRef, {
        id: idStr,
        code,
        netsuiteItemName,
        netsuiteItemId: service.netsuiteItemId ? String(service.netsuiteItemId) : null,
        category,
        partnerCommissionAccount,
        partnerCommissionModel,
        partnerCommissionRate,
        basePrice,
        gstApplicable,
        isLegacy,
        isActive: true,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: importMode === "upsert_match" });

      currentBatchCount++;

      if (currentBatchCount === batchSize) {
        batches.push(currentBatch);
        currentBatch = db.batch();
        currentBatchCount = 0;
      }
    }

    if (currentBatchCount > 0) {
      batches.push(currentBatch);
    }

    try {
      for (const batch of batches) {
        await batch.commit();
      }
    } catch (error: any) {
      functions.logger.error("Error committing import batches", error);
      return { success: false, message: "Error committing batches", errors: [error.message] };
    }

    return {
      success: true,
      message: `Successfully processed ${importedIds.size} services.`,
      errors
    };
  });
