# Legal RAG Evaluation Results

Generated: 2026-07-12T23:56:56.300Z · Model: claude-sonnet-4-6 · Corpus: data/legal-corpus/corpus.json

Retrieval architecture: Postgres full-text search (weighted tsvector + websearch_to_tsquery + synonym expansion) over the `legal_chunks` table. No embedding API — zero paid dependencies beyond the existing Supabase/Anthropic stack.

## Summary

- **Retrieval hit rate: 14/14** (expected authority appeared in retrieved citations)
- **Average retrieval latency: 127ms** (two-pass keyword + synonym-expanded query, measured from this machine)

| Case | Hit | Latency | Top citations retrieved |
|---|---|---|---|
| deposit-carpet-cleaning | ✅ | 249ms | UIUC OCCL: Security Deposits<br>765 ILCS 710/1.2<br>Urbana Code sec. 12.5-19<br>UIUC OCCL: Repair and Deduct |
| deposit-return-deadline | ✅ | 85ms | UIUC OCCL: Security Deposits<br>765 ILCS 710/1.2<br>Urbana Code sec. 12.5-19<br>UIUC OCCL: Repair and Deduct |
| deposit-interest | ✅ | 100ms | UIUC OCCL: Security Deposits<br>765 ILCS 710/1.2<br>Urbana Code sec. 12.5-19<br>UIUC OCCL: Repair and Deduct |
| entry-no-notice | ✅ | 94ms | UIUC OCCL: Privacy and Access<br>Urbana Code sec. 12.5-16<br>UIUC OCCL: Forcible Entry Prohibited<br>Urbana Code sec. 12.5-15 |
| re-rental-fee | ✅ | 83ms | UIUC OCCL: Subleasing<br>Urbana Code sec. 12.5-22<br>Urbana Code sec. 12.5-10<br>UIUC OCCL: Prohibited Lease Clauses |
| mold | ✅ | 155ms | UIUC OCCL: Repair and Deduct<br>UIUC OCCL: Repair & Maintenance Issues<br>765 ILCS 742/5<br>UIUC OCCL: Landlords must provide habitable living conditions. |
| repair-and-deduct | ✅ | 94ms | UIUC OCCL: Repair and Deduct<br>UIUC OCCL: Repair & Maintenance Issues<br>765 ILCS 742/5<br>UIUC OCCL: Landlords must provide habitable living conditions. |
| retaliation | ✅ | 143ms | Champaign Code sec. 17-101<br>UIUC OCCL: Retaliation<br>Urbana Code sec. 12.5-11<br>Urbana Code sec. 12.5-32 |
| late-fees | ✅ | 85ms | UIUC OCCL: Prohibited Lease Clauses<br>Urbana Code sec. 12.5-34<br>765 ILCS 705/3.5<br>Urbana Code sec. 12.5-10 |
| auto-renewal | ✅ | 107ms | Urbana Code sec. 12.5-11<br>Urbana Code sec. 12.5-32<br>Champaign Code sec. 22-304.9<br>UIUC OCCL: Rental Agreements |
| prohibited-clauses | ✅ | 105ms | UIUC OCCL: Prohibited Lease Clauses<br>Urbana Code sec. 12.5-34<br>765 ILCS 705/3.5<br>Urbana Code sec. 12.5-10 |
| lockout | ✅ | 154ms | UIUC OCCL: Unlawful Eviction<br>UIUC OCCL: Illegal Eviction<br>UIUC OCCL: Retaliatory Eviction<br>Urbana Code sec. 12.5-25 |
| sublease | ✅ | 175ms | UIUC OCCL: Subleasing<br>UIUC OCCL: Prohibited Lease Clauses<br>Urbana Code sec. 12.5-10<br>UIUC OCCL: Finding a Subtenant |
| roommate-liability | ✅ | 150ms | 765 ILCS 705/1<br>765 ILCS 742/15<br>Urbana Code sec. 12.5-10<br>UIUC OCCL: Prohibited Lease Clauses |

## Grounded vs. ungrounded answers

"Grounded" uses the retrieved authority exactly like the live dispute-assistant route; "ungrounded" mirrors the app's pre-RAG behavior (persona prompt only, statutes from model memory). Note how ungrounded answers cite plausible-sounding but unverifiable — and sometimes repealed or misattributed — authority (e.g. the Retaliatory Eviction Act, repealed by P.A. 103-831 in 2025).

### deposit-carpet-cleaning

**Q:** My landlord in Urbana wants to deduct $200 from my security deposit for carpet cleaning even though I left the apartment clean. Can they do that?

**Retrieved (249ms):** UIUC OCCL: Security Deposits; 765 ILCS 710/1.2; Urbana Code sec. 12.5-19; UIUC OCCL: Repair and Deduct; Urbana Code sec. 12.5-20

