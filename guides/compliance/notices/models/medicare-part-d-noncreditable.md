---
id: medicare-part-d-noncreditable
title: Medicare Part D Non-Creditable Coverage Disclosure Notice
kind: participant-notice-template
status: template
version: "1.0"
source_document: https://www.cms.gov/medicare/prescription-drug-coverage/creditablecoverage/downloads/modelnoncreditablecoveragedisclosurenotice051711.pdf
---

# Important Notice from ${plan.sponsorName} About Your Prescription Drug Coverage and Medicare

Please read this notice carefully and keep it where you can find it. This notice has information about your employer prescription drug coverage with ${plan.sponsorName} and about your options under Medicare’s prescription drug coverage.

1. You can get Medicare prescription drug coverage if you join a Medicare Prescription Drug Plan or a Medicare Advantage Plan that offers prescription drug coverage. All Medicare drug plans provide at least a standard level of coverage set by Medicare. Some may also offer more coverage for a higher monthly premium.
2. For the employer coverage applicable on **${notice.coverageOn|dateLong}**, ${plan.sponsorName} has determined that the prescription drug coverage offered by ${drugOption.name} is, on average for all plan participants, expected to pay less than standard Medicare prescription drug coverage pays and is therefore considered **non-creditable coverage**. You may receive more help with drug costs through a Medicare drug plan and may pay a higher premium if you delay joining.
3. Compare your current coverage, including covered drugs and their costs, with Medicare drug plans in your area. Your decision about when to join may affect how much you pay for Medicare drug coverage.

## When can you join a Medicare drug plan?

You can join when you first become eligible for Medicare and each year from October 15 through December 7. If you drop this employer group coverage, a two-month Special Enrollment Period may be available. A late enrollment penalty may still apply.

${#if notice.previousCoverageCreditable}
Your creditable prescription drug coverage under ${drugOption.name} changes on ${notice.coverageOn|dateLong}. If you qualify for the Special Enrollment Period, you have two full months after the month you lose creditable coverage or are notified of the loss, whichever is later.
${/if}

## When might you pay a higher premium to join a Medicare drug plan?

If you go 63 continuous days or longer without creditable prescription drug coverage after your initial Medicare Part D enrollment period ends, you may pay a late enrollment penalty when you join. Your monthly premium may go up by at least 1% of the Medicare base beneficiary premium for every month you went without coverage. You may have to pay this penalty for as long as you have Medicare prescription drug coverage. Depending on your circumstances, you may have to wait until the next annual enrollment period to join.

## What happens to your current coverage if you join a Medicare drug plan?

${drugOption.enrollmentImpact}

${drugOption.reinstatement}

## Where can you get more information?

For information about this notice or about your current prescription drug coverage, contact the person or office below. You’ll get this notice each year, before the next period you can join a Medicare drug plan, and when the creditable status of this coverage changes. You can also request a copy at any time.

For information about Medicare drug coverage, see the *Medicare & You* handbook, visit <https://www.medicare.gov/>, call your State Health Insurance Assistance Program, or call 1-800-MEDICARE (1-800-633-4227). TTY users can call 1-877-486-2048.

If you have limited income and resources, Extra Help with Medicare drug costs may be available. Visit <https://www.ssa.gov/> or call 1-800-772-1213 (TTY 1-800-325-0778).

**Date** · ${notice.date|dateLong}  
**Sponsor** · ${plan.sponsorName}  
**Contact** · ${plan.contact.name}  
**Mailing address** · ${plan.contact.address}  
**Phone** · ${plan.contact.phone}
