# Technical changelog

The full record of changes to [Be myself](https://bemyself.uk), newest first, including changes to the code, tests, workflows and repository. For a short summary of what changed for people using the planner, see [CHANGELOG.md](CHANGELOG.md).

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). This project has no version numbers, so entries are grouped by the month they went live on the site. Work that is finished but not yet released sits under `[Unreleased]` until it goes live. Since code carries no comments, the reasons behind a change are recorded here.

Small fixes and one-off wording tweaks are left out. Changes are grouped under these headings:

- **⚠️ Government or policy changes** come first, because they may change what you need to do
- **Information**: corrections to guidance, new content, fixed links
- **Wording**: text changes that do not change the facts
- **Code**: how the website works
- **Layout**: how the website looks
- **Infrastructure**: testing, deployment, and repository changes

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

- The "Estimated time and costs" box (`#planSummaryBox`) and the "Changing your title" box (`#titlesInfoBox`) are now tabs in one panel, `#planTabs`, built by `planTabsHtml()`, ready for the Documents, Calendar and Glossary tabs. Their labels are now "Time and costs" and "Your title", because five full labels with a ✕ each do not fit in the 800 pixel page, which stays that width so lines of text stay at about 76 to 80 characters. Each tab is a button with `aria-expanded` and `aria-controls` that opens a region under it, rather than a `<details>` box, because one set of elements has to work as a row of tabs on a wide screen and as a stacked list on a phone. `layoutPlanTabs()` stacks them when the panel is under 560 pixels wide or the row would not fit. On a wide screen the tabs are a grid row and the open tab's content spans the row below, and switching tabs swaps the content at once. In the stacked list the content slides, keeps the **Show** and **Hide** pill, and opening one closes the other. Only one tab is open at a time. They all start closed, and the open tab is remembered in `planTabOpen`. Each tab keeps its ✕ as the grey tab in its top-right corner, as on the banners, and keeps its id, its `dismissTip` key and its hidden-tips count, so a box closed before this change stays closed. When every tab is hidden the panel goes. Printing still shows time and costs, and not the tabs or the titles text. The CSS for the old boxes (`.plan-top-details`) is gone.
- The tabs no longer change width when one opens. The open tab's content sat in the same grid as the tabs and was counted when the columns were sized, so opening "Your title", with its long links, made its tab wider. The columns now share the row equally, and the content (`contain: inline-size`) no longer counts towards their width. Test 362 checks that the tabs share the row equally and do not move when either one opens.
- "Show hidden tips" is now **Show hidden tips and tabs**, drawn as a button in the style of the **Show** pill rather than as a link, with the same words as its tooltip. Its announcements say "tips and tabs" too.
- Tests 11, 76, 107, 112, 155, 217, 293, 301, 303, 304, 349 and 353 now find the tabs by their buttons rather than `summary` and `details`, check `aria-expanded` and the region instead of the `open` attribute, and check the order `planTabs`, then the tips. Test 293 also checks that opening one tab closes the other and that switching tabs on a wide screen does not slide. Test 304 checks that the button's hover is not the main button colour and that its tooltip names what it brings back, in place of checking for a transparent background. Test 353 checks the **Show** and **Hide** pill in the stacked list on a phone, and still checks that the ✕ sits in the top-right corner, now also that it does not cover the pill. Test 362 checks the row of tabs on a wide screen with each ✕ in its tab's top-right corner clear of the label, that each starts closed, that the open tab comes back after a reload and closing it is remembered, that hiding every tab removes the panel and the button brings them back, and what prints.

### Wording

- The usage guide (`#dlgUsage`) caught up with changes made in December 2026 that it did not mention: **Temporary visit** on the start screen and in Settings, the theme that can match your device, the "Link copied" message and the newer-plan check when a link opens on a device that already has a plan, the "Your next step" tab, **Show** and **Hide** on the time and titles boxes, the document lists in steps, and the **Quick exit** button straight after the skip link. Button names in the new text are bold, as test 338 expects.

## [December 2026]

**Older plan links stop working on 31 March 2027.** Links made before plans moved after a # (with ?p= or ?goal= in the address) still open until then, with a notice asking you to make a new link with Copy link. From 31 March 2027 the planner refuses them and does not load their answers. Links made with Copy link today keep working.

### Information

- The UK passport step for a name change now says HM Passport Office accepts a deed poll or a statutory declaration, explains what to do if you have changed your name more than once, and says that at 16 or 17 you can change your name without your parents' consent unless a court order or a parent's formal objection prevents it.
- The UK passport step now says that if you have another nationality, GOV.UK says the name and gender on your other passport must match the ones you want on your British passport, and links to HM Passport Office's guidance on aligning names on foreign documents.
- The Irish passport steps now say a passport for someone under 18 lasts 5 years and needs the consent of all guardians, witnessed.
- The new GP step now has its own wording for Wales, where patient registration is not handled by Primary Care Support England, and only shows the NHS number and waiting list warnings to people changing their gender marker.
- The driving licence step now says that if you live outside the UK, you cannot register a new address on a British driving licence.
- The land title register step now covers all three UK land registries for people living outside the UK, and the Scotland wording now follows Registers of Scotland's own change of name page: you do not have to update your title, it does not charge a fee, and you need to find every title to update yourself.
- The Northern Ireland birth certificate name recording step now gives the rules for people under 18 and for adults.
- A new birth certificate in Northern Ireland is now shown as a small cost, because the normal certificate fees apply. The broken nidirect gender recognition link was replaced with links to GRONI and GOV.UK.
- The titles tip now says the DVLA accepts Mx on a driving licence, and that HM Passport Office leaves the title blank if you ask for Mx.
- The "Did you know about titles?" box is now headed "Changing your title", which says what it covers.
- The Mx paragraph in the titles tip is now one line, with Mx in bold at its start: "Mx is a non-binary title that can be used on a driving licence and with some organisations." The detail of how HM Passport Office records titles has been taken out to keep the tip short. HM Passport Office's titles guidance calls Mx "a non-binary title", and the DVLA's FOI response FOIR9901 confirms it is used on driving licences.
- The Irish passport steps for a gender change now say the Passport Service's exception for a passport that was about to expire is for a name change, as its page does.
- Steps that ask for three or more documents now list each one with its own box, like the GRC steps: a UK passport for a gender change without a GRC, an Irish passport for a name change or a gender change, and an Irish passport through the Good Friday Agreement, where the four documents only a first passport needs are marked. The step shows in progress once you tick a document, and done when they are all ticked. Progress you saved on these steps before is kept.
- For overseas voters, the anonymous registration paragraph no longer says the Electoral Commission says overseas voters cannot apply online and must contact the electoral registration office. The Commission's page no longer mentions overseas voters, and says every applicant downloads the form and returns it, with an explanation and evidence, to the registration office, so the planner now says that.

### Wording

- The About and Privacy panels and the README said Safari, and any browser on an iPhone or iPad, may delete saved data "if you do not open the planner for 7 days". That could be read as 7 calendar days, so someone who did not open Safari at all for a week might think their plan was gone, or someone who opened the planner without using it might think it was safe. They now say "if you use the browser for 7 days without using the planner", which matches WebKit's rule: script-writable storage is deleted "after seven days of Safari use without user interaction on the site" ([WebKit, March 2020](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/)). Test 344 records the Privacy panel's new fingerprint, and its Last updated line stays December 2026.
- The Privacy and Disclaimer panels now end with "Last updated:" and the month and year their wording last changed: December 2026 for Privacy, which was rewritten in this release, and November 2026 for the Disclaimer, whose wording is the same as on the live site. It is written in words, like the footer and the changelogs, so nobody reads 12/2026 the wrong way round, and it is set by hand so that it only moves when the wording does.
- The About panel, and the three notices that open the checklist when a link cannot be read or when the planner has changed since a plan or link was made, now say "step-by-step questions" instead of "step-by-step wizard", as the usage guide and README already do. "Wizard" is jargon that people may not know.
- 11 step details ended with a sentence that only pointed at the links underneath, such as "The NI Direct links below have the details on what is needed and how to apply." The links are right below and already say where they go, so the sentences are gone. Sentences that add a fact are kept, such as which link has the separate forms, the open register or the prices, and so are the short pointers in step summaries, which show when the links are hidden.
- The Scotland and Northern Ireland birth certificate notes no longer start with "Only available if your birth was registered in Scotland" (or Northern Ireland). The checklist item is labelled with the Scottish or Northern Ireland birth certificate, and the note only shows for that region, so the opening sentence repeated the label.
- The two copies of the Safari 7-day paragraph, in About and Privacy, stay: test 349 checks that both panels have it, and each panel answers a different question.

### Code