**Grounded answer (with RAG):**

> Great news — Urbana's law is on your side here.
> 
> **Two protections apply:**
> 
> 1. **No deduction for normal wear and tear.** Routine carpet cleaning after normal use is generally considered normal wear and tear, which landlords cannot charge you for. [UIUC OCCL: Security Deposits]
> 
> 2. **Painting and carpet cleaning are explicitly protected.** Under **Urbana Code sec. 12.5-20(D)**, "costs of decorating, including painting and carpet cleaning, may not be deducted from the deposit." This is a strong, clear rule.
> 
> **What to do:**
> - Send your landlord a written letter (keep a copy!) disputing the deduction and citing Urbana Code sec. 12.5-20.
> - If they still withhold it, under **Urbana Code sec. 12.5-20(b)**, a landlord who acts in bad faith can be sued for **twice the deposit amount plus attorney's fees.**
> 
> Document everything — photos, move-in/move-out condition reports. Consider contacting UIUC's Off-Campus Community Living (OCCL) office for free guidance.

**Ungrounded answer (pre-RAG behavior):**

> **Probably not — push back on this!**
> 
> Under the **Illinois Security Deposit Return Act (765 ILCS 710)**, landlords can only deduct for damages **beyond normal wear and tear**. Carpet cleaning after normal use is typically considered normal wear and tear.
> 
> **Urbana's tenant protections are even stronger** — the **Urbana Tenant's Rights Ordinance** requires landlords to provide:
> - An **itemized statement** of deductions within **30 days** of move-out
> - **Receipts or invoices** supporting any deductions
> 
> **What to do:**
> 1. Send a written demand letter requesting documentation
> 2. Document your move-out condition (photos, videos)
> 3. Check if they met the 30-day deadline — if missed, you may be entitled to the **full deposit back**
> 
> If they don't comply, you can sue in small claims court for **twice the wrongfully withheld amount** plus attorney's fees under Illinois law.
> 
> Contact the **Tenant Union at UIUC** (tenantunion.illinois.edu) for free help!

### deposit-return-deadline

**Q:** I moved out five weeks ago and still haven't gotten my security deposit back or any explanation. What are the deadlines in Illinois?

**Retrieved (85ms):** UIUC OCCL: Security Deposits; 765 ILCS 710/1.2; Urbana Code sec. 12.5-19; UIUC OCCL: Repair and Deduct; Urbana Code sec. 12.5-20

**Grounded answer (with RAG):**

> Great news — your landlord may already be in violation. Here's what the law requires:
> 
> **If you're in Urbana:**
> Under **Urbana Code sec. 12.5-20**, your landlord had **30 days** after you vacated to send an itemized damage statement with receipts. Since that deadline passed, they must now **return your full deposit within 45 days** of move-out. You're at 35 days — the clock is running.
> 
> If they miss the 45-day deadline without returning it, **Urbana Code sec. 12.5-20(b)** allows you to sue for **twice the deposit amount plus attorney's fees**.
> 
> **If you're outside Urbana (e.g., Champaign):**
> Under **765 ILCS 710/1** (Illinois Security Deposit Return Act), the same 30-day itemization / 45-day return framework applies.
> 
> **Act now:**
> - Document everything (texts, emails, move-out date proof)
> - Send a written demand letter via certified mail
> - Contact UIUC OCCL for free help
> 
> You're in a strong position — don't wait!

**Ungrounded answer (pre-RAG behavior):**

> # Security Deposit Deadline Violation
> 
> Your landlord has **already violated Illinois law** — here's what applies:
> 
> ## Applicable Law
> **765 ILCS 710 (Illinois Security Deposit Return Act):**
> - Landlord must return deposit within **30 days** of move-out
> - If deductions are taken, they must provide an **itemized statement within 30 days** with receipts
> 
> **Champaign City Code § 9-277** (stronger local protection):
> - Same 30-day requirement applies locally
> 
> ## Your Remedy
> Since 30 days have passed, **you're entitled to:**
> - Full deposit back **plus** the same amount as a penalty (double damages)
> - Potentially attorney's fees if you sue in small claims court
> 
> ## Next Steps
> 1. Send a **certified letter demanding** return immediately
> 2. Document everything in writing
> 3. File in **Champaign County Small Claims Court** (under $10,000)
> 
> Contact **Tenant Union at UIUC** (tenantunion.illinois.edu) for free assistance — they're excellent.

### deposit-interest

**Q:** Do I earn interest on my security deposit while my landlord holds it?

**Retrieved (100ms):** UIUC OCCL: Security Deposits; 765 ILCS 710/1.2; Urbana Code sec. 12.5-19; UIUC OCCL: Repair and Deduct; Urbana Code sec. 12.5-20

