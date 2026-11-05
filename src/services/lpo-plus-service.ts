import * as admin from 'firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { getLpoConnectDb, getLpoConnectApp } from '@/lib/lpo-connect-db';

export interface LpoPlusProvisionPayload {
  netsuiteId: string;
  lpoName: string;
  contactFirstName: string;
  contactLastName: string;
  contactEmail: string;
  contactPhone: string;
  defaultPassword?: string;
  address1?: string;
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  latitude?: string | number;
  longitude?: string | number;
  ampoRate?: number | string;
  pmpoRate?: number | string;
  packageRate?: number | string;
  additionalBagRate?: number | string;
  ampoServiceId?: string;
  pmpoServiceId?: string;
  packageServiceId?: string;
  additionalBagServiceId?: string;
  territorySuburbs?: any[];
}

export interface LpoPlusResyncPayload {
  customerInternalId?: string;
  netsuiteId?: string;
  lpoId?: string;
  lpoName?: string;
  address1?: string;
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  latitude?: string | number;
  longitude?: string | number;
  ampoRate?: number | string;
  pmpoRate?: number | string;
  packageRate?: number | string;
  additionalBagRate?: number | string;
  ampoServiceId?: string;
  pmpoServiceId?: string;
  packageServiceId?: string;
  additionalBagServiceId?: string;
  territorySuburbs?: any[];
  upsert?: boolean;
}

function isNullorEmpty(strVal: any): boolean {
  return (
    strVal === null ||
    strVal === '' ||
    strVal === 'null' ||
    strVal === undefined ||
    strVal === 'undefined' ||
    strVal === '- None -'
  );
}

function cleanParentLpoName(rawName: any): string {
  return String(rawName || '')
    .replace(/\s*-\s*Parent$/i, '')
    .trim();
}

function removeDuplicates<T>(arr: T[]): T[] {
  const unique: T[] = [];
  for (let i = 0; i < arr.length; i++) {
    if (unique.indexOf(arr[i]) === -1) {
      unique.push(arr[i]);
    }
  }
  return unique;
}

function removeDuplicatesBySuburbStatePostcode(lpoSuburbMappingJSON: any[]): any[] {
  const seen: Record<string, boolean> = {};
  const result: any[] = [];
  for (let i = 0; i < lpoSuburbMappingJSON.length; i++) {
    const item = lpoSuburbMappingJSON[i];
    if (!item) continue;
    if (typeof item === 'string') {
      const key = item.trim().toLowerCase();
      if (key && !seen[key]) {
        seen[key] = true;
        result.push(item);
      }
      continue;
    }
    const subName = String(item.suburbs || item.suburb || item.name || '').trim();
    const subState = String(item.state || '').trim();
    const subPostcode = String(item.post_code || item.postcode || item.zip || '').trim();
    const key = `${subName}|${subState}|${subPostcode}`.toLowerCase();
    if (subName && !seen[key]) {
      seen[key] = true;
      result.push({
        ...item,
        suburbs: subName,
        state: subState,
        post_code: subPostcode,
      });
    }
  }
  return result;
}

function getServiceRate(
  serviceList: Array<{ id?: string; name?: string; rate?: string | number }>,
  serviceName: string
): { rate: string; id: string } | null {
  const target = serviceName.trim().toLowerCase();
  for (let i = 0; i < serviceList.length; i++) {
    const itemName = String(serviceList[i]?.name || '').trim().toLowerCase();
    if (
      itemName === target ||
      (target === 'package: ampo & pmpo' && itemName === 'package: pickup from po & lodge outgoing mail') ||
      (target === 'ampo' && itemName === 'pick up and delivery from po') ||
      (target === 'pmpo' && itemName === 'pick up and lodge at po') ||
      (target === 'additional lpo bag' && (itemName === 'additional mail bag' || itemName === 'additional lpo bag'))
    ) {
      return {
        rate: String(serviceList[i].rate ?? '0'),
        id: String(serviceList[i].id ?? ''),
      };
    }
  }
  return null;
}

/**
 * Provisions an LPO.Plus account in Firebase Auth and lpoconnect Firestore database.
 * Derived from NetSuite script mp_ss2.0_sync_lpo_to_firebase.js.
 */
