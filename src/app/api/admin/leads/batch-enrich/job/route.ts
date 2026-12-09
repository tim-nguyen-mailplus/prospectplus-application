import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { requireAdminOrSuperAdmin } from '@/lib/api-auth';
import { enrichLeadAction } from '@/ai/flows/enrich-lead-flow';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';

export const dynamic = 'force-dynamic';

// Track active in-memory job workers on this server instance to avoid duplicate processing loops
const activeWorkerJobs = new Set<string>();

/**
 * Sends both an in-app notification and an email notification to the user
 * who started the enrichment batch job once it finishes.
 */
function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Sends both an in-app notification and an email notification to the user
 * who started the enrichment batch job once it finishes.
 */
async function sendJobCompletionNotifications(jobId: string, db: FirebaseFirestore.Firestore) {
  try {
    const jobRef = db.collection('enrichment_jobs').doc(jobId);
    const jobSnap = await jobRef.get();
    if (!jobSnap.exists) return;
    const job = jobSnap.data() || {};

    // Prevent duplicate notifications
    if (job.notificationSent) return;

    await jobRef.update({
      notificationSent: true,
      notificationSentAt: FieldValue.serverTimestamp(),
    });

    const requestorUid = job.requestorUid;
    if (!requestorUid) return;

    const totalLeads = job.totalLeads || (job.leadIds?.length || 0);
    const successCount = job.successCount || 0;
    const failureCount = job.failureCount || 0;
    const failedLeads: Array<{ leadId: string; companyName: string; error?: string }> = job.failedLeads || [];

    // 1. Fetch user profile
    let userEmail: string | null = null;
    let userName = 'Team Member';
    const userDoc = await db.collection('users').doc(requestorUid).get();
    if (userDoc.exists) {
      const uData = userDoc.data() || {};
      userEmail = uData.email || uData.workEmail || null;
      userName = uData.displayName || `${uData.firstName || ''} ${uData.lastName || ''}`.trim() || 'Team Member';
    }

    // 2. Write In-App Notification to users/{requestorUid}/notifications
    await db.collection('users').doc(requestorUid).collection('notifications').add({
      title: 'AI Lead Batch Enrichment Complete',
      message: `Enrichment finished for ${totalLeads} leads (${successCount} successfully enriched${failureCount > 0 ? `, ${failureCount} skipped` : ''}).`,
      type: 'ai_enrichment_completed',
      createdAt: new Date().toISOString(),
      isRead: false,
      link: failureCount > 0 ? '/leads?aiEnriched=not_enriched' : '/leads?aiEnriched=enriched',
      jobId,
    });

    // 3. Send Email Notification if email is available
    if (userEmail && userEmail.includes('@')) {
      const successRate = totalLeads > 0 ? Math.round((successCount / totalLeads) * 100) : 100;

      const failedList = failedLeads.slice(0, 15);
      const remainingFailed = failedLeads.length - failedList.length;

      const failedRowsHtml = failedList
        .map(
          (f, idx) => `
            <tr>
              <td style="padding: 8px 10px; border-bottom: 1px solid #fee2e2; font-size: 13px; font-weight: 600; color: #1f2937;">
                ${idx + 1}. ${escapeHtml(f.companyName || 'Lead')}
              </td>
              <td style="padding: 8px 10px; border-bottom: 1px solid #fee2e2; font-size: 12px; color: #991b1b; text-align: right;">
                ${escapeHtml(f.error || 'Skipped / Unreachable')}
              </td>
            </tr>
          `
        )
        .join('');

      const failedSectionHtml = failureCount > 0 ? `
        <!-- Unenriched Leads Breakdown -->
        <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin: 24px 0 20px; background-color: #fff5f5; border: 1px solid #fed7d7; border-radius: 8px; overflow: hidden;">
          <tr>
            <td style="padding: 16px 18px 12px; border-bottom: 1px solid #fee2e2;">
              <table width="100%" border="0" cellpadding="0" cellspacing="0">
                <tr>
                  <td width="24" valign="middle">
                    <span style="display: inline-block; width: 10px; height: 10px; background-color: #e53e3e; border-radius: 50%;"></span>
                  </td>
                  <td style="font-size: 14px; font-weight: 700; color: #991b1b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    ${failureCount} Lead${failureCount === 1 ? '' : 's'} Not Enriched
                  </td>
                </tr>
              </table>
              <p style="margin: 6px 0 0; font-size: 12px; color: #7f1d1d; line-height: 1.4; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                These leads could not be enriched (e.g. invalid website, unreachable domain, or missing online presence). Their dialer assignments were left unchanged.
              </p>
            </td>
          </tr>
          ${failedRowsHtml ? `
          <tr>
            <td style="padding: 8px 16px 14px;">
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                ${failedRowsHtml}
              </table>
              ${remainingFailed > 0 ? `
                <p style="margin: 10px 0 0; font-size: 11px; color: #991b1b; font-style: italic; text-align: center; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                  ... and ${remainingFailed} more unenriched leads. Click the red button below to view all unenriched leads directly in ProspectPlus.
                </p>
              ` : ''}
            </td>
          </tr>
          ` : ''}
        </table>
      ` : '';

      const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>AI Lead Enrichment Complete</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&amp;display=swap" rel="stylesheet" />
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f4f7f8; padding: 20px 0; width: 100%;">
    <tr>
      <td align="center">
        <table class="email-container" align="center" border="0" cellpadding="0" cellspacing="0" width="600" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 24px rgba(9, 92, 123, 0.06);">
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>
          <tr>
            <td class="content-cell" style="padding: 40px 35px; color: #2d3748; font-size: 15px; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <div style="font-size: 20px; color: #095c7b; font-weight: 700; margin-bottom: 12px; letter-spacing: -0.5px;">
                AI Lead Batch Enrichment Complete
              </div>
              <p style="margin: 0 0 16px; font-size: 15px; color: #4a5568;">
                Hi ${userName},
              </p>
              <p style="margin: 0 0 20px; font-size: 15px; color: #4a5568;">
                Your background AI lead batch enrichment job has finished running autonomously in the cloud.
              </p>

              <!-- Metrics Summary -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; margin: 20px 0; padding: 16px;">
                <tr>
                  <td width="33%" style="padding: 10px; text-align: center; border-right: 1px solid #e2e8f0;">
                    <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #718096; margin-bottom: 4px;">Total Leads</div>
                    <div style="font-size: 22px; font-weight: 700; color: #095c7b;">${totalLeads.toLocaleString()}</div>
                  </td>
                  <td width="33%" style="padding: 10px; text-align: center; border-right: 1px solid #e2e8f0;">
                    <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #38a169; margin-bottom: 4px;">Enriched</div>
                    <div style="font-size: 22px; font-weight: 700; color: #38a169;">${successCount.toLocaleString()}</div>
                  </td>
                  <td width="34%" style="padding: 10px; text-align: center;">
                    <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #718096; margin-bottom: 4px;">Success Rate</div>
                    <div style="font-size: 22px; font-weight: 700; color: #2d3748;">${successRate}%</div>
                  </td>
                </tr>
              </table>

              <!-- Feature Highlights -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin: 20px 0;">
                <tr>
                  <td width="32" valign="top" style="padding-top: 2px;">
                    <span style="display: inline-block; width: 8px; height: 8px; background-color: #095c7b; border-radius: 50%;"></span>
                  </td>
                  <td style="font-size: 14px; color: #4a5568; padding-bottom: 8px;">
                    <strong>eCommerce &amp; Shipping Intelligence:</strong> Detected storefronts, PO Boxes, and Australian multi-branches have been saved.
                  </td>
                </tr>
                <tr>
                  <td width="32" valign="top" style="padding-top: 2px;">
                    <span style="display: inline-block; width: 8px; height: 8px; background-color: #095c7b; border-radius: 50%;"></span>
                  </td>
                  <td style="font-size: 14px; color: #4a5568; padding-bottom: 8px;">
                    <strong>Agent Reach Deep Intelligence:</strong> Discovered LinkedIn decision makers and live parcel carrier dispatch signals.
                  </td>
                </tr>
                <tr>
                  <td width="32" valign="top" style="padding-top: 2px;">
                    <span style="display: inline-block; width: 8px; height: 8px; background-color: #095c7b; border-radius: 50%;"></span>
                  </td>
                  <td style="font-size: 14px; color: #4a5568; padding-bottom: 8px;">
                    <strong>Dialer Queues Updated Post-Enrichment:</strong> Enriched leads were automatically assigned to your selected dialers upon successful enrichment.
                  </td>
                </tr>
              </table>

              ${failedSectionHtml}

              <!-- Action Buttons -->
              <table border="0" cellpadding="0" cellspacing="0" style="margin: 28px 0 15px; width: 100%;">
                <tr>
                  <td align="left">
                    <table border="0" cellpadding="0" cellspacing="0">
                      <tr>
                        <td align="center" style="border-radius: 6px; background-color: #095c7b;">
                          <a href="https://prospect.mailplus.com.au/leads?aiEnriched=enriched" target="_blank" style="font-size: 14px; font-family: 'Inter', sans-serif; color: #ffffff; text-decoration: none; border-radius: 6px; padding: 12px 24px; display: inline-block; font-weight: 600;">
                            View Enriched Leads &rarr;
                          </a>
                        </td>
                        ${failureCount > 0 ? `
                        <td width="12"></td>
                        <td align="center" style="border-radius: 6px; background-color: #c53030;">
                          <a href="https://prospect.mailplus.com.au/leads?aiEnriched=not_enriched" target="_blank" style="font-size: 14px; font-family: 'Inter', sans-serif; color: #ffffff; text-decoration: none; border-radius: 6px; padding: 12px 24px; display: inline-block; font-weight: 600;">
                            View Unenriched Leads (${failureCount}) &rarr;
                          </a>
                        </td>
                        ` : ''}
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <p style="margin: 24px 0 6px; font-size: 14px; color: #718096;">Kind regards,</p>
              <p style="margin: 0; font-size: 14px; color: #2d3748;"><strong style="font-weight: 700;">ProspectPlus System</strong></p>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #f8fafb; padding: 30px 20px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
              <p style="margin: 0 0 6px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                <strong style="font-weight: 700; color: #4a5568;">MailPlus</strong> | Business logistics, made simple.
              </p>
              <p style="margin: 0 0 15px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Powered by MailPlus Australia
              </p>
              <p style="margin: 0; font-size: 11px; color: #a0aec0; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
                &copy; 2026 MailPlus. All rights reserved. <br />
                If you no longer wish to receive marketing communications, you can&nbsp;
                <a href="https://prospect.mailplus.com.au/settings/notifications" style="color: #095c7b; text-decoration: underline;">Unsubscribe here</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

      const CC_EMAIL = 'ankith.ravindran@mailplus.com.au';
      const recipientTo = userEmail || CC_EMAIL;
      const ccRecipient = recipientTo.toLowerCase().trim() !== CC_EMAIL.toLowerCase() ? CC_EMAIL : undefined;

      await sendPhysicalEmail({
        to: recipientTo,
        cc: ccRecipient,
        subject: `✅ AI Lead Batch Enrichment Complete: ${successCount.toLocaleString()}/${totalLeads.toLocaleString()} Leads Enriched`,
        html,
        trackingCategory: 'system',
      });
    }
  } catch (err) {
    console.error(`Error in sendJobCompletionNotifications for job ${jobId}:`, err);
  }
}