**Grounded answer (with RAG):**

> **Yes, potentially!** If you live in **Urbana city limits**, your landlord must pay you annual interest on your deposit if it's **$100 or more** and held for **more than 6 months** (Urbana Code sec. 12.5-19).
> 
> The interest rate equals what the largest bank in Champaign County pays on minimum deposit passbook savings accounts as of **June 30** before your lease started. Your landlord must pay it within **30 days after each 12-month rental period**.
> 
> **If they refuse?** Under Urbana Code sec. 12.5-19, a landlord who *willfully* fails to pay can be sued for **the full amount of your security deposit** plus court costs and attorney's fees.
> 
> **If you live outside Urbana** (e.g., Champaign), the retrieved authority doesn't clearly cover your situation — check with OCCL or a local attorney about state-level protections.
> 
> **Tip:** Document when you paid your deposit and how much — you'll need that to calculate what you're owed.

**Ungrounded answer (pre-RAG behavior):**

> # Security Deposit Interest in Illinois
> 
> **Yes!** Under the **Champaign Municipal Code § 9.5(B)** and the **Illinois Security Deposit Return Act (765 ILCS 710)**, landlords holding deposits must pay interest IF:
> 
> - The building has **5 or more units**, AND
> - The deposit is held for **more than 6 months**
> 
> **Interest rate:** Set annually by the City of Champaign (check current rate with the city).
> 
> ## What you should do:
> 1. **Confirm your building has 5+ units**
> 2. **Track when you paid** your deposit
> 3. **Request interest in writing** when your lease ends
> 
> ## If they don't pay:
> Under **765 ILCS 710/1**, failure to return deposit + interest can entitle you to **damages plus attorney fees**.
> 
> ⚠️ *This applies within Champaign city limits. Urbana has its own Landlord-Tenant Ordinance — confirm your city.*
> 
> *I'm not a lawyer — consider contacting UIUC's Student Legal Services for personalized advice.*

### entry-no-notice

**Q:** My landlord keeps entering my apartment in Urbana without telling me first, sometimes when I'm in class. Is that legal?

**Retrieved (94ms):** UIUC OCCL: Privacy and Access; Urbana Code sec. 12.5-16; UIUC OCCL: Forcible Entry Prohibited; Urbana Code sec. 12.5-15; UIUC OCCL: Selected Provisions of the Landlord-Tenant Ordinance

**Grounded answer (with RAG):**

> **No, that's almost certainly illegal.** Under **Urbana Code sec. 12.5-15(b)**, your landlord must give you **at least 24 hours advance notice** before entering, and can only enter during reasonable hours — **10 a.m.–8 p.m. weekdays, 11 a.m.–8 p.m. weekends** — unless it's a genuine emergency or you've given permission.
> 
> **You have real remedies.** Under **Urbana Code sec. 12.5-16(b)**, if your landlord makes an unlawful entry, you can:
> - Seek **injunctive relief** to stop it from happening again
> - Recover **up to 2 months' rent** (or your actual damages, whichever is greater)
> - Recover **reasonable attorney's fees**
> 
> **What to do now:**
> 1. **Document everything** — dates, times, how you found out
> 2. Send your landlord a **written notice** (email works) telling them to stop
> 3. Contact **UIUC Off-Campus Community Living (OCCL)** for free guidance
> 
> This is serious — don't let it slide!

**Ungrounded answer (pre-RAG behavior):**

> **No, this is likely illegal.** Both Illinois state law and Urbana's strong tenant protections cover this.
> 
> **Illinois law (765 ILCS 735/1)** requires landlords to provide **at least 24 hours notice** before entry, except in genuine emergencies.
> 
> **Urbana's Landlord-Tenant Ordinance (ULTO, Section 12.5-21)** goes further, requiring:
> - Reasonable advance notice (generally 24 hours)
> - Entry only at **reasonable times**
> - Your consent, except for emergencies
> 
> **What you should do:**
> 1. **Document every unauthorized entry** — dates, times, what you found
> 2. **Send a written notice** (email or letter) to your landlord citing the ULTO and demanding they stop
> 3. If it continues, file a complaint with the **City of Urbana's Human Relations Office**
> 
> Repeated violations can entitle you to **terminate your lease or sue for damages** under the ULTO.
> 
> Want help drafting that notice letter?

### re-rental-fee

**Q:** I need to break my lease because I'm transferring schools. My landlord says I owe rent for the rest of the year no matter what. Do they have to try to re-rent my unit?