export async function provisionLpoPlusAccount(payload: LpoPlusProvisionPayload): Promise<{ success: boolean; authId?: string; message: string }> {
  try {
    const lpoConnectDb = getLpoConnectDb();
    const {
      netsuiteId,
      lpoName,
      contactFirstName,
      contactLastName,
      contactEmail,
      contactPhone,
      defaultPassword = 'MailPlus2026!',
      address1 = '',
      street = '',
      city = '',
      state = '',
      zip = '',
      latitude = '',
      longitude = '',
      ampoRate = '0',
      pmpoRate = '0',
      packageRate = '0',
      additionalBagRate = '0',
      territorySuburbs = []
    } = payload;

    if (!netsuiteId || !contactEmail) {
      return { success: false, message: 'netsuiteId and contactEmail are required for LPO.Plus provisioning.' };
    }

    console.log(`[LPO.Plus Provisioning] Provisioning account for LPO #${netsuiteId} (${lpoName}) for contact ${contactEmail}...`);

    // 1. Create or Update/Reset Authenticated User in Firebase Auth
    let authID = '';
    try {
      const lpoApp = getLpoConnectApp();
      const auth = admin.auth(lpoApp);
      const displayName = `${contactFirstName || ''} ${contactLastName || ''}`.trim() || 'LPO Contact';

      try {
        const existingUser = await auth.getUserByEmail(contactEmail);
        authID = existingUser.uid;
        await auth.updateUser(authID, {
          password: defaultPassword,
          disabled: false,
          displayName: displayName
        });
        console.log(`[LPO.Plus Auth Admin] Successfully updated/reset password for existing user (${contactEmail}), UID: ${authID}`);
      } catch (getUserErr: any) {
        if (getUserErr.code === 'auth/user-not-found') {
          const newUser = await auth.createUser({
            email: contactEmail,
            password: defaultPassword,
            displayName: displayName,
            disabled: false
          });
          authID = newUser.uid;
          console.log(`[LPO.Plus Auth Admin] Successfully created new Auth user (${contactEmail}), UID: ${authID}`);
        } else {
          throw getUserErr;
        }
      }
    } catch (adminAuthErr) {
      console.warn("[LPO.Plus Auth Admin Warning] Admin Auth error, trying REST API fallback:", adminAuthErr);
      try {
        const authResponse = await fetch(
          "https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=AIzaSyDklo95QYbj4PGZeKAqRBBzCfFKc9CFoXs",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              email: contactEmail,
              password: defaultPassword,
              returnSecureToken: true
            })
          }
        );

        const authData = await authResponse.json();

        if (authResponse.ok && authData.localId) {
          authID = authData.localId;
          console.log(`[LPO.Plus Auth REST] Successfully created Authenticated User UID: ${authID}`);
        } else if (authData?.error?.message === 'EMAIL_EXISTS') {
          console.warn(`[LPO.Plus Auth REST] User with email ${contactEmail} already exists. Searching existing user document...`);
          const userSnap = await lpoConnectDb.collection('users').where('email', '==', contactEmail).limit(1).get();
          if (!userSnap.empty) {
            authID = userSnap.docs[0].id;
          } else {
            authID = `user-${netsuiteId}`;
          }
          // Attempt password update via REST sign-in + accounts:update
          try {
            const signInRes = await fetch(
              "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=AIzaSyDklo95QYbj4PGZeKAqRBBzCfFKc9CFoXs",
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email: contactEmail, password: defaultPassword, returnSecureToken: true })
              }
            );
            const signInData = await signInRes.json();
            if (signInData.idToken) {
              await fetch(
                "https://identitytoolkit.googleapis.com/v1/accounts:update?key=AIzaSyDklo95QYbj4PGZeKAqRBBzCfFKc9CFoXs",
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ idToken: signInData.idToken, password: defaultPassword, returnSecureToken: true })
                }
              );
              console.log(`[LPO.Plus Auth REST] Updated password for existing user (${contactEmail})`);
            }
          } catch (e) {}
        } else {
          console.error(`[LPO.Plus Auth Error] ${JSON.stringify(authData)}`);
          authID = `user-${netsuiteId}`;
        }
      } catch (authErr) {
        console.error("[LPO.Plus Auth Exception]", authErr);
        authID = `user-${netsuiteId}`;
      }
    }

    // 2. Formulate territory suburb strings format ("Suburb, STATE Postcode") deduplicated by suburb, state & postcode
    const dedupedTerritorySuburbs = removeDuplicatesBySuburbStatePostcode(territorySuburbs);
    const formattedTerritory: string[] = removeDuplicates(
      dedupedTerritorySuburbs
        .map((sub: any) => {
          if (typeof sub === 'string') return sub.trim();
          const subName = sub.suburbs || sub.suburb || sub.name || '';
          const subState = sub.state || '';
          const subPostcode = sub.post_code || sub.postcode || sub.zip || '';
          return `${subName}, ${subState} ${subPostcode}`.trim();
        })
        .filter(Boolean)
    );

    // Clean company name (only strip "- Parent" suffix if present)
    const cleanLpoName = cleanParentLpoName(lpoName);
    const lpoDocId = String(netsuiteId);

    // 3. Create or Update LPO Document in 'lpo' collection of lpoconnect DB (Doc ID = lpoDocId)
    const lpoData: Record<string, any> = {
      lpo_id: lpoDocId,
      name: cleanLpoName,
      address1: address1,
      street: street,
      city: city,
      Location: city,
      state: state,
      zip: zip,
      latitude: String(latitude || ''),
      longitude: String(longitude || ''),
      franchiseeTerritoryJSON: formattedTerritory,
      lpoServiceAMPORate: String(ampoRate),
      lpoServicePMPORate: String(pmpoRate),
      lpoServiceAMPOPMPORate: String(packageRate),
      lpoServiceAdditionalLPOBagRate: String(additionalBagRate),
      provisionedAt: new Date().toISOString()
    };

    if (payload.ampoServiceId) lpoData.lpoServiceAMPOInternalID = String(payload.ampoServiceId);
    if (payload.pmpoServiceId) lpoData.lpoServicePMPOInternalID = String(payload.pmpoServiceId);
    if (payload.packageServiceId) lpoData.lpoServiceAMPOPMPOInternalID = String(payload.packageServiceId);
    if (payload.additionalBagServiceId) lpoData.lpoServiceAdditionalLPOBagInternalID = String(payload.additionalBagServiceId);

    await lpoConnectDb.collection('lpo').doc(lpoDocId).set(lpoData, { merge: true });
    console.log(`[LPO.Plus Firestore] Created/updated 'lpo' document ID: ${lpoDocId}`);

    // 4. Create or Update User Document in 'users' collection of lpoconnect DB (Doc ID = authID), linked via lpo_id
    const userData = {
      first_name: contactFirstName || 'LPO',
      last_name: contactLastName || 'Contact',
      email: contactEmail,
      phone: contactPhone || '',
      lpo_id: lpoDocId, // Linked directly to the 'lpo' document ID
      lpoId: lpoDocId,
      lpo_name: cleanLpoName,
      role: 'lpoadmin',
      updatedAt: new Date().toISOString()
    };

    await lpoConnectDb.collection('users').doc(authID).set(userData, { merge: true });
    console.log(`[LPO.Plus Firestore] Created/updated single 'users' document ID: ${authID} with role 'lpoadmin' linked to lpo_id: ${lpoDocId}`);

    // 5. Send "Welcome to LPO.PLUS" Email with Default Password
    const year = new Date().getFullYear();
    const emailToLPOSubject = "Welcome to LPO.PLUS";
    const emailToLPOBody = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    .email-container { font-family: 'Inter', system-ui, -apple-system, sans-serif; max-width:600px; margin:0 auto; background-color:#ffffff; border-radius:12px; overflow:hidden; box-shadow:0 4px 15px rgba(0,0,0,0.05); border:1px solid #e2e8f0; }
    .header { background-color:#095c7b; padding:35px 20px; text-align:center; }
    .header h1 { color:#ffffff; margin:0; font-size:24px; font-weight:300; letter-spacing:1px; }
    .header span { color:#EAF044; font-weight:bold; }
    .content { padding:35px 30px; color:#2d3748; line-height:1.6; font-size:14px; }
    .greeting { font-size:18px; margin-bottom:16px; color:#095c7b; font-weight:bold; }
    .credentials-box { background-color:#f8fafb; border-radius:8px; padding:20px; margin:24px 0; border:1px solid #e2e8f0; border-left:4px solid #095c7b; }
    .cred-row { margin-bottom:8px; font-size:14px; }
    .cred-label { font-weight:bold; color:#4a5568; display:inline-block; width:140px; }
    .cred-val { color:#095c7b; font-weight:bold; font-family:monospace; background:#eef6ed; padding:2px 8px; border-radius:4px; }
    .instruction-box { background-color:#fffdf0; border-radius:8px; padding:20px; margin:24px 0; border:1px solid #f6e05e; border-left:4px solid #EAF044; }
    .button-container { text-align:center; margin:30px 0; }
    .btn-primary { background-color:#095c7b; color:#ffffff; padding:14px 28px; text-decoration:none; font-weight:bold; border-radius:8px; display:inline-block; text-transform:uppercase; font-size:14px; letter-spacing:0.5px; }
    .footer { background-color:#f8fafb; padding:25px 20px; text-align:center; border-top:1px solid #edf2f7; font-size:12px; color:#718096; }
    .footer p { margin:4px 0; }
  </style>
</head>
<body>
  <div class="email-container">
    <div class="header">
      <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; max-height: 42px; width: auto;" />
      <h1 style="margin-top:10px; color:#ffffff;">lpo<span style="color:#EAF044;">.plus</span></h1>
    </div>
    <div class="content">
      <div class="greeting">Welcome to lpo.<i>plus</i></div>
      <p>Hello ${contactFirstName || 'LPO Partner'},</p>
      <p>Your access to the <b>lpo.<i>plus</i></b> logistics management suite has been successfully provisioned. You can now manage your manifests, job requests, and client communications all in one place.</p>
      
      <div class="credentials-box">
        <p style="margin-top:0; margin-bottom:12px; color:#095c7b; font-weight:bold; font-size:15px;">Your Account Access Credentials:</p>
        <div class="cred-row"><span class="cred-label">Portal Sign In:</span> <a href="https://lpo.plus/signin" style="color:#095c7b; text-decoration:underline;">https://lpo.plus/signin</a></div>
        <div class="cred-row"><span class="cred-label">Username (Email):</span> <span class="cred-val">${contactEmail}</span></div>
        <div class="cred-row" style="margin-bottom:0;"><span class="cred-label">Default Password:</span> <span class="cred-val">${defaultPassword}</span></div>
      </div>

      <div class="instruction-box">
        <p style="margin-top:0; color:#095c7b; font-weight:bold;">First-Time Sign In Instructions:</p>
        <ol style="padding-left:20px; margin-bottom:0;">
          <li>Click the <strong>Sign In to LPO.PLUS</strong> button below.</li>
          <li>Enter your username (<code>${contactEmail}</code>) and default password (<code>${defaultPassword}</code>).</li>
          <li>Alternatively, click <strong>"Forgot Password"</strong> on the sign-in screen to set a custom password.</li>
        </ol>
      </div>

      <div class="button-container">
        <a href="https://lpo.plus/signin" class="btn-primary">Sign In to LPO.PLUS</a>
      </div>

      <p>If you have any questions or require assistance, please contact Kerry O'Neill or the MailPlus support team.</p>
    </div>
    <div class="footer">
      <p><strong style="color:#4a5568;">MailPlus</strong> | Business logistics, made simple.</p>
      <p>Powered by MailPlus Australia</p>
      <p style="margin-top:12px; font-size:11px; color:#a0aec0;">&copy; ${year} LPO.PLUS. All rights reserved.</p>
    </div>
  </div>
</body>
</html>`;

    const emailPayload = {
      to: contactEmail,
      customFrom: "MailPlus IT Support <mailplusit@mailplus.com.au>",
      from: "mailplusit@mailplus.com.au",
      cc: ["michael.mcdaid@mailplus.com.au", "kerry.oneill@mailplus.com.au"],
      subject: emailToLPOSubject,
      html: emailToLPOBody
    };

    try {
      const emailRes = await fetch("https://sendemailfromnetsuite-65tt2ndmpq-uc.a.run.app", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": process.env.LOCALMILE_PLUS_API_KEY || process.env.EXTERNAL_API_KEY || ""
        },
        body: JSON.stringify(emailPayload)
      });
      if (emailRes.ok) {
        console.log(`[LPO.Plus Provisioning] Welcome email successfully dispatched to ${contactEmail}`);
      } else {
        console.warn(`[LPO.Plus Provisioning] Welcome email status ${emailRes.status}`);
      }
    } catch (emailErr) {
      console.error("[LPO.Plus Provisioning Error] Failed to send welcome email:", emailErr);
    }

    return {
      success: true,
      authId: authID,
      message: `LPO.Plus account provisioned for LPO #${netsuiteId} with Auth ID ${authID}.`
    };
  } catch (error: any) {
    console.error("[LPO.Plus Provisioning Error] Exception:", error);
    return {
      success: false,
      message: error.message || 'Failed to provision LPO.Plus account.'
    };
  }
}

/**
 * Disables an LPO.Plus account in Firebase Auth and lpoconnect Firestore database when marked as Lost.
 */
export async function disableLpoPlusAccount(netsuiteId: string, contactEmail?: string): Promise<{ success: boolean; message: string }> {
  try {
    const lpoConnectDb = getLpoConnectDb();
    if (!netsuiteId && !contactEmail) {
      return { success: false, message: 'netsuiteId or contactEmail required' };
    }

    console.log(`[LPO.Plus Disable] Disabling LPO.Plus account for LPO ID #${netsuiteId} (${contactEmail || 'No email'})...`);

    let userAuthId = '';
    const userQuerySnaps: any[] = [];

    if (contactEmail) {
      const qEmail = await lpoConnectDb.collection('users').where('email', '==', contactEmail).get();
      qEmail.docs.forEach(d => userQuerySnaps.push(d));
    }
    if (netsuiteId) {
      const qLpo = await lpoConnectDb.collection('users').where('lpo_id', '==', String(netsuiteId)).get();
      qLpo.docs.forEach(d => userQuerySnaps.push(d));
      
      try {
        const docDirect = await lpoConnectDb.collection('users').doc(String(netsuiteId)).get();
        if (docDirect.exists) userQuerySnaps.push(docDirect);
      } catch (e) {}
    }

    const updatedUserDocIds = new Set<string>();
    for (const uDoc of userQuerySnaps) {
      if (!updatedUserDocIds.has(uDoc.id)) {
        updatedUserDocIds.add(uDoc.id);
        userAuthId = uDoc.id;
        await lpoConnectDb.collection('users').doc(uDoc.id).set({
          disabled: true,
          status: 'Disabled',
          updatedAt: new Date().toISOString()
        }, { merge: true });
      }
    }

    if (userAuthId && !userAuthId.startsWith('user-')) {
      try {
        await fetch(
          "https://identitytoolkit.googleapis.com/v1/accounts:update?key=AIzaSyDklo95QYbj4PGZeKAqRBBzCfFKc9CFoXs",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              localId: userAuthId,
              disableUser: true
            })
          }
        );
      } catch (e) {
        console.warn(`[LPO.Plus Auth Disable Warning]`, e);
      }
    }

    if (netsuiteId) {
      try {
        await lpoConnectDb.collection('lpo').doc(String(netsuiteId)).set({
          disabled: true,
          status: 'Lost',
          updatedAt: new Date().toISOString()
        }, { merge: true });
      } catch (e) {}
    }

    return {
      success: true,
      message: `LPO.Plus account disabled for #${netsuiteId}`
    };
  } catch (error: any) {
    console.error(`[LPO.Plus Disable Error]`, error);
    return {
      success: false,
      message: error.message || 'Failed to disable LPO.Plus account.'
    };
  }
}

export interface LpoPlusResetPasswordPayload {
  netsuiteId: string;
  contactEmail: string;
  newPassword?: string;
  contactFirstName?: string;
}

/**
 * Resets/Updates an LPO.Plus account password in Firebase Auth and emails the user the updated credentials.
 */
export async function resetLpoPlusPassword(payload: LpoPlusResetPasswordPayload): Promise<{ success: boolean; message: string }> {
  try {
    const {
      netsuiteId,
      contactEmail,
      newPassword = 'MailPlus2026!',
      contactFirstName = 'LPO Partner'
    } = payload;

    if (!netsuiteId || !contactEmail) {
      return { success: false, message: 'netsuiteId and contactEmail are required for resetting password.' };
    }

    console.log(`[LPO.Plus Reset Password] Resetting password for LPO #${netsuiteId} (${contactEmail})...`);

    // 1. Update/Reset Password in Firebase Auth via Admin Auth
    let userUid = '';
    try {
      const lpoApp = getLpoConnectApp();
      const auth = admin.auth(lpoApp);
      const existingUser = await auth.getUserByEmail(contactEmail);
      userUid = existingUser.uid;

      await auth.updateUser(userUid, {
        password: newPassword,
        disabled: false
      });
      console.log(`[LPO.Plus Reset Password Admin] Successfully reset Auth password for UID: ${userUid}`);
    } catch (adminAuthErr: any) {
      console.warn('[LPO.Plus Reset Password Admin Warning] Trying REST API fallback:', adminAuthErr);
      try {
        const signInRes = await fetch(
          "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=AIzaSyDklo95QYbj4PGZeKAqRBBzCfFKc9CFoXs",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: contactEmail, password: newPassword, returnSecureToken: true })
          }
        );
        const signInData = await signInRes.json();
        if (signInData.idToken) {
          userUid = signInData.localId || '';
          await fetch(
            "https://identitytoolkit.googleapis.com/v1/accounts:update?key=AIzaSyDklo95QYbj4PGZeKAqRBBzCfFKc9CFoXs",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ idToken: signInData.idToken, password: newPassword, returnSecureToken: true })
            }
          );
        } else {
          // Send Firebase OOB reset password email as REST fallback
          await fetch(
            "https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=AIzaSyDklo95QYbj4PGZeKAqRBBzCfFKc9CFoXs",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ requestType: "PASSWORD_RESET", email: contactEmail })
            }
          );
        }
      } catch (e) {}
    }

    // 2. Update user doc timestamp in lpoconnect DB if found
    try {
      const lpoConnectDb = getLpoConnectDb();
      if (userUid) {
        await lpoConnectDb.collection('users').doc(userUid).set({
          updatedAt: new Date().toISOString()
        }, { merge: true });
      }
    } catch (e) {}

    // 3. Send "LPO.PLUS Password Reset Notification" Email
    const year = new Date().getFullYear();
    const emailToLPOSubject = "Your LPO.PLUS Password Has Been Reset";
    const emailToLPOBody = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    .email-container { font-family: 'Inter', system-ui, -apple-system, sans-serif; max-width:600px; margin:0 auto; background-color:#ffffff; border-radius:12px; overflow:hidden; box-shadow:0 4px 15px rgba(0,0,0,0.05); border:1px solid #e2e8f0; }
    .header { background-color:#095c7b; padding:35px 20px; text-align:center; }
    .header h1 { color:#ffffff; margin:0; font-size:24px; font-weight:300; letter-spacing:1px; }
    .header span { color:#EAF044; font-weight:bold; }
    .content { padding:35px 30px; color:#2d3748; line-height:1.6; font-size:14px; }
    .greeting { font-size:18px; margin-bottom:16px; color:#095c7b; font-weight:bold; }
    .credentials-box { background-color:#f8fafb; border-radius:8px; padding:20px; margin:24px 0; border:1px solid #e2e8f0; border-left:4px solid #095c7b; }
    .cred-row { margin-bottom:8px; font-size:14px; }
    .cred-label { font-weight:bold; color:#4a5568; display:inline-block; width:140px; }
    .cred-val { color:#095c7b; font-weight:bold; font-family:monospace; background:#eef6ed; padding:2px 8px; border-radius:4px; }
    .instruction-box { background-color:#fffdf0; border-radius:8px; padding:20px; margin:24px 0; border:1px solid #f6e05e; border-left:4px solid #EAF044; }
    .button-container { text-align:center; margin:30px 0; }
    .btn-primary { background-color:#095c7b; color:#ffffff; padding:14px 28px; text-decoration:none; font-weight:bold; border-radius:8px; display:inline-block; text-transform:uppercase; font-size:14px; letter-spacing:0.5px; }
    .footer { background-color:#f8fafb; padding:25px 20px; text-align:center; border-top:1px solid #edf2f7; font-size:12px; color:#718096; }
    .footer p { margin:4px 0; }
  </style>
</head>
<body>
  <div class="email-container">
    <div class="header">
      <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; max-height: 42px; width: auto;" />
      <h1 style="margin-top:10px; color:#ffffff;">lpo<span style="color:#EAF044;">.plus</span></h1>
    </div>
    <div class="content">
      <div class="greeting">Password Reset Notification</div>
      <p>Hello ${contactFirstName || 'LPO Partner'},</p>
      <p>Your password for the <b>lpo.<i>plus</i></b> portal has been successfully updated by your administrator.</p>
      
      <div class="credentials-box">
        <p style="margin-top:0; margin-bottom:12px; color:#095c7b; font-weight:bold; font-size:15px;">Your Updated Sign-In Credentials:</p>
        <div class="cred-row"><span class="cred-label">Portal Sign In:</span> <a href="https://lpo.plus/signin" style="color:#095c7b; text-decoration:underline;">https://lpo.plus/signin</a></div>
        <div class="cred-row"><span class="cred-label">Username (Email):</span> <span class="cred-val">${contactEmail}</span></div>
        <div class="cred-row" style="margin-bottom:0;"><span class="cred-label">New Password:</span> <span class="cred-val">${newPassword}</span></div>
      </div>

      <div class="instruction-box">
        <p style="margin-top:0; color:#095c7b; font-weight:bold;">Sign In Instructions:</p>
        <ol style="padding-left:20px; margin-bottom:0;">
          <li>Click the <strong>Sign In to LPO.PLUS</strong> button below.</li>
          <li>Enter your username (<code>${contactEmail}</code>) and your new password (<code>${newPassword}</code>).</li>
        </ol>
      </div>

      <div class="button-container">
        <a href="https://lpo.plus/signin" class="btn-primary">Sign In to LPO.PLUS</a>
      </div>

      <p>If you did not request a password reset, please contact Kerry O'Neill or the MailPlus support team immediately.</p>
    </div>
    <div class="footer">
      <p><strong style="color:#4a5568;">MailPlus</strong> | Business logistics, made simple.</p>
      <p>Powered by MailPlus Australia</p>
      <p style="margin-top:12px; font-size:11px; color:#a0aec0;">&copy; ${year} LPO.PLUS. All rights reserved.</p>
    </div>
  </div>
</body>
</html>`;

    try {
      await fetch("https://sendemailfromnetsuite-65tt2ndmpq-uc.a.run.app", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": process.env.LOCALMILE_PLUS_API_KEY || process.env.EXTERNAL_API_KEY || ""
        },
        body: JSON.stringify({
          to: contactEmail,
          customFrom: "MailPlus IT Support <mailplusit@mailplus.com.au>",
          from: "mailplusit@mailplus.com.au",
          cc: ["michael.mcdaid@mailplus.com.au", "kerry.oneill@mailplus.com.au"],
          subject: emailToLPOSubject,
          html: emailToLPOBody
        })
      });
    } catch (e) {
      console.warn('[LPO.Plus Reset Password Email Warning]', e);
    }

    return {
      success: true,
      message: `LPO.Plus password updated for ${contactEmail} and notification email sent.`
    };
  } catch (error: any) {
    console.error("[LPO.Plus Reset Password Error]", error);
    return {
      success: false,
      message: error.message || 'Failed to reset LPO.Plus password.'
    };
  }
}

export interface LpoPlusSyncTerritoryPayload {
  netsuiteId: string;
  territorySuburbs?: any[];
}

/**
 * Resyncs Parent LPO details (name, address, coordinates, franchisee territory suburb mapping,
 * and sub-customer/parent service rates & IDs) to the 'lpo' collection in lpoconnect Firestore database.
 * Derived from NetSuite Suitelet script mp_sl2.0_resync_lpo.js.
 */
export async function resyncLpoToFirebase(
  payload: LpoPlusResyncPayload
): Promise<{
  success: boolean;
  message: string;
  result?: string;
  lpoId?: string;
  count?: number;
  activeOperators?: string[];
  lpoDetails?: Record<string, any>;
}> {
  try {
    const rawTargetId = String(
      payload.customerInternalId || payload.netsuiteId || payload.lpoId || ''
    ).trim();

    if (!rawTargetId) {
      return {
        success: false,
        message: 'customerInternalId / netsuiteId is required to resync LPO details.',
        result: 'Missing customerInternalId',
      };
    }

    const prospectDb = getFirestore(adminApp);
    const lpoConnectDb = getLpoConnectDb();

    // 1. Load Parent LPO Record from ProspectPlus (leads, companies, and/or lpo_leads)
    let parentDocId = '';
    let parentData: Record<string, any> | null = null;
    let parentCollection: 'leads' | 'companies' | null = null;
    let lpoLeadDocId = '';
    let lpoLeadData: Record<string, any> | null = null;

    // Direct lookup in leads & companies
    const [leadDirectSnap, compDirectSnap, lpoLeadDirectSnap] = await Promise.all([
      prospectDb.collection('leads').doc(rawTargetId).get().catch(() => null),
      prospectDb.collection('companies').doc(rawTargetId).get().catch(() => null),
      prospectDb.collection('lpo_leads').doc(rawTargetId).get().catch(() => null),
    ]);

    if (leadDirectSnap?.exists) {
      parentDocId = leadDirectSnap.id;
      parentData = leadDirectSnap.data() || {};
      parentCollection = 'leads';
    } else if (compDirectSnap?.exists) {
      parentDocId = compDirectSnap.id;
      parentData = compDirectSnap.data() || {};
      parentCollection = 'companies';
    }

    if (lpoLeadDirectSnap?.exists) {
      lpoLeadDocId = lpoLeadDirectSnap.id;
      lpoLeadData = lpoLeadDirectSnap.data() || {};
    }

    // If rawTargetId is an lpo_leads ID, also load its linked Parent Lead / Company
    if (!parentData && lpoLeadData) {
      const linkedParentId =
        lpoLeadData.createdParentLeadId ||
        lpoLeadData.linkedLeadId ||
        lpoLeadData.parentLeadId ||
        lpoLeadData.linkedCustomerId;
      if (linkedParentId) {
        const [pLeadSnap, pCompSnap] = await Promise.all([
          prospectDb.collection('leads').doc(String(linkedParentId)).get().catch(() => null),
          prospectDb.collection('companies').doc(String(linkedParentId)).get().catch(() => null),
        ]);
        if (pLeadSnap?.exists) {
          parentDocId = pLeadSnap.id;
          parentData = pLeadSnap.data() || {};
          parentCollection = 'leads';
        } else if (pCompSnap?.exists) {
          parentDocId = pCompSnap.id;
          parentData = pCompSnap.data() || {};
          parentCollection = 'companies';
        }
      }
    }

    // Fallback: search by internalId / netsuiteId / prospectPlusId if not found by direct doc ID
    if (!parentData && !lpoLeadData) {
      const searchQueries = [
        prospectDb.collection('leads').where('internalId', '==', rawTargetId).limit(1).get(),
        prospectDb.collection('leads').where('netsuiteId', '==', rawTargetId).limit(1).get(),
        prospectDb.collection('leads').where('prospectPlusId', '==', rawTargetId).limit(1).get(),
        prospectDb.collection('companies').where('internalId', '==', rawTargetId).limit(1).get(),
        prospectDb.collection('companies').where('netsuiteId', '==', rawTargetId).limit(1).get(),
        prospectDb.collection('companies').where('prospectPlusId', '==', rawTargetId).limit(1).get(),
      ];
      const snaps = await Promise.all(searchQueries.map((q) => q.catch(() => null)));
      for (let i = 0; i < snaps.length; i++) {
        const s = snaps[i];
        if (s && !s.empty) {
          parentDocId = s.docs[0].id;
          parentData = s.docs[0].data() || {};
          parentCollection = i < 3 ? 'leads' : 'companies';
          break;
        }
      }
    }

    // If we found parentData but not lpoLeadData, check for linked lpo_leads doc
    if (parentData && !lpoLeadData) {
      const directLpoLeadRef =
        parentData.lpoLeadId || parentData.linkedLpoLeadId || parentData.parent_lpo_id;
      if (directLpoLeadRef) {
        const snap = await prospectDb
          .collection('lpo_leads')
          .doc(String(directLpoLeadRef))
          .get()
          .catch(() => null);
        if (snap?.exists) {
          lpoLeadDocId = snap.id;
          lpoLeadData = snap.data() || {};
        }
      }
      if (!lpoLeadData && parentDocId) {
        const [q1, q2] = await Promise.all([
          prospectDb
            .collection('lpo_leads')
            .where('createdParentLeadId', '==', parentDocId)
            .limit(1)
            .get()
            .catch(() => null),
          prospectDb
            .collection('lpo_leads')
            .where('linkedLeadId', '==', parentDocId)
            .limit(1)
            .get()
            .catch(() => null),
        ]);
        if (q1 && !q1.empty) {
          lpoLeadDocId = q1.docs[0].id;
          lpoLeadData = q1.docs[0].data() || {};
        } else if (q2 && !q2.empty) {
          lpoLeadDocId = q2.docs[0].id;
          lpoLeadData = q2.docs[0].data() || {};
        }
      }
    }

    // Candidate IDs representing this Parent LPO across ProspectPlus & NetSuite
    const parentIdSet = new Set<string>();
    parentIdSet.add(rawTargetId);
    if (parentDocId) parentIdSet.add(String(parentDocId));
    if (lpoLeadDocId) parentIdSet.add(String(lpoLeadDocId));
    for (const src of [parentData, lpoLeadData]) {
      if (!src) continue;
      if (src.internalId) parentIdSet.add(String(src.internalId));
      if (src.internalid) parentIdSet.add(String(src.internalid));
      if (src.netsuiteId) parentIdSet.add(String(src.netsuiteId));
      if (src.prospectPlusId) parentIdSet.add(String(src.prospectPlusId));
      if (src.lpoLeadId) parentIdSet.add(String(src.lpoLeadId));
      if (src.linkedLpoLeadId) parentIdSet.add(String(src.linkedLpoLeadId));
      if (src.ausPostParentLpoId) parentIdSet.add(String(src.ausPostParentLpoId));
      if (src.createdParentLeadId) parentIdSet.add(String(src.createdParentLeadId));
      if (src.linkedLeadId) parentIdSet.add(String(src.linkedLeadId));
    }

    // Resolve target document ID in lpoconnect 'lpo' collection
    let targetLpoDocId = parentDocId || rawTargetId;
    let existingLpoDocSnap: FirebaseFirestore.DocumentSnapshot | null = null;

    const candidateLpoDocIds = removeDuplicates(
      [
        rawTargetId,
        parentDocId,
        parentData?.internalId,
        parentData?.internalid,
        parentData?.netsuiteId,
        lpoLeadDocId,
      ]
        .filter(Boolean)
        .map((id) => String(id).trim())
    );

    for (const candId of candidateLpoDocIds) {
      const snap = await lpoConnectDb.collection('lpo').doc(candId).get().catch(() => null);
      if (snap?.exists) {
        targetLpoDocId = candId;
        existingLpoDocSnap = snap;
        break;
      }
    }

    if (!existingLpoDocSnap && !payload.upsert) {
      console.warn(`[LPO.Plus Resync] Lead ${targetLpoDocId} Record Does Not Exist in Firebase (lpoconnect).`);
      return {
        success: false,
        lpoId: targetLpoDocId,
        message: 'Lead Does Not Exist in Firebase',
        result: 'Lead Does Not Exist in Firebase',
      };
    }

    const existingLpoData = existingLpoDocSnap?.exists ? existingLpoDocSnap.data() || {} : {};

    // 2. Resolve Parent LPO Name (only strip "- Parent" suffix if present)
    const rawLpoName =
      payload.lpoName ||
      parentData?.companyName ||
      parentData?.lpoName ||
      lpoLeadData?.lpoName ||
      existingLpoData.name ||
      '';
    const cleanLpoName = cleanParentLpoName(rawLpoName);

    // 3. Get Contact Details (SALESP - Contacts equivalent)
    let lpoContactFName = '';
    let lpoContactLName = '';
    let lpoContactEmail = '';
    let lpoContactPhone = '';

    const contactsArray =
      (Array.isArray(parentData?.contacts) && parentData.contacts.length > 0
        ? parentData.contacts
        : null) ||
      (Array.isArray(lpoLeadData?.contacts) && lpoLeadData.contacts.length > 0
        ? lpoLeadData.contacts
        : null);

    if (contactsArray && contactsArray.length > 0) {
      const primaryContact =
        contactsArray.find((c: any) => c?.isPrimary) || contactsArray[0];
      const fullName = String(primaryContact?.name || lpoLeadData?.lpoOwnerName || '').trim();
      const nameParts = fullName ? fullName.split(' ') : [];
      lpoContactFName = primaryContact?.firstName || nameParts[0] || '';
      lpoContactLName = primaryContact?.lastName || nameParts.slice(1).join(' ') || '';
      lpoContactEmail = primaryContact?.email || parentData?.customerServiceEmail || lpoLeadData?.email || '';
      lpoContactPhone = primaryContact?.phone || primaryContact?.mobile || parentData?.customerPhone || lpoLeadData?.phone || '';
    } else {
      const ownerName = String(lpoLeadData?.lpoOwnerName || lpoLeadData?.lpoContactName || '').trim();
      const nameParts = ownerName ? ownerName.split(' ') : [];
      lpoContactFName = nameParts[0] || '';
      lpoContactLName = nameParts.slice(1).join(' ') || '';
      lpoContactEmail = parentData?.customerServiceEmail || parentData?.email || lpoLeadData?.email || '';
      lpoContactPhone = parentData?.customerPhone || parentData?.phone || lpoLeadData?.phone || '';
    }

    // 4. Get Address of the LPO Customer (SALESP - Addresses equivalent)
    // In NetSuite: address2 = street ("address1" in NS), address1 = unit/suite ("address2" in NS)
    const pAddr = (parentData?.address && typeof parentData.address === 'object') ? parentData.address : {};
    const address1 = String(
      payload.address1 ??
        pAddr.address1 ??
        parentData?.address1 ??
        lpoLeadData?.address1 ??
        existingLpoData.address1 ??
        ''
    ).trim();
    const street = String(
      payload.street ??
        pAddr.street ??
        parentData?.street ??
        parentData?.address2 ??
        lpoLeadData?.address2 ??
        lpoLeadData?.street ??
        existingLpoData.street ??
        ''
    ).trim();
    const suburb = String(
      payload.city ??
        pAddr.city ??
        parentData?.city ??
        parentData?.suburb ??
        lpoLeadData?.city ??
        lpoLeadData?.suburb ??
        existingLpoData.city ??
        existingLpoData.Location ??
        ''
    ).trim();
    const state = String(
      payload.state ??
        pAddr.state ??
        parentData?.state ??
        lpoLeadData?.state ??
        existingLpoData.state ??
        ''
    ).trim();
    const postcode = String(
      payload.zip ??
        pAddr.zip ??
        parentData?.zip ??
        parentData?.postcode ??
        lpoLeadData?.postcode ??
        lpoLeadData?.zip ??
        existingLpoData.zip ??
        ''
    ).trim();
    const latitude = String(
      payload.latitude ??
        pAddr.lat ??
        parentData?.latitude ??
        parentData?.lat ??
        lpoLeadData?.lat ??
        lpoLeadData?.latitude ??
        existingLpoData.latitude ??
        ''
    ).trim();
    const longitude = String(
      payload.longitude ??
        pAddr.lng ??
        parentData?.longitude ??
        parentData?.lng ??
        lpoLeadData?.lng ??
        lpoLeadData?.longitude ??
        existingLpoData.longitude ??
        ''
    ).trim();

    // 5. Collect Linked Franchisees (lpoLinkedZeesArray) & Sub-Customer (Child LPO) Records
    const franchiseeRefs = new Set<string>();
    const embeddedSuburbsFromRefs: any[] = [];

    const collectFranchiseeRefsFromDoc = (docData: Record<string, any> | null) => {
      if (!docData) return;
      // Only add direct franchisee_id if it's not the parent corporate placeholder 435 ("MailPlus Pty Ltd")
      // or if it's a child record
      const isParentCorp =
        docData.isParentLead &&
        (String(docData.franchisee_id) === '435' || String(docData.franchiseeInternalId) === '435');
      if (!isParentCorp) {
        if (docData.franchisee_id) franchiseeRefs.add(String(docData.franchisee_id));
        if (docData.franchiseeInternalId) franchiseeRefs.add(String(docData.franchiseeInternalId));
        if (docData.franchisee && docData.franchisee !== 'MailPlus Pty Ltd') {
          franchiseeRefs.add(String(docData.franchisee));
        }
      }
      if (docData.custentity_lpo_linked_franchisees) {
        String(docData.custentity_lpo_linked_franchisees)
          .split(',')
          .forEach((z) => {
            if (z.trim()) franchiseeRefs.add(z.trim());
          });
      }
      if (Array.isArray(docData.linkedFranchiseeIds)) {
        docData.linkedFranchiseeIds.forEach((id: any) => {
          if (id) franchiseeRefs.add(String(id).trim());
        });
      }
      if (Array.isArray(docData.linkedFranchisees)) {
        docData.linkedFranchisees.forEach((lf: any) => {
          if (!lf) return;
          if (typeof lf === 'string' && lf.trim()) {
            franchiseeRefs.add(lf.trim());
            return;
          }
          if (lf.franchiseeId) franchiseeRefs.add(String(lf.franchiseeId));
          if (lf.internalId) franchiseeRefs.add(String(lf.internalId));
          if (lf.id) franchiseeRefs.add(String(lf.id));
          if (lf.name) franchiseeRefs.add(String(lf.name));
          if (lf.franchiseeName) franchiseeRefs.add(String(lf.franchiseeName));

          let embedded = lf.ausPostSuburbsJson || lf.ausPostTerritoryJson || lf.suburbs;
          if (typeof embedded === 'string') {
            try {
              embedded = JSON.parse(embedded);
            } catch (e) {}
          }
          if (Array.isArray(embedded) && embedded.length > 0) {
            embeddedSuburbsFromRefs.push(...embedded);
          }
        });
      }
    };

    collectFranchiseeRefsFromDoc(parentData);
    collectFranchiseeRefsFromDoc(lpoLeadData);

    // Search Child LPO Sub-Customers (customsearch_lpo_sub_customer_list equivalent)
    const childDocsMap = new Map<string, Record<string, any>>();
    const childQueries: Promise<any>[] = [];

    for (const pId of Array.from(parentIdSet)) {
      childQueries.push(
        prospectDb.collection('leads').where('parentLeadId', '==', pId).get(),
        prospectDb.collection('leads').where('parentCompanyId', '==', pId).get(),
        prospectDb.collection('leads').where('createdParentLeadId', '==', pId).get(),
        prospectDb.collection('leads').where('ausPostParentLpoId', '==', pId).get(),
        prospectDb.collection('companies').where('parentCompanyId', '==', pId).get(),
        prospectDb.collection('companies').where('parentLeadId', '==', pId).get(),
        prospectDb.collection('companies').where('createdParentLeadId', '==', pId).get(),
        prospectDb.collection('companies').where('ausPostParentLpoId', '==', pId).get()
      );
    }

    if (Array.isArray(lpoLeadData?.createdChildLeadIds)) {
      for (const cId of lpoLeadData.createdChildLeadIds) {
        if (cId) {
          childQueries.push(
            prospectDb.collection('leads').doc(String(cId)).get(),
            prospectDb.collection('companies').doc(String(cId)).get()
          );
        }
      }
    }

    const childResults = await Promise.all(childQueries.map((q) => q.catch(() => null)));
    for (const res of childResults) {
      if (!res) continue;
      if (Array.isArray(res.docs)) {
        res.docs.forEach((d: any) => {
          if (d.exists && d.id !== parentDocId) {
            childDocsMap.set(d.id, d.data() || {});
          }
        });
      } else if (res.exists && res.id !== parentDocId) {
        childDocsMap.set(res.id, res.data() || {});
      }
    }

    // Collect franchisee references and services from sub-customers
    const serviceList: Array<{ id?: string; name?: string; rate?: string | number }> = [];

    for (const [, childData] of childDocsMap.entries()) {
      collectFranchiseeRefsFromDoc(childData);
      if (Array.isArray(childData.services)) {
        childData.services.forEach((s: any) => {
          if (s && s.name !== undefined) {
            serviceList.push({
              id: s.id || s.internalId || s.serviceInternalId || '',
              name: s.name,
              rate: s.rate ?? s.price ?? '0',
            });
          }
        });
      }
    }

    // Also include parent services if sub-customer services aren't populated or to fill in missing services
    if (Array.isArray(parentData?.services)) {
      parentData.services.forEach((s: any) => {
        if (s && s.name !== undefined) {
          serviceList.push({
            id: s.id || s.internalId || s.serviceInternalId || '',
            name: s.name,
            rate: s.rate ?? s.price ?? '0',
          });
        }
      });
    }

    // Also synthesize service entries from direct rate fields (payload > lpoLeadData > parentData > childData)
    const firstChildData = childDocsMap.size > 0 ? Array.from(childDocsMap.values())[0] : null;
    const directPmpoRate =
      payload.pmpoRate ??
      lpoLeadData?.pmpoRate ??
      parentData?.pmpoRate ??
      firstChildData?.pmpoRate;
    const directAmpoRate =
      payload.ampoRate ??
      lpoLeadData?.ampoRate ??
      parentData?.ampoRate ??
      firstChildData?.ampoRate;
    const directPackageRate =
      payload.packageRate ??
      lpoLeadData?.packageRate ??
      parentData?.packageRate ??
      firstChildData?.packageRate;
    const directAddBagRate =
      payload.additionalBagRate ??
      lpoLeadData?.additionalBagRate ??
      parentData?.additionalBagRate ??
      firstChildData?.additionalBagRate;

    if (directPmpoRate !== undefined && getServiceRate(serviceList, 'PMPO') === null) {
      serviceList.push({
        id: payload.pmpoServiceId || existingLpoData.lpoServicePMPOInternalID || '',
        name: 'PMPO',
        rate: directPmpoRate,
      });
    } else if (payload.pmpoRate !== undefined) {
      // Explicit override from payload
      serviceList.unshift({
        id: payload.pmpoServiceId || getServiceRate(serviceList, 'PMPO')?.id || existingLpoData.lpoServicePMPOInternalID || '',
        name: 'PMPO',
        rate: payload.pmpoRate,
      });
    }

    if (directAmpoRate !== undefined && getServiceRate(serviceList, 'AMPO') === null) {
      serviceList.push({
        id: payload.ampoServiceId || existingLpoData.lpoServiceAMPOInternalID || '',
        name: 'AMPO',
        rate: directAmpoRate,
      });
    } else if (payload.ampoRate !== undefined) {
      serviceList.unshift({
        id: payload.ampoServiceId || getServiceRate(serviceList, 'AMPO')?.id || existingLpoData.lpoServiceAMPOInternalID || '',
        name: 'AMPO',
        rate: payload.ampoRate,
      });
    }

    if (directPackageRate !== undefined && getServiceRate(serviceList, 'Package: AMPO & PMPO') === null) {
      serviceList.push({
        id: payload.packageServiceId || existingLpoData.lpoServiceAMPOPMPOInternalID || '',
        name: 'Package: AMPO & PMPO',
        rate: directPackageRate,
      });
    } else if (payload.packageRate !== undefined) {
      serviceList.unshift({
        id:
          payload.packageServiceId ||
          getServiceRate(serviceList, 'Package: AMPO & PMPO')?.id ||
          existingLpoData.lpoServiceAMPOPMPOInternalID ||
          '',
        name: 'Package: AMPO & PMPO',
        rate: payload.packageRate,
      });
    }

    if (directAddBagRate !== undefined && getServiceRate(serviceList, 'Additional LPO Bag') === null) {
      serviceList.push({
        id: payload.additionalBagServiceId || existingLpoData.lpoServiceAdditionalLPOBagInternalID || '',
        name: 'Additional LPO Bag',
        rate: directAddBagRate,
      });
    } else if (payload.additionalBagRate !== undefined) {
      serviceList.unshift({
        id:
          payload.additionalBagServiceId ||
          getServiceRate(serviceList, 'Additional LPO Bag')?.id ||
          existingLpoData.lpoServiceAdditionalLPOBagInternalID ||
          '',
        name: 'Additional LPO Bag',
        rate: payload.additionalBagRate,
      });
    }

    // 6. Load Partner (Franchisee) Records to get the AP Suburb Mapping JSON (custentity_ap_suburbs_json / ausPostSuburbsJson)
    const lpoSuburbMappingJSON: any[] = [];
    let activeOperator: string[] = [];

    const matchesParentLpoId = (subParentLpoId: any): boolean => {
      if (isNullorEmpty(subParentLpoId)) return false;
      const cleanSubId = String(subParentLpoId).trim();
      return parentIdSet.has(cleanSubId) || cleanSubId === targetLpoDocId;
    };

    if (franchiseeRefs.size > 0) {
      const franchiseesSnap = await prospectDb.collection('franchisees').get();
      const allFranchisees = franchiseesSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() || {}),
      })) as any[];

      const matchedFranchiseesMap = new Map<string, any>();
      for (const ref of Array.from(franchiseeRefs)) {
        const cleanRef = String(ref || '').trim().toLowerCase();
        if (!cleanRef) continue;
        const found = allFranchisees.find((f) => {
          return (
            String(f.id || '').trim().toLowerCase() === cleanRef ||
            String(f.internalId || '').trim().toLowerCase() === cleanRef ||
            String(f.prospectPlusId || '').trim().toLowerCase() === cleanRef ||
            String(f.name || '').trim().toLowerCase() === cleanRef ||
            String(f.code || '').trim().toLowerCase() === cleanRef
          );
        });
        if (found) {
          matchedFranchiseesMap.set(found.id, found);
        }
      }

      for (const [, partnerRecord] of matchedFranchiseesMap.entries()) {
        let zeeJSON =
          partnerRecord.ausPostSuburbsJson ||
          partnerRecord.custentity_ap_suburbs_json ||
          partnerRecord.ausPostTerritoryJson ||
          partnerRecord.ausPostSuburbsRaw ||
          [];
        if (typeof zeeJSON === 'string') {
          try {
            zeeJSON = JSON.parse(zeeJSON);
          } catch (e) {
            zeeJSON = [];
          }
        }
        if (!Array.isArray(zeeJSON)) continue;

        // Check if any suburbs in this franchisee record explicitly match this Parent LPO ID (as in mp_sl2.0_resync_lpo.js)
        const matchingByParentLpoId = zeeJSON.filter((sub: any) =>
          matchesParentLpoId(sub?.parent_lpo_id)
        );

        const suburbsToUse =
          matchingByParentLpoId.length > 0
            ? matchingByParentLpoId
            : zeeJSON.filter((sub: any) => isNullorEmpty(sub?.parent_lpo_id));

        suburbsToUse.forEach((suburb: any) => {
          lpoSuburbMappingJSON.push(suburb);
          if (!isNullorEmpty(suburb?.primary_op)) {
            if (Array.isArray(suburb.primary_op)) {
              for (let i = 0; i < suburb.primary_op.length; i++) {
                if (!isNullorEmpty(suburb.primary_op[i])) {
                  activeOperator.push(String(suburb.primary_op[i]));
                }
              }
            } else {
              activeOperator.push(String(suburb.primary_op));
            }
          }
        });
      }
    }

    // Include any embedded suburbs or explicit payload.territorySuburbs if lpoSuburbMappingJSON is empty or provided
    if (Array.isArray(payload.territorySuburbs) && payload.territorySuburbs.length > 0) {
      const matchingPayloadByParentId = payload.territorySuburbs.filter((sub: any) =>
        typeof sub === 'object' && matchesParentLpoId(sub?.parent_lpo_id)
      );
      const payloadToUse =
        matchingPayloadByParentId.length > 0
          ? matchingPayloadByParentId
          : payload.territorySuburbs.filter(
              (sub: any) => typeof sub === 'string' || isNullorEmpty(sub?.parent_lpo_id) || matchesParentLpoId(sub?.parent_lpo_id)
            );
      lpoSuburbMappingJSON.push(...payloadToUse);
    } else if (lpoSuburbMappingJSON.length === 0 && embeddedSuburbsFromRefs.length > 0) {
      const matchingEmbedded = embeddedSuburbsFromRefs.filter((sub: any) =>
        matchesParentLpoId(sub?.parent_lpo_id)
      );
      lpoSuburbMappingJSON.push(
        ...(matchingEmbedded.length > 0
          ? matchingEmbedded
          : embeddedSuburbsFromRefs.filter((sub: any) => isNullorEmpty(sub?.parent_lpo_id)))
      );
    }

    activeOperator = removeDuplicates(activeOperator);

    // Remove duplicates from lpoSuburbMappingJSON based on suburb, state and postcode combination
    const dedupedSuburbMapping = removeDuplicatesBySuburbStatePostcode(lpoSuburbMappingJSON);

    const formattedTerritory: string[] = removeDuplicates(
      dedupedSuburbMapping
        .map((suburb: any) => {
          if (typeof suburb === 'string') return suburb.trim();
          const subName = suburb.suburbs || suburb.suburb || suburb.name || '';
          const subState = suburb.state || '';
          const subPostcode = suburb.post_code || suburb.postcode || suburb.zip || '';
          return `${subName}, ${subState} ${subPostcode}`.trim();
        })
        .filter(Boolean)
    );

    // 7. Build lpoDetails object matching mp_sl2.0_resync_lpo.js fields
    const lpoDetails: Record<string, any> = {
      lpo_id: targetLpoDocId,
      name: cleanLpoName,
      address1: address1,
      street: street,
      city: suburb,
      Location: suburb,
      state: state,
      zip: postcode,
      latitude: latitude,
      longitude: longitude,
      franchiseeTerritoryJSON: formattedTerritory,
      updatedAt: new Date().toISOString(),
      lastTerritorySyncedAt: new Date().toISOString(),
    };

    // Service Rates & Service Internal IDs (matching mp_sl2.0_resync_lpo.js lines 362-408)
    const servicePMPO = getServiceRate(serviceList, 'PMPO');
    if (servicePMPO !== null) {
      if (servicePMPO.id) {
        lpoDetails.lpoServicePMPOInternalID = String(servicePMPO.id);
      }
      lpoDetails.lpoServicePMPORate = String(servicePMPO.rate);
    }

    const serviceAMPO = getServiceRate(serviceList, 'AMPO');
    if (serviceAMPO !== null) {
      if (serviceAMPO.id) {
        lpoDetails.lpoServiceAMPOInternalID = String(serviceAMPO.id);
      }
      lpoDetails.lpoServiceAMPORate = String(serviceAMPO.rate);
    }

    const serviceAMPOPMPO = getServiceRate(serviceList, 'Package: AMPO & PMPO');
    if (serviceAMPOPMPO !== null) {
      if (serviceAMPOPMPO.id) {
        lpoDetails.lpoServiceAMPOPMPOInternalID = String(serviceAMPOPMPO.id);
      }
      lpoDetails.lpoServiceAMPOPMPORate = String(serviceAMPOPMPO.rate);
    }

    const serviceAdditionalLPOBag = getServiceRate(serviceList, 'Additional LPO Bag');
    if (serviceAdditionalLPOBag !== null) {
      if (serviceAdditionalLPOBag.id) {
        lpoDetails.lpoServiceAdditionalLPOBagInternalID = String(serviceAdditionalLPOBag.id);
      }
      lpoDetails.lpoServiceAdditionalLPOBagRate = String(serviceAdditionalLPOBag.rate);
    }

    // 8. Update Lead Record in Firebase (mp-lpo-connect / lpoconnect database -> lpo/{targetLpoDocId})
    await lpoConnectDb.collection('lpo').doc(targetLpoDocId).set(lpoDetails, { merge: true });

    // Also keep linked 'users' document(s) in lpoconnect DB synchronized with updated LPO name / contact info
    try {
      const usersSnap = await lpoConnectDb
        .collection('users')
        .where('lpo_id', '==', targetLpoDocId)
        .get();
      if (!usersSnap.empty) {
        for (const uDoc of usersSnap.docs) {
          const userUpdate: Record<string, any> = {
            lpo_name: cleanLpoName,
            updatedAt: new Date().toISOString(),
          };
          if (lpoContactFName) userUpdate.first_name = lpoContactFName;
          if (lpoContactLName) userUpdate.last_name = lpoContactLName;
          if (lpoContactPhone) userUpdate.phone = lpoContactPhone;
          await lpoConnectDb.collection('users').doc(uDoc.id).set(userUpdate, { merge: true });
        }
      }
    } catch (userSyncErr) {
      console.warn('[LPO.Plus Resync User Sync Warning]:', userSyncErr);
    }

    console.log(
      `[LPO.Plus Resync] Lead ${targetLpoDocId} (${cleanLpoName}) Resynced to Firebase Successfully (${formattedTerritory.length} suburbs)`
    );

    return {
      success: true,
      lpoId: targetLpoDocId,
      count: formattedTerritory.length,
      activeOperators: activeOperator,
      lpoDetails,
      message: 'Lead Resynced to Firebase Successfully',
      result: 'Lead Resynced to Firebase Successfully',
    };
  } catch (error: any) {
    console.error('[LPO.Plus Resync Error]:', error);
    return {
      success: false,
      message: error.message || 'Failed to resync LPO details to Firebase.',
      result: error.message || 'Failed to resync LPO details to Firebase.',
    };
  }
}

/**
 * Syncs/Updates franchisee territory suburb mapping and Parent LPO details in lpoconnect Firestore database.
 */
export async function syncLpoTerritorySuburbs(payload: LpoPlusSyncTerritoryPayload): Promise<{ success: boolean; message: string; count?: number }> {
  const resyncRes = await resyncLpoToFirebase({
    netsuiteId: payload.netsuiteId,
    territorySuburbs: payload.territorySuburbs,
    upsert: true,
  });

  if (resyncRes.success) {
    return {
      success: true,
      count: resyncRes.count,
      message: `Successfully resynced Parent LPO details and ${resyncRes.count || 0} suburb mapping(s) to mp-lpo-connect database.`,
    };
  }

  return {
    success: false,
    message: resyncRes.message || 'Failed to sync LPO territory suburbs.',
  };
}

