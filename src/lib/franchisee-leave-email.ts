import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import {
  formatAusDateDisplay,
  FranchiseeLeaveEntry,
  normalizeOperatorsOnLeave,
} from '@/lib/franchisee-leave-types';
import { resolveFranchiseeIdentity } from '@/lib/franchisee-leave-links';

export const LEAVE_REGISTER_SENDER = 'MailPlus Customer Service <customerservice@mailplus.com.au>';
export const LEAVE_REGISTER_SENDER_EMAIL = 'customerservice@mailplus.com.au';

export const FRANCHISEE_LEAVE_NOTIFICATION_RECIPIENTS = [
  'operations@mailplus.com.au',
  'dispatcher@mailplus.com.au',
  'customerservice@mailplus.com.au',
].join(', ');

function escapeHtml(raw?: string | number | null): string {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendFranchiseeLeaveNotificationEmail(params: {
  entry: FranchiseeLeaveEntry;
  eventType: 'created' | 'updated' | 'cancelled';
  baseUrl?: string;
  franchiseeEmail?: string;
}): Promise<{ success: boolean; error?: string }> {
  const { entry, eventType, franchiseeEmail: paramFranchiseeEmail } = params;
  const baseUrl = (
    params.baseUrl ||
    process.env.NEXT_PUBLIC_APP_URL ||
    'https://prospect.mailplus.com.au'
  ).replace(/\/$/, '');

  const leaveRegisterUrl = `${baseUrl}/franchisee/leave-register`;
  const startFormatted = formatAusDateDisplay(entry.startDate);
  const endFormatted = formatAusDateDisplay(entry.endDate);

  const actionLabel =
    eventType === 'cancelled'
      ? 'Cancelled'
      : eventType === 'updated'
      ? 'Updated'
      : 'New Submission';

  const operatorsOnLeave = normalizeOperatorsOnLeave(
    entry.operatorsOnLeave,
    entry.coveringOperators,
    entry.franchiseeName,
    entry.hasOperatorCovering,
    entry.noCoveragePlan
  );

  const operatorsCount = operatorsOnLeave.length;
  const coveredCount = operatorsOnLeave.filter((op) => op.hasReliefDriver).length;
  const anyUncovered = operatorsOnLeave.some((op) => !op.hasReliefDriver);

  const attentionFlags: string[] = [];
  if (entry.isOnlyPublicHolidays && eventType !== 'cancelled') {
    attentionFlags.push(`PUBLIC HOLIDAYS ONLY (${entry.franchiseeState || 'AU'})`);
  }
  if (anyUncovered && eventType !== 'cancelled') {
    attentionFlags.push('UNCOVERED OPERATOR(S)');
  }
  if (!entry.hasOperatorCovering && eventType !== 'cancelled') {
    attentionFlags.push('NO OPERATOR COVER');
  }
  if (!entry.customersInformed && eventType !== 'cancelled') {
    attentionFlags.push('CUSTOMERS NOT YET INFORMED');
  }
  if (entry.needsHeadOfficeAssistance && eventType !== 'cancelled') {
    attentionFlags.push('HO ASSISTANCE REQUESTED');
  }

  const flagPrefix =
    attentionFlags.length > 0 ? `[${attentionFlags.join(' | ')}] ` : '';

  const operatorNamesSummary = operatorsOnLeave
    .map((o) => o.operatorName)
    .join(', ');

  const subject = `${flagPrefix}Franchisee Leave Register (${actionLabel}): ${
    entry.franchiseeName || entry.franchiseeId
  }${operatorNamesSummary ? ` [${operatorNamesSummary}]` : ''} (${startFormatted} - ${endFormatted})`;

  const operatorsRowsHtml =
    operatorsOnLeave.length > 0
      ? operatorsOnLeave
          .map(
            (op, idx) => `
              <tr>
                <td style="padding: 16px 18px; border-top: ${
                  idx > 0 ? '2px solid #edf2f7' : '1px solid #e2e8f0'
                }; background-color: #ffffff; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                  <table width="100%" border="0" cellpadding="0" cellspacing="0">
                    <!-- Operator on Leave Header -->
                    <tr>
                      <td style="padding-bottom: 10px;">
                        <table width="100%" border="0" cellpadding="0" cellspacing="0">
                          <tr>
                            <td width="32" valign="top" style="font-size: 13px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                              #${idx + 1}
                            </td>
                            <td valign="top" style="font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                              <p style="margin: 0 0 2px; font-size: 14px; font-weight: 700; color: #095c7b;">
                                <span style="font-size: 11px; font-weight: 700; color: #ffffff; background-color: #095c7b; padding: 2px 7px; border-radius: 4px; margin-right: 6px; text-transform: uppercase;">
                                  ${op.isOwner ? 'Franchisee Owner' : 'Operator on Leave'}
                                </span>
                                ${escapeHtml(op.operatorName)}
                                ${
                                  op.roleOrTitle
                                    ? `<span style="font-size: 12px; font-weight: 600; color: #4a5568; margin-left: 4px;">(${escapeHtml(
                                        op.roleOrTitle
                                      )})</span>`
                                    : ''
                                }
                              </p>
                              ${
                                op.operatorPhone || op.operatorEmail
                                  ? `<p style="margin: 0; font-size: 12px; color: #718096;">
                                      ${
                                        op.operatorPhone
                                          ? `<strong>Phone:</strong> ${escapeHtml(
                                              op.operatorPhone
                                            )} &nbsp;|&nbsp; `
                                          : ''
                                      }
                                      ${
                                        op.operatorEmail
                                          ? `<strong>Email:</strong> ${escapeHtml(
                                              op.operatorEmail
                                            )}`
                                          : ''
                                      }
                                    </p>`
                                  : ''
                              }
                            </td>
                          </tr>
                        </table>
                      </td>
                    </tr>

                    <!-- Relief Coverage Sub-Card -->
                    <tr>
                      <td style="padding-left: 32px;">
                        <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: ${
                          op.hasReliefDriver ? '#f0f7fa' : '#fffaf0'
                        }; border: 1px solid ${
              op.hasReliefDriver ? '#bee3f8' : '#feebc8'
            }; border-left: 4px solid ${
              op.hasReliefDriver ? '#095c7b' : '#dd6b20'
            }; border-radius: 6px;">
                          <tr>
                            <td style="padding: 12px 14px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                              <p style="margin: 0 0 4px; font-size: 11px; font-weight: 700; color: ${
                                op.hasReliefDriver ? '#095c7b' : '#c05621'
                              }; text-transform: uppercase; letter-spacing: 0.5px;">
                                ${
                                  op.hasReliefDriver
                                    ? '✓ Designated Relief Driver'
                                    : '⚠ No Relief Driver Covering'
                                }
                              </p>
                              ${
                                op.hasReliefDriver
                                  ? `
                              <p style="margin: 0 0 4px; font-size: 14px; font-weight: 700; color: #1a202c;">
                                ${escapeHtml(op.reliefDriverName || 'Relief Driver')}
                                <span style="font-size: 11px; font-weight: 600; color: #095c7b; background-color: #ffffff; border: 1px solid #bee3f8; padding: 2px 7px; border-radius: 4px; margin-left: 6px;">
                                  ${escapeHtml(op.shiftScope)}
                                </span>
                              </p>
                              <p style="margin: 0 0 2px; font-size: 12px; color: #4a5568;">
                                <strong>Contact Phone:</strong> ${escapeHtml(
                                  op.reliefDriverPhone || 'N/A'
                                )}
                                ${
                                  op.reliefDriverEmail
                                    ? ` &nbsp;|&nbsp; <strong>Email:</strong> ${escapeHtml(
                                        op.reliefDriverEmail
                                      )}`
                                    : ''
                                }
                              </p>
                              ${
                                op.coverageNotes
                                  ? `<p style="margin: 4px 0 0; font-size: 12px; color: #4a5568; font-style: italic;">
                                      <strong style="font-style: normal; color: #2d3748;">Handover Notes:</strong> ${escapeHtml(
                                        op.coverageNotes
                                      )}
                                    </p>`
                                  : ''
                              }
                              `
                                  : `
                              <p style="margin: 0; font-size: 12px; color: #744210; line-height: 1.4;">
                                <strong>Plan during leave:</strong> ${escapeHtml(
                                  op.noReliefPlan ||
                                    entry.noCoveragePlan ||
                                    'No relief driver assigned for this operator. Customer runs may be paused or merged.'
                                )}
                              </p>
                              `
                              }
                            </td>
                          </tr>
                        </table>
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>`
          )
          .join('')
      : `
        <tr>
          <td style="padding: 14px; border-top: 1px solid #fbd38d; background-color: #fffaf0; font-size: 13px; color: #9c4221; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
            <strong style="font-weight: 700;">No Operator / Relief Driver Assigned</strong><br />
            ${escapeHtml(
              entry.noCoveragePlan ||
                'No covering operator or relief driver was listed for this leave period.'
            )}
          </td>
        </tr>`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
  <style>
    @media only screen and (max-width: 620px) {
      .email-inner-table {
        width: 100% !important;
      }
      .email-body-cell {
        padding: 24px 18px !important;
      }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table class="email-inner-table" align="center" width="600" border="0" cellpadding="0" cellspacing="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          <!-- Brand Navy Banner -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td class="email-body-cell" style="padding: 35px 30px; color: #2d3748; font-size: 14px; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <h2 style="margin: 0 0 8px; font-size: 20px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Franchisee Leave Register — ${escapeHtml(actionLabel)}
              </h2>
              <p style="margin: 0 0 20px; font-size: 14px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Hi Operations, Dispatch &amp; Customer Service Teams,<br />
                A franchisee time-off entry has been <strong>${escapeHtml(
                  eventType
                )}</strong> in ProspectPlus for <strong>${escapeHtml(
    entry.franchiseeName || entry.franchiseeId
  )}</strong>.
              </p>

              <!-- 1. Leave Overview Table -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 20px;">
                <tr>
                  <td style="padding: 12px 16px; background-color: #095c7b; color: #ffffff; font-size: 13px; font-weight: 700; border-radius: 7px 7px 0 0; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    1. Franchisee &amp; Leave Dates
                  </td>
                </tr>
                <tr>
                  <td style="padding: 16px;">
                    <table width="100%" border="0" cellpadding="0" cellspacing="0">
                      <tr>
                        <td width="160" style="padding-bottom: 8px; font-size: 13px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Franchise Territory:</td>
                        <td style="padding-bottom: 8px; font-size: 13px; font-weight: 700; color: #1a202c; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${escapeHtml(
                          entry.franchiseeName
                        )} (ID: ${escapeHtml(entry.franchiseeId)})</td>
                      </tr>
                      <tr>
                        <td width="160" style="padding-bottom: 8px; font-size: 13px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Submitted By:</td>
                        <td style="padding-bottom: 8px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${escapeHtml(
                          entry.submittedByName
                        )} (${escapeHtml(entry.submittedByEmail || 'N/A')})</td>
                      </tr>
                      <tr>
                        <td width="160" style="padding-bottom: 8px; font-size: 13px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Start Date – End Date:</td>
                        <td style="padding-bottom: 8px; font-size: 14px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${escapeHtml(
                          startFormatted
                        )} &ndash; ${escapeHtml(endFormatted)}</td>
                      </tr>
                      <tr>
                        <td width="160" style="padding-bottom: 8px; font-size: 13px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Total Duration:</td>
                        <td style="padding-bottom: 8px; font-size: 13px; font-weight: 600; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${
                          entry.totalCalendarDays
                        } Calendar Day${
    entry.totalCalendarDays === 1 ? '' : 's'
  } (${entry.totalBusinessDays} Business Day${
    entry.totalBusinessDays === 1 ? '' : 's'
  })</td>
                      </tr>
                      <tr>
                        <td width="160" style="padding-bottom: 8px; font-size: 13px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Leave Category:</td>
                        <td style="padding-bottom: 8px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${escapeHtml(
                          entry.leaveType || 'Annual / Holiday Leave'
                        )}</td>
                      </tr>
                      <tr>
                        <td width="160" style="padding-bottom: 8px; font-size: 13px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Operators on Leave:</td>
                        <td style="padding-bottom: 8px; font-size: 13px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${escapeHtml(
                          operatorNamesSummary || 'Not specified'
                        )} (${operatorsCount} Person${operatorsCount === 1 ? '' : 's'})</td>
                      </tr>
                      <tr>
                        <td width="160" style="${entry.isOnlyPublicHolidays ? 'padding-bottom: 8px;' : ''} font-size: 13px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Emergency Mobile:</td>
                        <td style="${entry.isOnlyPublicHolidays ? 'padding-bottom: 8px;' : ''} font-size: 13px; font-weight: 600; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${escapeHtml(
                          entry.emergencyContactPhone || 'Not provided'
                        )}</td>
                      </tr>
                      ${
                        entry.isOnlyPublicHolidays
                          ? `
                      <tr>
                        <td width="160" style="padding-bottom: 8px; font-size: 13px; color: #b7791f; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Public Holiday Period:</td>
                        <td style="padding-bottom: 8px; font-size: 13px; font-weight: 700; color: #b7791f; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                          All dates fall on official public holidays in ${escapeHtml(entry.franchiseeState || 'AU')}: ${escapeHtml(entry.detectedPublicHolidays?.join(', ') || 'Gazetted Holidays')}
                        </td>
                      </tr>
                      <tr>
                        <td width="160" style="font-size: 13px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Additional Leave:</td>
                        <td style="font-size: 13px; font-weight: 700; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                          ${escapeHtml(entry.publicHolidayWarningAnswer || (entry.isTakingAdditionalLeave ? 'Yes' : 'No'))}${
                              entry.additionalLeaveNotes ? ` &ndash; <em>${escapeHtml(entry.additionalLeaveNotes)}</em>` : ''
                            }
                        </td>
                      </tr>`
                          : ''
                      }
                    </table>
                  </td>
                </tr>
              </table>

              <!-- 2. Operators on Leave & Relief Coverage Table -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 20px;">
                <tr>
                  <td style="padding: 12px 16px; background-color: ${
                    anyUncovered ? '#c05621' : '#095c7b'
                  }; color: #ffffff; font-size: 13px; font-weight: 700; border-radius: 7px 7px 0 0; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    2. Operators on Leave &amp; Relief Coverage: ${operatorsCount} Operator${
                      operatorsCount === 1 ? '' : 's'
                    } (${coveredCount} with Relief Driver${coveredCount === 1 ? '' : 's'}${
                      anyUncovered ? `, ${operatorsCount - coveredCount} Uncovered` : ''
                    })
                  </td>
                </tr>
                ${operatorsRowsHtml}
              </table>

              <!-- 3. Customer Notification Status Table -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 20px;">
                <tr>
                  <td style="padding: 12px 16px; background-color: ${
                    entry.customersInformed ? '#095c7b' : '#c05621'
                  }; color: #ffffff; font-size: 13px; font-weight: 700; border-radius: 7px 7px 0 0; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    3. Do Customers Know About This Time Off? ${
                      entry.customersInformed ? 'YES — INFORMED' : 'NO — NOT YET INFORMED'
                    }
                  </td>
                </tr>
                <tr>
                  <td style="padding: 16px;">
                    <table width="100%" border="0" cellpadding="0" cellspacing="0">
                      ${
                        entry.customersInformed
                          ? `
                      <tr>
                        <td width="160" style="padding-bottom: 8px; font-size: 13px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Notification Method:</td>
                        <td style="padding-bottom: 8px; font-size: 13px; font-weight: 600; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${escapeHtml(
                          entry.customerNotificationMethod || 'Informed'
                        )}</td>
                      </tr>`
                          : `
                      <tr>
                        <td width="160" style="padding-bottom: 8px; font-size: 13px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Planned Notice Date:</td>
                        <td style="padding-bottom: 8px; font-size: 13px; font-weight: 600; color: #9c4221; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${escapeHtml(
                          entry.plannedNotificationDate
                            ? formatAusDateDisplay(entry.plannedNotificationDate)
                            : 'Not specified'
                        )}</td>
                      </tr>
                      <tr>
                        <td width="160" style="padding-bottom: 8px; font-size: 13px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">HO Assistance Needed:</td>
                        <td style="padding-bottom: 8px; font-size: 13px; font-weight: 700; color: ${
                          entry.needsHeadOfficeAssistance ? '#c53030' : '#2d3748'
                        }; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${
                              entry.needsHeadOfficeAssistance
                                ? 'YES — Franchisee requested Head Office / Customer Service help notifying customers'
                                : 'No'
                            }</td>
                      </tr>`
                      }
                      <tr>
                        <td width="160" valign="top" style="font-size: 13px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Customer Notes:</td>
                        <td valign="top" style="font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${escapeHtml(
                          entry.customerNotificationNotes || 'None provided'
                        )}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              ${
                entry.handoverNotes
                  ? `
              <!-- 4. Handover Notes -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 14px 16px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
                    <strong style="color: #095c7b; display: block; margin-bottom: 4px;">General Handover &amp; Access Notes:</strong>
                    ${escapeHtml(entry.handoverNotes)}
                  </td>
                </tr>
              </table>`
                  : ''
              }

              <!-- CTA Button -->
              <table border="0" cellpadding="0" cellspacing="0" style="margin: 24px 0 18px;">
                <tr>
                  <td align="center" style="border-radius: 6px; background-color: #095c7b;">
                    <a href="${leaveRegisterUrl}" target="_blank" style="font-size: 14px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #ffffff; text-decoration: none; border-radius: 6px; padding: 12px 24px; display: inline-block; font-weight: 600;">
                      Open Franchisee Leave Register
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin: 20px 0 4px; font-size: 14px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Kind regards,</p>
              <p style="margin: 0; font-size: 14px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;"><strong style="font-weight: 700;">ProspectPlus Operations System</strong></p>
            </td>
          </tr>

          <!-- Standardized Brand & Legal Footer -->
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
                <a href="{{unsubscribe_link}}" style="color: #095c7b; text-decoration: underline;">Unsubscribe here</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  // Resolve franchisee email address to CC
  const ccEmails = new Set<string>();
  if (paramFranchiseeEmail) ccEmails.add(paramFranchiseeEmail.trim().toLowerCase());
  if (entry.franchiseeId) {
    try {
      const identity = await resolveFranchiseeIdentity({ franchiseeId: entry.franchiseeId });
      if (identity?.email) {
        ccEmails.add(identity.email.trim().toLowerCase());
      }
    } catch (err) {
      console.warn('[sendFranchiseeLeaveNotificationEmail] Could not resolve franchisee email for CC:', err);
    }
  }
  if (entry.submittedByEmail) {
    ccEmails.add(entry.submittedByEmail.trim().toLowerCase());
  }

  const notifRecipientsLower = FRANCHISEE_LEAVE_NOTIFICATION_RECIPIENTS.toLowerCase();
  const validCcs = Array.from(ccEmails).filter((e) => e && !notifRecipientsLower.includes(e));
  const franchiseeCc = validCcs.join(', ');

  return sendPhysicalEmail({
    to: FRANCHISEE_LEAVE_NOTIFICATION_RECIPIENTS,
    customFrom: LEAVE_REGISTER_SENDER,
    cc: franchiseeCc || undefined,
    subject,
    html,
    trackingCategory: 'system',
    skipTracking: true,
  });
}