**Retrieved (83ms):** UIUC OCCL: Subleasing; Urbana Code sec. 12.5-22; Urbana Code sec. 12.5-10; UIUC OCCL: Prohibited Lease Clauses; 765 ILCS 705/16; UIUC OCCL: Prohibition of Termination of Utility Service by Landlord

**Grounded answer (with RAG):**

> That's a stressful situation. Unfortunately, the retrieved legal authorities I have don't directly address a landlord's duty to mitigate damages for a standard lease break due to school transfer — that's a general Illinois contract/landlord-tenant law principle I can't cite from my sources here.
> 
> **What I can tell you:**
> 
> - **Subleasing is your strongest option.** Under **UIUC OCCL: Subleasing** and **Urbana Code sec. 12.5-10**, your landlord cannot prohibit subleasing or unreasonably withhold consent. A lease clause banning subletting is unenforceable in Urbana.
> - If your landlord **refuses a reasonable sublease request**, they could owe you **up to two months' rent** in damages.
> 
> **Practical steps:**
> 1. Find your own subtenant to take over your unit
> 2. Request landlord's written consent
> 3. Document everything
> 
> **For the mitigation question specifically**, I'd strongly recommend contacting **UIUC Off-Campus Community Living (OCCL)** or **Student Legal Services** — they can address Illinois common law on this directly. You shouldn't have to navigate this alone!

**Ungrounded answer (pre-RAG behavior):**

> Yes! Under **Illinois law (765 ILCS 710)**, landlords have a **duty to mitigate damages** — meaning they must make reasonable efforts to re-rent your unit rather than just collecting rent from you indefinitely.
> 
> Your landlord **cannot** simply let the unit sit empty and charge you full rent through the lease end.
> 
> **What this means practically:**
> - You still owe rent until a new tenant is found
> - But if they find a replacement, your liability ends
> - They must actively try to re-rent at a fair price
> 
> **Steps to protect yourself:**
> - Give written notice of your move-out date
> - Document everything via email
> - Consider finding a subletter or replacement tenant yourself (check if your lease allows this)
> - Keep records if the landlord refuses reasonable re-rental efforts
> 
> If the landlord ignores mitigation duties, you could raise this as a defense if they sue for unpaid rent.
> 
> Want help drafting a written notice?

### mold

**Q:** There's black mold growing in my bathroom and my landlord has ignored two emails about it. What can I do?

**Retrieved (155ms):** UIUC OCCL: Repair and Deduct; UIUC OCCL: Repair & Maintenance Issues; 765 ILCS 742/5; UIUC OCCL: Landlords must provide habitable living conditions.; Urbana Code sec. 12.5-18

**Grounded answer (with RAG):**

> Black mold is a serious habitability issue — your landlord is required to maintain safe living conditions. Here's what to do:
> 
> **1. Escalate your written notice**
> Send a written repair request via **certified/registered mail**. Email alone is harder to prove. Under **765 ILCS 742/5**, the 14-day repair clock starts when the landlord receives proper written notice.
> 
> **2. File a complaint with the City Housing Inspector**
> Contact Urbana's Building Safety Division (400 S. Vine St.) or Champaign's equivalent for an official inspection. This creates a formal record (**UIUC OCCL: Repair & Maintenance Issues**).
> 
> **3. Repair and Deduct (if in Urbana)**
> If repairs cost under $500 or half your monthly rent, and the landlord still doesn't act after 14 days, you may be able to hire someone and deduct the cost — **765 ILCS 742/5**.
> 
> **4. Document everything** — photos with timestamps, all communications.
> 
> Consider visiting **Student Legal Services** before withholding rent, as that carries eviction risk.

**Ungrounded answer (pre-RAG behavior):**