- Safari, and any browser on an iPhone or iPad, now shows a yellow warning on the plan (`#storageTipBox`, from `storageTipHtml()`): "It looks like you're using an iPhone, which deletes your saved plan after 7 days of browsing elsewhere. Use **Copy link** and save the link somewhere private, so you can get your plan back." Until now the warning sat only in the About and Privacy panels, which most people never open. It names the device or browser so that it is clear the deletion comes from the browser, not the planner, and says "somewhere private" because anyone with the link can read the answers. It uses the yellow `--simultaneous` colours, like the save warning, because losing a plan is worse than what the blue tips cover. Every browser on iOS and iPadOS uses WebKit, and ITP has been on in all of them since iOS 14 ([WebKit, App-Bound Domains](https://webkit.org/blog/10882/app-bound-domains/)), so `storageExpiryDevice()` names "an iPad" for iPad in the user agent or a Mac user agent with `navigator.maxTouchPoints > 1` (an iPad asking for the desktop site), "an iPhone", "an iPod touch", or "the Safari browser" for Safari on a Mac (`Safari/` and `Version/` with no `Chrome/`, `Chromium/`, `Edg/`, `OPR/` or `Firefox/`). It names nothing, so no warning shows, when the planner is opened from the Home Screen or the Dock (`navigator.standalone` or `display-mode: standalone`), because WebKit never deletes a Home Screen web app's data ([WebKit, November 2020](https://webkit.org/blog/11338/cname-cloaking-and-web-privacy/)) and a WebKit engineer says web apps in the Dock on macOS have the same exemption ([WebKit bug 209563](https://bugs.webkit.org/show_bug.cgi?id=209563)). The warning sits between the official titles panel and the status box tip, is hidden when printing, and is not shown while saving is turned off, since nothing is saved then. Turning saving off removes it at once. Closing it saves `storageTipDismissed`, which joins `HIDDEN_TIP_KEYS` so Show hidden tips brings it back, but it is only counted in browsers that show it. Keeping the plan on the server instead, for example in a cookie set by a Cloudflare function, was considered and rejected, because the plan would then be sent to a server.
- The progress bar counted a step with its own list of items as the step plus each item, so the "Living proof" step for a GRC counted as 9 and a plain step as 1, and finishing the last item ticked the step as well and moved the count by two. `refreshPlan()` now leaves out any step whose items have their own boxes, so each item counts once. Test 352 checks this.
- Pressing Hide on a finished step reopened with Show now calls `holdScrollBottom()` before the step closes, like folding and the details boxes already did. At the bottom of the page it shrank the page at once, so the view, and the button just pressed, jumped. Test 351 checks this.
- Answering no to the disclaimer question in the step-by-step questions showed `#disclaimerKickout` on the start screen, but pressing Start here again or opening the checklist only hid `#ageKickout`, so the disclaimer message stayed above the questions or the checklist until Go back was pressed. `hideKickouts()` now hides both wherever one was hidden. Test 354 checks both messages with both ways of carrying on.
- "Do not save anything on this device for this visit" in Settings is now "Temporary visit", with its note saying first that nothing is saved on this device for the visit. The same option is now on the start screen, under the checklist link, as a small checkbox labelled only "Temporary visit" in a dashed box, the dashed edge hinting that the visit is not kept. Screen readers also hear "Nothing is saved on this device for this visit." It runs the same `toggleDisableSaving()`, so ticking it on the start screen also deletes anything already saved, such as `disclaimerSeen` from closing the disclaimer, and asks for a second tick if a plan is saved. `syncTempVisitBoxes()` keeps the two boxes in step. When ticked, the start screen box turns blue.
- In the Plan menu, Home and End now move to the first and last button, as keyboard users expect in a menu. The usage guide says so. Test 285 checks this.
- A plan is now kept in step between tabs. Before, each tab kept its own copy of the plan in memory and saved over whatever was there, so an older tab could replace a newer plan without a warning, and steps ticked in one plan could end up in another. Now a tab that shows the plan redraws it when the plan changes in another tab, and says so. A tab where answers are being edited keeps them, but warns that updating will replace the other tab's version, and offers Show the latest plan. A plan deleted in another tab is no longer left on screen.
- When opening a link would replace a newer plan on this device, Keep my plan is now the main button and comes first, so a quick click keeps the newer work.
- A new Settings panel, opened from ⚙ on the toolbar or Settings in the footer, holds every choice in one place: the theme, the / and ? shortcut, two new privacy options (do not save anything on this device for this visit, and delete all saved data), opening a plan from a pasted link without going online, and Download this page. The About, Privacy and usage guide panels link to it.
- The theme can now be set to match your device, as well as light or dark. Delete all saved data puts it back to matching your device and turns the / and ? shortcut back on.
- A saved copy of the page now says it does not update itself.
- Copy link in a saved copy of the page now makes a link to bemyself.uk instead of to the file.
- Print now opens a panel that can give the printout a neutral title, "Personal document checklist".
- Opening a shared link on a new device no longer opens the disclaimer on top of the age and disclaimer check, which links to it instead.
- The "Privacy policy recently updated" notice shows once more on Welcome back, because the Privacy panel has changed again.
- A plan opened from a shared link on a new device now opens when you press Open plan, after ticking both boxes, instead of as soon as the second box is ticked.
- If you have a saved plan, ticking "Do not save anything on this device for this visit" now asks you to tick again within 10 seconds, because it deletes your plan.
- The / and ? shortcut for the usage guide can be turned off, no longer opens over another panel, and never stops you typing / in a text box.
- The usage guide now describes the Settings button, and says what New plan, Reset progress and Print do now. For a shared device, it points to Delete all saved data, because New plan keeps your settings.
- The Privacy panel has been rewritten to be shorter. It now says a shared link does not expire, and that the host may record the address of an older ?p= or ?goal= link.
- The page now sets its own policy of not telling the sites it links to which page you came from, as the host already did, so a saved copy behaves the same way.
- The rainbow progress bar on the toolbar now slides its stripes on a separate layer. It looks the same, but the browser no longer redraws the bar on every frame while a plan is open, which used most of the page's work when it was otherwise idle.
- The rainbow border around "You've completed your action plan" now works the same way, so a finished plan no longer keeps the browser busy.
- The rainbow border around "You've completed your action plan" now draws its ring inside the banner's own edge, and the banner cuts the sliding layer off at that edge. It used to cut the layer with clip-path, which hides what is drawn but still counts it as part of the page. The layer is four times the banner's width and slides sideways, so a finished plan made the page wider and narrower on every frame, up to about 870 pixels at desktop width, and a sideways scroll bar flickered at the bottom of the window in Firefox and Chromium. This was fixed on the day the release went live.
- Links made with Copy link now include when the plan was last changed, to the minute. If you open one on a device that already has a plan, the planner shows when each plan was last changed and says which is newer, so you do not replace newer progress with an older link by mistake. Older links show no date. The Privacy panel says the link shows this time and that it is saved on your device.
- The community advice marker (`CN`, and the example in the usage guide) can now be tapped or clicked. It shows its reminder, `CN_TEXT`, in a small box under the marker, `#cnPop`, and announces it. Before, the reminder was only in the marker's `title`, which shows on hover with a mouse but never on a touchscreen. The marker stays out of the tab order, as screen readers already read its label, and its tappable area reaches 10 pixels past its edge. The box stays on screen on a 320 pixel phone, opens above the marker when there is no room below, shows above the usage guide, and closes on a second tap, a tap elsewhere, Escape, resizing, or a scroll that moves the marker. A scroll event that arrives after it opens without moving the marker, such as the end of the scroll a browser makes to bring the marker into view, leaves it open. A tap on the marker never ticks a box or opens a details box. The usage guide now says "You can tap or click the symbol to read this reminder" instead of "On a computer, you can hover over the symbol", and test 222 checks the new wording. Test 357 covers the rest.
- index.html is about 28 KB (6%) smaller and 124 lines shorter. Apart from the sentences removed under Wording, it has the same text, look and behaviour: 1,500 random plans and the whole page render exactly as before, apart from the attribute and wrapper changes below. The download barely changes, because the host already compresses the page and compression removes repeated text anyway; the gain is in the file that people and AI tools read, edit and split into parts.
- External links no longer carry `rel="noopener noreferrer"` (159 links). The page's `<meta name="referrer" content="no-referrer">` already keeps the referrer back, and browsers have treated `target="_blank"` as `noopener` since 2021, years before the newest features the page already needs, such as `:has()`.
- 22 paragraphs and links that appeared word for word in two to six steps are now written once, as constants just above `SERVICES` (`LINK_DVLA_ID`, `GRC_REPORT_1`, `IEPASS_NAME_EVIDENCE` and so on), like the existing `HR_LINKS` and `DVLA_ID_DOCS`. Each `href` is still written out in full, so test 237 and the link checks still see every URL.
- `SERVICES` entries no longer each repeat their own `<div id="svc_detail_KEY" class="svc-detail">` wrapper. The plan adds it when it builds the services step, so the ids and classes in the plan are unchanged.
- The seven dialogs had the same Quick exit and Close buttons written out in each. Each `.dialog-header-actions` is now empty in the markup and the script fills it with the one copy as soon as it starts, before any dialog can open. Close keeps `autofocus`.
- `buildSharedPlan()` built a step's `<section>` in four places. They now share `phaseOpen()` and `emitPhase()`, and the output is the same down to the spaces.
- The "link out of date", "link incomplete" and "link from an older version" notices repeated the same seven lines; they now call `showOutdatedNotice(title, text)`. `handleUrlLoad()` cleared the address twice in a row, and now does it once.
- Every `document.getElementById()` now uses the existing `gel()` helper.
- The checklist wrote out its 26 radio options and 13 service checkboxes by hand, though `questions` and `SERVICES` already hold the same labels and values. They are now added from those when the script starts: each radio group's question names its ids in `chkIds` and its fieldset in `chkWrap`, and `CHK_REQUIRED_GROUPS` is built from the same questions instead of its own list. Ids, names, values and labels are unchanged, the page's markup after loading is the same as before, and every checklist box sits in the same place. A new service or answer option now only needs adding once.
- `copyShareableLink()` and `loadUrlParams()` each mapped the same 16 yes or no link fields by hand. Both now use one table, `SHARE_FLAGS`. Links mean exactly what they did: for 600 random sets of answers the new code writes the same link fields as the old, and for 600 random links, including broken ones, it loads the same answers. Only the order of the fields inside a new link changes, which nothing reads.
- Four tips (titles, status boxes, Safari storage, time and costs) each had a dismiss function that did the same four things. They now share one action, `dismissTip`, with the tip's name in `data-arg`; the storage keys are unchanged, so tips already hidden stay hidden. The wizard edit tip and the checklist note work differently (they hide rather than remove, and refresh nothing), so they keep their own functions.
- `placeItem()` and `placePhase()` share the four calls that follow a move, as `settleMove()`.
- `finalStepMeta()` and `dualRouteMeta()` built the same opening for the GRC step; both now start from `grcBaseIntro()`.
- The services step wrote out its own copy of `subItem()`'s markup; it now calls `subItem()`.
- `handleUrlLoad()` ran the same four calls in both branches; they now run once, before the branch.
- `NOTES.dwpNI` was the same text as `NOTES.dwp` and is gone; the Northern Ireland question and checklist note use `NOTES.dwp`.
- Four more paragraphs that appeared word for word in two steps are now constants: `NEWGP_NAME_ON_FILE`, `DVLA_INTRO_MX`, `FIRSTDOC_NOT_LICENCE` (placed after `FIRST_DOC_QUICKEST`, which it uses) and `HR_VOLUNTEERS`.

### Layout

- The notices about older links, and the new notice about another tab, no longer have the extra 28 pixels above them that every box in the plan has. They sat further from the toolbar than anything else.
- Settings now lists the theme first, then the privacy options, opening a plan from a link and using the planner offline, then the keyboard shortcut, with deleting saved data last.
- The screen that asks before a link replaces your saved plan is now headed "Open the plan in this link?", because the link is often your own from another device.
- A Quick exit skip link now comes straight after Skip to main content, so you can leave with one Tab and Enter.
- Footer links and other controls that open a panel are now buttons, checklist section titles are headings, and each tip's close button says which tip it closes.
- The footer licence icon now shows the NoDerivatives symbol.
- The theme button on the toolbar is replaced by a ⚙ Settings button, drawn in the text colour like the ? button.
- Copy link now shows "Link copied" under the toolbar for a few seconds. On a phone, the Plan menu closed and hid the only sign that it had worked.
- On Welcome back, Recent changes is now a small link under the buttons, saying it opens GitHub in a new tab, rather than a button as large as New plan.
- Documents in a step's list, and the services in the services step, now sit closer together, and a label that runs onto two lines keeps its lines together.
- When the Disclaimer opens by itself, on your first visit or when you start a new plan, it now has a Continue button under its first sentence, so you can close it without reaching for the top corner. Opened from the footer, it closes with ✕ like the other panels.
- Button names mentioned in the About, Usage guide, Privacy and Settings panels are now in bold, as the usage guide already showed them.
- In Settings, "See About for how to use it" now links to the part of About on using the planner offline.
- The Download this page and Delete all saved data buttons are now centred.
- The second step's stripe in light mode is now a lighter pink, so it no longer looks like a red warning.
- The text of each item in your plan now starts under its tick box instead of being indented, with a thin line between items. On a phone, the step sections have less padding at the sides, so the text has more room.
- "Your next step" is now a tab in the top-left corner of the step, in the colour of that step's border, and the step gets a top edge in the same colour. The arrow has gone.
- The outline that pulses around your next item is now in the colour of its step.
- When you finish a step, its "Your next step" tab fades away as the finished item folds up, then slides into the next step. With reduced motion turned on, it moves without animating.
- On a tablet or computer, there is more space between an item's title and its text.
- Delete all saved data now has its own section at the bottom of Settings, away from "Do not save anything on this device for this visit", and is shown in red.
- In the deed poll step, "What if an organisation refuses?" now sits on its own line, with the answer starting underneath, so the question is easier to spot.
- The "What if an organisation refuses?" part of the deed poll step, and the details of a service when you choose only one, are no longer indented.
- On Welcome back and the "may be out of date" screen, New plan no longer makes the buttons taller when it asks you to confirm. Its width was fixed for the countdown, so "Confirm? · 4s" wrapped onto two lines and the row grew taller. The countdown now stays on one line, with the narrower side padding the toolbar's countdown uses, and the button is held at least as wide and as tall as before instead of at a fixed width, so it gets wider only if the text needs it. Letting it simply grow would have pushed it below Continue at some phone widths, such as 402 pixels, and the page would then have got shorter again when the countdown ended. Delete all saved data in Settings uses the same minimum size, which changes nothing for it.
- Each step's time now sits at the right of the step's header on wider screens, instead of straight after the step name, so the name has room. The step name now fills the free space in the header, which pushes the time to the right edge, in line with the Show buttons below it. When the two do not fit on one line, as on phones, the time still goes under the step name on the left, as before.
- Icons are now drawn instead of colour emoji: New plan, Edit answers, Reset progress, Reorder, Copy link, Print, Settings, the Plan menu, Back to start, Switch view, the clock on times and on steps in progress, the light bulb on tips, ⚠ on warnings, the download button and the arrow in front of guidance links. Each is a `<span class="ic">` hidden from screen readers, drawn as an SVG mask over the text colour, so it follows the theme, forced colours and print, and looks the same on every device. Reset progress is now two curved arrows instead of a broom, and steps in progress show the same clock as the time estimates instead of an hourglass. Quick exit keeps its colour ⚠️ on purpose, and the all-done banner keeps 🎉. The costs heading uses £ instead of a money bag. The guidance link arrow comes from `.links::before` instead of a 🔗 in each of 135 links, which keeps the page about 3.5 KB larger rather than 10 KB.
- The Settings button's cog has teeth, so it does not look like a sun, which could be read as a light mode button.
- Every banner now matches the "Your next step" tab: a tab in the top-left corner holding its icon, and a 5 pixel top edge, both in the banner's colour. This covers the tips, the warnings (the save warning, the older link notices, the shared link notice, the Safari warning), the notice about another tab, and the red messages that ask you to answer a question. A banner gets the `banner` class and an icon class such as `ic-warn`, which sets `--ic` on the banner itself. `.banner::before` draws the tab and `.banner::after` draws the icon, so the icon no longer sits in the text and messages set from script need no icon of their own. The red messages lose their 3 pixel border all round for the same left and top edges, and their text starts beside the tab rather than under it, so they are no taller than before and still fit below the toolbar with their question on a small phone (test 210). The close button is now a matching tab in the top-right corner, its hit area widened past its edges, and on the time and titles boxes it is a grey tab. The tips that shared a long inline style now use `.tip-banner`.
- The "Estimated time and costs" and titles boxes no longer show a ▶ arrow. Their heading ends in a Show or Hide button like a step's, drawn by `.fold-pill` from the box's open state. It is part of the heading, which is still the `<summary>` that opens the box, so screen readers hear it as before.
- The checklist's "2. Your current documents" section has a line under its heading, `#docsSectionNote`: "Tick a box only if you already have it or it is already updated." Sections 1, 3 and 4 ask what you need, while the boxes in section 2 are for what you already have, and only the NHS and HMRC boxes said so, under their own labels. The line is in the note colour, and the section's fieldset points `aria-describedby` at it, so a screen reader reads it on entering the section. Test 356 checks its wording, its place between the heading and the first box, and that no other section has one.
- Step cards (`section.phase[data-phase-key]`) now have a 1 pixel outline in `--border` on screen, like the tips, the checklist questions and the toolbar, with the 5 pixel left edge still in the step's colour. The next step's top edge was a 5 pixel inset shadow; it is now its 1 pixel top border in the step's colour plus a 4 pixel shadow, so it stays 5 pixels and the grey outline does not cross it. The top border colour fades in and out with the shadow when "Your next step" moves, and the "Your next step" tab moves up 1 pixel to cover the top border, so it still sits in the corner (test 330). Print is unchanged. Test 358.
- The sticky "Update my action plan" bar in the checklist (`#checklistStickyBar`) had no background, so the answers scrolling under it showed through around the button. It now has the page colour, faded in over its top 12 pixels. Test 358.
- On screens 600 pixels wide or less, the header pause button (`#heroMotionBtn`) is 44 pixels square instead of 36, the same as the toolbar buttons there, and lines up with them. The heading already leaves room for it. Test 358.
- The start screen hides the toolbar's **?** button (`body.start-active #helpBtn`), as **How do I use it?** sits beside it and opens the same usage guide. It is back as soon as you leave the start screen. Tests 57 and 95 now check that it is hidden there, that How do I use it? opens the guide, and that the toolbar's arrow-key order on a phone starts at Settings. Tests 156 and 226, which read the usage guide, open it with How do I use it?.
- On a computer, a toolbar button's name now slides out in 0.15 seconds when you hover over or focus it, instead of half a second (`.ub-label` transitions). The button still widens and moves the buttons beside it, but only for a moment, so a button you are heading for is far less likely to move out from under the pointer. Showing every name all the time would need about 180 pixels more than the toolbar has even on a wide screen, and tooltips were turned down. Test 359.
- Every ✕ is now the same grey tab (`--border` with the text colour), as on the time and titles boxes, instead of a tab in each banner's colour. On a banner it hangs 5 pixels down, just under the coloured top edge, so the edge runs the full width. Its hover keeps the grey at 85% opacity. Tests 217 and 218 now check the grey, and that a banner's ✕ starts under the edge, and test 353 expects the ✕ 5 pixels down and not in the banner's colour.
- Links with no colour of their own, such as **Recent changes** on the "out of date" and "older version" screens, which are `.phase.simul` boxes with no link rule, were left in the browser's own colours. A visited one turned dark purple, which was hard to read in dark mode. A `:where(a)` rule now gives every link `--primary`, visited or not. It has no specificity, so every existing link rule still wins. Test 360 checks the colour, that no link is left in the browser's colours, and that the rule is there, as a page cannot read back a visited link's colour.
- 32 notes had inline styles repeating the `.note` rule. 30 lose them, and the 2 with a wider gap keep only `margin-top:6px`, so in print they now use the same grey as every other note. 29 dialog headings carried the same two inline styles: `.dialog-body h3` now draws the dividing line, and `.dialog-body>h3:first-child` keeps the first heading tight. Three CSS rules lost declarations that a later rule always overrode. On screen nothing looks different. The seven dialog titles' inline style moved to `.dialog-header h2`. The `.phase-0` to `.phase-3` border colour rules were dead: on screen `section.phase[data-phase-key]` draws the border from `--pc`, and in print the print rules win, so they are gone. So are the `div.locked` and `.checkbox-item.locked` rules, since only the question options (`.option.locked`) are ever locked. Computed styles of every step card, dialog heading, note, checkbox and option are the same as before on screen and in print, in light and dark mode.

### Infrastructure

- Test 315 now checks the corrected Privacy panel wording.
- Test 349 checks which browsers show the warning, its wording and colours, that it is not shown from the Home Screen, that it can be closed, stays closed and comes back with Show hidden tips, that turning saving off removes it, and the corrected wording in the About and Privacy panels and the README.
- Test 354 is new.
- Tests 351 and 352 are new, and test 285 now checks Home and End in the Plan menu.
- Test 353 checks the banner tabs, the close tabs in the top-right corner, and Show and Hide on the time and titles boxes. Tests 217 and 218 now measure the area of a ✕ that can be tapped, which is still at least 40 by 40 pixels, rather than the tab drawn inside it, and check that each ✕ is in the colour of its own box, including under the mouse.
- Test 350 checks that the only colour emoji left are Quick exit's ⚠️ and the two 🎉, and that every drawn icon is hidden from screen readers, drawn from an SVG mask in the text colour, and printed.
- The project is now licensed under CC BY-NC-ND 4.0, so it can be shared unchanged for non-commercial purposes, but changed versions cannot be shared.
- Added SECURITY.md, which explains how to report a security problem privately, and linked it from the bug report template.
- The source page check now counts an error page as a failed check, checks a page once when SOURCES.md links to two parts of it, and keeps the last good copy of a page it could not fetch when it writes new snapshots.
- The schema version workflow no longer runs twice at once.
- The GOV.UK source date check now reads an entry in SOURCES.md correctly when its lines are in a different order, such as a Note after Last verified, and reads and writes its files as UTF-8. Its self-test covers the reordered case.
- The changelog is now two files. CHANGELOG.md, which Recent changes links to, is a short, casual summary of what people using the planner would notice, under three headings: ⚠️ Government or policy changes, Guidance and The website. Every earlier release was rewritten that way. This file, CHANGELOG-TECHNICAL.md, keeps the full record, unchanged, so the reasons behind each change are still recorded now that code carries no comments. Test 254 checks both files' release lists, that they hold the same releases, and that the short one uses only its three headings. The README, CONTRIBUTING.md, SOURCES.md and the link check now name both.
- The broken link check now opens an issue when it finds a broken link. The lychee step failed by default whenever a link was broken, which skipped the steps that open or comment on the issue, so the job failed on 1 October, 4 October, 1 November, 1 December and 15 December 2026 without ever reporting the broken NI Direct gender recognition link. The step now runs with `fail: false`, and the issue is the signal, as in the other checks.
- Test 250 now pins the clock to 15 January 2027 with `beforePrivacyUpdateEnds()` before it checks that the privacy update notice shows. Without it, the test would fail on every run from 1 February 2027, when the notice expires, whatever the change being tested. Its last check, that the notice stops showing after that date, is unchanged.
- CONTRIBUTING.md now gives the current number of tests, the current line ranges and size of index.html, and fixes two broken sentences.
- The licence paragraph at the top of CHANGELOG.md's December 2026 section no longer says twice that changed versions cannot be shared.
- The project's own planner-2g7.pages.dev address now redirects to bemyself.uk, keeping the path and query string, through a Bulk Redirect in Cloudflare. It served the whole site without the security headers bemyself.uk sends, so another site could show it in a frame, and it was a second public copy of the planner. The redirect does not include subdomains, so preview deployments and the preview branch stay behind Cloudflare Access. CONTRIBUTING.md records it with the other settings that live outside this repository.
- Six sources were checked again against their pages, and their Last verified dates moved to 20 December 2026: the Welsh Gender Service update page, the EU Settlement Scheme gender identity guidance, the Irish passport fees and gender recognition (born abroad) pages, the GOV.UK list of medical practitioners, and the Electoral Commission's guidance for electoral registration officers on anonymous applications. Each now has a Note naming the planner wording it supports. The Irish gender recognition Note said the planner describes the Irish GRC as only for people living in the Republic, which it no longer does, and the medical practitioners entry is now named after the publication's own title, as the planner's link already was. The Electoral Commission's register to vote anonymously page keeps its date, because the copy checked did not show its statement that overseas voters cannot apply online.
- Test 343 checks that New plan on Welcome back keeps its height and its row while it asks you to confirm, and that the page does not get shorter when the countdown ends, at 402 pixels and at 1280 pixels wide.
- The Electoral Commission's Register to vote anonymously page was checked again and its Last verified date moved to 20 December 2026. Its Note now quotes what the page says about returning the form, and names the planner wording it supports.
- Test 344 checks that the Privacy and Disclaimer panels end with a Last updated line, and that the line goes with the wording above it.
- Test 345 checks that each step's time sits at the right edge of its header at 1280 pixels, and under the step name, lined up on the left, at 320 pixels.
- Test 346 checks that a finished plan never makes the page wider than the window in any frame, at 1280, 390 and 320 pixels. Test 340 now checks that the banner cuts the layer off itself with overflow hidden, and leaves its outer 3 pixels as the ring, instead of checking for the clip-path that caused the problem.
- Test 347 checks the order of the buttons on the replace screen. Test 348 opens the plan in two tabs and checks that a change in one shows in the other, that answers being edited are kept and warned about, and that a deleted plan is not left on screen.
- Test 361 opens a link with every yes or no field true, then every field false, and checks that each sets the answer it has always meant and comes back the same in a link copied from the plan. It fails if a field is renamed or pointed at a different answer, even when the writing and reading sides change together.

## [November 2026]

**Every saved plan and shared link made before this update will show "Your action plan may be out of date" once.** That is because plans can now have a new step, "A document in your new name". Check your answers once, and the message will not come back until a later change could affect your plan.

### Information

- The waiting list note for adult gender services in England now uses the service's own name, the Gender National Referral Support Service (GNRSS).
- The England screening note now says that if you have a cervix and your GP record does not say female, NHS England guidance says your GP practice can opt you in to cervical screening invitations.
- The work step now says that if you hold national security vetting clearance, you must tell United Kingdom Security Vetting (UKSV) about a change of name, but not about a gender change.
- The work step now says that HMRC's more detailed guide for employers links a gender change on payroll to a GRC or new birth certificate, so some employers may ask to see one.
- The UK passport step now explains what HM Passport Office asks for if you have changed your name more than once: evidence for each change, linking your new name back to your last passport or your birth certificate, or a statutory declaration covering all your names if you do not have evidence of every change.
- The deed poll steps now say what GOV.UK says: some organisations, such as some banks, mobile phone companies or energy providers, may only accept an enrolled deed poll, so check before you rely on one. The Scotland and Northern Ireland steps no longer say an unenrolled deed poll is equally valid or accepted by most organisations, which no official source says, and the Scotland step now marks the point that statutory declarations are more common there as community advice.
- The GRC introduction now says what GOV.UK says: you do not need a GRC to update your driving licence, passport, medical or employment records, or bank account; you can apply without having had any surgery or treatment; and a GRC does not change your legal status as the father or mother of a child. It also now says a GRC lets you update a marriage or civil partnership certificate registered in the UK, rather than that the certificate will change.
- The Irish passport step for people born in Northern Ireland no longer says an Irish Gender Recognition Certificate does not apply to anyone living in Northern Ireland or Great Britain. It now says you may be eligible if your birth, adoption or foreign birth is registered in the Republic of Ireland, wherever you live, and that otherwise you would generally need to live in the Republic.
- The Scotland screening note now follows NHS Inform: if you changed your CHI number to reflect your gender after 14 June 2015, you should still be invited automatically for the screening your body needs, and may also be invited for some you do not need. If you changed it on or before that date, or moved to Scotland from elsewhere, including England and Wales, you may not be invited, and the note says who to contact.
- For people living outside the UK, the name-change step now links to the standard letters British embassies publish for some countries, which explain to local authorities that UK law allows a change of name.
- Added a step called "A document in your new name" for anyone changing their name who needs to update a driving licence in England, Scotland or Wales, or a UK passport. The DVLA and HM Passport Office both ask for one document that already shows your new name, as well as your deed poll or statutory declaration, so someone who has only just made their deed poll may have nothing to send yet. Rather than repeat which documents count, the step points to the list in the driving licence step and to HMPO's guidance. It says the DVLA also needs the document to be issued after your deed poll and your current licence, and comes first in its group so you can sort it out before you apply. It is not shown if you are only changing your gender marker, if your licence is from the DVA in Northern Ireland, for an Irish passport, or for a UK passport when you are changing your name and gender marker and already have a Gender Recognition Certificate.
- If you already have a Gender Recognition Certificate, the UK passport step now says first what HM Passport Office needs instead: your GRC, or a birth certificate issued in your new gender with a letter explaining the change, and your full birth certificate too for a first passport if your GRC is interim. It leaves out the medical letter and the evidence of use it does not usually ask for, and says that if you apply in a name that is not the one on your GRC, HMPO asks for evidence of your change of name. It also leaves out the section for 16 and 17 year olds, since you must be 18 or over to have a GRC.
- The GRC question, the GRC step titles, and the notes about already having a GRC or needing one for a birth certificate now say "UK GRC" or "UK Gender Recognition Certificate", so it is clear a certificate from another country is not what they mean. The GRC question's note now explains that a shorter route to a UK GRC exists for countries on GOV.UK's approved list, and that Ireland is not on it, so an Irish Gender Recognition Certificate does not give you the shorter route.
- Corrected the GRC introduction, which said that if your gender is recognised in an approved country you "still need a UK GRC for it to be recognised here". GOV.UK does not say that. It now says only what GOV.UK does: that you can apply for a UK GRC through a shorter route without the medical reports, and that Ireland is not on the list.
- The Gender Recognition Certificate step's long introduction, on what a GRC does, marriage and civil partnership, benefits and the minimum age, is now in its own "More information" box at the top of the step. One sentence above it says which of these it covers for your plan, so the steps themselves are no longer pushed down the page.

### Wording

- The Privacy panel, the "What is this?" panel and the README no longer say that no personal information is collected. They now say that the planner sends nothing you enter to a server and has no analytics or tracking, that like any website the host receives technical information such as your IP address, and that the host's security measures can change at any time without notice.
- The privacy wording now explains that a shared link is not encrypted, so anyone with it can read your answers, and which links send your answers to the host. It also says that New plan keeps a note that you have seen the disclaimer, as well as your light or dark mode choice, and that quick exit does not delete your saved plan, your browser history, anything you have copied, or links you have shared.
- The planner no longer says that every process for people under 16 needs parental consent. It now says those processes can be different, and may involve parental responsibility, consent or other requirements depending on the document.

### Code

- New shared plan links carry your answers after a # in the web address instead of after a ?. Browsers do not send the part after a # to the website's host, so opening a new link no longer sends your answers to the host. The answers are still not encrypted, so anyone with the link can read them. Older links still open as before.
- When you open a shared link, the planner now removes your answers from the address bar straight away, before it asks you to confirm your age, so they do not stay in the address bar or in that page's history entry. If you reload the page before the plan opens, open the link again.
- A shared link that cannot be read, for example because it was cut short when it was copied, no longer offers to replace your saved plan. The planner now says the link could not be read and keeps your plan. A link with an unexpected value can no longer leave the page blank.
- Pasting a shared link into a tab that already has the planner open now opens the shared plan.
- Until the end of January 2027, the welcome back screen shows a short notice that the privacy information has been updated, linking to the Privacy panel. It goes away for good when you dismiss it.
- The usage guide now also opens when you press / on its own, so you no longer need to hold Shift to type a question mark.
- A new "Change order" button in the toolbar shows the arrows and drag handles for moving steps and groups. They are hidden the rest of the time, so they no longer appear beside every step, and they are out of the way of the Tab key until you need them. While it is on, a bar above your plan says so, and has a "Back to suggested order" button once you have moved something and a Done button. This replaces the separate "Reset order" button in the toolbar.
- Removed Focus mode, since steps you finish now fold down to their title instead. Shared links made while Focus mode was on still open normally. Screen readers still hear when you finish every step in a group, which only Focus mode used to announce.
- In "Documents and services", "Services to update" now comes before the driving licence, since a bill or statement from one of those services can be the document the DVLA asks for.

### Layout

- The Privacy and Disclaimer panels now split their sections with headings and a line above each, like the other panels. Screen readers can now jump between those sections too.
- The image shown when someone shares a link to the planner now matches the new title box: the title box, with its streamers and glass panels, and the four labels, over streamers in all the colours of the transgender and non-binary flags. Its description for screen readers says so.
- On smaller screens, when the action plan buttons do not fit on one row, they now show as a menu under a ☰ button instead, so the toolbar takes up a single row. Each item in the menu has its name written next to it, and Change order has a switch that shows when it is on, and is easy to see when it is off too. Screen readers hear the menu as a group called Plan actions. Reset progress and New plan still ask you to confirm, and the menu stays open while they do. The usage guide and the "What is this?" panel say so.
- Each step in your plan now shows just its status box and title on the first line. Its difficulty and cost have moved to the top of its "More information" section.
- Each step title now lines up with the middle of its status box, including titles that wrap onto two lines on a phone.
- A step you mark as done or not needed now folds down to its title, with a Show button to open it again. The Show button looks like the planner's other buttons and is as tall as the status box, so it is easy to tap. You can also tap or click the title of a folded step to open it. The step waits a moment, so you see the tick, then slides closed, and its Show button appears once it has closed. A finished step you have opened stays open while you change its sub-items. When a step folds at the bottom of the page, the page keeps its height until you have scrolled up about a screen, so the view does not jump and the toolbar does not flicker or go blank. Anywhere else, folding a step or closing a box never makes the page longer, not even for a moment. Printed plans still show every step in full.
- "More information" boxes, "Estimated time and costs" and "Did you know about titles?" now slide open and closed. If your device is set to reduce motion, they open and close at once, and finished steps fold at once.
- "Estimated time and costs" now starts closed, so your plan comes first.
- The last step in each group no longer leaves extra space below it, whether it is open or folded.
- If you close "Estimated time and costs", "Did you know about titles?" or the tip about the status boxes, a "Show hidden tips" button at the top of your plan now brings them back, keeping your plan and progress. Before, only starting a new plan did. The usage guide says so.
- When you finish every step, the "Estimated time and costs" and "Did you know about titles?" boxes now disappear completely. Their close buttons used to be left behind, stacked on top of the next tip.
- The rainbow on the progress bar, and the rainbow border shown when you finish your plan, now travel the same way as the streamers in the title box. They used to always move right to left.
- The box at the top of the page with the title now has streamers in the transgender and non-binary flag colours drifting across it, as if carried on a gentle wind. Each time the page loads they take a new random pattern and direction. In light mode they drift over a light background, and in dark mode over a dark one. The title and the line under it each sit on their own frosted glass panel, so they stay easy to read.
- When you finish every step in your plan, the streamers now escape from the title box and drift around the page for 12 seconds, then fade away and drift back into the title box. If the title box is scrolled out of view, they come out from the toolbar instead. They fly over the toolbar rather than behind it, and stay on screen the whole time. This replaces the confetti. It starts once your plan has stayed finished for a second and a half, so clicking through the statuses of your last step does not set it off. It plays only when you finish your last step yourself, not when you open a finished plan again or put it back in its suggested order. A tap, a click or a key press ends it straight away, but scrolling with a mouse wheel, a finger or the scroll keys does not, and it does not play if your device is set to reduce motion.
- A pause button in the corner of the title box stops and restarts the streamers. If your device is set to reduce motion, the streamers stay still and the pause button is not shown. The streamers also stop while the title box is scrolled out of view, are hidden when your device uses high contrast colours, and are not printed.

### Infrastructure

- The source text report now shows each changed line before and after, says which words changed, and folds away changes that are only punctuation, spacing or capitals.
- The two Python scripts that check sources and linked domains no longer carry comments, and the workflows no longer note a version beside each pinned action. The issue templates' reminder that issues are public is now plain text instead of a hidden comment, so it also stays in the posted issue unless you delete it. What the scripts' comments explained is now in CONTRIBUTING.md.
- A new test checks that no file in the repository uses an em dash or an en dash, and the three that did no longer do.
- Added tests for the changes above, including new and older shared links, links that cannot be read, a link pasted into an open tab, and what New plan keeps.
- This changelog now starts with a list of releases that links to each one, and a test checks that the list matches the release headings.
- Tidied the test suite. Tests that checked the same thing from different angles are combined, keeping every check they made (275 tests became 253, with the same 1,340 assertions). Each group's tests are now in number order, tests sit in the group they belong to, and a new group holds the folding, Plan menu and motion tests. The two tests that shared the number 105 now have their own numbers. Test numbers are otherwise unchanged.
- Fixed a test of shared links that failed now and then when the computer was busy: if saved data was lost on reload, the link opened on the age check, which the test never answered.
- Fixed a test of unreadable shared links that failed now and then for the same reason: once the browser lost the saved age check, every retry opened on the age check. Each retry now saves it again first.
- Added tests for the streamers: that they move and the pause button stops and restarts them, that they stay still when your device is set to reduce motion, that the title and the line under it stay readable over them in light and dark mode, that they stop while the title box is out of view, and that they are left out when printing. Test 97 now also checks that pressing Tab after the skip link reaches the pause button before the toolbar.
- Added tests that finishing your plan starts the celebration, that the streamers stay on screen and it ends by itself after 12 seconds with the streamers coming back to the title box, that it waits until the plan has stayed finished, that the streamers leave from the title box when it is in view and from behind the toolbar when it is not, that a tap or a key press ends it early, and that it does not play when your device is set to reduce motion.
- Added tests that the celebration does not replay when a finished plan is opened again or put back in order, and that a name-only plan keeps the passport in "A document in your new name" when the GRC question was answered under an earlier goal. Added tests that the Show button matches the other buttons, that the last step in a group leaves no extra space below it, that the Change order switch is easy to see when off in light and dark mode, and that folding a step or closing a box away from the bottom of the page never makes it longer. The tests for showing hidden tips and for boxes never making the page longer now sit in the folding, Plan menu and motion group, in number order.
- The script that makes the link preview image now draws the streamer background itself and shows the title box's own streamers, from fixed starting points, so the image comes out the same each time it is made.
- Added a favicon.ico file at the site root, made from the planner's own icon, for search engines that do not use the icon built into the page. The page itself does not load it, so the planner still works offline as a single file. A new script remakes it from the page's icon, and a test checks the two match.

## [October 2026 /2]

**Every saved plan and shared link made before this update will show "Your action plan may be out of date" once.** That is because the visa question now has an answer for Irish citizens, who get a step for their Irish passport instead of a UK passport. Check your answers once, and the message will not come back until a later change could affect your plan.

### Information

- Irish citizens living in the UK can now say so in the visa question. They get a step for their Irish passport, based on the Passport Service's requirements, instead of the UK passport step.
- The quick exit help now says that quick exit does not delete your saved plan, and suggests a private window on a shared device.
- On a plan for changing only your gender marker, the GRC paperwork list now says that name-change documents are only needed if you have changed your name.

### Code

- The page's security policy now allows only the page's own two scripts to run.

### Infrastructure

- The workflow token that can commit to main is now kept away from jobs that run outside code, such as installed packages and the pages the source check opens.
- Workflows now have read-only access by default.
- A new scheduled check looks for linked websites whose domains have lapsed, are about to be deleted, or were registered in the last year, so the planner does not keep sending people to a domain that may have changed hands.
- The issue templates now remind people that issues are public.

## [October 2026 /1]

**Every saved plan and shared link made before this update will show "Your action plan may be out of date" once.** That is because criminal record checks are now asked about for everyone in the UK, not only people with work records to update; people living outside the UK are now asked about UK benefits and can add the electoral register; and people changing only their gender marker now get a different first step. Check your answers once, and the message will not come back until a later change could affect your plan.

### Information

- The birth certificate step now follows where your birth was registered, not where you live. Someone born in Scotland and living in England was told the General Register Office would contact them, and the other way round. The step also no longer says a new birth certificate is free: GOV.UK says there is an additional charge, and in Northern Ireland a short certificate is issued free of charge.
- Corrected the passport consent note for 16 and 17 year olds. It said a court order was needed where there are safeguarding concerns. Instead, HM Passport Office asks for evidence and gets advice from its safeguarding team. The note now lists every exception it considers.
- The passport step now says that a gender marker change without a GRC also needs evidence that you use your name and gender for all purposes, that someone who knows you may be asked to confirm your identity, and that HM Passport Office phones you if you note a non-binary identity.
- The Irish passport step's rule on when your two years of proof start again now matches the Passport Service, which also does not accept a deed poll to change the name on an Irish passport. The Irish passport is now shown as a medium cost.
- The GRC steps said you may not need a GRC if your gender is legally recognised in another country. You still do, but you can use a shorter overseas route. Added what the medical reports must include, that the name on a GRC cannot be changed after it is issued, and that a GRC can change your entitlement to some benefits and pensions, including your partner's. Northern Ireland residents now see the note on marriage, civil partnership and interim GRCs, and the Northern Ireland introduction no longer refers to anti-discrimination law.
- People changing only their gender marker now get a statutory declaration as their first step, instead of a name-change document, and work guidance that says employers can update payroll records once you tell them you have changed gender.
- The driving licence step now lists every document GOV.UK accepts as the extra document showing your name, including a UK passport number, and says the document must still be valid. It also now says that a gender-only change made with a deed poll or statutory declaration needs this extra document too.
- The DBS step now covers basic checks and the DBS Update Service, and marks allowing a few days' notice as community advice. The Disclosure Scotland step now uses the current disclosure levels, says the process is only needed when your employer countersigns your application, explains the male or female choice on the form, and covers the duty for PVG scheme members to report a change within 3 months. The AccessNI step now says a certificate cannot move from one role to another, and marks the advice to make contact before applying as community advice.
- England's NHS step now says a new NHS number cannot be undone. Wales has its own NHS step, since the guidance written for NHS England does not apply there. The Northern Ireland new GP step no longer promises your correct gender marker from the start.
- People living outside the UK now get guidance on registering to vote as an overseas voter and on UK benefits and State Pension, and their first step explains that a permanent resident overseas cannot use a deed poll.
- The HMRC summaries for name-only and name-and-gender plans, and the name-only detail, now mark the advice about restricting access to your records as community advice. Also corrected who can register anonymously on the electoral register, the eVisa guidance, and the credit reference agencies guidance, and added the HM Land Registry note that your previous name stays in earlier editions of the register (it was described in July but missing from the planner). Smaller corrections: Employment and Support Allowance, Council Tax Reduction, hereditary titles, Pearson for BTECs, and how the DVA compares with the DVLA.

### Wording

- The Privacy panel, the "What is this?" panel, and the README now say that a shared plan link holds your answers in its web address, so they reach the website's host when the link is opened.
- The planner now says more clearly who it is for: anyone aged 16 or over updating UK documents they hold, including people living abroad and people planning to move to the UK.
- New page title and description for search results and link previews, and the line under the site title is now part of the main heading. The "What is this?" panel has a new "What does it cover?" section.
- The usage guide now explains that the help shortcut is the question mark, typed with Shift on most keyboards. The shortcut no longer reacts when Ctrl, Alt or Cmd is held.
- The usage guide now says you can hover over the community advice symbol on a computer. It used to tell everyone to hover, which you cannot do on a phone.

### Code

- Quick exit: the "Skip to main content" link no longer adds a step to your browser history, so pressing Back after a quick exit does not bring the planner back. Pressing Esc twice within a second now leaves even while a panel is open, but not if you press another key or click in between. Every panel now has its own Quick exit button, since the one on the toolbar cannot be reached while a panel is open.
- A step that holds a list, such as the services to update or the GRC evidence, now shows "in progress" as soon as anything in it is started. Clicking the step changes the whole list, but no longer undoes items you have already finished.
- Criminal record checks are now asked about for everyone living in the UK, not only people with work records to update.
- Nothing in the checklist is chosen for you any more. It used to start with some answers already selected, such as England, and "No" for work records and a GRC, which were easy to miss. If a question is left unanswered, "Show my action plan" takes you to it and asks you to choose an answer.
- Screen readers now hear the question or section you are on from the progress bar, no longer hear the usage guide's badge labels twice, and every panel can be scrolled with the keyboard.
- Switching from the checklist to the step-by-step view now starts at the first question you have not answered, and a plan is never built while a question is unanswered. Before, it could skip questions and leave steps such as your driving licence and passport out of your plan.
- When you press "Show my action plan" with a question unanswered, the message now appears under the question itself, and on small screens the question and its first option stay in view.
- Screen readers no longer hear an old checklist position from the progress bar when a plan has nothing left to track.

### Layout

- On a phone, the plan toolbar's buttons now wrap onto another row instead of being squashed or hidden.
- Links in panels now use the site's link colour. In dark mode they were hard to read.
- Shared links now show a wide preview image with the site's title and tagline, and the labels UK specific, Free and private, No tracking and No sign-up, over the transgender and non-binary pride flags.
- The step-by-step view's Back button is now a plain button beside Continue, so it is easier to see and to tap. It was a small link above the question.
- Every tip you can hide now has the same plain ✕ button. "Did you know about titles?" and "Estimated time and costs" can be hidden without opening them first. The ✕ on the warning that progress cannot be saved is bigger, and no longer turns dark blue under the mouse.
- Ticked answers are now shaded, so you can see your choices at a glance. On touchscreens, the last answer you tapped no longer stays highlighted after you untick it.
- Double-clicking a button or an answer no longer highlights its text. On phones, tapping one no longer makes it flash, and tapping a button twice quickly no longer zooms the page.
- On touchscreens, the arrows for moving steps are bigger.
- Buttons now use the same font as the rest of the page.
- The line under the site title no longer leaves its last word alone on the second line.

### Infrastructure

- The scheduled source check now compares the text of GOV.UK pages too, since GOV.UK only changes a page's update date for major edits.
- The version bump workflow now keeps the date in `sitemap.xml` current.
- Every GitHub Action the workflows use is now pinned to an exact commit, with its version noted beside it, so a changed or compromised release tag cannot alter what runs.
- The scheduled source check now removes cookie banners before reading a page, ignores changes in spacing, compares PDFs by their file fingerprint, skips site home pages, and shows the part of a long line that changed. Running it by hand on main with "write_source_snapshots" ticked now commits the new snapshot.
- The scheduled link check works again. Since the "Download this page" link was added in September, it stopped with an error on that link and never reported broken links. The SAAS pages are now checked by hand, since SAAS refuses the scheduled source check.
- Added tests for all of the above, including a check that plan text gives costs as labels rather than amounts.

## [September 2026]

**Every saved plan and shared link made before this update will show "Your action plan may be out of date" once.** This update adds the plan version that decides when that message appears, and plans made before it do not have one yet. Check your answers once, and the message will not come back until a later change could affect your plan.

- **⚠️ NHS England has brought in a single national waiting list for adult gender services, held by the National Adult Gender Referral Support Service. If you are waiting for a first appointment in England, that service holds your referral separately from your GP record, and you need to tell it about a change of name or other details yourself. Your place on the list is set by your original referral date and does not change when you update your details.**

- **⚠️ DVLA now asks for a further document that already shows your new name when you change your driving licence by deed poll or statutory declaration. It must be dated after the deed poll, and after your current licence if you already hold one. A driving licence can therefore no longer be used to get photo ID in your new name for other services, such as a bank, because the licence itself now needs that evidence first.**

- **⚠️ HM Passport Office (HMPO) now asks for a separate letter formally requesting the change of gender when you change a UK passport's gender marker without a Gender Recognition Certificate. This is in addition to the medical letter and name-usage evidence. With a GRC, no extra letter is needed.**

### Information

- Split the driving licence step by what you are changing, since someone changing only their gender marker was shown the evidence needed for a name change. Corrected the step and the banks guidance, which said that updating your driving licence first could help if a bank asked for photo ID. That is no longer possible under GOV.UK's current rules, so the step now lists which documents can be used instead.
- Corrected the passport medical letter requirements to match HM Passport Office's own caseworker guidance, including the need for a handwritten signature and for the medical professional to confirm they know you well enough to make a diagnosis. Also corrected the consent note for 16 and 17 year olds. The exceptions to needing consent are being close to your 18th birthday, both parents having died, or having no contact with one or both parents.
- Corrected the Irish passport step. It said an Irish Gender Recognition Certificate was needed first, and told people to apply for an ordinary Irish passport before that. Neither is right if you live in Northern Ireland or anywhere outside Ireland. The route is a statutory declaration plus two years of evidence using your new name, for a first passport as well as a renewal, and applying in your previous name first only resets that two-year clock. The Irish GRC route applies only to people living in Ireland. The wording on what happens to the two-year period if you already hold a passport in your previous name is also corrected.
- Corrected the Irish passport step's claim that anyone born in Northern Ireland can claim Irish citizenship. Since 1 January 2005 this depends on your parents: one must be a British or Irish citizen, or have lived on the island of Ireland for three of the four years before your birth.
- Added a "Paperwork for your GRC application" step, since a Gender Recognition Certificate application needs several documents besides the medical reports and two years of evidence. Corrected the GRC medical evidence step: there is no approval scheme for the doctors and clinical psychologists who write the two reports, and the step now describes who can actually write each one.
- Softened "public record" wording on the Scottish and Northern Ireland birth certificate steps. Neither NRS nor NI Direct uses that phrasing. What is supported, and what the planner now says, is that the change is permanent and any future certified copy shows both names.
- Added a note to the health record steps, for all four nations, explaining that updating your details with your GP may not update them with other services you use. The same applies if you are given a new NHS number, CHI number, or Health and Care Number. The England steps now include the National Adult Gender Referral Support Service, and the Wales steps the Welsh Gender Service, both with links to their change-of-details processes.
- Reworded the HMRC gender marker guidance to match GOV.UK's own wording ("usually" rather than always automatic), and made clear that restricting your record for privacy is separate from the gender marker change itself. Added a note for 16 and 17 year olds: a National Insurance number is usually sent shortly before your 16th birthday, so the letter may arrive in your old name. The number itself does not need updating, but you can still tell HMRC your new name.
- Added State Pension to the Northern Ireland benefits question and step, which the Department for Communities administers alongside Universal Credit, Personal Independence Payment (PIP), and Employment Support Allowance (ESA). Tell the Northern Ireland Pension Centre about a name change if you get State Pension or Pension Credit, as your local Jobs & Benefits Office does not handle those. Also changed the note under the Northern Ireland benefits question to say the same as the rest of the UK: a change of name or gender can affect how some benefits are administered. The step still mentions possible delays, marked as community advice, since no official source supports it.
- Rewrote the credit reference agencies guidance. Contacting one of Experian, Equifax, or TransUnion only starts the process at the other two, it does not complete it, and each still needs its own form and evidence. Added a note that a Notice of Correction can mean lenders review your applications by hand rather than automatically.
- Added a "Dentist or optician" service item, since these keep their own patient records separately from your GP, and added Housing Benefit to the Council Tax step, since the same council team usually handles both. Retitled the banks item to "Banks, building societies, and financial accounts", making clear it applies to building societies too.
- Corrected the qualifications step's professional regulator example, which named the Solicitors Regulation Authority as though it covered the whole UK. It only regulates solicitors in England and Wales. Split the step's student finance guidance for Scotland, where SAAS updates your name, gender, and title together on one confidential form, and added a note that some exam boards will waive a replacement certificate fee if asked, even though this is not documented publicly.
- Removed references pointing at other steps that may not be in your plan. The electoral register and mobile contract items pointed at the credit reference agencies item, which is only there if you chose it.
- The step-by-step note on name-change documents in Scotland wrongly said a statutory declaration is made through the National Records of Scotland. It now says a statutory declaration is more commonly used in Scotland, and that a free deed poll is accepted by most organisations.
- Two GRC steps showed "Small cost" in green, which is used for free. Small and medium costs are now always yellow, and higher costs red.

### Wording

- Added a line under the site title saying what the planner is for: "Plan updating your name and gender marker on UK documents". Rewrote the page title and the description shown in search results and link previews, so the planner can be found by people searching for it.
- Renamed two step titles that had not changed since launch. "The final step" is now "Legal gender recognition", and "The basics" is now "Your name-change document".
- Shortened the notes under the deed poll, birth registration, visa, NHS record, and HMRC questions, and made them say why each is being asked.
- Spelled out several abbreviations the first time they appear in a step, rather than assuming you had read a different step first: CHI, HSCNI, PCSE, TENI, SAAS, and the GMC and HCPC medical regulators. The driving licence step's list of eight acceptable documents is now two short lists instead of one long sentence.
- The GRC question and its answers, and the qualifications question, now read the same in the step-by-step questions and the checklist. In Northern Ireland, Council Tax is now called Rates (Land & Property Services) wherever it appears.
- The DBS, AccessNI and Disclosure Scotland checkboxes said "select no" where there is nothing to select. They now say to leave the box unticked.
- The Privacy panel now says that "New plan" keeps your light or dark mode choice.

### Code

- You can now reorder your action plan. Each step and each group has up and down arrows, and can also be dragged by a small handle. Your order is remembered on this device and carries over in a shared link, and a "🔀 Reset order" button puts everything back. If you change your answers and the plan no longer holds the same steps, your order is reset rather than applied to the wrong things, and you are told. Steps can only move within their own group, since moving one out used to leave a group's title and time estimate describing something other than what it contained. Whole groups can still be reordered freely. The usage guide now covers all of this.
- Reordered the questions in both views. What you need to update comes first, since that answer decides which later questions apply, and a Gender Recognition Certificate is asked about before your birth certificate, which you cannot change without one. The checklist previously asked about a GRC, which takes years, before a deed poll, which can be done in a day. The two questions about your visa or eVisa are now one, with the same three answers used for the driving licence and passport. You are also asked whether you have a deed poll or statutory declaration even if you are only changing your gender marker, since the DVLA, the DVA, and the NHS each accept one as evidence for a gender marker change.
- Added new answers. Wales is now its own option for both "Where do you live?" and "Where was your birth registered?", instead of being grouped with England. "I already have a Gender Recognition Certificate" skips the guidance written for people still applying, and changes the birth certificate step to describe following up with the registrar. A third employment answer, "I've already updated my records", still asks about DBS, AccessNI, or Disclosure Scotland, since that depends on your role rather than on your employer's records. The services question has an "All of these" option, so you do not have to tick each one.
- The Irish passport route is now shown only if you ask for it, rather than to everyone whose birth was registered in Northern Ireland. It is not an alternative to a Gender Recognition Certificate: it gives you a passport in your correct name and gender, but does not change your UK records. If you were born in Northern Ireland and are pursuing both, they are now two separate steps rather than one long block, each with its own time estimate and each movable on its own.
- Switching from the checklist to the step-by-step questions now carries on from where you were, instead of starting again at the first question. Your answers were always kept; only your place was lost. Editing your answers after returning to a saved plan no longer starts by asking your age again.
- With Focus mode on, a step no longer disappears the moment you mark it done. The status button has four settings, so anyone aiming for "not needed" passes through "done" on the way. It now waits about two seconds before hiding, and clicking again cancels that. Focus mode also announces when a whole group is finished, not only when the entire plan is.
- Printing your plan, or saving it as a PDF, now includes the "more information" for each step, and lists each link on its own line with its full web address after it, since you cannot click a link on paper. A step heading is no longer left stranded at the foot of a page, and a single step is not split across two. The tip about the status boxes and the "Don't show this again" button no longer print.
- The Esc key now needs two presses within a second to leave the site, and the usage guide's keyboard list says so. The red Quick exit button still works with one click.
- Added a countdown to the restart and reset-progress buttons, so you can see the warning that a screen reader already announced. Added a short, dismissible note explaining that later checklist sections change based on your region and goal, so a section disappearing is not a fault, and an explanation, shown when a shared link is broken or out of date, that the all-in-one checklist has been opened instead of the step-by-step questions.
- Fixed the "?" keyboard shortcut for the help dialog not working while a checkbox or radio button had focus, the toolbar's arrow-key order on narrow screens, where a button on the second row could be reached before one still on the first, and the checklist not showing a group's tick straight away when restored from a saved plan or a shared link.
- Opening a shared link on a device that already has a plan now asks first. You can open the shared plan, which replaces yours, its progress, its step order, and Focus mode, or keep your own.
- A shared link from someone who had already updated their work records was treated as out of date, and lost that answer and any DBS step. It now opens normally.
- A saved plan or shared link is now only called out of date when a change could affect your answers or plan. Until now, every update to the site did this, because one number set both this and the "Last updated" date at the bottom of the page. That date still changes with every update, but a separate plan version, raised only for changes that could affect a plan, now decides whether yours is out of date.
- Opening a link inside a panel with the keyboard no longer closes the panel.
- Screen readers now hear when a step's status changes, and hear "Your next step is" only when the next step changes. They now also read the usage guide's toolbar list, including the warning that a copied link contains sensitive information, and read each checklist question together with its answers.
- Steps hidden by Focus mode can no longer be reached with the Tab key or read by screen readers, and marking the step you are on as done moves you to the next visible one.
- Moving through a plan or the checklist with the keyboard no longer hides the item you are on behind the toolbar at the top or the button bar at the bottom.
- A greyed-out answer now says why it cannot be chosen yet, for everyone rather than only for screen readers.
- "Download this page" now saves an exact copy of the planner. It used to include extra code added by the site's host, which did nothing offline.
- Answering no to the age or disclaimer question now moves focus to the message that explains why, and "Go back" returns it to "Start here".

### Layout

- In the services list, a step marked done is no longer crossed out. Crossing out now means "not needed" everywhere in a plan, as it already did for every other step.
- Added a short, dismissible note at the top of a new plan explaining that the box beside each step marks it as in progress, done, or not needed. The "Estimated time" and "Approximate costs" summary can now be collapsed, with a "Don't show this again" option, matching the "Did you know about titles?" note.
- The checklist now shows which section you are in, as "Section 2 of 4: Your current documents", with a bar in the toolbar. It is a long page and previously gave no sense of where you were or how much was left. Its two long-term sections are now one, called "Long-term goals".
- Increased the spacing between steps within a group, so a group with several steps reads less cramped. On narrow screens, a step's title no longer wraps onto several lines with its difficulty and cost badges sitting across them. The title now gets its own room, with badges moving underneath when there is no space beside it.
- On a phone, toolbar buttons, including the quick exit button, are now at least 44 pixels so they are easier to hit, and the title block shrinks once you start answering questions or have a plan, leaving more room for the page itself.
- Improved the colour contrast of greyed-out checklist text, and darkened the community advice marker so it meets contrast guidelines. The marker also has a shorter screen reader announcement, is out of the tab order so it does not interrupt tabbing through a plan, and starts its own paragraph, making clear which part of a step it applies to.
- Reordered the questions in the "What is this?" panel so they follow how you use the planner: what it is, who it is for, privacy, how it works, then keeping your plan. Saving and offline use were four questions apart and are now together at the end. The panel also has a download button, so you can save the planner for offline use without a "Save page as" menu, and the offline instructions explain how to restore a saved plan from a copied link.
- Added a "Sources" link to the support and feedback panel, since the list of official sources behind the guidance was previously only reachable through GitHub, and a "Recent changes" link to the welcome-back screen, pointing here.

### Infrastructure

- Added `robots.txt` and `sitemap.xml`. Anything asking for either was previously handed the planner's own page, because any address that is not a real file serves the application. Also narrowed the rule that keeps shared plan links out of search results. It applied to any address with a query string, which caught ordinary tracking parameters added by newsletters and social media. Those addresses were told not to appear in search results while also naming the homepage as their canonical address, which risked the homepage being dropped from search results.
- Reviewed every source behind the planner's guidance, both GOV.UK and others. None of the changes found affected what the planner says. Two sources could not be reached and are due another look next time. Added sources to [SOURCES.md](SOURCES.md): the National Adult Gender Referral Support Service, the Welsh Gender Service, and the Welsh Gender Service's change-of-details process. Also added GOV.UK's identity documents, National Insurance and Housing Benefit pages, HM Passport Office's gender recognition caseworker guidance, a UK Parliament written answer on DVLA evidence, and section 9 of the Gender Recognition Act 2015 (Ireland).
- Extended the scheduled source check to sources it previously left to manual review: everything in [SOURCES.md](SOURCES.md) that is not GOV.UK or a static record such as legislation. Each is rendered, its article text extracted, and compared against a committed snapshot.
- Added a content-integrity test comparing every plan and service item's text, including evidence checklist labels, against a committed snapshot, so an unintended change to any item's wording fails the test suite and names the exact item. Also added tests covering keyboard navigation, the new employment and GRC answers, and several accessibility attributes.
- Fixed two tests that could fail for no real reason and hold up unrelated work. Both save something, reload, and check it survived. Run against a local file, the browser occasionally loses a value saved moments before a reload, and the value was gone for good. The tests now keep a copy and restore anything lost before reloading again.
- Rebuilt `bump-version.yml`. It ran on every pull request merged into `main` or `preview`, tried to push directly, and fell back to opening a pull request when that was rejected. That fallback could not complete, because this repository does not allow GitHub Actions to open pull requests, so every run since July left an abandoned branch nobody could merge. It now runs only on a push to `main` that changes `index.html`, pushes with a token that works, and fails loudly if that push is rejected.
- Removed the path filter from `playwright.yml`. Once the suite became a required check on `main`, the filter meant a pull request touching only documentation could never satisfy it, leaving the pull request stuck.
- Added notes to the GitHub issue templates pointing at the project's constraints and sourcing expectations.
- Added `llms.txt`, a short plain summary of the planner for AI tools, and an empty `ai-catalog.json` saying the site offers no AI agents or tools. Both are read by Google Lighthouse's new AI agent checks.

## [July 2026]

No government or policy changes affected the planner this month. If that looks wrong, please [open an issue](https://github.com/be-myself-uk/planner/issues).

### Information

- People living outside the UK are no longer asked about their NHS or GP record, DBS, AccessNI or Disclosure Scotland check, or DWP benefits, and Council Tax and the electoral register no longer appear in the services list. None of these apply outside the UK, and choosing "Outside the UK" previously reused England and Wales guidance for all of them. People whose birth was registered outside the UK now see a note explaining that the planner does not cover updating a birth certificate issued by another country, instead of General Register Office guidance that does not apply to them.
- Added passport notes. A gender marker change for a 16 or 17 year old needs the signed consent of everyone with parental responsibility, unlike a name-only change, which they can consent to themselves. UK passports do not currently offer a non-binary or X gender marker. For a home country passport, check with that country's embassy or consulate in the UK as a first step.
- Corrected the Northern Ireland deed poll guidance, and added the evidence the DVA accepts for a gender marker change: a deed poll, a statutory declaration, or a GRC, with no medical letter needed. A basic deed poll is no longer described as possibly not being enough. The community preference for statutory declarations is kept, and marked as community advice.
- Corrected the V5C vehicle logbook step: a name change is postal only, there is no online option. Added a note that DVLA, DVA, and vehicle keepers can face a large fine for not reporting a name change.
- Added the GRC's most basic rule, that it only recognises male or female, to the GRC steps rather than leaving it implied. Added a note that a non-consenting spouse does not block a GRC application, because an interim certificate can be used instead.
- Corrected England and Wales content on NHS gender marker options and the non-GRC route through HMRC, and corrected the Scotland gender marker guidance to match NHS National Services Scotland: no evidence is needed, and you can tell either your GP practice or Practitioner Services. Added that the "indeterminate" gender marker on NHS England records is only available from age 18, that NHS England does not give under-18s new NHS numbers or change their gender marker, and that requesting a new NHS number can mean losing your place on NHS waiting lists.
- Corrected the NHS and HMRC checklist items. Neither requires a deed poll or statutory declaration, so neither is locked behind one any more. Corrected the HMRC guidance shown to people changing only their gender marker, which included name-change wording, and clarified the HMRC team names: Special Section D handles changes, and Public Department 1 looks after restricted records.
- Added payroll guidance to the work step: name and gender changes should go to HMRC as separate submissions, and a gender change can affect National Insurance category letters.
- Corrected the DWP name change guidance. No official source says HMRC passes a name change to DWP, so the planner now tells you to contact each office that pays you a benefit. Also corrected the State Pension age guidance, and removed a broken government link.
- Added the missing Northern Ireland and Scotland options for criminal record checks, covering AccessNI and Disclosure Scotland alongside DBS, and a note that the Disclosure Scotland form only offers Male or Female, even for non-binary applicants.
- Added credit reference agencies guidance, and two new services to update: professional body or regulator registrations, and HM Land Registry property titles. The land title register item is split by region, so it shows only the guidance for where you live, and notes that a previous name can still appear on older HM Land Registry documents even after using the CNG form, and what it costs to hide those documents from public inspection.
- Added a note that Student Finance England can update a title or gender marker by phone, live chat, or letter, with no evidence needed.
- Corrected Northern Ireland service guidance. Domestic rates go through Land & Property Services rather than Council Tax, electoral registration through the Electoral Office for Northern Ireland rather than the council, and vehicle logbook updates through the DVLA rather than the DVA. Added official links about water billing in Northern Ireland and Scotland.
- Corrected Scotland deed poll content: a statutory declaration is not a National Records of Scotland process. Fixed the National Records of Scotland name change link and the AccessNI link, both of which pointed at the wrong pages.

### Wording

- Reorganised the disclaimer into clearer sections and tidied the wording throughout. Corrected the description of "Quick exit" to say what it actually does: it replaces the page in your tab's history. Corrected a line about deleting your data. Clearing your browsing history alone does not remove saved answers, because they are stored separately.
- Removed specific fees and fine amounts in favour of the cost wording used elsewhere (Free, Small cost, Medium cost, Higher cost), since exact figures go out of date.
- Added short notes to the NHS, HMRC, and UK visa checklist items making clear that ticking them means the record is already updated, not just that you have one. Simplified the deed poll "What if an organisation refuses?" note into a plain paragraph.
- Renamed the "Start now" button to "Start here".

### Code

- The step-by-step questions now always ask about your NHS record, registering with a new GP, and HMRC, so people changing only their gender marker see the same questions as the checklist. The HMRC question now comes before the driving licence and passport questions, matching the order they appear in your plan.
- The driving licence and passport questions now grey out "It is already updated" where it is not possible, instead of silently changing your answer afterwards. In the checklist they start at "It has my old details", so a plan cannot accidentally miss a step.
- Added tickable sub-checklists under the GRC medical evidence and living-proof steps, so you can track each piece of evidence separately.
- Shared links now remember the "I do not need to update any of these" services answer, and older links correctly mark an un-updated driving licence or passport as needing an update rather than as missing. Opening a broken or incomplete shared link no longer clears your saved progress.
- Fixed the eVisa question giving the opposite answer to the one selected, and changed it to unlock based on your passport status rather than your deed poll.
- Fixed the "back" button skipping the first few questions instead of stepping back one at a time, the age check on shared plan links not matching the rest of the site, and a misleading warning shown when no update goal had been chosen.
- Confirming your age or the disclaimer in the checklist now moves screen reader focus to the checkbox that needs attention, rather than only scrolling to it.
- Added a short note to the printed or saved version of a plan, including the date it was made.

### Layout

- Redesigned the site: cleaner step and question cards, and a restructured footer with separate About, Privacy, Usage guide, Support, and Disclaimer panels. Added "What is this?" and "How do I use it?" buttons to the toolbar on the start screen.
- The site title and footer are now boxed cards matching the toolbar, instead of full-width bars, and scroll normally rather than staying fixed. Tightened the spacing around them to give the main content more of the screen, and removed the tagline under the site title.
- Added a community advice marker, a small circled "i", to guidance that comes from the shared experience of trans and non-binary communities rather than an official source, and to time estimates. Hovering over it, or focusing it with the keyboard, explains what it means.
- Each selected service now has its own bordered block in a step's expanded details, so it is clearer where one service ends and the next begins. Fixed a step's "more information" text being cut off partway through when many services were selected.
- Reworked the mobile toolbar so buttons wrap onto a second row instead of running off-screen, and fixed the footer being hidden behind the browser's own toolbar on some phones.
- Removed a large embedded font in favour of the system font, making the page much smaller to load.
- Fixed a light-mode colour fault where one of the plan's four colour-coded groups showed as gold instead of yellow.

### Infrastructure

- Published [SOURCES.md](SOURCES.md), a list of the official sources behind the planner's content, including where it deliberately differs from them. Created this changelog and a [contributing guide](CONTRIBUTING.md), and brought the README into line with the site.
- Restructured the repository, and fixed the build command so `robots.txt` is deployed.
- Added a test covering the community advice marker and its Usage guide entry.

## [May 2026 /2]

### Code

- Added a disclaimer confirmation step, plus several small fixes.

## [May 2026 /1]

### Wording

- Updated the wording for HM Passport Office medical letter requirements.

## [April 2026 /2]

### Infrastructure

- Moved the test suite to Playwright, and added automated testing and a scheduled broken-link check.

## [April 2026 /1]

### Code

- Bundled several months of accumulated fixes and features, including five affecting shared links, answers that persisted when they should not have, and Focus mode.

## [March 2026 /3]

### Code

- Rebuilt parts of the site and changed the interface.

## [March 2026 /2]

### Code

- Added Focus mode to shareable links, and a "new device" screen for shared links opened in an unrecognised browser.
- Fixed shared-link answers being discarded when opened after an update.

## [March 2026 /1]

### Code

- First public release, followed by an accessibility pass against WCAG.

### Infrastructure

- Created the repository, with an initial README, the CC BY-NC-SA 4.0 licence, and a broken-link-checking workflow.
