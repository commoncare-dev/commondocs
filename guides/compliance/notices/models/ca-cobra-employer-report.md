---
id: ca-cobra-employer-report
title: California Cal-COBRA employer report to health plan
kind: carrier-notice-template
status: template
version: "1.0"
source_document: https://www.dmhc.ca.gov/Portals/0/Docs/OLS/2026%20Knox-Keene%20Act%20and%20Title%2028%20Book/CA%20Knox-Keene%20Act%202026%20Edition%20_508.pdf
---

# Cal-COBRA qualifying event report

**To** · ${carrier.name}  
**From** · ${plan.sponsorName}  
**Date** · ${notice.date}  
**Group contract** · ${carrier.groupContractId}

The employer reports the qualifying event below under the group contract. Please confirm receipt and coordinate the applicable continuation election materials.

| | |
| --- | --- |
| Employee | ${recipient.name} |
| Carrier member ID | ${recipient.memberId} |
| Qualifying event | ${event.lossReason} |
| Qualifying event date | ${event.qualifyingEventOn} |
| Coverage loss date | ${event.coverageLossOn} |

Contact ${plan.contact.name} at ${plan.contact.phone} for the affected beneficiaries and any additional information required by the health plan.
