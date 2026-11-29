---
id: ny-employment-termination
title: New York Notice of Employment Termination
kind: participant-notice-template
status: template
version: "1.0"
source_document: https://dol.ny.gov/letter-termination-ls46
---

# Notice of employment termination

**Date** · ${notice.date|dateLong}  
**To** · ${recipient.name}  
**Employer** · ${plan.sponsorName}

Your employment terminated effective **${event.date|dateLong}**.

The following benefits are cancelled in connection with your termination. If no benefits are listed, no benefits are being cancelled in connection with this separation.

${#each event.benefitCancellations as benefit}
- ${benefit.name} ends on ${benefit.endsOn|dateLong}.
${/each}