/**
 * Background worker loop that runs autonomously on the server.
 * Continues processing leads even if the user logs out or closes their browser.
 */
async function startJobWorker(jobId: string) {
  if (activeWorkerJobs.has(jobId)) {
    return; // Worker already running for this job
  }
  activeWorkerJobs.add(jobId);

  const db = getFirestore(adminApp);
  const jobRef = db.collection('enrichment_jobs').doc(jobId);

  // Pre-fetch requestor info so that each enriched lead gets an activity logged with the person's name
  let requestorName = 'AI Lead Intelligence Agent';
  let requestorEmail = '';
  let requestorUid = '';
  try {
    const initialSnap = await jobRef.get();
    if (initialSnap.exists) {
      requestorUid = initialSnap.data()?.requestorUid || '';
      if (requestorUid) {
        const uDoc = await db.collection('users').doc(requestorUid).get();
        if (uDoc.exists) {
          const u = uDoc.data() || {};
          requestorName = u.displayName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.name || 'Team Member';
          requestorEmail = u.email || u.workEmail || '';
        }
      }
    }
  } catch (err) {
    console.warn('Could not pre-fetch requestor info:', err);
  }

  try {
    while (true) {
      const jobSnap = await jobRef.get();
      if (!jobSnap.exists) break;

      const jobData = jobSnap.data() || {};
      const status = jobData.status;

      // Exit loop if paused, stopped, or completed
      if (status !== 'running') {
        break;
      }

      const leadIds: string[] = jobData.leadIds || [];
      const currentIndex: number = jobData.currentIndex || 0;

      if (currentIndex >= leadIds.length) {
        // Job finished
        await jobRef.update({
          status: 'completed',
          completedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        await sendJobCompletionNotifications(jobId, db);
        break;
      }

      // Process in batches of 6 (concurrency = 6)
      const BATCH_SIZE = 6;
      const batchLeadIds = leadIds.slice(currentIndex, currentIndex + BATCH_SIZE);

      const leadNames = jobData.leadNames || {};
      const leadAssignments = jobData.leadAssignments || {};
      const isInbound = Boolean(jobData.isInbound);

      const batchPromises = batchLeadIds.map(async (id: string) => {
        const fallbackName = leadNames[id] || `Lead #${id.slice(0, 6)}`;
        try {
          const res = await enrichLeadAction(id, { requestorName, requestorEmail, requestorUid });
          if (res.success) {
            // Reassign lead to target dialer ONLY AFTER successful enrichment!
            const targetDialer = leadAssignments[id];
            if (targetDialer) {
              try {
                const leadDocRef = db.collection('leads').doc(id);
                const nowIso = new Date().toISOString();
                const assignUpdate: Record<string, any> = {
                  updatedAt: nowIso,
                };
                if (isInbound) {
                  assignUpdate.salesRepAssigned = targetDialer;
                } else {
                  assignUpdate.dialerAssigned = targetDialer;
                  assignUpdate.assignedToDialerAt = nowIso;
                }
                await leadDocRef.update(assignUpdate);
              } catch (assignErr) {
                console.warn(`Could not reassign lead ${id} to ${targetDialer} post-enrichment:`, assignErr);
              }
            }

            return {
              leadId: id,
              success: true,
              companyName: res.data?.companyName || fallbackName,
              ecommercePlatform: res.data?.shopifyDetected || '',
              hasMultipleBranches: Boolean(res.data?.hasMultipleBranches),
              totalBranchCount: Number(res.data?.totalBranchCount || 0),
              hasPoBox: Boolean(res.data?.hasPoBox),
              industryCategory: res.data?.industryCategory || '',
              assignedTo: targetDialer || null,
              decisionMakersCount: res.data?.agentReachDossier?.decisionMakers?.length || 0,
              carriersDetected: res.data?.agentReachDossier?.logisticsSignals?.carrierDetected || [],
            };
          } else {
            // Enrichment failed or was skipped - DO NOT reassign dialer!
            return {
              leadId: id,
              success: false,
              companyName: fallbackName,
              error: res.error || 'Enrichment skipped or unavailable',
            };
          }
        } catch (err: any) {
          return {
            leadId: id,
            success: false,
            companyName: fallbackName,
            error: err.message || String(err),
          };
        }
      });

      const batchResults = await Promise.all(batchPromises);

      // Check if job status changed while batch was processing
      const freshSnap = await jobRef.get();
      const freshStatus = freshSnap.data()?.status;
      if (freshStatus !== 'running') {
        break;
      }

      const newSuccesses = batchResults.filter((r) => r.success).length;
      const newFailures = batchResults.filter((r) => !r.success).length;
      const nextIndex = currentIndex + batchLeadIds.length;

      // Keep recent results window of 30 items for live stream
      const currentRecent = freshSnap.data()?.recentResults || [];
      const updatedRecent = [...batchResults, ...currentRecent].slice(0, 30);

      // Track failed leads for reporting in completion email
      const currentFailed = freshSnap.data()?.failedLeads || [];
      const newFailed = batchResults
        .filter((r) => !r.success)
        .map((r) => ({
          leadId: r.leadId,
          companyName: r.companyName || 'Lead',
          error: r.error || 'Enrichment skipped or unavailable',
        }));
      const updatedFailed = [...currentFailed, ...newFailed];

      const isAllDone = nextIndex >= leadIds.length;

      await jobRef.update({
        currentIndex: nextIndex,
        processedCount: FieldValue.increment(batchLeadIds.length),
        successCount: FieldValue.increment(newSuccesses),
        failureCount: FieldValue.increment(newFailures),
        recentResults: updatedRecent,
        failedLeads: updatedFailed,
        status: isAllDone ? 'completed' : 'running',
        completedAt: isAllDone ? FieldValue.serverTimestamp() : null,
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (isAllDone) {
        await sendJobCompletionNotifications(jobId, db);
        break;
      }

      // Small throttle between batches
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  } catch (error) {
    console.error(`Error in background job worker for job ${jobId}:`, error);
  } finally {
    activeWorkerJobs.delete(jobId);
  }
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireAdminOrSuperAdmin(req);
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json();
    const { action, jobId, leadIds, leadNames, assignedDialers, leadAssignments, isInbound } = body;
    const requestorUid = user.uid;

    const db = getFirestore(adminApp);

    // 1. CREATE NEW JOB
    if (action === 'create') {
      if (!leadIds || !Array.isArray(leadIds) || leadIds.length === 0) {
        return NextResponse.json({ success: false, error: 'No leadIds provided.' }, { status: 400 });
      }

      const u = user.userProfile || {};
      const requestorName =
        u.displayName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.name || 'Team Member';
      const requestorEmail = user.email || u.email || u.workEmail || '';

      const newJobRef = db.collection('enrichment_jobs').doc();
      const newJobId = newJobRef.id;

      await newJobRef.set({
        id: newJobId,
        status: 'running',
        totalLeads: leadIds.length,
        leadIds,
        leadNames: leadNames || {},
        leadAssignments: leadAssignments || {},
        assignedDialers: assignedDialers || [],
        isInbound: Boolean(isInbound),
        processedCount: 0,
        successCount: 0,
        failureCount: 0,
        currentIndex: 0,
        recentResults: [],
        failedLeads: [],
        requestorUid,
        requestorName,
        requestorEmail,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        completedAt: null,
      });

      // Detach and run background worker independently
      startJobWorker(newJobId).catch((err) => {
        console.error('Failed to run background job worker:', err);
      });

      return NextResponse.json({
        success: true,
        jobId: newJobId,
        totalLeads: leadIds.length,
        message: 'Background enrichment job created and started successfully.',
      });
    }

    // 2. PAUSE JOB
    if (action === 'pause') {
      if (!jobId) return NextResponse.json({ success: false, error: 'Job ID required.' }, { status: 400 });
      await db.collection('enrichment_jobs').doc(jobId).update({
        status: 'paused',
        updatedAt: FieldValue.serverTimestamp(),
      });
      return NextResponse.json({ success: true, message: 'Job paused.' });
    }

    // 3. RESUME JOB
    if (action === 'resume') {
      if (!jobId) return NextResponse.json({ success: false, error: 'Job ID required.' }, { status: 400 });
      await db.collection('enrichment_jobs').doc(jobId).update({
        status: 'running',
        updatedAt: FieldValue.serverTimestamp(),
      });
      startJobWorker(jobId).catch((err) => {
        console.error('Failed to resume background worker:', err);
      });
      return NextResponse.json({ success: true, message: 'Job resumed.' });
    }

    // 4. STOP JOB
    if (action === 'stop') {
      if (!jobId) return NextResponse.json({ success: false, error: 'Job ID required.' }, { status: 400 });
      await db.collection('enrichment_jobs').doc(jobId).update({
        status: 'stopped',
        updatedAt: FieldValue.serverTimestamp(),
      });
      return NextResponse.json({ success: true, message: 'Job stopped.' });
    }

    return NextResponse.json({ success: false, error: 'Invalid action.' }, { status: 400 });
  } catch (error: any) {
    console.error('Error in batch enrichment job API:', error);
    return NextResponse.json({ success: false, error: error.message || 'Server error' }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  const { errorResponse } = await requireAdminOrSuperAdmin(req);
  if (errorResponse) return errorResponse;

  try {
    const { searchParams } = new URL(req.url);
    const jobId = searchParams.get('jobId');
    const active = searchParams.get('active');
    const list = searchParams.get('list') || searchParams.get('all');

    const db = getFirestore(adminApp);

    // 1. Fetch all recent jobs for admin batch monitor
    if (list === 'true') {
      const jobsSnap = await db
        .collection('enrichment_jobs')
        .get();

      const sortedDocs = [...jobsSnap.docs].sort((a, b) => {
        const aTime = a.data().createdAt?.toMillis?.() || 0;
        const bTime = b.data().createdAt?.toMillis?.() || 0;
        return bTime - aTime;
      }).slice(0, 30);

      const jobs = sortedDocs.map((doc) => {
        const d = doc.data();
        return {
          id: doc.id,
          status: d.status || 'unknown',
          totalLeads: d.totalLeads || 0,
          processedCount: d.processedCount || 0,
          successCount: d.successCount || 0,
          failureCount: d.failureCount || 0,
          requestorUid: d.requestorUid || null,
          requestorName: d.requestorName || 'Team Member',
          requestorEmail: d.requestorEmail || '',
          assignedDialers: d.assignedDialers || [],
          createdAt: d.createdAt?.toDate ? d.createdAt.toDate().toISOString() : d.createdAt || null,
          updatedAt: d.updatedAt?.toDate ? d.updatedAt.toDate().toISOString() : d.updatedAt || null,
          completedAt: d.completedAt?.toDate ? d.completedAt.toDate().toISOString() : d.completedAt || null,
        };
      });

      // Resolve missing user names/emails for older batches
      const missingUids = Array.from(
        new Set(
          jobs
            .filter((j) => !j.requestorName || j.requestorName === 'Team Member')
            .map((j) => j.requestorUid)
            .filter(Boolean)
        )
      );

      if (missingUids.length > 0) {
        const userMap = new Map<string, { name: string; email: string }>();
        await Promise.all(
          missingUids.map(async (uid) => {
            try {
              const uDoc = await db.collection('users').doc(uid!).get();
              if (uDoc.exists) {
                const u = uDoc.data() || {};
                userMap.set(uid!, {
                  name: u.displayName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.name || 'Team Member',
                  email: u.email || u.workEmail || '',
                });
              }
            } catch (e) {}
          })
        );

        jobs.forEach((j) => {
          if (j.requestorUid && userMap.has(j.requestorUid)) {
            const resolved = userMap.get(j.requestorUid)!;
            j.requestorName = resolved.name;
            j.requestorEmail = resolved.email;
          }
        });
      }

      return NextResponse.json({ success: true, jobs });
    }

    // 2. Fetch specific job
    if (jobId) {
      const snap = await db.collection('enrichment_jobs').doc(jobId).get();
      if (!snap.exists) {
        return NextResponse.json({ success: false, error: 'Job not found.' }, { status: 404 });
      }
      const data = snap.data();

      // Self-healing watchdog: If job is 'running' but worker isn't active and updatedAt is > 40s ago, restart worker
      if (data?.status === 'running' && !activeWorkerJobs.has(jobId)) {
        const lastUpdated = data.updatedAt?.toDate?.() ? data.updatedAt.toDate().getTime() : 0;
        if (Date.now() - lastUpdated > 40000) {
          startJobWorker(jobId).catch(() => {});
        }
      }

      return NextResponse.json({ success: true, job: data });
    }

    // 3. Fetch latest active/running or recently completed job
    if (active === 'true') {
      const runningSnap = await db
        .collection('enrichment_jobs')
        .where('status', 'in', ['running', 'paused'])
        .get();

      if (!runningSnap.empty) {
        const sortedDocs = [...runningSnap.docs].sort((a, b) => {
          const aTime = a.data().updatedAt?.toMillis?.() || 0;
          const bTime = b.data().updatedAt?.toMillis?.() || 0;
          return bTime - aTime;
        });
        const doc = sortedDocs[0];
        const data = doc.data();

        // Watchdog resume if stalled
        if (data?.status === 'running' && !activeWorkerJobs.has(doc.id)) {
          const lastUpdated = data.updatedAt?.toDate?.() ? data.updatedAt.toDate().getTime() : 0;
          if (Date.now() - lastUpdated > 40000) {
            startJobWorker(doc.id).catch(() => {});
          }
        }

        return NextResponse.json({ success: true, job: data });
      }

      // Check if there is a job completed in the last 15 minutes
      const fifteenMinsAgo = new Date(Date.now() - 15 * 60 * 1000);
      const recentCompletedSnap = await db
        .collection('enrichment_jobs')
        .where('status', '==', 'completed')
        .get();

      if (!recentCompletedSnap.empty) {
        const sortedCompleted = [...recentCompletedSnap.docs]
          .filter((d) => {
            const completedTime = d.data().completedAt?.toDate?.() || new Date(d.data().completedAt || 0);
            return completedTime >= fifteenMinsAgo;
          })
          .sort((a, b) => {
            const aTime = a.data().completedAt?.toMillis?.() || 0;
            const bTime = b.data().completedAt?.toMillis?.() || 0;
            return bTime - aTime;
          });

        if (sortedCompleted.length > 0) {
          return NextResponse.json({ success: true, job: sortedCompleted[0].data() });
        }
      }

      return NextResponse.json({ success: true, job: null });
    }

    return NextResponse.json({ success: false, error: 'Missing jobId, active, or list parameter.' }, { status: 400 });
  } catch (error: any) {
    console.error('Error fetching batch enrichment job:', error);
    return NextResponse.json({ success: false, error: error.message || 'Server error' }, { status: 500 });
  }
}