export async function sendFranchiseeLeaveInviteEmail(params: {
  recipientEmail: string;
  contactName: string;
  franchiseeName: string;
  uniqueLeaveLink: string;
  uniqueNoLeaveLink?: string;
  periodKey?: string;
  periodName?: string;
  franchiseeEmail?: string;
}): Promise<{ success: boolean; error?: string }> {
  const {
    recipientEmail,
    contactName,
    franchiseeName,
    uniqueLeaveLink,
    periodKey,
    periodName,
  } = params;
  let uniqueNoLeaveLink =
    params.uniqueNoLeaveLink ||
    `${uniqueLeaveLink}${uniqueLeaveLink.includes('?') ? '&' : '?'}action=no_leave`;
  if (periodKey && !uniqueNoLeaveLink.includes('period=')) {
    uniqueNoLeaveLink += `&period=${encodeURIComponent(periodKey)}`;
  }
  const periodLabel = periodName ? ` (${periodName})` : '';
  const subject = `Action Required: Register Your Planned Leave & Relief Driver Coverage${periodLabel} — ${franchiseeName} | MailPlus`;

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
  <style>
    @media only screen and (max-width: 620px) {
      .email-container { width: 100% !important; border-radius: 0 !important; }
      .content-pad { padding: 24px 16px !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table class="email-container" align="center" width="600" border="0" cellpadding="0" cellspacing="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          <!-- Brand Banner -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td class="content-pad" style="padding: 36px 32px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6; font-size: 14px;">
              ${
                periodName
                  ? `<div style="margin: 0 0 12px; display: inline-block; background-color: #e0f2fe; color: #0369a1; font-weight: 700; font-size: 12px; padding: 4px 10px; border-radius: 4px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                      Operational Focus Period: ${escapeHtml(periodName)}
                    </div>`
                  : ''
              }
              <h2 style="margin: 0 0 14px; font-size: 20px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Register Your Planned Time Off &amp; Territory Coverage
              </h2>

              <p style="margin: 0 0 14px; font-size: 15px; color: #1e293b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Hello <strong>${escapeHtml(contactName || 'Franchise Partner')}</strong>,
              </p>

              <p style="margin: 0 0 14px; font-size: 14px; color: #475569; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                To ensure uninterrupted pickup and delivery operations across <strong>${escapeHtml(
                  franchiseeName || 'your franchise'
                )}</strong>${
    periodName ? ` during the <strong>${escapeHtml(periodName)}</strong>` : ''
  }, please let Head Office know if you have any upcoming holidays or planned time off in the <strong>MailPlus Franchisee Leave Register</strong>.
              </p>

              <p style="margin: 0 0 20px; font-size: 14px; color: #475569; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                Please select your response below to either submit your planned dates and relief driver details, or confirm that you are <strong>not going on leave</strong> and will be operating as normal:
              </p>

              <!-- Action Buttons Table: Yes & No -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin: 26px 0 22px;">
                <tr>
                  <td align="center" style="padding-bottom: 12px;">
                    <a href="${uniqueLeaveLink}" target="_blank" style="display: inline-block; background-color: #095c7b; color: #ffffff; text-decoration: none; font-size: 14px; font-weight: 700; padding: 13px 28px; border-radius: 6px; box-shadow: 0 4px 6px -1px rgba(9, 92, 123, 0.25); font-family: 'Inter', system-ui, -apple-system, sans-serif; min-width: 260px; text-align: center;">
                      &#10003; Yes &mdash; Register Planned Time Off
                    </a>
                  </td>
                </tr>
                <tr>
                  <td align="center">
                    <a href="${uniqueNoLeaveLink}" target="_blank" style="display: inline-block; background-color: #ffffff; color: #334155; text-decoration: none; font-size: 14px; font-weight: 600; padding: 12px 28px; border-radius: 6px; border: 2px solid #cbd5e1; font-family: 'Inter', system-ui, -apple-system, sans-serif; min-width: 260px; text-align: center;">
                      &#10005; No &mdash; I Am Not Taking Leave
                    </a>
                  </td>
                </tr>
              </table>

              <!-- Structured Bullet Table -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin: 20px 0 24px; background-color: #f8fafc; border-radius: 8px; padding: 16px; border: 1px solid #e2e8f0;">
                <tr>
                  <td width="32" valign="top" style="font-size: 14px; line-height: 1.5; color: #095c7b; font-weight: bold; font-family: 'Inter', system-ui, -apple-system, sans-serif;">&#9656;</td>
                  <td style="font-size: 13px; color: #4a5568; line-height: 1.5; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    <strong>If taking leave:</strong> Click &ldquo;Yes&rdquo; to provide your Start &amp; End Dates, covering driver details, and whether your customers have been informed.
                  </td>
                </tr>
                <tr>
                  <td width="32" valign="top" style="font-size: 14px; line-height: 1.5; color: #095c7b; font-weight: bold; padding-top: 8px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">&#9656;</td>
                  <td style="font-size: 13px; color: #4a5568; line-height: 1.5; padding-top: 8px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    <strong>If working as normal:</strong> Click &ldquo;No&rdquo; to instantly record that you are not going on leave for this operational period so Operations and Dispatch know your territory is fully covered.
                  </td>
                </tr>
                <tr>
                  <td width="32" valign="top" style="font-size: 14px; line-height: 1.5; color: #095c7b; font-weight: bold; padding-top: 8px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">&#9656;</td>
                  <td style="font-size: 13px; color: #4a5568; line-height: 1.5; padding-top: 8px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    Your link is uniquely personalized to <strong>${escapeHtml(franchiseeName || 'your franchise')}</strong>.
                  </td>
                </tr>
              </table>

              <p style="margin: 20px 0 4px; font-size: 14px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Kind regards,</p>
              <p style="margin: 0; font-size: 14px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;"><strong style="font-weight: 700;">MailPlus Operations &amp; Customer Service</strong></p>
            </td>
          </tr>

          <!-- Standardized Brand & Legal Footer -->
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
                <a href="{{unsubscribe_link}}" style="color: #095c7b; text-decoration: underline;">Unsubscribe here</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const cleanRecipient = (recipientEmail || '').trim().toLowerCase();
  let franchiseeCc = (params.franchiseeEmail || '').trim().toLowerCase();
  if (!franchiseeCc) {
    try {
      const identity = await resolveFranchiseeIdentity({ email: cleanRecipient });
      if (identity?.email && identity.email.toLowerCase() !== cleanRecipient) {
        franchiseeCc = identity.email.toLowerCase();
      }
    } catch (err) {
      console.warn('[sendFranchiseeLeaveInviteEmail] Could not resolve franchisee email for CC:', err);
    }
  }

  return sendPhysicalEmail({
    to: recipientEmail,
    customFrom: LEAVE_REGISTER_SENDER,
    cc: (franchiseeCc && franchiseeCc !== cleanRecipient) ? franchiseeCc : undefined,
    subject,
    html,
    trackingCategory: 'system',
    skipTracking: true,
  });
}

