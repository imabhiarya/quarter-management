/** Default wording of the messages sent to applicants (editable in Settings). Placeholders in {braces}. */
export const DEFAULT_ALLOTTED_TEMPLATE = `Dear {rank} {name},

Your application {applicationNo} dated {applicationDate} for Government Married Accommodation has been considered and quarter {quarterNo} ({category}{location}) has been allotted to you vide Allotment Order {orderNo} dated {allotmentDate}.

Please take over the accommodation from the BSO office within {takeoverDays} days of receipt of the allotment letter.

{office}
{organisation}`;

export const DEFAULT_REJECTED_TEMPLATE = `Dear {rank} {name},

Your application {applicationNo} dated {applicationDate} for Government Married Accommodation has been examined and could not be accepted.

Reason: {reason}
{rule}

You may contact the BSO (Accommodation) office for any clarification.

{office}
{organisation}`;

export const DEFAULT_RECEIVED_TEMPLATE = `Dear {rank} {name},

Ref: Your application {indRef} for Government Married Accommodation.

Your application has been received and registered in this office vide Application No. {applicationNo} dated {applicationDate}. It has been taken up for consideration and is awaiting the Board Proceedings of the Accommodation Allotment Committee. You will be informed of the decision shortly.

Please quote Application No. {applicationNo} in all correspondence.

{office}
{organisation}`;

export const DEFAULT_ACCEPTED_TEMPLATE = `Dear {rank} {name},

Ref: Your application {indRef} – our Application No. {applicationNo} dated {applicationDate}.

Your application has been examined and accepted. You have been placed on the waiting list for {category} accommodation. Allotment will be made in turn as per seniority, on recommendation of the Board, as and when a quarter falls vacant. You will be informed accordingly.

{office}
{organisation}`;

export const DEFAULT_TAKEOVER_TEMPLATE = `Dear {rank} {name},

Ref: Allotment Order {orderNo} dated {allotmentDate} – quarter {quarterNo} ({category}{location}).

It is observed that you have not yet taken over the above accommodation from the BSO office. You are requested to take it over by {takeoverBy}, failing which the allotment shall be cancelled under Rule 7 (1) of SRO 308 and you will not be eligible for another allotment for one year.

If you are unable to take over for genuine reasons, you may apply for deferment before the due date.

{office}
{organisation}`;

export const DEFAULT_CANCELLED_TEMPLATE = `Dear {rank} {name},

Ref: Allotment Order {orderNo} dated {allotmentDate} – quarter {quarterNo}.

The above allotment has been cancelled.
Reason: {cancelReason}

{office}
{organisation}`;

export const DEFAULT_WAITING_TEMPLATE = `Dear {rank} {name},

Ref: Your application {indRef} – our Application No. {applicationNo} dated {applicationDate}.

The Accommodation Allotment Committee (Board) for {month} has considered the waiting list. As no {category} quarter was vacant for allotment this month, an allotment could not be made to you.

You continue on the waiting list with your seniority intact (waiting for {waitingDays} days) and will be considered in the next Board as soon as a quarter falls vacant.

{office}
{organisation}`;
