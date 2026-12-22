import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { findLeadByPhoneNumberServer, findAllLeadsByPhoneNumberServer, findFranchiseesByPhoneNumberServer } from '@/services/firebase-server';
import { getCallTranscriptByCallId } from '@/ai/flows/get-call-transcript-flow';
import { lookupClassifiedPhoneNumber, recordClassifiedPhoneHit } from '@/lib/call-classification-server';

const db = getFirestore(adminApp);

/**
 * Formats a duration in seconds to a human-readable format like "2m 5s"
 */
function formatDuration(seconds: number): string {
  if (isNaN(seconds) || seconds <= 0) return '0s';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m === 0) return `${s}s`;
  return `${m}m ${s}s`;
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ secret: string }> }
) {
  // AirCall licenses have been suspended; webhook processing is disabled.
  await params;
  return NextResponse.json(
    { disabled: true, message: 'AirCall integration has been suspended.' },
    { status: 410 }
  );
}

/* Legacy AirCall webhook handler disabled due to suspended licenses:
export async function POST_DISABLED(
  req: NextRequest,
  { params }: { params: Promise<{ secret: string }> }
) {
  const resolvedParams = await params;
  const secret = resolvedParams.secret;

  // Validate webhook secret
  const configuredSecret = process.env.WEBHOOK_SECRET;
  if (!configuredSecret || secret !== configuredSecret) {
    console.warn(`[Aircall Webhook] Unauthorized request received with secret: ${secret}`);
    return new NextResponse('Unauthorized', { status: 401 });
  }

  try {
    const event = await req.json();
    console.log(`[Aircall Webhook] Received event: ${event.event}`, JSON.stringify(event));

    // Handle call.ended, call.comm_assets_generated or call.hungup events
    if (event.event === 'call.ended' || event.event === 'call.comm_assets_generated' || event.event === 'call.hungup') {
      const callData = event.data;
      if (!callData) {
        return NextResponse.json({ error: 'Missing event data' }, { status: 400 });
      }

      const callId = String(callData.id);
      const phoneNumber = callData.contact?.phone_number || callData.raw_digits;
      const duration = callData.duration || 0;
      const direction = callData.direction || 'outbound';
      const isMissed = callData.status === 'missed' || !callData.answered_at || !!callData.missed_call_reason;
      const status = isMissed ? 'missed' : (callData.status || 'answered');
      const author = callData.user?.name || 'Aircall';
      const recording = callData.recording || '';
      const missedCallReason = callData.missed_call_reason || (isMissed ? 'unanswered' : null);
      const aircallNumberName = callData.number?.name || null;
      const aircallNumberDigits = callData.number?.digits || null;
      
      const timestampSeconds = callData.ended_at || callData.started_at || Math.floor(Date.now() / 1000);
      const date = new Date(timestampSeconds * 1000).toISOString();

      if (!phoneNumber) {
        console.warn(`[Aircall Webhook] No phone number found in call: ${callId}`);
        return NextResponse.json({ success: true, message: 'No phone number to match' });
      }

      // Find all leads/companies associated with the phone number
      const rawMatches = await findAllLeadsByPhoneNumberServer(phoneNumber);
      const matches = (await Promise.all(rawMatches.map(async (m) => {
        const docSnap = await db.collection(m.type).doc(m.id).get();
        return docSnap.exists ? m : null;
      }))).filter((m): m is typeof rawMatches[0] => m !== null);

      let selectedMatch: { id: string; type: 'leads' | 'companies' | 'franchisees'; name?: string } | null = matches.length === 1 ? matches[0] : null;
      let matchedInitiatedDocId: string | null = null;
      const callTimeMs = timestampSeconds * 1000;
      const maxTimeDiffMs = 15 * 60 * 1000; // 15 minutes

      if (matches.length >= 1) {
        console.log(`[Aircall Webhook] ${matches.length} lead(s) match phone: ${phoneNumber}. Running temporal & agent correlation...`);

        for (const match of matches) {
          const activityRef = db.collection(match.type).doc(match.id).collection('activity');
          // Query for recent initiated calls
          const initiatedSnap = await activityRef
            .where('type', '==', 'Call')
            .where('aircallStatus', '==', 'initiated')
            .get();

          for (const doc of initiatedSnap.docs) {
            const actData = doc.data();
            const actTimeMs = actData.date ? new Date(actData.date).getTime() : 0;
            const timeDiff = Math.abs(actTimeMs - callTimeMs);

            // Match author (case-insensitive check)
            const authorMatch = 
              !author || !actData.author || actData.author === 'Unknown' ||
              author.toLowerCase().includes(actData.author.toLowerCase()) || 
              actData.author.toLowerCase().includes(author.toLowerCase());

            if (timeDiff <= maxTimeDiffMs && authorMatch) {
              console.log(`[Aircall Webhook] Found correlated lead match: ${match.type}/${match.id} (Activity ID: ${doc.id})`);
              selectedMatch = match;
              matchedInitiatedDocId = doc.id;
              break;
            }
          }
          if (matchedInitiatedDocId) break;
        }
      } else {
        // Fallback: If no lead matched by phone fields, check if an agent clicked-to-call from a lead/company/franchisee within the last 15 minutes
        try {
          const windowStartIso = new Date(callTimeMs - maxTimeDiffMs).toISOString();
          const windowEndIso = new Date(callTimeMs + maxTimeDiffMs).toISOString();
          const recentCallsSnap = await db.collectionGroup('activity')
            .where('type', '==', 'Call')
            .where('date', '>=', windowStartIso)
            .where('date', '<=', windowEndIso)
            .get();

          const targetDigits = phoneNumber.replace(/\D/g, '').slice(-8);

          for (const doc of recentCallsSnap.docs) {
            const actData = doc.data();
            if (actData.aircallStatus !== 'initiated' && actData.telephonyStatus !== 'initiated') continue;

            const parentRef = doc.ref.parent.parent;
            const collectionType = parentRef?.parent?.id;
            if (!parentRef || (collectionType !== 'leads' && collectionType !== 'companies' && collectionType !== 'franchisees')) continue;

            const authorMatch =
              !author || !actData.author || actData.author === 'Unknown' ||
              author.toLowerCase().includes(actData.author.toLowerCase()) ||
              actData.author.toLowerCase().includes(author.toLowerCase());

            const actPhoneDigits = String(actData.phoneNumber || actData.notes || '').replace(/\D/g, '');
            const phoneDigitsMatch = targetDigits.length >= 6 && actPhoneDigits.includes(targetDigits);

            if (authorMatch && phoneDigitsMatch) {
              console.log(`[Aircall Webhook] Correlated unmatched phone via recent click-to-call activity on ${collectionType}/${parentRef.id} (Activity ID: ${doc.id})`);
              selectedMatch = { id: parentRef.id, type: collectionType as 'leads' | 'companies' | 'franchisees' };
              matchedInitiatedDocId = doc.id;
              break;
            }
          }
        } catch (corrErr) {
          console.error('[Aircall Webhook] Fallback click-to-call correlation error:', corrErr);
        }

        // If still unmatched, check if the phone number belongs to a franchisee mobile
        if (!selectedMatch) {
          const franMatches = await findFranchiseesByPhoneNumberServer(phoneNumber);
          if (franMatches.length === 1) {
            selectedMatch = franMatches[0];
            console.log(`[Aircall Webhook] Matched franchisee by mobile: franchisees/${selectedMatch.id}`);
          }
        }
      }

      let notes = isMissed ? `Missed Inbound Call on line: ${aircallNumberName || 'Aircall'}.` : `${direction === 'inbound' ? 'Inbound' : 'Outbound'} call.`;
      if (callData.note) {
        notes += ` Note: ${callData.note}`;
      }

      const activityData = {
        type: 'Call',
        date,
        direction: direction || 'inbound',
        duration: formatDuration(duration),
        notes,
        callId,
        author,
        aircallStatus: status,
        missedCallReason,
        aircallNumberName,
        aircallNumberDigits,
        recordingUrl: recording,
        recordingAssetUrl: `https://assets.aircall.io/calls/${callId}/recording/info`,
        event: event.event || 'call.ended',
      };

      // Pre-check: If this callId already exists under ANY matched lead/company, update it directly.
      // This prevents duplicate rows if the call was already manually linked in the UI or logged.
      let existingMatch: typeof selectedMatch = null;
      let existingActivityDocId: string | null = null;

      for (const match of matches) {
        const activityRef = db.collection(match.type).doc(match.id).collection('activity');
        const snap = await activityRef.where('callId', '==', callId).limit(1).get();
        if (!snap.empty) {
          existingMatch = match;
          existingActivityDocId = snap.docs[0].id;
          break;
        }
      }

      if (existingMatch && existingActivityDocId) {
        console.log(`[Aircall Webhook] Call ${callId} already exists under ${existingMatch.type}/${existingMatch.id}. Updating existing doc.`);
        const activityRef = db.collection(existingMatch.type).doc(existingMatch.id).collection('activity');
        await activityRef.doc(existingActivityDocId).update(activityData);
        return NextResponse.json({ success: true, message: 'Updated existing call activity' });
      }

      if (!selectedMatch) {
        console.log(`[Aircall Webhook] Call is unmatched/ambiguous. Storing in unassigned_calls: ${callId}`);
        const matchesWithNames = await Promise.all(matches.map(async (m) => {
          const docSnap = await db.collection(m.type).doc(m.id).get();
          const data = docSnap.exists ? docSnap.data() : null;
          return {
            id: m.id,
            type: m.type,
            name: data?.companyName || 'Unknown Lead',
            status: data?.customerStatus || 'New'
          };
        }));

        let resolvedAgentEmail = callData.user?.email || null;
        let resolvedAuthor = author;

        if (!resolvedAgentEmail && matches.length > 0) {
          const callTimeMs = timestampSeconds * 1000;
          const maxTimeDiffMs = 15 * 60 * 1000; // 15 minutes

          for (const match of matches) {
            const activityRef = db.collection(match.type).doc(match.id).collection('activity');
            const initiatedSnap = await activityRef
              .where('type', '==', 'Call')
              .where('aircallStatus', '==', 'initiated')
              .get();

            for (const doc of initiatedSnap.docs) {
              const actData = doc.data();
              const actTimeMs = actData.date ? new Date(actData.date).getTime() : 0;
              if (Math.abs(actTimeMs - callTimeMs) <= maxTimeDiffMs) {
                if (actData.email) resolvedAgentEmail = actData.email;
                if (actData.author && actData.author !== 'Unknown') resolvedAuthor = actData.author;
                break;
              }
            }
            if (resolvedAgentEmail) break;
          }
        }

        const classifiedMatch = await lookupClassifiedPhoneNumber(phoneNumber);
        const nowIso = new Date().toISOString();
        const unassignedData = {
          ...activityData,
          author: resolvedAuthor,
          phoneNumber,
          email: resolvedAgentEmail,
          direction,
          matches: matchesWithNames,
          ...(classifiedMatch
            ? {
                resolutionStatus: 'classified',
                classification: classifiedMatch.classification,
                classificationLabel: classifiedMatch.label,
                autoClassified: true,
                resolvedAt: nowIso,
              }
            : {}),
        };

        await db.collection('unassigned_calls').doc(callId).set(unassignedData, { merge: true });
        if (classifiedMatch) {
          await recordClassifiedPhoneHit(classifiedMatch.normalizedPhone, activityData.date);
        }
        console.log(`[Aircall Webhook] Saved/updated unassigned call ${callId} for agent email: ${unassignedData.email}`);
        return NextResponse.json({ success: true, message: 'Saved as unassigned call' });
      }

      const collectionType = selectedMatch.type;
      const leadId = selectedMatch.id;

      // Check if an activity for this callId already exists under this lead/company
      const activityRef = db.collection(collectionType).doc(leadId).collection('activity');
      const existingActivitySnap = await activityRef.where('callId', '==', callId).limit(1).get();

      if (!existingActivitySnap.empty) {
        const existingDocId = existingActivitySnap.docs[0].id;
        await activityRef.doc(existingDocId).update(activityData);
        console.log(`[Aircall Webhook] Updated existing call activity ${existingDocId} for ${collectionType} ID: ${leadId}`);
      } else if (matchedInitiatedDocId) {
        await activityRef.doc(matchedInitiatedDocId).update(activityData);
        console.log(`[Aircall Webhook] Correlated and updated initiated activity ${matchedInitiatedDocId} for ${collectionType} ID: ${leadId}`);
      } else {
        const payload = collectionType === 'franchisees'
          ? {
              ...activityData,
              callTargetType: 'franchisee',
              franchiseeId: leadId,
              ...(selectedMatch.name ? { franchiseeName: selectedMatch.name } : {}),
              phoneNumber,
            }
          : activityData;
        const docRef = await activityRef.add(payload);
        console.log(`[Aircall Webhook] Logged call activity ${docRef.id} for ${collectionType} ID: ${leadId}`);
      }

      // Update parent document's lastCallId and searchKeywords for instant searchability
      try {
        const parentRef = db.collection(collectionType).doc(leadId);
        const parentDoc = await parentRef.get();
        if (parentDoc.exists) {
          const parentData = parentDoc.data() || {};
          const currentKeywords: string[] = Array.isArray(parentData.searchKeywords) ? parentData.searchKeywords : [];
          const callIdStr = String(callId);
          const newKeywords = Array.from(new Set([...currentKeywords, callIdStr, `call-${callIdStr}`, `aircall-${callIdStr}`]));
          await parentRef.set({
            lastCallId: callIdStr,
            searchKeywords: newKeywords,
            recentCallIds: FieldValue.arrayUnion(callIdStr),
          }, { merge: true });
        }
      } catch (parentErr) {
        console.warn('[Aircall Webhook] Failed to update parent lastCallId:', parentErr);
      }

      // Automatically refresh debt_metadata.lastContactedAt if this company is in Debt Management
      if (collectionType === 'companies') {
        try {
          const { touchDebtLastContactedIfOverdue } = await import('@/lib/debt-management-server');
          await touchDebtLastContactedIfOverdue(db, leadId, {
            contactedAt: activityData.date,
            contactedBy: {
              name: activityData.author || 'Debt Management',
              ...(callData.user?.email ? { email: callData.user.email } : {}),
            },
            contactMethod: 'call',
          });
        } catch (debtErr) {
          console.warn('[Aircall Webhook] Failed to update debt lastContactedAt:', debtErr);
        }
      }
    }

    // Handle transcription.created event
    if (event.event === 'transcription.created') {
      const transcriptionData = event.data;
      if (!transcriptionData) {
        return NextResponse.json({ error: 'Missing transcription data' }, { status: 400 });
      }

      const callId = String(transcriptionData.call_id || transcriptionData.call?.id);
      if (!callId) {
        console.warn('[Aircall Webhook] No call_id found in transcription event');
        return NextResponse.json({ error: 'Missing call_id' }, { status: 400 });
      }

      // Find the activity to identify which lead/company this call belongs to
      // We look in collection group 'activity'
      console.log(`[Aircall Webhook] Processing transcription for callId: ${callId}`);
      const activitySnap = await db.collectionGroup('activity').where('callId', '==', callId).limit(1).get();
      
      if (activitySnap.empty) {
        console.warn(`[Aircall Webhook] No matching activity found for callId: ${callId} to attach transcript.`);
        return NextResponse.json({ success: true, message: 'No matching activity' });
      }

      const activityDoc = activitySnap.docs[0];
      const parentRef = activityDoc.ref.parent.parent;
      if (!parentRef) {
        console.warn(`[Aircall Webhook] Activity doc ${activityDoc.id} has no parent lead/company.`);
        return NextResponse.json({ success: true, message: 'No parent ref' });
      }

      const leadId = parentRef.id;
      const collectionType = parentRef.parent?.id as 'leads' | 'companies';
      
      console.log(`[Aircall Webhook] Fetching transcription for call ${callId} associated with ${collectionType} ${leadId}`);
      
      // Trigger the transcription fetch flow
      const result = await getCallTranscriptByCallId({
        callId,
        leadId,
        leadAuthor: activityDoc.data().author || 'Aircall AI'
      });

      console.log(`[Aircall Webhook] Transcription fetch result for call ${callId}:`, result);
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('[Aircall Webhook Error]', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
*/
