/**
 * Stage an application goes back to when it is sent back to the previous page, from any stage.
 * Shared by the server (which makes the change) and the pages (which show the action).
 * Allotted: the allotment order is cancelled, the quarter becomes vacant again, and the application returns to the waiting list.
 */
export const SEND_BACK_TO: Record<string, { to: string; page: string }> = {
  Scrutiny: { to: 'Pending', page: 'Applicant Register' },
  Eligible: { to: 'Scrutiny', page: 'Application Scrutiny' },
  Recommended: { to: 'Eligible', page: 'Waiting List' },
  Rejected: { to: 'Scrutiny', page: 'Application Scrutiny' },
  Allotted: { to: 'Eligible', page: 'Waiting List' },
};