> # Mold/Habitability Issue - Here's Your Action Plan
> 
> **Document everything first:**
> - Photograph/video the mold with timestamps
> - Save those emails as proof of notice
> 
> **Your legal leverage:**
> 
> Under **765 ILCS 735/§ 5** (Illinois law), landlords must maintain habitable conditions. Champaign's **Residential Tenant's Rights Ordinance** (RTRO) §12.5-20 reinforces this locally.
> 
> **Steps to take:**
> 
> 1. **Send written notice via certified mail** — this creates legal paper trail
> 2. **Contact Champaign's Building Safety Division** (217-403-7070) to request an inspection
> 3. **After 14 days without repair**, the RTRO allows you to potentially:
>    - Withhold rent (deposit into escrow)
>    - Repair-and-deduct (up to $500 or ½ month's rent)
>    - Terminate your lease
> 
> **Free help:** Contact the **Tenant Union at UIUC** — they're excellent and free for students.
> 
> Don't let this slide — mold is a serious health hazard!

### repair-and-deduct

**Q:** My heat has been broken for two weeks in January. Can I just pay for the repair myself and take it out of rent?

**Retrieved (94ms):** UIUC OCCL: Repair and Deduct; UIUC OCCL: Repair & Maintenance Issues; 765 ILCS 742/5; UIUC OCCL: Landlords must provide habitable living conditions.; Urbana Code sec. 12.5-18

**Grounded answer (with RAG):**

> Yes, you likely have strong options here — broken heat in January is serious.
> 
> **If you're in Urbana city limits**, you can use the repair-and-deduct remedy under **Urbana Code sec. 12.5-23** (referenced in UIUC OCCL: Repair and Deduct). Lack of heat is explicitly an "essential service," giving you extra options including deducting costs of substitute housing or procuring heat directly.
> 
> **If you're outside Urbana**, state law applies: **765 ILCS 742/5** lets you hire a tradesperson and deduct the cost from rent, up to the lesser of **$500 or one-half your monthly rent**, after giving written notice by certified/registered mail and waiting 14 days — though broken heat in January likely qualifies as an **emergency**, meaning your landlord must act "more promptly."
> 
> **Either way:**
> - Send written notice via certified mail **today**
> - Keep all paid receipts from a licensed tradesperson
> - Document everything
> 
> ⚠️ There's real eviction risk if done incorrectly. I'd strongly recommend contacting **Student Legal Services** before deducting.

**Ungrounded answer (pre-RAG behavior):**

> # Repair and Deduct in Illinois
> 
> Yes! Illinois law explicitly gives you this right under **765 ILCS 735/1-2** (the "Repair and Deduct" statute).
> 
> **Requirements:**
> - Written notice to landlord first (keep a copy!)
> - Landlord must fail to repair within **14 days** of notice
> - Deduction capped at **$500 or ½ month's rent** (whichever is greater)
> - Must use a licensed contractor
> 
> **Champaign specifics:**
> - Champaign's **Landlord-Tenant Ordinance (Section 12.5-20)** also independently protects this right
> - Heat is considered an **essential service** — this is a serious violation
> - Minimum heat requirement is **68°F** (October 1 – April 1)
> 
> **Also consider:**
> - Rent withholding/escrow under the local ordinance
> - Contacting Champaign's **Tenant Union** (CTU) for support
> - Filing a complaint with the city
> 
> Document everything with photos, dates, and written communications!

### retaliation

**Q:** After I reported my landlord to the city for code violations, they told me they won't renew my lease. Is that retaliation?

**Retrieved (143ms):** Champaign Code sec. 17-101; UIUC OCCL: Retaliation; Urbana Code sec. 12.5-11; Urbana Code sec. 12.5-32; Urbana Code sec. 12.5-26; UIUC OCCL: Retaliatory Eviction

**Grounded answer (with RAG):**

> This looks like textbook retaliation — and you have strong protections.
> 
> **If you're in Urbana**, this is clearly covered. Under **Urbana Code sec. 12.5-26**, landlords cannot retaliate by "refusing to renew a rental agreement because the tenant has complained in good faith of a code violation to a government agency." If they violated this, you're entitled to **2 months' rent plus attorney's fees** (Urbana Code sec. 12.5-26(b)).
> 
> **If you're in Champaign**, the UIUC OCCL guidance confirms landlords cannot retaliate for requesting a city inspection, though Champaign's remedies may differ.
> 
> **What to do now:**
> - Document everything — save the non-renewal notice and any communications
> - Note the timeline (complaint → non-renewal)
> - Contact the **Tenant Union** or **Student Legal Service** at UIUC
> 
> The closer in time the non-renewal follows your complaint, the stronger your retaliation claim. Don't ignore this — act quickly!

**Ungrounded answer (pre-RAG behavior):**

> Yes, this looks like **textbook retaliation** and it's illegal in Illinois.
> 
> **Illinois law protects you:**
> - **765 ILCS 720** (the Retaliatory Eviction Act) prohibits landlords from retaliating against tenants for reporting code violations to government authorities.
> - Non-renewal after a complaint creates a **legal presumption of retaliation** if it occurs within one year of your report.
> 
> **What to do:**
> 1. **Document everything** — save all communications, timestamps of your complaint and their non-renewal notice
> 2. File a complaint with the **Champaign City Clerk** or **Urbana's housing department**
> 3. Contact **Community Service Center of Champaign County** (tenant legal aid)
> 4. Consider consulting **Prairie State Legal Services** (free/low-cost)
> 
> **Important:** Keep paying rent and stay put — retaliation doesn't automatically end your tenancy rights.
> 
> The burden shifts to your landlord to prove a legitimate reason for non-renewal. You have real leverage here.

### late-fees

**Q:** My lease charges a $150 late fee if rent is even one day late. Is there any limit on late fees?

**Retrieved (85ms):** UIUC OCCL: Prohibited Lease Clauses; Urbana Code sec. 12.5-34; 765 ILCS 705/3.5; Urbana Code sec. 12.5-10; UIUC OCCL: Rental Agreements; UIUC OCCL: Pet Fees

**Grounded answer (with RAG):**

> Yes! Urbana law caps late fees at **5% of your monthly rent** per month.
> 
> **Urbana Code sec. 12.5-10(a)(7)** states a landlord cannot require "a monthly late fee in excess of five (5) percent of the monthly rental payment per month."
> 
> **Quick math example:** If your rent is $1,000/month, the maximum late fee is **$50**. A $150 flat fee would only be legal if your rent is $3,000+/month.
> 
> **Bonus protection:** Under **Urbana Code sec. 12.5-10(b)** (via UIUC OCCL guidance), this is a *prohibited lease clause*. If your landlord deliberately tries to enforce it, you can **sue for up to two months' rent**, plus court costs and attorney's fees.
> 
> **What to do:**
> - Document everything in writing
> - Tell your landlord the clause violates local law
> - Contact [UIUC Off-Campus Community Living (OCCL)](https://occl.illinois.edu/) for free help

**Ungrounded answer (pre-RAG behavior):**

> Great question! Illinois **does not cap late fees by statute** for residential leases, but there are important protections:
> 
> **Champaign City Code § 9-64** (Residential Landlord-Tenant Ordinance) requires that late fees be **reasonable**. Courts can void fees deemed punitive rather than compensatory.
> 
> **Push back strategies:**
> - A $150 fee on, say, $600 rent (25%) could be argued as unreasonable/penalty clause
> - Request landlord justify the fee as actual damages, not punishment
> - Document your payment history if you've been consistently on-time
> 
> **Illinois common law** also allows courts to void unconscionable contract terms under the UCC principles applied to contracts.
> 
> **Practical tip:** If this becomes a dispute, the Champaign-Urbana Tenant Union (COTU) can help you argue the fee is unreasonable before it escalates.
> 
> Consider consulting Student Legal Services (free for UIUC students) for your specific situation. 📋

### auto-renewal

**Q:** My lease apparently auto-renewed because I didn't give notice 60 days before the end. I never knew about this deadline. Do I have any options?

**Retrieved (107ms):** Urbana Code sec. 12.5-11; Urbana Code sec. 12.5-32; Champaign Code sec. 22-304.9; UIUC OCCL: Rental Agreements; 765 ILCS 705/4; Urbana Code sec. 12.5-10

**Grounded answer (with RAG):**

> Great news — you likely have a strong argument here, especially if you're in **Urbana**.
> 
> **Urbana Code sec. 12.5-10(a)(9)** explicitly prohibits lease provisions that automatically renew "by reason of the tenant's failure to provide notice of intent not to renew." So if your unit is in Urbana, that auto-renewal clause may be **unenforceable**.
> 
> Additionally, **Urbana Code sec. 12.5-11(a)** requires the *landlord* to give you written notice at least 30 days before the end of the lease if they want to change terms or not renew. If they didn't do that, you have further grounds to push back.
> 
> **Steps to take:**
> 1. Check if your unit is in Urbana or Champaign city limits
> 2. Review whether your landlord gave you written notice 30 days before lease end
> 3. Send your landlord a written message citing sec. 12.5-10(a)(9)
> 
> If you're in **Champaign**, the retrieved legal authority doesn't cover this scenario — contact UIUC's Off-Campus Community Living (OCCL) for guidance.

**Ungrounded answer (pre-RAG behavior):**

> This is a common issue in Champaign-Urbana. Here's what to check:
> 
> **Illinois Law (765 ILCS 720):** Landlords MUST give written notice of an automatic renewal clause **at least 30 days before** your notice deadline. If they didn't, the auto-renewal clause is **unenforceable**.
> 
> **Action Steps:**
> 1. Review your lease — find the exact auto-renewal language
> 2. Document whether you received any written reminder from your landlord about the 60-day deadline
> 3. Send a written letter disputing the renewal, citing 765 ILCS 720 if they failed to notify you
> 
> **Champaign City Code** also provides tenant protections — contact the **Tenant Union at UIUC** (tenant-union.uiuc.edu), they offer free consultations and know local landlords well.
> 
> **Bottom line:** If your landlord didn't remind you of that deadline in writing, you likely have strong grounds to void the renewal. Document everything now.

### prohibited-clauses

**Q:** My lease says I waive my right to sue my landlord and that I'm responsible for all their attorney fees. Can a lease really say that?

**Retrieved (105ms):** UIUC OCCL: Prohibited Lease Clauses; Urbana Code sec. 12.5-34; 765 ILCS 705/3.5; Urbana Code sec. 12.5-10; UIUC OCCL: Rental Agreements; UIUC OCCL: Pet Fees

**Grounded answer (with RAG):**

> Those clauses are **not enforceable** in Urbana — and your landlord can face real consequences for trying to enforce them.
> 
> **Urbana Code sec. 12.5-10** specifically prohibits rental agreement provisions:
> - "Waiving the rights or remedies provided under this article" or "any statutory rights or remedies provided under state or federal law"
> - Requiring you to pay attorney's fees unless the lease gives **both sides** identical fee recovery rights
> 
> If your landlord **deliberately tries to enforce** either clause — say, by threatening to terminate your lease or demanding payment based on them — you can sue for **up to two months' rent, plus costs and attorney's fees** (per UIUC OCCL: Prohibited Lease Clauses, Section 12.5-10).
> 
> **What to do:**
> 1. Document everything in writing
> 2. Don't sign anything new waiving these rights
> 3. Contact UIUC Off-Campus Community Living (OCCL) or Student Legal Services if your landlord pushes these clauses
> 
> You're protected here — don't let them bully you.

**Ungrounded answer (pre-RAG behavior):**

> These clauses are **likely unenforceable** under Illinois law.
> 
> **On waiving your right to sue:**
> The Illinois Residential Tenants' Rights Act and public policy generally prohibit landlords from requiring tenants to waive statutory rights. Courts routinely strike down such provisions.
> 
> **On attorney fees:**
> Illinois follows the "American Rule" — each party pays their own fees unless a statute or valid contract says otherwise. More importantly, **Champaign's Residential Landlord-Tenant Ordinance (RLTO), Section 12.5-27** explicitly voids lease provisions that waive tenant rights or shift fees in ways that violate the ordinance.
> 
> **What to do:**
> - Don't let these clauses intimidate you from asserting your rights
> - An unenforceable clause doesn't disappear automatically — you may need to challenge it
> - Contact **Tenant Union at UIUC** (free resource!) or **Prairie State Legal Services** for guidance
> 
> These clauses are classic landlord intimidation tactics. Don't be deterred.

### lockout

**Q:** I'm behind on rent and my landlord changed the locks while I was at work. My stuff is inside. What do I do?

**Retrieved (154ms):** UIUC OCCL: Unlawful Eviction; UIUC OCCL: Illegal Eviction; UIUC OCCL: Retaliatory Eviction; Urbana Code sec. 12.5-25; UIUC OCCL: Lease Termination/Eviction; Champaign Code sec. 17-21

**Grounded answer (with RAG):**

> This is an **illegal eviction** — your landlord broke the law.
> 
> Under **Urbana Code sec. 12.5-25**, it is unlawful for a landlord to change locks or remove a tenant's personal property without a court order. This applies regardless of whether you owe rent.
> 
> **Steps to take right now:**
> 
> 1. **Tell your landlord in writing** that the lockout is illegal and demand immediate re-entry. Mention that you're entitled to sue for **2 months' rent or actual damages (whichever is greater) plus attorney's fees**.
> 2. **Call the police** — they may not arrest the landlord, but a police report documents the incident.
> 3. **Contact UIUC Student Legal Service** (free for students) immediately.
> 4. **Contact the Tenant Union** in Champaign-Urbana for support.
> 5. **Document everything** — take photos, save texts/emails.
> 
> Your landlord cannot legally evict you without going through the court process — even if you owe back rent.
> 
> > ⚠️ *I'm a coach, not a lawyer. Please contact Student Legal Service for real legal advice.*

**Ungrounded answer (pre-RAG behavior):**

> This is an **illegal lockout** in Illinois. Here's what to do:
> 
> **Immediately:**
> - Call the **Champaign Police Department** (non-emergency: 217-351-4545) — officers can accompany you to regain entry
> - Document everything (texts, photos, timestamps)
> 
> **Your Legal Rights:**
> Under **735 ILCS 5/9-207** and the **Champaign Residential Tenant's Rights Ordinance**, landlords CANNOT change locks without a court order, regardless of unpaid rent. This applies even if you owe money.
> 
> **You may be entitled to:**
> - Immediate re-entry
> - Up to **2 months' rent OR actual damages** as a penalty against your landlord
> - Attorney's fees
> 
> **Contact today:**
> - **Tenant Union** (Champaign): 217-328-3770 — free advice
> - **Prairie State Legal Services**: 217-356-1351 — free legal help for qualifying tenants
> 
> Being behind on rent doesn't give landlords self-help eviction rights. They must go through the courts. Don't delay — act tonight.

### sublease

**Q:** I'm going abroad for spring semester. My lease says no subleasing without landlord approval. Can they just say no?

**Retrieved (175ms):** UIUC OCCL: Subleasing; UIUC OCCL: Prohibited Lease Clauses; Urbana Code sec. 12.5-10; UIUC OCCL: Finding a Subtenant; Champaign Code sec. 22-28; Urbana Code sec. 12.5-29

**Grounded answer (with RAG):**

> Great question! Your landlord **cannot unreasonably withhold consent** to sublease.
> 
> Here's the key: while your lease can require landlord approval, **Urbana Code sec. 12.5-10** prohibits lease clauses that include a flat "prohibition of tenant's right to sublet." If your landlord outright refuses or tries to block you without good reason, that crosses into enforcing a prohibited provision.
> 
> Even better — if your landlord **deliberately** tries to enforce a sublease prohibition (like refusing to approve without cause), you could sue for **up to two months' rent plus costs and attorney's fees** under **Urbana Code sec. 12.5-10**.
> 
> **Practical steps:**
> - Request sublease approval **in writing**
> - Find your own subtenant (don't rely on the landlord — see UIUC OCCL guidance)
> - Always accompany prospective subtenants to the landlord's office
> - Get written consent before anything is finalized
> 
> ⚠️ *Is your apartment in Urbana or Champaign?* These specific protections apply to Urbana. Champaign rules differ.

**Ungrounded answer (pre-RAG behavior):**

> Great question! In Illinois, landlords **cannot unreasonably withhold consent** to sublease under the **Urbana Tenant Union protections** and importantly, the **Champaign Municipal Code**.
> 
> **Key points:**
> 
> - If you're in **Champaign**, the [Champaign Residential Landlord-Tenant Ordinance (RLTO)](https://library.municode.com/il/champaign) requires landlords to have a **legitimate reason** for refusing a sublease request
> - In **Urbana**, similar protections exist under their RLTO
> - They **cannot** arbitrarily say no without cause
> 
> **Your steps:**
> 1. Submit a written sublease request with your proposed subtenant's information
> 2. Request written denial with reasoning if refused
> 3. Contact the **Tenant Union** (free service!): [tenantunion.org](https://tenantunion.org) — they're excellent
> 4. Document everything via email
> 
> ⚠️ **Note:** Illinois state law (765 ILCS 720) also provides some sublease protections statewide.
> 
> I'd strongly recommend visiting the Tenant Union before proceeding!

### roommate-liability

**Q:** My roommate stopped paying rent and moved out, and now the landlord says I owe her share too because of a 'joint and several' clause. Is that enforceable?

**Retrieved (150ms):** 765 ILCS 705/1; 765 ILCS 742/15; Urbana Code sec. 12.5-10; UIUC OCCL: Prohibited Lease Clauses; Champaign Code sec. 22-40; Champaign Code sec. 22-57

**Grounded answer (with RAG):**

> Unfortunately, **yes — joint and several liability clauses are generally enforceable** in Illinois. They aren't listed among the prohibited lease provisions under **Urbana Code sec. 12.5-10** or the UIUC OCCL guidance [4], so your landlord can legally hold you responsible for the full rent.
> 
> The retrieved legal authority doesn't contain anything that voids joint and several clauses in residential leases.
> 
> **Practical steps:**
> 
> - **Pay to avoid eviction** — then pursue your roommate in small claims court for their share.
> - **Document everything**: texts, Venmo history, any written agreement about splitting rent.
> - **Negotiate with your landlord** — ask if they'll accept partial payment while you sort it out, or help find a replacement tenant.
> - **Contact C-U at Home or Prairie Center** if you need free local legal help.
> 
> I'd strongly recommend consulting a real attorney or **Tenant Union at UIUC** for personalized advice, since this situation could affect your rental history and credit.

**Ungrounded answer (pre-RAG behavior):**

> Yes, unfortunately **joint and several liability is enforceable in Illinois** and is extremely common in student leases. Under Illinois contract law, this clause makes each tenant individually responsible for the **entire rent**, not just their share.
> 
> **Your options:**
> 
> - **Sue your roommate** in small claims court (Champaign County Courthouse) for their unpaid share — keep all payment records as evidence
> - **Negotiate with your landlord** — some will accept partial payment arrangements or help find a replacement tenant
> - **Find a replacement roommate** — your landlord must approve, but it's worth asking
> 
> **Key protections to check:**
> - Review your lease for any **roommate replacement clauses**
> - The **Champaign Municipal Code** (Chapter 12.5) requires landlords to act in good faith
> 
> Document everything in writing. Your landlord cannot retaliate against you for asserting your rights (765 ILCS 720).
> 
> Visit **UIUC Student Legal Services** — they offer free consultations.