export async function sendFranchiseeNoLeaveNotificationEmail(params: {
  franchiseeId: string;
  franchiseeName: string;
  confirmedByName: string;
  confirmedByEmail: string;
  confirmedAt: string;
  periodName?: string;
  validUntil?: string;
  notes?: string;
  baseUrl?: string;
  franchiseeEmail?: string;
}): Promise<{ success: boolean; error?: string }> {
  const {
    franchiseeId,
    franchiseeName,
    confirmedByName,
    confirmedByEmail,
    confirmedAt,
    periodName,
    validUntil,
    notes,
    franchiseeEmail,
  } = params;
  const baseUrl = (
    params.baseUrl ||
    process.env.NEXT_PUBLIC_APP_URL ||
    'https://prospect.mailplus.com.au'
  ).replace(/\/$/, '');

  const leaveRegisterUrl = `${baseUrl}/franchisee/leave-register`;
  const subject = `[NOT TAKING LEAVE] Franchisee Leave Register: ${franchiseeName} (${franchiseeId})`;

  const formattedDate = new Date(confirmedAt).toLocaleString('en-AU', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Australia/Sydney',
  });

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
  <style>
    @media only screen and (max-width: 620px) {
      .email-inner-table { width: 100% !important; }
      .email-body-cell { padding: 24px 18px !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table class="email-inner-table" align="center" width="600" border="0" cellpadding="0" cellspacing="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          <!-- Brand Navy Banner -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td class="email-body-cell" style="padding: 35px 30px; color: #2d3748; font-size: 14px; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <h2 style="margin: 0 0 8px; font-size: 20px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Franchisee Confirmed: Not Taking Leave (Working as Normal)
              </h2>
              <p style="margin: 0 0 20px; font-size: 14px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Hi Operations, Dispatch &amp; Customer Service Teams,<br />
                The franchisee partner for <strong>${escapeHtml(
                  franchiseeName
                )}</strong> has responded to the Leave Register notification and confirmed they are <strong>not going on leave</strong>.
              </p>

              <!-- Overview Table -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 20px;">
                <tr>
                  <td style="padding: 12px 16px; background-color: #2e7d32; color: #ffffff; font-size: 13px; font-weight: 700; border-radius: 7px 7px 0 0; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    &#10003; Working As Normal Status
                  </td>
                </tr>
                <tr>
                  <td style="padding: 16px;">
                    <table width="100%" border="0" cellpadding="0" cellspacing="0">
                      <tr>
                        <td width="160" style="padding-bottom: 8px; font-size: 13px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Franchise Territory:</td>
                        <td style="padding-bottom: 8px; font-size: 13px; font-weight: 700; color: #1a202c; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${escapeHtml(
                          franchiseeName
                        )} (ID: ${escapeHtml(franchiseeId)})</td>
                      </tr>
                      ${
                        periodName
                          ? `<tr>
                        <td width="160" style="padding-bottom: 8px; font-size: 13px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Operational Period:</td>
                        <td style="padding-bottom: 8px; font-size: 13px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${escapeHtml(
                          periodName
                        )}</td>
                      </tr>`
                          : ''
                      }
                      ${
                        validUntil
                          ? `<tr>
                        <td width="160" style="padding-bottom: 8px; font-size: 13px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Valid Until (Auto-Expiry):</td>
                        <td style="padding-bottom: 8px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${escapeHtml(
                          new Date(validUntil).toLocaleDateString('en-AU', {
                            dateStyle: 'medium',
                            timeZone: 'Australia/Sydney',
                          })
                        )}</td>
                      </tr>`
                          : ''
                      }
                      <tr>
                        <td width="160" style="padding-bottom: 8px; font-size: 13px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Confirmed By:</td>
                        <td style="padding-bottom: 8px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${escapeHtml(
                          confirmedByName
                        )} (${escapeHtml(confirmedByEmail || 'N/A')})</td>
                      </tr>
                      <tr>
                        <td width="160" style="padding-bottom: 8px; font-size: 13px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Confirmation Time:</td>
                        <td style="padding-bottom: 8px; font-size: 13px; font-weight: 600; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${escapeHtml(
                          formattedDate
                        )} (Sydney Time)</td>
                      </tr>
                      <tr>
                        <td width="160" style="font-size: 13px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Operational Notes:</td>
                        <td style="font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${escapeHtml(
                          notes || 'Operating regular schedules; no relief coverage required.'
                        )}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- CTA Button -->
              <table border="0" cellpadding="0" cellspacing="0" style="margin: 24px 0 18px;">
                <tr>
                  <td align="center" style="border-radius: 6px; background-color: #095c7b;">
                    <a href="${leaveRegisterUrl}" target="_blank" style="font-size: 14px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #ffffff; text-decoration: none; border-radius: 6px; padding: 12px 24px; display: inline-block; font-weight: 600;">
                      Open Franchisee Leave Register
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin: 20px 0 4px; font-size: 14px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Kind regards,</p>
              <p style="margin: 0; font-size: 14px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;"><strong style="font-weight: 700;">ProspectPlus Operations System</strong></p>
            </td>
          </tr>

          <!-- Standardized Brand & Legal Footer -->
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
                <a href="{{unsubscribe_link}}" style="color: #095c7b; text-decoration: underline;">Unsubscribe here</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  // Resolve franchisee email address to CC
  const ccEmails = new Set<string>();
  if (franchiseeEmail) ccEmails.add(franchiseeEmail.trim().toLowerCase());
  if (franchiseeId) {
    try {
      const identity = await resolveFranchiseeIdentity({ franchiseeId });
      if (identity?.email) {
        ccEmails.add(identity.email.trim().toLowerCase());
      }
    } catch (err) {
      console.warn('[sendFranchiseeNoLeaveNotificationEmail] Could not resolve franchisee email for CC:', err);
    }
  }
  if (confirmedByEmail) {
    ccEmails.add(confirmedByEmail.trim().toLowerCase());
  }

  const notifRecipientsLower = FRANCHISEE_LEAVE_NOTIFICATION_RECIPIENTS.toLowerCase();
  const validCcs = Array.from(ccEmails).filter((e) => e && !notifRecipientsLower.includes(e));
  const franchiseeCc = validCcs.join(', ');

  return sendPhysicalEmail({
    to: FRANCHISEE_LEAVE_NOTIFICATION_RECIPIENTS,
    customFrom: LEAVE_REGISTER_SENDER,
    cc: franchiseeCc || undefined,
    subject,
    html,
    trackingCategory: 'system',
    skipTracking: true,
  });
}
