# Changelog

What's new in [Be myself](https://bemyself.uk), newest first. Changes are grouped by the month they went live. Anything under Unreleased is finished but not live yet.

Each month is split into:

- **⚠️ Government or policy changes**, which may change what you need to do
- **Guidance**: new or corrected information in your plan
- **The website**: how the planner works and looks

This is a short summary. For every change, including technical ones, see the [technical changelog](CHANGELOG-TECHNICAL.md).

Releases:

- [Unreleased](#unreleased)
- [December 2026](#december-2026)
- [November 2026](#november-2026)
- [October 2026 /2](#october-2026-2)
- [October 2026 /1](#october-2026-1)
- [September 2026](#september-2026)
- [July 2026](#july-2026)
- [May 2026 /2](#may-2026-2)
- [May 2026 /1](#may-2026-1)
- [April 2026 /2](#april-2026-2)
- [April 2026 /1](#april-2026-1)
- [March 2026 /3](#march-2026-3)
- [March 2026 /2](#march-2026-2)
- [March 2026 /1](#march-2026-1)

## [Unreleased]

### The website

- Opening a plan link from Settings after starting the step-by-step questions no longer leaves the page blank.
- **Back to start** no longer asks someone with a saved plan the age and disclaimer questions again, and answers you changed but did not save are no longer used for your plan.
- Typing a date into a step no longer empties the field as soon as you type the first number of the year.
- If you switch from the step-by-step questions to the checklist, the Plan extras choices now appear, and showing your plan no longer turns your dates and reference numbers off.
- **All of these** in the services question now only ticks services offered to you, and unticking it clears them. Before, it could not be unticked, and someone living outside the UK could not tick it by choosing every service.
- If you open an older plan link in place of your saved plan and reload the page before checking your answers, the link's plan is still there to check. Before, you got your old plan back without its progress or dates.
- Answering No to the age or disclaimer question now works the same everywhere: you see why at the top of the page, and **Go back** takes you back to that question with your other answers kept. The start buttons are hidden while the explanation shows, and the disclaimer explanation now links to the disclaimer. In the step-by-step questions, **Go back** used to send you back to the start.
- Opening a plan link from Settings after answering No no longer leaves the No message, or the privacy policy notice, on the screen.

## [December 2026]

**Older plan links stop working on 31 March 2027.** If your link has ?p= or ?goal= in the address, open it before then and use **Copy link** to make a new one. Links made with **Copy link** now will keep working.

**Plans have changed a little**, so a plan saved or linked before this will open once with a note that it's from an older version.

**The project's licence is now [CC BY-NC-ND 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/).** You can share it freely, but not changed versions or for commercial purposes. To build on it, get in touch [on GitHub](https://github.com/be-myself-uk/planner/issues).

### Guidance

- The driving licence step is now at the start of Identity documents, and "A document in your new name" is gone. The driving licence step still lists the documents the DVLA accepts.
- New services you can add: NS&I (Premium Bonds and savings), TV Licence, and Companies House if you are a company director.
- Steps that need three or more documents now list them, so you can tick each one off.
- The UK passport step now covers deed polls and statutory declarations, changing your name more than once, 16 and 17 year olds, having another nationality, and applying from abroad.
- Irish passports: under 18s need the consent of all guardians and get a 5 year passport, and the exception for a passport about to expire is for a name change only.
- Living abroad: you can't register a new address on a British driving licence, the land registry step covers all three UK registries, and the anonymous voter registration note says how to apply.
- Wales has its own new GP wording, the Scotland land registry wording follows Registers of Scotland, and the Northern Ireland birth certificate step covers under 18s and adults.
- The titles tip now explains Mx in one line: a non-binary title you can use on a driving licence and with some organisations.

### The website

- New **Settings**, from ⚙ on the toolbar or in the footer: the theme (which can now match your device), **Temporary visit** so nothing is saved, **Delete all saved data**, opening a plan from a link, using the planner offline, and the keyboard shortcut. You can also tick **Temporary visit** on the start screen.
- New, and off unless you turn it on: a date and a reference number for each step. A date shows how long ago it was, is coloured against the official timeframe where there is one, and can go in a calendar file. Everything stays in your browser, and never goes into links or printouts.
- Your plan has tabs at the top: Time and costs, Documents (everything your steps ask for, in one place), Your title, and Glossary (the words your plan uses, explained). **Show hidden tips and tabs** brings back any you close.
- Plan links now include when the plan was last changed, so the planner can warn you before an older link, or another open tab, replaces newer progress.
- In Safari, and on an iPhone or iPad, your plan warns that the browser deletes saved plans after 7 days of browsing elsewhere, and reminds you to keep your plan link somewhere private.
- A new look: "Your next step" is a tab in the step's colour that slides along as you finish steps, each step's time is a tab in its top right corner, and icons are line drawings instead of colour emoji.
- The age and disclaimer questions are the same everywhere, with Yes and No answers.
- Simpler, consistent wording: "plan" instead of "action plan", "select" instead of "click", and shorter Privacy and About panels.
- On a phone, you can tap the round "i" community advice marker to read it.
- **Print** can give your printout a neutral title, and **Copy link** shows "Link copied".
- The progress bar no longer jumps by two when you finish the last item in a list.
- Better support for keyboards and screen readers, including a Quick exit link straight after Skip to main content.
- The rainbow animations no longer keep your device busy, so the page should feel smoother.
- A saved copy of the page makes links to bemyself.uk, and says it doesn't update itself.
- You can report a security problem privately. See [SECURITY.md](SECURITY.md).
- This changelog is now shorter. The full record is in the [technical changelog](CHANGELOG-TECHNICAL.md).

## [November 2026]

**Your saved plan or link will say "Your action plan may be out of date" once.** That's because of the new step, "A document in your new name". Check your answers once, and the message won't come back.

### Guidance

- New step, "A document in your new name". The DVLA and HM Passport Office both ask for a document that already shows your new name, as well as your deed poll or statutory declaration.
- If you already have a Gender Recognition Certificate, the UK passport step now starts with what HM Passport Office needs from you instead.
- The UK passport step explains what to do if you've changed your name more than once.
- The deed poll steps now say some organisations, such as some banks, may only accept an enrolled deed poll.
- The GRC introduction now matches GOV.UK, including that you don't need a GRC to update your driving licence, passport, medical or work records, or bank account. It's now in its own "More information" box.
- GRC wording now says "UK GRC", and explains that Ireland isn't on the list of countries with a shorter route.
- The Irish GRC eligibility wording is corrected.
- Screening: in England, if you have a cervix and your GP record doesn't say female, your GP can opt you in to cervical screening. In Scotland, the note now follows NHS Inform.
- Work: if you hold security vetting clearance, you must tell UKSV about a change of name. Some employers may ask for a GRC to change your gender on payroll.
- Living abroad: links to the standard letters British embassies publish for some countries, which explain that UK law allows a change of name.
- The waiting list note for England now uses the service's own name, GNRSS.
- The privacy wording now says what the host can see, and that a shared link isn't encrypted.
- The planner no longer says every process for under 16s needs parental consent, since it depends on the document.

### The website

- Plan links now keep your answers after a # in the address, so they aren't sent to the website's host. Opening a link also clears your answers from the address bar straight away.
- A link that can't be read no longer offers to replace your saved plan.
- Finished steps now fold down to their title, with a **Show** button to open them again. This replaces Focus mode.
- New **Change order** button for moving steps and groups.
- On smaller screens, the plan buttons show as a menu under ☰.
- "More information" boxes now slide open and closed, and **Show hidden tips** brings back tips you've closed.
- Streamers in the trans and non-binary flag colours now drift across the title box, with a pause button. They fly around the page when you finish your plan.
- The **/** key now opens the usage guide too.
- The link preview image has a new look.

## [October 2026 /2]

**Your saved plan or link will say "Your action plan may be out of date" once,** because of the new answer for Irish citizens. Check your answers once, and the message won't come back.

### Guidance

- Irish citizens living in the UK can now say so, and get a step for their Irish passport instead of a UK one.
- The quick exit help now says it doesn't delete your saved plan, and suggests a private window on a shared device.
- If you're only changing your gender marker, the GRC paperwork list says name-change documents are only needed if you've changed your name.

### The website

- The planner now checks regularly for linked websites that may have changed hands.

## [October 2026 /1]

**Your saved plan or link will say "Your action plan may be out of date" once,** because some questions have changed. Check your answers once, and the message won't come back.

### Guidance

- The birth certificate step now depends on where your birth was registered, not where you live, and no longer says a new birth certificate is free.
- Corrected the passport notes for 16 and 17 year olds, and added what HM Passport Office asks for when you change your gender marker without a GRC.
- The Irish passport rules now match the Passport Service, which doesn't accept a deed poll.
- The GRC steps now cover the shorter overseas route, what the medical reports must include, and how a GRC can affect benefits and pensions.
- If you're only changing your gender marker, your first step is now a statutory declaration.
- The driving licence step lists every document GOV.UK accepts as proof of your new name.
- Updated the DBS, Disclosure Scotland and AccessNI steps.
- Wales now has its own NHS step, and England's says a new NHS number can't be undone.
- Living outside the UK: new guidance on voting from overseas, UK benefits and State Pension.
- Smaller corrections across HMRC, the electoral register, eVisas, credit reference agencies and HM Land Registry.

### The website

- Quick exit works better: Back no longer brings the planner back, Esc twice works even with a panel open, and every panel has its own Quick exit button.
- Nothing in the checklist is chosen for you any more, and the planner takes you to any question you've missed.
- Criminal record checks are now asked about for everyone living in the UK.
- A step with a list, such as services to update, shows "in progress" as soon as you start anything in it.
- On a phone, the toolbar buttons wrap onto another row instead of being squashed.
- Ticked answers are shaded, so you can see your choices at a glance.
- Links in panels are easier to read in dark mode.
- Easier to use with a screen reader and on touchscreens.

## [September 2026]

**Your saved plan or link will say "Your action plan may be out of date" once.** Check your answers once, and the message won't come back until a later change could affect your plan.

### ⚠️ Government or policy changes

- **NHS England now has a single national waiting list for adult gender services. If you're waiting for a first appointment in England, tell the National Adult Gender Referral Support Service yourself about a change of name or other details. Your place on the list doesn't change.**
- **The DVLA now asks for a document that already shows your new name when you change your driving licence by deed poll or statutory declaration. It must be dated after the deed poll, and after your current licence if you have one. So you can't use a new driving licence as photo ID to update other things, such as your bank, first.**
- **HM Passport Office now asks for a separate letter requesting the change of gender when you change your passport's gender marker without a GRC. With a GRC, you don't need one.**

### Guidance

- The driving licence step is split by what you're changing.
- Corrected the passport medical letter requirements and the consent note for 16 and 17 year olds.
- Corrected the Irish passport step: if you live outside Ireland, you don't need an Irish GRC first. It's a statutory declaration plus two years of evidence. Also corrected who can claim Irish citizenship if born in Northern Ireland on or after 1 January 2005.
- New step, "Paperwork for your GRC application", and corrected who can write the GRC medical reports.
- Health record steps now say updating your GP may not update other services, and include the gender services in England and Wales.
- Updated the HMRC, Northern Ireland benefits, credit reference agencies and qualifications guidance.
- New service, "Dentist or optician", and Housing Benefit is now with Council Tax.
- Clearer wording, with abbreviations spelled out and two step titles renamed.

### The website

- You can now reorder your plan.
- The questions are in a better order, and there are new answers, including Wales on its own and "I already have a Gender Recognition Certificate".
- The Irish passport route now only shows if you ask for it.
- Opening a shared link on a device that already has a plan now asks first.
- Your plan is only called out of date when a change could affect it.
- Printing includes each step's "More information" and the full web address of each link.
- Esc now needs two presses within a second to leave the site.
- The checklist shows which section you're in.
- Easier to use with a screen reader and on a phone.
- Every source behind the guidance was checked again.

## [July 2026]

No government or policy changes affected the planner this month. If that looks wrong, please [open an issue](https://github.com/be-myself-uk/planner/issues).

### Guidance

- If you live outside the UK, the planner no longer asks about things that only apply in the UK.
- New passport notes for 16 and 17 year olds, and a note that UK passports don't currently offer an X gender marker.
- Corrected guidance for Northern Ireland and Scotland deed polls, the vehicle logbook, NHS records, HMRC, DWP and criminal record checks.
- New guidance on credit reference agencies, professional bodies, HM Land Registry and Student Finance England.
- Specific fees are no longer given, since they go out of date. Costs are shown as Free, Small, Medium or Higher.

### The website

- A new look, with separate About, Privacy, Usage guide, Support and Disclaimer panels.
- A small circled "i" now marks advice that comes from trans and non-binary communities rather than an official source.
- The GRC evidence steps have lists you can tick off.
- Printed plans include the date they were made.
- The page is much smaller to load.
- [SOURCES.md](SOURCES.md) lists the official sources behind the guidance, and this changelog was started.

## [May 2026 /2]

### The website

- Added a disclaimer you confirm before starting, plus small fixes.

## [May 2026 /1]

### Guidance

- Updated the wording for HM Passport Office medical letters.

## [April 2026 /2]

### The website

- Behind-the-scenes testing improvements only.

## [April 2026 /1]

### The website

- Several months of fixes and features, including fixes to shared links and Focus mode.

## [March 2026 /3]

### The website

- Rebuilt parts of the site, with a new look.

## [March 2026 /2]

### The website

- Shared links now keep Focus mode, and there's a new screen for links opened on a new device.
- Fixed shared links losing answers after an update.

## [March 2026 /1]

### The website

- First public release.
