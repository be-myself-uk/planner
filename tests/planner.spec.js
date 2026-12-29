import { test, expect } from '@playwright/test';
import path from 'path';
import fs from 'fs';
const localFilePath = `file://${path.resolve(__dirname, '..', 'index.html')}`;
const filePath = process.env.BEMYSELF_URL || localFilePath;

async function checkAgeGate(page) {
  await page.evaluate(() => localStorage.setItem('ageConfirmed', 'true'));
}

async function checkAgeGateShared(page) {
  await page.locator('#ageConfirmShared').check();
  await page.locator('#disclaimerConfirmShared').check();
  await page.locator('#welcomeNewDevice').getByRole('button', { name: 'Open plan' }).click();
}

async function openSharedPlanIfAsked(page) {
  const btn = page.getByRole('button', { name: 'Open shared plan' });
  if (await btn.isVisible()) await btn.click();
}

async function openBlankChecklist(page) {
  await checkAgeGate(page);
  await page.locator('.start-checklist-link').click();
  await page.locator('#checklistAgeConfirm').check();
  await page.locator('#checklistDisclaimerConfirm').check();
}

async function answerOldDefaults(page) {
  await page.locator('#chkGoalName').check();
  await page.locator('#chkGoalGender').check();
  for (const id of ['#chkRegionEW', '#chkBirthRegionEW', '#chkDrivingLicenceNeeds', '#chkPassportNeeds', '#chkVisaNone', '#chkEmployedNo', '#chkGRCNo']) {
    await page.locator(id).check();
  }
  await page.evaluate(() => new Promise(resolve => {
    window.scrollTo(0, 0);
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  }));
}

async function openChecklist(page) {
  await openBlankChecklist(page);
  await answerOldDefaults(page);
}

async function openWizard(page) {
  await checkAgeGate(page);
  await page.getByRole('button', { name: 'Start here' }).click();
}

async function openMultiPhasePlan(page) {
  await openChecklist(page);
  await page.locator('#chkEmployedNeeds').check();
  await page.locator('#chkDBS').check();
  await page.getByRole('button', { name: 'Show my plan' }).click();
}

async function openPlanMenuIfCollapsed(page) {
  const menuBtn = page.locator('#planMenuBtn');
  if (await menuBtn.isVisible() && await menuBtn.getAttribute('aria-expanded') !== 'true') await menuBtn.click();
}

async function enableReorder(page) {
  await openPlanMenuIfCollapsed(page);
  const btn = page.locator('#reorderToggleBtn');
  if (await btn.getAttribute('aria-pressed') !== 'true') await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
}

async function wizardNext(page) {
  const radio = page.locator('input[name="ans"]:not([disabled])').first();
  if (await radio.count() > 0) {
    await radio.check();
  } else {
    const multiOpt = page.locator('#wizardForm .multi-opt').first();
    if (await multiOpt.count() > 0 && !(await multiOpt.isChecked())) {
      await multiOpt.check();
    }
  }
  const nextBtn = page.getByRole('button', { name: /Continue|Show my plan/ });
  await nextBtn.click();
}

async function finishWizard(page) {
  for (let i = 0; i < 8; i++) {
    if (await page.locator('#planView').isVisible()) return;
    await page.getByRole('button', { name: /Continue →|Show my plan →/ }).click();
  }
  await expect(page.locator('#planView')).toBeVisible();
}

async function readStorage(page) {
  return page.evaluate(() => {
    const out = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        out[k] = localStorage.getItem(k);
      }
    } catch (e) {}
    return out;
  });
}

async function restoreStorage(page, snapshot) {
  return page.evaluate((snap) => {
    const restored = [];
    try {
      for (const k of Object.keys(snap)) {
        if (localStorage.getItem(k) !== snap[k]) {
          localStorage.setItem(k, snap[k]);
          restored.push(k);
        }
      }
    } catch (e) {}
    return restored;
  }, snapshot);
}

async function navigateUntil(page, navigate, conditionFn, budget, label) {
  let used = 0;
  let lastError = null;
  const check = async () => {
    try {
      return await conditionFn();
    } catch (e) {
      lastError = e;
      return false;
    }
  };
  let first = null;
  while (used < budget) {
    const before = await readStorage(page);
    if (!first) first = before;
    await page.waitForTimeout(100);
    await navigate();
    used++;
    if (await check()) return;
    if (used >= budget) break;
    const restored = await restoreStorage(page, Object.assign({}, first, before));
    if (restored.length === 0) continue;
    test.info().annotations.push({
      type: 'storage-restored',
      description: `${label}: put back ${restored.join(', ')} after a dropped file:// localStorage write`,
    });
    await navigate();
    used++;
    if (await check()) return;
  }
  const now = await readStorage(page).catch(() => ({}));
  const missing = Object.keys(first || {}).filter(k => !(k in now));
  throw new Error(
    `${label}: condition still false after ${used} navigations` +
    (lastError ? ` (last condition error: ${lastError.message})` : '') +
    `; saved keys before the first navigation: ${Object.keys(first || {}).sort().join(', ') || 'none'}` +
    `; missing now: ${missing.sort().join(', ') || 'none'}`
  );
}

async function reloadUntil(page, conditionFn, attempts = 12) {
  return navigateUntil(page, () => page.reload(), conditionFn, attempts, 'reloadUntil');
}

async function gotoUntil(page, url, conditionFn, attempts = 12) {
  return navigateUntil(page, () => gotoFresh(page, url), conditionFn, attempts, 'gotoUntil');
}

function decodeState(encoded) {
  const bin = Buffer.from(encoded, 'base64').toString('binary');
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function gotoFresh(page, url) {
  await page.goto('about:blank');
  await page.goto(url);
}

function sharedPlanData(link) {
  const url = new URL(link);
  const fromHash = new URLSearchParams(url.hash.replace(/^#/, '')).get('p');
  return decodeState(fromHash || url.searchParams.get('p'));
}

async function getShareUrl(page, data) {
  return page.evaluate((d) => {
    const obj = Object.assign({ pv: window.PLAN_VERSION }, d);
    const bytes = new TextEncoder().encode(JSON.stringify(obj));
    let bin = ''; bytes.forEach(b => bin += String.fromCharCode(b));
    const fp = window.location.href.split(/[?#]/)[0];
    return `${fp}#p=${encodeURIComponent(btoa(bin))}`;
  }, data);
}

function openableHere(link) {
  return filePath.split(/[?#]/)[0] + '#' + link.split('#')[1];
}

async function getLegacyShareUrl(page, data) {
  const url = new URL(await getShareUrl(page, data));
  const encoded = new URLSearchParams(url.hash.slice(1)).get('p');
  return `${url.href.split('#')[0]}?p=${encodeURIComponent(encoded)}`;
}

const BEFORE_LEGACY_SUNSET = new Date('2027-03-01T12:00:00Z');
const AFTER_LEGACY_SUNSET = new Date('2027-04-01T12:00:00Z');

async function beforeLegacySunset(page) {
  await page.clock.setFixedTime(BEFORE_LEGACY_SUNSET);
}

const BEFORE_PRIVACY_UPDATE_ENDS = new Date('2027-01-15T12:00:00Z');

async function beforePrivacyUpdateEnds(page) {
  await page.clock.setFixedTime(BEFORE_PRIVACY_UPDATE_ENDS);
}

async function openLinkedPlan(page, data) {
  const url = await getShareUrl(page, Object.assign({ reg: 'e', emp: 'no', dp: true, dl: 'none', pass: 'none' }, data));
  await page.evaluate(() => localStorage.clear());
  await gotoUntil(page, url, () => page.evaluate(() =>
    ['welcomeBackView', 'planView'].some(id => !document.getElementById(id).classList.contains('hidden'))));
  if (await page.locator('#ageConfirmShared').isVisible()) await checkAgeGateShared(page);
  await openSharedPlanIfAsked(page);
  await expect(page.locator('#planView')).toBeVisible();
}

const NOTE_OPENER = 'Updating your details with your GP may not update them with other services you use.';

const NOTE_ACTION = 'Tell any service that is treating you, or that you are waiting to see, yourself.';

async function expectRecordNote(page, stepId, number) {
  await expect(page.locator(stepId)).toBeAttached();
  const plan = page.locator('#planContent');
  await expect(plan).toContainText(NOTE_OPENER);
  await expect(plan).toContainText(number);
  await expect(plan).toContainText(NOTE_ACTION);
}

async function switchRegion(page, region) {
  await page.locator('#ubMakeChangesBtn').click();
  await page.locator(`input[name="chkRegion"][value="${region}"]`).check();
  await page.getByRole('button', { name: 'Update my plan' }).click();
}

async function freshPage(page) {
  await page.emulateMedia({ media: null, reducedMotion: null });
  await page.setViewportSize({ width: 1280, height: 720 });
  for (let i = 0; i < 12; i++) {
    await page.evaluate(() => localStorage.clear()).catch(() => {});
    await page.goto('about:blank');
    await page.goto(filePath);
    const fresh = await page.evaluate(() => !document.getElementById('startView').classList.contains('hidden')
      && Object.keys(localStorage).every(k => k === 'disclaimerSeen'));
    if (fresh) return;
  }
  throw new Error('freshPage: the start view never came back after clearing saved data');
}

async function pauseClock(page) {
  await page.clock.install();
  for (let ahead = 50; ; ahead *= 4) {
    try {
      await page.clock.pauseAt(await page.evaluate(() => Date.now()) + ahead);
      return;
    } catch (e) {
      if (ahead > 5000 || !/to the past/.test(e.message)) throw e;
    }
  }
}

test.describe('Be myself Planner', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('disclaimerSeen', '1'));
    await page.goto(filePath);
  });

  test.describe('Core flows', () => {
    test('1. The start screen shows only the start buttons, has no privacy note, and Privacy links to the saving options in Settings', async ({ page }) => {
      test.setTimeout(20000);
      {
        await expect(page.locator('#startView')).toBeVisible();
        await expect(page.locator('#wizardView')).toBeHidden();
        await expect(page.locator('#checklistView')).toBeHidden();
        await expect(page.locator('#planView')).toBeHidden();
        await expect(page.locator('#welcomeBackView')).toBeHidden();
        await expect(page.getByRole('button', { name: 'Switch view' })).toBeHidden();
        await expect(page.getByRole('button', { name: 'Start here' })).toBeEnabled();
        await expect(page.locator('.start-checklist-link')).toBeVisible();
      }
      await freshPage(page);
      {
        await expect(page.locator('#startView .start-privacy-note'), 'the note under Start here was removed').toHaveCount(0);
        await expect(page.locator('#startView')).not.toContainText('Nothing you enter is sent to a server');
        expect(await page.locator('#startView').evaluate(el => [...el.querySelectorAll('button, input, a, select, textarea')].map(c => c.id)), 'the only control added to the start screen is the Temporary visit box').toEqual(['startWizardBtn', 'startChecklistLink', 'chkTempVisitStart']);
        await page.locator('.footer-links').getByRole('button', { name: 'Privacy', exact: true }).click();
        const privacy = page.locator('#dlgPrivacy');
        await expect(privacy).toBeVisible();
        await expect(privacy).toContainText('may delete what this site has saved if you use the browser for 7 days without using the planner');
        await privacy.getByRole('button', { name: 'Settings' }).click();
        const settings = page.locator('#dlgSettings');
        await expect(privacy, 'one panel at a time').toBeHidden();
        await expect(settings.getByLabel(/^Temporary visit/)).toBeVisible();
        await expect(settings.getByRole('button', { name: 'Delete all saved data' })).toBeVisible();
      }
    });

    test('2. The age and disclaimer questions in the step-by-step questions save each answer, and the age answer is kept after a reload', async ({ page }) => {
      test.setTimeout(30000);
      {
        await page.getByRole('button', { name: 'Start here' }).click();
        await expect(page.locator('#wizardView')).toBeVisible();
        const qText = await page.locator('#wizardStepFieldset legend, #wizardStepFieldset .chk-q, #wizardOptionsGroup').first().textContent();
        expect(qText).toMatch(/16|aged/);
        await page.locator('input[name=ans][value=yes]').check();
        await page.getByRole('button', { name: 'Continue' }).click();
        expect(await page.evaluate(() => localStorage.getItem('ageConfirmed'))).toBe('true');
      }
      await freshPage(page);
      {
        await page.getByRole('button', { name: 'Start here' }).click();
        await page.locator('input[name=ans][value=yes]').check();
        await page.getByRole('button', { name: 'Continue' }).click();
        await expect(page.locator('#wizardView')).toBeVisible();
        const qText = await page.locator('#wizardStepFieldset legend, #wizardStepFieldset .chk-q, #wizardOptionsGroup').first().textContent();
        expect(qText).toMatch(/understand|guidance/i);
        await page.locator('input[name=ans][value=yes]').check();
        await page.getByRole('button', { name: 'Continue' }).click();
        expect(await page.evaluate(() => localStorage.getItem('disclaimerConfirmed'))).toBe('true');
      }
      await freshPage(page);
      {
        await checkAgeGate(page);
        await reloadUntil(page, () => page.evaluate(() => localStorage.getItem('ageConfirmed') === 'true'));
        expect(await page.evaluate(() => localStorage.getItem('ageConfirmed'))).toBe('true');
        await expect(page.getByRole('button', { name: 'Start here' })).toBeEnabled();
      }
    });

    test('4. The step-by-step questions walk through to a plan, and the question number never goes down', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openWizard(page);
        await expect(page.locator('#wizardView')).toBeVisible();
        await expect(page.locator('#startView')).toBeHidden();
        await expect(page.getByRole('button', { name: 'Switch view' })).toBeVisible();
        await page.getByRole('button', { name: 'Continue →' }).click();
        await expect(page.locator('#wizardWarning')).toBeVisible();
        let q = 0;
        while (await page.locator('#wizardView').isVisible() && q < 40) { 
          await wizardNext(page); 
          q++; 
        }
        await expect(page.locator('#planView')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Switch view' })).toBeHidden();
      }
      await freshPage(page);
      {
        await openWizard(page);
        const seen = [];
        for (let i = 0; i < 30; i++) {
          if (!(await page.locator('#wizardView').isVisible())) break;
          const text = await page.locator('#controlBarProgressText').textContent();
          const m = text.match(/Question (\d+) of (\d+)/);
          if (!m) break;
          seen.push(Number(m[1]));
          await wizardNext(page);
        }
        expect(seen.length).toBeGreaterThan(5);
        for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1]);
        expect(seen[0]).toBe(1);
        expect(seen[1]).toBe(2);
      }
    });

    test('6. The checklist makes a plan, Make changes opens it again with Update my plan, Back to start shows Welcome back, and Continue my plan reopens the plan', async ({ page }) => {
      test.setTimeout(40000);
      {
        await openChecklist(page);
        await expect(page.locator('#checklistView')).toBeVisible();
        await expect(page.locator('#wizardView')).toBeHidden();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('#planView')).toBeVisible();
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await page.locator('#ubMakeChangesBtn').click();
        await expect(page.locator('#checklistView')).toBeVisible();
        await expect(page.locator('#planView')).toBeHidden();
        await expect(page.getByRole('button', { name: 'Update my plan' })).toBeVisible();
        await page.getByRole('button', { name: 'Update my plan' }).click();
        await expect(page.locator('#planView')).toBeVisible();
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await reloadUntil(page, () => page.locator('#welcomeBackView').isVisible());
        await expect(page.locator('#welcomeBackView')).toBeVisible();
        await expect(page.locator('#startView')).toBeHidden();
        await page.getByRole('button', { name: 'Continue my plan' }).click();
        await expect(page.locator('#planView')).toBeVisible();
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await page.locator('#ubMakeChangesBtn').click();
        await expect(page.locator('#checklistView')).toBeVisible();
        await page.getByRole('button', { name: 'Back to start' }).click();
        await expect(page.locator('#welcomeBackView')).toBeVisible();
        await expect(page.locator('#startView')).toBeHidden();
      }
    });

    test('6b. The age and disclaimer questions have the same notes, choices and error everywhere, the checklist stops without them, and No explains why and goes back', async ({ page }) => {
      test.setTimeout(70000);
      {
        await page.locator('.start-checklist-link').click();
        await page.locator('#checklistAgeConfirm').check();
        await page.locator('#chkGoalName').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('#checklistWarning')).toBeVisible();
        await expect(page.locator('#checklistDisclaimerGate')).toHaveClass(/error/);
        expect(await page.evaluate(() => localStorage.getItem('appState'))).toBeNull();
      }
      await freshPage(page);
      {
        const ERR = 'You cannot continue unless you are aged 16 or over and understand that this is general guidance only.';
        const notes = async () => ({
          age: await page.locator('#checklistAgeGateNote').innerHTML(),
          disc: await page.locator('#checklistDisclaimerGateNote').innerHTML()
        });
        await freshPage(page);
        const want = await notes();
        expect(want.age).toContain('Mermaids');
        expect(want.disc, 'the disclaimer note links to the disclaimer').toContain('data-arg="dlgDisclaimer"');
        expect(want.disc).not.toContain('bottom of this page');
        expect(await page.locator('#sharedAgeGateNote').innerHTML(), 'the shared link screen uses the same age note').toBe(want.age);
        expect(await page.locator('#sharedDisclaimerGateNote').innerHTML(), 'the shared link screen uses the same disclaimer note').toBe(want.disc);
        await page.getByRole('button', { name: 'Start here' }).click();
        await expect(page.locator('.wizard-legend')).toContainText('Are you aged 16 or over?');
        expect(await page.locator('.wizard-legend .note').innerHTML(), 'the wizard uses the same age note').toBe(want.age);
        await page.locator('input[name="ans"]:not([disabled])').first().check();
        await page.getByRole('button', { name: 'Continue →' }).click();
        await expect(page.locator('.wizard-legend')).toContainText('Do you understand that this is only general guidance?');
        expect(await page.locator('.wizard-legend .note').innerHTML(), 'the wizard uses the same disclaimer note').toBe(want.disc);
        await page.locator('.wizard-legend .note').getByRole('button', { name: 'disclaimer' }).click();
        await expect(page.locator('#dlgDisclaimer'), 'the disclaimer link opens the disclaimer').toBeVisible();
        await page.keyboard.press('Escape');

        await freshPage(page);
        await page.locator('.start-checklist-link').click();
        for (const [gate, yes, no] of [['#checklistAgeGate', 'Yes', 'No'], ['#checklistDisclaimerGate', 'Yes, I understand', 'No']]) {
          const labels = await page.locator(`${gate} label.option`).allInnerTexts();
          expect(labels.map(t => t.trim()), `${gate} offers Yes and No`).toEqual([yes, no]);
        }
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('#checklistWarning')).toHaveText(ERR);
        await page.locator('#checklistAgeConfirm').check();
        await page.locator('#checklistDisclaimerNo').check();
        await expect(page.locator('#disclaimerKickout')).toBeVisible();
        await expect(page.locator('#checklistView')).toBeHidden();
        await page.locator('#disclaimerKickout').getByRole('button', { name: 'Go back' }).click();
        await expect(page.locator('#checklistView'), 'Go back returns to the checklist').toBeVisible();
        await expect(page.locator('#checklistAgeConfirm'), 'the other answer is kept').toBeChecked();
        await expect(page.locator('#checklistDisclaimerNo')).not.toBeChecked();
        await expect(page.locator('#checklistDisclaimerConfirm')).toBeFocused();
        await page.locator('#checklistAgeNo').check();
        await expect(page.locator('#ageKickout')).toBeVisible();
        await page.locator('#ageKickout').getByRole('button', { name: 'Go back' }).click();
        await expect(page.locator('#checklistView')).toBeVisible();
        await expect(page.locator('#checklistAgeConfirm')).toBeFocused();

        const url = await getShareUrl(page, { reg: 'e', goal: 'name', emp: 'no', dp: true, dl: 'none', pass: 'none' });
        await freshPage(page);
        await gotoUntil(page, url, () => page.locator('#welcomeNewDevice').isVisible());
        for (const [name, yes] of [['sharedAgeGate', 'Yes'], ['sharedDisclaimerGate', 'Yes, I understand']]) {
          const labels = await page.locator(`#welcomeNewDevice label:has(input[name="${name}"])`).allInnerTexts();
          expect(labels.map(t => t.trim()), `${name} offers Yes and No`).toEqual([yes, 'No']);
        }
        const open = page.locator('#welcomeNewDevice').getByRole('button', { name: 'Open plan' });
        await open.click();
        await expect(page.locator('#sharedGateWarning')).toHaveText(ERR);
        await page.locator('#ageConfirmShared').check();
        await open.click();
        await expect(page.locator('#sharedGateWarning'), 'the same error when only one is answered').toHaveText(ERR);
        await page.locator('#ageNoShared').check();
        await expect(page.locator('#ageKickout')).toBeVisible();
        await page.locator('#ageKickout').getByRole('button', { name: 'Go back' }).click();
        await expect(page.locator('#welcomeNewDevice'), 'Go back returns to the shared link screen').toBeVisible();
        await expect(page.locator('#ageConfirmShared')).toBeFocused();
        await expect(page.locator('#ageNoShared')).not.toBeChecked();
        await checkAgeGateShared(page);
        await openSharedPlanIfAsked(page);
        await expect(page.locator('#planView')).toBeVisible();
      }
    });

    test('7. Switching view moves between the two views, and switching there and back keeps unanswered questions unanswered', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openWizard(page);
        const switchBtn = page.getByRole('button', { name: 'Switch view' });
        await switchBtn.click();
        await expect(page.locator('#checklistView')).toBeVisible();
        await expect(page.locator('#wizardView')).toBeHidden();
        await switchBtn.click();
        await expect(page.locator('#wizardView')).toBeVisible();
      }
      await freshPage(page);
      {
        await openBlankChecklist(page);
        await page.locator('#chkGoalGender').check();
        await page.locator('#chkRegionScot').check();
        await page.getByRole('button', { name: 'Switch view' }).click();
        await expect(page.locator('#wizardView')).toBeVisible();
        await page.getByRole('button', { name: 'Switch view' }).click();
        await expect(page.locator('#checklistView')).toBeVisible();
        await expect(page.locator('#chkGoalGender')).toBeChecked();
        await expect(page.locator('#chkGoalName')).not.toBeChecked();
        await expect(page.locator('#chkRegionScot')).toBeChecked();
        const filled = await page.evaluate(() => ['chkBirthRegion', 'chkDrivingLicenceOpt', 'chkPassportOpt', 'chkVisaOpt', 'chkEmployment', 'chkGRCOpt']
          .filter(n => document.querySelector(`input[name="${n}"]:checked`)));
        expect(filled, 'the round trip used to fill in England, "none" and "no"').toEqual([]);
      }
    });

    test('13. New plan counts down before confirming, then deletes the plan and the age answer and goes back to the start', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await page.locator('#ubRestartBtn').click();
        const confirmBtn = page.getByRole('button', { name: /Confirm/ });
        await expect(confirmBtn).toBeVisible();
        await confirmBtn.click();
        await expect(page.locator('#startView')).toBeVisible();
        expect(await page.evaluate(() => localStorage.getItem('appState'))).toBeNull();
        expect(await page.evaluate(() => localStorage.getItem('ageConfirmed'))).toBeNull();
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await page.locator('#ubRestartBtn').click();
        const confirmBtn = page.getByRole('button', { name: /Confirm/ });
        await expect(confirmBtn).toHaveText('Confirm? · 4s');
        await page.waitForTimeout(1100);
        await expect(confirmBtn).toHaveText('Confirm? · 3s');
        await confirmBtn.click();
        await expect(page.locator('#startView')).toBeVisible();
      }
    });

    test('59. Age/disclaimer gate sync between wizard and checklist', async ({ page }) => {
      await page.getByRole('button', { name: 'Start here' }).click();
      await wizardNext(page);
      await wizardNext(page);
      await page.getByRole('button', { name: 'Switch view' }).click();
      await expect(page.locator('#checklistAgeConfirm')).toBeChecked();
      await expect(page.locator('#checklistDisclaimerConfirm')).toBeChecked();
    });

    test('62. Wizard back navigation steps back one question at a time from a fresh session', async ({ page }) => {
      await page.goto(filePath);
      await page.getByRole('button', { name: 'Start here' }).click();
      await page.locator('input[name="ans"]:not([disabled])').first().check();
      await page.getByRole('button', { name: 'Continue →' }).click();
      await page.locator('input[name="ans"]:not([disabled])').first().check();
      await page.getByRole('button', { name: 'Continue →' }).click();
      const backBtn = page.getByRole('button', { name: '← Back' });
      await backBtn.click();
      await expect(page.locator('#wizardView')).toBeVisible();
      await expect(page.locator('.wizard-legend')).toContainText('Do you understand that this is only general guidance?');
      await expect(page.locator('#startView')).toBeHidden();
      await backBtn.click();
      await expect(page.locator('.wizard-legend')).toContainText('Are you aged 16 or over?');
      await backBtn.click();
      await expect(page.locator('#startView')).toBeVisible();
      await expect(page.locator('#wizardView')).toBeHidden();
    });

    test('65. The wizard editing tip shows once, stays dismissed, and its Switch button opens the checklist view', async ({ page }) => {
      test.setTimeout(34000);
      {
        {
          await openWizard(page);
          let q = 0;
          while (await page.locator('#wizardView').isVisible() && q < 40) {
            await wizardNext(page);
            q++;
          }
          await expect(page.locator('#planView')).toBeVisible();
          const tip = page.locator('#wizardEditTip');
          await expect(tip).toBeHidden();
          await page.locator('#ubMakeChangesBtn').click();
          await expect(page.locator('#wizardView')).toBeVisible();
          await expect(tip).toBeVisible();
          await tip.getByRole('button', { name: 'Dismiss tip' }).click();
          await expect(tip).toBeHidden();
          expect(await page.evaluate(() => localStorage.getItem('editTipSeen'))).toBe('1');
          await page.getByRole('button', { name: /Continue|Show my plan/ }).click();
          await expect(page.locator('#planView')).toBeVisible();
          await page.locator('#ubMakeChangesBtn').click();
          await expect(page.locator('#wizardView')).toBeVisible();
          await expect(tip).toBeHidden();
        }
        await freshPage(page);
        {
          await openWizard(page);
          let q = 0;
          while (await page.locator('#wizardView').isVisible() && q < 40) {
            await wizardNext(page);
            q++;
          }
          await expect(page.locator('#planView')).toBeVisible();
          await page.locator('#ubMakeChangesBtn').click();
          const tip = page.locator('#wizardEditTip');
          await expect(tip).toBeVisible();
          await page.locator('#cbHomeBtn').click();
          await expect(page.locator('#welcomeBackView')).toBeVisible();
          const restartBtn = page.locator('#welcomeNormal button.secondary');
          await restartBtn.click();
          await restartBtn.click();
          await page.locator('#dlgDisclaimer').getByRole('button', { name: 'Close' }).click();
          await page.getByRole('button', { name: 'Start here' }).click();
          await expect(page.locator('#wizardView')).toBeVisible();
          await expect(tip).toBeHidden();
        }
      }
      await freshPage(page);
      {
        await openWizard(page);
        let q = 0;
        while (await page.locator('#wizardView').isVisible() && q < 40) { await wizardNext(page); q++; }
        await expect(page.locator('#planView')).toBeVisible();
        await page.locator('#ubMakeChangesBtn').click();
        const tip = page.locator('#wizardEditTip');
        await expect(tip).toBeVisible();
        await expect(tip.locator('.wiz-tip-text')).toHaveText('Editing? Switch to the checklist view to see and change all your answers on one page, instead of reviewing one question at a time.');
        await expect(tip.locator('.wiz-tip-text strong')).toHaveText('Switch');
        const btn = tip.getByRole('button', { name: 'Switch to the checklist view' });
        await expect(btn).toHaveText('Switch');
        const place = () => page.evaluate(() => {
          const t = document.querySelector('#wizardEditTip .wiz-tip-text').getBoundingClientRect(), b = document.querySelector('#wizardEditTip .wiz-tip-btn').getBoundingClientRect();
          return { beside: b.left >= t.right && b.top < t.bottom, below: b.top >= t.bottom - 1 && Math.abs(b.left - t.left) <= 1 };
        });
        expect((await place()).beside, 'on a wide screen the button is to the right of the text').toBe(true);
        await page.setViewportSize({ width: 390, height: 800 });
        expect((await place()).below, 'on a phone the button is below the text, lined up with it').toBe(true);
        await btn.click();
        await expect(page.locator('#checklistView')).toBeVisible();
        await expect(page.locator('#wizardView')).toBeHidden();
      }
    });

    test('105. The checklist adaptive note shows once and stays dismissed, including after switching from the wizard', async ({ page }) => {
      test.setTimeout(24000);
      {
        await checkAgeGate(page);
        await page.locator('.start-checklist-link').click();
        const note = page.locator('#checklistAdaptiveNote');
        await expect(note).toBeVisible();
        await note.getByRole('button', { name: 'Dismiss tip' }).click();
        await expect(note).toBeHidden();
        expect(await page.evaluate(() => localStorage.getItem('adaptiveNoteSeen'))).toBe('1');
        await page.locator('#cbHomeBtn').click();
        await page.locator('.start-checklist-link').click();
        await expect(note).toBeHidden();
        await page.locator('#checklistAgeConfirm').check();
        await page.locator('#checklistDisclaimerConfirm').check();
        await answerOldDefaults(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await page.locator('#ubRestartBtn').click();
        await page.getByRole('button', { name: /Confirm/ }).click();
        await page.locator('#dlgDisclaimer').getByRole('button', { name: 'Close' }).click();
        await expect(page.locator('#startView')).toBeVisible();
        await page.locator('.start-checklist-link').click();
        await expect(note).toBeVisible();
      }
      await freshPage(page);
      {
        await openWizard(page);
        await page.getByRole('button', { name: 'Switch view' }).click();
        await expect(page.locator('#checklistView')).toBeVisible();
        await expect(page.locator('#checklistAdaptiveNote')).toBeVisible();
      }
    });

    test('111. Welcome-back "Recent changes" link is a plain-English, contraction-free label, and a small link rather than a button', async ({ page }) => {
      await openChecklist(page);
      await page.getByRole('button', { name: 'Show my plan' }).click();
      await reloadUntil(page, () => page.locator('#welcomeBackView').isVisible());
      const link = page.locator('#welcomeNormal .welcome-changes a');
      await expect(link).toContainText('Recent changes');
      await expect(page.locator('#welcomeNormal .welcome-changes'), 'it says where it goes, since GitHub is a separate site').toContainText('(on GitHub, opens in a new tab)');
      await expect(page.locator('#welcomeNormal .btn-group a, #welcomeOutdated .btn-group a'), 'it no longer sits among the buttons with the same weight as New plan').toHaveCount(0);
      await expect(page.locator('#welcomeOutdated .welcome-changes a')).toContainText('Recent changes');
      await expect(link).not.toContainText("what's");
      await expect(link).not.toContainText('what has');
    });

    test('138. Checklist intro, generate button and sticky bar agree from every entry point', async ({ page }) => {
      const state = () => page.evaluate(() => ({
        intro: document.getElementById('checklistIntroText').textContent.trim(),
        label: document.getElementById('checklistGenerateBtn').textContent.trim(),
        hidden: document.getElementById('checklistGenerateBtn').classList.contains('hidden'),
        sticky: document.getElementById('checklistStickyBar').classList.contains('hidden')
          ? null : document.querySelector('#checklistStickyBar button').textContent.trim(),
      }));
      const agrees = (s) => {
        const named = (s.intro.match(/"([^"]+)"/) || [])[1];
        return s.hidden ? (named === 'Update my plan' && s.sticky === 'Update my plan')
                        : (named === 'Show my plan' && s.label === 'Show my plan' && s.sticky === null);
      };

      await openChecklist(page);
      expect(agrees(await state())).toBe(true);

      await page.getByRole('button', { name: 'Show my plan' }).click();
      await page.getByRole('button', { name: 'Edit plan' }).click();
      expect(agrees(await state())).toBe(true);

      await page.getByRole('button', { name: 'Switch view' }).click();
      await page.getByRole('button', { name: 'Switch view' }).click();
      expect(agrees(await state())).toBe(true);
    });

    test('147. Switching to the step-by-step view starts at the first unanswered question, at the age question without the confirmations, and never where an earlier visit left off', async ({ page }) => {
      test.setTimeout(40000);
      {
        await openBlankChecklist(page);

        await page.getByRole('button', { name: 'Switch view' }).click();
        await expect(page.locator('#wizardStepFieldset legend'),
          'touching nothing leaves the switch at the first question, as before')
          .toContainText('What do you need to update on your documents?');

        await page.getByRole('button', { name: 'Switch view' }).click();
        await page.locator('input[name="chkRegion"][value="s"]').check();
        await page.locator('#chkDeedPoll').check();
        await page.locator('#chkHMRC').check();
        await page.locator('input[name="chkDrivingLicenceOpt"][value="none"]').check();
        await page.getByRole('button', { name: 'Switch view' }).click();
        expect(await page.evaluate(() => questions[window.step].id),
          'the goal is still unanswered, so it is asked before anything the checklist answered later').toBe('goalParts');

        await page.getByRole('button', { name: 'Switch view' }).click();
        await page.locator('#chkGoalName').check();
        await page.locator('#chkGoalGender').check();
        await page.locator('input[name="chkBirthRegion"][value="s"]').check();
        await page.getByRole('button', { name: 'Switch view' }).click();
        const furthest = await page.evaluate(() => questions.findIndex(q => q.id === 'driving'));
        expect(await page.evaluate(() => window.step)).toBeGreaterThan(furthest);
        expect(['passport', 'visa']).toContain(await page.evaluate(() => questions[window.step].id));

        await page.locator('#wizardBackBtn').click();
        expect(await page.evaluate(() => questions[window.step].id),
          'Back still walks through the questions the checklist already answered').toBe('driving');
      }
      await freshPage(page);
      {
        await openBlankChecklist(page);
        await page.locator('#chkGRCNo').check();
        await page.getByRole('button', { name: 'Switch view' }).click();
        await expect(page.locator('#wizardStepFieldset legend'),
          'the wizard used to open at its last question, so one answer built a plan with no goal or region')
          .toContainText('What do you need to update on your documents?');
      }
      await freshPage(page);
      {
        await openWizard(page);
        for (let i = 0; i < 4; i++) await wizardNext(page);
        expect(await page.evaluate(() => window.step)).toBeGreaterThan(0);
        await page.getByRole('button', { name: 'Back to start' }).click();
        await openBlankChecklist(page);
        await page.getByRole('button', { name: 'Switch view' }).click();
        await expect(page.locator('#wizardStepFieldset legend'),
          'startChecklist() used to keep the old step, so the wizard opened where the earlier visit stopped')
          .toContainText('What do you need to update on your documents?');
      }
      await freshPage(page);
      {
        await page.locator('.start-checklist-link').click();
        await page.locator('#chkRegionEW').check();
        await page.getByRole('button', { name: 'Switch view' }).click();
        await expect(page.locator('#wizardStepFieldset legend'),
          'a plan must never be built without the age and disclaimer confirmations')
          .toContainText('Are you aged 16 or over?');
      }
    });

    test('150. Editing a plan after a reload does not reopen the age gate', async ({ page }) => {
      await openWizard(page);
      for (let i = 0; i < 30; i++) {
        if (await page.locator('#planView').isVisible()) break;
        await wizardNext(page);
      }
      await expect(page.locator('#planView')).toBeVisible();
      const inSession = await page.evaluate(() => window.step);

      await reloadUntil(page, () => page.getByRole('button', { name: 'Continue my plan' }).isVisible());
      await page.getByRole('button', { name: 'Continue my plan' }).click();
      await page.getByRole('button', { name: /Edit plan/ }).click();

      const landed = await page.evaluate(() => questions[window.step].id);
      expect(landed).not.toBe('age');
      expect(landed).not.toBe('disclaimer');
      await expect(page.locator('#wizardStepFieldset legend'))
        .toContainText('What do you need to update on your documents?');

      expect(await page.evaluate(() => {
        const q = questions[window.step];
        return !q.cond || q.cond();
      }), 'every question it can land on is one that currently applies').toBe(true);
      expect(inSession).toBeGreaterThan(0);
    });

    test('316. Delete all saved data asks first, removes everything including answers held by the page, cancels quietly, and keeps the disclaimer closed', async ({ page }) => {
      test.setTimeout(40000);
      {
        await page.evaluate(() => localStorage.setItem('theme', 'dark'));
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('#planView')).toBeVisible();
        expect(await page.evaluate(() => Object.keys(localStorage).length)).toBeGreaterThan(3);
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await expect(page.locator('#dlgSettings').getByLabel('Dark')).toBeChecked();
        const btn = page.locator('#deleteAllDataBtn');
        await btn.click();
        await expect(btn, 'one press only asks for confirmation').toHaveText(/Confirm\?/);
        expect(await page.evaluate(() => localStorage.getItem('appState')), 'nothing is deleted before the second press').not.toBeNull();
        await btn.click();
        await expect(page.locator('#dlgSettings')).toBeHidden();
        await expect(page.locator('#startView')).toBeVisible();
        expect(await page.evaluate(() => Object.keys(localStorage)), 'not even the theme or the disclaimer note is kept').toEqual([]);
        await expect(page.locator('#liveRegion')).toHaveText('Everything this planner saved on this device has been deleted.');
        const disclaimer = page.locator('#dlgDisclaimer');
        if (await disclaimer.isVisible()) await disclaimer.getByRole('button', { name: 'Close' }).click();
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await expect(page.locator('#dlgSettings').getByLabel('Match my device'), 'the theme goes back to the device setting once its choice is deleted').toBeChecked();
      }
      await freshPage(page);
      {
        await openLinkedPlan(page, { goal: 'name' });
        expect(await page.evaluate(() => Object.keys(wizardState).length)).toBeGreaterThan(0);
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await page.locator('#deleteAllDataBtn').click();
        await page.locator('#deleteAllDataBtn').click();
        const disclaimer = page.locator('#dlgDisclaimer');
        if (await disclaimer.isVisible()) await disclaimer.getByRole('button', { name: 'Close' }).click();
        await expect(page.locator('#startWizardBtn')).toBeVisible();
        expect(await page.evaluate(() => Object.keys(wizardState).length), 'no answers from the deleted plan are left in the page').toBe(0);
      }
      await freshPage(page);
      {
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        const btn = page.locator('#deleteAllDataBtn');
        await btn.click();
        await expect(btn).toContainText('Confirm?');
        await page.keyboard.press('Escape');
        await page.evaluate(() => { window.__said = []; const lr = document.getElementById('liveRegion'); new MutationObserver(() => window.__said.push(lr.textContent)).observe(lr, { childList: true, characterData: true, subtree: true }); });
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await expect(btn, 'the button is back to normal when Settings opens again').toHaveText('Delete all saved data');
        await page.waitForTimeout(4500);
        expect(await page.evaluate(() => window.__said.filter(t => t && t.includes('Nothing was deleted'))), 'no message about it later').toEqual([]);
      }
      await freshPage(page);
      {
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await page.locator('#deleteAllDataBtn').click();
        await page.locator('#deleteAllDataBtn').click();
        const dlg = page.locator('#dlgDisclaimer');
        await expect(dlg).toBeVisible();
        await dlg.getByRole('button', { name: 'Close' }).first().click();
        await expect.poll(() => page.evaluate(() => localStorage.getItem('disclaimerSeen')), 'closing it is saved, as on a first visit, so it does not open again').toBe('1');
        await page.waitForTimeout(500);
        expect(await page.evaluate(() => localStorage.getItem('disclaimerSeen')), 'and stays saved').toBe('1');
      }
    });

    test('317. Temporary visit can be turned on from the start screen or Settings, deletes what was saved, and saves again when turned off', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        const off = page.locator('#chkDisableSaving');
        await off.click();
        await off.click();
        await expect(off).toBeChecked();
        expect(await page.evaluate(() => Object.keys(localStorage)), 'what was saved before is deleted at once').toEqual([]);
        await page.locator('#dlgSettings').getByRole('button', { name: 'Close' }).click();
        await expect(page.locator('#planView'), 'the plan stays on screen for this visit').toBeVisible();
        const firstBtn = page.locator('.step-state-btn[data-track-id]').first();
        await firstBtn.click();
        await expect(firstBtn).toHaveAttribute('data-state', '1');
        expect(await page.evaluate(() => Object.keys(localStorage)), 'progress is kept in memory only').toEqual([]);

        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await off.uncheck();
        const trackId = await firstBtn.getAttribute('data-track-id');
        expect(await page.evaluate(id => localStorage.getItem('st_' + id), trackId), 'turning saving back on saves what is on screen').toBe('1');
        expect(await page.evaluate(() => localStorage.getItem('appState'))).not.toBeNull();
      }
      await freshPage(page);
      {
        const start = page.locator('#chkTempVisitStart');
        await expect(page.locator('#startView').getByLabel(/^Temporary visit/)).toBeVisible();
        expect(await page.locator('.temp-visit-start').evaluate(el => [...el.querySelectorAll('span')].filter(x => x.getBoundingClientRect().width > 1).map(x => x.textContent.trim())), 'the box shows only its name').toEqual(['Temporary visit']);
        await expect(start, 'screen readers still hear what it does').toHaveAccessibleDescription('Nothing is saved on this device for this visit.');
        expect(await page.locator('.temp-visit-start').evaluate(el => getComputedStyle(el).borderTopStyle), 'a dashed edge hints that the visit is not kept').toBe('dashed');
        await page.evaluate(() => localStorage.setItem('disclaimerSeen', '1'));
        await start.click();
        await expect(start).toBeChecked();
        expect(await page.evaluate(() => Object.keys(localStorage)), 'ticking it deletes what was saved, such as closing the disclaimer').toEqual([]);
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await expect(page.locator('#chkDisableSaving'), 'Settings shows the same choice').toBeChecked();
        await page.keyboard.press('Escape');
        await page.locator('.start-checklist-link').click();
        await page.locator('#checklistAgeConfirm').check();
        await page.locator('#checklistDisclaimerConfirm').check();
        await answerOldDefaults(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('#planView')).toBeVisible();
        expect(await page.evaluate(() => Object.keys(localStorage)), 'a plan made on a temporary visit is not saved').toEqual([]);
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await page.locator('#chkDisableSaving').uncheck();
        await expect(start, 'unticking it in Settings unticks the start screen box too').not.toBeChecked();
        expect(await page.evaluate(() => localStorage.getItem('appState')), 'saving is back on').not.toBeNull();
      }
    });

    test('329. With a saved plan, turning off saving asks for a second tick within 10 seconds, and deletes nothing if the countdown runs out', async ({ page }) => {
      test.setTimeout(24000);
      await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
      await page.locator('#chkDisableSaving').click();
      await expect(page.locator('#chkDisableSaving'), 'with no plan saved there is nothing to lose, so one tick is enough').toBeChecked();
      expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
      await page.locator('#chkDisableSaving').click();
      await expect(page.locator('#chkDisableSaving')).not.toBeChecked();
      await page.keyboard.press('Escape');
      await openChecklist(page);
      await page.getByRole('button', { name: 'Show my plan' }).click();
      const saved = await page.evaluate(() => Object.keys(localStorage).sort());
      expect(saved.length).toBeGreaterThan(3);
      await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
      const off = page.locator('#chkDisableSaving');
      const text = page.locator('#disableSavingText');
      await pauseClock(page);
      await off.click();
      await expect(off, 'the box stays unticked until the second tick').not.toBeChecked();
      await expect(text).toHaveText('Confirm? This will delete your existing plan · 10s');
      await expect(off).toHaveAttribute('aria-label', /^Confirm: tick again within 10 seconds to delete your existing plan/);
      expect(await page.evaluate(() => Object.keys(localStorage).sort()), 'nothing is deleted after one tick').toEqual(saved);
      await page.clock.runFor(1100);
      await expect(text).toHaveText('Confirm? This will delete your existing plan · 9s');

      await page.clock.runFor(9500);
      await expect(text, 'the countdown runs out and the label goes back').toHaveText('Temporary visit');
      await expect(off).not.toHaveAttribute('aria-label', /.*/);
      await expect(off).not.toBeChecked();
      await expect(page.locator('#liveRegion')).toHaveText('Nothing was deleted. Saving is still on.');
      expect(await page.evaluate(() => Object.keys(localStorage).sort()), 'nothing is deleted when the countdown runs out').toEqual(saved);

      await off.click();
      await off.click();
      await expect(off).toBeChecked();
      await expect(text).toHaveText('Temporary visit');
      expect(await page.evaluate(() => Object.keys(localStorage)), 'a second tick in time deletes everything').toEqual([]);
    });

    test('318. The print panel can give the printout a neutral title, and puts the real title back afterwards', async ({ page }) => {
      await openChecklist(page);
      await page.getByRole('button', { name: 'Show my plan' }).click();
      const title = await page.title();
      await page.evaluate(() => {
        window._printed = [];
        window.print = () => {
          window.dispatchEvent(new Event('beforeprint'));
          window._printed.push({ title: document.title, neutral: document.documentElement.classList.contains('print-neutral') });
          window.dispatchEvent(new Event('afterprint'));
        };
      });
      await openPlanMenuIfCollapsed(page);
      await page.getByRole('button', { name: 'Print or save as PDF' }).click();
      const dlg = page.locator('#dlgPrint');
      await expect(dlg).toBeVisible();
      await expect(dlg.getByRole('button', { name: 'Close' })).toBeFocused();
      const neutral = dlg.getByLabel(/Use a neutral title/);
      await expect(neutral, 'the usual title is kept unless the person asks').not.toBeChecked();
      await dlg.getByRole('button', { name: 'Print', exact: true }).click();
      await expect(dlg).toBeHidden();
      await openPlanMenuIfCollapsed(page);
      await page.getByRole('button', { name: 'Print or save as PDF' }).click();
      await neutral.check();
      await dlg.getByRole('button', { name: 'Print', exact: true }).click();
      expect(await page.evaluate(() => window._printed)).toEqual([
        { title, neutral: false },
        { title: 'Personal document checklist', neutral: true },
      ]);
      expect(await page.title(), 'the tab title comes back after printing').toBe(title);
      expect(await page.evaluate(() => document.documentElement.classList.contains('print-neutral'))).toBe(false);
    });

    test('319. A saved copy of the page says it does not update itself', async ({ page }) => {
      expect(await page.evaluate(() => location.protocol)).toBe('file:');
      await page.locator('.footer-links').getByRole('button', { name: 'About' }).click();
      const notice = page.locator('#dlgAbout #fileStaleNotice');
      await expect(notice).toBeVisible();
      await expect(notice).toContainText('It does not update itself, so its guidance may be out of date.');
      await expect(page.locator('#dlgAbout'), 'iPhone and iPad users are told the Files preview may not run it').toContainText('Files app may not work');
    });

  });

  test.describe('Locks, gating & validation', () => {
    test('8. Checklist options are greyed out until they apply, the visa lock follows the passport status, and every greyed-out option says why', async ({ page }) => {
      test.setTimeout(30000);
      {
        await openChecklist(page);
        await expect(page.getByLabel('NHS record')).toBeEnabled();
        await expect(page.getByLabel('HMRC and taxes')).toBeEnabled();
        await expect(page.locator('#wrapNHS .note')).toContainText('already updated');
        await expect(page.locator('#wrapHMRC .note')).toContainText('already updated');
        await expect(page.locator('input[name="chkDrivingLicenceOpt"][value="updated"]')).toBeDisabled();
        await page.getByLabel(/Deed poll or statutory declaration/).check();
        await expect(page.locator('input[name="chkDrivingLicenceOpt"][value="updated"]')).toBeEnabled();
        await page.locator('#chkGoalName').uncheck();
        await page.locator('#chkGoalGender').check();
        await expect(page.locator('#wrapDeedPoll')).toBeVisible();
        await expect(page.locator('#wrapDeedPoll .label-dp-gender')).toBeVisible();
        await expect(page.locator('#wrapDeedPoll .label-dp-dft')).toBeHidden();
        await expect(page.getByLabel('NHS record')).toBeEnabled();
        await expect(page.getByLabel('HMRC and taxes')).toBeVisible();
        await page.locator('#chkGoalName').check();
        await page.locator('#chkGoalGender').uncheck();
        await expect(page.locator('#wrapGRC')).toBeHidden();
        await expect(page.locator('#wrapVisa')).toBeVisible();
        await expect(page.locator('#wrapVisa .chk-q')).toContainText('Do you have a visa or eVisa?');
        await expect(page.locator('#chkVisaNone')).toBeChecked();
        await expect(page.locator('#wrapDWP')).toBeVisible();
        for (const region of ['#chkRegionEW', '#chkRegionWales', '#chkRegionScot', '#chkRegionNI']) {
          await page.locator(region).check();
          for (const emp of ['#chkEmployedNo', '#chkEmployedNeeds', '#chkEmployedUpdated']) {
            await page.locator(emp).check();
            await expect(page.locator('#wrapDBS'),
              `${region} with ${emp}: job seekers and prospective students need a check most, so it does not depend on work records`).toBeVisible();
            await expect(page.locator('#wrapDWP')).toBeVisible();
          }
        }
        await page.locator('#chkRegionOut').check();
        await expect(page.locator('#wrapDBS'), 'DBS, Disclosure Scotland and AccessNI checks are for people in the UK').toBeHidden();
        await page.locator('#chkRegionEW').check();
        await page.getByLabel(/I've already updated my records/).check();
        await expect(page.locator('#wrapDBS')).toBeVisible();
        await page.getByLabel(/Deed poll or statutory declaration/).uncheck();
        await expect(page.locator('#chkVisaUpdated')).toBeDisabled();
        await expect(page.locator('#chkVisaUpdated')).toHaveAttribute('aria-describedby', 'lock-visa-reason');
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await expect(page.locator('#chkVisaUpdated')).toBeDisabled();
        await expect(page.locator('#chkVisaUpdated')).toHaveAttribute('aria-describedby', 'lock-visa-reason');
        await page.getByLabel(/Deed poll or statutory declaration/).check();
        await expect(page.locator('#chkVisaUpdated')).toBeDisabled();
        await page.locator('input[name="chkPassportOpt"][value="updated"]').check();
        await expect(page.locator('#chkVisaUpdated')).toBeEnabled();
      }
      await freshPage(page);
      {
        await openChecklist(page);
        for (const [input, note] of [['#chkPassportUpdated', '#lock-passport-reason'], ['#chkDrivingLicenceUpdated', '#lock-driving-reason'], ['#chkVisaUpdated', '#lock-visa-reason']]) {
          await expect(page.locator(input)).toBeDisabled();
          await expect(page.locator(note)).toBeVisible();
          await expect(page.locator(input)).toHaveAttribute('aria-describedby', note.slice(1));
        }
        await expect(page.locator('#lock-passport-reason')).toHaveText(/deed poll or statutory declaration/);
        await page.getByLabel(/Deed poll or statutory declaration/).check();
        await expect(page.locator('#lock-passport-reason')).toBeHidden();
        await expect(page.locator('#chkPassportUpdated')).not.toHaveAttribute('aria-describedby', /.*/);

        await page.goto(filePath);
        await openWizard(page);
        for (let i = 0; i < 30 && !(await page.locator('#wizardForm').getByText('What is the status of your passport?').isVisible()); i++) {
          const deed = page.locator('#wizardForm').getByText('Do you have a deed poll');
          if (await deed.isVisible()) { await page.locator('#wizardForm').getByLabel('No', { exact: true }).check(); await page.locator('#wizardNextBtn').click(); continue; }
          await wizardNext(page);
        }
        const locked = page.locator('#wizardForm input[type="radio"]:disabled');
        await expect(locked).toHaveCount(1);
        const noteId = await locked.getAttribute('aria-describedby');
        await expect(page.locator(`#${noteId}`)).toBeVisible();
        await expect(page.locator(`#${noteId}`)).toHaveText(/deed poll or statutory declaration/);
      }
    });

    test('41. Checklist sections run documents before long-term goals, numbered without gaps, and the birth certificate name question shows only where it applies', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openChecklist(page);
        await page.locator('input[name="chkBirthRegion"][value="e"]').check();
        await page.locator('#chkGoalName').check();
        await page.locator('#chkGoalGender').uncheck();
        await expect(page.locator('#wrapBirthCertName')).toBeHidden();
        await expect(page.locator('#wrapSectionLongterm'),
          'name-only plus an England birth leaves the whole section empty, so it hides').toBeHidden();
        await page.locator('input[name="chkBirthRegion"][value="s"]').check();
        await expect(page.locator('#wrapSectionLongterm')).toBeVisible();
        await expect(page.locator('#wrapBirthCertName')).toBeVisible();
      }
      await freshPage(page);
      {
        await openChecklist(page);
        const labels = () => page.evaluate(() =>
          [...document.querySelectorAll('#checklistView > fieldset[data-section-label]')].filter(f => f.offsetParent)
            .map(f => f.querySelector('legend').textContent.trim()));

        let ls = await labels();
        expect(ls.map(l => l.replace(/^\d+\.\s*/, ''))).toEqual(
          ['About you', 'Your current documents', 'Your situation', 'Long-term goals', 'Plan extras']);
        expect(ls.map(l => Number(l.match(/^(\d+)/)[1]))).toEqual([1, 2, 3, 4, 5]);

        await expect(page.locator('#wrapSectionBasics .chk-q').first())
          .toContainText('What do you need to update on your documents?');

        await page.locator('input[name="chkBirthRegion"][value="s"]').check();
        ls = await labels();
        expect(ls.map(l => l.replace(/^\d+\.\s*/, '')),
          'the Scotland-only birth certificate question joins the same section, it does not open a new one').toEqual(
          ['About you', 'Your current documents', 'Your situation', 'Long-term goals', 'Plan extras']);
        await expect(page.locator('#wrapBirthCertName')).toBeVisible();

        await page.locator('input[name="chkBirthRegion"][value="e"]').check();
        await page.locator('#chkGoalGender').uncheck();
        await expect(page.locator('#wrapSectionLongterm'),
          'with nothing long-term left to ask, the section hides rather than showing an empty heading').toBeHidden();
        expect(await labels()).toHaveLength(4);
        expect((await labels())[3], 'the extras move up to 4 when long-term goals are hidden').toBe('4. Plan extras');
      }
    });

    test('45. None of these and All of these in the services question tick and untick only the services shown, in the checklist and the step-by-step questions, and follow Council Tax being shown or hidden', async ({ page }) => {
      test.setTimeout(54000);
      {
        await openChecklist(page);
        await page.locator('#chkSvcBanks').check();
        await expect(page.locator('#chkSvcBanks')).toBeChecked();
        await page.locator('#chkSvcNone').check();
        await expect(page.locator('#chkSvcBanks')).toBeDisabled();
        await expect(page.locator('#chkSvcBanks')).not.toBeChecked();
        await page.locator('#chkSvcNone').uncheck();
        await expect(page.locator('#chkSvcBanks')).toBeEnabled();
      }
      await freshPage(page);
      {
        {
          await openChecklist(page);
          await page.locator('#chkSvcNone').check();
          await expect(page.locator('#chkSvcBanks')).toBeDisabled();
          await page.locator('#chkSvcAll').check();
          await expect(page.locator('#chkSvcNone')).not.toBeChecked();
          const boxes = page.locator('.chk-service');
          const count = await boxes.count();
          for (let i = 0; i < count; i++) {
            await expect(boxes.nth(i)).toBeChecked();
            await expect(boxes.nth(i)).toBeEnabled();
          }
          await page.locator('#chkSvcBanks').uncheck();
          await expect(page.locator('#chkSvcBanks')).toBeEnabled();
          await expect(page.locator('#chkSvcInsurance')).toBeChecked();
          await expect(page.locator('#chkSvcAll')).not.toBeChecked();
        }
        await freshPage(page);
        {
          await openWizard(page);
          await page.evaluate(() => {
            wizardState.svcNone = 'yes';
            step = questions.findIndex(q => q.id === 'services');
            renderWizard(false);
          });
          await expect(page.locator('#wizardStepFieldset legend')).toContainText('Do you need to update any of these services?');
          await expect(page.locator('.multi-none')).toBeChecked();
          await page.locator('.multi-all').check();
          await expect(page.locator('.multi-none')).not.toBeChecked();
          const boxes = page.locator('.multi-opt');
          const count = await boxes.count();
          for (let i = 0; i < count; i++) {
            await expect(boxes.nth(i)).toBeChecked();
            await expect(boxes.nth(i)).toBeEnabled();
          }
          await boxes.first().uncheck();
          await expect(boxes.first()).toBeEnabled();
          await expect(page.locator('.multi-all')).not.toBeChecked();
        }
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.locator('#wrapRegion input[value="out"]').check();
        await expect(page.locator('#chkSvcCouncil'), 'Council Tax is not offered to someone living outside the UK').toBeHidden();
        const shown = page.locator('.chk-service:visible');
        for (const cb of await shown.all()) await cb.check();
        await expect(page.locator('#chkSvcAll'), 'ticking every service shown ticks All of these').toBeChecked();
        await page.locator('#chkSvcAll').uncheck();
        await expect(page.locator('.chk-service:checked'), 'unticking All of these clears the services').toHaveCount(0);
        await page.locator('#chkSvcAll').check();
        await expect(page.locator('#chkSvcCouncil'), 'All of these does not tick the hidden Council Tax choice').not.toBeChecked();
        await expect(page.locator('.chk-service:visible:not(:checked)')).toHaveCount(0);

        await freshPage(page);
        await openWizard(page);
        await page.evaluate(() => { step = questions.findIndex(q => q.id === 'services'); renderWizard(false); });
        await page.locator('.multi-all').check();
        await page.locator('.multi-all').uncheck();
        await expect(page.locator('.multi-opt:checked'), 'unticking All of these clears the services in the step-by-step questions too').toHaveCount(0);
      }
      await freshPage(page);
      {
        await openChecklist(page);
        const all = page.locator('#chkSvcAll'), council = page.locator('#chkSvcCouncil');
        await page.locator('#wrapRegion input[value="e"]').check();
        for (const cb of await page.locator('.chk-service:visible').all()) if (await cb.getAttribute('id') !== 'chkSvcCouncil') await cb.check();
        await expect(all).not.toBeChecked();
        await page.locator('#wrapRegion input[value="out"]').check();
        await expect(all, 'every service shown is ticked once Council Tax is hidden').toBeChecked();
        await page.locator('#wrapRegion input[value="e"]').check();
        await expect(council).toBeVisible();
        await expect(all, 'Council Tax is shown again and not ticked').not.toBeChecked();
        await council.check();
        await expect(all).toBeChecked();
        await page.locator('#wrapRegion input[value="out"]').check();
        expect(await page.evaluate(() => wizardState.services.includes('council')), 'a hidden Council Tax choice is not saved or put in links').toBe(false);
      }
    });

    test('61. The checklist goal warning shows under the question, and does not come back on a fresh checklist', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openChecklist(page);
        await page.locator('#chkGoalName').uncheck();
        await page.locator('#chkGoalGender').uncheck();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('#checklistGoalWarning')).toBeVisible();
        await expect(page.locator('#checklistGoalWarning')).toContainText('Choose at least one option to continue.');
        await expect(page.locator('#checklistWarning')).toBeHidden();
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.locator('#chkGoalName').uncheck();
        await page.locator('#chkGoalGender').uncheck();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('#checklistGoalWarning')).toBeVisible();
        await page.locator('#cbHomeBtn').click();
        await expect(page.locator('#startView')).toBeVisible();
        await page.locator('.start-checklist-link').click();
        await expect(page.locator('#checklistGoalWarning')).toBeHidden();
      }
    });

    test('67. People living outside the UK can choose it in the checklist, keep it, and get benefits, the electoral register and the overseas deed poll rule', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openChecklist(page);
        await page.locator('#chkRegionOut').check();
        await expect(page.locator('#chkRegionOut')).toBeChecked();
        await page.locator('#chkGoalGender').uncheck();
        await page.locator('#chkGoalGender').check();
        await expect(page.locator('#chkRegionOut')).toBeChecked();
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.locator('#chkRegionOut').check();
        await expect(page.locator('#wrapDWP'), 'British people abroad can still get a UK State Pension').toBeVisible();
        await expect(page.locator('#wrapNHS')).toBeHidden();
        await expect(page.locator('#wrapNewGP')).toBeHidden();
        await expect(page.locator('#wrapDBS')).toBeHidden();
        await expect(page.locator('#chkSvcElectoral'), 'overseas voters can register').toBeVisible();
        await expect(page.locator('#chkSvcCouncil')).toBeHidden();
        await page.locator('#chkDWP').check();
        await page.locator('#chkSvcElectoral').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('li[data-item-id="trk_dwp"]')).toContainText('International Pension Centre');
        await expect(page.locator('#svc_detail_electoral')).toContainText('overseas voter');
        await expect(page.locator('#svc_detail_electoral')).not.toContainText('local council');
        const firstStep = page.locator('li[data-item-id="trk_deedpoll"]');
        await expect(firstStep).toContainText('permanent resident overseas');
        await expect(firstStep.locator('.item-badge', { hasText: 'Approximate cost' }),
          'the cost depends on the country, so there is no badge').toHaveCount(0);
        await expect(page.locator('li[data-item-id="trk_nhs"], li[data-item-id="trk_newgp"], li[data-item-id="trk_dbs"]')).toHaveCount(0);
      }
    });

    test('73. Wizard: NHS/HMRC never skipped or locked; driving licence locks instead of silently discarding; newGP and HMRC shown for gender-only', async ({ page }) => {
      await openWizard(page);
      await page.evaluate(() => {
        wizardState.region = 'e';
        wizardState.birthRegion = 'e';
        wizardState.goal = 'name';
        wizardState.deedpoll = 'no';
        step = questions.findIndex(q => q.id === 'nhs');
        renderWizard(false);
      });
      await expect(page.locator('#wizardStepFieldset legend')).toContainText('NHS');
      await expect(page.locator('input[name="ans"]')).toHaveCount(2);
      await expect(page.locator('input[name="ans"]:disabled')).toHaveCount(0);

      await page.evaluate(() => { step = questions.findIndex(q => q.id === 'hmrc'); renderWizard(false); });
      await expect(page.locator('#wizardStepFieldset legend')).toContainText('HMRC');
      await expect(page.locator('input[name="ans"]:disabled')).toHaveCount(0);

      await page.evaluate(() => { step = questions.findIndex(q => q.id === 'driving'); renderWizard(false); });
      await expect(page.locator('input[name="ans"][value="updated"]')).toBeDisabled();

      await page.evaluate(() => {
        wizardState.goal = 'gender';
        step = questions.findIndex(q => q.id === 'newGP');
        renderWizard(false);
      });
      await expect(page.locator('#wizardStepFieldset legend')).toContainText('GP');

      await page.evaluate(() => { step = questions.findIndex(q => q.id === 'hmrc'); renderWizard(false); });
      await expect(page.locator('#wizardStepFieldset legend')).toContainText('HMRC');
      await expect(page.locator('input[name="ans"]:disabled')).toHaveCount(0);

      await page.evaluate(() => { step = questions.findIndex(q => q.id === 'driving'); renderWizard(false); });
      await expect(page.locator('input[name="ans"][value="updated"]')).toBeEnabled();
    });

    test('74. The visa question sets both saved answers, locks and cascades with the passport, and produces the eVisa step', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openWizard(page);
        await page.evaluate(() => {
          Object.assign(wizardState, { region:'e', birthRegion:'e', goal:'both', goalParts:['name','gender'], visa:'needs_update', deedpoll:'yes', nhs:'yes', newGP:'no', hmrc:'yes', driving:'none', passport:'needs_update', employment:'no', dbs:'no', dwp:'no', services:[], svcNone:'yes', vehicle:'no', student:'no', birthCertName:'no', birthCert:'no', grc:'no' });
          step = questions.findIndex(q => q.id === 'visa');
          renderWizard(false);
        });
        await expect(page.locator('input[name="ans"][value="updated"]')).toBeDisabled();
        await expect(page.locator('input[name="ans"][value="needs_update"]')).toBeEnabled();
        await expect(page.locator('input[name="ans"][value="none"]')).toBeEnabled();
        await page.evaluate(() => { wizardState.passport = 'updated'; renderWizard(false); });
        await expect(page.locator('input[name="ans"][value="updated"]')).toBeEnabled();
        await page.evaluate(() => {
          wizardState.passport = 'needs_update';
          wizardState.visa = 'needs_update';
          step = questions.findIndex(q => q.id === 'grc');
          renderWizard(false);
        });
        await page.locator('input[name="ans"][value="no"]').check();
        await finishWizard(page);
        await expect(page.locator('#planContent')).toContainText('UK eVisa and UKVI');
        await expect(page.locator('#planContent')).toContainText('Home country passport');
        await expect(page.locator('#planContent')).not.toContainText('UK passport:');
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.getByLabel(/Deed poll or statutory declaration/).check();
        await page.locator('input[name="chkPassportOpt"][value="updated"]').check();
        await page.locator('#chkVisaUpdated').check();
        expect(await page.evaluate(() => [wizardState.visa, wizardState.citizen, wizardState.visaUpdated]))
          .toEqual(['updated', 'yes', 'yes']);
        await page.getByLabel(/Deed poll or statutory declaration/).uncheck();
        expect(await page.evaluate(() => [wizardState.visa, wizardState.citizen, wizardState.visaUpdated]))
          .toEqual(['needs_update', 'yes', 'no']);
        await page.locator('#chkVisaNone').check();
        expect(await page.evaluate(() => [wizardState.visa, wizardState.citizen, wizardState.visaUpdated]))
          .toEqual(['none', 'no', 'no']);
      }
    });

    test('80. An unanswered question stops the plan in both views and is pointed to, a hidden question is not required, and switching view asks it', async ({ page }) => {
      test.setTimeout(40000);
      {
        await openBlankChecklist(page);
        await page.locator('#chkGoalName').check();
        await page.locator('#chkGoalGender').check();
        for (const id of ['#chkRegionEW', '#chkBirthRegionEW', '#chkVisaNone', '#chkEmployedNo', '#chkGRCNo']) {
          await page.locator(id).check();
        }
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('#wrapDrivingLicence #checklistAnswerWarning'),
          'the driving licence is the first unanswered question on the page').toBeVisible();
        await expect(page.locator('#planView')).toBeHidden();

        await page.getByRole('button', { name: 'Switch view' }).click();
        await expect(page.locator('#wizardStepFieldset legend'),
          'the checklist never answered the driving licence, so the wizard must ask it')
          .toContainText('What is the status of your UK driving licence?');
      }
      await freshPage(page);
      {
        await openBlankChecklist(page);
        await page.locator('#chkGoalName').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const warning = page.locator('#wrapRegion #checklistAnswerWarning');
        await expect(warning).toBeVisible();
        await expect(warning).toHaveText(/Choose an answer to continue\./);
        await expect(warning).toHaveAttribute('role', 'alert');
        await expect(page.locator('#wrapRegion')).toHaveAttribute('aria-describedby', 'checklistAnswerWarning');
        await expect(page.locator('#chkRegionEW'), 'focus goes to the group that needs an answer').toBeFocused();
        await expect(page.locator('#liveRegion')).toHaveText('Please answer: Where do you live?');
        await expect(page.locator('#planView')).toBeHidden();

        await page.locator('#chkRegionScot').check();
        await expect(page.locator('#checklistAnswerWarning'), 'the next change clears the warning').toBeHidden();
        expect(await page.locator('#wrapRegion').getAttribute('aria-describedby')).toBeNull();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('#wrapBirthRegion #checklistAnswerWarning')).toBeVisible();
        await expect(page.locator('#chkBirthRegionEW')).toBeFocused();
        await expect(page.locator('#planView')).toBeHidden();
      }
      await freshPage(page);
      {
        await openBlankChecklist(page);
        await page.locator('#chkGoalName').check();
        for (const id of ['#chkRegionWales', '#chkBirthRegionWales', '#chkDrivingLicenceNone', '#chkPassportNeeds', '#chkVisaNone', '#chkEmployedUpdated']) {
          await page.locator(id).check();
        }
        await expect(page.locator('#wrapGRC'), 'the GRC question is not asked for a name-only change').toBeHidden();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('#planView')).toBeVisible();
      }
      await freshPage(page);
      {
        await openWizard(page);
        await page.evaluate(() => {
          Object.assign(wizardState, { region:'e', birthRegion:'e', goal:'both', goalParts:['name','gender'], citizen:'no', deedpoll:'yes', nhs:'yes', newGP:'no', hmrc:'yes', driving:'none', passport:'needs_update', visa:'none', employment:'no', dbs:'no', dwp:'no', services:[], svcNone:'yes', vehicle:'no', student:'no', grc:'no', birthCertName:'no', birthCert:'no' });
          let last = questions.length - 1;
          while (questions[last].cond && !questions[last].cond()) last--;
          step = last;
          renderWizard(false);
          delete wizardState.passport;
        });
        const answer = page.locator('input[name="ans"]:checked');
        if (await answer.count() === 0) await page.locator('input[name="ans"]:not([disabled])').first().check();
        await page.getByRole('button', { name: /Continue|Show my plan/ }).click();
        await expect(page.locator('#wizardStepFieldset legend'),
          'the passport answer is missing, so it is asked again rather than leaving the passport out of the plan')
          .toContainText('What is the status of your passport?');
        await expect(page.locator('#planView')).toBeHidden();
      }
    });

    test('99. A criminal record check step is offered without work records to update, in every nation', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openChecklist(page);
        await page.locator('#chkEmployedUpdated').check();
        await expect(page.locator('#wrapDBS')).toBeVisible();
        await page.locator('#chkDBS').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.getByText('Work, payroll, and volunteering')).toHaveCount(0);
        await expect(page.getByText('DBS checks', { exact: true })).toBeVisible();
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await expect(page.locator('#chkEmployedNo')).toBeChecked();
        await page.locator('#chkDBS').check();
        let first = true;
        for (const [region, title] of [['#chkRegionEW', 'DBS checks'], ['#chkRegionWales', 'DBS checks'], ['#chkRegionScot', 'Disclosure Scotland checks'], ['#chkRegionNI', 'AccessNI checks']]) {
          if (!first) await page.locator('#ubMakeChangesBtn').click();
          await page.locator(region).check();
          if (first) await page.getByRole('button', { name: 'Show my plan' }).click();
          else await page.locator('#checklistStickyBar button').click();
          first = false;
          await expect(page.locator('li[data-item-id="trk_dbs"] .tmpl-title'), region).toHaveText(title);
          await expect(page.locator('li[data-item-id="trk_hr"]'), 'no work records, so no HR step').toHaveCount(0);
        }
      }
    });

    test('142. The checklist shows which section you are in, and clears it on leaving', async ({ page }) => {
      const label = () => page.locator('#controlBarProgressText').textContent();
      await openChecklist(page);
      await expect(page.locator('#controlBarProgress')).toBeVisible();
      await expect(page.locator('#controlBarProgress')).toHaveAttribute('aria-label', 'Checklist position');
      expect(await label()).toBe('Section 1 of 5: About you');

      const ids = await page.evaluate(() =>
        [...document.querySelectorAll('#checklistView > fieldset[data-section-label]')].filter(f => f.offsetParent).map(f => f.id));
      for (let i = 0; i < ids.length; i++) {
        await page.evaluate((id) => {
          const el = document.getElementById(id);
          const bar = document.getElementById('controlBar').getBoundingClientRect().height;
          window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - bar - 4);
        }, ids[i]);
        await expect.poll(label).toContain(`Section ${i + 1} of ${ids.length}`);
      }

      await page.getByRole('button', { name: 'Show my plan' }).click();
      await expect(page.locator('#controlBarProgress')).toHaveAttribute('aria-label', 'Plan progress');
      expect(await label()).toBe('');
    });

    test('143. Every question, note and input is the same in both views and maps back to the question that owns it', async ({ page }) => {
      test.setTimeout(40000);
      {
        await openChecklist(page);
        const mismatches = await page.evaluate(() => {
          const bad = [];
          for (const reg of ['e', 'w', 's', 'ni', 'out'])
            for (const goal of ['both', 'name', 'gender'])
              for (const emp of ['no', 'needs_update', 'updated'])
                for (const br of ['e', 'w', 's', 'ni']) {
                  Object.assign(wizardState, {
                    region: reg === 'out' ? 'e' : reg, regionOutsideUK: reg === 'out' ? 'yes' : 'no',
                    birthRegion: br, birthOutsideUK: 'no',
                    goal, goalParts: goal === 'both' ? ['name', 'gender'] : [goal], employment: emp,
                  });
                  updateLocks();
                  const askedInWizard = questions
                    .filter(q => q.wrap && (!q.cond || q.cond())).map(q => q.wrap).sort();
                  const shownInChecklist = questions.filter(q => q.wrap)
                    .filter(q => {
                      const el = document.getElementById(q.wrap);
                      return el && !el.classList.contains('hidden');
                    }).map(q => q.wrap).sort();
                  if (JSON.stringify(askedInWizard) !== JSON.stringify(shownInChecklist)) {
                    bad.push({ reg, goal, emp, br, askedInWizard, shownInChecklist });
                  }
                }
          return bad;
        });
        expect(mismatches).toEqual([]);

        const missing = await page.evaluate(() =>
          questions.filter(q => q.wrap && !document.getElementById(q.wrap)).map(q => q.wrap));
        expect(missing).toEqual([]);
      }
      await freshPage(page);
      {
        await openChecklist(page);
        const slots = await page.evaluate(() =>
          [...document.querySelectorAll('#checklistView [data-note]')].map(el => ({
            key: el.dataset.note,
            rendered: el.innerHTML.replace(/\s+/g, ' ').trim(),
            source: (window.NOTES || {})[el.dataset.note],
          })));
        expect(slots.length).toBeGreaterThan(8);
        for (const s of slots) {
          expect(s.source, `NOTES is missing an entry for ${s.key}`).toBeTruthy();
          expect(s.rendered).toBe(s.source.replace(/\s+/g, ' ').trim());
        }

        const inWizard = await page.evaluate(() => {
          const seen = {};
          questions.forEach(q => {
            const t = typeof q.q === 'function' ? q.q() : q.q;
            Object.entries(window.NOTES).forEach(([k, v]) => { if (t.includes(v)) seen[k] = true; });
          });
          return seen;
        });
        for (const key of ['goal', 'visa', 'employment', 'student', 'vehicle', 'services']) {
          expect(inWizard[key],
            `${key} note not found in any wizard question, so the two views have drifted apart`).toBe(true);
        }
      }
      await freshPage(page);
      {
        await openChecklist(page);
        const state = await page.evaluate(() => ({
          pairs: CHK_MAP.map(([id, prop]) => [id, prop]),
          idsPresent: CHK_MAP.filter(([id]) => !document.getElementById(id)).map(([id]) => id),
          propsWithoutQuestion: CHK_MAP.filter(([, prop]) => !questions.some(q => q.id === prop)).map(([, p]) => p),
          taggedQuestions: questions.filter(q => q.chk).map(q => q.id),
        }));
        expect(state.pairs.length).toBe(11);
        expect(state.idsPresent).toEqual([]);
        expect(state.propsWithoutQuestion).toEqual([]);
        expect(state.pairs.map(([, prop]) => prop)).toEqual(state.taggedQuestions);
      }
      await freshPage(page);
      {
        await openChecklist(page);
        const result = await page.evaluate(() => {
          const gates = ['checklistAgeConfirm', 'checklistDisclaimerConfirm', 'checklistAgeNo', 'checklistDisclaimerNo', 'ageConfirmShared', 'disclaimerConfirmShared'];
          const inputs = [...document.querySelectorAll('#checklistView input')].filter(el => !gates.includes(el.id) && !el.closest('#wrapExtras'));
          return {
            unmapped: inputs.filter(el => !window.questionIdForInput(el)).map(el => el.id || el.name),
            unknownIds: inputs.map(el => window.questionIdForInput(el))
              .filter(id => id && !questions.some(q => q.id === id)),
            namesWithoutInput: questions.filter(q => q.chkName)
              .filter(q => !document.querySelector(`#checklistView input[name="${q.chkName}"]`))
              .map(q => q.id),
          };
        });
        expect(result.unmapped).toEqual([]);
        expect(result.unknownIds).toEqual([]);
        expect(result.namesWithoutInput).toEqual([]);
      }
    });

    test('200. A fresh checklist has nothing pre-selected, and answering one question never fills in another', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openBlankChecklist(page);
        const checked = await page.evaluate(() => Array.from(document.querySelectorAll('#checklistView input:checked'))
          .map(i => i.id).filter(id => id !== 'checklistAgeConfirm' && id !== 'checklistDisclaimerConfirm'));
        expect(checked, 'GOV.UK design guidance advises against pre-selecting answers').toEqual([]);
        const unset = await page.evaluate(() => ['region', 'birthRegion', 'goal', 'driving', 'passport', 'visa', 'employment', 'grc']
          .filter(k => window.wizardState[k] !== undefined));
        expect(unset).toEqual([]);
      }
      await freshPage(page);
      {
        await openBlankChecklist(page);
        const groups = ['chkRegion', 'chkBirthRegion', 'chkDrivingLicenceOpt', 'chkPassportOpt', 'chkVisaOpt', 'chkEmployment', 'chkGRCOpt'];
        const answered = [];
        for (const name of groups) {
          await page.locator(`input[name="${name}"]:not([disabled])`).last().check();
          answered.push(name);
          const filled = await page.evaluate((names) => names.filter(n => document.querySelector(`input[name="${n}"]:checked`)), groups.filter(g => !answered.includes(g)));
          expect(filled, `answering ${name} must not choose an answer elsewhere`).toEqual([]);
          await expect(page.locator('#chkGoalName')).not.toBeChecked();
          await expect(page.locator('#chkGoalGender')).not.toBeChecked();
        }
      }
    });

    test('205. Switching view after answering the questions before and after the documents still asks about the driving licence, passport and visa', async ({ page }) => {
      await openBlankChecklist(page);
      await page.locator('#chkGoalName').check();
      await page.locator('#chkGoalGender').check();
      await page.locator('#chkRegionEW').check();
      await page.locator('#chkBirthRegionEW').check();
      await page.locator('#chkEmployedNo').check();
      await page.getByRole('button', { name: 'Switch view' }).click();
      await expect(page.locator('#wizardStepFieldset legend'),
        'the wizard used to open at the DBS question and never ask about the driving licence')
        .toContainText('What is the status of your UK driving licence?');

      await page.locator('input[name="ans"][value="needs_update"]').check();
      await page.getByRole('button', { name: /Continue/ }).click();
      await expect(page.locator('#wizardStepFieldset legend')).toContainText('What is the status of your passport?');
      await page.locator('input[name="ans"][value="needs_update"]').check();
      await page.getByRole('button', { name: /Continue/ }).click();
      await expect(page.locator('#wizardStepFieldset legend')).toContainText('Do you have a visa or eVisa?');
      await page.locator('input[name="ans"][value="none"]').check();
      await page.getByRole('button', { name: /Continue/ }).click();

      for (let i = 0; i < 20 && !(await page.locator('#planView').isVisible()); i++) {
        if (await page.evaluate(() => questions[window.step]?.id) === 'grc') {
          await page.locator('input[name="ans"][value="no"]').check();
        }
        await page.getByRole('button', { name: /Continue|Show my plan/ }).click();
      }
      await expect(page.locator('#planView')).toBeVisible();
      await expect(page.locator('#planContent')).toContainText('Driving licence');
      await expect(page.locator('#planContent')).toContainText('UK passport');
    });

    test('240. The under-16 wording does not say one consent rule covers every document', async ({ page }) => {
      await page.getByRole('button', { name: 'Start here' }).click();
      await page.locator('input[name=ans][value=no]').check();
      await page.getByRole('button', { name: 'Continue' }).click();
      await expect(page.locator('#ageKickout')).toBeVisible();
      const texts = await page.evaluate(() => ({
        kickout: document.querySelector('#ageKickout').textContent,
        about: document.querySelector('#dlgAbout').textContent,
        disclaimer: document.querySelector('#dlgDisclaimer').textContent,
        wizard: window.questions.find(q => q.id === 'age').q,
      }));
      const readme = fs.readFileSync(path.resolve('..', 'README.md'), 'utf8');
      for (const [where, text] of Object.entries({ ...texts, readme })) {
        expect(text, `${where}: requirements for under-16s differ by document and organisation, so no single rule applies`).not.toMatch(/(require|need)s? parental (or guardian )?consent/i);
      }
      for (const where of ['kickout', 'about', 'disclaimer']) {
        expect(texts[where], `${where} should still say the planner does not cover under-16s`).toMatch(/does not cover/);
      }
      expect(texts.kickout).toContain('may involve parental responsibility, consent or other requirements');
    });

    test('354. A No message sits at the top with the start buttons hidden, links to the disclaimer, and leaves nothing behind once closed', async ({ page }) => {
      test.setTimeout(80000);
      {
        const kickouts = page.locator('#ageKickout:visible, #disclaimerKickout:visible');
        const failGate = async (yesFirst) => {
          await page.getByRole('button', { name: 'Start here' }).click();
          if (yesFirst) {
            await page.locator('input[name=ans][value=yes]').check();
            await page.getByRole('button', { name: 'Continue' }).click();
          }
          await page.locator('input[name=ans][value=no]').check();
          await page.getByRole('button', { name: 'Continue' }).click();
          await expect(page.locator(yesFirst ? '#disclaimerKickout' : '#ageKickout')).toBeVisible();
        };
        for (const yesFirst of [false, true]) {
          const gate = yesFirst ? 'disclaimer' : 'age';
          await failGate(yesFirst);
          await expect(page.locator('#startWizardBtn'), `the ${gate} message leaves Go back as the only way on`).toBeHidden();
          await expect(page.locator('.start-checklist-link')).toBeHidden();
          await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
          await page.locator('#deleteAllDataBtn').click();
          await page.locator('#deleteAllDataBtn').click();
          const disclaimer = page.locator('#dlgDisclaimer');
          if (await disclaimer.isVisible()) await disclaimer.getByRole('button', { name: 'Close' }).click();
          await expect(page.locator('#startWizardBtn')).toBeVisible();
          await expect(kickouts, `the ${gate} message closes when you delete everything`).toHaveCount(0);
        }
      }
      await freshPage(page);
      {
        const url = await getShareUrl(page, { reg: 'e', goal: 'name', emp: 'no', dp: true, dl: 'none', pass: 'needs_update' });
        const kickouts = page.locator('#ageKickout:visible, #disclaimerKickout:visible');
        const loadFromSettings = async () => {
          await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
          await page.locator('#offlineLinkInput').fill(url);
          await page.locator('#dlgSettings').getByRole('button', { name: 'Load plan' }).click();
          await expect(page.locator('#welcomeNewDevice')).toBeVisible();
        };
        for (const saved of [false, true]) {
          const label = saved ? 'with a saved plan' : 'with no saved plan';
          await freshPage(page);
          await page.evaluate(() => localStorage.setItem('disclaimerSeen', '1'));
          if (saved) {
            await page.evaluate(() => { localStorage.setItem('appState', JSON.stringify({ planGenerated: true, planVersion: window.PLAN_VERSION })); localStorage.removeItem('privacyUpdateSeen'); });
            await beforePrivacyUpdateEnds(page);
          }
          await reloadUntil(page, () => page.locator(saved ? '#welcomeBackView' : '#startView').isVisible());
          if (saved) await expect(page.locator('#privacyUpdateTip'), 'Welcome back shows the privacy notice').toBeVisible();
          for (const no of ['#disclaimerNoShared', '#ageNoShared']) {
            await loadFromSettings();
            await expect(page.locator('#privacyUpdateTip'), `${label}: the privacy notice is only for Welcome back`).toBeHidden();
            await expect(kickouts, `${label}: no message is left from a No`).toHaveCount(0);
            await page.locator(no).check();
            await expect(kickouts).toHaveCount(1);
          }
          await loadFromSettings();
          await expect(kickouts, `${label}: loading the plan again leaves no message behind`).toHaveCount(0);
          await expect(page.locator('#privacyUpdateTip')).toBeHidden();
          await expect(page.locator('#sharedGateIntro'), `${label}: the screen only says this is a new device when it is`).toHaveText(
            (saved ? '' : 'This looks like a new device or browser. ') + 'To view the plan, please answer these two questions.');
        }

        await freshPage(page);
        await page.getByRole('button', { name: 'Start here' }).click();
        await page.locator('input[name=ans][value=yes]').check();
        await page.getByRole('button', { name: 'Continue' }).click();
        await page.locator('input[name=ans][value=no]').check();
        await page.getByRole('button', { name: 'Continue' }).click();
        await expect(page.locator('#disclaimerKickout')).toBeVisible();
        await expect(page.locator('#wizardView')).toBeHidden();
        expect(await page.evaluate(() => localStorage.getItem('disclaimerConfirmed')), 'a No is not saved as a Yes').toBeNull();
        await page.locator('#disclaimerKickout').getByRole('button', { name: 'Go back' }).click();
        await expect(page.locator('.wizard-legend')).toContainText('Do you understand that this is only general guidance?');
        await expect(page.locator('input[name="ans"]:checked'), 'the No is cleared').toHaveCount(0);
        await page.locator('#wizardBackBtn').click();
        await expect(page.locator('.wizard-legend')).toContainText('Are you aged 16 or over?');
        await expect(page.locator('input[name=ans][value=yes]'), 'the age answer is kept').toBeChecked();
      }
      await freshPage(page);
      {
        for (const vp of [{ width: 1280, height: 1000 }, { width: 390, height: 844 }]) {
          await page.setViewportSize(vp);
          await freshPage(page);
          await page.getByRole('button', { name: 'Start here' }).click();
          await page.locator('input[name=ans][value=yes]').check();
          await page.getByRole('button', { name: 'Continue' }).click();
          await page.locator('input[name=ans][value=no]').check();
          await page.getByRole('button', { name: 'Continue' }).click();
          const box = page.locator('#disclaimerKickout');
          await expect(box).toBeVisible();
          await expect(page.locator('#startView')).toBeHidden();
          const gap = await page.evaluate(() => document.querySelector('#disclaimerKickout').getBoundingClientRect().top - document.querySelector('#controlBar').getBoundingClientRect().bottom);
          expect(gap, `at ${vp.width}px the message is not pushed down the page`).toBeLessThan(60);
          await box.getByRole('button', { name: 'disclaimer', exact: true }).click();
          await expect(page.locator('#dlgDisclaimer'), 'the disclaimer link opens the disclaimer').toBeVisible();
          await page.keyboard.press('Escape');
          await expect(box, 'closing the disclaimer keeps the message').toBeVisible();
          await box.getByRole('button', { name: 'Go back' }).click();
          await expect(page.locator('#wizardView')).toBeVisible();
          await page.getByRole('button', { name: 'Back to start' }).click();
          await expect(page.locator('#startWizardBtn'), 'the start buttons come back once the message is gone').toBeVisible();
        }
      }
    });
  });

  test.describe('Progress tracking & plan state', () => {
    test('10. The status box cycles through all four states and its label names the status', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const firstBtn = page.locator('.step-state-btn[data-track-id]').first();
        const trackId = await firstBtn.getAttribute('data-track-id');
        await firstBtn.click();
        expect(await page.evaluate(id => localStorage.getItem('st_' + id), trackId)).toBe('1');
        await expect(firstBtn).toHaveAttribute('data-state', '1');
        await firstBtn.click();
        expect(await page.evaluate(id => localStorage.getItem('st_' + id), trackId)).toBe('2');
        await firstBtn.click();
        expect(await page.evaluate(id => localStorage.getItem('st_' + id), trackId)).toBe('3');
        await firstBtn.click();
        expect(await page.evaluate(id => localStorage.getItem('st_' + id), trackId)).toBe('0');
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.locator('#chkEmployedNeeds').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const btn = page.locator('.step-state-btn[data-track-id]').first();
        await expect(btn).not.toHaveAttribute('aria-pressed', /.*/);
        await expect(btn).toHaveAttribute('aria-label', /: Not started\./);
        await btn.click();
        await expect(btn).toHaveAttribute('aria-label', /: In progress\./);
        await btn.click();
        await expect(btn).toHaveAttribute('aria-label', /: Done\./);
        await btn.click();
        await expect(btn).toHaveAttribute('aria-label', /: Not needed\./);
        await btn.click();
        await expect(btn).toHaveAttribute('aria-label', /: Not started\./);
        await expect(btn).not.toHaveAttribute('aria-pressed', /.*/);
      }
    });

    test('22. plan-ready class', async ({ page }) => {
      await openChecklist(page);
      await page.getByRole('button', { name: 'Show my plan' }).click();
      await expect(page.locator('body')).toHaveClass(/plan-ready/);
      await page.locator('#ubMakeChangesBtn').click();
      await expect(page.locator('body')).not.toHaveClass(/plan-ready/);
    });

    test('66. The GRC evidence lists have stable, unique ids, clear with Reset progress, and keep their ticks in a shared link', async ({ page }) => {
      test.setTimeout(30000);
      {
        await openChecklist(page);
        await page.locator('#chkGRCYes').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const medBtns = page.locator('.step-state-btn[data-svc-parent="trk_grc_med"]');
        const lifeBtns = page.locator('.step-state-btn[data-svc-parent="trk_grc_life"]');
        await expect(medBtns).toHaveCount(2);
        await expect(lifeBtns).toHaveCount(8);
        for (let i = 0; i < 2; i++) {
          await medBtns.nth(i).click();
          await medBtns.nth(i).click();
        }
        await expect(page.locator('[data-track-id="trk_grc_med"]')).toHaveAttribute('data-state', '2');
        await expect(page.locator('[data-track-id="trk_grc_life"]')).toHaveAttribute('data-state', '0');
        await page.evaluate(() => {
          window._shareUrl = null;
          navigator.clipboard.writeText = async (text) => { window._shareUrl = text.split('\n').pop(); };
        });
        await page.getByRole('button', { name: 'Copy link to this plan' }).click();
        await page.waitForFunction(() => window._shareUrl !== null);
        const clip = await page.evaluate(() => window._shareUrl);
        await gotoFresh(page, openableHere(clip));
        if (await page.locator('#ageConfirmShared').isVisible()) await checkAgeGateShared(page);
        await openSharedPlanIfAsked(page);
        await expect(page.locator('[data-track-id="trk_grcmed_r1"]')).toHaveAttribute('data-state', '2');
        await expect(page.locator('[data-track-id="trk_grc_med"]')).toHaveAttribute('data-state', '2');
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.locator('#chkGRCYes').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const ids = await page.evaluate(() =>
          Array.from(document.querySelectorAll('[data-track-id]')).map(e => e.dataset.trackId));
        expect(ids).toEqual(expect.arrayContaining([
          'trk_grcmed_r1', 'trk_grcmed_r2',
          'trk_grclife_p1', 'trk_grclife_p8',
          'trk_grcdocs_sd', 'trk_grcdocs_bc',
        ]));
        expect(ids.filter((v, i, a) => a.indexOf(v) !== i)).toEqual([]);
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.locator('#chkGRCYes').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const sd = page.locator('[data-track-id="trk_grcdocs_sd"]');
        await sd.click();
        await sd.click();
        await expect(sd).toHaveAttribute('data-state', '2');

        await page.evaluate(() => {
          window._shareUrl = null;
          navigator.clipboard.writeText = async (text) => { window._shareUrl = text.split('\n').pop(); };
        });
        await page.getByRole('button', { name: 'Copy link to this plan' }).click();
        await page.waitForFunction(() => window._shareUrl !== null);
        const clip = await page.evaluate(() => window._shareUrl);

        page.once('dialog', d => d.accept());
        await page.locator('#resetProgressBtn').click();
        await page.locator('#resetProgressBtn').click();
        await expect(page.locator('[data-track-id="trk_grcdocs_sd"]')).toHaveAttribute('data-state', '0');

        await gotoFresh(page, openableHere(clip));
        if (await page.locator('#ageConfirmShared').isVisible()) await checkAgeGateShared(page);
        await openSharedPlanIfAsked(page);
        await expect(page.locator('[data-track-id="trk_grcdocs_sd"]')).toHaveAttribute('data-state', '2');
      }
    });

    test('100. Already having a GRC skips the evidence lists, is kept when the birth certificate is ticked, and is offered in the step-by-step questions', async ({ page }) => {
      test.setTimeout(30000);
      {
        await openChecklist(page);
        await page.locator('#chkGRCUpdated').check();
        await page.locator('#chkBirthCert').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('.step-state-btn[data-svc-parent="trk_grc_med"]')).toHaveCount(0);
        await expect(page.locator('.step-state-btn[data-svc-parent="trk_grc_life"]')).toHaveCount(0);
        await expect(page.locator('#planContent')).toContainText('You already have a UK Gender Recognition Certificate (GRC).');
        await expect(page.locator('#planContent')).toContainText('You already have a GRC. If the General Register Office (GRO) has not already issued you a new birth certificate, contact them to follow up.');
        await expect(page.locator('#planContent')).not.toContainText('Once you receive your GRC, the General Register Office (GRO) will usually contact you');
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.locator('#chkGRCUpdated').check();
        await page.locator('#chkBirthCert').check();
        await expect(page.locator('#chkGRCUpdated')).toBeChecked();
        await page.locator('#chkBirthCert').uncheck();
        await expect(page.locator('#chkGRCUpdated')).toBeChecked();
        await page.locator('#chkBirthCert').check();
        await page.locator('#chkGRCNo').check();
        await expect(page.locator('#chkBirthCert')).not.toBeChecked();
      }
      await freshPage(page);
      {
        await openWizard(page);
        await page.evaluate(() => {
          Object.assign(wizardState, { region:'e', birthRegion:'e', goal:'both', goalParts:['name','gender'], citizen:'no', deedpoll:'yes', nhs:'yes', newGP:'no', hmrc:'yes', driving:'none', passport:'none', visa:'none', employment:'no', dbs:'no', dwp:'no', services:[], svcNone:'yes', vehicle:'no', student:'no', birthCertName:'no', birthCert:'yes' });
          step = questions.findIndex(q => q.id === 'grc');
          renderWizard(false);
        });
        await expect(page.locator('#wizardStepFieldset legend')).toContainText('Gender Recognition Certificate');
        await expect(page.locator('input[name="ans"]')).toHaveCount(3);
        await expect(page.locator('input[name="ans"][value="updated"]')).toHaveCount(1);
        await page.locator('input[name="ans"][value="updated"]').check();
        await finishWizard(page);
        await expect(page.locator('#planContent')).toContainText('You already have a UK Gender Recognition Certificate (GRC).');
        await expect(page.locator('.step-state-btn[data-svc-parent="trk_grc_med"]')).toHaveCount(0);
      }
    });

    test('106. Changing a step status announces the change, the next step and a finished group once, and keeps the group on screen', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openChecklist(page);
        await page.locator('#chkEmployedNeeds').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const workPhase = page.locator('.phase', { hasText: 'Work and qualifications' });
        const workBtn = workPhase.locator('.step-state-btn[data-track-id]').first();
        await workBtn.click();
        await workBtn.click();
        await expect(page.locator('#liveRegion')).toContainText('Work and qualifications complete.');
        await expect(workPhase, 'a finished group stays on screen, with its steps folded').toBeVisible();
        await expect(workPhase.locator('.tmpl-title').first()).toBeVisible();
        await page.evaluate(() => { document.getElementById('liveRegion').textContent = ''; window.refreshPlan(); });
        await page.waitForTimeout(250);
        await expect(page.locator('#liveRegion')).not.toContainText('Work and qualifications complete');
        await reloadUntil(page, () => page.locator('#welcomeBackView').isVisible());
        await page.getByRole('button', { name: 'Continue my plan' }).click();
        await expect(page.locator('#liveRegion'), 'opening a plan with a finished group does not announce it').not.toContainText('Work and qualifications complete');
      }
      await freshPage(page);
      {
        await openMultiPhasePlan(page);
        await page.waitForTimeout(400);
        const firstPhaseBtns = page.locator('#planContent > .phase[data-phase-key]').first().locator('.step-state-btn[data-track-id]');
        await expect(firstPhaseBtns).toHaveCount(1);
        const btn = firstPhaseBtns.first();
        const label = await btn.getAttribute('data-step-label');
        await btn.click();
        await expect(page.locator('#liveRegion')).toHaveText(`${label} marked as in progress.`);
        await btn.click();
        await expect(page.locator('#liveRegion'), 'finishing the only step in a group also says the group is complete').toHaveText(new RegExp(`^${label} marked as done\\. Step 1: [^.]+ complete\\. Your next step is: Step 2: `));
      }
    });

    test('133. GRC paperwork asks for name-change documents only when the plan changes the name, or the name was changed', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openChecklist(page);
        await page.locator('#chkGRCYes').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('[data-track-id="trk_grcdocs_np"]')).toHaveCount(1);
        await expect(page.locator('[data-track-id="trk_grcdocs_sd"]')).toHaveCount(1);
        await expect(page.locator('[data-track-id="trk_grcdocs_bc"]')).toHaveCount(1);

        await page.locator('#ubMakeChangesBtn').click();
        await page.locator('#chkGoalName').uncheck();
        await page.locator('#checklistStickyBar button').click();
        await expect(page.locator('[data-track-id="trk_grcdocs_sd"]')).toHaveCount(1);
        await expect(page.locator('[data-track-id="trk_grcdocs_np"]')).toHaveCount(0);
      }
      await freshPage(page);
      {
        const label = () => page.locator('[data-track-id="trk_grcdocs_np"]').getAttribute('data-step-label');
        await openChecklist(page);
        await page.locator('#chkGRCYes').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        expect(await label(), 'a plan that changes the name always needs the name-change documents').toBe('Deed poll or other name-change documents');

        await page.locator('#ubMakeChangesBtn').click();
        await page.locator('#chkGoalName').uncheck();
        await page.locator('#chkDeedPoll').check();
        await page.locator('#checklistStickyBar button').click();
        expect(await label(),
          'on a gender-only plan, a yes can mean a gender statutory declaration, and GOV.UK only asks for these documents if the name was changed')
          .toBe('Deed poll or other name-change documents, if you have changed your name');
      }
    });

    test('333. A UK passport gender change without a GRC lists each document HMPO asks for, and adds the name change papers only when they apply', async ({ page }) => {
      const labels = () => page.locator('li.plan-item[data-item-id="trk_ukpass"] .svc-sub-label').allTextContents();
      await openChecklist(page);
      await page.getByRole('button', { name: 'Show my plan' }).click();
      expect(await labels()).toEqual([
        'A letter from you asking for the change of gender',
        'Your deed poll or statutory declaration',
        'A letter from a medical professional, dated and signed by hand',
        'Evidence you use your name and gender for all purposes, such as a bank statement or payslip',
      ]);
      const ids = await page.locator('li.plan-item[data-item-id="trk_ukpass"] .svc-sub-li .step-state-btn').evaluateAll(bs => bs.map(b => [b.dataset.trackId, b.dataset.svcParent]));
      expect(ids).toEqual([['trk_ukpassg_lt', 'trk_ukpass'], ['trk_ukpassg_nm', 'trk_ukpass'], ['trk_ukpassg_med', 'trk_ukpass'], ['trk_ukpassg_use', 'trk_ukpass']]);

      await page.locator('#ubMakeChangesBtn').click();
      await page.locator('#chkGoalName').uncheck();
      await page.locator('#checklistStickyBar button').click();
      expect(await labels(), 'a gender-only change with no name change papers has three documents').toEqual([
        'A letter from you asking for the change of gender',
        'A letter from a medical professional, dated and signed by hand',
        'Evidence you use your name and gender for all purposes, such as a bank statement or payslip',
      ]);

      await page.locator('#ubMakeChangesBtn').click();
      await page.locator('#chkDeedPoll').check();
      await page.locator('#checklistStickyBar button').click();
      expect((await labels())[1], 'a gender-only change after a name change asks for its evidence').toBe('Evidence of your change of name, if you have changed your name');

      await page.locator('#ubMakeChangesBtn').click();
      await page.locator('#chkGRCYes').check();
      await page.locator('#chkGRCUpdated').check();
      await page.locator('#checklistStickyBar button').click();
      await expect(page.locator('li.plan-item[data-item-id="trk_ukpass"]')).toHaveCount(1);
      expect(await labels(), 'with a GRC, HMPO asks for too little to need a list').toEqual([]);

      await page.locator('#ubMakeChangesBtn').click();
      await page.locator('#chkGoalName').check();
      await page.locator('#chkGoalGender').uncheck();
      await page.locator('#checklistStickyBar button').click();
      await expect(page.locator('li.plan-item[data-item-id="trk_ukpass"]')).toHaveCount(1);
      expect(await labels(), 'a name-only change needs two documents, so it stays as text').toEqual([]);
    });

    test('334. The Irish passport steps list the documents the Passport Service asks for', async ({ page }) => {
      test.setTimeout(20000);
      {
        const labels = () => page.locator('li.plan-item[data-item-id="trk_iepass"] .svc-sub-label').allTextContents();
        await openBlankChecklist(page);
        await page.locator('#chkGoalName').check();
        for (const id of ['#chkRegionEW', '#chkBirthRegionEW', '#chkDrivingLicenceNeeds', '#chkPassportNeeds', '#chkVisaIrish', '#chkEmployedNo']) await page.locator(id).check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        expect(await labels()).toEqual([
          'Document 1 showing your new name: official correspondence from the government',
          'Document 2 showing your new name, from a different source',
          'Valid government-issued photo ID in your new name',
        ]);
        expect(await page.locator('li.plan-item[data-item-id="trk_iepass"] .svc-sub-li .step-state-btn').evaluateAll(bs => bs.map(b => b.dataset.trackId)))
          .toEqual(['trk_iepassn_d1', 'trk_iepassn_d2', 'trk_iepassn_id']);

        await page.locator('#ubMakeChangesBtn').click();
        await page.locator('#chkRegionOut').check();
        await page.locator('#checklistStickyBar button').click();
        expect((await labels())[0], 'living abroad, the government letter comes from wherever you live').toBe('Document 1 showing your new name: official correspondence from the government where you live');

        await page.locator('#ubMakeChangesBtn').click();
        await page.locator('#chkRegionEW').check();
        await page.locator('#chkGoalGender').check();
        await page.locator('#chkGRCNo').check();
        await page.locator('#checklistStickyBar button').click();
        expect(await labels()).toEqual([
          'Your statutory declaration that you intend to live in your new gender for the rest of your life',
          'Document 1 showing your new name',
          'Document 2 showing your new name, from a different source',
        ]);
        expect(await page.locator('li.plan-item[data-item-id="trk_iepass"] .svc-sub-li .step-state-btn').evaluateAll(bs => bs.map(b => b.dataset.trackId)))
          .toEqual(['trk_iepassg_sd', 'trk_iepassg_d1', 'trk_iepassg_d2']);
      }
      await freshPage(page);
      {
        await openBlankChecklist(page);
        await page.locator('#chkGoalGender').check();
        for (const id of ['#chkRegionNI', '#chkBirthRegionNI', '#chkDrivingLicenceNone', '#chkPassportNeeds', '#chkVisaNone', '#chkEmployedNo', '#chkGRCNo']) await page.locator(id).check();
        await page.locator('#chkIrishRoute').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const item = page.locator('li.plan-item[data-item-id="trk_irish_passport"]');
        await expect(item).toHaveCount(1);
        expect(await item.locator('.svc-sub-label').allTextContents()).toEqual([
          'Your statutory declaration that you intend to live in your new gender for the rest of your life',
          'Document 1 showing your new name',
          'Document 2 showing your new name, from a different source',
          'An identity verification form (first passport only)',
          'Your full original birth certificate, showing your parents\' names (first passport only)',
          'Proof of address dated within the last 12 months (first passport only)',
          'Original government-issued photo ID (first passport only)',
        ]);
        const docs = item.locator('.svc-sub-li .step-state-btn');
        expect(await docs.evaluateAll(bs => bs.map(b => [b.dataset.trackId, b.dataset.svcParent])))
          .toEqual(['sd', 'd1', 'd2', 'iv', 'bc', 'pa', 'id'].map(k => [`trk_iegfa_${k}`, 'trk_irish_passport']));
        await docs.nth(3).click(); await docs.nth(3).click(); await docs.nth(3).click();
        await expect(docs.nth(3), 'a renewal can mark the first passport documents not needed').toHaveAttribute('data-state', '3');
        await expect(page.locator('#ssb_trk_irish_passport')).toHaveAttribute('data-state', '1');
      }
    });

    test('335. A passport step saved before it had a document list keeps its progress, and its documents follow it', async ({ page }) => {
      await openChecklist(page);
      await page.getByRole('button', { name: 'Show my plan' }).click();
      const parent = page.locator('#ssb_trk_ukpass');
      const docs = page.locator('li.plan-item[data-item-id="trk_ukpass"] .svc-sub-li .step-state-btn');
      await expect(docs).toHaveCount(4);
      const saveOld = state => page.evaluate(st => {
        Object.keys(localStorage).filter(k => k.startsWith('st_trk_ukpassg_')).forEach(k => localStorage.removeItem(k));
        localStorage.setItem('st_trk_ukpass', String(st));
      }, state);
      const reopen = async () => {
        await reloadUntil(page, () => page.getByRole('button', { name: 'Continue my plan' }).isVisible());
        await page.getByRole('button', { name: 'Continue my plan' }).click();
        await expect(parent).toBeVisible();
      };
      for (const state of ['2', '3']) {
        await saveOld(state);
        await reopen();
        await expect(parent, `a step saved as ${state} keeps it`).toHaveAttribute('data-state', state);
        expect(await docs.evaluateAll(bs => bs.map(b => b.dataset.state)), 'and its documents take the same state').toEqual([state, state, state, state]);
      }
      await saveOld('1');
      await reopen();
      await expect(parent, 'a step saved as in progress stays in progress').toHaveAttribute('data-state', '1');
      expect(await docs.evaluateAll(bs => bs.map(b => b.dataset.state)), 'without claiming any document is started').toEqual(['0', '0', '0', '0']);
      await docs.first().click();
      await docs.first().click();
      await expect(docs.first()).toHaveAttribute('data-state', '2');
      await expect(parent, 'ticking a document then works as usual').toHaveAttribute('data-state', '1');
      await reopen();
      await expect(parent).toHaveAttribute('data-state', '1');
      await expect(docs.first()).toHaveAttribute('data-state', '2');
      await page.evaluate(() => { localStorage.setItem('st_trk_ukpass', '2'); });
      await reopen();
      await expect(parent, 'once any document is saved, the documents decide the step again').toHaveAttribute('data-state', '1');
    });

    test('158. Strikethrough means not needed, in the services list as everywhere else', async ({ page }) => {
      await openChecklist(page);
      await page.locator('#chkSvcAll').check();
      await page.getByRole('button', { name: 'Show my plan' }).click();

      const btns = page.locator('.step-state-btn[data-svc-parent]');
      const detailOf = async (i) => page.evaluate((n) => {
        const btn = document.querySelectorAll('.step-state-btn[data-svc-parent]')[n];
        const d = document.getElementById('svc_detail_' + btn.dataset.trackId.replace('trk_svc_', ''));
        return { state: btn.dataset.state, strike: d.style.textDecoration };
      }, i);

      await btns.nth(0).click();
      await btns.nth(0).click();
      expect(await detailOf(0), 'state 2 is done, and done is not crossed out')
        .toEqual({ state: '2', strike: 'none' });

      await btns.nth(0).click();
      expect(await detailOf(0), 'state 3 is not needed, and only not needed is crossed out')
        .toEqual({ state: '3', strike: 'line-through' });
    });

    test('185. A step with its own list shows and counts the list\'s progress once, and clicking it never undoes a finished item', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openChecklist(page);
        await page.locator('#chkGRCYes').check();
        await page.locator('#chkSvcBanks').check();
        await page.locator('#chkSvcInsurance').check();
        await page.locator('#chkSvcUtilities').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();

        const svcBtns = page.locator('.step-state-btn[data-svc-parent="trk_services_all"]');
        await expect(svcBtns).toHaveCount(3);
        for (let i = 0; i < 2; i++) {
          await svcBtns.nth(i).click();
          await svcBtns.nth(i).click();
        }
        await expect(page.locator('[data-track-id="trk_services_all"]'),
          'two of three services done and one not started is progress, not "not started"').toHaveAttribute('data-state', '1');

        const lifeBtns = page.locator('.step-state-btn[data-svc-parent="trk_grc_life"]');
        await expect(lifeBtns).toHaveCount(8);
        for (let i = 0; i < 7; i++) {
          await lifeBtns.nth(i).click();
          await lifeBtns.nth(i).click();
        }
        const lifeParent = page.locator('[data-track-id="trk_grc_life"]');
        await expect(lifeParent).toHaveAttribute('data-state', '1');
        await lifeParent.click();
        await expect(lifeParent).toHaveAttribute('data-state', '2');
        const lifeStates = await lifeBtns.evaluateAll(els => els.map(e => e.dataset.state));
        expect(lifeStates,
          'one click on the group used to copy "in progress" onto all eight, undoing seven finished periods').toEqual(Array(8).fill('2'));
        expect(await page.evaluate(() => localStorage.getItem('st_trk_grc_life'))).toBe('2');

        const medBtns = page.locator('.step-state-btn[data-svc-parent="trk_grc_med"]');
        const medParent = page.locator('[data-track-id="trk_grc_med"]');
        await expect(medParent).toHaveAttribute('data-state', '0');
        await medParent.click();
        await expect(medParent).toHaveAttribute('data-state', '1');
        expect(await medBtns.evaluateAll(els => els.map(e => e.dataset.state))).toEqual(['1', '1']);
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.locator('#chkGoalGender').uncheck();
        await page.locator('#chkSvcBanks').check();
        await page.locator('#chkSvcUtilities').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const bar = page.locator('#controlBarProgress');
        const counts = await page.evaluate(() => {
          const all = [...document.querySelectorAll('.step-state-btn[data-track-id]')];
          const parents = all.filter(b => document.querySelector(`.step-state-btn[data-svc-parent="${b.dataset.trackId}"]`));
          return { all: all.length, parents: parents.length };
        });
        expect(counts.parents, 'the plan has a step with its own list').toBeGreaterThan(0);
        const total = counts.all - counts.parents;
        await expect(bar, 'a step with a list counts as its items only').toHaveAttribute('aria-valuetext', `0 of ${total} items done or not needed`);
        const step = page.locator('li.plan-item[data-item-id="trk_services_all"]');
        const parent = step.locator('.item-header .step-state-btn');
        const subs = step.locator('.step-state-btn[data-svc-parent]');
        const n = await subs.count();
        for (let i = 0; i < n; i++) {
          await subs.nth(i).click();
          await subs.nth(i).click();
          await expect(subs.nth(i)).toHaveAttribute('data-state', '2');
          await expect(bar, 'each item adds one, including the last, which also finishes the step').toHaveAttribute('aria-valuetext', `${i + 1} of ${total} items done or not needed`);
        }
        await expect(parent).toHaveAttribute('data-state', '2');
        await parent.click();
        await expect(parent).toHaveAttribute('data-state', '3');
        await expect(bar, 'marking the whole step not needed still counts its items, once each').toHaveAttribute('aria-valuetext', `${n} of ${total} items done or not needed`);
      }
    });

    test('211. A plan with nothing to track tells screen readers so from the progress bar', async ({ page }) => {
      await openBlankChecklist(page);
      await page.locator('#chkGoalName').check();
      for (const id of ['#chkRegionEW', '#chkBirthRegionEW', '#chkDeedPoll', '#chkNHS', '#chkHMRC', '#chkDrivingLicenceUpdated', '#chkPassportUpdated', '#chkVisaNone', '#chkEmployedNo', '#chkSvcNone']) {
        await page.locator(id).check();
      }
      await page.getByRole('button', { name: 'Show my plan' }).click();
      await expect(page.locator('#planContent')).toContainText('Nothing left to do!');
      const bar = page.locator('#controlBarProgress');
      await expect(bar, 'the bar used to keep the checklist position, such as "Section 3 of 3"').toHaveAttribute('aria-label', 'Plan progress');
      await expect(bar).toHaveAttribute('aria-valuetext', 'No steps to track');
      await expect(bar).toHaveAttribute('aria-valuenow', '100');
      expect(await page.locator('#controlBarProgressFill').evaluate(el => el.style.width)).toBe('100%');
    });

  });

  test.describe('Sharing & links', () => {
    test('15. A copied link puts the plan after #, carries step progress, opens the plan and clears the address, and points to bemyself.uk from a saved copy', async ({ page }) => {
      test.setTimeout(40000);
      {
        await openChecklist(page);
        await page.getByLabel(/Deed poll or statutory declaration/).check();
        await page.getByLabel(/Not yet, but I plan to apply for one/).check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await page.evaluate(() => {
          window._shareUrl = null;
          navigator.clipboard.writeText = async (text) => { window._shareUrl = text.split('\n').pop(); };
        });
        await page.getByRole('button', { name: 'Copy link to this plan' }).click();
        await page.waitForFunction(() => window._shareUrl !== null);
        const clip = await page.evaluate(() => window._shareUrl);
        expect(clip, 'new links carry the plan in the fragment, which is not sent to the host').toContain('#p=');
        expect(clip).not.toContain('?p=');
        const decoded = sharedPlanData(clip);
        expect(decoded.goal).toBe('both');
        expect(decoded.dp).toBe(true);
        expect(decoded.grc).toBe(true);
      }
      await freshPage(page);
      {
        {
          await openChecklist(page);
          await page.getByLabel(/Deed poll or statutory declaration/).check();
          await page.getByRole('button', { name: 'Show my plan' }).click();
          const hmrcBtn = page.locator('#ssb_trk_hmrc');
          await hmrcBtn.click();
          await hmrcBtn.click();
          await expect(hmrcBtn).toHaveAttribute('data-state', '2');
          const urlStr = await page.evaluate((fp) => {
            const prg = { hmrc: 2 };
            const ps = { pv: window.PLAN_VERSION, goal: 'both', reg: 'ew', emp: 'no', prg };
            const url = new URL(fp);
            url.hash = 'p=' + encodeURIComponent(btoa(JSON.stringify(ps)));
            return url.toString();
          }, filePath);
          await page.evaluate(() => localStorage.clear());
          await gotoFresh(page, urlStr);
          await checkAgeGateShared(page);
          await expect(page.locator('#planView')).toBeVisible();
          const restoredBtn = page.locator('#ssb_trk_hmrc');
          await expect(restoredBtn).toHaveAttribute('data-state', '2');
          await expect(restoredBtn).toHaveAttribute('aria-label', /: Done\./);
        }
        await freshPage(page);
        {
          await openChecklist(page);
          await page.getByLabel(/Deed poll or statutory declaration/).check();
          await page.getByRole('button', { name: 'Show my plan' }).click();
          await page.evaluate(() => {
            window._shareUrl = null;
            navigator.clipboard.writeText = async (text) => { window._shareUrl = text.split('\n').pop(); };
          });
          await page.getByRole('button', { name: 'Copy link to this plan' }).click();
          await page.waitForFunction(() => window._shareUrl !== null);
          const clip = await page.evaluate(() => window._shareUrl);
          const link = new URL(clip);
          expect(link.search, 'the query string is sent to the host when the link is opened, so it must stay empty').toBe('');
          expect(link.hash).toMatch(/^#p=/);
          expect(sharedPlanData(clip).dp).toBe(true);
          await page.evaluate(() => localStorage.clear());
          await gotoFresh(page, openableHere(clip));
          expect(await page.evaluate(() => location.href), 'the answers leave the address bar and history as soon as the link is read, before the age check').not.toMatch(/[?#]/);
          await checkAgeGateShared(page);
          await expect(page.locator('#planView')).toBeVisible();
          expect(await page.evaluate(() => wizardState.deedpoll)).toBe('yes');
        }
      }
      await freshPage(page);
      {
        expect(await page.evaluate(() => location.protocol)).toBe('file:');
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await page.evaluate(() => {
          window._shareUrl = null;
          navigator.clipboard.writeText = async (text) => { window._shareUrl = text.split('\n').pop(); };
        });
        await page.getByRole('button', { name: 'Copy link to this plan' }).click();
        await page.waitForFunction(() => window._shareUrl !== null);
        const clip = await page.evaluate(() => window._shareUrl);
        expect(clip, 'a file:// link only opens on the device that saved it').toMatch(/^https:\/\/bemyself\.uk\/#p=/);
        expect(sharedPlanData(clip).goal).toBe('both');
      }
    });

    test('16. Share URL age gate guard', async ({ page }) => {
      const url = await getShareUrl(page, {reg:"ew",goal:"both",nonUK:false,pid:false,emp:"no",dbs:false,stu:false,dp:false,visa:false,nhs:false,dl:false,hmrc:false,pass:false,grc:false,newgp:false,dwp:false,bcn:false,bc:false,bni:false,srv:""});
      await page.evaluate(() => localStorage.clear());
      await gotoFresh(page, url);
      await expect(page.locator('#startView')).toBeHidden();
      await expect(page.locator('#welcomeNewDevice')).toBeVisible();
      await expect(page.locator('#planView')).toBeHidden();
      const open = page.locator('#welcomeNewDevice').getByRole('button', { name: 'Open plan' });
      await open.click();
      await expect(page.locator('#sharedGateWarning'), 'pressing Open plan with nothing ticked says what is missing').toHaveText('You cannot continue unless you are aged 16 or over and understand that this is general guidance only.');
      await expect(page.locator('#ageConfirmShared')).toBeFocused();
      await page.locator('#ageConfirmShared').check();
      await open.click();
      await expect(page.locator('#disclaimerConfirmShared')).toBeFocused();
      await expect(page.locator('#planView')).toBeHidden();
      await page.locator('#disclaimerConfirmShared').check();
      await expect(page.locator('#sharedGateWarning')).toBeHidden();
      await expect(page.locator('#planView'), 'ticking both boxes does not open the plan by itself').toBeHidden();
      expect(await page.evaluate(() => localStorage.getItem('ageConfirmed')), 'nothing is saved until Open plan is pressed').toBeNull();
      await open.click();
      await expect(page.locator('#planView')).toBeVisible();
    });

    test('17. Saved plans and links are out of date only when the plan version rises, and an out-of-date link is kept until reviewed', async ({ page }) => {
      test.setTimeout(56000);
      {
        await beforeLegacySunset(page);
        const shareData = Buffer.from(JSON.stringify({v:100,reg:"ew",goal:"both",emp:"no"})).toString('base64');
        const url = `${filePath}?p=${shareData}`;
        await page.evaluate(() => localStorage.clear());
        await gotoFresh(page, url);
        await checkAgeGateShared(page);
        await expect(page.locator('#welcomeOutdated')).toBeVisible();
        await expect(page.locator('#welcomeOutdated')).toContainText('Check your answers are still correct before continuing.');
        await expect(page.locator('#welcomeOutdated'), 'the checklist only opens from Review my answers, so the screen does not say it is open').not.toContainText("we've opened", { ignoreCase: true });
        await expect(page.locator('#planView')).toBeHidden();
        await page.getByRole('button', { name: 'Review my answers' }).click();
        await expect(page.locator('#checklistView')).toBeVisible();
      }
      await freshPage(page);
      {
        {
          await openChecklist(page);
          await page.getByRole('button', { name: 'Show my plan' }).click();
          await page.waitForTimeout(200);
          const setVersion = (app) => page.evaluate(a => localStorage.setItem('appState', JSON.stringify(a)), app);
          const pv = await page.evaluate(() => window.PLAN_VERSION);
          await setVersion({ planGenerated: true, planVersion: pv, schemaVersion: 1 });
          await reloadUntil(page, () => page.locator('#welcomeNormal').isVisible());
          await expect(page.locator('#welcomeOutdated')).toBeHidden();
          await setVersion({ planGenerated: true, planVersion: pv - 1 });
          await reloadUntil(page, () => page.locator('#welcomeOutdated').isVisible());
          await expect(page.locator('#welcomeNormal')).toBeHidden();
          await setVersion({ planGenerated: true, schemaVersion: await page.evaluate(() => window.SCHEMA_VERSION) });
          await reloadUntil(page, () => page.locator('#welcomeOutdated').isVisible());
          const current = await getShareUrl(page, { goal: 'both', reg: 'e', emp: 'no' });
          await gotoUntil(page, current, () => page.locator('#welcomeSharedReplace').isVisible());
          await page.getByRole('button', { name: 'Open shared plan' }).click();
          await expect(page.locator('#planView'), 'a link carrying the current plan version opens straight to the plan').toBeVisible();
        }
        await freshPage(page);
        {
          const url = await getShareUrl(page, { pv: 1, goal: 'both', reg: 's', emp: 'needs_update', dbs: true, stu: true, dl: 'needs_update', pass: 'none' });
          await page.evaluate(() => localStorage.clear());
          await gotoUntil(page, url, () => page.evaluate(() =>
            ['welcomeBackView', 'planView'].some(id => !document.getElementById(id).classList.contains('hidden'))));
          if (await page.locator('#ageConfirmShared').isVisible()) await checkAgeGateShared(page);
          await expect(page.locator('#welcomeOutdated'),
            'version 2 changed which questions apply, so older links ask for a recheck').toBeVisible();
          await page.getByRole('button', { name: 'Review my answers' }).click();
          await expect(page.locator('#checklistView')).toBeVisible();
          await expect(page.locator('#chkRegionScot')).toBeChecked();
          await expect(page.locator('#chkEmployedNeeds')).toBeChecked();
          await expect(page.locator('#chkDBS')).toBeChecked();
          await expect(page.locator('#chkStudent')).toBeChecked();
          await expect(page.locator('#chkPassportNone')).toBeChecked();
        }
        await freshPage(page);
        {
          const url = await getShareUrl(page, { pv: 3, reg: 'e', goal: 'name', emp: 'no', dp: true, dl: 'needs_update', pass: 'none' });
          await page.evaluate(() => localStorage.clear());
          await gotoFresh(page, url);
          await checkAgeGateShared(page);
          await expect(page.locator('#welcomeOutdated')).toBeVisible();
        }
      }
      await freshPage(page);
      {
        await openLinkedPlan(page, { goal: 'name' });
        await page.evaluate(() => localStorage.setItem('st_trk_deedpoll', '3'));
        const older = await getShareUrl(page, { pv: 4, reg: 's', goal: 'both', emp: 'no', dp: true, dl: 'none', pass: 'needs_update' });
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await page.locator('#offlineLinkInput').fill(older);
        await page.locator('#dlgSettings').getByRole('button', { name: 'Load plan' }).click();
        await expect(page.locator('#welcomeSharedReplace')).toBeVisible();
        await page.locator('#welcomeSharedReplace').getByRole('button', { name: 'Open shared plan' }).click();
        await expect(page.locator('#welcomeOutdated')).toBeVisible();
        await expect(page.locator('#welcomeOutdated > p').first(), 'the screen does not say the checklist is open when it is not').not.toContainText("We've opened");
        await reloadUntil(page, () => page.locator('#welcomeBackView').isVisible());
        await expect(page.locator('#welcomeOutdated'), 'after a reload the opened plan still asks to be reviewed').toBeVisible();
        expect(await page.evaluate(() => JSON.parse(localStorage.getItem('wizardState')).region), 'the saved answers are the opened plan, not a mix of the two').toBe('s');
        await page.locator('#welcomeOutdated').getByRole('button', { name: 'Review my answers' }).click();
        await expect(page.locator('#checklistView')).toBeVisible();
        await expect(page.locator('#wrapRegion input[value="s"]')).toBeChecked();
      }
    });

    test('34. A shared link on a device with a saved plan asks first, and Open shared plan replaces the plan, its progress, order, dates and references', async ({ page }) => {
      test.setTimeout(50000);
      {
        const url = await getShareUrl(page, {reg:'ew',goal:'both',nonUK:false,pid:false,emp:'no',dbs:false,stu:false,dp:false,visa:false,nhs:false,dl:false,hmrc:false,pass:false,grc:false,newgp:false,dwp:false,bcn:false,bc:false,bni:false,srv:''});
        await page.evaluate(() => {
          localStorage.clear();
          localStorage.setItem('st_trk_deedpoll', '1');
        });
        await gotoFresh(page, url);
        await checkAgeGateShared(page);
        await expect(page.locator('#planView')).toBeVisible();
        expect(await page.evaluate(() => localStorage.getItem('st_trk_deedpoll'))).toBeNull();
      }
      await freshPage(page);
      {
        {
          await openChecklist(page);
          await page.getByRole('button', { name: 'Show my plan' }).click();
          const firstBtn = page.locator('.step-state-btn[data-track-id]').first();
          const trackId = await firstBtn.getAttribute('data-track-id');
          await firstBtn.click();
          await expect(firstBtn).toHaveAttribute('data-state', '1');
          await page.waitForTimeout(200);
          const url = await getShareUrl(page, { goal: 'name', reg: 's', emp: 'no', dl: 'none', pass: 'none' });
          await gotoUntil(page, url, () => page.locator('#welcomeSharedReplace').isVisible());
          await expect(page.locator('#planView')).toBeHidden();
          expect(await page.evaluate(id => localStorage.getItem('st_' + id), trackId), 'the prompt alone must not touch saved progress').toBe('1');
          await page.getByRole('button', { name: 'Keep my plan' }).click();
          await expect(page.locator('#welcomeSharedReplace')).toBeHidden();
          await expect(page.locator('#welcomeNormal')).toBeVisible();
          expect(new URL(page.url()).searchParams.has('p')).toBe(false);
          expect(await page.evaluate(id => localStorage.getItem('st_' + id), trackId)).toBe('1');
          expect(await page.evaluate(() => JSON.parse(localStorage.getItem('wizardState')).region)).toBe('e');
          await page.getByRole('button', { name: 'Continue my plan' }).click();
          await expect(page.locator(`[data-track-id="${trackId}"]`)).toHaveAttribute('data-state', '1');
        }
        await freshPage(page);
        {
          await openChecklist(page);
          await page.getByRole('button', { name: 'Show my plan' }).click();
          const firstBtn = page.locator('.step-state-btn[data-track-id]').first();
          await firstBtn.click();
          await expect(firstBtn).toHaveAttribute('data-state', '1');
          await page.waitForTimeout(200);
          const url = await getShareUrl(page, { goal: 'name', reg: 's', emp: 'no', dl: 'none', pass: 'none' });
          await gotoUntil(page, url, () => page.locator('#welcomeSharedReplace').isVisible());
          await page.getByRole('button', { name: 'Open shared plan' }).click();
          await expect(page.locator('#planView')).toBeVisible();
          expect(await page.evaluate(() => wizardState.region)).toBe('s');
          expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('st_')))).toEqual([]);
        }
        await freshPage(page);
        {
          await openMultiPhasePlan(page);
          await enableReorder(page);
          const firstKey = await page.locator('#planContent > .phase[data-phase-key]').first().getAttribute('data-phase-key');
          await page.locator(`.phase[data-phase-key="${firstKey}"] .phase-move-group .tmpl-move-down`).click();
          await page.waitForTimeout(200);
          const url = await getShareUrl(page, { goal: 'both', reg: 'e', emp: 'needs_update', dbs: true });
          await gotoUntil(page, url, () => page.locator('#welcomeSharedReplace').isVisible());
          await page.getByRole('button', { name: 'Open shared plan' }).click();
          await expect(page.locator('#planView')).toBeVisible();
          await expect(page.locator('#planContent > .phase[data-phase-key]').first()).toHaveAttribute('data-phase-key', firstKey);
          await expect(page.locator('#resetOrderBtn')).toBeHidden();
        }
      }
      await freshPage(page);
      {
        await openLinkedPlan(page, { goal: 'both', pass: 'needs_update' });
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await page.locator('#setExtra_d').check();
        await page.keyboard.press('Escape');
        const pass = page.locator('li.plan-item[data-item-id="trk_ukpass"]');
        await pass.locator('.sx-add').click();
        await pass.locator('.sx-date input').fill('2026-01-05');
        expect(await page.evaluate(() => localStorage.getItem('stepNotes'))).not.toBeNull();
        const other = await getShareUrl(page, { reg: 'e', emp: 'no', dp: true, dl: 'none', goal: 'name', pass: 'needs_update' });
        await gotoUntil(page, other, () => page.locator('#welcomeSharedReplace').isVisible());
        await expect(page.locator('#welcomeSharedReplace')).toContainText('Opening it will replace your saved plan and progress on this device, and delete any dates and references you added.');
        await page.getByRole('button', { name: 'Open shared plan' }).click();
        await expect(page.locator('#planView')).toBeVisible();
        expect(await page.evaluate(() => localStorage.getItem('stepNotes')), 'the old plan\'s dates are gone').toBeNull();
        await expect(pass.locator('.sx-date'), 'the new plan\'s passport step has no date').toHaveCount(0);
      }
    });

    test('63. Shared link gate replaces a plan baked into a saved file', async ({ page }) => {
      await page.evaluate(() => { document.getElementById('planView').classList.remove('hidden'); });
      const shareUrl = await getShareUrl(page, {reg:"ew",goal:"both",nonUK:false,pid:false,emp:"no",dbs:false,stu:false,dp:false,visa:false,nhs:false,dl:false,hmrc:false,pass:false,grc:false,newgp:false,dwp:false,bcn:false,bc:false,bni:false,srv:""});
      const hash = new URL(shareUrl).hash;
      await page.evaluate((hash) => history.replaceState(null, '', hash), hash);
      await page.evaluate(() => window.onload());
      await expect(page.locator('#welcomeNewDevice')).toBeVisible();
      await expect(page.locator('#planView')).toBeHidden();
    });

    test('82. An unreadable link keeps the saved plan and its progress, without asking to replace it', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const firstBtn = page.locator('.step-state-btn[data-track-id]').first();
        const trackId = await firstBtn.getAttribute('data-track-id');
        await firstBtn.click();
        await expect(firstBtn).toHaveAttribute('data-state', '1');
        await page.waitForTimeout(200);
        await navigateUntil(page, async () => { await gotoFresh(page, filePath + '#p=%%%notvalid%%%'); await openSharedPlanIfAsked(page); },
          () => page.locator('#sharedLinkUnreadable').isVisible(), 12, 'gotoUntil');
        await expect(page.locator('#sharedLinkUnreadable'), 'an unreadable link no longer offers to replace the saved plan').toBeVisible();
        await expect(page.locator('#welcomeSharedReplace')).toBeHidden();
        expect(await page.evaluate(id => localStorage.getItem('st_' + id), trackId)).toBe('1');
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await reloadUntil(page, () => page.locator('#welcomeNormal').isVisible());
        const saved = await page.evaluate(() => localStorage.getItem('wizardState'));
        await navigateUntil(page, async () => { await gotoFresh(page, filePath + '#p=eyJwdiI6Mywicm'); },
          () => page.locator('#sharedLinkUnreadable').isVisible(), 12, 'gotoUntil');
        await expect(page.locator('#welcomeSharedReplace'), 'there is nothing to open, so there is nothing to replace the plan with').toBeHidden();
        await expect(page.locator('#welcomeNormal')).toBeVisible();
        expect(await page.evaluate(() => localStorage.getItem('wizardState'))).toBe(saved);
        await page.getByRole('button', { name: 'Continue my plan' }).click();
        await expect(page.locator('#planView')).toBeVisible();
        await expect(page.locator('#sharedLinkUnreadable'), 'the notice belongs to that one visit, so it must not come back with the welcome screen').toHaveClass(/\bhidden\b/);
      }
    });

    test('83. An older ?p= link still opens, maps an un-updated licence and passport to needing an update, and is cleared before the age check', async ({ page }) => {
      test.setTimeout(20000);
      {
        await beforeLegacySunset(page);
        await page.goto(filePath + '?goal=both&dl=false&pass=false');
        await checkAgeGateShared(page);
        await expect(page.locator('#welcomeOutdated')).toBeVisible();
        await page.getByRole('button', { name: 'Review my answers' }).click();
        await expect(page.locator('input[name="chkDrivingLicenceOpt"][value="needs_update"]')).toBeChecked();
        await expect(page.locator('input[name="chkPassportOpt"][value="needs_update"]')).toBeChecked();
      }
      await freshPage(page);
      {
        await beforeLegacySunset(page);
        const url = await getLegacyShareUrl(page, { goal: 'name', reg: 's', emp: 'no', dl: 'none', pass: 'none' });
        await page.evaluate(() => localStorage.clear());
        await gotoFresh(page, url);
        await expect(page.locator('#welcomeNewDevice')).toBeVisible();
        expect(await page.evaluate(() => location.href), 'the shared answers should not wait in the address bar while the gate is shown').not.toMatch(/[?#]/);
        await checkAgeGateShared(page);
        await expect(page.locator('#planView')).toBeVisible();
        expect(await page.evaluate(() => wizardState.region)).toBe('s');
      }
    });

    test('83b. Links encoded with the old region codes (ew/wales/scot) still load correctly', async ({ page }) => {
      const cases = [['wales', 'w'], ['scot', 's'], ['ew', 'e']];
      for (const [legacy, current] of cases) {
        const url = await getShareUrl(page, { goal: 'both', reg: legacy, emp: 'no' });
        await page.evaluate(() => localStorage.clear());
        await gotoFresh(page, url);
        await checkAgeGateShared(page);
        await expect(page.locator('#planView')).toBeVisible();
        expect(await page.evaluate(() => wizardState.region)).toBe(current);
      }
    });

    test('153. Links keep the Irish route and Irish citizen answers, and older links without them still open', async ({ page }) => {
      test.setTimeout(20000);
      {
        const base = {reg:"ni",bri:"ni",goal:"gender",nonUK:false,emp:"no",dbs:false,stu:false,dp:true,visa:false,
                      nhs:false,dl:"none",hmrc:false,pass:"none",grc:false,newgp:false,dwp:false,bcn:false,bc:false,srv:""};
        const open = async (data) => {
          await gotoUntil(page, await getShareUrl(page, data), () => page.evaluate(() =>
            ['welcomeBackView', 'planView'].some(id => !document.getElementById(id).classList.contains('hidden'))));
          const gatesNotYetAnsweredInThisBrowser = await page.locator('#ageConfirmShared').isVisible();
          if (gatesNotYetAnsweredInThisBrowser) await checkAgeGateShared(page);
          await openSharedPlanIfAsked(page);
          await expect(page.locator('#planView')).toBeVisible();
        };

        await open({ ...base, irish: true });
        expect(await page.evaluate(() => wizardState.irishRoute)).toBe('yes');
        await expect(page.locator('#planContent')).toContainText('Irish passport (Good Friday Agreement route)');

        await open(base);
        expect(await page.evaluate(() => wizardState.irishRoute),
          'a link made before the field existed carries no answer, so it decodes to no').toBe('no');
        await expect(page.locator('#planContent')).not.toContainText('Irish passport (Good Friday Agreement route)');
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.locator('#chkVisaIrish').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await page.evaluate(() => {
          window._shareUrl = null;
          navigator.clipboard.writeText = async (text) => { window._shareUrl = text.split('\n').pop(); };
        });
        await page.getByRole('button', { name: 'Copy link to this plan' }).click();
        await page.waitForFunction(() => window._shareUrl !== null);
        const clip = await page.evaluate(() => window._shareUrl);
        const decoded = sharedPlanData(clip);
        expect(decoded.ie, 'the new answer travels in its own key, so older links need no change').toBe(true);
        expect(decoded.nonUK, 'an Irish citizen has no visa or eVisa to update').toBe(false);

        await page.evaluate(() => localStorage.clear());
        await gotoFresh(page, openableHere(clip));
        await checkAgeGateShared(page);
        await openSharedPlanIfAsked(page);
        await expect(page.locator('[data-track-id="trk_iepass"]')).toHaveCount(1);

        const withoutIrish = await getShareUrl(page, { reg: 'e', goal: 'both', emp: 'no', nonUK: false, visa: false, dp: true, dl: 'none', pass: 'needs_update' });
        await page.evaluate(() => localStorage.clear());
        await gotoFresh(page, withoutIrish);
        await checkAgeGateShared(page);
        await openSharedPlanIfAsked(page);
        await expect(page.locator('[data-track-id="trk_ukpass"]'), 'a link without the new key still gives the UK passport step').toHaveCount(1);
        await expect(page.locator('[data-track-id="trk_iepass"]')).toHaveCount(0);

        const beforeThisVersion = await getShareUrl(page, { pv: 2, reg: 'e', goal: 'both', emp: 'no', nonUK: false, visa: false, dp: true, dl: 'none', pass: 'needs_update' });
        await page.evaluate(() => localStorage.clear());
        await gotoFresh(page, beforeThisVersion);
        await checkAgeGateShared(page);
        await expect(page.locator('#welcomeOutdated'), 'a link from before PLAN_VERSION 3 asks for one review instead of breaking').toBeVisible();
        await page.getByRole('button', { name: 'Review my answers' }).click();
        await expect(page.locator('#chkVisaNone')).toBeChecked();
      }
    });

    test('170. A shared link keeps an already-updated work answer and its DBS step', async ({ page }) => {
      const url = await getShareUrl(page, { goal: 'both', reg: 'e', emp: 'updated', dbs: true });
      await gotoUntil(page, url, () => page.evaluate(() =>
        ['welcomeBackView', 'planView'].some(id => !document.getElementById(id).classList.contains('hidden'))));
      if (await page.locator('#ageConfirmShared').isVisible()) await checkAgeGateShared(page);
      await expect(page.locator('#planView'), 'a link the planner made itself must not read as out of date').toBeVisible();
      expect(await page.evaluate(() => wizardState.employment)).toBe('updated');
      await expect(page.locator('li[data-item-id="trk_dbs"]')).toHaveCount(1);
    });

    test('246. A #p= link pasted into the open planner or into Settings loads it, and a bad one is explained', async ({ page }) => {
      test.setTimeout(20000);
      {
        const url = await getShareUrl(page, { goal: 'name', reg: 'ni', emp: 'no', dl: 'none', pass: 'none' });
        const encoded = new URLSearchParams(new URL(url).hash.slice(1)).get('p');
        await checkAgeGate(page);
        await page.evaluate(() => localStorage.setItem('disclaimerConfirmed', 'true'));
        await reloadUntil(page, () => page.evaluate(() => localStorage.getItem('ageConfirmed') === 'true' && localStorage.getItem('disclaimerConfirmed') === 'true'));
        await page.evaluate((p) => { location.hash = 'p=' + encodeURIComponent(p); }, encoded);
        await expect(page.locator('#planView'), 'changing only the fragment does not reload the page by itself').toBeVisible();
        expect(await page.evaluate(() => wizardState.region)).toBe('ni');
        expect(await page.evaluate(() => location.href)).not.toMatch(/[?#]/);
      }
      await freshPage(page);
      {
        await beforeLegacySunset(page);
        await checkAgeGate(page);
        await page.evaluate(() => localStorage.setItem('disclaimerConfirmed', 'true'));
        await reloadUntil(page, () => page.evaluate(() => localStorage.getItem('ageConfirmed') === 'true' && localStorage.getItem('disclaimerConfirmed') === 'true'));
        const about = page.locator('#dlgSettings');
        const input = about.locator('#offlineLinkInput');
        const error = about.locator('#offlineLinkError');
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await expect(about.getByRole('heading', { name: 'Open a plan from a link' })).toBeVisible();
        await expect(about.getByLabel('Paste a link made with Copy link')).toBeVisible();

        await input.fill('not a link at all');
        await about.getByRole('button', { name: 'Load plan' }).click();
        await expect(error).toBeVisible();
        await expect(error).toContainText('That link could not be read.');
        await expect(input).toHaveValue('');
        await expect(input).toBeFocused();

        await input.fill('https://bemyself.uk/#p=%%%notvalid%%%');
        await about.getByRole('button', { name: 'Load plan' }).click();
        await expect(error).toContainText('That link could not be read.');

        const current = await getShareUrl(page, { goal: 'name', reg: 'ni', emp: 'no', dl: 'none', pass: 'none' });
        const encoded = new URLSearchParams(new URL(current).hash.slice(1)).get('p');
        await input.fill('https://bemyself.uk/#p=' + encoded);
        await about.getByRole('button', { name: 'Load plan' }).click();
        await expect(about).toBeHidden();
        await expect(page.locator('#planView')).toBeVisible();
        expect(await page.evaluate(() => wizardState.region)).toBe('ni');

        await page.clock.setFixedTime(AFTER_LEGACY_SUNSET);
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await expect(error, 'an old error does not linger').toBeHidden();
        await input.fill('https://bemyself.uk/?p=' + encoded);
        await about.getByRole('button', { name: 'Load plan' }).click();
        await expect(error).toContainText('older type of link, which stopped working on 31 March 2027');
        await input.fill('some text');
        await page.keyboard.press('Escape');
        await expect(about).toBeHidden();
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await expect(input, 'closing the panel clears the box, so a link is not left on screen').toHaveValue('');
        await expect(error).toBeHidden();
      }
    });

    test('247. Unreadable shared links never break the page and clear the address, and with no saved plan offer the checklist to make a new one', async ({ page }) => {
      test.setTimeout(20000);
      {
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        const enc = o => Buffer.from(JSON.stringify(o)).toString('base64');
        const cases = {
          truncated: '#p=eyJwdiI6Mywicm',
          notAnObject: '#p=' + encodeURIComponent(enc(7)),
          nullValue: '#p=' + encodeURIComponent(enc(null)),
          servicesNotText: '#p=' + encodeURIComponent(enc({ pv: 3, reg: 'e', goal: 'both', emp: 'no', dl: 'none', pass: 'none', srv: 5 })),
          tooLong: '#p=' + 'A'.repeat(60000),
        };
        await checkAgeGate(page);
        await page.evaluate(() => localStorage.setItem('disclaimerConfirmed', 'true'));
        const shown = () => page.evaluate(() => {
          const visible = id => !document.getElementById(id).classList.contains('hidden') && document.getElementById(id).offsetParent !== null;
          return !visible('welcomeNewDevice') && (visible('welcomeBackView') || visible('planView'));
        });
        const open = suffix => async () => {
          await page.evaluate(() => { localStorage.setItem('ageConfirmed', 'true'); localStorage.setItem('disclaimerConfirmed', 'true'); }).catch(() => {});
          await gotoFresh(page, filePath + suffix);
        };
        await navigateUntil(page, open(cases.truncated), shown, 12, 'gotoUntil');
        await expect(page.locator('#welcomeOutdated'), 'with no saved plan, the person is told the link was cut short').toBeVisible();
        await expect(page.locator('#welcomeOutdated')).toContainText('Your link appears to be incomplete');
        for (const [name, suffix] of Object.entries(cases)) {
          await navigateUntil(page, open(suffix), shown, 12, 'gotoUntil');
          expect(await shown(), `${name}: something must be shown, not a blank page or the age check`).toBe(true);
          expect(await page.evaluate(() => location.href), `${name}: the address should be cleared`).not.toMatch(/[?#]/);
        }
        expect(errors.filter(m => !/Access is denied for this document/.test(m)),
          'a link whose services value was not text used to stop the page with an error; the filtered message comes from the test\'s own about:blank page').toEqual([]);
      }
      await freshPage(page);
      {
        await freshPage(page);
        await page.evaluate(() => { localStorage.setItem('ageConfirmed', 'true'); localStorage.setItem('disclaimerConfirmed', 'true'); });
        const url = page.url().split('#')[0] + '#p=' + encodeURIComponent(btoa('{"reg":'));
        await gotoUntil(page, url, () => page.locator('#welcomeOutdated').isVisible());
        await expect(page.locator('#welcomeOutdated h2')).toHaveText('Your link appears to be incomplete');
        await expect(page.locator('#welcomeOutdated > p').first(), 'the screen does not say the checklist is open when it is not').not.toContainText("We've opened");
        await page.locator('#welcomeOutdated').getByRole('button', { name: 'Review my answers' }).click();
        await expect(page.locator('#checklistView')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Show my plan' }), 'there is no plan to update yet').toBeVisible();
        await expect(page.getByRole('button', { name: 'Update my plan' })).toHaveCount(0);
      }
    });

    test('311. An older link opens with a notice until 31 March 2027 and is refused after, and the notice and saved plan are handled when links are opened', async ({ page }) => {
      test.setTimeout(30000);
      {
        await beforeLegacySunset(page);
        const banner = page.locator('#legacyLinkBanner');
        const legacy = await getLegacyShareUrl(page, { goal: 'name', reg: 'e', emp: 'no', dl: 'none', pass: 'none' });
        await page.evaluate(() => localStorage.clear());
        await gotoFresh(page, legacy);
        await checkAgeGateShared(page);
        await expect(page.locator('#planView')).toBeVisible();
        await expect(banner).toBeVisible();
        await expect(banner).toContainText('will stop working on 31 March 2027');
        await expect(banner).toContainText('Copy link');
        await banner.getByRole('button', { name: 'Close the notice about older links' }).click();
        await expect(banner).toBeHidden();

        const current = await getShareUrl(page, { goal: 'name', reg: 'e', emp: 'no', dl: 'none', pass: 'none' });
        await page.evaluate(() => localStorage.clear());
        await gotoFresh(page, current);
        await checkAgeGateShared(page);
        await expect(page.locator('#planView')).toBeVisible();
        await expect(banner, 'a link made by Copy link today is not an older link').toBeHidden();
      }
      await freshPage(page);
      {
        await page.clock.setFixedTime(AFTER_LEGACY_SUNSET);
        const expired = page.locator('#legacyLinkExpired');
        const legacy = await getLegacyShareUrl(page, { goal: 'name', reg: 's', emp: 'no', dl: 'none', pass: 'none' });
        const savedPlanShown = () => page.evaluate(() =>
          ['welcomeBackView', 'planView'].some(id => !document.getElementById(id).classList.contains('hidden')));

        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('#planView')).toBeVisible();
        const goal = await page.evaluate(() => wizardState.goal);
        await gotoUntil(page, legacy, savedPlanShown);
        await expect(expired).toBeVisible();
        await expect(expired).toContainText('stopped working on 31 March 2027');
        await expect(page.locator('#welcomeSharedReplace'), 'an older link no longer offers to replace a saved plan').toBeHidden();
        expect(await page.evaluate(() => wizardState.goal), 'the saved plan is unchanged').toBe(goal);
        expect(await page.evaluate(() => location.href), 'the answers do not stay in the address bar').not.toMatch(/[?#]/);

        await page.evaluate(() => localStorage.clear());
        await gotoFresh(page, legacy);
        await expect(expired).toBeVisible();
        await expect(page.locator('#startView')).toBeVisible();
        await expect(page.locator('#welcomeNewDevice'), 'there is nothing to confirm, because nothing is loaded').toBeHidden();
        expect(await page.evaluate(() => wizardState.region)).not.toBe('s');

        await gotoFresh(page, filePath + '?goal=both&dl=false&pass=false');
        await expect(expired, 'the oldest links, with the answers in the address, are refused too').toBeVisible();
        await expect(page.locator('#startView')).toBeVisible();

        const current = await getShareUrl(page, { goal: 'name', reg: 'w', emp: 'no', dl: 'none', pass: 'none' });
        await page.evaluate(() => localStorage.clear());
        await gotoFresh(page, current);
        await checkAgeGateShared(page);
        await expect(page.locator('#planView'), 'links made with Copy link keep working').toBeVisible();
        await expect(expired).toBeHidden();
      }
      await freshPage(page);
      {
        await beforeLegacySunset(page);
        const legacy = await getLegacyShareUrl(page, { goal: 'name', reg: 'e', emp: 'no', dl: 'none', pass: 'none' });
        await page.evaluate(() => localStorage.clear());
        await gotoFresh(page, legacy);
        await checkAgeGateShared(page);
        await expect(page.locator('#legacyLinkBanner')).toBeVisible();
        const current = await getShareUrl(page, { goal: 'both', reg: 'e', emp: 'no', dp: true, dl: 'none', pass: 'none' });
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await page.locator('#offlineLinkInput').fill(current);
        await page.locator('#dlgSettings').getByRole('button', { name: 'Load plan' }).click();
        await openSharedPlanIfAsked(page);
        await expect(page.locator('#planView')).toBeVisible();
        await expect(page.locator('#legacyLinkBanner'), 'the new link is not an older type of link').toBeHidden();

        await page.evaluate(() => { localStorage.setItem('isWizardMode', 'true'); localStorage.setItem('planChanged', String(Date.now())); });
        const older = await getShareUrl(page, { pv: 4, reg: 's', goal: 'both', emp: 'no', dp: true, dl: 'none', pass: 'none' });
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await page.locator('#offlineLinkInput').fill(older);
        await page.locator('#dlgSettings').getByRole('button', { name: 'Load plan' }).click();
        await page.locator('#welcomeSharedReplace').getByRole('button', { name: 'Open shared plan' }).click();
        await expect(page.locator('#welcomeOutdated')).toBeVisible();
        expect(await page.evaluate(() => [localStorage.getItem('isWizardMode'), localStorage.getItem('planChanged')]), 'the replaced plan\'s view and last-changed time are not kept').toEqual(['false', null]);
      }
    });

    test('327. Copy link shows a visible message under the toolbar, even on a phone where the Plan menu closes', async ({ page }) => {
      test.setTimeout(20000);
      await page.setViewportSize({ width: 390, height: 844 });
      await openChecklist(page);
      await page.getByRole('button', { name: 'Show my plan' }).click();
      await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.resolve() }, configurable: true }); });
      const status = page.locator('#copyStatus');
      await expect(status).toBeHidden();
      await openPlanMenuIfCollapsed(page);
      await page.locator('#shareBtn').click();
      await expect(page.locator('#planMenuBtn')).toHaveAttribute('aria-expanded', 'false');
      await expect(status, 'the menu closed, so this is the only thing on screen that says it worked').toBeVisible();
      await expect(status).toHaveText(/Link copied\. Share it only with people you trust\./);
      await expect(status, 'screen readers already hear it from the live region').toHaveAttribute('aria-hidden', 'true');
      await expect(page.locator('#liveRegion')).toContainText('Plan link copied');
      const box = await status.boundingBox();
      const bar = await page.locator('#controlBarCard').boundingBox();
      expect(box.y, 'it sits just under the toolbar').toBeGreaterThanOrEqual(bar.y + bar.height - 1);
      await expect(status, 'it goes away by itself').toBeHidden({ timeout: 8000 });
    });

    test('328. A shared link opened on a first visit shows the age and disclaimer check without the disclaimer on top of it', async ({ page, browser }) => {
      await openChecklist(page);
      const link = openableHere(await getShareUrl(page, { goal: 'name', reg: 'ni', emp: 'no', dl: 'none', pass: 'none' }));
      const ctx = await browser.newContext();
      const fresh = await ctx.newPage();
      try {
        await fresh.goto(link);
        await expect(fresh.locator('#welcomeNewDevice')).toBeVisible();
        await expect(fresh.locator('#dlgDisclaimer'), 'the check already asks about the disclaimer').toBeHidden();
        await fresh.locator('#welcomeNewDevice').getByRole('button', { name: 'disclaimer' }).click();
        await expect(fresh.locator('#dlgDisclaimer'), 'and links to it').toBeVisible();
        await fresh.keyboard.press('Escape');
        await checkAgeGateShared(fresh);
        await expect(fresh.locator('#planView')).toBeVisible();
        expect(await fresh.evaluate(() => localStorage.getItem('disclaimerSeen')), 'it does not pop up later either').toBe('1');

        await fresh.evaluate(() => localStorage.clear());
        await fresh.goto('about:blank');
        await fresh.goto(filePath);
        await expect(fresh.locator('#dlgDisclaimer'), 'a first visit without a link still opens it').toBeVisible();
      } finally {
        await ctx.close();
      }
    });

    test('325. The welcome screen shows one panel at a time, even after Delete all saved data and a pasted link', async ({ page }) => {
      const panels = () => page.evaluate(() => ['welcomeNormal', 'welcomeOutdated', 'welcomeNewDevice', 'welcomeSharedReplace']
        .filter(id => !document.getElementById(id).classList.contains('hidden')));
      await openChecklist(page);
      await page.getByRole('button', { name: 'Show my plan' }).click();
      const url = await getShareUrl(page, { goal: 'name', reg: 'ni', emp: 'no', dl: 'none', pass: 'none' });
      await gotoUntil(page, url, () => page.locator('#welcomeSharedReplace').isVisible());
      expect(await panels()).toEqual(['welcomeSharedReplace']);

      await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
      await page.locator('#deleteAllDataBtn').click();
      await page.locator('#deleteAllDataBtn').click();
      const disclaimer = page.locator('#dlgDisclaimer');
      if (await disclaimer.isVisible()) await disclaimer.getByRole('button', { name: 'Close' }).click();
      await expect(page.locator('#startView')).toBeVisible();

      await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
      await page.locator('#offlineLinkInput').fill(url);
      await page.locator('#dlgSettings').getByRole('button', { name: 'Load plan' }).click();
      await expect(page.locator('#welcomeNewDevice')).toBeVisible();
      expect(await panels(), 'the old "replace your saved plan" box was left on screen under the new device check').toEqual(['welcomeNewDevice']);
      await expect(page.locator('#ageConfirmShared')).not.toBeChecked();
      await expect(page.locator('#disclaimerConfirmShared')).not.toBeChecked();
      await checkAgeGateShared(page);
      await expect(page.locator('#planView')).toBeVisible();
      expect(await page.evaluate(() => wizardState.region)).toBe('ni');
    });

    test('341. Links carry when the plan last changed, and the replace screen says which is newer and makes Keep my plan the main button when this device is', async ({ page }) => {
      test.setTimeout(50000);
      {
        const changed = () => page.evaluate(() => localStorage.getItem('planChanged'));
        const base = { goal: 'name', reg: 's', emp: 'no', dl: 'none', pass: 'none' };
        const minute = 60000;
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        expect(Number(await changed()), 'making the plan records when it changed').toBeGreaterThan(Date.now() - minute);

        const old = String(Date.now() - 5 * 86400000);
        await page.evaluate(v => localStorage.setItem('planChanged', v), old);
        await reloadUntil(page, () => page.getByRole('button', { name: 'Continue my plan' }).isVisible());
        await page.getByRole('button', { name: 'Continue my plan' }).click();
        await expect(page.locator('#planView')).toBeVisible();
        expect(await changed(), 'reloading and continuing are not changes').toBe(old);
        await page.locator('.step-state-btn[data-track-id]').first().click();
        expect(Number(await changed()), 'changing a step is').toBeGreaterThan(Date.now() - minute);

        await page.evaluate(() => {
          window._shareUrl = null;
          navigator.clipboard.writeText = async (text) => { window._shareUrl = text.split('\n').pop(); };
        });
        await page.getByRole('button', { name: 'Copy link to this plan' }).click();
        await page.waitForFunction(() => window._shareUrl !== null);
        const deviceTime = Number(await changed());
        expect(sharedPlanData(await page.evaluate(() => window._shareUrl)).ch, 'the link holds the time to the minute').toBe(Math.floor(deviceTime / minute));

        const box = page.locator('#sharedCompare');
        const verdict = page.locator('#sharedCompareVerdict');
        const olderLink = Math.floor((deviceTime - 2 * 86400000) / minute);
        await gotoUntil(page, await getShareUrl(page, { ...base, ch: olderLink }), () => page.locator('#welcomeSharedReplace').isVisible());
        await expect(page.locator('#welcomeSharedReplace h2')).toHaveText('Open the plan in this link?');
        await expect(box).toBeVisible();
        await expect(page.locator('#sharedCompareLink')).toHaveText(/^Last changed (Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day \d{1,2} [A-Z][a-z]+ \d{4} at \d{1,2}:\d{2}(am|pm)$/);
        await expect(page.locator('#sharedCompareDevice')).toHaveText(/^Last changed /);
        await expect(verdict).toHaveText('The plan on this device is newer. Opening the link would replace it with an older version.');
        await page.getByRole('button', { name: 'Keep my plan' }).click();
        expect(Number(await changed()), 'keeping the plan leaves its time alone').toBe(deviceTime);

        const older = String(deviceTime - 3 * 86400000);
        await page.evaluate(v => localStorage.setItem('planChanged', v), older);
        const newerLink = Math.floor((deviceTime - 600000) / minute);
        await gotoUntil(page, await getShareUrl(page, { ...base, ch: newerLink }), () => page.locator('#welcomeSharedReplace').isVisible());
        await expect(verdict).toHaveText('The plan in this link is newer.');
        await page.getByRole('button', { name: 'Open shared plan' }).click();
        await expect(page.locator('#planView')).toBeVisible();
        expect(Number(await changed()), 'opening a link takes its time, not the time it was opened').toBe(newerLink * minute);

        await gotoUntil(page, await getShareUrl(page, { ...base, ch: newerLink }), () => page.locator('#welcomeSharedReplace').isVisible());
        await expect(verdict).toHaveText('Both were last changed at the same time.');

        await gotoUntil(page, await getShareUrl(page, base), () => page.locator('#welcomeSharedReplace').isVisible());
        await expect(box).toBeVisible();
        await expect(page.locator('#sharedCompareLink')).toHaveText('No date. Older links do not include one.');
        await expect(verdict, 'with only one date there is nothing to compare').toBeHidden();
        await page.getByRole('button', { name: 'Open shared plan' }).click();
        await expect(page.locator('#planView')).toBeVisible();
        expect(await changed(), 'a link with no date leaves no date behind').toBeNull();

        await gotoUntil(page, await getShareUrl(page, base), () => page.locator('#welcomeSharedReplace').isVisible());
        await expect(box, 'with no dates at all the box is not shown').toBeHidden();
      }
      await freshPage(page);
      {
        const base = { goal: 'name', reg: 's', emp: 'no', dl: 'none', pass: 'none' };
        const minute = 60000;
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const deviceTime = Number(await page.evaluate(() => localStorage.getItem('planChanged')));
        const group = page.locator('#welcomeSharedReplace .btn-group button');
        const order = () => group.evaluateAll(els => els.map(b => `${b.textContent}${b.classList.contains('secondary') ? ' (secondary)' : ''}`));
        await gotoUntil(page, await getShareUrl(page, { ...base, ch: Math.floor((deviceTime - 2 * 86400000) / minute) }), () => page.locator('#welcomeSharedReplace').isVisible());
        expect(await order(), 'opening an older link would lose newer work, so keeping the plan comes first').toEqual(['Keep my plan', 'Open shared plan (secondary)']);
        await page.getByRole('button', { name: 'Keep my plan' }).click();
        await page.evaluate(v => localStorage.setItem('planChanged', v), String(deviceTime - 3 * 86400000));
        await gotoUntil(page, await getShareUrl(page, { ...base, ch: Math.floor((deviceTime - 600000) / minute) }), () => page.locator('#welcomeSharedReplace').isVisible());
        expect(await order(), 'when the link is newer, opening it stays first').toEqual(['Open shared plan', 'Keep my plan (secondary)']);
        await gotoUntil(page, await getShareUrl(page, base), () => page.locator('#welcomeSharedReplace').isVisible());
        expect(await order(), 'with nothing to compare, the order is as before').toEqual(['Open shared plan', 'Keep my plan (secondary)']);
      }
    });

    test('348. A plan changed in another tab shows up here, and a tab where answers are being edited warns before replacing it', async ({ page, context }) => {
      test.setTimeout(45000);
      const origin = 'https://bemyself.test';
      const served = fs.readFileSync(path.resolve('..', 'index.html'), 'utf8');
      await context.route(`${origin}/**`, route => route.fulfill({ status: 200, contentType: 'text/html', body: served }));
      await page.goto(`${origin}/`);
      await openChecklist(page);
      await page.getByRole('button', { name: 'Show my plan' }).click();
      await expect(page.locator('#planView')).toBeVisible();
      const other = await context.newPage();
      await other.goto(`${origin}/`);
      await expect(other.locator('#welcomeNormal'), 'the second tab sees the plan the first one saved. Both load the page from a test web address, because Chromium does not reliably share saved data between tabs for file:// pages').toBeVisible();
      await other.getByRole('button', { name: 'Continue my plan' }).click();
      const notice = page.locator('#otherTabNotice');
      const text = page.locator('#otherTabText');
      const ids = p => p.locator('#planView li.plan-item').evaluateAll(els => els.map(e => e.dataset.itemId));

      const first = other.locator('.step-state-btn[data-track-id]').first();
      const firstId = await first.getAttribute('data-track-id');
      await first.click();
      await expect(page.locator(`#planView [data-track-id="${firstId}"]`), 'a step changed in the other tab changes here too').toHaveAttribute('data-state', '1');
      await expect(notice).toBeVisible();
      await expect(text).toHaveText('Your plan was changed in another tab, so this tab now shows the latest version.');

      await other.locator('#ubMakeChangesBtn').click();
      await other.locator('#chkDBS').check();
      await other.getByRole('button', { name: 'Update my plan' }).click();
      await expect(other.locator('#planView')).toBeVisible();
      const otherIds = await ids(other);
      await expect.poll(() => ids(page), { message: 'answers changed in the other tab redraw the plan here' }).toEqual(otherIds);
      await expect(page.locator(`#planView [data-track-id="${firstId}"]`), 'with the progress already made').toHaveAttribute('data-state', '1');

      await notice.getByRole('button', { name: 'Close the notice about the other tab' }).click();
      await page.locator('#ubMakeChangesBtn').click();
      await expect(page.locator('#checklistView')).toBeVisible();
      await page.locator('#chkEmployedNeeds').check();
      await other.locator('.step-state-btn[data-track-id]').nth(1).click();
      await page.waitForTimeout(500);
      await expect(notice, 'a step changed elsewhere does not touch the answers being edited, so there is nothing to warn about').toBeHidden();
      await other.locator('#ubMakeChangesBtn').click();
      await other.locator('#chkDBS').uncheck();
      await other.getByRole('button', { name: 'Update my plan' }).click();
      await expect(text).toHaveText('Your plan was changed in another tab. If you update your plan here, your answers will replace that version.');
      await expect(page.locator('#chkEmployedNeeds'), 'the answers being edited here are left alone').toBeChecked();
      await expect(page.locator('#chkDBS'), 'and are not swapped for the other tab\'s answers').toBeChecked();
      await page.getByRole('button', { name: 'Show the latest plan' }).click();
      await expect(page.locator('#planView')).toBeVisible();
      await expect(notice).toBeHidden();
      expect(await ids(page), 'Show the latest plan shows the other tab\'s version').toEqual(await ids(other));

      await other.locator('#ubRestartBtn').click();
      await other.getByRole('button', { name: /Confirm/ }).click();
      await expect(page.locator('#startView'), 'a plan deleted in the other tab is not left on screen here').toBeVisible();
      await expect(page.locator('#planView')).toBeHidden();
      await expect(text).toHaveText('Your saved plan was deleted in another tab.');
      await other.close();
    });

    test('361. Every yes or no answer in a link comes back unchanged in a link copied from the plan it opens', async ({ page }) => {
      const answerOf = { ro: 'regionOutsideUK', nonUK: 'citizen', dbs: 'dbs', stu: 'student', dp: 'deedpoll', visa: 'visaUpdated', nhs: 'nhs', hmrc: 'hmrc',
        newgp: 'newGP', dwp: 'dwp', bcn: 'birthCertName', bc: 'birthCert', irish: 'irishRoute', bo: 'birthOutsideUK', veh: 'vehicle', svn: 'svcNone' };
      const flags = Object.keys(answerOf);
      for (const value of [true, false]) {
        await freshPage(page);
        const data = { reg: 'e', goal: 'both', emp: 'no', dl: 'none', pass: 'none', grc: false, srv: '' };
        flags.forEach(k => { data[k] = value; });
        const url = await getShareUrl(page, data);
        await page.evaluate(() => localStorage.clear());
        await gotoFresh(page, url);
        await checkAgeGateShared(page);
        await expect(page.locator('#planView')).toBeVisible();
        const state = await page.evaluate(() => window.wizardState);
        expect(Object.fromEntries(flags.map(k => [answerOf[k], state[answerOf[k]]])), 'each link field sets the answer it has always meant')
          .toEqual(Object.fromEntries(flags.map(k => [answerOf[k], value ? 'yes' : 'no'])));
        await page.evaluate(() => {
          window._shareUrl = null;
          navigator.clipboard.writeText = async (text) => { window._shareUrl = text.split('\n').pop(); };
        });
        await openPlanMenuIfCollapsed(page);
        await page.getByRole('button', { name: 'Copy link to this plan' }).click();
        await page.waitForFunction(() => window._shareUrl !== null);
        const copied = sharedPlanData(await page.evaluate(() => window._shareUrl));
        expect(Object.fromEntries(flags.map(k => [k, copied[k]])), `a link with every answer ${value ? 'yes' : 'no'} reads and writes each one the same way`)
          .toEqual(Object.fromEntries(flags.map(k => [k, value])));
      }
    });
  });

  test.describe('Plan generation & content accuracy', () => {
    test('46-52. The plan follows the nation, and the birth certificate step follows where the birth was registered', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openChecklist(page);
        await page.locator('input[name="chkRegion"][value="s"]').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('#planContent')).toContainText('Deed poll or statutory declaration');
        await expect(page.locator('#planContent')).toContainText('National Records of Scotland');
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.locator('#chkGRCYes').check();
        await page.locator('#chkBirthCert').check();
        let first = true;
        const build = async (live, born) => {
          if (!first) await page.locator('#ubMakeChangesBtn').click();
          await page.locator(live).check();
          await page.locator(born).check();
          if (first) await page.getByRole('button', { name: 'Show my plan' }).click();
          else await page.locator('#checklistStickyBar button').click();
          first = false;
          await expect(page.locator('#planView')).toBeVisible();
          return page.locator('li[data-item-id="trk_birthcert"]');
        };
        const costOf = (item) => item.locator('.item-badge', { hasText: 'Approximate cost' });

        let item = await build('#chkRegionEW', '#chkBirthRegionScot');
        await expect(item, 'born in Scotland, living in England').toContainText('National Records of Scotland (NRS)');
        await expect(item).not.toContainText('General Register Office (GRO)');
        await expect(costOf(item)).toHaveText('Approximate cost: Small cost');

        item = await build('#chkRegionScot', '#chkBirthRegionEW');
        await expect(item, 'born in England, living in Scotland').toContainText('General Register Office (GRO)');
        await expect(item).not.toContainText('National Records of Scotland');
        await expect(costOf(item)).toHaveText('Approximate cost: Small cost');
        await expect(page.locator('#planSummaryBox')).toContainText('New birth certificate: A fee applies.');

        item = await build('#chkRegionWales', '#chkBirthRegionNI');
        await expect(item, 'born in Northern Ireland, living in Wales').toContainText('General Register Office for Northern Ireland (GRONI)');
        await expect(costOf(item), 'the Gender Recognition Act applies the normal certificate fees in Northern Ireland').toHaveText('Approximate cost: Small cost');
        await expect(page.locator('#planSummaryBox')).toContainText('New birth certificate (Northern Ireland): A fee applies. Check with GRONI for prices.');
        await expect(page.locator('#planSummaryBox')).not.toContainText('free of charge');

        item = await build('#chkRegionScot', '#chkBirthRegionOut');
        await expect(item, 'born outside the UK, living in Scotland').toContainText('registered outside the UK');
        await expect(item).not.toContainText('National Records of Scotland');
        await expect(costOf(item), 'there is no UK fee to show for a birth registered abroad').toHaveCount(0);
        await expect(page.locator('#planSummaryBox')).not.toContainText('New birth certificate');
      }
    });

    test('54. renderCost: split cost badge renders correctly', async ({ page }) => {
      await openChecklist(page);
      await page.locator('#chkGoalName').check();
      await page.locator('#chkGoalGender').uncheck();
      await page.getByLabel(/Deed poll or statutory declaration/).check();
      await page.getByLabel(/Yes, I need to update my records/).check();
      await page.getByLabel(/I have qualifications/).check();
      await page.getByRole('button', { name: 'Show my plan' }).click();
      const splitItem = page.locator('#planContent li.plan-item', { has: page.locator('.split-badge') }).first();
      await splitItem.locator('summary.tmpl-summary').click();
      await expect(splitItem.locator('.split-badge').first(), 'cost badges sit at the top of More information').toBeVisible();
    });

    test('64. Credit reference agencies, NS&I, Companies House and TV Licence are services you can add, with sourced guidance', async ({ page }) => {
      test.setTimeout(30000);
      {
        await openChecklist(page);
        await expect(page.locator('#chkSvcCRA')).toBeVisible();
        await page.locator('#chkSvcCRA').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('li.plan-item .tmpl-title', { hasText: /^Credit reference agencies$/ })).toBeVisible();
        await expect(page.locator('#planContent')).toContainText('Experian, Equifax, or TransUnion');
        await expect(page.locator('#planContent')).toContainText('it will tell the other two agencies');
        await expect(page.locator('#planContent')).toContainText('Notice of Correction');
        await page.evaluate(() => {
          window._shareUrl = null;
          navigator.clipboard.writeText = async (text) => { window._shareUrl = text.split('\n').pop(); };
        });
        await page.getByRole('button', { name: 'Copy link to this plan' }).click();
        await page.waitForFunction(() => window._shareUrl !== null);
        const clip = await page.evaluate(() => window._shareUrl);
        const decoded = sharedPlanData(clip);
        expect(decoded.srv.split(',')).toContain('cra');
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await expect(page.locator('label', { has: page.locator('#chkSvcNSI') })).toContainText('NS&I (Premium Bonds and savings)');
        await expect(page.locator('label', { has: page.locator('#chkSvcCompanies') })).toContainText('Companies House (if you are a company director)');
        await page.locator('#chkSvcNSI').check();
        await page.locator('#chkSvcCompanies').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const step = page.locator('li.plan-item[data-item-id="trk_services_all"]');
        await expect(step.locator('.svc-sub-label')).toHaveText(['NS&I', 'Companies House']);
        await expect(step.locator('#svc_detail_nsi')).toContainText('NS&I says you cannot change your name online, because it needs your signature first.');
        await expect(step.locator('#svc_detail_nsi')).toContainText('your previous name and signature and your new name and signature');
        await expect(step.locator('#svc_detail_companies')).toContainText('the company must tell Companies House about your change of name, online or with form CH01.');
        await expect(step.locator('#svc_detail_companies')).toContainText('not if you changed it or stopped using it before you were 16, or 20 years or more ago.');
        const links = await step.locator('#svc_detail_nsi a, #svc_detail_companies a').evaluateAll(as => as.map(a => a.href));
        expect(links).toEqual(['https://www.nsandi.com/help/manage-your-details/change-personal-details', 'https://www.gov.uk/file-changes-to-a-company-with-companies-house', 'https://www.gov.uk/government/publications/change-the-details-of-a-director-ch01', 'https://www.legislation.gov.uk/ukpga/2006/46/section/167J']);
        const sources = fs.readFileSync(path.resolve('..', 'SOURCES.md'), 'utf8');
        for (const quote of ['as we need a signature from you first', 'Your previous name (and previous signature) Your new name (and new signature)', 'You can only use this form to register changes to a director', 'a name by which the individual was formerly known for business purposes', 'changed or disused before the person attained the age of 16 years', 'changed or disused for 20 years or more']) expect(sources, 'the wording is quoted in SOURCES.md').toContain(quote);
        expect(await page.locator('#docsList .docs-h').allTextContents(), 'neither page says to send a deed poll, so these alone add no line to the Documents tab').not.toContain('Services to update');

        await openLinkedPlan(page, { goal: 'name', srv: 'nsi' });
        await expect(step.locator('.tmpl-title'), 'a single service names the step, with a plain ampersand').toHaveText('NS&I');
        await openLinkedPlan(page, { goal: 'name', srv: 'companies,utilities' });
        await expect(step.locator('.svc-sub-label')).toHaveText(['Companies House', 'Utility bills']);
        await page.locator('#docsInfoTab').click();
        await expect(page.locator('#docsList .docs-line'), 'another service still gets the deed poll line').toHaveText('Your deed poll or statutory declaration.');
      }
      await freshPage(page);
      {
        await openLinkedPlan(page, { goal: 'name', srv: 'tvlicence' });
        const step = page.locator('li.plan-item[data-item-id="trk_services_all"]');
        await expect(step.locator('.tmpl-title')).toHaveText('TV Licence');
        const detail = step.locator('#svc_detail_tvlicence');
        await expect(detail).toContainText('TV Licensing says you can update your title and last name online, by signing in to your account with your TV Licence number, last name, and postcode.');
        await expect(detail).toContainText('If you have a TV Licensing payment or savings card, you can only update your address online, so contact TV Licensing directly to change your name.');
        expect(await detail.locator('a').evaluateAll(as => as.map(a => a.href))).toEqual(['https://www.tvlicensing.co.uk/help/updating-details']);
        const sources = fs.readFileSync(path.resolve('..', 'SOURCES.md'), 'utf8');
        for (const quote of ['You can update your title and last name by signing into your account', 'Sign in to your account using your TV Licence number, last name, and postcode', 'you can only update your address online. For other changes, please contact us directly.']) expect(sources, 'the wording is quoted in SOURCES.md').toContain(quote);
        await freshPage(page);
        await openChecklist(page);
        await expect(page.locator('label', { has: page.locator('#chkSvcTVLicence') })).toContainText('TV Licence');
      }
    });

    test('71. The GRC step says what a UK GRC is and is not for, keeps its introduction in More information, and states the Irish and Northern Ireland rules', async ({ page }) => {
      test.setTimeout(60000);
      {
        {
          await openChecklist(page);
          await page.locator('#chkGRCYes').check();
          await page.getByRole('button', { name: 'Show my plan' }).click();
          await expect(page.locator('#planContent')).toContainText('You must be 18 or over to apply for a UK GRC.');
        }
        await freshPage(page);
        {
          await openChecklist(page);
          await page.locator('#chkRegionNI').check();
          await page.locator('#chkGRCYes').check();
          await page.getByRole('button', { name: 'Show my plan' }).click();
          const plan = page.locator('#planContent');
          await expect(plan, 'spousal consent and interim certificates apply in Northern Ireland too').toContainText('interim GRC');
          await expect(plan).toContainText('If you are married or in a civil partnership');
          await expect(plan).toContainText('entitlement to some benefits and pensions');
          await expect(plan, 'the planner stays out of anti-discrimination law').not.toContainText('Equality Commission');
        }
        await freshPage(page);
        {
          for (const region of ['#chkRegionEW', '#chkRegionNI']) {
            await page.evaluate(() => localStorage.clear());
            await page.goto(filePath);
            await openChecklist(page);
            await page.locator(region).check();
            await page.locator('#chkGRCYes').check();
            await page.getByRole('button', { name: 'Show my plan' }).click();
            const plan = page.locator('#planContent');
            await expect(plan, `${region}: a GRC is not needed before updating ordinary documents`).toContainText('you do not need a GRC to update your driving licence, your passport, or your medical records');
            await expect(plan, `${region}: GOV.UK says surgery and treatment are not required`).toContainText('You can apply even if you have not had any gender affirming surgery or treatment');
            await expect(plan, `${region}: Gender Recognition Act 2004, section 12`).toContainText('A GRC does not change your legal status as the father or mother of a child.');
          }
          await expect(page.locator('#planContent'), 'the overview says a GRC lets you update a UK-registered marriage certificate, not that it changes automatically')
            .not.toContainText('certificates will reflect your legal gender');
        }
      }
      await freshPage(page);
      {
        const note = await page.evaluate(() => window.PLAN_ITEMS.irish_passport.detail);
        expect(note, 'section 9 lets someone whose birth is registered in Ireland apply wherever they live').toContain('even if you live elsewhere');
        expect(note).toContain('you would generally need to be ordinarily resident in the Republic to qualify');
        expect(note).not.toContain('does not apply to someone living in Northern Ireland or Great Britain');
      }
      await freshPage(page);
      {
        const url = await getShareUrl(page, { goal: 'both', reg: 'e', emp: 'no', grc: true, pass: 'none', dl: 'none' });
        await page.evaluate(() => localStorage.clear());
        await gotoFresh(page, url);
        await checkAgeGateShared(page);
        await openSharedPlanIfAsked(page);
        const phase = page.locator('section.phase[data-phase-key="final"]');
        await expect(phase).toContainText('Read this before you apply. It covers what a GRC does and does not change, and what to know if you are married or in a civil partnership, get benefits, or are under 18.');
        const box = phase.locator(':scope > details.step-intro-details');
        await expect(box).toHaveCount(1);
        await expect(box).not.toHaveAttribute('open', '');
        await expect(box.locator('summary')).toHaveText('More information about: Legal gender recognition');
        await expect(box, 'the full text is still there').toContainText('statutory declaration of consent');
        await expect(phase.locator(':scope > p', { hasText: 'consent' }), 'the long notes no longer sit above the steps').toHaveCount(0);
        await box.locator('summary').click();
        await expect(box.locator('.details-body')).toBeVisible();
      }
      await freshPage(page);
      {
        await openChecklist(page);
        const legend = page.locator('#wrapGRC legend');
        await expect(legend).toContainText('Do you have a UK Gender Recognition Certificate (GRC)');
        await expect(legend, 'a certificate from another country is not what the question means').toContainText('This question is about a UK GRC.');
        await expect(legend).toContainText('Ireland is not on that list, so an Irish Gender Recognition Certificate does not give you the shorter route.');
        await page.locator('#chkGRCYes').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const content = page.locator('#planContent');
        await expect(content).toContainText('Legal gender recognition (UK GRC)');
        await expect(content).toContainText('Medical proof for UK GRC');
        await expect(content).toContainText('Living proof for UK GRC');
        await expect(content).toContainText('Paperwork for your UK GRC application');
        await expect(content, 'GOV.UK does not say recognition elsewhere has no effect here').not.toContainText('for it to be recognised here');
        await expect(content).toContainText('you can apply for a UK GRC through a shorter overseas route, without the medical reports. Ireland is not on that list.');
      }
    });

    test('72. Northern Ireland and Scotland services have their own guidance, and Wales uses the shared England and Wales processes', async ({ page }) => {
      test.setTimeout(48000);
      {
        {
          await openChecklist(page);
          await page.locator('#chkSvcLandReg').check();
          await page.getByRole('button', { name: 'Show my plan' }).click();
          await expect(page.locator('li.plan-item .tmpl-title', { hasText: /^Land title register$/ })).toBeVisible();
          await expect(page.locator('#svc_detail_landreg')).toContainText('HM Land Registry');
          await expect(page.locator('#svc_detail_landreg')).not.toContainText('Registers of Scotland');
          await expect(page.locator('#svc_detail_landreg')).not.toContainText('Land & Property Services');
        }
        await freshPage(page);
        {
          await openChecklist(page);
          await page.locator('input[name="chkRegion"][value="s"]').check();
          await page.locator('#chkSvcLandReg').check();
          await page.getByRole('button', { name: 'Show my plan' }).click();
          await expect(page.locator('#svc_detail_landreg')).toContainText('Registers of Scotland');
          await expect(page.locator('#svc_detail_landreg')).not.toContainText('form (CNG)');
          await expect(page.locator('#svc_detail_landreg')).not.toContainText('Land & Property Services');

          await page.locator('#ubMakeChangesBtn').click();
          await page.locator('input[name="chkRegion"][value="ni"]').check();
          await page.getByRole('button', { name: 'Update my plan' }).click();
          await expect(page.locator('#svc_detail_landreg')).toContainText('Land & Property Services');
          await expect(page.locator('#svc_detail_landreg')).not.toContainText('form (CNG)');
          await expect(page.locator('#svc_detail_landreg')).not.toContainText('Registers of Scotland');
        }
      }
      await freshPage(page);
      {
        {
          await openChecklist(page);
          await page.locator('input[name="chkRegion"][value="ni"]').check();
          await page.locator('#chkSvcCouncil').check();
          await page.locator('#chkSvcElectoral').check();
          await page.getByLabel(/I have a vehicle registered in my name/).check();
          await page.getByRole('button', { name: 'Show my plan' }).click();
          await expect(page.locator('#svc_detail_council')).toContainText('Land & Property Services');
          await expect(page.locator('#svc_detail_electoral')).toContainText('Electoral Office for Northern Ireland');
          await expect(page.locator('#svc_detail_electoral')).not.toContainText('open register');
          await expect(page.locator('#planContent')).toContainText('Update your V5C with the DVLA to show your new name.');
        }
        await freshPage(page);
        {
          await openChecklist(page);
          await page.locator('input[name="chkRegion"][value="w"]').check();
          await page.locator('#chkSvcCouncil').check();
          await page.locator('#chkSvcElectoral').check();
          await page.getByLabel(/I have a vehicle registered in my name/).check();
          await page.getByRole('button', { name: 'Show my plan' }).click();
          await expect(page.locator('#planContent')).toContainText('Update your V5C with the DVLA to show your new name.');
          await expect(page.locator('#planContent')).toContainText('Driving licence');
          await expect(page.locator('#planContent')).not.toContainText('Driving licence (DVA)');
          await expect(page.locator('#svc_detail_council')).not.toContainText('Land & Property Services');
          await expect(page.locator('#svc_detail_electoral')).not.toContainText('Electoral Office for Northern Ireland');
        }
      }
    });

    test('76. HMRC plan item varies by goal; titles tip shows on gender-only plans', async ({ page }) => {
      await openChecklist(page);
      await page.locator('#chkGoalName').uncheck();
      await page.getByRole('button', { name: 'Show my plan' }).click();
      await expect(page.locator('#planContent')).toContainText('Gender marker changes');
      await expect(page.locator('#planContent')).not.toContainText('Name changes:');
      await expect(page.locator('#titlesInfoBox')).toBeAttached();
      await expect(page.locator('#titlesInfoTab')).toHaveText('Your title');
      await page.getByRole('button', { name: 'Edit plan' }).click();
      await page.locator('#chkGoalName').check();
      await page.locator('#chkGoalGender').uncheck();
      await page.locator('#checklistStickyBar button').click();
      await expect(page.locator('#planContent')).toContainText('Name changes:');
      await expect(page.locator('#planContent')).not.toContainText('Gender marker changes');
    });

    test('77. Services details are grouped only when more than one service is selected', async ({ page }) => {
      await openChecklist(page);
      await page.locator('#chkSvcBanks').check();
      await page.locator('#chkSvcCouncil').check();
      await page.locator('#chkSvcPension').check();
      await page.getByRole('button', { name: 'Show my plan' }).click();
      await expect(page.locator('#planContent .svc-group')).toHaveCount(3);
      await page.getByRole('button', { name: 'Edit plan' }).click();
      await page.locator('#chkSvcCouncil').uncheck();
      await page.locator('#chkSvcPension').uncheck();
      await page.locator('#checklistStickyBar button').click();
      await expect(page.locator('#planContent .svc-group')).toHaveCount(0);
      await expect(page.locator('#svc_detail_banks')).toBeAttached();
    });

    test('79. The Irish passport route and the GRC final steps follow where the birth was registered, and declining the Irish route changes nothing else', async ({ page }) => {
      test.setTimeout(60000);
      {
        {
          await openChecklist(page);
          await page.locator('input[name="chkBirthRegion"][value="ni"]').check();
          await page.locator('#chkIrishRoute').check();
          await page.getByRole('button', { name: 'Show my plan' }).click();
          await expect(page.locator('#planContent')).toContainText('Legal gender recognition (Irish passport)');
          await expect(page.locator('#planContent')).not.toContainText('Irish passport and UK GRC');
          await expect(page.locator('#planContent')).toContainText('You have not included a UK Gender Recognition Certificate');
        }
        await freshPage(page);
        {
          await openChecklist(page);
          await page.locator('input[name="chkBirthRegion"][value="ni"]').check();
          await expect(page.locator('#wrapIrishRoute')).toBeVisible();
          await page.getByRole('button', { name: 'Show my plan' }).click();

          await expect(page.locator('#planContent')).not.toContainText('Irish passport (Good Friday Agreement route)');
          await expect(page.locator('.phase[data-phase-key="final_irish"]')).toHaveCount(0);
          await expect(page.locator('#planContent')).not.toContainText('Legal gender recognition (Irish passport)');

          await page.getByRole('button', { name: /Edit plan/ }).click();
          await page.locator('#chkIrishRoute').check();
          await page.getByRole('button', { name: /Update my plan|Show my plan/ }).click();
          await expect(page.locator('#planContent')).toContainText('Irish passport (Good Friday Agreement route)');

          await page.getByRole('button', { name: /Edit plan/ }).click();
          await page.locator('#chkGRCYes').check();
          await page.getByRole('button', { name: /Update my plan|Show my plan/ }).click();
          await expect(page.locator('.phase[data-phase-key="final_irish"]'),
            'it still splits into two phases when a GRC is wanted as well').toHaveCount(1);
          await expect(page.locator('.phase[data-phase-key="final_grc"]')).toHaveCount(1);
        }
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.locator('#chkGRCYes').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const englandHtml = await page.locator('#planContent').innerHTML();
        await page.getByRole('button', { name: 'Edit plan' }).click();
        await page.locator('input[name="chkBirthRegion"][value="w"]').check();
        await page.locator('#checklistStickyBar button').click();
        const walesHtml = await page.locator('#planContent').innerHTML();
        expect(walesHtml).toBe(englandHtml);
        await expect(page.locator('#planContent')).toContainText('Legal gender recognition (UK GRC)');
        await expect(page.locator('#planContent')).not.toContainText('Irish passport');
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.locator('input[name="chkRegion"][value="ni"]').check();
        await page.locator('input[name="chkBirthRegion"][value="ni"]').check();
        await page.locator('#chkGRCYes').check();
        await page.locator('#chkIrishRoute').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();

        const irish = page.locator('.phase[data-phase-key="final_irish"]');
        const grc = page.locator('.phase[data-phase-key="final_grc"]');
        await expect(irish).toHaveCount(1);
        await expect(grc).toHaveCount(1);
        await expect(page.locator('.phase[data-phase-key="final"]')).toHaveCount(0);

        await expect(irish.locator('> .phase-header h3')).toContainText('Legal gender recognition (Irish passport)');
        await expect(grc.locator('> .phase-header h3')).toContainText('Legal gender recognition (UK GRC)');
        await expect(irish.locator('.badge-time')).toContainText('2+ years');
        await expect(grc.locator('.badge-time')).toContainText('2+ years');

        await expect(irish).toContainText('Irish passport (Good Friday Agreement route)');
        await expect(grc).toContainText('UK Gender Recognition Certificate (GRC)');
        await expect(grc).toContainText('Living proof for UK GRC');
        await expect(grc.locator('.step-state-btn[data-svc-parent="trk_grc_med"]')).toHaveCount(2);
        await expect(grc.locator('.step-state-btn[data-svc-parent="trk_grc_life"]')).toHaveCount(8);

        await expect(irish,
          'each route stands on its own, so neither points at the other').not.toContainText('described first below');
        await expect(grc).not.toContainText('described below alongside');
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.locator('input[name="chkBirthRegion"][value="ni"]').check();
        await page.locator('#chkGRCUpdated').check();
        await page.locator('#chkIrishRoute').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const finalPhase = page.locator('.phase[data-phase-key="final"]');
        await expect(finalPhase).toHaveCount(1);
        await expect(page.locator('.phase[data-phase-key="final_irish"]')).toHaveCount(0);
        await expect(finalPhase).toContainText('Irish passport (Good Friday Agreement route)');
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.locator('input[name="chkBirthRegion"][value="ni"]').check();
        await page.locator('#chkBirthCertName').check();
        await expect(page.locator('#chkIrishRoute')).not.toBeChecked();
        await page.getByRole('button', { name: 'Show my plan' }).click();

        await expect(page.locator('#planContent'),
          'bornInNI also selects the GRONI birth-certificate variant and its cost line, which must not be gated on the Irish route question')
          .toContainText('Birth certificate name recording (GRONI)');
        await expect(page.locator('#planContent')).toContainText('GRONI name recording');
        await expect(page.locator('#planContent')).not.toContainText('Irish passport (Good Friday Agreement route)');
      }
    });

    test('87. The usage guide and About describe what the site does, in words that suit phones and screen readers', async ({ page }) => {
      test.setTimeout(50000);
      {
        await openChecklist(page);
        await page.locator('input[name="chkRegion"][value="ni"]').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const marker = page.locator('#planContent .community-note:visible').first();
        await expect(marker).toBeVisible();
        await expect(marker).toHaveAttribute('title', /Community advice/);
        await expect(marker).toHaveAttribute('aria-label', /Community advice/);
        await page.locator('#helpBtn').click();
        await expect(page.locator('#dlgUsage')).toContainText('Community advice');
        await expect(page.locator('#dlgUsage .community-note')).toBeVisible();
      }
      await freshPage(page);
      {
        await page.locator('#cbUsageBtn').click();
        const guide = page.locator('#dlgUsage');

        await expect(guide,
          'every toolbar button that can appear has a legend entry').toContainText('Change order');
        await expect(guide).toContainText('Reset progress');
        await expect(guide).toContainText('Copy link');
        await expect(guide).toContainText('Plan menu');
        await expect(guide, 'Focus mode was removed').not.toContainText('Focus mode');

        await expect(guide,
          'reordering exists on every plan, so the guide has to mention how to undo it').toContainText('Back to suggested order');
        await expect(guide.locator('text=/up ▲ and down ▼/'), 'the arrows are hidden from screen readers, so the words up and down carry the meaning').toHaveCount(1);

        await expect(guide,
          'Esc has needed two presses since the quick-exit change').toContainText('press twice within a second');
        await expect(guide).not.toContainText('Quick exit: leaves the page immediately');

        await page.locator('#dlgUsage').getByRole('button', { name: 'Close' }).click();
        await page.locator('#settingsBtn').click();
        const dl = page.locator('#dlgSettings #offlineDownloadBtn');
        await expect(dl).toHaveAttribute('download', 'bemyself.html');
        await expect(dl).toHaveAttribute('href', '/');
        expect(await page.evaluate(() => location.protocol),
          'a saved copy is opened from the filesystem, where that link goes nowhere').toBe('file:');
        await expect(dl).toBeHidden();
        await expect(page.locator('#dlgSettings').getByRole('heading', { name: 'Use it offline' }), 'the whole section goes, not only the button').toBeHidden();
        await page.locator('#dlgSettings').getByRole('button', { name: 'Close' }).click();
        await page.getByRole('button', { name: 'What is this?' }).click();
        const about = page.locator('#dlgAbout');

        const readme = fs.readFileSync(path.resolve('..', 'README.md'), 'utf8');
        const inReadme = [...readme.matchAll(/^### (.+)$/gm)].map(m => m[1].trim());
        const inDialog = await about.evaluate(el => [...el.querySelectorAll('h3')].map(h => h.textContent.trim()));
        const shared = inDialog.filter(q => inReadme.includes(q));
        expect(shared.length,
          'the README carries the same questions; the two drifted apart once before').toBeGreaterThan(5);
        expect(inReadme.filter(q => shared.includes(q))).toEqual(shared);
      }
      await freshPage(page);
      {
        await page.locator('#dlgUsage').evaluate(d => d.showModal());
        const hiddenText = await page.locator('#dlgUsage .legend-toolbar').evaluateAll(els =>
          els.flatMap(el => Array.from(el.querySelectorAll('strong')).filter(s => s.closest('[aria-hidden="true"]')).map(s => s.textContent)));
        expect(hiddenText).toEqual([]);
        await expect(page.locator('#dlgUsage').getByText('This link contains sensitive information')).toBeVisible();
        await expect(page.locator('#dlgUsage')).toContainText('pressing Esc twice within a second');
      }
      await freshPage(page);
      {
        await page.locator('#dlgUsage').evaluate(d => d.showModal());
        const guide = page.locator('#dlgUsage');
        await expect(guide).toContainText('You can tap or click the symbol to read this reminder.');
        await expect(guide, 'phones cannot hover').not.toContainText('Hover over the symbol');
        await expect(guide, 'the marker opens on a tap, so the guide no longer mentions hovering').not.toContainText('hover over the symbol');
      }
      await freshPage(page);
      {
        await page.locator('#cbUsageBtn').click();
        await expect(page.locator('#dlgUsage')).toContainText('It does not delete your saved plan');
        await expect(page.locator('#dlgUsage')).toContainText('use a private window');
        await page.locator('#dlgUsage').getByRole('button', { name: 'Close' }).click();
        await page.getByRole('button', { name: 'What is this?' }).click();
        await expect(page.locator('#dlgAbout')).toContainText('This does not delete your saved plan');
      }
    });

    test('88. The health record and new GP items carry the other-services note, and Wales has its own NHS gender marker text', async ({ page }) => {
      test.setTimeout(34000);
      {
        {
          await openChecklist(page);
          await page.getByRole('button', { name: 'Show my plan' }).click();
          await expectRecordNote(page, '#ssb_trk_nhs', 'a new NHS number');
          await switchRegion(page, 'w');
          await expectRecordNote(page, '#ssb_trk_nhs', 'a new NHS number');
          await switchRegion(page, 's');
          await expectRecordNote(page, '#ssb_trk_nhs', 'a new CHI number');
          await switchRegion(page, 'ni');
          await expectRecordNote(page, '#ssb_trk_nhs', 'a new Health and Care Number');
        }
        await freshPage(page);
        {
          await openChecklist(page);
          await page.locator('#chkNewGP').check();
          await page.getByRole('button', { name: 'Show my plan' }).click();
          await expectRecordNote(page, '#ssb_trk_newgp', 'a new NHS number');
          await switchRegion(page, 'w');
          await expectRecordNote(page, '#ssb_trk_newgp', 'a new NHS number');
          await switchRegion(page, 's');
          await expectRecordNote(page, '#ssb_trk_newgp', 'a new CHI number');
          await switchRegion(page, 'ni');
          await expectRecordNote(page, '#ssb_trk_newgp', 'a new Health and Care Number');
        }
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.locator('#chkRegionWales').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const nhs = page.locator('li[data-item-id="trk_nhs"]');
        await expect(nhs).toContainText('NHS Wales Shared Services Partnership');
        await expect(nhs, 'the under-18 direction applies to NHS England').not.toContainText('Secretary of State');
        await expect(nhs, 'PCSE does not handle registration in Wales').not.toContainText('third NHS number');

        await page.locator('#ubMakeChangesBtn').click();
        await page.locator('#chkGoalGender').uncheck();
        await page.locator('#checklistStickyBar button').click();
        await expect(nhs).toContainText('Your NHS number stays the same for a name-only change');
        await expect(nhs).not.toContainText('NHS Wales Shared Services Partnership');

        await page.locator('#ubMakeChangesBtn').click();
        await page.locator('#chkGoalGender').check();
        await page.locator('#chkRegionEW').check();
        await page.locator('#checklistStickyBar button').click();
        await expect(nhs).toContainText('third NHS number');
        await expect(nhs).not.toContainText('NHS Wales Shared Services Partnership');
      }
    });

    test('89. The gender service waiting list notes: England only and once, using the referral service\'s own name, and a separate Wales note', async ({ page }) => {
      test.setTimeout(36000);
      {
        const referralDate = 'Your place on the list is set by your original referral date.';
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('#planContent')).toContainText('Gender National Referral Support Service (GNRSS)');
        expect(await page.locator('#planContent').getByText(referralDate).count()).toBe(1);
        await switchRegion(page, 'w');
        await expect(page.locator('#planContent')).not.toContainText('Gender National Referral Support Service (GNRSS)');
        await switchRegion(page, 's');
        await expect(page.locator('#planContent')).not.toContainText('Gender National Referral Support Service (GNRSS)');
        await switchRegion(page, 'ni');
        await expect(page.locator('#planContent')).not.toContainText('Gender National Referral Support Service (GNRSS)');
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const plan = page.locator('#planContent');
        await expect(plan).toContainText('held by the Gender National Referral Support Service (GNRSS)');
        await expect(plan.locator('a[href*="genderreferralservice.nhs.uk"]'), 'the link sits in a collapsed step, so match it by address').toContainText('Gender National Referral Support Service (GNRSS)');
        await expect(plan, 'the old, unofficial name should be gone').not.toContainText('National Adult Gender Referral');
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.locator('input[name="chkRegion"][value="w"]').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('#planContent')).toContainText('Welsh Gender Service');
        await expect(page.locator('#planContent')).not.toContainText('Gender National Referral Support Service (GNRSS)');
        await switchRegion(page, 'e');
        await expect(page.locator('#planContent')).not.toContainText('Welsh Gender Service');
        await switchRegion(page, 's');
        await expect(page.locator('#planContent')).not.toContainText('Welsh Gender Service');
        await switchRegion(page, 'ni');
        await expect(page.locator('#planContent')).not.toContainText('Welsh Gender Service');
      }
    });

    test('90. The driving licence step lists what the DVLA accepts and asks for an extra document only when needed, without a deadlock', async ({ page }) => {
      test.setTimeout(30000);
      {
        await openChecklist(page);
        await page.locator('#chkSvcBanks').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const plan = page.locator('#planContent');
        await expect(plan).not.toContainText('driving licence updated first');
        await expect(plan).toContainText('Evidence needed');
        await expect(plan).toContainText('issued after your deed poll or statutory declaration');
        await expect(plan).toContainText('mobile, broadband, or streaming bill');
        await expect(plan).toContainText('a recent bill or letter that already shows your new name is often accepted instead');
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.locator('#chkGoalName').uncheck();
        await expect(page.locator('#chkGoalGender')).toBeChecked();
        await page.locator('#chkDrivingLicenceNeeds').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const plan = page.locator('#planContent');
        await expect(plan).toContainText('The DVLA accepts a deed poll, a statutory declaration, or a GRC as evidence for a gender marker change');
        await expect(plan).toContainText('A medical letter is not needed');
        await expect(plan, 'GOV.UK asks for the extra document whenever a deed poll or statutory declaration is used, even for a gender-only change').toContainText('If you use a deed poll or statutory declaration');
        await expect(plan).toContainText('UK passport number');
        await expect(plan).not.toContainText('one other document that already shows your new name');
      }
      await freshPage(page);
      {
        for (const data of [{ goal: 'both', dl: 'needs_update', pass: 'needs_update' }, { goal: 'name', dl: 'needs_update' }, { goal: 'name', pass: 'needs_update' }, { goal: 'name', ro: true, pass: 'needs_update' }, { goal: 'both', grc: 'updated', dl: 'needs_update', pass: 'needs_update' }]) {
          await openLinkedPlan(page, data);
          await expect(page.locator('li.plan-item[data-item-id="trk_firstdoc"]'), `${JSON.stringify(data)}: no step of its own`).toHaveCount(0);
          await expect(page.locator('#planContent'), `${JSON.stringify(data)}: and no separate guidance about it`).not.toContainText('A document in your new name');
          await freshPage(page);
        }
        await openLinkedPlan(page, { goal: 'both', dl: 'needs_update', pass: 'needs_update' });
        const dvla = page.locator('li.plan-item[data-item-id="trk_dvla"]');
        await expect(dvla, 'the driving licence step lists every document the DVLA accepts').toContainText('A tax record, such as a letter from HMRC');
        await expect(dvla).toContainText('Your current driving licence cannot be used as this document');
        await expect(dvla, 'the community tip on the quickest document stays in the driving licence step').toContainText('It is often quicker to get a mobile, broadband, or streaming bill changed to your new name first');
        await expect(dvla.locator('a[href^="https://www.gov.uk/id-for-driving-licence"]')).toHaveCount(1);
        await expect(dvla.locator('.item-badge', { hasText: 'Approximate cost' })).toHaveCount(1);
      }
    });

    test('107. The time and costs box and the title tip open, close and stay dismissed until a fresh plan', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const box = page.locator('#titlesInfoBox');
        await expect(box).toBeAttached();
        await box.locator('.ptab-btn').click();
        await box.getByRole('button', { name: 'Dismiss tip about titles' }).click();
        await expect(box).toHaveCount(0);
        expect(await page.evaluate(() => localStorage.getItem('titlesInfoDismissed'))).toBe('1');
        await page.getByRole('button', { name: 'Edit plan' }).click();
        await page.locator('#checklistStickyBar button').click();
        await expect(page.locator('#titlesInfoBox')).toHaveCount(0);
        await page.locator('#ubRestartBtn').click();
        await page.getByRole('button', { name: /Confirm/ }).click();
        await page.locator('#dlgDisclaimer').getByRole('button', { name: 'Close' }).click();
        await page.locator('.start-checklist-link').click();
        await page.locator('#checklistAgeConfirm').check();
        await page.locator('#checklistDisclaimerConfirm').check();
        await answerOldDefaults(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('#titlesInfoBox')).toBeAttached();
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const box = page.locator('#planSummaryBox');
        const tab = box.locator('.ptab-btn');
        const panel = page.locator('#planSummaryBody');
        await expect(box).toBeAttached();
        await expect(tab, 'the tab starts closed, so the plan itself comes first').toHaveAttribute('aria-expanded', 'false');
        await expect(panel).toBeHidden();
        await tab.click();
        await expect(tab).toHaveAttribute('aria-expanded', 'true');
        await expect(panel).toBeVisible();
        await tab.click();
        await expect(tab).toHaveAttribute('aria-expanded', 'false');
        await expect(panel).toBeHidden();
        await box.getByRole('button', { name: 'Dismiss estimated time and costs' }).click();
        await expect(box).toHaveCount(0);
        expect(await page.evaluate(() => localStorage.getItem('planSummaryDismissed'))).toBe('1');
        await page.getByRole('button', { name: 'Edit plan' }).click();
        await page.locator('#checklistStickyBar button').click();
        await expect(page.locator('#planSummaryBox')).toHaveCount(0);
      }
    });

    test('127. The UK passport step asks for the right evidence for the goal, with or without a GRC', async ({ page }) => {
      test.setTimeout(40000);
      {
        {
          await openChecklist(page);
          await page.getByRole('button', { name: 'Show my plan' }).click();
          const plan = page.locator('#planContent');
          await expect(plan).toContainText('a written letter asking for the change of gender');
          await page.getByText('More information about: UK passport').click();
          await expect(plan).toContainText('a letter from you asking for the change of gender');
          await expect(plan.locator('a', { hasText: 'Change of name because of a change of gender' })).toBeVisible();
        }
        await freshPage(page);
        {
          await openChecklist(page);
          await page.locator('#chkGoalGender').uncheck();
          await page.getByRole('button', { name: 'Show my plan' }).click();
          await page.getByText('More information about: UK passport').click();
          const step = page.locator('#planContent');
          await expect(step, 'HMPO asks for evidence of each change, so one recent deed poll may not be enough').toContainText('you must give evidence for each change of name');
          await expect(step, 'a missing link in the chain is covered by a statutory declaration').toContainText('a statutory declaration that covers all the names you have used');
          await expect(step, 'the rule is HMPO\'s own, not every organisation\'s').toContainText('Other organisations may ask for different evidence');
        }
      }
      await freshPage(page);
      {
        const pass = page.locator('li.plan-item[data-item-id="trk_ukpass"]');
        await openLinkedPlan(page, { goal: 'both', grc: 'updated', pass: 'needs_update' });
        await expect(pass).toContainText('You already have a GRC. HMPO needs your GRC, or a birth certificate issued in your new gender with a letter explaining the change.');
        await expect(pass, 'HMPO asks for name evidence when the application is not in the name on the GRC').toContainText('If you apply in a name that is not the one on your GRC, it also asks for evidence of your change of name.');
        await expect(pass).toContainText('If you have an interim GRC, it also needs your full birth certificate if this is your first passport.');
        await expect(pass).toContainText('If you apply in a different name:');
        await expect(pass, 'the medical letter is not needed with a GRC').not.toContainText('medical professional registered with');
        await expect(pass, 'a GRC holder is 18 or over').not.toContainText('If you are 16 or 17');
        await expect(pass, 'nothing points at evidence that is no longer listed').not.toContainText('the evidence above');
        await expect(pass).toContainText('Non-binary marker');
        await expect(pass).toContainText('Travel note');

        await openLinkedPlan(page, { goal: 'both', grc: false, pass: 'needs_update' });
        await expect(pass).toContainText('a letter from a medical professional confirming the change is likely to be permanent');
        await expect(pass).toContainText('If you are 16 or 17');

        await openLinkedPlan(page, { goal: 'name', grc: 'updated', pass: 'needs_update' });
        await expect(pass).toContainText('HMPO will need your deed poll or statutory declaration and evidence that you are using your new name');

        await openLinkedPlan(page, { goal: 'gender', grc: 'updated', pass: 'needs_update' });
        await expect(pass, 'someone changing only their gender marker sees the GRC version too').toContainText('You already have a GRC. HMPO needs your GRC');
        await expect(pass.locator('.tmpl-desc'), 'the summary does not frame a gender marker change as a change of name').not.toContainText('change of name, and');
      }
      await freshPage(page);
      {
        const pass = page.locator('li.plan-item[data-item-id="trk_ukpass"]');
        await openLinkedPlan(page, { goal: 'name', grc: 'updated', pass: 'needs_update' });
        await expect(pass, 'a name-only plan uses the name version of the passport step').toContainText('evidence that you are using your new name');

        await freshPage(page);
        await openBlankChecklist(page);
        await page.locator('#chkGoalGender').check();
        for (const id of ['#chkRegionEW', '#chkBirthRegionEW', '#chkDrivingLicenceNone', '#chkPassportNeeds', '#chkVisaNone', '#chkEmployedNo', '#chkGRCUpdated']) await page.locator(id).check();
        await page.locator('#chkGoalGender').uncheck();
        await page.locator('#chkGoalName').check();
        await page.locator('#chkDeedPoll').check();
        await page.locator('#chkPassportNeeds').check();
        await expect(page.locator('#chkGRCUpdated'), 'the GRC answer stays saved while its question is hidden').toBeChecked();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(pass).toContainText('evidence that you are using your new name');
      }
    });

    test('139. A gender-only plan asks about a name-change document and starts with a gender-change document in every region', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openChecklist(page);
        await page.locator('#chkGoalName').uncheck();
        await expect(page.locator('#wrapDeedPoll')).toBeVisible();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const text = await page.locator('#planContent').innerText();
        if (/deed poll|statutory declaration/i.test(text)) {
          await expect(page.locator('#planContent [data-item-id="trk_deedpoll"]')).toHaveCount(1);
        }
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.locator('#chkGoalName').uncheck();
        await page.locator('#chkEmployedNeeds').check();
        let first = true;
        for (const region of ['#chkRegionEW', '#chkRegionWales', '#chkRegionScot', '#chkRegionNI', '#chkRegionOut']) {
          if (!first) await page.locator('#ubMakeChangesBtn').click();
          await page.locator(region).check();
          if (first) await page.getByRole('button', { name: 'Show my plan' }).click();
          else await page.locator('#checklistStickyBar button').click();
          first = false;
          await expect(page.getByRole('heading', { name: 'Step 1: Your gender-change document' }), region).toBeVisible();
          const firstStep = page.locator('li[data-item-id="trk_deedpoll"]');
          await expect(firstStep.locator('.tmpl-title'), region).toHaveText('Statutory declaration');
          await expect(firstStep, 'the deed poll text records a name change, which is not what this person is doing').toContainText('formal statement confirming your change of gender');
          await expect(firstStep).not.toContainText('records your name change');
          const hr = page.locator('li[data-item-id="trk_hr"]');
          await expect(hr, region).toContainText('once you tell them you have changed gender');
          await expect(hr).not.toContainText('deed poll');
        }
      }
    });

    test('192. Name and both plans keep the name-change document and work wording', async ({ page }) => {
      await openChecklist(page);
      await page.locator('#chkEmployedNeeds').check();
      await page.getByRole('button', { name: 'Show my plan' }).click();
      await expect(page.getByRole('heading', { name: 'Step 1: Your name-change document' })).toBeVisible();
      await expect(page.locator('li[data-item-id="trk_deedpoll"] .tmpl-title')).toHaveText('Unenrolled deed poll');
      await expect(page.locator('li[data-item-id="trk_hr"]')).toContainText('once they have seen your deed poll or statutory declaration');
      await page.locator('#ubMakeChangesBtn').click();
      await page.locator('#chkGoalGender').uncheck();
      await page.locator('#checklistStickyBar button').click();
      await expect(page.getByRole('heading', { name: 'Step 1: Your name-change document' })).toBeVisible();
      await expect(page.locator('li[data-item-id="trk_hr"]')).toContainText('once they have seen your deed poll or statutory declaration');
    });

    test('229. An Irish citizen is asked in both views and gets the Irish passport step instead of other passports, without the Good Friday Agreement route', async ({ page }) => {
      test.setTimeout(30000);
      {
        await openChecklist(page);
        await expect(page.locator('#chkVisaIrish'), 'Irish citizens need no visa, so this answer is never locked').toBeEnabled();
        await page.locator('#chkVisaIrish').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('[data-track-id="trk_iepass"]')).toHaveCount(1);
        for (const id of ['trk_ukpass', 'trk_evisa', 'trk_homepass']) {
          await expect(page.locator(`[data-track-id="${id}"]`), `${id} is for UK passports or visas`).toHaveCount(0);
        }
        await expect(page.locator('#planContent')).toContainText('The Passport Service handles Irish passports.');
        await expect(page.locator('#planSummaryBox')).toContainText('Irish passport:');
        await expect(page.locator('#planSummaryBox'), 'an Irish passport in a new name needs two years of proof that the name is used')
          .toContainText('at least two years');
      }
      await freshPage(page);
      {
        await openWizard(page);
        await page.evaluate(() => {
          Object.assign(wizardState, { region:'e', birthRegion:'e', goal:'both', goalParts:['name','gender'], deedpoll:'yes', nhs:'yes', newGP:'no', hmrc:'yes', driving:'none', passport:'needs_update', employment:'no', dbs:'no', dwp:'no', services:[], svcNone:'yes', vehicle:'no', student:'no', grc:'no', birthCertName:'no', birthCert:'no' });
          step = questions.findIndex(q => q.id === 'visa');
          renderWizard(false);
        });
        const irish = page.locator('input[name="ans"][value="irish"]');
        await expect(irish).toBeEnabled();
        await irish.check();
        for (let i = 0; i < 20 && !(await page.locator('#planView').isVisible()); i++) {
          await page.getByRole('button', { name: /Continue →|Show my plan →/ }).click();
        }
        await expect(page.locator('#planView')).toBeVisible();
        await expect(page.locator('[data-track-id="trk_iepass"]')).toHaveCount(1);
        await expect(page.locator('[data-track-id="trk_ukpass"]')).toHaveCount(0);
      }
      await freshPage(page);
      {
        await openBlankChecklist(page);
        await page.locator('#chkGoalGender').check();
        for (const id of ['#chkRegionNI', '#chkBirthRegionNI', '#chkDrivingLicenceNone', '#chkPassportNeeds', '#chkEmployedNo', '#chkGRCNo']) {
          await page.locator(id).check();
        }
        await expect(page.locator('#wrapIrishRoute')).toBeVisible();
        await page.locator('#chkIrishRoute').check();
        await page.locator('#chkVisaIrish').check();
        await expect(page.locator('#wrapIrishRoute'), 'the Irish citizen answer already gives the Irish passport step').toBeHidden();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('[data-track-id="trk_iepass"]')).toHaveCount(1);
        await expect(page.locator('[data-track-id="trk_irish_passport"]')).toHaveCount(0);
      }
    });

    test('234. The screening notes follow each nation\'s own guidance', async ({ page }) => {
      test.setTimeout(20000);
      {
        const optIn = 'NHS England guidance says your GP practice can opt you in to cervical screening invitations.';
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('#planContent')).toContainText(optIn);
        for (const region of ['w', 's', 'ni']) {
          await switchRegion(page, region);
          await expect(page.locator('#planContent'), `${region}: the guidance is NHS England's, so it must not appear elsewhere`).not.toContainText(optIn);
        }
      }
      await freshPage(page);
      {
        const notes = await page.evaluate(() => ({
          record: window.PLAN_ITEMS.nhs.regions.scot.variants.gender.detail,
          newGP: window.PLAN_ITEMS.newgp.regions.scot.detail,
        }));
        for (const [where, text] of Object.entries(notes)) {
          expect(text, `${where}: a CHI change after 14 June 2015 still brings automatic invitations, so the date matters`).toContain('after 14 June 2015, you should still be invited automatically for the screening your body needs');
          expect(text, `${where}: people who moved from England or Wales may not be picked up`).toContain('moved to Scotland from elsewhere, including England and Wales');
          expect(text, `${where}: NHS Inform names who to contact for each programme`).toContain('contact your GP practice for cervical screening, or your local screening service for breast or AAA screening');
          expect(text).not.toContain('Changing your CHI gender marker may affect which invitations you receive');
        }
      }
    });

    test('235. The work step shows the security clearance and payroll notes that fit the goal', async ({ page }) => {
      const nameVetting = 'says you must tell it about a change of name';
      const genderVetting = 'it does not ask for a GRC';
      const payroll = 'If payroll asks for a certificate:';
      const plan = page.locator('#planContent');
      const update = async (name, gender) => {
        await page.locator('#ubMakeChangesBtn').click();
        await page.locator('#chkGoalName').setChecked(name);
        await page.locator('#chkGoalGender').setChecked(gender);
        await page.getByRole('button', { name: 'Update my plan' }).click();
      };
      await openChecklist(page);
      await page.locator('#chkEmployedNeeds').check();
      await page.getByRole('button', { name: 'Show my plan' }).click();
      await expect(plan).toContainText(nameVetting);
      await expect(plan).toContainText(payroll);
      await expect(plan).toContainText('UKSV change of personal circumstances');
      await update(true, false);
      await expect(plan).toContainText(nameVetting);
      await expect(plan, 'the certificate note is about a gender change, so a name-only plan leaves it out').not.toContainText(payroll);
      await update(false, true);
      await expect(plan).toContainText(genderVetting);
      await expect(plan).toContainText(payroll);
      await expect(plan, 'UKSV only needs to hear about a name change').not.toContainText(nameVetting);
    });

    test('236. The change of name letters for UK nationals abroad only show for people living outside the UK', async ({ page }) => {
      const letters = 'publish standard letters for some countries that explain it';
      await openChecklist(page);
      await page.getByRole('button', { name: 'Show my plan' }).click();
      await expect(page.locator('#planContent')).not.toContainText(letters);
      await switchRegion(page, 'out');
      await expect(page.locator('#planContent')).toContainText(letters);
      await expect(page.locator('#planContent a[href="https://www.gov.uk/guidance/change-of-name-name-discrepancy-and-naming-children-letters"]')).toContainText('Change of name letters for UK nationals abroad');
    });

    test('242. The deed poll steps do not promise that every organisation accepts an unenrolled deed poll', async ({ page }) => {
      const steps = await page.evaluate(() => Object.fromEntries(['default', 'scot', 'ni'].map(r => {
        const leaf = window.PLAN_ITEMS.deedpoll.regions[r];
        return [r, leaf.summary + leaf.detail];
      })));
      for (const [region, text] of Object.entries(steps)) {
        expect(text, `${region}: GOV.UK says some organisations may only accept an enrolled deed poll`).toContain('may only accept an enrolled deed poll');
        expect(text, `${region}: no official source says an unenrolled deed poll is accepted everywhere`).not.toMatch(/equally valid|just as valid|widely accepted by organisations across the UK|accepted for name changes by most organisations/);
      }
      expect(steps.scot, 'what is more common in Scotland is reported experience, so it carries the community advice marker')
        .toMatch(/community-note[^]*People report that a statutory declaration has traditionally been more common in Scotland/);
    });

    test('257. Services to update comes before the driving licence, since their bills can be the document it asks for', async ({ page }) => {
      await openLinkedPlan(page, { goal: 'name', dl: 'needs_update', srv: 'utilities,banks' });
      const order = await page.locator('li.plan-item').evaluateAll(els => els.map(el => el.dataset.itemId));
      expect(order.indexOf('trk_services_all')).toBeGreaterThan(-1);
      expect(order.indexOf('trk_services_all')).toBeLessThan(order.indexOf('trk_dvla'));
      expect(order, 'a document in your new name is in the Documents tab, not a step').not.toContain('trk_firstdoc');
    });

    test('302. Student finance guidance names England/Wales/NI bodies by default, and switches to SAAS for Scotland', async ({ page }) => {
      await openChecklist(page);
      await page.locator('#chkStudent').check();
      await page.getByRole('button', { name: 'Show my plan' }).click();
      const planContent = page.locator('#planContent');
      await expect(planContent).toContainText('Student Finance England');
      await expect(planContent).toContainText('Student Finance Wales');
      await expect(planContent).toContainText('Student Finance NI');
      await expect(planContent).not.toContainText('SAAS');

      await page.locator('#ubMakeChangesBtn').click();
      await page.locator('input[name="chkRegion"][value="s"]').check();
      await page.getByRole('button', { name: 'Update my plan' }).click();
      await expect(planContent).toContainText('SAAS');
      await expect(planContent).toContainText('confidential mailbox');
      await expect(planContent).not.toContainText('Student Finance England');
      await expect(planContent).not.toContainText('Student Finance Wales');
      await expect(planContent).not.toContainText('Student Finance NI');
    });

  });

  test.describe('Plan reordering', () => {
    test('113. The first and last phase, and the first and last item of any phase, have no further up or down to go', async ({ page }) => {
      test.setTimeout(36000);
      {
        await openMultiPhasePlan(page);
        const firstPhase = page.locator('.phase[data-phase-key="deedpoll"]');
        const lastPhase = page.locator('.phase[data-phase-key="documents"]');
        await expect(firstPhase.locator('.phase-move-group .tmpl-move-up')).toBeDisabled();
        await expect(lastPhase.locator('.phase-move-group .tmpl-move-down')).toBeDisabled();
        const firstItem = firstPhase.locator('li.plan-item').first();
        await expect(firstItem.locator('.item-move-group .tmpl-move-up')).toBeDisabled();
        const lastItemOfLastPhase = lastPhase.locator('li.plan-item').last();
        await expect(lastItemOfLastPhase.locator('.item-move-group .tmpl-move-down')).toBeDisabled();
      }
      await freshPage(page);
      {
        await openMultiPhasePlan(page);
        await enableReorder(page);
        const docsPhase = page.locator('.phase[data-phase-key="documents"]');
        await expect(docsPhase.locator('li.plan-item'), 'the driving licence and the UK passport').toHaveCount(2);
        const civicFirstItem = docsPhase.locator('li.plan-item').first();
        await expect(civicFirstItem).toHaveAttribute('data-item-id', 'trk_dvla');
        await expect(civicFirstItem.locator('.item-move-group')).toBeVisible();
        await expect(civicFirstItem.locator('.item-move-group .tmpl-move-up')).toBeDisabled();
        await expect(civicFirstItem.locator('.item-move-group .tmpl-move-up')).toHaveAttribute('aria-label', /already first/);
        const workPhase = page.locator('.phase[data-phase-key="work"]');
        await workPhase.locator('li.plan-item').first().locator('.item-move-group .tmpl-move-up').evaluate(btn => btn.disabled = false);
        await workPhase.locator('li.plan-item').first().locator('.item-move-group .tmpl-move-up').click();
        const healthPhase = page.locator('.phase[data-phase-key="health"]');
        await expect(healthPhase.locator('li.plan-item')).toHaveCount(1);
        await expect(workPhase.locator('li.plan-item')).toHaveCount(2);
        await expect(workPhase.locator('li.plan-item').first()).toHaveAttribute('data-item-id', 'trk_hr');
      }
      await freshPage(page);
      {
        await openMultiPhasePlan(page);
        await enableReorder(page);
        const workPhase = page.locator('.phase[data-phase-key="work"]');
        const civicPhase = page.locator('.phase[data-phase-key="civic"]');
        const workLastItem = workPhase.locator('li.plan-item').last();
        await expect(workLastItem.locator('.item-move-group .tmpl-move-down')).toBeDisabled();
        await expect(workLastItem.locator('.item-move-group .tmpl-move-down')).toHaveAttribute('aria-label', /already last/);
        await workLastItem.locator('.item-move-group .tmpl-move-down').evaluate(btn => btn.disabled = false);
        await workLastItem.locator('.item-move-group .tmpl-move-down').click();
        await expect(civicPhase.locator('li.plan-item').first()).not.toHaveAttribute('data-item-id', 'trk_dbs');
        await expect(workPhase.locator('li.plan-item')).toHaveCount(2);
        await expect(workPhase.locator('li.plan-item').last()).toHaveAttribute('data-item-id', 'trk_dbs');
      }
    });

    test('117. Moving a group of steps up, with its button or by dragging, reorders the groups and renumbers the Step headers', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openMultiPhasePlan(page);
        await enableReorder(page);
        const civicPhase = page.locator('.phase[data-phase-key="civic"]');
        await expect(civicPhase.locator('> .phase-header h3')).toContainText('Step 4:');
        await civicPhase.locator('.phase-move-group .tmpl-move-up').click();
        const phases = page.locator('#planContent > .phase[data-phase-key]');
        await expect(phases.nth(2)).toHaveAttribute('data-phase-key', 'civic');
        await expect(phases.nth(3)).toHaveAttribute('data-phase-key', 'work');
        await expect(civicPhase.locator('> .phase-header h3')).toContainText('Step 3:');
        await expect(page.locator('.phase[data-phase-key="work"] > .phase-header h3')).toContainText('Step 4:');
      }
      await freshPage(page);
      {
        await openMultiPhasePlan(page);
        await enableReorder(page);
        const workPhase = page.locator('.phase[data-phase-key="work"]');
        const civicPhase = page.locator('.phase[data-phase-key="civic"]');
        await workPhase.scrollIntoViewIfNeeded();
        await civicPhase.locator('.phase-move-group .item-drag-handle').scrollIntoViewIfNeeded();
        const handleBox = await civicPhase.locator('.phase-move-group .item-drag-handle').boundingBox();
        const workBox = await workPhase.boundingBox();
        await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
        await page.mouse.down();
        await page.mouse.move(workBox.x + workBox.width / 2, workBox.y + workBox.height / 4, { steps: 5 });
        await page.mouse.up();
        const phases = page.locator('#planContent > .phase[data-phase-key]');
        await expect(phases.nth(2)).toHaveAttribute('data-phase-key', 'civic');
        await expect(phases.nth(3)).toHaveAttribute('data-phase-key', 'work');
      }
    });

    test('118. A custom order is kept after a reload and in a shared link, and is announced as reset if answers change the plan', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openMultiPhasePlan(page);
        await enableReorder(page);
        const workPhase = page.locator('.phase[data-phase-key="work"]');
        await workPhase.locator('li.plan-item').first().locator('.item-move-group .tmpl-move-down').click();
        await expect(workPhase.locator('li.plan-item').first()).toHaveAttribute('data-item-id', 'trk_dbs');
        await reloadUntil(page, () => page.locator('#welcomeBackView').isVisible());
        await page.getByRole('button', { name: 'Continue my plan' }).click();
        await expect(page.locator('.phase[data-phase-key="work"] li.plan-item').first()).toHaveAttribute('data-item-id', 'trk_dbs');
        await page.locator('#ubMakeChangesBtn').click();
        await page.locator('#chkDBS').uncheck();
        await page.locator('#checklistStickyBar button').click();
        await expect(page.locator('#liveRegion')).toContainText('Your custom order was reset');
        await expect(page.locator('.phase[data-phase-key="work"] li.plan-item')).toHaveCount(1);
        await expect(page.locator('.phase[data-phase-key="work"] li.plan-item').first()).toHaveAttribute('data-item-id', 'trk_hr');
      }
      await freshPage(page);
      {
        const urlStr = await page.evaluate((fp) => {
          const ps = {
            pv: window.PLAN_VERSION, goal: 'both', reg: 'e', emp: 'needs_update', dbs: true,
            ord: { ph: ['deedpoll', 'work', 'health', 'civic', 'documents'], it: { work: ['dbs', 'hr'] } },
          };
          const url = new URL(fp);
          url.hash = 'p=' + encodeURIComponent(btoa(JSON.stringify(ps)));
          return url.toString();
        }, filePath);
        await page.evaluate(() => localStorage.clear());
        await gotoFresh(page, urlStr);
        await checkAgeGateShared(page);
        await expect(page.locator('#planView')).toBeVisible();
        const phases = page.locator('#planContent > .phase[data-phase-key]');
        await expect(phases.nth(1)).toHaveAttribute('data-phase-key', 'work');
        await expect(phases.nth(2)).toHaveAttribute('data-phase-key', 'health');
        const workItems = page.locator('.phase[data-phase-key="work"] li.plan-item');
        await expect(workItems.first()).toHaveAttribute('data-item-id', 'trk_dbs');
        await expect(workItems.last()).toHaveAttribute('data-item-id', 'trk_hr');
        expect(await page.evaluate(() => JSON.parse(localStorage.getItem('planOrder')).fingerprint)).toBeTruthy();
      }
    });

    test('119. A move button is keyboard-operable', async ({ page }) => {
      await openMultiPhasePlan(page);
      await enableReorder(page);
      const workPhase = page.locator('.phase[data-phase-key="work"]');
      const items = workPhase.locator('li.plan-item');
      await expect(items.nth(0)).toHaveAttribute('data-item-id', 'trk_hr');
      await expect(items.nth(1)).toHaveAttribute('data-item-id', 'trk_dbs');
      const downBtn = items.nth(0).locator('.item-move-group .tmpl-move-down');
      await downBtn.focus();
      await page.keyboard.press('Enter');
      await expect(items.nth(0)).toHaveAttribute('data-item-id', 'trk_dbs');
      await expect(items.nth(1)).toHaveAttribute('data-item-id', 'trk_hr');
      await expect(page.locator(':focus')).toBeVisible();
    });

    test('120. A single-item phase\'s only item has its move/drag controls hidden, since it can\'t leave its phase', async ({ page }) => {
      await openMultiPhasePlan(page);
      await enableReorder(page);
      const deedpollPhase = page.locator('.phase[data-phase-key="deedpoll"]');
      await expect(deedpollPhase.locator('li.plan-item')).toHaveCount(1);
      const onlyItem = deedpollPhase.locator('li.plan-item').first();
      await expect(onlyItem.locator('.item-move-group')).toBeHidden();
      await expect(deedpollPhase.locator('> .phase-header .phase-move-group')).toBeVisible();
      await onlyItem.locator('.item-move-group').evaluate(g => g.classList.remove('hidden'));
      await onlyItem.locator('.item-move-group .tmpl-move-down').evaluate(btn => btn.disabled = false);
      await onlyItem.locator('.item-move-group .tmpl-move-down').click();
      await expect(deedpollPhase).toBeVisible();
      await expect(deedpollPhase.locator('li.plan-item')).toHaveCount(1);
      await expect(onlyItem).toHaveAttribute('data-item-id', 'trk_deedpoll');
    });

    test('121. Back to suggested order lives inside Change order, appears once something has moved, and puts the plan back', async ({ page }) => {
      test.setTimeout(24000);
      {
        await openMultiPhasePlan(page);
        await enableReorder(page);
        const resetBtn = page.locator('#resetOrderBtn');
        await expect(resetBtn).toBeHidden();
        const workPhase = page.locator('.phase[data-phase-key="work"]');
        await workPhase.locator('li.plan-item').first().locator('.item-move-group .tmpl-move-down').click();
        await expect(workPhase.locator('li.plan-item').first()).toHaveAttribute('data-item-id', 'trk_dbs');
        await expect(resetBtn).toBeVisible();
        await resetBtn.click();
        await expect(resetBtn).toHaveText(/Confirm/);
        await resetBtn.click();
        await expect(page.locator('.phase[data-phase-key="work"] li.plan-item').first()).toHaveAttribute('data-item-id', 'trk_hr');
        await expect(resetBtn).toBeHidden();
        expect(await page.evaluate(() => localStorage.getItem('planOrder'))).toBeNull();
      }
      await freshPage(page);
      {
        await openMultiPhasePlan(page);
        const bar = page.locator('#reorderBar');
        await expect(bar).toBeHidden();
        await expect(page.locator('#cbPlanActions #resetOrderBtn'), 'the reset is no longer a toolbar button').toHaveCount(0);
        await enableReorder(page);
        await expect(bar).toBeVisible();
        await expect(bar).toContainText('Change order is on');
        const reset = page.locator('#resetOrderBtn');
        await expect(reset, 'nothing has moved yet').toBeHidden();
        const work = page.locator('.phase[data-phase-key="work"]');
        await work.locator('li.plan-item').first().locator('.item-move-group .tmpl-move-down').click();
        await expect(reset).toBeVisible();
        await reset.click();
        await expect(reset).toContainText('Confirm?');
        await reset.click();
        await expect(page.locator('.phase[data-phase-key="work"] li.plan-item').first()).toHaveAttribute('data-item-id', 'trk_hr');
        await expect(reset).toBeHidden();
        await expect(bar, 'Change order stays on after going back to the suggested order').toBeVisible();
        await bar.getByRole('button', { name: 'Done' }).click();
        await expect(bar).toBeHidden();
        await expect(page.locator('#reorderToggleBtn')).toHaveAttribute('aria-pressed', 'false');
      }
    });

    test('123. Dragging a step\'s handle reorders it within its group, never into another group, and a small wiggle does nothing', async ({ page }) => {
      test.setTimeout(30000);
      {
        await openMultiPhasePlan(page);
        await enableReorder(page);
        const workPhase = page.locator('.phase[data-phase-key="work"]');
        const items = workPhase.locator('li.plan-item');
        await expect(items.nth(0)).toHaveAttribute('data-item-id', 'trk_hr');
        await expect(items.nth(1)).toHaveAttribute('data-item-id', 'trk_dbs');
        await items.nth(1).scrollIntoViewIfNeeded();
        const handleBox = await items.nth(0).locator('.item-drag-handle').boundingBox();
        const dbsBox = await items.nth(1).boundingBox();
        await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
        await page.mouse.down();
        await page.mouse.move(dbsBox.x + dbsBox.width / 2, dbsBox.y + dbsBox.height - 5, { steps: 5 });
        await page.mouse.up();
        await expect(items.nth(0)).toHaveAttribute('data-item-id', 'trk_dbs');
        await expect(items.nth(1)).toHaveAttribute('data-item-id', 'trk_hr');
        expect(await page.evaluate(() => localStorage.getItem('planOrder'))).not.toBeNull();
      }
      await freshPage(page);
      {
        await openMultiPhasePlan(page);
        await enableReorder(page);
        const workPhase = page.locator('.phase[data-phase-key="work"]');
        const civicPhase = page.locator('.phase[data-phase-key="civic"]');
        const workItems = workPhase.locator('li.plan-item');
        await expect(workItems).toHaveCount(2);
        const lastItem = workItems.last();
        await lastItem.scrollIntoViewIfNeeded();
        const handleBox = await lastItem.locator('.item-drag-handle').boundingBox();
        const civicBox = await civicPhase.boundingBox();
        await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
        await page.mouse.down();
        await page.mouse.move(civicBox.x + civicBox.width / 2, civicBox.y + civicBox.height / 2, { steps: 5 });
        await page.mouse.up();
        await expect(workPhase.locator('li.plan-item')).toHaveCount(2);
        await expect(workPhase.locator('li.plan-item').last()).toHaveAttribute('data-item-id', 'trk_dbs');
        await expect(civicPhase.locator('li.plan-item[data-item-id="trk_dbs"]')).toHaveCount(0);
      }
      await freshPage(page);
      {
        await openMultiPhasePlan(page);
        await enableReorder(page);
        const workPhase = page.locator('.phase[data-phase-key="work"]');
        const items = workPhase.locator('li.plan-item');
        await items.nth(0).scrollIntoViewIfNeeded();
        const handleBox = await items.nth(0).locator('.item-drag-handle').boundingBox();
        await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
        await page.mouse.down();
        await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2 + 1);
        await page.mouse.up();
        await expect(items.nth(0)).toHaveAttribute('data-item-id', 'trk_hr');
        await expect(items.nth(1)).toHaveAttribute('data-item-id', 'trk_dbs');
        expect(await page.evaluate(() => localStorage.getItem('planOrder'))).toBeNull();
      }
    });

  });

  test.describe('Folding, Plan menu and motion', () => {
    test('24. Change order toggles from the toolbar, shows its move controls only while on, keeps list roles, and Focus mode is gone', async ({ page }) => {
      test.setTimeout(44000);
      {
        {
          await openChecklist(page);
          await page.getByRole('button', { name: 'Show my plan' }).click();
          await expect(page.locator('#controlBar')).toBeVisible();
          await expect(page.locator('#focusToggleBtn'), 'Focus mode was removed once finished steps started folding').toHaveCount(0);
          const order = page.locator('#reorderToggleBtn');
          await expect(order).toHaveAttribute('aria-pressed', 'false');
          await order.click();
          await expect(order).toHaveAttribute('aria-pressed', 'true');
          await expect(order).toHaveClass(/\bis-on\b/);
          await order.click();
          await expect(order).toHaveAttribute('aria-pressed', 'false');
        }
        await freshPage(page);
        {
          const url = await getShareUrl(page, { goal: 'both', reg: 'e', emp: 'needs_update', dbs: true, fm: 1, prg: { hr: 2 } });
          await page.evaluate(() => localStorage.clear());
          await gotoFresh(page, url);
          await checkAgeGateShared(page);
          await openSharedPlanIfAsked(page);
          await expect(page.locator('#planView')).toBeVisible();
          await expect(page.locator('#focusToggleBtn')).toHaveCount(0);
          const hr = page.locator('li.plan-item[data-item-id="trk_hr"]');
          await expect(hr, 'the finished step is folded, not hidden').toBeVisible();
          await expect(hr).toHaveClass(/is-folded/);
          await page.evaluate(() => {
            window._shareUrl = null;
            navigator.clipboard.writeText = async (text) => { window._shareUrl = text.split('\n').pop(); };
          });
          await openPlanMenuIfCollapsed(page);
          await page.getByRole('button', { name: 'Copy link to this plan' }).click();
          await page.waitForFunction(() => window._shareUrl !== null);
          expect(sharedPlanData(await page.evaluate(() => window._shareUrl)).fm, 'new links no longer carry the Focus mode setting').toBeUndefined();
        }
      }
      await freshPage(page);
      {
        await openMultiPhasePlan(page);
        const workUl = page.locator('.phase[data-phase-key="work"] > ul');
        await expect(workUl).toHaveAttribute('role', 'list');
        await expect(workUl.locator('> li.plan-item').first()).toHaveAttribute('role', 'listitem');
      }
      await freshPage(page);
      {
        await openMultiPhasePlan(page);
        const toggle = page.locator('#reorderToggleBtn');
        await expect(toggle).toHaveAttribute('aria-pressed', 'false');
        await expect(page.locator('#planContent .item-move-btn:visible, #planContent .item-drag-handle:visible')).toHaveCount(0);
        const tabbable = await page.locator('#planContent .item-move-btn').evaluateAll(els => els.filter(el => el.offsetParent).length);
        expect(tabbable, 'hidden arrows cannot be reached with Tab').toBe(0);
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('#liveRegion')).toContainText('Change order on');
        await expect(page.locator('.phase[data-phase-key="work"] .phase-move-group')).toBeVisible();
        await expect(page.locator('.phase[data-phase-key="work"] li.plan-item').first().locator('.item-move-group')).toBeVisible();
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-pressed', 'false');
        await expect(page.locator('#liveRegion')).toContainText('Change order off');
        await expect(page.locator('.phase[data-phase-key="work"] .phase-move-group')).toBeHidden();
      }
    });

    test('260. The header streamers move, pause, play and stop out of view, and the title stays readable over them', async ({ page }) => {
      test.setTimeout(30000);
      {
        {
          const btn = page.locator('#heroMotionBtn');
          const frame = () => page.locator('#heroCanvas').evaluate(c => c.toDataURL());
          await expect(page.locator('#heroCanvas'), 'the streamers are decoration only').toHaveAttribute('aria-hidden', 'true');
          await expect(btn).toBeVisible();
          await expect(btn).toHaveAttribute('aria-label', 'Pause the header animation');
          const first = await frame();
          await page.waitForTimeout(400);
          expect(await frame(), 'the streamers should be moving').not.toBe(first);
          await btn.click();
          await expect(btn).toHaveAttribute('aria-label', 'Play the header animation');
          const paused = await frame();
          await page.waitForTimeout(400);
          expect(await frame(), 'WCAG 2.2.2 needs a way to stop motion that lasts more than five seconds').toBe(paused);
          await btn.click();
          await expect(btn).toHaveAttribute('aria-label', 'Pause the header animation');
          await page.waitForTimeout(400);
          expect(await frame(), 'Play should start the streamers again').not.toBe(paused);
        }
        await freshPage(page);
        {
          const frame = () => page.locator('#heroCanvas').evaluate(c => c.toDataURL());
          await openMultiPhasePlan(page);
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
          await expect.poll(() => page.evaluate(() => document.querySelector('.hero').getBoundingClientRect().bottom < 0)).toBe(true);
          await page.waitForTimeout(300);
          const hidden = await frame();
          await page.waitForTimeout(400);
          expect(await frame(), 'drawing an unseen header only costs battery').toBe(hidden);
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.waitForTimeout(500);
          expect(await frame(), 'the streamers carry on once the header is back in view').not.toBe(hidden);
        }
      }
      await freshPage(page);
      {
        for (const theme of ['light', 'dark']) {
          await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme);
          for (let i = 0; i < 4; i++) {
            await page.waitForTimeout(150);
            const worst = await page.evaluate(() => {
              const canvas = document.getElementById('heroCanvas');
              const ctx = canvas.getContext('2d');
              const cr = canvas.getBoundingClientRect();
              const scale = canvas.width / cr.width;
              const lin = v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; };
              const lum = c => .2126 * lin(c[0]) + .7152 * lin(c[1]) + .0722 * lin(c[2]);
              const parse = str => {
                const n = (str.match(/[\d.]+/g) || []).map(Number);
                const rgb = str.startsWith('color(') ? n.slice(0, 3).map(v => v * 255) : n.slice(0, 3);
                return { rgb, a: n.length > 3 ? n[3] : 1 };
              };
              const out = {};
              for (const [key, sel] of [['title', '.hero-title'], ['tagline', '.hero .hero-tagline']]) {
                const el = document.querySelector(sel);
                const style = getComputedStyle(el);
                const panel = parse(style.backgroundColor);
                const text = lum(parse(style.color).rgb);
                const r = el.getBoundingClientRect();
                const x0 = Math.max(0, Math.floor((r.left - cr.left) * scale)), y0 = Math.max(0, Math.floor((r.top - cr.top) * scale));
                const x1 = Math.min(canvas.width, Math.ceil((r.right - cr.left) * scale)), y1 = Math.min(canvas.height, Math.ceil((r.bottom - cr.top) * scale));
                const d = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
                let min = Infinity;
                for (let k = 0; k < d.length; k += 4 * 7) {
                  const mixed = [0, 1, 2].map(j => panel.a * panel.rgb[j] + (1 - panel.a) * d[k + j]);
                  const l = lum(mixed);
                  min = Math.min(min, (Math.max(l, text) + .05) / (Math.min(l, text) + .05));
                }
                out[key] = min;
              }
              return out;
            });
            expect(worst.title, `${theme} mode: large text needs 3:1 over every streamer colour`).toBeGreaterThanOrEqual(3);
            expect(worst.tagline, `${theme} mode: normal text needs 4.5:1 over every streamer colour`).toBeGreaterThanOrEqual(4.5);
          }
        }
      }
    });

    test('261. With reduced motion the header streamers are still and have no pause button, and printing leaves them out', async ({ page }) => {
      test.setTimeout(20000);
      {
        const frame = () => page.locator('#heroCanvas').evaluate(c => c.toDataURL());
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.reload();
        await expect(page.locator('#heroMotionBtn'), 'there is nothing to pause when nothing moves').toBeHidden();
        const colours = await page.locator('#heroCanvas').evaluate(c => {
          const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
          const seen = new Set();
          for (let i = 0; i < d.length; i += 4 * 97) seen.add(`${d[i]},${d[i + 1]},${d[i + 2]}`);
          return seen.size;
        });
        expect(colours, 'reduced motion still gets a picture, just a still one').toBeGreaterThan(3);
        const still = await frame();
        await page.waitForTimeout(400);
        expect(await frame(), 'nothing may move under prefers-reduced-motion').toBe(still);
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await expect(page.locator('#heroMotionBtn'), 'turning reduced motion off brings the streamers back').toBeVisible();
        await page.waitForTimeout(400);
        expect(await frame()).not.toBe(still);
      }
      await freshPage(page);
      {
        await page.emulateMedia({ media: 'print' });
        await expect(page.locator('#heroCanvas')).toBeHidden();
        await expect(page.locator('#heroMotionBtn')).toBeHidden();
        for (const sel of ['.hero-title', '.hero .hero-tagline']) {
          const bg = await page.locator(sel).evaluate(el => getComputedStyle(el).backgroundColor);
          expect(bg, `${sel} should print on plain paper`).toBe('rgba(0, 0, 0, 0)');
        }
        await page.emulateMedia({ media: 'screen' });
      }
    });

    test('265. Finishing the plan sends the header streamers across the page for 12 seconds, then they return', async ({ page }) => {
      test.setTimeout(30000);
      await openMultiPhasePlan(page);
      await pauseClock(page);
      const btns = page.locator('.step-state-btn[data-track-id]:not([data-svc-parent])');
      const count = await btns.count();
      for (let i = 0; i < count; i++) {
        await btns.nth(i).click();
        await btns.nth(i).click();
      }
      await expect(page.locator('#allDoneBanner')).toBeVisible();
      await page.clock.runFor(1500);
      const party = page.locator('#celebrationCanvas');
      await expect(party, 'the celebration replaces the old confetti').toHaveCount(1);
      await expect(page.locator('#confettiCanvas')).toHaveCount(0);
      await expect(party).toHaveAttribute('aria-hidden', 'true');
      expect(await party.evaluate(el => getComputedStyle(el).pointerEvents), 'the celebration must never block the page').toBe('none');
      await expect(page.locator('#heroCanvas'), 'the streamers leave the header while they are out').toHaveClass(/escaped/);
      await page.clock.runFor(1500);
      const frame = () => party.evaluate(c => c.toDataURL());
      const first = await frame();
      await page.clock.runFor(300);
      expect(await frame(), 'the streamers should be flying').not.toBe(first);
      await page.clock.runFor(4000);
      await expect(party, 'still celebrating well past the old five second mark').toHaveCount(1);
      await page.clock.runFor(3800);
      await expect(party, 'still celebrating just before 12 seconds').toHaveCount(1);
      const painted = await party.evaluate(c => {
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 3; i < d.length; i += 4 * 37) if (d[i] > 0) n++;
        return n;
      });
      expect(painted, 'the streamers stay inside the window until the celebration ends').toBeGreaterThan(200);
      await page.clock.runFor(3000);
      await expect(party, 'the celebration ends by itself after 12 seconds').toHaveCount(0);
      await expect(page.locator('#heroCanvas'), 'the streamers come back to the header').not.toHaveClass(/escaped/);
    });

    test('266. A tap or a key press ends the celebration early, as WCAG 2.2.2 needs, but scrolling does not', async ({ page }) => {
      test.setTimeout(30000);
      {
        await openMultiPhasePlan(page);
        await pauseClock(page);
        const btns = page.locator('.step-state-btn[data-track-id]:not([data-svc-parent])');
        const count = await btns.count();
        for (let i = 0; i < count; i++) {
          await btns.nth(i).click();
          await btns.nth(i).click();
        }
        const party = page.locator('#celebrationCanvas');
        await page.clock.runFor(1500);
        await expect(party).toHaveCount(1);
        await page.clock.runFor(500);
        await page.keyboard.press('Shift');
        await page.clock.runFor(1000);
        await expect(party, 'a key press stops it within a second').toHaveCount(0);
        await expect(page.locator('#heroCanvas')).not.toHaveClass(/escaped/);
        await btns.first().click();
        await btns.first().click();
        await expect(page.locator('#allDoneBanner')).toHaveCount(0);
        await btns.first().click();
        await btns.first().click();
        await expect(page.locator('#allDoneBanner')).toBeVisible();
        await page.clock.runFor(1500);
        await expect(party, 'finishing again celebrates again').toHaveCount(1);
        await page.clock.runFor(500);
        await page.mouse.click(5, 300);
        await page.clock.runFor(1000);
        await expect(party, 'a tap stops it within a second').toHaveCount(0);
        await page.clock.resume();
      }
      await freshPage(page);
      {
        await openMultiPhasePlan(page);
        await pauseClock(page);
        const btns = page.locator('.step-state-btn[data-track-id]:not([data-svc-parent])');
        const count = await btns.count();
        for (let i = 0; i < count; i++) {
          await btns.nth(i).click();
          await btns.nth(i).click();
        }
        const party = page.locator('#celebrationCanvas');
        await page.clock.runFor(1500);
        await expect(party).toHaveCount(1);
        await page.clock.runFor(400);
        await page.mouse.move(200, 300);
        await page.mouse.wheel(0, -400);
        await page.keyboard.press('ArrowUp');
        await page.keyboard.press('PageDown');
        await page.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' })));
        await page.clock.runFor(900);
        await expect(party, 'a mouse wheel, scroll keys, or the start of a finger scroll leave it running').toHaveCount(1);
        await page.mouse.click(5, 300);
        await page.clock.runFor(1000);
        await expect(party, 'a tap stops it').toHaveCount(0);
      }
    });

    test('267. With reduced motion, finishing the plan shows the banner and no celebration', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openMultiPhasePlan(page);
      const btns = page.locator('.step-state-btn[data-track-id]:not([data-svc-parent])');
      const count = await btns.count();
      for (let i = 0; i < count; i++) {
        await btns.nth(i).click();
        await btns.nth(i).click();
      }
      await expect(page.locator('#allDoneBanner')).toBeVisible();
      await page.waitForTimeout(300);
      await expect(page.locator('#celebrationCanvas'), 'nothing may fly across the page under prefers-reduced-motion').toHaveCount(0);
      await expect(page.locator('#heroCanvas')).not.toHaveClass(/escaped/);
    });

    test('268. The celebration waits until the plan has stayed finished for 1.5 seconds', async ({ page }) => {
      await openMultiPhasePlan(page);
      const btns = page.locator('.step-state-btn[data-track-id]:not([data-svc-parent])');
      const count = await btns.count();
      for (let i = 0; i < count - 1; i++) {
        await btns.nth(i).click();
        await btns.nth(i).click();
      }
      await expect(page.locator('#planContent li.plan-item.is-folded'), 'every finished step has folded, so the last box has stopped moving before the timing starts').toHaveCount(count - 1);
      await page.waitForTimeout(400);
      await pauseClock(page);
      const lastBtn = btns.nth(count - 1);
      const party = page.locator('#celebrationCanvas');
      await lastBtn.click();
      await lastBtn.click();
      await expect(page.locator('#allDoneBanner'), 'the banner itself does not wait').toBeVisible();
      await page.clock.runFor(600);
      await lastBtn.click();
      await page.clock.runFor(1100);
      await expect(party, 'changing the status again restarts the wait, so clicking through the states never sets it off').toHaveCount(0);
      await lastBtn.click();
      await expect(page.locator('#allDoneBanner')).toHaveCount(0);
      await page.clock.runFor(2000);
      await expect(party, 'going back to Not started cancels the wait').toHaveCount(0);
      await lastBtn.click();
      await lastBtn.click();
      await page.clock.runFor(1000);
      await expect(party, 'still waiting one second after the last change').toHaveCount(0);
      await page.clock.runFor(500);
      await expect(party, 'the celebration starts once the plan has stayed finished').toHaveCount(1);
    });

    test('269. The streamers leave from the header when it is in view, and from behind the toolbar when it is not', async ({ page }) => {
      await openMultiPhasePlan(page);
      const btns = page.locator('.step-state-btn[data-track-id]:not([data-svc-parent])');
      const count = await btns.count();
      for (let i = 0; i < count - 1; i++) {
        await btns.nth(i).click();
        await btns.nth(i).click();
      }
      const party = page.locator('#celebrationCanvas');
      await pauseClock(page);
      const finishLast = () => btns.nth(count - 1).evaluate(b => { b.click(); b.click(); });
      const unfinishLast = () => btns.nth(count - 1).evaluate(b => { b.click(); b.click(); });
      await page.evaluate(() => window.scrollTo(0, 0));
      await finishLast();
      await page.clock.runFor(1500);
      await expect(party).toHaveCount(1);
      await expect(party, 'with the header on screen they must break out of the header itself').toHaveAttribute('data-from', 'header');
      const layers = await page.evaluate(() => ({
        party: Number(getComputedStyle(document.getElementById('celebrationCanvas')).zIndex),
        toolbar: Number(getComputedStyle(document.getElementById('controlBar')).zIndex),
      }));
      expect(layers.party, 'the streamers fly over the toolbar, not behind it').toBeGreaterThan(layers.toolbar);
      expect(await party.evaluate(el => getComputedStyle(el).pointerEvents), 'clicks still reach the toolbar, including quick exit').toBe('none');
      await page.clock.runFor(300);
      await page.keyboard.press('Shift');
      await page.clock.runFor(1000);
      await expect(party).toHaveCount(0);
      await unfinishLast();
      await expect(page.locator('#allDoneBanner')).toHaveCount(0);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect.poll(() => page.evaluate(() => document.querySelector('.hero').getBoundingClientRect().bottom < 0)).toBe(true);
      await finishLast();
      await page.clock.runFor(1500);
      await expect(party).toHaveCount(1);
      await expect(party, 'at the bottom of a long plan the header is out of view, so they come out from behind the toolbar').toHaveAttribute('data-from', 'toolbar');
    });

    test('279. A step header holds only its status, title and controls; difficulty and cost sit at the top of More information', async ({ page }) => {
      await openMultiPhasePlan(page);
      await expect(page.locator('#planContent .item-header .item-badge'), 'no badges in any step header').toHaveCount(0);
      const placement = await page.locator('#planContent li.plan-item').evaluateAll(lis => lis.map(li => {
        const badges = li.querySelector('.tmpl-badges');
        const body = li.querySelector('.details-body');
        if (!badges) return 'missing';
        if (body && !body.classList.contains('hidden') && !li.querySelector('.tmpl-details').classList.contains('hidden')) return body.firstElementChild === badges ? 'top of details' : 'elsewhere';
        return badges.parentElement.classList.contains('item-body') ? 'under summary' : 'elsewhere';
      }));
      expect(placement.length).toBeGreaterThan(3);
      expect(placement.filter(x => x === 'missing' || x === 'elsewhere'), 'every step keeps its badges, either at the top of More information or under the summary').toEqual([]);
      const first = page.locator('#planContent li.plan-item').first();
      await first.locator('summary.tmpl-summary').click();
      await expect(first.locator('.details-body > .tmpl-badges .item-badge').first()).toBeVisible();
    });

    test('281. A finished step folds after a pause, its hidden text cannot be reached, and Show or a sub-item change keeps it open as left', async ({ page }) => {
      test.setTimeout(44000);
      {
        {
          await openMultiPhasePlan(page);
          const item = page.locator('.phase[data-phase-key="work"] li.plan-item').first();
          const status = item.locator('.item-header .step-state-btn');
          const fold = item.locator('.item-fold-btn');
          const body = item.locator('.item-body');
          await expect(fold).toBeHidden();
          await expect(body).toBeVisible();
          await status.click();
          await expect(body, 'in progress stays open').toBeVisible();
          await status.click();
          await expect(body, 'done folds to the title').toBeHidden();
          await expect(item.locator('.tmpl-title')).toBeVisible();
          await expect(fold).toBeVisible();
          await expect(fold).toHaveAttribute('aria-expanded', 'false');
          await fold.click();
          await expect(body).toBeVisible();
          await expect(fold).toHaveAttribute('aria-expanded', 'true');
          await expect(fold).toHaveText('Hide');
          await status.click();
          await expect(status).toHaveAttribute('data-state', '3');
          await page.waitForTimeout(1200);
          await expect(body, 'going from done to not needed keeps an opened step open, as you left it').toBeVisible();
          await fold.click();
          await expect(body).toBeHidden();
          await status.click();
          await expect(body, 'clearing the status unfolds it').toBeVisible();
          await expect(fold).toBeHidden();
        }
        await freshPage(page);
        {
          await openMultiPhasePlan(page);
          const item = page.locator('.phase[data-phase-key="work"] li.plan-item').first();
          const status = item.locator('.item-header .step-state-btn');
          const title = item.locator('.item-header .tmpl-title');
          const body = item.locator('.item-body');
          await title.click();
          await expect(body, 'clicking the title of an open step does nothing').toBeVisible();
          await status.click();
          await status.click();
          expect(await item.evaluate(el => el.classList.contains('is-folded')), 'the tick lands before the step moves').toBe(false);
          await expect(item).toHaveClass(/is-folded/);
          await expect(body).toBeHidden();
          await title.click();
          await expect(body, 'tapping the title of a folded step opens it').toBeVisible();
          await expect(item.locator('.item-fold-btn')).toHaveAttribute('aria-expanded', 'true');
          await title.click();
          await expect(body).toBeHidden();
        }
      }
      await freshPage(page);
      {
        await openMultiPhasePlan(page);
        const item = page.locator('.phase[data-phase-key="work"] li.plan-item').first();
        const status = item.locator('.item-header .step-state-btn');
        await status.click();
        await status.click();
        await expect(item).toHaveClass(/is-folded/);
        await expect.poll(() => item.locator('.item-body summary').evaluate(el => getComputedStyle(el).visibility), { message: 'hidden text is out of the Tab order and the screen reader view' }).toBe('hidden');
        await status.focus();
        await page.keyboard.press('Tab');
        await expect(item.locator('.item-fold-btn'), 'Tab goes from the status box to Show, not into the folded text').toBeFocused();
        await page.keyboard.press('Tab');
        expect(await page.evaluate(() => !!document.activeElement.closest('li.plan-item.is-folded .item-body'))).toBe(false);
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.locator('#chkGoalGender').uncheck();
        await page.locator('#chkSvcBanks').check();
        await page.locator('#chkSvcUtilities').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const step = page.locator('li.plan-item[data-item-id="trk_services_all"]');
        const parent = step.locator('.item-header .step-state-btn');
        const subs = step.locator('.step-state-btn[data-svc-parent]');
        const body = step.locator('.item-body');
        await parent.click();
        await parent.click();
        await expect(step).toHaveClass(/is-folded/);
        await step.locator('.item-header .tmpl-title').click();
        await expect(body).toBeVisible();
        await subs.first().click();
        await expect(subs.first()).toHaveAttribute('data-state', '3');
        await page.waitForTimeout(1200);
        await expect(body, 'the step is still finished, so it stays as you left it').toBeVisible();
        await subs.first().click();
        await expect(parent).toHaveAttribute('data-state', '1');
        await subs.first().click();
        await subs.first().click();
        await expect(parent).toHaveAttribute('data-state', '2');
        expect(await step.evaluate(el => el.classList.contains('is-folded')), 'finishing the last sub-item waits before folding').toBe(false);
        await expect(step).toHaveClass(/is-folded/);
      }
    });

    test('283. Step titles are centred on their status box, the Show button matches it, and the last step keeps its space when folded', async ({ page }) => {
      test.setTimeout(30000);
      {
        await openMultiPhasePlan(page);
        const offsets = () => page.locator('#planContent li.plan-item').evaluateAll(lis => lis.map(li => {
          const box = li.querySelector('.item-header .step-state-btn').getBoundingClientRect();
          const title = li.querySelector('.item-header .tmpl-title').getBoundingClientRect();
          return { title: li.dataset.itemTitle, lines: Math.round(title.height / parseFloat(getComputedStyle(li.querySelector('.tmpl-title')).lineHeight)), gap: Math.abs((box.top + box.height / 2) - (title.top + title.height / 2)) };
        }));
        for (const width of [1000, 360]) {
          await page.setViewportSize({ width, height: 900 });
          const found = await offsets();
          expect(found.length).toBeGreaterThan(3);
          if (width === 360) expect(found.some(f => f.lines > 1), 'at phone width some titles wrap onto two lines').toBe(true);
          for (const f of found) expect(f.gap, `${f.title} at ${width}px`).toBeLessThanOrEqual(2);
        }
      }
      await freshPage(page);
      {
        await openMultiPhasePlan(page);
        const btn = page.locator('.step-state-btn[data-track-id]:not([data-svc-parent])').first();
        await btn.click();
        await btn.click();
        const show = page.locator('.item-fold-btn:not(.hidden)').first();
        await expect(show).toBeVisible();
        await expect(show).toHaveClass(/\bsecondary\b/);
        const look = await page.evaluate(() => {
          const pick = el => { const c = getComputedStyle(el); return { bg: c.backgroundColor, color: c.color, border: c.borderTopColor, radius: c.borderTopLeftRadius, weight: c.fontWeight, size: c.fontSize }; };
          const show = document.querySelector('.item-fold-btn:not(.hidden)');
          const done = document.querySelector('#reorderBar button[data-action="toggleReorderMode"]');
          const state = show.closest('.item-header').querySelector('.step-state-btn');
          return { show: pick(show), done: pick(done), h: show.getBoundingClientRect().height, stateH: state.getBoundingClientRect().height };
        });
        expect(look.show, 'it looks like the other secondary buttons, such as Done in the Change order bar').toEqual(look.done);
        expect(look.h, 'it is as tall as the status box beside it, so it is easy to tap').toBeGreaterThanOrEqual(look.stateH - 0.5);
      }
      await freshPage(page);
      {
        await openMultiPhasePlan(page);
        const gaps = () => page.evaluate(() => Array.from(document.querySelectorAll('section.phase[data-phase-key]')).map(ph => {
          const items = ph.querySelectorAll(':scope > ul > li.plan-item');
          const last = items[items.length - 1];
          return { key: ph.dataset.phaseKey, below: Math.round(ph.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom), above: Math.round(ph.getBoundingClientRect().top - ph.querySelector('.phase-header').getBoundingClientRect().top) };
        }));
        for (const g of await gaps()) expect(g.below, `${g.key}: the space under the last step is about the box's own padding, not that plus a step's bottom margin`).toBeLessThanOrEqual(26);
        const btns = page.locator('.step-state-btn[data-track-id]:not([data-svc-parent])');
        const first = btns.first();
        const key = await first.evaluate(b => b.closest('section.phase').dataset.phaseKey);
        const before = (await gaps()).find(g => g.key === key).below;
        await first.click();
        await first.click();
        await expect(first.locator('xpath=ancestor::li[contains(@class,"plan-item")][1]')).toHaveClass(/is-folded/);
        await page.waitForTimeout(900);
        const after = (await gaps()).find(g => g.key === key).below;
        expect(Math.abs(after - before), 'folding the last step does not change the space below it').toBeLessThanOrEqual(1);
      }
    });

    test('285. The Plan menu works with the keyboard, closes when done, and shows which modes are on', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await openMultiPhasePlan(page);
      const menuBtn = page.locator('#planMenuBtn');
      await menuBtn.focus();
      await page.keyboard.press('Enter');
      await expect(menuBtn).toHaveAttribute('aria-expanded', 'true');
      await expect(page.locator('#ubRestartBtn'), 'opening from the keyboard moves focus into the menu').toBeFocused();
      await expect(page.getByRole('group', { name: 'Plan actions' }), 'the menu is a named group, since a name on a plain div is ignored by screen readers').toBeVisible();
      await page.keyboard.press('ArrowDown');
      await expect(page.locator('#ubMakeChangesBtn')).toBeFocused();
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('ArrowUp');
      await expect(page.locator('#cbPlanActions [data-action="print"]'), 'arrow keys wrap round').toBeFocused();
      await page.keyboard.press('Home');
      await expect(page.locator('#ubRestartBtn'), 'Home goes to the first button in the menu').toBeFocused();
      await expect(page.locator('#ubRestartBtn')).toHaveAttribute('tabindex', '0');
      await page.keyboard.press('End');
      await expect(page.locator('#cbPlanActions [data-action="print"]'), 'End goes to the last button in the menu').toBeFocused();
      await expect(page.locator('#ubRestartBtn'), 'only the focused button is in the Tab order').toHaveAttribute('tabindex', '-1');
      await expect(page.locator('#ubRestartBtn')).toContainText('New plan');
      await page.keyboard.press('Escape');
      await expect(menuBtn).toHaveAttribute('aria-expanded', 'false');
      await expect(menuBtn, 'Escape returns focus to the menu button').toBeFocused();
      await expect(page.locator('#planView'), 'one Escape only closes the menu').toBeVisible();
      await page.waitForTimeout(1100);
      const switchState = (id) => page.locator(id).evaluate(el => {
        const track = getComputedStyle(el, '::before');
        return { track: track.backgroundColor, width: parseFloat(track.width), knobRight: parseFloat(getComputedStyle(el, '::after').right) };
      });
      await menuBtn.click();
      const off = await switchState('#reorderToggleBtn');
      await page.locator('#reorderToggleBtn').click();
      await expect(menuBtn, 'choosing an item closes the menu').toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator('#reorderToggleBtn')).toHaveAttribute('aria-pressed', 'true');
      await menuBtn.click();
      const onColours = [];
      for (const theme of ['light', 'dark']) {
        await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme);
        await expect.poll(async () => (await switchState('#reorderToggleBtn')).track, { message: `${theme}: the switch finishes its colour change` }).toBe('rgb(26, 115, 232)');
        const on = await switchState('#reorderToggleBtn');
        expect(on.width, `${theme}: a toggled item shows a switch`).toBeGreaterThan(20);
        expect(off.track, `${theme}: an off switch is not blue`).not.toBe(on.track);
        expect(on.knobRight, `${theme}: the knob moves across when on`).toBeLessThan(off.knobRight);
        onColours.push(on.track);
      }
      expect(onColours[0], 'an on switch is the same blue in both themes').toBe(onColours[1]);
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
      const colours = await page.locator('#reorderToggleBtn .ub-label').evaluate(el => ({ text: getComputedStyle(el).color, menu: getComputedStyle(document.getElementById('cbPlanActions')).backgroundColor, shown: el.getBoundingClientRect().width > 0 }));
      expect(colours.shown, 'the Change order label is shown in the menu').toBe(true);
      expect(colours.text, 'an on mode keeps readable text in the menu, not white on white').not.toBe(colours.menu);
      const labels = await page.locator('#cbPlanActions .ub-icon-btn:visible .ub-label').evaluateAll(els => els.map(el => ({ left: Math.round(el.getBoundingClientRect().left), clipped: getComputedStyle(el).overflow !== 'visible' && el.scrollHeight > el.clientHeight })));
      expect(labels.length).toBeGreaterThan(5);
      expect(new Set(labels.map(l => l.left)).size, 'every menu label starts at the same point, whatever the width of its icon').toBe(1);
      expect(labels.filter(l => l.clipped), 'letters such as g keep their tails').toEqual([]);
      await page.locator('.phase-header h3').first().click();
      await expect(menuBtn, 'clicking elsewhere closes the menu').toHaveAttribute('aria-expanded', 'false');
    });

    test('286. Reset progress and New plan ask for confirmation inside the Plan menu, which stays open until you confirm', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await openMultiPhasePlan(page);
      const menuBtn = page.locator('#planMenuBtn');
      const first = page.locator('#planContent li.plan-item .item-header .step-state-btn').first();
      await first.click();
      await expect(first).toHaveAttribute('data-state', '1');
      await menuBtn.click();
      const reset = page.locator('#resetProgressBtn');
      await reset.click();
      await expect(menuBtn, 'the first press only asks for confirmation, so the menu stays open').toHaveAttribute('aria-expanded', 'true');
      await expect(reset).toBeVisible();
      await expect(reset).toContainText('Confirm?');
      await expect(first, 'nothing is reset yet').toHaveAttribute('data-state', '1');
      await reset.click();
      await expect(first).toHaveAttribute('data-state', '0');
      await expect(menuBtn, 'confirming closes the menu').toHaveAttribute('aria-expanded', 'false');
      await menuBtn.click();
      await expect(reset).toContainText('Reset progress');
      await pauseClock(page);
      await page.locator('#ubRestartBtn').click();
      await expect(page.locator('#ubRestartBtn')).toContainText('Confirm?');
      await expect(menuBtn).toHaveAttribute('aria-expanded', 'true');
      await page.clock.runFor(4300);
      await expect(page.locator('#ubRestartBtn'), 'an unconfirmed New plan goes back to normal after the countdown').toContainText('New plan');
      await expect(page.locator('#planView')).toBeVisible();
    });

    test('288. Boxes in the plan slide open and closed, and with reduce motion steps fold and boxes open at once', async ({ page }) => {
      test.setTimeout(20000);
      {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await openMultiPhasePlan(page);
        const item = page.locator('.phase[data-phase-key="work"] li.plan-item').first();
        const status = item.locator('.item-header .step-state-btn');
        await status.click();
        await status.click();
        expect(await item.evaluate(el => el.classList.contains('is-folded')), 'no pause with reduce motion').toBe(true);
        const duration = await item.locator('.item-body').evaluate(el => getComputedStyle(el).transitionDuration);
        expect(duration.split(',').every(d => parseFloat(d) === 0), 'no slide with reduce motion').toBe(true);
        const details = page.locator('#planContent li.plan-item details.tmpl-details:not(.hidden)').nth(1);
        await details.locator('summary').click();
        expect(await details.evaluate(el => el.open && el.getAnimations().length === 0), 'boxes open straight away').toBe(true);
      }
      await freshPage(page);
      {
        await openMultiPhasePlan(page);
        await page.setViewportSize({ width: 390, height: 844 });
        const tab = page.locator('#planSummaryTab');
        const box = page.locator('#planSummaryBody');
        await expect(box).toBeHidden();
        await tab.click();
        await expect(box).toBeVisible();
        expect(await box.evaluate(el => el.getAnimations().length), 'opening slides rather than jumping').toBeGreaterThan(0);
        await expect.poll(() => box.evaluate(el => el.getAnimations().length)).toBe(0);
        await tab.click();
        expect(await box.evaluate(el => el.hidden), 'it stays shown while it slides closed').toBe(false);
        await expect(box).toBeHidden();
        await page.locator('#titlesInfoTab').click();
        await expect(page.locator('#titlesInfoBody')).toBeVisible();
        await tab.click();
        await expect(page.locator('#titlesInfoBody'), 'opening one tab closes the other, so only one is open at a time').toBeHidden();
        await expect(tab).toHaveAttribute('aria-expanded', 'true');
        await page.setViewportSize({ width: 1280, height: 800 });
        await expect(page.locator('#planTabs'), 'on a wide screen the boxes are tabs in a row').not.toHaveClass(/stacked/);
        await page.locator('#titlesInfoTab').click();
        expect(await page.locator('#titlesInfoBody').evaluate(el => el.getAnimations().length), 'switching tabs swaps the content at once').toBe(0);
        await expect(box).toBeHidden();
        await page.locator('#titlesInfoTab').click();
        await expect(page.locator('#titlesInfoBody')).toBeHidden();
        const more = page.locator('#planContent li.plan-item details.tmpl-details:not(.hidden)').first();
        await more.locator('summary').click();
        await expect(more).toHaveAttribute('open', '');
        await expect(more.locator('.details-body')).toBeVisible();
      }
    });

    test('294. The progress bar and all-done border move on their own layers, in the streamers\' direction, without widening the page', async ({ page }) => {
      test.setTimeout(40000);
      {
        await openMultiPhasePlan(page);
        const read = () => page.evaluate(() => ({
          dir: typeof heroMotion !== 'undefined' && heroMotion && heroMotion.draw ? heroMotion.draw.dir : null,
          rtl: document.documentElement.classList.contains('streamers-rtl'),
          bar: getComputedStyle(document.getElementById('controlBarProgressFill'), '::before').animationDirection,
        }));
        const now = await read();
        if (now.dir !== null) expect(now.rtl, 'the page follows the direction the streamers were given').toBe(now.dir < 0);
        const keyframes = await page.evaluate(() => {
          const out = {};
          for (const sheet of document.styleSheets) for (const rule of sheet.cssRules) if (rule.type === CSSRule.KEYFRAMES_RULE) out[rule.name] = [rule.cssRules[0].style.backgroundPosition || rule.cssRules[0].style.transform, rule.cssRules[rule.cssRules.length - 1].style.backgroundPosition || rule.cssRules[rule.cssRules.length - 1].style.transform];
          return out;
        });
        expect(keyframes['rainbow-flow'], 'the bar runs left to right by default').toEqual(['translateX(-50%)', 'none']);
        expect(keyframes['rainbow-border-spin']).toEqual(['translateX(-75%)', 'none']);
        await page.evaluate(() => document.documentElement.classList.remove('streamers-rtl'));
        expect((await read()).bar).toBe('normal');
        await page.evaluate(() => document.documentElement.classList.add('streamers-rtl'));
        expect((await read()).bar, 'right to left streamers reverse the bar').toBe('reverse');
      }
      await freshPage(page);
      {
        await openMultiPhasePlan(page);
        const read = () => page.evaluate(() => {
          const fill = document.getElementById('controlBarProgressFill');
          const props = name => { for (const sheet of document.styleSheets) for (const rule of sheet.cssRules) if (rule.type === CSSRule.KEYFRAMES_RULE && rule.name === name) return [...rule.cssRules].flatMap(k => [...k.style]); return null; };
          const anims = document.getAnimations().filter(a => a.animationName && a.effect && a.effect.target === fill);
          const before = getComputedStyle(fill, '::before');
          return {
            onFill: anims.filter(a => !a.effect.pseudoElement).map(a => a.animationName),
            onLayer: anims.filter(a => a.effect.pseudoElement === '::before').map(a => a.animationName),
            flow: props('rainbow-flow'), pulse: props('rainbow-pulse'),
            layer: before.content, image: before.backgroundImage, fillImage: getComputedStyle(fill).backgroundImage,
          };
        });
        const now = await read();
        expect(now.onLayer, 'the stripes move on the layer inside the bar').toEqual(['rainbow-flow']);
        expect(now.onFill, 'the bar itself only pulses').toEqual(['rainbow-pulse']);
        expect(now.flow, 'sliding uses transform, which needs no repaint').toEqual(['transform', 'transform']);
        expect(now.pulse).toEqual(['opacity', 'opacity']);
        expect(now.image).toContain('linear-gradient');
        expect(now.fillImage, 'the bar no longer paints the stripes itself').toBe('none');
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const still = await read();
        expect(still.layer, 'reduced motion shows a plain bar').toBe('none');
        expect([...still.onFill, ...still.onLayer]).toEqual([]);
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.evaluate(() => document.body.classList.add('checklist-active'));
        expect((await read()).layer, 'the checklist bar stays plain').toBe('none');
      }
      await freshPage(page);
      {
        await openMultiPhasePlan(page);
        const btns = page.locator('.step-state-btn[data-track-id]:not([data-svc-parent])');
        const count = await btns.count();
        for (let i = 0; i < count; i++) {
          await btns.nth(i).click();
          await btns.nth(i).click();
        }
        const banner = page.locator('#allDoneBanner');
        await expect(banner).toBeVisible();
        const read = () => banner.evaluate(b => {
          const props = name => { for (const sheet of document.styleSheets) for (const rule of sheet.cssRules) if (rule.type === CSSRule.KEYFRAMES_RULE && rule.name === name) return [...rule.cssRules].flatMap(k => [...k.style]); return null; };
          const before = getComputedStyle(b, '::before');
          const r = b.getBoundingClientRect();
          return {
            anims: document.getAnimations().filter(a => a.animationName && a.effect && a.effect.target === b && a.effect.pseudoElement === '::before').map(a => a.animationName).sort(),
            spin: props('rainbow-border-spin'), overflow: getComputedStyle(b).overflow, inner: getComputedStyle(b, '::after').inset,
            layerWidth: parseFloat(before.width), ringWidth: r.width, image: before.backgroundImage,
          };
        });
        const now = await read();
        expect(now.anims).toEqual(['rainbow-border-spin', 'rainbow-pulse']);
        expect(now.spin, 'the colours move with transform, which needs no repaint').toEqual(['transform', 'transform']);
        expect(now.overflow, 'the banner cuts the layer to its own edge, so the sliding layer never makes the page wider').toBe('hidden');
        expect(now.inner, 'the banner background leaves the outer 3px as the ring').toBe('3px');
        expect(Math.abs(now.layerWidth - 4 * now.ringWidth), 'the layer is four rings wide, so one repeat of the colours can slide past').toBeLessThan(1);
        expect(now.image).toContain('linear-gradient');
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const still = await read();
        expect(still.anims, 'reduced motion keeps the ring still').toEqual([]);
        expect(Math.abs(still.layerWidth - still.ringWidth), 'and only as wide as the ring').toBeLessThan(1);
        await page.emulateMedia({ reducedMotion: 'no-preference' });
      }
      await freshPage(page);
      {
        await openMultiPhasePlan(page);
        const btns = page.locator('.step-state-btn[data-track-id]:not([data-svc-parent])');
        const count = await btns.count();
        for (let i = 0; i < count; i++) {
          await btns.nth(i).click();
          await btns.nth(i).click();
        }
        await expect(page.locator('#allDoneBanner')).toBeVisible();
        for (const width of [1280, 390, 320]) {
          await page.setViewportSize({ width, height: 800 });
          const extra = await page.evaluate(() => new Promise(resolve => {
            const seen = [];
            const tick = () => {
              const d = document.documentElement;
              seen.push(d.scrollWidth - d.clientWidth);
              if (seen.length < 40) requestAnimationFrame(tick); else resolve(Math.max(...seen));
            };
            tick();
          }));
          expect(extra, `at ${width}px the page is never wider than the window in any frame, so there is no flickering sideways scroll bar`).toBe(0);
        }
      }
    });

    test('297. Folding a step or closing a box never makes the page shorter under the view or longer, and the held space goes once you are away', async ({ page }) => {
      test.setTimeout(70000);
      {
        {
          await openMultiPhasePlan(page);
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
          await page.waitForTimeout(300);
          const result = await page.evaluate(() => new Promise(resolve => {
            const btns = document.querySelectorAll('#planContent li.plan-item .item-header .step-state-btn');
            const last = btns[btns.length - 1];
            const startY = window.scrollY;
            const ys = [];
            last.click();
            last.click();
            const t0 = performance.now();
            const tick = () => {
              ys.push(window.scrollY);
              if (performance.now() - t0 < 1800) requestAnimationFrame(tick);
              else resolve({ startY, moved: ys.filter(y => Math.abs(y - startY) > 1.5).length, folded: last.closest('li').classList.contains('is-folded'), hold: parseFloat(document.getElementById('scrollHold').style.height) || 0 });
            };
            requestAnimationFrame(tick);
          }));
          expect(result.folded).toBe(true);
          expect(result.moved, 'the page never gets shorter under you, so the browser never pulls the view, or the toolbar, upwards (1px of rounding aside)').toBe(0);
          expect(result.hold, 'the space the step gave up is held at the bottom').toBeGreaterThan(0);
          const heightThen = await page.evaluate(() => document.documentElement.scrollHeight);
          await page.evaluate(() => window.scrollBy(0, -100));
          await page.waitForTimeout(400);
          expect(await page.evaluate(() => document.documentElement.scrollHeight), 'scrolling up a little near the bottom does not shorten the page, which made mobile browsers such as Firefox for Android blank the toolbar').toBe(heightThen);
          await page.evaluate(() => window.scrollTo(0, 0));
          await expect.poll(() => page.evaluate(() => parseFloat(document.getElementById('scrollHold').style.height) || 0), { message: 'the held space goes once you have scrolled away' }).toBe(0);
        }
        await freshPage(page);
        {
          await openMultiPhasePlan(page);
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
          await page.waitForTimeout(300);
          const btns = page.locator('#planContent li.plan-item .item-header .step-state-btn');
          const last = btns.nth(await btns.count() - 1);
          await last.click();
          await last.click();
          await expect(page.locator('#planContent li.plan-item').last()).toHaveClass(/is-folded/);
          await page.waitForTimeout(600);
          const held = () => page.evaluate(() => parseFloat(document.getElementById('scrollHold').style.height) || 0);
          const start = await held();
          expect(start).toBeGreaterThan(0);
          const step = await page.evaluate(() => Math.floor(window.innerHeight / 4));
          for (let i = 0; i < 3; i++) {
            await page.evaluate(y => window.scrollBy(0, -y), step);
            await page.waitForTimeout(300);
            expect(await held(), `still within a screen of the bottom after ${i + 1} small scrolls`).toBe(start);
          }
          await page.evaluate(() => window.scrollBy(0, -2 * window.innerHeight));
          await expect.poll(held, { message: 'a screen away, the held space goes in one go' }).toBe(0);
        }
        await freshPage(page);
        {
          await openMultiPhasePlan(page);
          await page.evaluate(() => window.scrollTo(0, 0));
          const first = page.locator('#planContent li.plan-item').first();
          await first.locator('.item-header .step-state-btn').click();
          await first.locator('.item-header .step-state-btn').click();
          await expect(first).toHaveClass(/is-folded/);
          const far = await page.evaluate(() => document.documentElement.scrollHeight - (window.scrollY + window.innerHeight) > 2 * window.innerHeight);
          expect(far, 'this plan is long enough for the first step to be well away from the bottom').toBe(true);
          await expect.poll(() => page.evaluate(() => parseFloat(document.getElementById('scrollHold').style.height) || 0), { message: 'the held space is removed out of sight' }).toBe(0);
        }
      }
      await freshPage(page);
      {
        await page.setViewportSize({ width: 390, height: 844 });
        await openMultiPhasePlan(page);
        const maxHeightDuring = (act) => page.evaluate(async (act) => {
          const start = document.documentElement.scrollHeight;
          let max = start;
          let running = true;
          const tick = () => { max = Math.max(max, document.documentElement.scrollHeight); if (running) requestAnimationFrame(tick); };
          requestAnimationFrame(tick);
          if (act.kind === 'fold') { const b = document.querySelectorAll('#planContent .step-state-btn[data-track-id]:not([data-svc-parent])')[act.index]; b.click(); b.click(); }
          else { document.querySelectorAll('#planContent li.plan-item details.tmpl-details > summary')[act.index].click(); }
          await new Promise(r => setTimeout(r, 1600));
          running = false;
          return { start, max };
        }, act);
        for (const [where, scroll] of [['at the top', 'top'], ['in the middle', 'middle']]) {
          await page.evaluate(s => window.scrollTo(0, s === 'top' ? 0 : Math.round(document.documentElement.scrollHeight / 3)), scroll);
          await page.waitForTimeout(300);
          const index = await page.evaluate(() => {
            const btns = Array.from(document.querySelectorAll('#planContent .step-state-btn[data-track-id]:not([data-svc-parent])'));
            return btns.findIndex(b => b.dataset.state === '0' && b.getBoundingClientRect().top > 60 && b.getBoundingClientRect().bottom < innerHeight);
          });
          expect(index, `a step is on screen ${where}`).toBeGreaterThan(-1);
          const fold = await maxHeightDuring({ kind: 'fold', index });
          expect(fold.max, `folding a step ${where} never makes the page longer`).toBeLessThanOrEqual(fold.start);
        }
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(300);
        const tight = await page.evaluate(() => {
          const btns = Array.from(document.querySelectorAll('#planContent .step-state-btn[data-track-id]:not([data-svc-parent])'));
          const index = btns.findIndex(b => b.dataset.state === '0');
          const li = btns[index].closest('li.plan-item');
          li.scrollIntoView({ block: 'center' });
          const title = li.querySelector('.tmpl-title');
          const show = li.querySelector('.item-fold-btn');
          show.classList.remove('hidden');
          const showW = show.getBoundingClientRect().width;
          show.classList.add('hidden');
          const room = title.getBoundingClientRect().width;
          const probe = document.createElement('span');
          probe.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${getComputedStyle(title).font}`;
          document.body.appendChild(probe);
          let text = 'Step';
          for (;;) { probe.textContent = `${text} word`; if (probe.getBoundingClientRect().width > room - showW / 2) break; text += ' word'; }
          probe.remove();
          title.textContent = text;
          return { index, oneLine: title.getBoundingClientRect().height < parseFloat(getComputedStyle(title).lineHeight) * 1.5, belowView: document.documentElement.scrollHeight - (scrollY + innerHeight) };
        });
        expect(tight.oneLine, 'the title fits on one line until the Show button takes some of its room').toBe(true);
        expect(tight.belowView, 'the step is well away from the bottom of the page').toBeGreaterThan(1500);
        const tightFold = await maxHeightDuring({ kind: 'fold', index: tight.index });
        expect(tightFold.max, 'a title that wraps once the Show button appears does not make the page longer while the step folds').toBeLessThanOrEqual(tightFold.start);
        const open = 0;
        await page.evaluate(() => document.querySelectorAll('#planContent li.plan-item details.tmpl-details > summary')[0].scrollIntoView({ block: 'center' }));
        await page.waitForTimeout(300);
        expect(await page.evaluate(() => document.documentElement.scrollHeight - (scrollY + innerHeight)), 'the box is well away from the bottom of the page').toBeGreaterThan(1500);
        await maxHeightDuring({ kind: 'box', index: open });
        const close = await maxHeightDuring({ kind: 'box', index: open });
        expect(close.max, 'closing a box near the top never makes the page longer').toBeLessThanOrEqual(close.start);
      }
      await freshPage(page);
      {
        await page.setViewportSize({ width: 1280, height: 800 });
        await openMultiPhasePlan(page);
        const id = await page.locator('li.plan-item:has(> .item-inner > .item-header > .item-fold-btn)').last().getAttribute('data-item-id');
        const step = page.locator(`li.plan-item[data-item-id="${id}"]`);
        const status = step.locator(':scope > .item-inner > .item-header .step-state-btn').first();
        const fold = step.locator(':scope > .item-inner > .item-header > .item-fold-btn');
        await status.click();
        await status.click();
        await expect(status).toHaveAttribute('data-state', '2');
        await expect(fold).toBeVisible();
        await fold.click();
        await expect(fold).toHaveText('Hide');
        await page.waitForTimeout(800);
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await page.waitForTimeout(300);
        const seen = await page.evaluate((id) => new Promise(resolve => {
          const btn = document.querySelector(`li.plan-item[data-item-id="${id}"] > .item-inner > .item-header > .item-fold-btn`);
          const before = { y: btn.getBoundingClientRect().top, bottom: window.scrollY + window.innerHeight, height: document.documentElement.scrollHeight };
          btn.click();
          const frames = [];
          const tick = () => {
            const d = document.documentElement;
            frames.push({ y: btn.getBoundingClientRect().top, height: d.scrollHeight });
            if (frames.length < 40) requestAnimationFrame(tick); else resolve({ before, frames });
          };
          tick();
        }), id);
        expect(seen.before.bottom, 'the view starts at the bottom of the page').toBeGreaterThan(seen.before.height - 2);
        for (const f of seen.frames) {
          expect(f.height, 'the page never gets shorter than the bottom of the view').toBeGreaterThanOrEqual(seen.before.bottom - 1);
          expect(Math.abs(f.y - seen.before.y), 'the Show button stays where it was pressed').toBeLessThan(1.5);
        }
        await expect(fold).toHaveText('Show');
      }
    });

    test('301. When every step is done, the top boxes go away whole, with their close buttons, and come back when one is undone', async ({ page }) => {
      await openMultiPhasePlan(page);
      const boxes = ['#planSummaryBox', '#titlesInfoBox'];
      for (const id of boxes) await expect(page.locator(id)).toBeVisible();
      const btns = page.locator('.step-state-btn[data-track-id]:not([data-svc-parent])');
      const count = await btns.count();
      for (let i = 0; i < count; i++) await btns.nth(i).evaluate(b => { b.click(); b.click(); });
      await expect(page.locator('#allDoneBanner')).toBeVisible();
      for (const id of boxes) {
        await expect(page.locator(id), `${id} is hidden whole`).toBeHidden();
        await expect(page.locator(`${id} .tip-close`), `no close button is left behind for ${id}`).toBeHidden();
      }
      await btns.first().evaluate(b => { b.click(); b.click(); });
      await expect(page.locator('#allDoneBanner')).toHaveCount(0);
      for (const id of boxes) await expect(page.locator(id)).toBeVisible();
    });

    test('303. Show hidden tips and tabs counts only what the plan shows, brings closed tips back and stays readable, and boxes never make the page longer', async ({ page }) => {
      test.setTimeout(30000);
      {
        await openMultiPhasePlan(page);
        const row = page.locator('#hiddenTipsRow');
        await expect(row, 'nothing is hidden yet').toHaveCount(0);
        const first = page.locator('#planContent li.plan-item .item-header .step-state-btn').first();
        await first.click();
        await expect(first).toHaveAttribute('data-state', '1');
        await page.locator('#planSummaryBox .tip-close').click();
        await expect(row).toBeVisible();
        await expect(row).toHaveText('Show hidden tips and tabs (1)');
        await page.locator('#titlesInfoBox .tip-close').click();
        await page.locator('#trackTipBox .tip-close').click();
        await expect(row).toHaveText('Show hidden tips and tabs (3)');
        await row.getByRole('button').click();
        for (const id of ['#planSummaryBox', '#titlesInfoBox', '#trackTipBox']) await expect(page.locator(id)).toBeVisible();
        await expect(row).toHaveCount(0);
        await expect(page.locator('#planContent li.plan-item .item-header .step-state-btn').first(), 'progress is kept').toHaveAttribute('data-state', '1');
        expect(await page.evaluate(() => ['planSummaryDismissed', 'titlesInfoDismissed', 'trackTipDismissed'].map(k => localStorage.getItem(k)))).toEqual([null, null, null]);
        await expect(page.locator('#liveRegion')).toContainText('Hidden tips and tabs are showing again.');
        await page.locator('#titlesInfoBox .tip-close').click();
        await expect(row).toHaveText('Show hidden tips and tabs (1)');
        const btns = page.locator('.step-state-btn[data-track-id]');
        const count = await btns.count();
        for (let i = 0; i < count; i++) await btns.nth(i).evaluate(b => { while (b.dataset.state !== '2') b.click(); });
        await expect(page.locator('#allDoneBanner')).toBeVisible();
        await expect(row, 'it goes away with the other top boxes when the plan is done').toBeHidden();
      }
      await freshPage(page);
      {
        await openMultiPhasePlan(page);
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await page.waitForTimeout(300);
        const height = () => page.evaluate(() => document.documentElement.scrollHeight);
        const start = await height();
        const box = page.locator('#planContent li.plan-item details.tmpl-details:not(.hidden) > summary').last();
        for (let i = 0; i < 4; i++) {
          await box.click();
          await page.waitForTimeout(450);
          await box.click();
          await page.waitForTimeout(700);
          expect(await height(), `after opening and closing ${i + 1} times`).toBeLessThanOrEqual(start + 1);
        }
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.locator('#planSummaryBox .tip-close').click();
        const show = page.locator('#hiddenTipsRow button');
        await show.hover();
        const colours = await show.evaluate(el => ({ text: getComputedStyle(el).color, back: getComputedStyle(el).backgroundColor }));
        const primary = await page.locator('#wizardNextBtn').evaluate(el => getComputedStyle(el).backgroundColor);
        expect(colours.back, 'the general button hover must not paint it dark blue').not.toBe(primary);
        expect(await show.getAttribute('title'), 'its tooltip says what it brings back').toBe('Show hidden tips and tabs');
        expect(colours.text).not.toBe(colours.back);
      }
      await freshPage(page);
      {
        await openLinkedPlan(page, { goal: 'gender', dp: false, nhs: true, hmrc: true });
        await expect(page.locator('#docsInfoTab'), 'this plan has no Documents tab').toHaveCount(0);
        await page.evaluate(() => localStorage.setItem('docsInfoDismissed', '1'));
        await page.locator('#titlesInfoBox .tip-close').click();
        await expect(page.locator('#hiddenTipsRow'), 'a closed Documents tab this plan never shows is not counted').toHaveText('Show hidden tips and tabs (1)');
        await openLinkedPlan(page, { goal: 'both', pass: 'needs_update' });
        await page.locator('#docsInfoBox .tip-close').click();
        await expect(page.locator('#hiddenTipsRow')).toHaveText('Show hidden tips and tabs (1)');
      }
    });

    test('362. The boxes are equal tabs on a wide screen that remember the open one, wrap labels clear of their ✕, and stack when they cannot fit', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openMultiPhasePlan(page);
        const wrap = page.locator('#planTabs');
        await expect(wrap).not.toHaveClass(/stacked/);
        const heads = await page.locator('#planTabs .ptab-head').evaluateAll(els => els.map(el => Math.round(el.getBoundingClientRect().top)));
        expect(new Set(heads).size, 'the tabs sit side by side in one row').toBe(1);
        const corners = await page.locator('#planTabs .ptab-head').evaluateAll(els => els.map(el => { const h = el.getBoundingClientRect(), c = el.querySelector('.tip-close').getBoundingClientRect(), b = el.querySelector('.ptab-label').getBoundingClientRect(); return { top: Math.round(c.top - h.top), right: Math.round(h.right - c.right), clear: b.right <= c.left }; }));
        for (const c of corners) expect(c, 'each tab has the banner close button in its top-right corner, clear of its label').toEqual({ top: 0, right: 0, clear: true });
        for (const key of ['planSummary', 'docsInfo', 'titlesInfo', 'glossInfo']) await expect(page.locator(`#${key}Tab`), `${key} starts closed`).toHaveAttribute('aria-expanded', 'false');
        const widths = () => page.locator('#planTabs .ptab-head').evaluateAll(els => els.map(el => Math.round(el.getBoundingClientRect().width)));
        const closedWidths = await widths();
        expect(closedWidths, 'time and costs, documents, the title tip and the glossary are all tabs').toHaveLength(4);
        expect(Math.max(...closedWidths) - Math.min(...closedWidths), 'the tabs share the row equally').toBeLessThanOrEqual(1);
        for (const key of ['planSummary', 'docsInfo', 'titlesInfo', 'glossInfo']) {
          await page.locator(`#${key}Tab`).click();
          expect(await widths(), `opening ${key} does not move the tabs`).toEqual(closedWidths);
          await page.locator(`#${key}Tab`).click();
        }
        await page.locator('#titlesInfoTab').click();
        await expect(page.locator('#titlesInfoTab')).toHaveAttribute('aria-controls', 'titlesInfoBody');
        await expect(page.locator('#titlesInfoBody')).toHaveAttribute('role', 'region');
        const below = await page.evaluate(() => document.getElementById('titlesInfoBody').getBoundingClientRect().top >= document.getElementById('planSummaryTab').getBoundingClientRect().bottom);
        expect(below, 'the open tab shows its content under the row of tabs').toBe(true);
        expect(await page.evaluate(() => localStorage.getItem('planTabOpen'))).toBe('titlesInfo');
        await reloadUntil(page, () => page.locator('#welcomeBackView').isVisible());
        await page.getByRole('button', { name: 'Continue my plan' }).click();
        await expect(page.locator('#titlesInfoBody'), 'the tab you had open is open again').toBeVisible();
        await expect(page.locator('#planSummaryBody')).toBeHidden();
        await page.locator('#titlesInfoTab').click();
        await expect(page.locator('#titlesInfoBody')).toBeHidden();
        expect(await page.evaluate(() => localStorage.getItem('planTabOpen')), 'closing it is remembered too').toBe(null);
        await page.locator('#planSummaryBox .tip-close').click();
        await expect(page.locator('#planSummaryBox')).toHaveCount(0);
        await expect(page.locator('#titlesInfoBox')).toBeVisible();
        await page.locator('#docsInfoBox .tip-close').click();
        await page.locator('#titlesInfoBox .tip-close').click();
        await page.locator('#glossInfoBox .tip-close').click();
        await expect(wrap, 'with every tab hidden, the panel goes').toHaveCount(0);
        const show = page.locator('#hiddenTipsRow button');
        await expect(show).toHaveText('Show hidden tips and tabs (4)');
        await expect(show).toHaveAttribute('title', 'Show hidden tips and tabs');
        expect(await show.evaluate(el => [getComputedStyle(el).borderTopStyle, getComputedStyle(el).textDecorationLine]), 'it looks like a button, not a link').toEqual(['solid', 'none']);
        await show.click();
        for (const key of ['planSummary', 'docsInfo', 'titlesInfo', 'glossInfo']) await expect(page.locator(`#${key}Box`)).toBeVisible();
        await page.locator('#planSummaryTab').click();
        await page.emulateMedia({ media: 'print' });
        await expect(page.locator('#planSummaryBody'), 'time and costs print').toBeVisible();
        await expect(page.locator('#planTabs .ptab-head').first(), 'the tabs do not print').toBeHidden();
        await expect(page.locator('#titlesInfoBody')).toBeHidden();
        await expect(page.locator('#glossInfoBody'), 'a closed glossary does not print').toBeHidden();
        await page.emulateMedia({ media: 'screen' });
      }
      await freshPage(page);
      {
        await page.setViewportSize({ width: 1100, height: 800 });
        await openMultiPhasePlan(page);
        const wrap = page.locator('#planTabs');
        const relayout = async (width) => { await page.setViewportSize({ width: 700, height: 800 }); await page.waitForTimeout(150); await page.setViewportSize({ width, height: 800 }); await page.waitForTimeout(250); };
        const state = () => page.locator('#planTabs .ptab-head').evaluateAll(els => els.map(h => {
          const r = h.getBoundingClientRect(), l = h.querySelector('.ptab-label').getBoundingClientRect(), c = h.querySelector('.tip-close').getBoundingClientRect();
          return { width: Math.round(r.width), top: Math.round(r.top), clear: l.right <= c.left, inside: l.left >= r.left && l.right <= r.right };
        }));
        await page.addStyleTag({ content: '.ptab-label{letter-spacing:1.5px}' });
        await relayout(1100);
        await expect(wrap, 'a slightly wider font still fits side by side').not.toHaveClass(/stacked/);
        const wide = await state();
        expect(Math.max(...wide.map(t => t.width)) - Math.min(...wide.map(t => t.width)), 'the tabs share the row equally').toBeLessThanOrEqual(1);
        expect(new Set(wide.map(t => t.top)).size, 'in one row').toBe(1);
        for (const t of wide) expect(t, 'each label stays inside its tab and clear of its ✕').toMatchObject({ clear: true, inside: true });
        const wrapped = await page.locator('#planTabs .ptab-label').evaluateAll(els => els.map(el => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight))));
        expect(Math.max(...wrapped), 'a long label may wrap onto a second line, but no further').toBeLessThanOrEqual(2);
        await page.addStyleTag({ content: '.ptab-label{letter-spacing:6px}' });
        await relayout(1100);
        await expect(wrap, 'labels that would run into their ✕ or past two lines stack instead').toHaveClass(/stacked/);
        for (const t of await state()) expect(t.clear, 'stacked labels are clear of their ✕').toBe(true);
      }
    });

    test('306. The celebration plays only when you finish the last step yourself, not when a finished plan is opened again or put back in order', async ({ page }) => {
      await openMultiPhasePlan(page);
      const party = page.locator('#celebrationCanvas');
      await pauseClock(page);
      const btns = page.locator('.step-state-btn[data-track-id]:not([data-svc-parent])');
      const count = await btns.count();
      for (let i = 0; i < count; i++) await btns.nth(i).evaluate(b => { if (b.dataset.state !== '2') { b.click(); if (b.dataset.state !== '2') b.click(); } });
      await expect(page.locator('#allDoneBanner')).toBeVisible();
      await page.clock.runFor(1500);
      await expect(party, 'finishing the last step starts it').toHaveCount(1);
      await page.clock.runFor(300);
      await page.keyboard.press('x');
      await page.clock.runFor(1000);
      await expect(party).toHaveCount(0);
      await page.clock.resume();

      await reloadUntil(page, () => page.evaluate(() => !document.getElementById('welcomeBackView').classList.contains('hidden') || !document.getElementById('planView').classList.contains('hidden')));
      const cont = page.locator('#welcomeBackView:not(.hidden) button[data-action="continuePlan"]');
      if (await cont.count()) await cont.first().click();
      await expect(page.locator('#allDoneBanner'), 'a finished plan still says it is finished').toBeVisible();
      await pauseClock(page);
      await page.clock.runFor(2200);
      await expect(party, 'opening a finished plan again does not replay it').toHaveCount(0);

      await enableReorder(page);
      await page.locator('.phase-move-group .tmpl-move-down').first().click();
      const back = page.locator('#resetOrderBtn');
      await back.click();
      await back.click();
      await expect(page.locator('#allDoneBanner')).toBeVisible();
      await page.clock.runFor(2200);
      await expect(party, 'putting a finished plan back in order rebuilds it without replaying the celebration').toHaveCount(0);
    });

    test('309. The Change order switch in the Plan menu is easy to see when off, in light and dark mode', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await openMultiPhasePlan(page);
      for (const theme of ['light', 'dark']) {
        await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme);
        await openPlanMenuIfCollapsed(page);
        const c = await page.evaluate(() => {
          const lum = rgb => { const v = rgb.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number).map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
          const ratio = (a, b) => { const [h, l] = [lum(a), lum(b)].sort((x, y) => y - x); return (h + 0.05) / (l + 0.05); };
          const btn = document.getElementById('reorderToggleBtn');
          const track = getComputedStyle(btn, '::before').backgroundColor;
          const knob = getComputedStyle(btn, '::after').backgroundColor;
          const menu = getComputedStyle(document.getElementById('cbPlanActions')).backgroundColor;
          return { pressed: btn.getAttribute('aria-pressed'), trackOnMenu: ratio(track, menu), knobOnTrack: ratio(knob, track) };
        });
        expect(c.pressed).toBe('false');
        expect(c.trackOnMenu, `${theme}: the off track stands out from the menu by at least 3:1, as WCAG 1.4.11 asks of a control's state`).toBeGreaterThanOrEqual(3);
        expect(c.knobOnTrack, `${theme}: the knob stands out from the off track by at least 3:1`).toBeGreaterThanOrEqual(3);
        await page.keyboard.press('Escape');
      }
    });

    test('349. Safari, iPhone and iPad show a tip that the saved plan can be deleted, other browsers do not, and the tip can be closed and brought back', async ({ browser }) => {
      test.setTimeout(60000);
      const ua = {
        iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
        iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
        macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
        macChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        macFirefox: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0',
      };
      const open = async (userAgent, touchPoints = 0, homeScreen = false) => {
        const ctx = await browser.newContext(userAgent ? { userAgent } : {});
        const page = await ctx.newPage();
        await page.addInitScript(([t, h]) => {
          localStorage.setItem('disclaimerSeen', '1');
          if (t) Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => t });
          if (h) Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true });
        }, [touchPoints, homeScreen]);
        await page.goto(filePath);
        await openMultiPhasePlan(page);
        await expect(page.locator('#planView')).toBeVisible();
        return { ctx, page };
      };
      for (const [name, agent, touch, shown, homeScreen] of [
        ['Safari on an iPhone', ua.iphone, 5, true],
        ['Chrome on an iPhone', ua.iphoneChrome, 5, true],
        ['Safari on a Mac', ua.macSafari, 0, true],
        ['an iPad asking for the desktop site', ua.macSafari, 5, true],
        ['Chrome on an iPad asking for the desktop site', ua.macChrome, 5, true],
        ['Chrome on a Mac', ua.macChrome, 0, false],
        ['Firefox on a Mac', ua.macFirefox, 0, false],
        ['this test browser', null, 0, false],
        ['the planner opened from an iPhone Home Screen, where nothing is deleted', ua.iphone, 5, false, true],
      ]) {
        const { ctx, page } = await open(agent, touch, homeScreen);
        await expect(page.locator('#titlesInfoBox')).toBeVisible();
        await expect(page.locator('#storageTipBox'), `${name} ${shown ? 'shows' : 'does not show'} the tip`).toHaveCount(shown ? 1 : 0);
        if (!shown) {
          await page.evaluate(() => localStorage.setItem('storageTipDismissed', '1'));
          await page.locator('#titlesInfoBox .tip-close').click();
          await expect(page.locator('#hiddenTipsRow'), `a tip ${name} never shows is not counted as hidden`).toHaveText('Show hidden tips and tabs (1)');
        }
        await ctx.close();
      }

      const { ctx, page } = await open(ua.iphone, 5);
      const tip = page.locator('#storageTipBox');
      await expect(tip.locator(':scope > span')).toHaveText("It looks like you're using an iPhone, which deletes your saved plan after 7 days of browsing elsewhere. Use Copy link and save the link somewhere private, so you can get your plan back.");
      await expect(tip.locator('strong')).toHaveText('Copy link');
      expect(await tip.evaluate(el => [getComputedStyle(el).borderLeftColor, getComputedStyle(el).backgroundColor].join(' ')),
        'the tip uses the yellow warning colours').toBe(await page.evaluate(() => {
        const probe = document.createElement('div');
        probe.style.cssText = 'border-left:5px solid var(--simultaneous);background:var(--simultaneous-bg)';
        document.body.appendChild(probe);
        const out = [getComputedStyle(probe).borderLeftColor, getComputedStyle(probe).backgroundColor].join(' ');
        probe.remove();
        return out;
      }));
      expect(await page.evaluate(() => [...document.getElementById('planContent').children].map(el => el.id).filter(Boolean).slice(0, 3)),
        'the tip sits between the time and titles tabs and the status box tip').toEqual(['planTabs', 'storageTipBox', 'trackTipBox']);
      await tip.locator('.tip-close').click();
      await expect(tip).toHaveCount(0);
      await expect(page.locator('#hiddenTipsRow')).toHaveText('Show hidden tips and tabs (1)');
      await expect(page.locator('#liveRegion')).toContainText('Tip dismissed. Show hidden tips and tabs brings it back.');
      expect(await page.evaluate(() => localStorage.getItem('storageTipDismissed'))).toBe('1');
      await reloadUntil(page, () => page.locator('#welcomeBackView').isVisible());
      await page.getByRole('button', { name: 'Continue my plan' }).click();
      await expect(page.locator('#planView')).toBeVisible();
      await expect(tip, 'a closed tip stays closed').toHaveCount(0);
      await page.locator('#hiddenTipsRow').getByRole('button').click();
      await expect(tip).toBeVisible();

      await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
      const off = page.locator('#chkDisableSaving');
      await off.click();
      await off.click();
      await expect(off).toBeChecked();
      await page.locator('#dlgSettings').getByRole('button', { name: 'Close' }).click();
      await expect(tip, 'with saving off nothing is saved, so the tip goes').toHaveCount(0);
      await page.locator('#titlesInfoBox .tip-close').click();
      await expect(page.locator('#hiddenTipsRow'), 'and it is not counted as hidden').toHaveText('Show hidden tips and tabs (1)');
      await ctx.close();

      const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
      const readme = fs.readFileSync(path.resolve(__dirname, '..', 'README.md'), 'utf8');
      const rule = 'if you use the browser for 7 days without using the planner';
      expect(html.split('may delete what this site has saved ' + rule).length - 1, 'the About and Privacy panels say how the 7 days are counted').toBe(2);
      expect(readme).toContain('may delete what the site has saved ' + rule);
      for (const text of [html, readme]) expect(text).not.toContain('if you do not open the planner for 7 days');
    });

    test('363. Both views end with the Plan extras question, nothing is ticked, and Settings and the checklist keep the choices in step', async ({ page }) => {
      test.setTimeout(40000);
      {
        await openWizard(page);
        for (let i = 0; i < 40 && !(await page.locator('#wizExtra_d').count()) && !(await page.locator('#planView').isVisible()); i++) await wizardNext(page);
        const legend = page.locator('#wizardStepFieldset legend');
        await expect(legend).toContainText('Would you like any extras on your plan?');
        await expect(legend, 'the question says where what is added is kept').toContainText('kept only in this browser on this device');
        await expect(page.locator('#wizExtra_d'), 'nothing is ticked until the person chooses').not.toBeChecked();
        await expect(page.locator('#wizExtra_r')).not.toBeChecked();
        await expect(page.locator('label[for="wizExtra_d"]')).toContainText('such as the day you sent an application or a request');
        await expect(page.locator('#controlBarProgressText')).toHaveText('Optional extras');
        await page.locator('#wizardBackBtn').click();
        await expect(legend, 'Back returns to the last question').not.toContainText('extras');
        await page.getByRole('button', { name: /Continue|Show my plan/ }).click();
        await page.locator('#wizExtra_d').check();
        await page.getByRole('button', { name: 'Show my plan →' }).click();
        await expect(page.locator('#planView')).toBeVisible();
        const items = await page.locator('#planContent li.plan-item').count();
        await expect(page.locator('#planContent .sx-add[title="Add date"]'), 'each step offers a date').toHaveCount(items);
        await expect(page.locator('#planContent .sx-add[title="Add reference"]'), 'references were not chosen').toHaveCount(0);
        await expect(page.locator('#planContent .sx-fields:not([hidden])'), 'no field is shown until the person adds one').toHaveCount(0);
        await page.locator('#ubMakeChangesBtn').click();
        await expect(page.locator('#wizardView')).toBeVisible();
        for (let i = 0; i < 40 && !(await page.locator('#planView').isVisible()); i++) {
          expect(await page.locator('#wizExtra_d').count(), 'once answered, the question is not asked again when making changes').toBe(0);
          await page.getByRole('button', { name: /Continue|Show my plan/ }).click();
        }
        await expect(page.locator('#planView')).toBeVisible();
      }
      await freshPage(page);
      {
        await openChecklist(page);
        const wrap = page.locator('#wrapExtras');
        await expect(wrap).toContainText('Would you like any extras on your plan?');
        await expect(page.locator('#wrapSectionExtras > legend.section-title > h2'), 'the extras are the last numbered section').toHaveText('5. Plan extras');
        expect(await wrap.evaluate(el => !!(el.compareDocumentPosition(document.getElementById('checklistGenerateBtn')) & Node.DOCUMENT_POSITION_FOLLOWING)), 'the question comes just before the button that builds the plan').toBe(true);
        await expect(page.locator('#chkExtra_d')).not.toBeChecked();
        await expect(page.locator('#chkExtra_r')).not.toBeChecked();
        await page.locator('#chkExtra_r').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const pass = page.locator('li.plan-item[data-item-id="trk_ukpass"]');
        const add = pass.locator('.sx-add');
        await expect(add).toHaveCount(1);
        await expect(add).toHaveAttribute('aria-label', 'Add reference for UK passport');
        const place = () => pass.evaluate(el => { const h = el.querySelector('.item-header'), t = h.querySelector('.tmpl-title').getBoundingClientRect(), b = el.querySelector('.sx-add'), br = b.getBoundingClientRect(), d = el.querySelector('details.tmpl-details').getBoundingClientRect(), body = el.querySelector('.item-body-inner').getBoundingClientRect(); return { inHeading: b.closest('.item-header') === h, afterTitle: br.left >= t.right, square: Math.round(br.width) === 44 && Math.round(br.height) === 44, fullWidth: Math.abs(d.width - body.width) <= 1 }; });
        expect(await place(), 'the icon button sits in the step heading, after its title, and More information keeps the whole width').toEqual({ inHeading: true, afterTitle: true, square: true, fullWidth: true });
        await expect(add, 'the button shows only its icon').toHaveText('#');
        await add.click();
        await expect(pass.locator('.sx-ref')).toBeFocused();
        await page.keyboard.type('ab12');
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        const dlg = page.locator('#dlgSettings');
        await expect(dlg.locator('#setExtra_r')).toBeChecked();
        await expect(dlg.locator('#setExtra_d')).not.toBeChecked();
        await dlg.locator('#setExtra_r').uncheck();
        await expect(pass.locator('.sx-ref'), 'turning references off takes them off the plan').toHaveCount(0);
        await expect(page.locator('#planContent .sx-add')).toHaveCount(0);
        await expect(page.locator('#planContent .sx-row:visible .sx-btns:not(:empty)')).toHaveCount(0);
        await dlg.locator('#setExtra_r').check();
        await dlg.locator('#setExtra_d').check();
        await expect(pass.locator('.sx-ref'), 'turning them back on brings back what was added').toHaveValue('AB12');
        await expect(pass.locator('.sx-add')).toHaveCount(1);
        await expect(pass.locator('.sx-add')).toHaveAttribute('title', 'Add date');
        await page.keyboard.press('Escape');
        await page.locator('#ubMakeChangesBtn').click();
        await expect(page.locator('#chkExtra_d'), 'the checklist shows the choice made in Settings').toBeChecked();
        await expect(page.locator('#chkExtra_r')).toBeChecked();
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.locator('#chkExtra_d').check();
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await expect(page.locator('#setExtra_d'), 'Settings shows what is saved').not.toBeChecked();
        await page.locator('#setExtra_r').check();
        await page.keyboard.press('Escape');
        await expect(page.locator('#chkExtra_d'), 'the unsaved tick is kept').toBeChecked();
        await expect(page.locator('#chkExtra_r'), 'the choice made in Settings shows in the checklist').toBeChecked();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        expect(JSON.parse(await page.evaluate(() => localStorage.getItem('planExtras')))).toEqual({ d: true, r: true });
      }
      await freshPage(page);
      {
        await page.evaluate(() => localStorage.setItem('planExtras', JSON.stringify({ d: true, r: false })));
        await openWizard(page);
        await page.locator('[data-action="toggleMode"]').first().click();
        await expect(page.locator('#checklistView')).toBeVisible();
        await expect(page.locator('#wrapExtras input[type=checkbox]'), 'the Plan extras section is not left empty').toHaveCount(2);
        await expect(page.locator('#chkExtra_d'), 'the saved choice is shown').toBeChecked();
        await expect(page.locator('#chkExtra_r')).not.toBeChecked();
      }
    });

    test('365. A date shows how long ago it was, coloured against the official timeframe where it applies, and is only cleared when it cannot be kept', async ({ page }) => {
      test.setTimeout(40000);
      {
        await page.clock.setFixedTime(new Date('2026-12-22T12:00:00'));
        await openLinkedPlan(page, { goal: 'both', dl: 'needs_update', pass: 'needs_update' });
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await page.locator('#setExtra_d').check();
        await page.keyboard.press('Escape');
        const pass = page.locator('li.plan-item[data-item-id="trk_ukpass"]');
        const input = pass.locator('.sx-date input'), ago = pass.locator('.sx-ago');
        await pass.locator('.sx-add').click();
        await expect(input).toBeFocused();
        await expect(input).toHaveAttribute('type', 'date');
        await expect(input).toHaveAttribute('max', '2026-12-22');
        await expect(input, 'the picker starts at the year 2000').toHaveAttribute('min', '2000-01-01');
        await expect(pass.locator('label[for="sxd_trk_ukpass"]')).toHaveText('Date');
        await expect(ago, 'an empty date is fine and shows nothing').toBeHidden();
        for (const [date, text, cls, tip] of [
          ['2026-12-22', 'Today', 'sx-ok', 'Within usual timeframes'],
          ['2026-12-12', '10 days ago', 'sx-ok', 'Within usual timeframes'],
          ['2026-11-24', '4 weeks ago', 'sx-slow', 'A bit longer than usual'],
          ['2026-10-01', '2 months ago', 'sx-late', 'Much longer than usual'],
          ['2024-06-01', '2 years ago', 'sx-late', 'Much longer than usual'],
        ]) {
          await input.fill(date);
          await expect(ago).toHaveText(text);
          await expect(pass.locator('.sx-date'), `${date}: coloured ${cls}`).toHaveClass(new RegExp(cls));
          await expect(ago).toHaveAttribute('title', tip);
          await expect(ago).toHaveAttribute('aria-label', `${text}. ${tip}`);
        }
        const joined = await pass.evaluate(el => { const i = el.querySelector('.sx-date input').getBoundingClientRect(), a = el.querySelector('.sx-ago').getBoundingClientRect(); return Math.abs(a.left - i.right) <= 1 && Math.abs(a.top - i.top) <= 1; });
        expect(joined, 'how long ago sits joined to the side of the date').toBe(true);
        await ago.click();
        await expect(page.locator('#cnPop')).toHaveText('Much longer than usual. HM Passport Office says you will usually get your passport within 3 weeks.');
        await page.keyboard.press('Escape');
        await expect(page.locator('#cnPop')).toBeHidden();
        expect(JSON.parse(await page.evaluate(() => localStorage.getItem('stepNotes')))).toEqual({ trk_ukpass: { d: '2024-06-01' } });
        await input.fill('2027-01-05');
        expect(JSON.parse(await page.evaluate(() => localStorage.getItem('stepNotes'))), 'a date in the future is not saved').toEqual({ trk_ukpass: { d: '' } });
        await input.blur();
        await expect(input, 'a date in the future is not kept').toHaveValue('');
        await input.fill('1999-12-31');
        expect(JSON.parse(await page.evaluate(() => localStorage.getItem('stepNotes'))), 'a date before 2000 is not saved').toEqual({ trk_ukpass: { d: '' } });
        await input.blur();
        await expect(input, 'a date before 2000 is not kept').toHaveValue('');
        await expect(ago).toBeHidden();

        const dl = page.locator('li.plan-item[data-item-id="trk_dvla"]');
        await dl.locator('.sx-add').click();
        await dl.locator('.sx-date input').fill('2026-12-01');
        await expect(dl.locator('.sx-ago')).toHaveText('3 weeks ago');
        await expect(dl.locator('.sx-date'), 'with no official timeframe the date is not coloured').not.toHaveClass(/sx-(ok|slow|late)/);
        await dl.locator('.sx-ago').click();
        await expect(page.locator('#cnPop')).toHaveText('No official timeframe to compare with.');
        await page.keyboard.press('Escape');

        await pass.getByRole('button', { name: 'Remove date for UK passport' }).click();
        await expect(pass.locator('.sx-date')).toHaveCount(0);
        await expect(pass.locator('.sx-add')).toBeFocused();
        expect(Object.keys(JSON.parse(await page.evaluate(() => localStorage.getItem('stepNotes'))))).toEqual(['trk_dvla']);
      }
      await freshPage(page);
      {
        await page.clock.setFixedTime(new Date('2026-12-22T12:00:00'));
        await openLinkedPlan(page, { goal: 'both', dl: 'needs_update', veh: true });
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await page.locator('#setExtra_d').check();
        await page.keyboard.press('Escape');
        const v5c = page.locator('li.plan-item[data-item-id="trk_v5c"]');
        await v5c.locator('.sx-add').click();
        await v5c.locator('.sx-date input').fill('2026-11-05');
        await expect(v5c.locator('.sx-ago')).toBeVisible();
        await expect(v5c.locator('.sx-date'), '47 days is a bit longer than the 6 weeks DVLA gives').toHaveClass(/sx-slow/);
        expect(JSON.parse(await page.evaluate(() => localStorage.getItem('stepNotes')))).toEqual({ trk_v5c: { d: '2026-11-05' } });
        await reloadUntil(page, () => page.locator('#welcomeBackView').isVisible());
        await page.getByRole('button', { name: 'Continue my plan' }).click();
        await expect(v5c.locator('.sx-date input'), 'the date is still there after a reload').toHaveValue('2026-11-05');
      }
      await freshPage(page);
      {
        await page.clock.setFixedTime(new Date('2026-12-22T12:00:00'));
        const ABROAD = 'If you apply from outside the UK, HMPO may ask for more than one document, depending on the country, and a bank statement only counts for applications made in the UK.';
        const pass = page.locator('li.plan-item[data-item-id="trk_ukpass"]');
        for (const goal of ['name', 'both']) {
          await openLinkedPlan(page, { goal, ro: true, pass: 'needs_update' });
          await expect(pass, `${goal}: the passport step warns people applying from abroad`).toContainText(ABROAD);
        }
        await page.locator('#docsInfoTab').click();
        await openLinkedPlan(page, { goal: 'name', ro: true, pass: 'needs_update' });
        await page.locator('#docsInfoTab').click();
        await expect(page.locator('#docsInfoBody'), 'the Documents tab carries the warning too').toContainText(ABROAD);
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await page.locator('#setExtra_d').check();
        await page.keyboard.press('Escape');
        await pass.locator('.sx-add').click();
        await pass.locator('.sx-date input').fill('2026-10-01');
        await expect(pass.locator('.sx-ago')).toHaveText('2 months ago');
        await expect(pass.locator('.sx-date'), 'the UK processing time does not apply from abroad').not.toHaveClass(/sx-(ok|slow|late)/);
        for (const data of [{ goal: 'name' }, { goal: 'gender' }, { goal: 'both', ro: true, grc: 'updated' }]) {
          await openLinkedPlan(page, Object.assign({ pass: 'needs_update' }, data));
          await expect(pass, `${JSON.stringify(data)}: no warning`).not.toContainText('outside the UK');
        }
      }
      await freshPage(page);
      {
        await page.clock.setFixedTime(new Date('2026-12-22T12:00:00'));
        await openLinkedPlan(page, { goal: 'both', dl: 'needs_update', pass: 'needs_update' });
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await page.locator('#setExtra_d').check();
        await page.keyboard.press('Escape');
        const pass = page.locator('li.plan-item[data-item-id="trk_ukpass"]');
        await pass.locator('.sx-add').click();
        const input = pass.locator('.sx-date input');
        await expect(input).toBeFocused();
        await input.evaluate(el => { el.value = '0002-06-15'; el.dispatchEvent(new Event('change', { bubbles: true })); });
        await expect(input, 'typing the first digit of a year briefly gives year 0002, which must not empty the field').toHaveValue('0002-06-15');
        expect(await page.evaluate(() => JSON.parse(localStorage.getItem('stepNotes') || '{}').trk_ukpass?.d), 'it is not saved').toBe('');
        await input.evaluate(el => { el.value = '2026-06-15'; el.dispatchEvent(new Event('change', { bubbles: true })); });
        await expect(input).toHaveValue('2026-06-15');
        expect(await page.evaluate(() => JSON.parse(localStorage.getItem('stepNotes')).trk_ukpass.d)).toBe('2026-06-15');
        await input.evaluate(el => { el.value = '1999-06-15'; el.dispatchEvent(new Event('change', { bubbles: true })); });
        await page.locator('h1').first().click();
        await expect(input, 'a date before 2000 is cleared once you leave the field').toHaveValue('');
        expect(await page.evaluate(() => JSON.parse(localStorage.getItem('stepNotes')).trk_ukpass.d)).toBe('');
      }
    });

    test('366. References keep only letters and numbers once typing finishes, and dates and references stay out of links and printouts', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openLinkedPlan(page, { goal: 'both', dl: 'needs_update', pass: 'needs_update' });
        const copyLink = async () => {
          await page.evaluate(() => { window._shareUrl = null; navigator.clipboard.writeText = async (text) => { window._shareUrl = text.split('\n').pop(); }; });
          await page.getByRole('button', { name: 'Copy link to this plan' }).click();
          await page.waitForFunction(() => window._shareUrl !== null);
          return page.evaluate(() => window._shareUrl);
        };
        const before = await copyLink();
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await page.locator('#setExtra_d').check();
        await page.locator('#setExtra_r').check();
        await page.keyboard.press('Escape');
        const pass = page.locator('li.plan-item[data-item-id="trk_ukpass"]');
        await pass.locator('.sx-add[title="Add reference"]').click();
        const ref = pass.locator('.sx-ref');
        await page.keyboard.type('px-12 34/ab<i>');
        await expect(ref, 'anything but letters and numbers is dropped, and letters become capitals').toHaveValue('PX1234ABI');
        await ref.fill('a'.repeat(30));
        expect((await ref.inputValue()).length, 'a reference is at most 20 characters').toBeLessThanOrEqual(20);
        await expect(pass.locator('.sx-fields'), 'the step itself carries no note about where it is kept').not.toContainText('Kept only');
        await expect(page.locator('label[for="setExtra_r"]'), 'the Settings choice says what a reference can hold').toContainText('Letters and numbers only.');
        await pass.locator('.sx-add[title="Add date"]').click();
        await pass.locator('.sx-date input').fill('2026-12-01');
        expect(await copyLink(), 'adding a date or reference does not change the link').toBe(before);
        await page.emulateMedia({ media: 'print' });
        await expect(pass.locator('.sx-fields'), 'dates and references are left out of printouts').toBeHidden();
        await expect(page.locator('#planContent .sx-add').first()).toBeHidden();
        await page.emulateMedia({ media: 'screen' });

        await page.evaluate(() => localStorage.setItem('stepNotes', JSON.stringify({ trk_ukpass: { r: '"><img src=x onerror=alert(1)>', d: '"><b>' }, '<b>x': { r: 'X' } })));
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await page.locator('#setExtra_r').uncheck();
        await page.locator('#setExtra_r').check();
        await page.keyboard.press('Escape');
        await expect(ref, 'a changed saved value is cleaned before it is shown').toHaveValue('IMGSRCXONERRORALERT1');
        await expect(pass.locator('.sx-date input')).toHaveValue('');
        await expect(page.locator('#planContent img, #planContent .sx-fields b')).toHaveCount(0);
      }
      await freshPage(page);
      {
        await openLinkedPlan(page, { goal: 'both', pass: 'needs_update' });
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await page.locator('#setExtra_r').check();
        await page.keyboard.press('Escape');
        const pass = page.locator('li.plan-item[data-item-id="trk_ukpass"]');
        await pass.locator('.sx-add[title="Add reference"]').click();
        const ref = pass.locator('.sx-ref');
        await ref.evaluate(el => { el.value = 'ab-1'; el.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, data: 'ab-1' })); });
        await expect(ref, 'nothing is changed mid-word').toHaveValue('ab-1');
        await ref.evaluate(el => el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'ab-1' })));
        await expect(ref).toHaveValue('AB1');
        expect(JSON.parse(await page.evaluate(() => localStorage.getItem('stepNotes')))).toEqual({ trk_ukpass: { r: 'AB1' } });
      }
    });

    test('367. The Documents tab gathers each step\'s documents in its own words, marks them in both places, and Go to lands just below the toolbar', async ({ page }) => {
      test.setTimeout(30000);
      {
        await openLinkedPlan(page, { goal: 'both', dl: 'needs_update', pass: 'needs_update' });
        const tab = page.locator('#docsInfoTab'), body = page.locator('#docsInfoBody');
        await expect(tab).toHaveText('Documents');
        await expect(page.locator('#planTabs .ptab-btn'), 'it sits between time and costs and the title tip').toHaveText(['Time and costs', 'Documents', 'Your title', 'Glossary']);
        await tab.click();
        await expect(body).toBeVisible();
        await expect(body.locator('p').first()).toHaveText('The documents your steps ask for, in one place. Marking one in a list here also marks it in its step.');
        const stepMarks = page.locator('li.plan-item[data-item-id="trk_ukpass"] .ev-list .step-state-btn');
        const marks = body.locator('.doc-mark');
        await expect(body.locator('.docs-h', { hasText: 'UK passport' })).toHaveCount(1);
        await expect(marks, 'every document the passport step lists is in the tab').toHaveCount(await stepMarks.count());
        expect(await marks.evaluateAll(ms => ms.map(m => m.dataset.mirror))).toEqual(await stepMarks.evaluateAll(bs => bs.map(b => b.dataset.trackId)));
        const bar = page.locator('#controlBarProgress');
        const total = (await bar.getAttribute('aria-valuetext')).match(/of (\d+)/)[1];
        const mark = marks.first();
        const inStep = stepMarks.first();
        await mark.click();
        await expect(inStep, 'marking a document in the tab marks it in its step').toHaveAttribute('data-state', '1');
        await expect(mark).toHaveAttribute('data-state', '1');
        await expect(mark).toBeFocused();
        await inStep.click();
        await expect(mark, 'and marking it in the step marks it in the tab').toHaveAttribute('data-state', '2');
        await expect(mark).toHaveAttribute('aria-label', /: Done\. Select to mark as not needed$/);
        await expect(bar, 'the copies in the tab are not counted as extra steps').toHaveAttribute('aria-valuetext', new RegExp(`of ${total} items`));
        await body.getByRole('button', { name: 'Go to UK passport' }).click();
        await expect(page.locator('#ssb_trk_ukpass')).toBeFocused();
        await page.locator('#docsInfoBox .tip-close').click();
        await expect(page.locator('#docsInfoBox')).toHaveCount(0);
        await page.locator('#hiddenTipsRow button').click();
        await expect(page.locator('#docsInfoTab'), 'Show hidden tips and tabs brings it back').toBeVisible();

        await openLinkedPlan(page, { goal: 'name', reg: 'ni', dl: 'needs_update' });
        await expect(page.locator('#docsInfoTab'), 'there is no tab when nothing needs gathering').toHaveCount(0);
        await openLinkedPlan(page, { goal: 'gender', pass: 'needs_update' });
        await page.locator('#docsInfoTab').click();
        await expect(body.locator('.docs-h'), 'a gender-only plan lists the passport documents').toHaveText(['UK passport']);
        await openLinkedPlan(page, { goal: 'name', dl: 'needs_update' });
        await expect(page.locator('#docsList .doc-mark'), 'a driving licence asks for fewer than three documents, so it has no list to mark').toHaveCount(0);
      }
      await freshPage(page);
      {
        await openLinkedPlan(page, { goal: 'name', emp: 'needs_update', dl: 'needs_update', pass: 'needs_update', srv: 'banks,utilities' });
        const body = page.locator('#docsList');
        const line = title => body.locator('.docs-group').filter({ has: page.locator('.docs-h', { hasText: title }) }).locator('.docs-line');
        const step = id => page.locator(`li.plan-item[data-item-id="${id}"]`);
        await expect(body.locator('.docs-h'), 'in the order of the plan').toHaveText(['Work, payroll, and volunteering', 'Services to update', 'Driving licence', 'UK passport']);
        await expect(body.locator('.doc-mark'), 'no tick boxes where a step has no list').toHaveCount(0);
        await expect(line('Work, payroll, and volunteering')).toHaveText('Your deed poll or statutory declaration.');
        await expect(step('trk_hr')).toContainText('once they have seen your deed poll or statutory declaration');
        await expect(line('Services to update')).toHaveText('Your deed poll or statutory declaration. If a bank asks for photo ID, a recent bill or letter that already shows your new name is often accepted instead.');
        await expect(step('trk_services_all')).toContainText('If a bank asks for photo ID, a recent bill or letter that already shows your new name is often accepted instead.');
        await expect(line('Driving licence')).toHaveText('Your deed poll or statutory declaration, and one other document that already shows your new name, issued after it.');
        await expect(step('trk_dvla')).toContainText('the DVLA asks for one other document that already shows your new name');
        await expect(line('UK passport')).toHaveText('Your deed poll or statutory declaration, and evidence that you use your new name, such as a bank statement, utility bill or payslip.');
        await expect(step('trk_ukpass')).toContainText('evidence that you use your new name, such as a bank statement, utility bill or payslip');
        await page.locator('#docsInfoTab').click();
        await body.getByRole('button', { name: 'Go to Driving licence' }).click();
        await expect(page.locator('#ssb_trk_dvla')).toBeFocused();

        await openLinkedPlan(page, { goal: 'name', srv: 'utilities,cra' });
        await expect(line('Services to update'), 'the photo ID sentence is only for banks').toHaveText('Your deed poll or statutory declaration.');
        await openLinkedPlan(page, { goal: 'gender', dl: 'needs_update' });
        await expect(line('Driving licence')).toHaveText('A deed poll, a statutory declaration or a GRC. With a deed poll or statutory declaration, also one document showing your name that was issued after it.');
        await openLinkedPlan(page, { goal: 'both', grc: 'updated', pass: 'needs_update' });
        await expect(line('UK passport')).toHaveText('Your GRC, or a birth certificate issued in your new gender with a letter explaining the change.');
        await openLinkedPlan(page, { goal: 'name', reg: 'ni', dl: 'needs_update' });
        await expect(page.locator('#docsInfoTab'), 'the plan only says what the DVA accepts for a gender marker change, so a name change in Northern Ireland has nothing to list').toHaveCount(0);
      }
      await freshPage(page);
      {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        for (const viewport of [{ width: 1100, height: 800 }, { width: 390, height: 700 }]) {
          await page.setViewportSize(viewport);
          await openLinkedPlan(page, { goal: 'name', emp: 'needs_update', dl: 'needs_update', pass: 'needs_update', srv: 'banks,utilities' });
          for (const [title, id, first] of [['Driving licence', 'trk_dvla', true], ['UK passport', 'trk_ukpass', false], ['Work, payroll, and volunteering', 'trk_hr', null]]) {
            await page.evaluate(() => window.scrollTo(0, 0));
            if (await page.locator('#docsInfoTab').getAttribute('aria-expanded') !== 'true') await page.locator('#docsInfoTab').click();
            await page.locator('#docsList').getByRole('button', { name: `Go to ${title}`, exact: true }).click();
            await expect(page.locator(`#ssb_${id}`)).toBeFocused();
            const item = page.locator(`li.plan-item[data-item-id="${id}"]`);
            const isFirst = first ?? await item.evaluate(li => li.closest('section').querySelector('li.plan-item') === li);
            const target = isFirst ? item.locator('xpath=ancestor::section[1]') : item;
            await expect.poll(async () => {
              const barBottom = (await page.locator('#controlBar').boundingBox()).y + (await page.locator('#controlBar').boundingBox()).height;
              const top = (await target.boundingBox()).y;
              return top - barBottom;
            }, { message: `${viewport.width}px, ${title}: lands just below the toolbar, with the ${isFirst ? 'step heading' : 'item'} in view` }).toBeGreaterThanOrEqual(4);
            const barBottom = (await page.locator('#controlBar').boundingBox()).y + (await page.locator('#controlBar').boundingBox()).height;
            const atEnd = await page.evaluate(() => Math.ceil(window.scrollY + window.innerHeight) >= document.documentElement.scrollHeight - 1);
            if (!atEnd) expect((await target.boundingBox()).y - barBottom, `${viewport.width}px, ${title}: not far below the toolbar either, unless the page cannot scroll further`).toBeLessThanOrEqual(40);
          }
        }
      }
    });

    test('368. The driving licence is the first step under Identity documents, with the shorter time when it is the only one there', async ({ page }) => {
      await openLinkedPlan(page, { goal: 'both', dl: 'needs_update', pass: 'needs_update', srv: 'banks' });
      const docs = page.locator('section.phase[data-phase-key="documents"]');
      await expect(docs.locator('h3')).toContainText('Identity documents');
      expect(await docs.locator('li.plan-item').evaluateAll(ls => ls.map(l => l.dataset.itemId))).toEqual(['trk_dvla', 'trk_ukpass']);
      await expect(docs.locator('.badge-time')).toContainText('3-10 weeks');
      expect(await page.locator('section.phase[data-phase-key="civic"] li.plan-item, section.phase[data-phase-key="main"] li.plan-item').evaluateAll(ls => ls.map(l => l.dataset.itemId)), 'the driving licence is no longer with the services').not.toContain('trk_dvla');

      await openLinkedPlan(page, { goal: 'name', reg: 'ni', dl: 'needs_update' });
      expect(await docs.locator('li.plan-item').evaluateAll(ls => ls.map(l => l.dataset.itemId))).toEqual(['trk_dva']);
      await expect(docs.locator('.badge-time'), 'a driving licence on its own keeps the shorter time').toContainText('1-3 weeks');
      await expect(page.locator('#planSummaryBody')).toContainText('most steps can be completed within 1-3 weeks');
    });

    test('369. Time and costs lists the dates added to steps, and the calendar file has them without reference numbers', async ({ page }) => {
      await page.clock.setFixedTime(new Date('2026-12-22T12:00:00'));
      await openLinkedPlan(page, { goal: 'both', dl: 'needs_update', pass: 'needs_update' });
      const dates = page.locator('#planDates');
      await expect(dates, 'nothing shows before dates are turned on').toBeHidden();
      const settings = async (on) => {
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        for (const id of ['#setExtra_d', '#setExtra_r']) await page.locator(id).setChecked(on);
        await page.keyboard.press('Escape');
      };
      await settings(true);
      await expect(dates, 'or before a date is added').toBeHidden();
      const pass = page.locator('li.plan-item[data-item-id="trk_ukpass"]'), dl = page.locator('li.plan-item[data-item-id="trk_dvla"]');
      await pass.locator('.sx-add[data-arg$=" d"]').click();
      await page.keyboard.press('Escape');
      await pass.locator('.sx-date input').fill('2026-11-24');
      await dl.locator('.sx-add[data-arg$=" d"]').click();
      await page.keyboard.press('Escape');
      await dl.locator('.sx-date input').fill('2026-12-12');
      await pass.locator('.sx-add[data-arg$=" r"]').click();
      await pass.locator('.sx-ref').fill('PX12345');
      await page.locator('#planSummaryTab').click();
      await expect(dates).toBeVisible();
      await expect(dates.locator('li'), 'oldest first, with how long ago and the timeframe where there is one').toHaveText(['UK passport: Tuesday 24 November 2026, 4 weeks ago. A bit longer than usual.', 'Driving licence: Saturday 12 December 2026, 10 days ago.']);
      await expect(dates).not.toContainText('PX12345');
      const [download] = await Promise.all([page.waitForEvent('download'), dates.getByRole('button', { name: 'Download calendar file' }).click()]);
      expect(download.suggestedFilename()).toBe('bemyself-dates.ics');
      const ics = require('fs').readFileSync(await download.path(), 'utf8');
      expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
      expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
      expect(ics).toContain('DTSTART;VALUE=DATE:20261124\r\nDTEND;VALUE=DATE:20261125\r\nSUMMARY:UK passport\r\n');
      expect(ics, 'a reminder when the usual 3 weeks end').toContain('DTSTART;VALUE=DATE:20261215\r\nDTEND;VALUE=DATE:20261216\r\nSUMMARY:UK passport: end of the usual timeframe\r\n');
      expect(ics.replace(/\r\n /g, ''), 'the reminder quotes the official timeframe').toContain('DESCRIPTION:HM Passport Office says you will usually get your passport within 3 weeks.');
      expect(ics).toContain('DTSTART;VALUE=DATE:20261212\r\nDTEND;VALUE=DATE:20261213\r\nSUMMARY:Driving licence\r\n');
      expect((ics.match(/BEGIN:VEVENT/g) || []).length, 'the driving licence has no official timeframe, so it gets no reminder').toBe(3);
      expect(ics, 'reference numbers never go in the file').not.toContain('PX12345');
      expect(ics.split('\r\n').every(l => l.length <= 75), 'long lines are folded as calendar apps expect').toBe(true);
      await page.emulateMedia({ media: 'print' });
      await expect(dates, 'dates stay out of printouts').toBeHidden();
      await page.emulateMedia({ media: 'screen' });
      await dl.locator('.sx-remove').first().click();
      await expect(dates.locator('li')).toHaveCount(1);
      await settings(false);
      await expect(dates, 'turning dates off hides the list').toBeHidden();
    });

    test('371. The buttons in the Documents tab, the dates and the status boxes stay readable on hover, in light and dark mode', async ({ page }) => {
      const contrast = loc => loc.evaluate(el => {
        const parse = c => c.match(/[\d.]+/g).map(Number);
        let bg = [255, 255, 255];
        for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c.length < 4 || c[3] > 0.5) { bg = c; break; } }
        const lum = ([r, g, b]) => [r, g, b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
        const a = lum(parse(getComputedStyle(el).color)), b = lum(bg);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      });
      const hovered = async (loc, min, what) => {
        await loc.scrollIntoViewIfNeeded();
        await loc.hover();
        await expect.poll(() => contrast(loc), { message: `${what}: its text still stands out from its background on hover` }).toBeGreaterThanOrEqual(min);
      };
      for (const scheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: scheme });
        await openLinkedPlan(page, { goal: 'both', dl: 'needs_update', pass: 'needs_update' });
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await page.locator('#setExtra_d').check();
        await page.keyboard.press('Escape');
        const pass = page.locator('li.plan-item[data-item-id="trk_ukpass"]');
        await pass.locator('.sx-add').click();
        await page.keyboard.press('Escape');
        await pass.locator('.sx-date input').fill('2026-12-01');
        await page.locator('#planSummaryTab').click();
        await hovered(page.locator('.plan-dates-btn'), 4.5, `${scheme}: Download calendar file`);
        await hovered(pass.locator('.sx-remove'), 4.5, `${scheme}: the ✕ that removes a date`);
        await hovered(page.locator('#ssb_trk_dvla'), 3, `${scheme}: an empty status box`);
        await page.locator('#docsInfoTab').click();
        await hovered(page.locator('.docs-go').first(), 4.5, `${scheme}: Go to`);
        await hovered(page.locator('.doc-mark').first(), 3, `${scheme}: a status box in the Documents tab`);
        await page.locator('.doc-mark').first().click();
        await hovered(page.locator('.doc-mark').first(), 3, `${scheme}: an in progress status box`);
        const bg = loc => loc.evaluate(el => getComputedStyle(el).backgroundColor);
        await expect.poll(async () => (await bg(page.locator('.doc-mark').first())) === (await bg(pass.locator('.ev-list .step-state-btn').first())), { message: 'a status box keeps its own colour on hover once it has a status' }).toBe(true);
        await freshPage(page);
      }
    });

    test('373. The Glossary tab explains only the words the plan uses, in the plan\'s own wording or quoted sources', async ({ page }) => {
      const terms = () => page.locator('#glossInfoBody .gloss dt').allTextContents();
      const def = term => page.locator('#glossInfoBody .gloss dt', { hasText: new RegExp(`^${term}$`) }).locator('xpath=following-sibling::dd[1]');
      await openLinkedPlan(page, { goal: 'name', emp: 'needs_update', dl: 'needs_update', pass: 'needs_update', srv: 'banks,utilities' });
      await expect(page.locator('#planTabs .ptab-btn')).toHaveText(['Time and costs', 'Documents', 'Your title', 'Glossary']);
      await page.locator('#glossInfoTab').click();
      await expect(page.locator('#glossInfoBody p').first()).toHaveText('Words and abbreviations used in your plan.');
      const england = await terms();
      expect([...england].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })), 'A to Z').toEqual(england);
      expect(england).toEqual(expect.arrayContaining(['Deed poll', 'DVLA', 'HMPO', 'Mx', 'Statutory declaration']));
      for (const term of ['CHI number', 'NRS', 'PVG scheme', 'GRONI', 'HCN', 'HSCNI', 'AccessNI', 'DVA', 'Disclosure Scotland', 'V5C', 'SAAS']) expect(england, `${term} is not used in this plan`).not.toContain(term);
      const planText = await page.locator('#planContent').evaluate(el => { const c = el.cloneNode(true); c.querySelector('#planTabs')?.remove(); return c.textContent + document.getElementById('titlesInfoBody').textContent; });
      const shown = { 'Deed poll': /deed poll/i, DVLA: /\bDVLA\b/, HMPO: /\bHMPO\b|HM Passport Office/, Mx: /\bMx\b/, 'Statutory declaration': /statutory declaration/i };
      for (const [term, re] of Object.entries(shown)) expect(planText, `${term} is listed because the plan uses it`).toMatch(re);
      await expect(def('Statutory declaration')).toHaveText('A formal statement signed in front of a solicitor, a magistrate, or a commissioner of oaths.');
      await expect(def('DVLA')).toHaveText('Driver and Vehicle Licensing Agency. It keeps the records of drivers in Great Britain and of vehicles across the UK.');
      await expect(def('HMPO')).toHaveText('HM Passport Office, which handles UK passport updates.');
      await expect(page.locator('li.plan-item[data-item-id="trk_ukpass"]')).toContainText('HM Passport Office (HMPO) handles UK passport updates.');
      const sources = fs.readFileSync(path.resolve('..', 'SOURCES.md'), 'utf8');
      for (const quote of ['maintaining accurate records for more than 53 million drivers in Great Britain and 48 million vehicles across the United Kingdom', 'HMRC is the UK\'s tax, payments and customs authority', 'The Disclosure and Barring Service helps employers make safer recruitment decisions', 'An eVisa is a digital record of: your identity and immigration status', 'UKVI is part of the Home Office']) expect(sources, 'the Glossary wording that is not already in the plan is quoted in SOURCES.md').toContain(quote);
      const text = await page.locator('#glossInfoBody').textContent();
      expect(text, 'no dashes').not.toMatch(/[\u2013\u2014]/);

      await openLinkedPlan(page, { goal: 'both', reg: 's', dl: 'needs_update', pass: 'needs_update', dbs: true });
      await page.locator('#glossInfoTab').click();
      const scotland = await terms();
      expect(scotland).toEqual(expect.arrayContaining(['CHI number', 'Disclosure Scotland', 'GRC', 'PVG scheme']));
      expect(scotland).not.toContain('GRONI');
      await expect(def('Statutory declaration'), 'Scotland gets the Scottish wording the plan uses').toHaveText('A sworn document witnessed by a notary public, Justice of the Peace, solicitor, or local councillor.');
      await expect(def('GRC')).toHaveText('Gender Recognition Certificate. The UK\'s legal route to having your gender legally recognised. It only ever recognises you as male or female.');

      await openLinkedPlan(page, { goal: 'gender', reg: 'ni', dl: 'needs_update' });
      await page.locator('#glossInfoTab').click();
      expect(await terms()).toEqual(expect.arrayContaining(['DVA', 'GRC']));
      await expect(def('DVA')).toHaveText('Driver &amp; Vehicle Agency. It handles driving licences in Northern Ireland, separately from the DVLA in Great Britain.'.replace('&amp;', '&'));
      await page.locator('#glossInfoBox .tip-close').click();
      await expect(page.locator('#glossInfoBox')).toHaveCount(0);
      expect(await page.evaluate(() => localStorage.getItem('glossInfoDismissed') ?? sessionStorage.getItem('glossInfoDismissed'))).toBe('1');
      await page.locator('#hiddenTipsRow button').click();
      await expect(page.locator('#glossInfoBox'), 'Show hidden tips and tabs brings it back').toBeVisible();
    });

  });

  test.describe('Accessibility & layout', () => {
    test('18. The Usage guide and About open from the footer and the toolbar and close with Close or a tap outside', async ({ page }) => {
      test.setTimeout(40000);
      {
        {
          const usageLink = page.locator('.footer-links').getByRole('button', { name: 'Usage guide' });
          const dlg = page.locator('#dlgUsage');
          await expect(dlg).toBeHidden();
          await usageLink.click();
          await expect(dlg).toBeVisible();
          await dlg.getByRole('button', { name: 'Close' }).click();
          await expect(dlg).toBeHidden();
          await usageLink.click();
          await page.mouse.click(5, 5);
          await expect(dlg).toBeHidden();
        }
        await freshPage(page);
        {
          const dlg = page.locator('#dlgUsage');
          await expect(page.locator('#helpBtn'), 'the start screen already has How do I use it?, so it has no ? as well').toBeHidden();
          await page.locator('#cbUsageBtn').click();
          await expect(dlg).toBeVisible();
          await dlg.locator('.dialog-close, [data-action="closeDialog"]').first().click();
          await expect(dlg).toBeHidden();
          await openWizard(page);
          await expect(page.locator('#cbUsageBtn')).toBeHidden();
          await page.locator('#helpBtn').click();
          await expect(dlg).toBeVisible();
        }
      }
      await freshPage(page);
      {
        const dlg = page.locator('#dlgAbout');
        await expect(dlg).toBeHidden();
        await page.locator('.footer-links').getByRole('button', { name: 'About' }).click();
        await expect(dlg).toBeVisible();
        const headings = ['What is this?', 'Who is it for?', 'What does it cover?', 'Is my information safe?', 'Can I use this offline?', 'How does it work?', 'Step-by-step or checklist?', 'Is this legal advice?', 'How do I save or share my plan?'];
        for (const h of headings) {
          await expect(dlg.getByRole('heading', { name: h })).toBeVisible();
        }
        await page.keyboard.press('Escape');
        await expect(dlg).toBeHidden();
      }
      await freshPage(page);
      {
        const aboutBtn = page.locator('#cbAboutBtn');
        const usageBtn = page.locator('#cbUsageBtn');
        await expect(aboutBtn).toBeVisible();
        await expect(usageBtn).toBeVisible();

        await aboutBtn.click();
        await expect(page.locator('#dlgAbout')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('#dlgAbout')).toBeHidden();

        await usageBtn.click();
        await expect(page.locator('#dlgUsage')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('#dlgUsage')).toBeHidden();

        await page.getByRole('button', { name: 'Start here' }).click();
        await expect(aboutBtn).toBeHidden();
        await expect(usageBtn).toBeHidden();
      }
    });

    test('19. Quick exit leaves on its button or two quick Esc presses, but not on slow presses, something in between, or Esc closing a note', async ({ page }) => {
      test.setTimeout(54000);
      {
        const dlg = page.locator('#dlgUsage');
        await page.locator('.footer-links').getByRole('button', { name: 'Usage guide' }).click();
        await page.keyboard.press('Escape');
        await expect(dlg).toBeHidden();
        await page.waitForTimeout(1200);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(200);
        await expect(page).not.toHaveURL(/google\.(co\.uk|com)|chrome-error:/);
        await page.keyboard.press('Escape');
        await expect(page).toHaveURL(/google\.(co\.uk|com)|chrome-error:/);
      }
      await freshPage(page);
      {
        await checkAgeGate(page);
        await page.locator('#panicBtn').click();
        await expect(page).toHaveURL(/google\.(co\.uk|com)|chrome-error:/);
      }
      await freshPage(page);
      {
        {
          await openWizard(page);
          await page.keyboard.press('Escape');
          await page.waitForTimeout(1200);
          await page.keyboard.press('Escape');
          await page.waitForTimeout(200);
          await expect(page).not.toHaveURL(/google\.(co\.uk|com)|chrome-error:/);
          await expect(page.locator('#wizardView')).toBeVisible();
        }
        await freshPage(page);
        {
          const dlg = page.locator('#dlgUsage');
          await page.locator('.footer-links').getByRole('button', { name: 'Usage guide' }).click();
          await expect(dlg).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(dlg).toBeHidden();
          await page.keyboard.press('Tab');
          await page.keyboard.press('Escape');
          await page.waitForTimeout(200);
          await expect(page, 'Esc, Tab, Esc is not two presses in a row').not.toHaveURL(/google\.(co\.uk|com)|chrome-error:/);

          await page.waitForTimeout(1100);
          await page.keyboard.press('Escape');
          await page.mouse.click(5, 5);
          await page.keyboard.press('Escape');
          await page.waitForTimeout(200);
          await expect(page, 'Esc, click, Esc is not two presses in a row either').not.toHaveURL(/google\.(co\.uk|com)|chrome-error:/);

          await page.waitForTimeout(1100);
          await page.locator('.footer-links').getByRole('button', { name: 'Usage guide' }).click();
          await expect(dlg).toBeVisible();
          await page.keyboard.press('Escape');
          await page.keyboard.press('Escape');
          await expect(page,
            'the Esc that closes a panel counts, so two presses still leave').toHaveURL(/google\.(co\.uk|com)|chrome-error:/);
        }
      }
      await freshPage(page);
      {
        await page.locator('.footer-links').getByRole('button', { name: 'Usage guide' }).click();
        const guide = page.locator('#dlgUsage'), pop = page.locator('#cnPop');
        await guide.locator('.community-note').click();
        await expect(pop).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(pop).toBeHidden();
        await expect(guide, 'the first Escape only closes the note').toBeVisible();
        await page.keyboard.press('Escape');
        await expect(guide, 'the next Escape closes the guide').toBeHidden();
        await expect(page).not.toHaveURL(/google\.(co\.uk|com)|chrome-error:/);

        await openLinkedPlan(page, { goal: 'both', dl: 'needs_update', pass: 'needs_update' });
        await page.locator('#planView .community-note:visible').first().click();
        await expect(pop).toBeVisible();
        await page.keyboard.press('Escape');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(200);
        await expect(page, 'closing a note does not count towards quick exit').not.toHaveURL(/google\.(co\.uk|com)|chrome-error:/);
        await expect(page.locator('#planView')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page, 'the next two presses still leave').toHaveURL(/google\.(co\.uk|com)|chrome-error:/);
      }
    });

    test('19b. The ? and / shortcut opens the usage guide, never while typing or with Ctrl, and can be turned off', async ({ page }) => {
      test.setTimeout(46000);
      {
        {
          const dlg = page.locator('#dlgUsage');
          await expect(dlg).toBeHidden();
          await page.keyboard.press('?');
          await expect(dlg).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(dlg).toBeHidden();

          await openChecklist(page);
          await page.locator('#chkGoalName').focus();
          await page.keyboard.press('?');
          await expect(dlg).toBeVisible();
        }
        await freshPage(page);
        {
          const dlg = page.locator('#dlgUsage');
          await page.keyboard.press('Control+Shift+Slash');
          await page.keyboard.press('Control+Slash');
          await page.waitForTimeout(200);
          await expect(dlg, 'a shortcut with Ctrl, Alt or Cmd belongs to the browser or the system').toBeHidden();
          await page.keyboard.press('Shift+Slash');
          await expect(dlg).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(dlg).toBeHidden();
          await page.keyboard.press('Slash');
          await expect(dlg, 'no Shift needed').toBeVisible();
          await page.keyboard.press('Escape');

          await page.evaluate(() => document.body.appendChild(document.createElement('textarea')).focus());
          await page.keyboard.press('Slash');
          await page.waitForTimeout(200);
          await expect(dlg, 'typing / in a text field types it').toBeHidden();
          await expect(page.locator('body > textarea')).toHaveValue('/');
        }
        await freshPage(page);
        {
          await page.locator('#dlgUsage').evaluate(d => d.showModal());
          await expect(page.locator('#dlgUsage .legend-toolbar').first(),
            'on UK and US keyboards a question mark needs Shift, so / alone works too')
            .toContainText('pressing / or typing a question mark (?)');
          await expect(page.locator('#dlgUsage .shortcut-table')).toContainText('/ or ?');
        }
      }
      await freshPage(page);
      {
        const guide = page.locator('#dlgUsage');
        await page.locator('body').click({ position: { x: 5, y: 5 } });
        await page.keyboard.press('/');
        await expect(guide).toBeVisible();
        const settings = page.locator('#dlgSettings');
        await guide.getByRole('button', { name: 'Settings' }).click();
        await expect(guide, 'the guide points to Settings and hands over to it').toBeHidden();
        const toggle = settings.getByLabel(/Open the usage guide when I press/);
        await expect(toggle).toBeChecked();
        await toggle.uncheck();
        expect(await page.evaluate(() => localStorage.getItem('shortcutsEnabled'))).toBe('0');
        await settings.getByRole('button', { name: 'Close' }).click();
        await page.keyboard.press('/');
        await page.keyboard.press('Shift+?');
        await expect(guide, 'with the shortcut off, / and ? do nothing').toBeHidden();

        await reloadUntil(page, () => page.evaluate(() => localStorage.getItem('shortcutsEnabled') === '0'));
        await page.keyboard.press('/');
        await expect(guide, 'the choice is kept after a reload').toBeHidden();
        await page.locator('#settingsBtn').click();
        await expect(toggle).not.toBeChecked();
        await toggle.check();

        const input = page.locator('#offlineLinkInput');
        await input.focus();
        await page.keyboard.type('a/b?');
        await expect(input, 'a shortcut must never swallow typing').toHaveValue('a/b?');
        await page.locator('#dlgSettings .dialog-body').focus();
        await page.keyboard.press('/');
        await expect(guide, 'a shortcut does not open a second panel over an open one').toBeHidden();
        await expect(settings).toBeVisible();
      }
    });

    test('21. Theme choice in Settings', async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'light' });
      await reloadUntil(page, () => page.locator('#startView').isVisible());
      await page.locator('#settingsBtn').click();
      const settings = page.locator('#dlgSettings');
      await expect(settings.getByLabel('Match my device'), 'with nothing chosen, the theme follows the device').toBeChecked();
      await settings.getByLabel('Dark').check();
      expect(await page.evaluate(() => [document.documentElement.getAttribute('data-theme'), localStorage.getItem('theme')])).toEqual(['dark', 'dark']);
      await reloadUntil(page, () => page.evaluate(() => document.documentElement.getAttribute('data-theme') === 'dark'));
      await page.locator('#settingsBtn').click();
      await expect(settings.getByLabel('Dark'), 'the choice is kept after a reload').toBeChecked();
      await settings.getByLabel('Light').check();
      expect(await page.evaluate(() => [document.documentElement.getAttribute('data-theme'), localStorage.getItem('theme')])).toEqual(['light', 'light']);
      await settings.getByLabel('Match my device').check();
      expect(await page.evaluate(() => localStorage.getItem('theme')), 'matching the device saves nothing').toBeNull();
      await page.emulateMedia({ colorScheme: 'dark' });
      await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'it follows the device when the device changes').toBe('dark');
    });

    test('35-40. Accessibility / WCAG checks', async ({ page }) => {
      await page.locator('.footer-links').getByRole('button', { name: 'Usage guide' }).click();
      const table = page.locator('.shortcut-table');
      await expect(table.locator('thead th[scope="col"]')).toHaveCount(2);
      const controlBar = page.locator('#controlBar');
      await expect(controlBar).toHaveAttribute('role', 'region');
      await page.keyboard.press('Escape');
      await openChecklist(page);
      await page.getByRole('button', { name: 'Show my plan' }).click();
      await expect(page.locator('#ubMakeChangesBtn')).toHaveAttribute('aria-label', 'Edit plan');
      await expect(page.locator('svg.cc-icon[role="img"]')).toHaveCount(4);
    });

    test('337. Documents in a step list sit close together without touching, on a phone and a computer', async ({ page }) => {
      await openChecklist(page);
      await page.getByRole('button', { name: 'Show my plan' }).click();
      for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const gaps = await page.locator('li.plan-item[data-item-id="trk_ukpass"] .svc-sub-ul').evaluate(ul => {
          const rows = [...ul.querySelectorAll('.svc-sub-li')];
          const r = rows.map(li => li.getBoundingClientRect());
          const tops = [...new Set(r.map(x => Math.round(x.top)))].sort((a, b) => a - b);
          const out = [];
          for (let i = 1; i < tops.length; i++) {
            const above = r.filter(x => Math.round(x.top) === tops[i - 1]);
            out.push(Math.round(tops[i] - Math.max(...above.map(x => x.bottom))));
          }
          return { out, margin: getComputedStyle(rows[0]).marginBottom, lh: parseFloat(getComputedStyle(rows[0].querySelector('.svc-sub-label')).lineHeight) / parseFloat(getComputedStyle(rows[0].querySelector('.svc-sub-label')).fontSize) };
        });
        expect(gaps.margin, 'the step list margin does not apply to documents').toBe('0px');
        expect(gaps.out.length, `${width}px has more than one row`).toBeGreaterThan(0);
        for (const g of gaps.out) {
          expect(g, `${width}px: rows are not cramped`).toBeGreaterThanOrEqual(8);
          expect(g, `${width}px: rows are not spread out`).toBeLessThanOrEqual(16);
        }
        expect(gaps.lh, 'a label that wraps keeps its lines together').toBeLessThan(1.6);
      }
    });

    test('338. Button names in the panels are bold, the Disclaimer has a Continue button, and Settings links to the offline part of About', async ({ page, browser }) => {
      const loose = await page.evaluate(() => {
        const names = ['Start here', 'Show my plan', 'Copy link', 'Print', 'Reset progress', 'New plan', 'Edit plan', 'Switch view', 'Change order', 'Load plan', 'Download this page', 'Delete all saved data', 'Quick exit', 'Back to start', 'Continue my plan', 'Open plan'];
        const out = [];
        document.querySelectorAll('dialog .dialog-body').forEach(body => {
          const walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
          for (let n = walk.nextNode(); n; n = walk.nextNode()) {
            const el = n.parentElement;
            if (el.closest('strong, b, button, a, h3, td, kbd')) continue;
            names.forEach(name => { if (n.textContent.includes(name)) out.push(`${body.closest('dialog').id}: ${name}`); });
          }
        });
        return out;
      });
      expect(loose, 'every button name mentioned in a panel is bold').toEqual([]);

      const ctx = await browser.newContext();
      const fresh = await ctx.newPage();
      try {
        await fresh.goto(filePath);
        const disclaimer = fresh.locator('#dlgDisclaimer');
        await expect(disclaimer, 'a first visit opens the disclaimer').toBeVisible();
        const cont = disclaimer.getByRole('button', { name: 'Continue', exact: true });
        await expect(cont).toBeVisible();
        const placed = await cont.evaluate(b => {
          const p = b.closest('p'), r = b.getBoundingClientRect(), pr = p.getBoundingClientRect();
          return { before: p.previousElementSibling.textContent, weight: getComputedStyle(b).fontWeight, offCentre: Math.abs((r.left + r.right) / 2 - (pr.left + pr.right) / 2) };
        });
        expect(placed.before, 'it comes straight after the first sentence').toContain('opens automatically on your first visit');
        expect(placed.weight).toBe('700');
        expect(placed.offCentre, 'it is centred').toBeLessThan(2);
        await cont.click();
        await expect(disclaimer).toBeHidden();
        await expect.poll(() => fresh.evaluate(() => localStorage.getItem('disclaimerSeen')), { message: 'Continue counts as seeing the disclaimer, once the close event has run' }).toBe('1');
      } finally {
        await ctx.close();
      }

      await page.evaluate(() => document.getElementById('offlineDownloadWrap').classList.remove('hidden'));
      await page.locator('#settingsBtn').click();
      const settings = page.locator('#dlgSettings');
      await settings.locator('#offlineDownloadWrap').getByRole('button', { name: 'About', exact: true }).click();
      await expect(settings).toBeHidden();
      const about = page.locator('#dlgAbout');
      await expect(about).toBeVisible();
      await expect(about.locator('#aboutOffline'), 'About opens at the part on using it offline').toBeInViewport();
      const at = await about.evaluate(d => {
        const body = d.querySelector('.dialog-body');
        return { gap: d.querySelector('#aboutOffline').getBoundingClientRect().top - body.getBoundingClientRect().top, scrolled: body.scrollTop, atEnd: body.scrollTop + body.clientHeight >= body.scrollHeight - 1 };
      });
      expect(at.scrolled, 'About is scrolled down to it').toBeGreaterThan(0);
      expect(at.gap < 40 || at.atEnd, 'its heading is at the top, or About is scrolled as far as it goes').toBe(true);
    });

    test('339. The Disclaimer shows Continue only when it opens by itself, not when opened from the footer', async ({ page }) => {
      const disclaimer = page.locator('#dlgDisclaimer');
      const cont = disclaimer.getByRole('button', { name: 'Continue', exact: true });
      await page.locator('footer').getByRole('button', { name: 'Disclaimer' }).click();
      await expect(disclaimer).toBeVisible();
      await expect(cont, 'opened from the footer, it is closed with ✕ like the other panels').toBeHidden();
      await disclaimer.getByRole('button', { name: 'Close' }).click();
      await expect(disclaimer).toBeHidden();

      await openChecklist(page);
      await page.getByRole('button', { name: 'Show my plan' }).click();
      await page.locator('#ubRestartBtn').click();
      await page.getByRole('button', { name: /Confirm/ }).click();
      await expect(disclaimer, 'New plan opens it by itself').toBeVisible();
      await expect(cont).toBeVisible();
      await cont.click();
      await expect(disclaimer).toBeHidden();

      await page.locator('footer').getByRole('button', { name: 'Disclaimer' }).click();
      await expect(disclaimer).toBeVisible();
      await expect(cont, 'and it is hidden again the next time it is opened from the footer').toBeHidden();
    });

    test('330. Your next step and the step time sit as tabs in the corners of the step', async ({ page }) => {
      test.setTimeout(20000);
      {
        await page.setViewportSize({ width: 390, height: 844 });
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const phases = page.locator('#planContent > .phase[data-phase-key]');
        const first = phases.first();
        const badge = first.locator('.badge-next');
        await expect(badge).toHaveText('Your next step');
        await expect(first).toHaveClass(/\bis-next\b/);
        await expect(page.locator('#planContent .phase.is-next'), 'only one step is marked').toHaveCount(1);
        const look = await first.evaluate(ph => {
          const b = ph.querySelector('.badge-next'), cs = getComputedStyle(ph), bs = getComputedStyle(b);
          const pr = ph.getBoundingClientRect(), br = b.getBoundingClientRect();
          const item = ph.querySelector('li.plan-item'), tick = item.querySelector('.step-state-btn'), body = item.querySelector('.item-body .tmpl-desc');
          return {
            border: cs.borderLeftColor, badgeBg: bs.backgroundColor, badgeColour: bs.color, shadow: cs.boxShadow,
            topGap: Math.round(br.top - pr.top), leftGap: Math.round(br.left - pr.left - parseFloat(cs.borderLeftWidth)),
            tickLeft: Math.round(tick.getBoundingClientRect().left), textLeft: Math.round(body.getBoundingClientRect().left),
            padLeft: cs.paddingLeft,
          };
        });
        expect(look.badgeBg, 'the tab takes the colour of the step border').toBe(look.border);
        expect(look.badgeColour, 'black text on the light blue').toBe('rgb(0, 0, 0)');
        expect(look.shadow, 'the step gets a top edge in its colour').toContain(look.border);
        expect(look.topGap, 'the tab sits in the top corner').toBe(0);
        expect(look.leftGap, 'the tab meets the left border').toBe(0);
        expect(look.textLeft, 'the step text lines up with the tick box').toBe(look.tickLeft);
        expect(look.padLeft, 'step sections use less side padding on a phone').toBe('14px');

        const btns = first.locator('.step-state-btn[data-track-id]');
        for (let i = 0; i < await btns.count(); i++) { await btns.nth(i).click(); await btns.nth(i).click(); }
        const second = phases.nth(1);
        await expect(second.locator('.badge-next')).toHaveText('Your next step');
        await expect(first).not.toHaveClass(/\bis-next\b/);
        const purple = await page.evaluate(() => {
          const d = document.createElement('section'); d.className = 'phase phase-3'; d.dataset.phaseKey = 'x';
          const b = document.createElement('span'); b.className = 'badge-next'; d.appendChild(b); document.body.appendChild(d);
          const c = getComputedStyle(b).color; d.remove(); return c;
        });
        expect(purple, 'white text on the dark purple in light mode').toBe('rgb(255, 255, 255)');

        const lines = await second.locator('li.plan-item').evaluateAll(els => els.map(el => getComputedStyle(el).borderTopStyle));
        if (lines.length > 1) expect(lines.slice(1).every(v => v === 'solid'), 'a line separates the items in a step').toBe(true);
        expect(lines[0], 'no line above the first item').toBe('none');
        const pulse = await page.evaluate(() => [...document.styleSheets].flatMap(sh => [...sh.cssRules]).map(r => r.cssText).join(' '));
        expect(pulse, 'the pulse takes the step colour').toMatch(/nextStepPulse[\s\S]*outline-color: ?var\(--pc, ?var\(--primary\)\)/);
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const steps = page.locator('#planView section.phase[data-phase-key]');
        await expect(steps.first()).toBeVisible();
        await expect(page.locator('#planView .phase-header .badge-time'), 'the time is no longer inside the step header').toHaveCount(0);
        const measure = () => steps.evaluateAll(els => els.filter(e => e.offsetParent).map(e => {
          const s = e.getBoundingClientRect(), t = e.querySelector('h3').getBoundingClientRect(), b = e.querySelector('.phase-tabs > .badge-time').getBoundingClientRect();
          const n = e.querySelector('.badge-next')?.getBoundingClientRect();
          return { name: e.querySelector('h3').textContent, barBottom: s.top + parseFloat(getComputedStyle(e).borderTopWidth) + (e.classList.contains('is-next') ? 4 : 0), stepTop: s.top, stepRight: s.right, titleTop: t.top, titleBottom: t.bottom, titleRight: t.right, badgeLeft: b.left, badgeRight: b.right, badgeTop: b.top, badgeBottom: b.bottom, nextRight: n ? n.right : null, nextTop: n ? n.top : null, nextBottom: n ? n.bottom : null };
        }));
        for (const width of [1280, 320]) {
          await page.setViewportSize({ width, height: 800 });
          await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished.catch(() => {}))));
          const all = await measure();
          expect(all.length, 'the plan has steps to check').toBeGreaterThan(1);
          for (const s of all) {
            expect(Math.abs(s.badgeTop - s.barBottom), `${s.name} at ${width}px: the time sits right under the step's top border, and under the highlight bar on the next step, so neither cuts into it`).toBeLessThanOrEqual(0.5);
            expect(Math.abs(s.badgeRight - s.stepRight), `${s.name} at ${width}px: the time touches the right edge of the step`).toBeLessThanOrEqual(1.5);
            const clear = s.titleTop >= s.badgeBottom || s.titleRight <= s.badgeLeft;
            expect(clear, `${s.name} at ${width}px: the time does not overlap the step name`).toBe(true);
            if (s.nextRight !== null) {
              expect(Math.abs(s.nextTop - s.stepTop), `${s.name} at ${width}px: "Your next step" stays in the top left corner, with the time beside it`).toBeLessThanOrEqual(0.5);
              const nextClear = s.nextRight <= s.badgeLeft || s.nextTop >= s.badgeBottom;
              expect(nextClear, `${s.name} at ${width}px: the time does not overlap the "Your next step" tab`).toBe(true);
            }
          }
        }
      }
    });

    test('331. The next step tab fades out of a finished step as its item folds, then slides into the next one, and stays still with reduced motion', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.setViewportSize({ width: 1280, height: 900 });
      await openChecklist(page);
      await page.getByRole('button', { name: 'Show my plan' }).click();
      const phases = page.locator('#planContent > .phase[data-phase-key]');
      const first = phases.first(), second = phases.nth(1);
      await expect.poll(() => first.locator('li.plan-item .item-body').first().evaluate(el => getComputedStyle(el).marginTop), { message: 'more room under the item title on a wider screen' }).toBe('12px');
      await expect(first.locator('.badge-next'), 'the first tab appears without animating').not.toHaveClass(/tab-in/);
      const btns = first.locator('.step-state-btn[data-track-id]');
      const count = await btns.count();
      for (let i = 0; i < count; i++) { await btns.nth(i).click(); await btns.nth(i).click(); }
      await expect(first.locator('.badge-next.tab-out'), 'the old tab leaves').toHaveCount(1);
      await expect(first.locator('.badge-next.tab-out')).toHaveAttribute('aria-hidden', 'true');
      await expect(second.locator('.badge-next.tab-in'), 'the new tab arrives').toHaveCount(1);
      expect(await first.evaluate(el => el.style.getPropertyValue('--next-delay')), 'it leaves as the finished item folds').toBe('700ms');
      expect(await second.evaluate(el => el.style.getPropertyValue('--next-delay')), 'and arrives once the fold is over').toBe('1000ms');
      await expect(first.locator('.badge-next'), 'the old tab is removed when it has gone').toHaveCount(0, { timeout: 4000 });
      await expect(second.locator('.badge-next'), 'the new tab settles').not.toHaveClass(/tab-in/, { timeout: 4000 });

      await page.emulateMedia({ reducedMotion: 'reduce' });
      const btns2 = second.locator('.step-state-btn[data-track-id]');
      for (let i = 0; i < await btns2.count(); i++) { await btns2.nth(i).click(); await btns2.nth(i).click(); }
      await expect(phases.nth(2).locator('.badge-next')).toHaveText('Your next step');
      await expect(phases.nth(2).locator('.badge-next'), 'no animation with reduced motion').not.toHaveClass(/tab-in/);
      await expect(second.locator('.badge-next'), 'the old tab goes at once').toHaveCount(0);

      await page.setViewportSize({ width: 390, height: 844 });
      await expect.poll(() => phases.nth(2).locator('li.plan-item .item-body').first().evaluate(el => getComputedStyle(el).marginTop), { message: 'a phone keeps the tighter gap' }).toBe('4px');
    });

    test('56. Footer link order', async ({ page }) => {
      await expect(page.locator('a[href="#"]'), 'a control that opens a panel is a button, not a link to nowhere').toHaveCount(0);
      const links = page.locator('.footer-links button');
      await expect(links).toHaveCount(6);
      await expect(links.nth(0)).toHaveText('About');
      await expect(links.nth(1)).toHaveText('Privacy');
      await expect(links.nth(2)).toHaveText('Settings');
      await expect(links.nth(3)).toHaveText('Usage guide');
      await expect(links.nth(4)).toHaveText('Support & feedback');
      await expect(links.nth(5)).toHaveText('Disclaimer');
    });

    test('60. The toolbar fits its rows on a phone, and the plan buttons collapse into the Plan menu only when they do not fit', async ({ page }) => {
      test.setTimeout(30000);
      {
        await page.setViewportSize({ width: 412, height: 915 });

        const leftTopStart = await page.locator('#cbLeftGroup').evaluate(el => el.getBoundingClientRect().top);
        const rightTopStart = await page.locator('#cbRightGroup').evaluate(el => el.getBoundingClientRect().top);
        expect(leftTopStart).toBeGreaterThan(rightTopStart + 5);
        const leftBoxStart = await page.locator('#cbLeftGroup').evaluate(el => el.getBoundingClientRect());
        const aboutBoxStart = await page.locator('#cbAboutBtn').evaluate(el => el.getBoundingClientRect());
        expect(aboutBoxStart.left).toBeGreaterThan(leftBoxStart.left + 5);

        await openWizard(page);
        const leftTopWizard = await page.locator('#cbLeftGroup').evaluate(el => el.getBoundingClientRect().top);
        const rightTopWizard = await page.locator('#cbRightGroup').evaluate(el => el.getBoundingClientRect().top);
        expect(Math.abs(leftTopWizard - rightTopWizard)).toBeLessThan(5);

        await page.goto(filePath);
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const leftTopPlan = await page.locator('#cbLeftGroup').evaluate(el => el.getBoundingClientRect().top);
        const rightTopPlan = await page.locator('#cbRightGroup').evaluate(el => el.getBoundingClientRect().top);
        await expect(page.locator('#planMenuBtn'), 'the plan buttons do not fit on one row at this width, so they collapse into the Plan menu').toBeVisible();
        expect(Math.abs(leftTopPlan - rightTopPlan), 'with the Plan menu, the toolbar fits on one row').toBeLessThan(5);
      }
      await freshPage(page);
      {
        await openMultiPhasePlan(page);
        await enableReorder(page);
        const workPhase = page.locator('.phase[data-phase-key="work"]');
        await workPhase.locator('li.plan-item').first().locator('.item-move-group .tmpl-move-down').click();
        await expect(page.locator('#resetOrderBtn')).toBeAttached();
        for (const width of [320, 360, 390]) {
          await page.setViewportSize({ width, height: 800 });
          await page.evaluate(() => window.scrollTo(0, 0));
          await expect(page.locator('#planMenuBtn'), `${width}px: the plan buttons do not fit, so the menu appears`).toBeVisible();
          if (await page.locator('#planMenuBtn').getAttribute('aria-expanded') === 'true') await page.locator('#planMenuBtn').click();
          const bar = await page.evaluate(() => {
            const card = document.getElementById('controlBarCard').getBoundingClientRect();
            return Array.from(document.querySelectorAll('#controlBarButtons .ub-icon-btn')).filter(b => b.offsetParent).map(b => {
              const r = b.getBoundingClientRect();
              return { id: b.id, top: Math.round(r.top), inside: r.left >= card.left - 0.5 && r.right <= card.right + 0.5, w: r.width, h: r.height };
            });
          });
          expect(bar.map(b => b.id), `${width}px`).toEqual(expect.arrayContaining(['planMenuBtn', 'helpBtn', 'settingsBtn', 'panicBtn']));
          expect(bar.filter(b => b.id === 'ubRestartBtn'), `${width}px: plan buttons are in the closed menu`).toEqual([]);
          expect(new Set(bar.map(b => b.top)).size, `${width}px: one toolbar row`).toBe(1);
          for (const b of bar) {
            expect(b.inside, `${b.id} at ${width}px was squashed or cut off by the toolbar`).toBe(true);
            expect(b.w, `${b.id} at ${width}px`).toBeGreaterThanOrEqual(44);
            expect(b.h, `${b.id} at ${width}px`).toBeGreaterThanOrEqual(44);
          }
          await page.locator('#planMenuBtn').click();
          const items = await page.evaluate(() => Array.from(document.querySelectorAll('#cbPlanActions .ub-icon-btn')).filter(b => b.offsetParent).map(b => {
            const r = b.getBoundingClientRect();
            return { id: b.id || b.getAttribute('aria-label'), onScreen: r.left >= 0 && r.right <= window.innerWidth, w: r.width, h: r.height };
          }));
          expect(items.length, `${width}px: New plan, Edit plan, Reset progress, Change order, Copy link and Print`).toBe(6);
          for (const b of items) {
            expect(b.onScreen, `${b.id} at ${width}px runs off the screen`).toBe(true);
            expect(b.h, `${b.id} at ${width}px`).toBeGreaterThanOrEqual(44);
          }
          await page.locator('#planMenuBtn').click();
        }
      }
      await freshPage(page);
      {
        await page.setViewportSize({ width: 1000, height: 900 });
        await openMultiPhasePlan(page);
        await expect(page.locator('#planMenuBtn')).toBeHidden();
        await expect(page.locator('#ubRestartBtn')).toBeVisible();
        await expect(page.locator('#shareBtn')).toBeVisible();
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(page.locator('#planMenuBtn')).toBeVisible();
        await expect(page.locator('#planMenuBtn')).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator('#ubRestartBtn')).toBeHidden();
        await page.setViewportSize({ width: 1000, height: 900 });
        await expect(page.locator('#planMenuBtn'), 'widening the screen brings the buttons back').toBeHidden();
        await expect(page.locator('#ubRestartBtn')).toBeVisible();
        await page.locator('#ubMakeChangesBtn').click();
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(page.locator('#planMenuBtn'), 'the menu is only for the plan buttons').toBeHidden();
      }
    });

    test('70. Printing shows every step in full, where each link goes and the disclaimer footer, with nothing that only works on screen', async ({ page }) => {
      test.setTimeout(50000);
      {
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('#planView')).toBeVisible();
        const footer = page.locator('#planPrintFooter');
        await expect(footer).toBeHidden();
        const expectedDate = await page.evaluate(() => {
          const now = new Date();
          const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
          return `${now.getDate()} ${months[now.getMonth()]} ${now.getFullYear()}`;
        });
        await expect(page.locator('#planGeneratedDate')).toHaveText(expectedDate);
        await page.emulateMedia({ media: 'print' });
        await expect(footer).toBeVisible();
        await expect(footer).toContainText('General guidance only, not legal advice.');
        await expect(footer).toContainText(expectedDate);
        await page.emulateMedia({ media: 'screen' });
        await expect(footer).toBeHidden();
      }
      await freshPage(page);
      {
        await openMultiPhasePlan(page);
        const screenWords = await page.evaluate(() => document.body.innerText.split(/\s+/).length);
        await page.emulateMedia({ media: 'print' });
        const printWords = await page.evaluate(() => document.body.innerText.split(/\s+/).length);
        expect(printWords).toBeGreaterThan(screenWords * 1.5);
        const probe = await page.evaluate(() => {
          const d = [...document.querySelectorAll('#planContent details.tmpl-details')].find(x => !x.open);
          if (!d) return null;
          const body = d.querySelector('.details-body').cloneNode(true);
          body.querySelectorAll('.tmpl-badges').forEach(b => b.remove());
          return body.textContent.trim().split(/\s+/).slice(3, 11).join(' ');
        });
        expect(probe).toBeTruthy();
        expect(await page.evaluate(() => document.body.innerText)).toContain(probe);
        await page.emulateMedia({ media: 'screen' });
        const stillOpen = await page.locator('#planContent details[open]').count();
        expect(stillOpen).toBeLessThanOrEqual(1);
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const first = page.locator('#planContent .links').first();
        const href = await first.getAttribute('href');

        await page.emulateMedia({ media: 'screen' });
        expect(await first.evaluate(a => getComputedStyle(a, '::after').content))
          .toContain('opens in a new tab');

        await page.emulateMedia({ media: 'print' });
        const printed = await first.evaluate(a => getComputedStyle(a, '::after').content);
        expect(printed).toContain(href);

        await page.evaluate(() => document.querySelectorAll('#planContent details').forEach(d => { d.open = true; }));
        const overflowing = await page.evaluate(() =>
          [...document.querySelectorAll('#planContent .details-body, #planContent .phase')]
            .filter(d => d.scrollWidth > d.clientWidth + 1).length);
        expect(overflowing, "long URLs must not push a step's box off the page").toBe(0);

        const chrome = await page.evaluate(() => {
          const shown = (el) => {
            const s = getComputedStyle(el);
            if (s.display === 'none' || s.visibility === 'hidden') return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          };
          const count = (sel) => [...document.querySelectorAll(sel)].filter(shown).length;
          return {
            tip: count('#trackTipBox'), dismiss: count('#planSummaryBox button'),
            move: count('.item-move-btn'), drag: count('.item-drag-handle'),
            status: count('.step-state-btn'), footer: count('.plan-print-footer'),
          };
        });
        expect(chrome.tip, 'nothing you could only click belongs on paper').toBe(0);
        expect(chrome.dismiss).toBe(0);
        expect(chrome.move).toBe(0);
        expect(chrome.drag).toBe(0);
        expect(chrome.status,
          'the status boxes stay: on paper they are something to tick by hand').toBeGreaterThan(0);
        expect(chrome.footer).toBe(1);

        const layout = await page.evaluate(() => {
          const g = getComputedStyle;
          return {
            linkDisplay: g(document.querySelector('#planContent .links')).display,
            headerBreakAfter: g(document.querySelector('#planContent .phase-header')).breakAfter,
            itemBreakInside: g(document.querySelector('#planView li.plan-item')).breakInside,
          };
        });
        expect(layout.linkDisplay,
          'each link gets its own line, and a step heading is never left at the foot of a page').toBe('block');
        expect(layout.headerBreakAfter).toBe('avoid');
        expect(layout.itemBreakInside).toBe('avoid');
        await page.emulateMedia({ media: 'screen' });
      }
      await freshPage(page);
      {
        await openChecklist(page);
        await page.locator('#chkGoalGender').uncheck();
        await page.locator('#chkSvcBanks').check();
        await page.locator('#chkSvcUtilities').check();
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const services = page.locator('li.plan-item[data-item-id="trk_services_all"]');
        await services.locator('.step-state-btn[data-svc-parent]').first().click();
        await services.locator('.step-state-btn[data-svc-parent]').first().click();
        await expect(services.locator('.item-body'), 'one service done does not fold the whole list').toBeVisible();
        const step = page.locator('li.plan-item[data-item-id="trk_ukpass"]');
        await step.locator('.item-header .step-state-btn').click();
        await step.locator('.item-header .step-state-btn').click();
        await expect(step.locator('.item-body')).toBeHidden();
        await page.emulateMedia({ media: 'print' });
        await expect(step.locator('.item-body'), 'printed plans show every step in full').toBeVisible();
        await expect(step.locator('.item-fold-btn')).toBeHidden();
      }
      await freshPage(page);
      {
        await openLinkedPlan(page, { goal: 'both', dl: 'needs_update', pass: 'needs_update' });
        await page.evaluate(() => localStorage.setItem('planSummaryDismissed', '1'));
        await reloadUntil(page, () => page.locator('#welcomeNormal').isVisible());
        await page.getByRole('button', { name: 'Continue my plan' }).click();
        await expect(page.locator('#planView')).toBeVisible();
        await expect(page.locator('#planSummaryBox')).toHaveCount(0);
        await expect(page.locator('.ptabs'), 'another tab is still on screen').toBeVisible();
        await page.emulateMedia({ media: 'print' });
        await expect(page.locator('.ptabs'), 'the tab box would print as an empty bordered line').toBeHidden();
        await page.emulateMedia({ media: 'screen' });
      }
    });

    test('84. A phase with many expanded services is not clipped by its collapse-animation max-height', async ({ page }) => {
      await openChecklist(page);
      for (const id of ['#chkSvcBanks','#chkSvcInsurance','#chkSvcCouncil','#chkSvcUtilities','#chkSvcElectoral','#chkSvcCRA','#chkSvcLandlord','#chkSvcDentist','#chkSvcPension','#chkSvcMortgage','#chkSvcMobile','#chkSvcProfBody','#chkSvcLandReg','#chkSvcNSI','#chkSvcTVLicence','#chkSvcCompanies']) {
        await page.locator(id).check();
      }
      await page.getByRole('button', { name: 'Show my plan' }).click();
      const summary = page.getByText('More information about: Services to update');
      await summary.click();
      await expect(page.locator('#svc_detail_landreg')).toBeAttached();
      const phase = page.locator('#svc_detail_landreg').locator('xpath=ancestor::section[contains(@class,"phase")]');
      const [scrollHeight, clientHeight] = await phase.evaluate(el => [el.scrollHeight, el.clientHeight]);
      expect(scrollHeight).toBeLessThanOrEqual(clientHeight + 1);
    });

    test('95. The toolbar keyboard order follows the visual rows on a phone, keeps its tab stop after leaving and coming back, and Tab lands on it', async ({ page }) => {
      test.setTimeout(36000);
      {
        await page.setViewportSize({ width: 412, height: 915 });
        const ids = await page.evaluate(() => window.getToolbarButtons().map(b => b.id));
        const rowOneIds = ['settingsBtn', 'panicBtn'];
        const rowTwoIds = ['cbAboutBtn', 'cbUsageBtn'];
        const lastRowOneIdx = Math.max(...rowOneIds.map(id => ids.indexOf(id)));
        const firstRowTwoIdx = Math.min(...rowTwoIds.map(id => ids.indexOf(id)));
        expect(ids.indexOf('settingsBtn')).toBeGreaterThanOrEqual(0);
        expect(ids, 'the start screen has no ? next to How do I use it?').not.toContain('helpBtn');
        expect(firstRowTwoIdx).toBeGreaterThanOrEqual(0);
        expect(lastRowOneIdx).toBeLessThan(firstRowTwoIdx);

        await page.locator('#settingsBtn').focus();
        const visited = ['settingsBtn'];
        for (let i = 0; i < ids.length - 1; i++) {
          await page.keyboard.press('ArrowRight');
          visited.push(await page.evaluate(() => document.activeElement.id));
        }
        const startIdx = ids.indexOf('settingsBtn');
        const expectedOrder = ids.slice(startIdx).concat(ids.slice(0, startIdx));
        expect(visited).toEqual(expectedOrder);
      }
      await freshPage(page);
      {
        await openWizard(page);
        await page.getByRole('button', { name: 'Back to start' }).click();
        await expect(page.locator('#startView')).toBeVisible();
        const zeroCount = await page.locator('#controlBarCard .ub-icon-btn[tabindex="0"]').count();
        expect(zeroCount).toBe(1);
      }
      await freshPage(page);
      {
        const zeroBtnId = await page.locator('#controlBarCard .ub-icon-btn[tabindex="0"]').first().getAttribute('id');
        await page.locator('a.skip-link').focus();
        await page.keyboard.press('Tab');
        await expect(page.getByRole('button', { name: 'Quick exit', exact: true }), 'the second skip link leaves the page').toBeFocused();
        await page.keyboard.press('Tab');
        await expect(page.locator('#heroMotionBtn'), 'the header pause button sits between the skip links and the toolbar').toBeFocused();
        await page.keyboard.press('Tab');
        const focusedId = await page.evaluate(() => document.activeElement.id);
        expect(focusedId).toBe(zeroBtnId);
      }
    });

    test('109. Warning banners use role="alert"', async ({ page }) => {
      await expect(page.locator('#saveWarnBanner')).toHaveAttribute('role', 'alert');
      await openWizard(page);
      await expect(page.locator('#wizardWarning')).toHaveAttribute('role', 'alert');
      await page.locator('#cbHomeBtn').click();
      await page.locator('.start-checklist-link').click();
      await expect(page.locator('#checklistWarning')).toHaveAttribute('role', 'alert');
      await expect(page.locator('#checklistGoalWarning')).toHaveAttribute('role', 'alert');
    });

    test('155. The progress tip sits below both top panels, directly above the first step', async ({ page }) => {
      await openMultiPhasePlan(page);
      const order = await page.evaluate(() =>
        [...document.getElementById('planContent').children]
          .map(el => el.id || (el.dataset.phaseKey ? 'phase:' + el.dataset.phaseKey : el.tagName)));
      expect(order.slice(0, 2)).toEqual(['planTabs', 'trackTipBox']);
      expect(order[2]).toMatch(/^phase:/);
      expect(await page.evaluate(() => [...document.querySelectorAll('#planTabs .ptab')].map(el => el.id))).toEqual(['planSummaryBox', 'docsInfoBox', 'titlesInfoBox', 'glossInfoBox']);

      expect(await page.evaluate(() =>
        document.getElementById('trackTipBox').querySelectorAll('.step-state-btn').length),
        'the tip carries class="phase" but holds no steps, so nothing counts it as one').toBe(0);

      await page.locator('#titlesInfoTab').click();
      await page.locator('#titlesInfoBox').getByRole('button', { name: 'Dismiss tip about titles' }).click();
      const after = await page.evaluate(() =>
        [...document.getElementById('planContent').children].map(el => el.id).filter(Boolean));
      expect(after[0], 'the way to bring the closed panel back sits at the very top, above the remaining panels').toBe('hiddenTipsRow');
      expect(after.slice(1),
        'dismissing the titles tab leaves the tip adjacent to the summary').toEqual(['planTabs', 'trackTipBox']);
      expect(await page.evaluate(() => [...document.querySelectorAll('#planTabs .ptab')].map(el => el.id))).toEqual(['planSummaryBox', 'docsInfoBox', 'glossInfoBox']);
    });

    test('157. Every dialog keeps its content in a scrollable body, and badges, panel bodies and the progress bar give screen readers what they need', async ({ page }) => {
      test.setTimeout(20000);
      {
        const strays = await page.evaluate(() =>
          [...document.querySelectorAll('dialog')].map(d => {
            const body = d.querySelector('.dialog-body');
            const content = [...d.querySelectorAll('h3, p, table, .legend-toolbar')];
            return {
              id: d.id,
              outside: content.filter(el => !body || !body.contains(el))
                .filter(el => !el.closest('.dialog-header'))
                .map(el => (el.textContent || '').trim().slice(0, 40)),
            };
          }).filter(d => d.outside.length));
        expect(strays,
          "reordering blocks inside a dialog can carry the body's closing tag with them, leaving a section rendering full-bleed outside the padded container")
          .toEqual([]);

        await page.getByRole('button', { name: 'What is this?' }).click();
        const fits = await page.evaluate(() => {
          const body = document.querySelector('#dlgAbout .dialog-body');
          const bb = body.getBoundingClientRect();
          return [...body.querySelectorAll('h3')].every(h => {
            const r = h.getBoundingClientRect();
            return r.left >= bb.left && r.right <= bb.right;
          });
        });
        expect(fits,
          'and the rendered geometry agrees, for the dialog that was actually broken').toBe(true);
      }
      await freshPage(page);
      {
        await expect(page.locator('#dlgUsage .item-badge[aria-label]'),
          'aria-label on a plain span is ignored; the visible Difficulty and Cost labels give the context').toHaveCount(0);
        const bodies = await page.evaluate(() => Array.from(document.querySelectorAll('dialog')).map(d => {
          const body = d.querySelector('.dialog-body');
          const labelId = body.getAttribute('aria-labelledby');
          const label = labelId && document.getElementById(labelId);
          return { id: d.id, tabindex: body.getAttribute('tabindex'), role: body.getAttribute('role'), labelId, labelInDialog: !!label && d.contains(label) && label.tagName === 'H2' };
        }));
        expect(bodies.map(b => b.id)).toEqual(['dlgAbout', 'dlgUsage', 'dlgPrint', 'dlgPrivacy', 'dlgSettings', 'dlgSupport', 'dlgDisclaimer']);
        for (const b of bodies) {
          expect(b, 'a scrollable body with nothing focusable in it cannot be scrolled from the keyboard in Safari').toEqual({ id: b.id, tabindex: '0', role: 'region', labelId: b.id + 'Title', labelInDialog: true });
        }

        await openWizard(page);
        await expect(page.locator('#controlBarProgress')).toHaveAttribute('aria-valuetext', /^Question \d+ of \d+$/);
        await page.goto(filePath);
        await openChecklist(page);
        const bar = page.locator('#controlBarProgress');
        await expect(bar).toHaveAttribute('aria-valuetext', /^Section \d+ of \d+: .+/);
        expect(await bar.getAttribute('aria-valuetext')).toBe(await page.locator('#controlBarProgressText').textContent());
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(bar).toHaveAttribute('aria-valuetext', /^0 of \d+ items done or not needed$/);
      }
    });

    test('163. Every panel opens with Close focused, has its own Quick exit, stays open for a link opened from it, and closes from the backdrop', async ({ page }) => {
      test.setTimeout(20000);
      {
        await page.context().route(/^https?:/, r => r.abort());
        await page.locator('#dlgSupport').evaluate(d => d.showModal());
        await page.locator('#dlgSupport a[href*="transactual"]').focus();
        await page.keyboard.press('Enter');
        await page.waitForTimeout(200);
        expect(await page.locator('#dlgSupport').evaluate(d => d.open)).toBe(true);
        await page.mouse.click(5, 5);
        expect(await page.locator('#dlgSupport').evaluate(d => d.open)).toBe(false);
      }
      await freshPage(page);
      {
        await page.setViewportSize({ width: 390, height: 844 });
        const panels = [['About', 'dlgAbout'], ['Privacy', 'dlgPrivacy'], ['Settings', 'dlgSettings'], ['Usage guide', 'dlgUsage'], ['Support & feedback', 'dlgSupport'], ['Disclaimer', 'dlgDisclaimer']];
        for (const [link, id] of panels) {
          await page.locator('.footer-links').getByRole('button', { name: link, exact: true }).click();
          const dlg = page.locator('#' + id);
          await expect(dlg).toBeVisible();
          await expect(dlg.getByRole('button', { name: 'Close' }),
            'an accidental Enter on opening must not leave the site').toBeFocused();
          const exit = dlg.locator('.dialog-header').getByRole('button', { name: 'Quick Exit, leaves this page immediately' });
          await expect(exit, id).toBeVisible();
          const box = await exit.boundingBox();
          expect(box.width, id).toBeGreaterThanOrEqual(44);
          expect(box.height, id).toBeGreaterThanOrEqual(44);
          await dlg.getByRole('button', { name: 'Close' }).click();
          await expect(dlg).toBeHidden();
        }
        await page.locator('.footer-links').getByRole('button', { name: 'Privacy', exact: true }).click();
        await page.locator('#dlgPrivacy').getByRole('button', { name: 'Quick Exit, leaves this page immediately' }).click();
        await expect(page,
          'the toolbar button cannot be clicked behind a modal panel').toHaveURL(/google\.(co\.uk|com)|chrome-error:/);
      }
    });

    test('165. Checklist questions, sections and confirmations are named groups and headings, and the documents section says what to tick', async ({ page }) => {
      test.setTimeout(30000);
      {
        await openChecklist(page);
        await page.locator('#chkEmployedNeeds').check();
        const orphans = await page.locator('#checklistView input[type="radio"], #chkGoalName, #chkGoalGender, .chk-service').evaluateAll(inputs =>
          inputs.filter(i => {
            const fs = i.closest('fieldset.chk-section');
            const legend = fs && fs.querySelector(':scope > legend.chk-q');
            return !legend || !legend.textContent.trim();
          }).map(i => i.id));
        expect(orphans).toEqual([]);
        await expect(page.getByRole('group', { name: 'Where do you live?' })).toBeVisible();
        await expect(page.getByRole('group', { name: /What is the status of your passport/ })).toBeVisible();
      }
      await freshPage(page);
      {
        await openBlankChecklist(page);
        const headings = page.locator('#checklistView > fieldset[data-section-label] > legend.section-title > h2');
        await expect(headings.first()).toBeVisible();
        const texts = await headings.allTextContents();
        expect(texts.length).toBeGreaterThan(2);
        texts.forEach((t, i) => expect(t, 'each section is an h2 inside its legend, numbered in order').toMatch(new RegExp('^' + (i + 1) + '\\. ')));
        for (const id of ['#checklistAgeGate', '#checklistDisclaimerGate']) {
          const gate = page.locator(id);
          await expect(gate).toHaveJSProperty('tagName', 'FIELDSET');
          await expect(gate.locator(':scope > legend')).toHaveCount(1);
          const describedBy = await gate.getAttribute('aria-describedby');
          await expect(page.locator('#' + describedBy), 'the note under the confirmation is read with it').toBeAttached();
        }
      }
      await freshPage(page);
      {
        await openBlankChecklist(page);
        const section = page.locator('#wrapSectionDocuments');
        const note = section.locator('#docsSectionNote');
        await expect(note).toBeVisible();
        await expect(note).toHaveText('Tick a box only if you already have it or it is already updated.');
        await expect(section).toHaveAccessibleDescription('Tick a box only if you already have it or it is already updated.');
        const place = await page.evaluate(() => {
          const legend = document.querySelector('#wrapSectionDocuments > legend').getBoundingClientRect();
          const n = document.getElementById('docsSectionNote');
          const r = n.getBoundingClientRect();
          const first = document.querySelector('#wrapSectionDocuments .checkbox-item:not(.hidden)').getBoundingClientRect();
          return { afterLegend: r.top >= legend.bottom - 1, beforeFirst: r.bottom <= first.top, colour: getComputedStyle(n).color, body: getComputedStyle(document.body).color, others: document.querySelectorAll('#checklistView > fieldset[data-section-label] .section-note').length };
        });
        expect(place.afterLegend, 'the line sits under the heading').toBe(true);
        expect(place.beforeFirst, 'the line sits above the first question').toBe(true);
        expect(place.colour, 'the line is in the quieter note colour').not.toBe(place.body);
        expect(place.others, 'only the documents section needs this line').toBe(1);
      }
    });

    test('166. The age kickout takes focus, and Go back returns it to the age question with No cleared', async ({ page }) => {
      await page.getByRole('button', { name: 'Start here' }).click();
      await page.locator('#wizardForm').getByLabel('No', { exact: true }).check();
      await page.getByRole('button', { name: /Continue/ }).click();
      await expect(page.locator('#ageKickout h2')).toBeFocused();
      await page.locator('#ageKickout').getByRole('button', { name: 'Go back' }).click();
      await expect(page.locator('#wizardView'), 'Go back returns to the wizard, as it does to the checklist and the shared link screen').toBeVisible();
      await expect(page.locator('.wizard-legend')).toContainText('Are you aged 16 or over?');
      await expect(page.locator('input[name="ans"]:checked')).toHaveCount(0);
      await expect(page.locator('input[name="ans"]').first()).toBeFocused();
      await expect(page.locator('#ageKickout')).toBeHidden();
    });

    test('167. A checkbox action runs once per click', async ({ page }) => {
      await openChecklist(page);
      await page.evaluate(() => {
        window.__calls = 0;
        const original = window.ACTIONS.handleSvcAll;
        window.ACTIONS.handleSvcAll = (...a) => { window.__calls++; return original(...a); };
      });
      await page.locator('label:has(#chkSvcAll)').click();
      expect(await page.evaluate(() => window.__calls)).toBe(1);
      await expect(page.locator('#chkSvcBanks')).toBeChecked();
    });

    test('175. The sticky bars never cover the focused item or the unanswered question', async ({ page }) => {
      test.setTimeout(20000);
      {
        await page.setViewportSize({ width: 320, height: 640 });
        await openMultiPhasePlan(page);
        await page.waitForTimeout(600);
        const overlap = () => page.evaluate(() => {
          const el = document.activeElement;
          if (!el || el === document.body || el.closest('#controlBar, #checklistStickyBar')) return 0;
          const a = el.getBoundingClientRect();
          return ['controlBar', 'checklistStickyBar'].reduce((sum, id) => {
            const bar = document.getElementById(id);
            if (!bar || !bar.offsetHeight) return sum;
            const r = bar.getBoundingClientRect();
            return sum + Math.max(0, Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top));
          }, 0);
        });
        await page.locator('.footer a').first().focus();
        for (let i = 0; i < 40; i++) {
          await page.keyboard.press('Shift+Tab');
          expect(await overlap(), 'moving back up the plan').toBe(0);
        }
        await openPlanMenuIfCollapsed(page);
        await page.locator('#ubMakeChangesBtn').click();
        await expect(page.locator('#checklistStickyBar')).toBeVisible();
        await page.locator('#checklistIntroText').focus();
        for (let i = 0; i < 40; i++) {
          await page.keyboard.press('Tab');
          expect(await overlap(), 'moving down the checklist').toBe(0);
        }
      }
      await freshPage(page);
      {
        await page.setViewportSize({ width: 320, height: 568 });
        await openBlankChecklist(page);
        await page.locator('#chkGoalName').check();
        await page.locator('#chkGoalGender').check();
        for (const id of ['#chkRegionEW', '#chkBirthRegionEW', '#chkDrivingLicenceNeeds', '#chkPassportNeeds', '#chkVisaNone', '#chkGRCNo']) {
          await page.locator(id).check();
        }
        await page.getByRole('button', { name: 'Show my plan' }).click();
        const warning = page.locator('#wrapEmployment #checklistAnswerWarning');
        await expect(warning).toBeVisible();
        await expect(page.locator('#chkEmployedNeeds')).toBeFocused();
        await page.waitForTimeout(300);
        const boxes = await page.evaluate(() => {
          const rect = el => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; };
          const sticky = document.getElementById('checklistStickyBar');
          const stickyTop = sticky && sticky.offsetParent ? sticky.getBoundingClientRect().top : window.innerHeight;
          return {
            toolbarBottom: document.getElementById('controlBar').getBoundingClientRect().bottom,
            floor: Math.min(window.innerHeight, stickyTop),
            legend: rect(document.querySelector('#wrapEmployment > legend')),
            warning: rect(document.getElementById('checklistAnswerWarning')),
            option: rect(document.activeElement),
          };
        });
        for (const name of ['legend', 'warning', 'option']) {
          expect(boxes[name].top, `the ${name} must not sit under the sticky toolbar`).toBeGreaterThanOrEqual(boxes.toolbarBottom - 1);
          expect(boxes[name].bottom, `the ${name} must be fully on screen`).toBeLessThanOrEqual(boxes.floor + 1);
        }
      }
    });

    test('177. Every link that opens a new tab says so, and link icons are not read aloud', async ({ page }) => {
      const url = await getShareUrl(page, { goal: 'both', reg: 'e', emp: 'needs_update', dbs: true, stu: true, dp: false,
        dl: 'needs_update', pass: 'needs_update', grc: true, bc: true, dwp: true, veh: true,
        srv: 'banks,insurance,council,utilities,electoral,cra,landlord,dentist,pension,mortgage,mobile,profbody,landreg' });
      await gotoUntil(page, url, () => page.evaluate(() =>
        ['welcomeBackView', 'planView'].some(id => !document.getElementById(id).classList.contains('hidden'))));
      if (await page.locator('#ageConfirmShared').isVisible()) await checkAgeGateShared(page);
      await expect(page.locator('#planView')).toBeVisible();
      const silent = await page.evaluate(() => Array.from(document.querySelectorAll('a[target="_blank"]')).filter(a => {
        const text = a.textContent + (a.classList.contains('links') ? getComputedStyle(a, '::after').content : '');
        return !text.includes('opens in a new tab');
      }).map(a => a.href));
      expect(silent).toEqual([]);
      const spokenIcons = await page.evaluate(() => Array.from(document.querySelectorAll('a')).filter(a =>
        Array.from(a.childNodes).some(n => n.nodeType === 3 && n.textContent.includes('🔗'))).map(a => a.href));
      expect(spokenIcons).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.lang), 'UK spelling and pronunciation').toBe('en-GB');
    });

    test('182. The skip links move focus to the main content or leave the page, and controls that open panels are buttons', async ({ page }) => {
      test.setTimeout(20000);
      {
        const before = await page.evaluate(() => ({ length: history.length, href: location.href }));
        await page.keyboard.press('Tab');
        await expect(page.locator('a.skip-link')).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(page.locator('#mainContent')).toBeFocused();
        const after = await page.evaluate(() => ({ length: history.length, href: location.href }));
        expect(after,
          'a history entry here means Back after a quick exit brings the planner back').toEqual(before);
      }
      await freshPage(page);
      {
        await page.keyboard.press('Tab');
        await expect(page.locator('a.skip-link')).toBeFocused();
        await page.keyboard.press('Tab');
        const exit = page.getByRole('button', { name: 'Quick exit', exact: true });
        await expect(exit).toBeFocused();
        await expect(exit, 'the skip link is visible when it has focus').toBeInViewport();
        expect(await exit.evaluate(el => el.dataset.action)).toBe('panicExit');
        await expect(page.locator('a[href="#"]')).toHaveCount(0);
        await expect(page.locator('.footer-links').getByRole('button')).toHaveCount(6);
        await expect(page.locator('#startChecklistLink')).toHaveJSProperty('tagName', 'BUTTON');
        await page.keyboard.press('Enter');
        await expect(page).toHaveURL(/google\.(co\.uk|com)|chrome-error:/);
      }
    });

    test('187. Links in panels meet contrast guidelines in light and dark themes', async ({ page }) => {
      for (const theme of ['light', 'dark']) {
        const results = await page.evaluate((t) => {
          document.documentElement.setAttribute('data-theme', t);
          const rgb = (c) => (c.match(/[\d.]+/g) || []).map(Number);
          const lum = ([r, g, b]) => {
            const ch = [r, g, b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
            return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
          };
          const bgOf = (el) => {
            for (let n = el; n; n = n.parentElement) {
              const c = rgb(getComputedStyle(n).backgroundColor);
              if (c.length >= 3 && (c.length < 4 || c[3] > 0)) return c;
            }
            return [255, 255, 255];
          };
          return Array.from(document.querySelectorAll('.dialog-body a:not(.contact-btn)')).map(a => {
            const l1 = lum(rgb(getComputedStyle(a).color)), l2 = lum(bgOf(a));
            return { text: a.textContent.trim(), ratio: (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05) };
          });
        }, theme);
        expect(results.length, theme).toBeGreaterThan(5);
        for (const r of results) {
          expect(r.ratio, `${r.text} in the ${theme} theme; the browser default blue was 1.99:1 in dark mode`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });

    test('215. Answers, buttons and panel headings are not highlighted by a double-click or a tap, but questions can still be selected', async ({ page }) => {
      await openWizard(page);
      const point = await page.evaluate(() => {
        const label = document.querySelector('#wizardForm .option');
        const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT, { acceptNode: n => (n.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) });
        const range = document.createRange();
        range.selectNodeContents(walker.nextNode());
        const r = range.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
      await page.mouse.dblclick(point.x, point.y);
      expect(await page.evaluate(() => getSelection().toString().trim()),
        'double-clicking an answer used to highlight its text').toBe('');
      const styles = await page.evaluate(() => {
        document.body.insertAdjacentHTML('beforeend', '<details id="headingProbe"><summary>Heading</summary></details>');
        const read = el => { const s = getComputedStyle(el); return { select: s.userSelect, touch: s.touchAction, flash: s.webkitTapHighlightColor }; };
        return {
          answer: read(document.querySelector('#wizardForm .option')),
          button: read(document.getElementById('wizardNextBtn')),
          heading: read(document.querySelector('#headingProbe summary')),
          question: getComputedStyle(document.querySelector('#wizardStepFieldset legend')).userSelect,
        };
      });
      for (const name of ['answer', 'button', 'heading']) {
        expect(styles[name].select, name).toBe('none');
        expect(styles[name].touch, `${name}: two quick taps must not zoom the page`).toBe('manipulation');
        expect(styles[name].flash, `${name}: no coloured flash when tapped`).toBe('rgba(0, 0, 0, 0)');
      }
      expect(styles.question, 'questions and guidance stay selectable, so people can copy them').not.toBe('none');
    });

    test('216. Back is a plain button beside Continue, big enough to tap, and still goes back', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await openWizard(page);
      const legend = page.locator('#wizardStepFieldset legend');
      const first = (await legend.textContent()).trim();
      await wizardNext(page);
      await expect(legend).not.toHaveText(first);
      const layout = await page.evaluate(() => {
        const back = document.getElementById('wizardBackBtn');
        const next = document.getElementById('wizardNextBtn');
        const b = back.getBoundingClientRect();
        const n = next.getBoundingClientRect();
        const s = getComputedStyle(back);
        return {
          sameRow: back.parentElement === next.parentElement && back.nextElementSibling === next,
          offset: Math.abs((b.top + b.bottom) / 2 - (n.top + n.bottom) / 2),
          height: b.height,
          backWidth: b.width,
          nextWidth: n.width,
          underline: s.textDecorationLine,
          background: s.backgroundColor,
          nextBackground: getComputedStyle(next).backgroundColor,
        };
      });
      expect(layout.sameRow, 'Back sits just before Continue, in the same row').toBe(true);
      expect(layout.offset).toBeLessThanOrEqual(1);
      expect(layout.height, 'the old link was 16px tall on a phone').toBeGreaterThanOrEqual(40);
      expect(layout.nextWidth, 'on a phone Continue fills the rest of the row').toBeGreaterThan(layout.backWidth);
      expect(layout.underline).toBe('none');
      expect(layout.background, 'Continue stays the only coloured button').not.toBe(layout.nextBackground);
      await page.getByRole('button', { name: '← Back' }).click();
      await expect(legend).toHaveText(first);
    });

    test('217. Every tip is dismissed with the same plain ✕, and a closed panel can be dismissed without opening it', async ({ page }) => {
      await openMultiPhasePlan(page);
      const dismissers = await page.evaluate(() => [...document.querySelectorAll('[data-action^="dismiss"]')]
        .filter(b => b.dataset.action !== 'dismissBanner')
        .map(b => ({ action: b.dataset.action, shared: b.classList.contains('tip-close'), title: b.title })));
      expect(dismissers.length, 'seven tips, plus the privacy update notice on the welcome back screen').toBe(8);
      for (const d of dismissers) {
        expect(d.shared, `${d.action} uses the shared ✕ style`).toBe(true);
        expect(d.title, `${d.action}: a ✕ removes the tip for good, so its tooltip says so`).toBe("Don't show this again");
      }
      const primary = await page.locator('#wizardNextBtn').evaluate(el => getComputedStyle(el).backgroundColor);
      const looks = await page.locator('#planContent .tip-close').evaluateAll(els => els.map(el => {
        el.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const hits = (dx, dy) => { const t = document.elementFromPoint(cx + dx, cy + dy); return !!t && (t === el || el.contains(t)); };
        let width = 0, height = 0;
        for (let d = 0; d <= 40; d++) { if (hits(-d, 0)) width++; if (hits(d, 0)) width++; if (hits(0, -d)) height++; if (hits(0, d)) height++; }
        const box = el.closest('.banner') || el.closest('.tip-box');
        const probe = document.createElement('div'); probe.style.background = 'var(--border)'; document.body.append(probe);
        const tab = getComputedStyle(probe).backgroundColor; probe.remove();
        const edge = box.classList.contains('banner') ? Math.round(r.top - box.getBoundingClientRect().top) : null;
        return { width, height, background: getComputedStyle(el).backgroundColor, tab, edge, text: el.textContent.trim() };
      }));
      expect(looks.length, 'time and costs, documents, the title tip, the glossary and the progress tip').toBe(5);
      const names = await page.locator('#planContent .tip-close').evaluateAll(els => els.map(el => el.getAttribute('aria-label')));
      expect(new Set(names).size, 'a screen reader user moving between the ✕ buttons can tell which tip each one removes').toBe(5);
      for (const look of looks) {
        expect(look.text).toBe('✕');
        expect(look.width, 'the ✕ can be tapped across at least 40 pixels').toBeGreaterThanOrEqual(40);
        expect(look.height, 'the ✕ can be tapped down at least 40 pixels').toBeGreaterThanOrEqual(40);
        expect(look.background, 'every ✕ is the same grey tab, whatever the colour of its box').toBe(look.tab);
        if (look.edge !== null) expect(look.edge, 'on a banner, the ✕ hangs just under the coloured top edge').toBe(5);
        expect(look.background, 'dismissing a tip is not the main action, so it is not the main button colour').not.toBe(primary);
      }
      await expect(page.locator('#planContent'), 'the old text buttons are gone').not.toContainText("Don't show this again");
      const titles = page.locator('#titlesInfoBox');
      await expect(titles.locator('.ptab-btn')).toHaveAttribute('aria-expanded', 'false');
      expect(await titles.evaluate(el => {
        const s = el.querySelector('.ptab-head').getBoundingClientRect();
        const b = el.querySelector('.tip-close').getBoundingClientRect();
        return b.top >= s.top && b.bottom <= s.bottom;
      }), 'the ✕ sits on the panel heading, so it works while the panel is closed').toBe(true);
      await titles.getByRole('button', { name: 'Dismiss tip about titles' }).click();
      await expect(titles).toHaveCount(0);
      expect(await page.evaluate(() => localStorage.getItem('titlesInfoDismissed'))).toBe('1');
    });

    test("218. The save warning's ✕ is big enough to tap and stays plain under the mouse", async ({ page }) => {
      await openWizard(page);
      await page.evaluate(() => document.getElementById('saveWarnBanner').classList.remove('hidden'));
      const close = page.getByRole('button', { name: 'Dismiss save warning' });
      const reach = await close.evaluate(el => {
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const hits = (dx, dy) => { const t = document.elementFromPoint(cx + dx, cy + dy); return !!t && (t === el || el.contains(t)); };
        let width = 0, height = 0;
        for (let d = 0; d <= 40; d++) { if (hits(-d, 0)) width++; if (hits(d, 0)) width++; if (hits(0, -d)) height++; if (hits(0, d)) height++; }
        return { width, height };
      });
      expect(reach.width, 'the ✕ can be tapped across at least 40 pixels').toBeGreaterThanOrEqual(40);
      expect(reach.height, 'the ✕ can be tapped down at least 40 pixels').toBeGreaterThanOrEqual(40);
      const tab = await page.evaluate(() => { const d = document.createElement('div'); d.style.background = 'var(--border)'; document.body.append(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c; });
      expect(await close.evaluate(el => getComputedStyle(el).backgroundColor), 'the ✕ is the same grey tab as on the tips').toBe(tab);
      await close.hover();
      await page.waitForTimeout(600);
      expect(await close.evaluate(el => getComputedStyle(el).backgroundColor),
        'the general button hover turned it into a dark blue square; it stays the grey of the tips\' ✕').toBe(tab);
    });

    test('219. On a touchscreen, answers do not stay highlighted after a tap and the move arrows are big enough to tap', async ({ page, browser }) => {
      test.setTimeout(20000);
      {
        const colour = (p, index) => p.locator('#wizardForm .option').nth(index).evaluate(el => getComputedStyle(el).backgroundColor);
        const resolve = (p, name) => p.evaluate(n => {
          const probe = document.createElement('div');
          probe.style.background = `var(${n})`;
          document.body.append(probe);
          const value = getComputedStyle(probe).backgroundColor;
          probe.remove();
          return value;
        }, name);
        const toGoal = async p => {
          await openWizard(p);
          while (await p.locator('#wizardForm .multi-opt').count() === 0) await wizardNext(p);
        };

        await toGoal(page);
        const tint = await resolve(page, '--info-bg');
        const card = await resolve(page, '--bg-card');
        const hover = await resolve(page, '--bg-details-hover');
        await page.locator('#wizardForm .option').nth(0).click();
        await page.mouse.move(0, 0);
        await expect.poll(() => colour(page, 0), { message: 'a ticked answer keeps its highlight after the mouse moves away' }).toBe(tint);
        await page.locator('#wizardForm .option').nth(1).hover();
        await expect.poll(() => colour(page, 1), { message: 'with a mouse, hovering still highlights an answer' }).toBe(hover);

        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
        try {
          const phone = await context.newPage();
          await phone.addInitScript(() => localStorage.setItem('disclaimerSeen', '1'));
          await phone.goto(filePath);
          await toGoal(phone);
          const options = phone.locator('#wizardForm .option');
          await options.nth(0).tap();
          await options.nth(1).tap();
          await options.nth(0).tap();
          await expect.poll(() => colour(phone, 0), { message: 'the last answer tapped used to stay grey after being unticked' }).toBe(card);
          await expect.poll(() => colour(phone, 1)).toBe(tint);
        } finally {
          await context.close();
        }
      }
      await freshPage(page);
      {
        const sizes = p => p.locator('.item-move-btn').evaluateAll(els => els
          .filter(el => el.offsetParent)
          .map(el => { const r = el.getBoundingClientRect(); return [r.width, r.height]; }));
        await openMultiPhasePlan(page);
        await enableReorder(page);
        const mouse = await sizes(page);
        expect(mouse.length).toBeGreaterThan(0);
        expect(mouse.every(([w, h]) => w === 26 && h === 26), 'a mouse is precise, so the compact size stays').toBe(true);
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
        try {
          const phone = await context.newPage();
          await phone.addInitScript(() => localStorage.setItem('disclaimerSeen', '1'));
          await phone.goto(filePath);
          await openMultiPhasePlan(phone);
          await enableReorder(phone);
          const touch = await sizes(phone);
          expect(touch.length).toBeGreaterThan(0);
          expect(touch.every(([w, h]) => w >= 36 && h >= 36), 'the arrows sit 2px apart, so 26px was easy to miss with a finger').toBe(true);
        } finally {
          await context.close();
        }
      }
    });

    test('221. The tagline is balanced across its lines', async ({ page }) => {
      const tagline = await page.locator('.hero .hero-tagline').evaluate(el => {
        const style = getComputedStyle(el);
        const range = document.createRange();
        range.selectNodeContents(el);
        return { wrap: style.textWrapStyle || style.textWrap, widths: [...range.getClientRects()].map(r => r.width) };
      });
      expect(tagline.wrap).toContain('balance');
      if (tagline.widths.length > 1) {
        expect(Math.min(...tagline.widths) / Math.max(...tagline.widths),
          'the second line used to hold only "documents"').toBeGreaterThan(0.6);
      }
    });

    test('223. Buttons use the same font as the text around them', async ({ page }) => {
      const fonts = await page.evaluate(() => {
        const font = el => getComputedStyle(el).fontFamily;
        return {
          body: font(document.body),
          button: font(document.getElementById('startWizardBtn')),
          toolbar: font(document.querySelector('.ub-icon-btn')),
          skipLink: font(document.querySelector('.skip-link')),
        };
      });
      for (const name of ['button', 'toolbar', 'skipLink']) {
        expect(fonts[name], `${name} used sans-serif while the page used the system font`).toBe(fonts.body);
      }
    });

    test('253. Settings holds every control in its order, opens from the toolbar and the footer, and every panel splits its sections the same way', async ({ page }) => {
      test.setTimeout(30000);
      {
        const panels = await page.evaluate(() => ['dlgAbout', 'dlgUsage', 'dlgPrivacy', 'dlgSettings', 'dlgSupport', 'dlgDisclaimer'].map(id => {
          const dlg = document.getElementById(id);
          dlg.showModal();
          const body = dlg.querySelector('.dialog-body');
          const headings = [...body.querySelectorAll('h3')].map(h => ({
            text: h.textContent.trim(),
            ruled: getComputedStyle(h).borderTopStyle === 'solid',
            first: h === body.firstElementChild,
          }));
          dlg.close();
          return { id, headings };
        }));
        for (const { id, headings } of panels) {
          for (const h of headings.filter(h => !h.first)) {
            expect(h.ruled, `${id}: "${h.text}" starts a new section, so it has the rule above it like the other panels`).toBe(true);
          }
        }
        const names = Object.fromEntries(panels.map(p => [p.id, p.headings.map(h => h.text)]));
        expect(names.dlgPrivacy).toEqual(['What the planner does', 'What the host receives', 'Shared links', 'On this device', 'Quick exit']);
        expect(names.dlgSettings).toEqual(['Theme', 'Privacy', 'Plan extras', 'Open a plan from a link', 'Use it offline', 'Keyboard shortcuts', 'Delete saved data']);
        expect(names.dlgDisclaimer, 'these were styled paragraphs, so screen readers could not jump between them').toEqual(['What this is', 'Using this planner', 'Legal terms']);
      }
      await freshPage(page);
      {
        const settings = page.locator('#dlgSettings');
        await expect(page.locator('#controlBar').getByRole('button', { name: /Theme/ }), 'the theme is chosen in Settings now').toHaveCount(0);
        await page.locator('#settingsBtn').click();
        await expect(settings).toBeVisible();
        await expect(settings.getByRole('radio')).toHaveCount(3);
        const gear = await page.locator('#settingsBtn .settings-icon .ic-gear').evaluate(el => { const cs = getComputedStyle(el); return { text: el.parentElement.textContent, colour: cs.backgroundColor === getComputedStyle(el.closest('button')).color }; });
        expect(gear, 'the gear is drawn in the text colour, unlike the pale emoji, with no emoji left beside it').toEqual({ text: '', colour: true });
        await expect(settings.getByRole('radiogroup', { name: 'Theme' })).toBeVisible();
        for (const id of ['chkShortcutsEnabled', 'chkDisableSaving', 'deleteAllDataBtn', 'offlineLinkInput', 'offlineDownloadBtn']) {
          await expect(settings.locator('#' + id), id).toHaveCount(1);
        }
        const placing = await page.evaluate(() => {
          const heading = el => { let n = el; while (n && !(n.tagName === 'H3' && n.closest('#dlgSettings'))) n = n.previousElementSibling || n.parentElement; return n && n.textContent.trim(); };
          const del = document.getElementById('deleteAllDataBtn');
          const h3s = [...document.querySelectorAll('#dlgSettings h3')].map(h => h.textContent.trim());
          const probe = document.createElement('span'); probe.style.color = 'var(--urgent)'; document.body.appendChild(probe);
          const urgent = getComputedStyle(probe).color; probe.remove();
          return { del: heading(del.closest('.privacy-controls')), off: heading(document.getElementById('chkDisableSaving').closest('.privacy-controls')), last: h3s[h3s.length - 1], colour: getComputedStyle(del).color, border: getComputedStyle(del).borderTopColor, urgent };
        });
        expect(placing.off, 'Do not save stays under Privacy').toBe('Privacy');
        expect(placing.del, 'Delete all saved data has its own section').toBe('Delete saved data');
        expect(placing.last, 'and it is the last one, well away from Do not save').toBe('Delete saved data');
        expect(placing.colour, 'the button is in the warning colour').toBe(placing.urgent);
        expect(placing.border).toBe(placing.urgent);
        await settings.getByRole('button', { name: 'Close' }).click();
        await expect(page.locator('#settingsBtn'), 'focus goes back to the button that opened it').toBeFocused();

        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await expect(settings).toBeVisible();
        await settings.getByRole('button', { name: 'Privacy' }).click();
        await expect(page.locator('#dlgPrivacy')).toBeVisible();
        await expect(settings).toBeHidden();
        for (const id of ['dlgAbout', 'dlgPrivacy', 'dlgUsage']) {
          await expect(page.locator(`#${id} [data-action="openFromDialog"][data-arg="dlgSettings"]`), `${id} links to Settings`).not.toHaveCount(0);
        }
        const guide = await page.evaluate(() => document.querySelector('#dlgUsage').textContent.replace(/\s+/g, ' '));
        expect(guide, 'the toolbar legend describes the Settings button that replaced the theme button').toContain('Settings: choose light or dark mode');
        expect(guide).not.toContain('Theme:');
        expect(guide, 'New plan keeps the settings, so the guide points to Delete all saved data for a shared device').toContain('use Delete all saved data in Settings when you finish');
        expect(guide, 'Print opens the print panel first').toContain('opens a panel where you can choose a neutral title');
        await expect(page.locator('#dlgAbout, #dlgPrivacy, #dlgUsage').locator('input, #deleteAllDataBtn, #offlineDownloadBtn'),
          'each control lives only in Settings, so two copies cannot disagree').toHaveCount(0);

        await page.keyboard.press('Escape');
        await page.locator('#settingsBtn').click();
        await settings.getByLabel(/Open the usage guide when I press/).uncheck();
        await page.locator('#deleteAllDataBtn').click();
        await page.locator('#deleteAllDataBtn').click();
        const disclaimer = page.locator('#dlgDisclaimer');
        if (await disclaimer.isVisible()) await disclaimer.getByRole('button', { name: 'Close' }).click();
        await page.locator('#startView').click({ position: { x: 5, y: 5 } });
        await page.keyboard.press('/');
        await expect(page.locator('#dlgUsage'), 'Delete all saved data turns the shortcut back on, as it was on a first visit').toBeVisible();
      }
      await freshPage(page);
      {
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        const headings = await page.locator('#dlgSettings h3').allTextContents();
        expect(headings.map(h => h.trim())).toEqual(['Theme', 'Privacy', 'Plan extras', 'Open a plan from a link', 'Use it offline', 'Keyboard shortcuts', 'Delete saved data']);
      }
    });

    test('343. New plan on Welcome back asks to confirm on one line, without growing taller or moving to a new row', async ({ page }) => {
      test.setTimeout(24000);
      await openChecklist(page);
      await page.getByRole('button', { name: 'Show my plan' }).click();
      await reloadUntil(page, () => page.locator('#welcomeNormal').isVisible());
      const group = page.locator('#welcomeNormal .btn-group');
      const btn = group.locator('[data-action="confirmRestart"]');
      const measure = async () => {
        const g = await group.boundingBox();
        const b = await btn.boundingBox();
        return { row: g.height, height: b.height, width: b.width };
      };
      await pauseClock(page);
      for (const width of [402, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        const before = await measure();
        await btn.click();
        await expect(btn).toHaveText('Confirm? · 4s');
        const during = await measure();
        expect(during.height, `at ${width}px the countdown stays on one line, so the button keeps its height`).toBeCloseTo(before.height, 0);
        expect(during.row, `at ${width}px the button does not drop onto a new row`).toBeCloseTo(before.row, 0);
        expect(during.width, 'the button may get wider for the countdown, but never narrower').toBeGreaterThanOrEqual(before.width - 0.5);
        await page.clock.runFor(4500);
        await expect(btn, 'the countdown runs out and New plan comes back').toContainText('New plan');
        const after = await measure();
        expect(after.row, 'the page does not get shorter when the countdown ends').toBeCloseTo(before.row, 0);
        expect(after.width, 'the button goes back to its own width').toBeCloseTo(before.width, 0);
      }
    });

    test('350. Icons are drawn in the text colour and hidden from screen readers, and the only colour emoji are Quick exit and the all-done 🎉', async ({ page }) => {
      const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
      const emoji = [...html.matchAll(/\p{Extended_Pictographic}\uFE0F?/gu)];
      const kinds = [...new Set(emoji.map(m => m[0]))].sort();
      expect(kinds, 'no colour emoji is used for icons any more').toEqual(['©', '▶', '⚠️', '🎉']);
      for (const m of emoji.filter(m => m[0] === '⚠️')) {
        expect(html.slice(m.index - 400, m.index + 60), 'the colour ⚠️ is only used for Quick exit').toMatch(/Quick exit/i);
      }
      expect(emoji.filter(m => m[0] === '🎉').length, 'the all-done banner keeps its 🎉').toBe(2);

      await page.addInitScript(() => localStorage.setItem('disclaimerSeen', '1'));
      await page.goto(filePath);
      await openMultiPhasePlan(page);
      await expect(page.locator('#planView')).toBeVisible();
      await expect(page.locator('.ic-clock').first()).toBeVisible();
      const icons = await page.evaluate(() => [...document.querySelectorAll('.ic')].map(el => {
        const cs = getComputedStyle(el);
        const mask = cs.maskImage || cs.webkitMaskImage;
        return {
          name: [...el.classList].find(c => c.startsWith('ic-')) || '',
          hidden: !!el.closest('[aria-hidden="true"]'),
          drawn: /^url\("data:image\/svg\+xml,/.test(mask),
          colour: cs.backgroundColor === cs.color,
          print: cs.printColorAdjust === 'exact',
        };
      }));
      expect(icons.length, 'the page draws its icons').toBeGreaterThan(20);
      for (const icon of icons) {
        expect(icon.name, 'every icon names its drawing').not.toBe('');
        expect(icon.hidden, `the ${icon.name} icon is hidden from screen readers`).toBe(true);
        expect(icon.drawn, `the ${icon.name} icon is drawn from an SVG mask`).toBe(true);
        expect(icon.colour, `the ${icon.name} icon is in the text colour`).toBe(true);
        expect(icon.print, `the ${icon.name} icon still prints`).toBe(true);
      }
      const link = await page.evaluate(() => {
        const a = document.querySelector('.details-body .links, .plan-top-body .links');
        const cs = getComputedStyle(a, '::before');
        return { mask: cs.maskImage || cs.webkitMaskImage, text: a.textContent };
      });
      expect(link.mask, 'a guidance link draws its arrow in front').toMatch(/^url\("data:image\/svg\+xml,/);
      expect(link.text, 'a guidance link has no emoji in its text').not.toMatch(/\p{Extended_Pictographic}/u);
    });

    test('353. Banners show their icon in a tab in the top-left corner with a top edge, their close button in the top-right corner, and the time and titles tabs open when tapped', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await openMultiPhasePlan(page);
      await page.evaluate(() => {
        for (const id of ['saveWarnBanner', 'legacyLinkBanner', 'otherTabNotice']) document.getElementById(id).classList.remove('hidden');
        document.getElementById('otherTabText').textContent = 'Changed in another tab.';
      });
      const banners = await page.evaluate(() => [...document.querySelectorAll('.banner')].filter(el => el.getClientRects().length).map(el => {
        const cs = getComputedStyle(el), tab = getComputedStyle(el, '::before'), icon = getComputedStyle(el, '::after');
        const box = el.getBoundingClientRect();
        const close = el.querySelector('.tip-close') || el.querySelector(':scope > button');
        const c = close && close.getBoundingClientRect();
        return {
          id: el.id,
          colour: cs.borderLeftColor,
          tab: tab.backgroundColor,
          tabLeft: el.getBoundingClientRect().left + parseFloat(cs.borderLeftWidth),
          icon: icon.maskImage || icon.webkitMaskImage,
          edge: cs.boxShadow,
          iconInText: !!el.querySelector(':scope > p > .ic:first-child, :scope > span > .ic:first-child'),
          close: c && { top: Math.round(c.top - box.top), right: Math.round(box.right - c.right), bg: getComputedStyle(close).backgroundColor, hit: getComputedStyle(close, '::after').position },
        };
      }));
      expect(banners.map(b => b.id).sort(), 'every banner on the plan uses the tab').toEqual(['legacyLinkBanner', 'otherTabNotice', 'saveWarnBanner', 'trackTipBox']);
      for (const b of banners) {
        expect(b.tab, `${b.id}: the tab is in the banner's colour`).toBe(b.colour);
        expect(b.icon, `${b.id}: the tab draws the icon`).toMatch(/^url\("data:image\/svg\+xml,/);
        expect(b.edge, `${b.id}: the banner has a top edge in its colour`).toContain('inset');
        expect(b.edge).toContain('5px');
        expect(b.iconInText, `${b.id}: the icon is no longer in the text`).toBe(false);
        expect(b.close, `${b.id}: the banner has a close button`).toBeTruthy();
        expect(b.close.top, `${b.id}: the close button hangs just under the top edge`).toBe(5);
        expect(b.close.right, `${b.id}: the close button sits at the right edge`).toBeLessThanOrEqual(1);
        expect(b.close.bg, `${b.id}: the close button is the grey tab used on every ✕, not the banner's colour`).not.toBe(b.colour);
        expect(b.close.hit, `${b.id}: the close button's hit area reaches past its edges`).toBe('absolute');
      }

      await expect(page.locator('#planTabs'), 'on a phone the tabs stack as an accordion').toHaveClass(/stacked/);
      for (const id of ['planSummaryBox', 'titlesInfoBox']) {
        const summary = page.locator(`#${id} .ptab-btn`);
        expect(await summary.evaluate(el => getComputedStyle(el, '::before').content), `${id}: no arrow`).toBe('none');
        await expect(page.locator(`#${id} .fold-pill`), `${id}: no Show or Hide button sits next to the close button`).toHaveCount(0);
        await expect(summary).toHaveAttribute('aria-expanded', 'false');
        await summary.click();
        await expect(summary, `${id}: tapping the tab opens it`).toHaveAttribute('aria-expanded', 'true');
        const close = await page.locator(`#${id}`).evaluate(el => { const b = el.getBoundingClientRect(), h = el.querySelector('.ptab-head').getBoundingClientRect(), c = el.querySelector('.tip-close').getBoundingClientRect(), l = el.querySelector('.ptab-label').getBoundingClientRect(); return { inHead: c.top >= h.top && c.bottom <= h.bottom, clear: c.left >= l.right, top: Math.round(c.top - b.top), right: Math.round(b.right - c.right) }; });
        expect(close.inHead, `${id}: the close button sits on the heading`).toBe(true);
        expect(close.clear, `${id}: the close button does not cover the label`).toBe(true);
        expect(close.top, `${id}: the close button sits in the top corner`).toBeLessThanOrEqual(1);
        expect(close.right, `${id}: the close button sits in the right corner`).toBeLessThanOrEqual(1);
      }

      await freshPage(page);
      await openBlankChecklist(page);
      await page.getByRole('button', { name: 'Show my plan' }).click();
      const warning = await page.locator('#checklistWarning').evaluate(el => ({ text: el.textContent.trim(), tab: getComputedStyle(el, '::before').backgroundColor, colour: getComputedStyle(el).borderLeftColor, iconInText: !!el.querySelector('.ic') }));
      expect(warning.text).toMatch(/^You cannot continue/);
      expect(warning.iconInText, 'the red message has no icon in its text').toBe(false);
      expect(warning.tab, 'the red message has its tab in red').toBe(warning.colour);
    });

    test('357. A tap on the community advice marker shows its reminder, which closes on a second tap, a tap elsewhere, Escape or scrolling', async ({ page }) => {
      const text = /^Community advice: this comes from the shared experiences of the transgender and non-binary communities, not from an official source\. What happens in your case may differ\.$/;
      await page.setViewportSize({ width: 320, height: 640 });
      await openChecklist(page);
      await page.locator('input[name="chkRegion"][value="ni"]').check();
      await page.getByRole('button', { name: 'Show my plan' }).click();
      const marker = page.locator('#planContent .community-note:visible').first();
      await marker.scrollIntoViewIfNeeded();
      expect(await marker.evaluate(el => el.tabIndex), 'the marker stays out of the tab order').toBe(-1);
      const pop = page.locator('#cnPop');
      const before = await page.locator('#planContent').evaluate(el => [...el.querySelectorAll('input:checked, details[open]')].length);
      await marker.click();
      await expect(pop).toBeVisible();
      await expect(pop).toHaveText(text);
      await expect(page.locator('#liveRegion')).toHaveText(text);
      const box = await page.evaluate(() => {
        const p = document.getElementById('cnPop').getBoundingClientRect();
        return { left: p.left, right: p.right, vw: document.documentElement.clientWidth, top: p.top, bottom: p.bottom, vh: window.innerHeight };
      });
      expect(box.left, 'the reminder stays on screen on a small phone').toBeGreaterThanOrEqual(8);
      expect(box.right).toBeLessThanOrEqual(box.vw - 8);
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.bottom).toBeLessThanOrEqual(box.vh);
      expect(await page.locator('#planContent').evaluate(el => [...el.querySelectorAll('input:checked, details[open]')].length),
        'a tap on the marker ticks nothing and opens nothing').toBe(before);
      await marker.click();
      await expect(pop, 'a second tap closes it').toBeHidden();
      await marker.click();
      await expect(pop).toBeVisible();
      await page.locator('.hero h1').click();
      await expect(pop, 'a tap elsewhere closes it').toBeHidden();
      await marker.click();
      await expect(pop).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(pop, 'Escape closes it').toBeHidden();
      await page.waitForTimeout(1600);
      await marker.click();
      await expect(pop).toBeVisible();
      await page.evaluate(() => window.dispatchEvent(new Event('scroll')));
      await page.waitForTimeout(100);
      await expect(pop, 'a scroll event that does not move the marker leaves it open').toBeVisible();
      await page.mouse.wheel(0, 200);
      await expect(pop, 'scrolling closes it, as it does not move with the page').toBeHidden();
      const reach = el => {
        el.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const dirs = el.closest('.phase-tabs') ? [[0, 15], [-15, 0], [15, 0]] : [[0, 15], [0, -15], [-15, 0], [15, 0]];
        return dirs.every(([dx, dy]) => document.elementFromPoint(cx + dx, cy + dy)?.closest('.community-note') === el);
      };
      expect(await marker.evaluate(el => !!el.closest('.phase-tabs')), 'the first marker is the one in the time tab').toBe(true);
      expect(await marker.evaluate(reach), 'the marker in the time tab, at the top edge of its step, can be tapped up to 15 pixels below, left and right of its centre, like the ✕ tabs').toBe(true);

      await page.locator('#helpBtn').click();
      const guideMarker = page.locator('#dlgUsage .community-note');
      await guideMarker.click();
      await page.waitForTimeout(300);
      await expect(pop).toBeVisible();
      await expect(page.locator('#dlgUsage')).toBeVisible();
      const onTop = await page.evaluate(() => {
        const r = document.getElementById('cnPop').getBoundingClientRect();
        return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('#cnPop') !== null;
      });
      expect(onTop, 'the reminder shows above the usage guide').toBe(true);
    });

    test('358. Step cards have a thin outline, the sticky checklist button hides what scrolls under it, and the header pause button is as big as the toolbar buttons on a phone', async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      await page.waitForTimeout(200);
      const hero = await page.evaluate(() => {
        const b = document.getElementById('heroMotionBtn').getBoundingClientRect();
        const t = document.querySelector('.hero-title').getBoundingClientRect();
        const tool = document.getElementById('settingsBtn').getBoundingClientRect();
        return { w: b.width, h: b.height, toolW: tool.width, gap: b.left - t.right, overlapY: b.bottom > t.top && b.top < t.bottom };
      });
      expect(hero.w, 'the pause button matches the toolbar buttons').toBe(hero.toolW);
      expect(hero.h).toBe(44);
      if (hero.overlapY) expect(hero.gap, 'the heading stays clear of the pause button').toBeGreaterThanOrEqual(4);
      await page.setViewportSize({ width: 1100, height: 800 });
      await page.waitForTimeout(200);
      expect(await page.locator('#heroMotionBtn').evaluate(el => el.getBoundingClientRect().width), 'wider screens keep the smaller button').toBe(36);

      await page.setViewportSize({ width: 390, height: 844 });
      await openChecklist(page);
      await page.getByRole('button', { name: 'Show my plan' }).click();
      const cards = await page.locator('#planContent section.phase[data-phase-key]').evaluateAll(els => els.map(el => {
        const cs = getComputedStyle(el);
        return { top: cs.borderTopWidth, right: cs.borderRightWidth, bottom: cs.borderBottomWidth, left: cs.borderLeftWidth, rightColour: cs.borderRightColor, leftColour: cs.borderLeftColor, topColour: cs.borderTopColor, next: el.classList.contains('is-next'), shadow: cs.boxShadow };
      }));
      const border = await page.evaluate(() => { const d = document.createElement('div'); d.style.color = 'var(--border)'; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; });
      expect(cards.length).toBeGreaterThan(1);
      for (const c of cards) {
        expect([c.top, c.right, c.bottom, c.left]).toEqual(['1px', '1px', '1px', '5px']);
        expect(c.rightColour, 'the outline is the same grey as other cards').toBe(border);
        expect(c.leftColour, 'the left edge keeps the step colour').not.toBe(border);
        if (c.next) {
          expect(c.topColour, 'the next step has its top edge in its own colour').toBe(c.leftColour);
          expect(c.shadow).toContain('4px');
        } else expect(c.topColour).toBe(border);
      }
      expect(cards.filter(c => c.next).length).toBe(1);

      await page.getByRole('button', { name: 'Plan menu' }).click();
      await page.locator('#ubMakeChangesBtn').click();
      const bar = page.locator('#checklistStickyBar');
      await expect(bar).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 900));
      await page.waitForTimeout(200);
      const under = await page.evaluate(() => {
        const bar = document.getElementById('checklistStickyBar');
        const btn = bar.querySelector('button').getBoundingClientRect();
        const r = bar.getBoundingClientRect();
        const bg = getComputedStyle(bar).backgroundImage;
        const x = btn.left + 4, y = (r.bottom + btn.bottom) / 2;
        const atGap = document.elementFromPoint(x, Math.min(y, window.innerHeight - 1));
        return { bg, gapIsBar: !!atGap && (atGap === bar || bar.contains(atGap)) };
      });
      expect(under.bg, 'the bar has a background that fades in above the button').toContain('linear-gradient');
      expect(under.gapIsBar, 'nothing shows through the space under the button').toBe(true);
    });

    test('359. Toolbar button names slide out quickly on hover, so the buttons beside them move only briefly', async ({ page }) => {
      await page.setViewportSize({ width: 1100, height: 800 });
      await openChecklist(page);
      await page.getByRole('button', { name: 'Show my plan' }).click();
      const btn = page.locator('#resetProgressBtn');
      const timing = await btn.locator('.ub-label').evaluate(el => {
        const cs = getComputedStyle(el);
        const props = cs.transitionProperty.split(',').map(x => x.trim());
        const secs = v => v.split(',').map(x => parseFloat(x));
        const dur = secs(cs.transitionDuration), delay = secs(cs.transitionDelay);
        return props.map((p, i) => ({ p, total: Math.round((dur[i % dur.length] + delay[i % delay.length]) * 1000) / 1000 }));
      });
      for (const t of timing) expect(t.total, `${t.p} finishes within 0.15 seconds`).toBeLessThanOrEqual(0.15);
      const next = page.locator('#reorderToggleBtn');
      const before = await next.evaluate(el => el.getBoundingClientRect().left);
      await btn.hover();
      await page.waitForTimeout(250);
      const label = await btn.locator('.ub-label').evaluate(el => ({ opacity: getComputedStyle(el).opacity, width: el.getBoundingClientRect().width }));
      expect(label.opacity, 'the name is fully shown a quarter of a second after hovering').toBe('1');
      expect(label.width).toBeGreaterThan(20);
      expect(await next.evaluate(el => el.getBoundingClientRect().left), 'the next button has already settled').toBeGreaterThan(before);
    });

    test('360. Links with no colour of their own use the site link colour in dark mode, so a visited link never turns dark purple', async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.reload();
      const look = await page.evaluate(() => {
        for (const id of ['welcomeOutdated']) { let n = document.getElementById(id); while (n) { n.classList?.remove('hidden'); n = n.parentElement; } }
        const probe = document.createElement('div'); probe.style.color = 'var(--primary)'; document.body.append(probe);
        const primary = getComputedStyle(probe).color; probe.remove();
        const link = document.querySelector('#welcomeOutdated .welcome-changes a');
        const defaults = ['rgb(0, 0, 238)', 'rgb(85, 26, 139)', 'rgb(158, 158, 255)', 'rgb(208, 173, 240)'];
        const unstyled = [...document.querySelectorAll('a[href]')].filter(a => defaults.includes(getComputedStyle(a).color)).map(a => a.textContent.trim().slice(0, 40));
        const rule = [...document.styleSheets].some(sh => { try { return [...sh.cssRules].some(r => r.selectorText === ':where(a)'); } catch (e) { return false; } });
        return { primary, link: getComputedStyle(link).color, unstyled, rule };
      });
      expect(look.link, 'Recent changes on the out of date screen is in the site link colour').toBe(look.primary);
      expect(look.unstyled, 'no link is left in the browser\'s own colours').toEqual([]);
      expect(look.rule, 'the rule covers visited links too, which the page cannot read back').toBe(true);
    });
  });

  test.describe('Content integrity', () => {
    test('93. Plan item and service content matches the committed snapshot', async ({ page }) => {
      const { extractContentMap } = require('./content-snapshot-lib');
      const expected = JSON.parse(fs.readFileSync(path.resolve('content-snapshots.json'), 'utf8'));
      const actual = await page.evaluate(extractContentMap);
      expect(actual).toEqual(expected);
    });

    test('98. Checklist inputs reflect wizardState for every CHK_MAP field and tri-state document radios', async ({ page }) => {
      await openChecklist(page);
      const chkMap = await page.evaluate(() => window.CHK_MAP);
      for (const [id, prop] of chkMap) {
        for (const val of ['yes', 'no']) {
          await page.evaluate(({ prop, val }) => {
            window.wizardState[prop] = val;
            window.renderChecklist();
          }, { prop, val });
          const checked = await page.locator('#' + id).isChecked();
          expect(checked, `#${id} (wizardState.${prop}) should be ${val === 'yes'} when set to '${val}'`).toBe(val === 'yes');
        }
      }
      for (const [prop, name] of [['driving', 'chkDrivingLicenceOpt'], ['passport', 'chkPassportOpt']]) {
        for (const val of ['needs_update', 'updated', 'none']) {
          await page.evaluate(({ prop, val }) => {
            window.wizardState[prop] = val;
            window.renderChecklist();
          }, { prop, val });
          const checkedVal = await page.locator(`input[name="${name}"]:checked`).getAttribute('value');
          expect(checkedVal, `${name} should show '${val}' when wizardState.${prop} is '${val}'`).toBe(val);
        }
      }
      for (const val of ['no', 'yes', 'updated']) {
        await page.evaluate((val) => {
          window.wizardState.grc = val;
          window.wizardState.birthCert = 'no';
          window.renderChecklist();
        }, val);
        const checkedVal = await page.locator('input[name="chkGRCOpt"]:checked').getAttribute('value');
        expect(checkedVal, `chkGRCOpt should show '${val}' when wizardState.grc is '${val}'`).toBe(val);
      }
      await page.evaluate(() => { window.wizardState.employment = 'needs_update'; window.renderChecklist(); });
      await expect(page.locator('#chkEmployedNeeds')).toBeChecked();
      await page.evaluate(() => { window.wizardState.employment = 'updated'; window.renderChecklist(); });
      await expect(page.locator('#chkEmployedUpdated')).toBeChecked();
      await page.evaluate(() => { window.wizardState.employment = 'no'; window.renderChecklist(); });
      await expect(page.locator('#chkEmployedNo')).toBeChecked();
      await page.evaluate(() => {
        for (const k of ['region', 'regionOutsideUK', 'birthRegion', 'birthOutsideUK', 'goal', 'driving', 'passport', 'visa', 'employment', 'grc']) delete window.wizardState[k];
        window.wizardState.birthCert = 'no';
        window.renderChecklist();
      });
      const stillChecked = await page.evaluate(() => ['chkRegion', 'chkBirthRegion', 'chkDrivingLicenceOpt', 'chkPassportOpt', 'chkVisaOpt', 'chkEmployment', 'chkGRCOpt']
        .filter(n => document.querySelector(`input[name="${n}"]:checked`)));
      expect(stillChecked, 'an unanswered question shows no answer rather than a default').toEqual([]);
      await expect(page.locator('#chkGoalName')).not.toBeChecked();
      await expect(page.locator('#chkGoalGender')).not.toBeChecked();
    });

    test('146. Every data-action resolves to a handler, and no inline event handlers remain', async ({ page }) => {
      const source = fs.readFileSync(filePath.replace(/^file:\/\//, ''), 'utf8');
      const inline = source.match(/\son(click|change|input|submit|keydown|keyup)\s*=/gi) || [];
      expect(inline).toEqual([]);

      const before = await page.evaluate(() => {
        const els = [...document.querySelectorAll('[data-action]')];
        return {
          total: els.length,
          unresolved: [...new Set(els.map(el => el.dataset.action))]
            .filter(a => typeof window.ACTIONS[a] !== 'function'),
        };
      });
      expect(before.total).toBeGreaterThan(50);
      expect(before.unresolved).toEqual([]);

      await openMultiPhasePlan(page);

      const after = await page.evaluate(() => {
        const els = [...document.querySelectorAll('[data-action]')];
        return {
          total: els.length,
          unresolved: [...new Set(els.map(el => el.dataset.action))]
            .filter(a => typeof window.ACTIONS[a] !== 'function'),
        };
      });
      expect(after.total).toBeGreaterThan(before.total);
      expect(after.unresolved).toEqual([]);
    });

    test('149. A question note sits below its question, never beside it', async ({ page }) => {
      await openChecklist(page);

      expect(await page.locator('.chk-q--flex').count(),
        '.chk-q--flex laid its children out in a row, so a note landed next to the question').toBe(0);

      const boxes = await page.locator('#wrapVisa').evaluate(el => {
        const p = el.querySelector('.chk-q');
        const note = p.querySelector('.note');
        const r = document.createRange();
        r.setStart(p.firstChild, 0);
        r.setEnd(p.firstChild, p.firstChild.length);
        const q = r.getBoundingClientRect();
        const n = note.getBoundingClientRect();
        return { qBottom: q.bottom, qLeft: q.left, nTop: n.top, nLeft: n.left };
      });
      expect(boxes.nTop).toBeGreaterThanOrEqual(boxes.qBottom - 1);
      expect(Math.abs(boxes.nLeft - boxes.qLeft)).toBeLessThan(2);
    });

    test('154. Every community advice marker opens a paragraph rather than floating mid-sentence', async ({ page }) => {
      const floating = await page.evaluate(() => {
        const all = { ...window.PLAN_ITEMS, ...window.SERVICES };
        const out = [];
        const walk = (node, path) => {
          if (typeof node === 'string') {
            const re = /(.{0,3})<span class="community-note"/g;
            let m;
            while ((m = re.exec(node))) if (!m[1].endsWith('<p>') && !m[1].endsWith('> ')) out.push(path);
          } else if (node && typeof node === 'object') {
            Object.entries(node).forEach(([k, v]) => walk(v, path + '.' + k));
          }
        };
        walk(all, '');
        return [...new Set(out)];
      });
      expect(floating).toEqual([]);
    });

    test('169. Cost badges are green for free, yellow for small and medium cost, and red for higher cost', async ({ page }) => {
      const url = await getShareUrl(page, { goal: 'both', reg: 'e', emp: 'needs_update', stu: true, dp: false,
        dl: 'needs_update', pass: 'needs_update', grc: true, bc: true, srv: 'banks' });
      await gotoUntil(page, url, () => page.evaluate(() =>
        ['welcomeBackView', 'planView'].some(id => !document.getElementById(id).classList.contains('hidden'))));
      if (await page.locator('#ageConfirmShared').isVisible()) await checkAgeGateShared(page);
      await expect(page.locator('#planView')).toBeVisible();
      const tone = { 'Free': 'success', 'Small cost': 'simultaneous', 'Medium cost': 'simultaneous', 'Higher cost': 'urgent' };
      const badge = { success: 'badge-green', simultaneous: 'badge-yellow', urgent: 'badge-red' };
      const found = await page.locator('#planContent .item-badge').evaluateAll(els => els
        .filter(el => el.textContent.includes('Approximate cost'))
        .map(el => el.classList.contains('split-badge')
          ? { split: Array.from(el.querySelectorAll('[aria-hidden="true"]')).map(s => [s.textContent, s.style.color]) }
          : { label: el.lastChild.textContent, cls: el.className }));
      expect(found.length).toBeGreaterThan(5);
      for (const f of found) {
        if (f.split) for (const [text, colour] of f.split) expect(colour, text).toBe(`var(--${tone[text]})`);
        else expect(f.cls, f.label).toContain(badge[tone[f.label]]);
      }
      await expect(page.locator('li[data-item-id="trk_grc_docs"] .item-badge.badge-yellow', { hasText: 'Approximate cost' })).toHaveText('Approximate cost: Small cost');
    });

    test('174. The security policy allows only the page\'s own scripts by their hashes, and still lets the page talk to its own site', async ({ page }) => {
      test.setTimeout(20000);
      {
        const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
        expect(csp, 'Cloudflare adds a check that posts to /cdn-cgi on this site, which connect-src \'none\' blocks').toContain("connect-src 'self'");
        for (const d of ["base-uri 'none'", "form-action 'none'", "object-src 'none'"]) expect(csp).toContain(d);
      }
      await freshPage(page);
      {
        const { inlineScriptHashes, scriptSrc } = require('./csp-hash-lib');
        const html = fs.readFileSync(path.resolve('..', 'index.html'), 'utf8');
        const sources = scriptSrc(html);
        expect(sources, 'the policy must have a script-src').not.toBeNull();
        expect(sources, 'inline scripts are allowed by hash, not in general').not.toContain("'unsafe-inline'");
        expect(sources.filter(s => s.startsWith("'sha256-")).sort(),
          'after editing a script, run: npm run update-csp-hashes').toEqual(inlineScriptHashes(html).sort());
        await page.addInitScript(() => {
          window.__cspViolations = [];
          document.addEventListener('securitypolicyviolation', e => window.__cspViolations.push(`${e.violatedDirective} ${e.blockedURI}`));
        });
        await page.reload();
        await page.getByRole('button', { name: 'Start here' }).click();
        await expect(page.locator('#wizardView')).toBeVisible();
        expect(await page.evaluate(() => window.__cspViolations), 'the page runs without breaking its own policy').toEqual([]);
      }
    });

    test('178. Download this page saves the page without what the host adds to it', async ({ page }) => {
      const original = fs.readFileSync(path.resolve('..', 'index.html'), 'utf8');
      const origin = 'https://bemyself.test';
      const served = original
        .replace('<body>\n', `<body><a href="${origin}/cdn-cgi/content?id=x" aria-hidden="true" style="display:none"></a>\n`)
        .replace('</script>\n</body>', "</script>\n<script>(function(){var s='/cdn-cgi/challenge-platform/scripts/jsd/main.js';})();</script></body>");
      expect(served).not.toBe(original);
      await page.route(`${origin}/**`, route => route.fulfill({ status: 200, contentType: 'text/html', body: served }));
      await page.goto(`${origin}/`);
      await page.locator('#dlgSettings').evaluate(d => d.showModal());
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#offlineDownloadBtn').click()]);
      expect(download.suggestedFilename()).toBe('bemyself.html');
      const saved = fs.readFileSync(await download.path(), 'utf8');
      expect(saved, 'the saved copy must match the published file byte for byte').toBe(original);
    });

    test('179. llms.txt and ai-catalog.json pass Lighthouse\'s checks', async ({ page }) => {
      test.setTimeout(20000);
      {
        const text = fs.readFileSync(path.resolve('..', 'llms.txt'), 'utf8');
        expect(text.length, 'Lighthouse fails a file under 50 characters').toBeGreaterThanOrEqual(50);
        expect(text, 'Lighthouse needs a "# " heading').toMatch(/^\s*#\s+.+/m);
        expect(text, 'Lighthouse needs at least one Markdown link').toMatch(/\[.+\]\(.+\)/);
        expect(text.startsWith('---'), 'a leading --- is read as front matter and hides the heading').toBe(false);
        expect(text).not.toContain('\u2014');
        const links = [...text.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)].map(m => m[1]);
        expect(links.length).toBeGreaterThan(0);
        for (const link of links) {
          expect(link, 'links must be absolute, since AI tools read this file on its own').toMatch(/^https:\/\//);
          const url = new URL(link);
          if (url.hostname === 'github.com') {
            const file = url.pathname.replace(/^\/be-myself-uk\/planner\/blob\/main\//, '');
            expect(fs.existsSync(path.resolve('..', file)), `${link} points to a file that is not in the repository`).toBe(true);
          } else {
            expect(url.hostname).toBe('bemyself.uk');
          }
        }
      }
      await freshPage(page);
      {
        const raw = fs.readFileSync(path.resolve('..', '.well-known', 'ai-catalog.json'), 'utf8');
        const catalog = JSON.parse(raw);
        expect(Object.keys(catalog).every(k => ['specVersion', 'host', 'entries'].includes(k)),
          'the schema rejects any other root field').toBe(true);
        expect(catalog.specVersion).toBe('1.0');
        expect(Array.isArray(catalog.entries)).toBe(true);
        expect('collections' in catalog, 'top-level collections were removed from the spec').toBe(false);
        if (catalog.host) {
          expect(Object.keys(catalog.host).every(k => ['displayName', 'identifier', 'documentationUrl', 'logoUrl', 'trustManifest'].includes(k)),
            'the schema rejects any other host field').toBe(true);
          expect(typeof catalog.host.displayName).toBe('string');
          if (catalog.host.documentationUrl) expect(catalog.host.documentationUrl).toMatch(/^https:\/\//);
        }
        for (const entry of catalog.entries) {
          expect(entry.identifier).toMatch(/^urn:air:[^:]+:[^:]+:[^:]+$/);
          expect(typeof entry.displayName).toBe('string');
          expect(typeof entry.type).toBe('string');
          expect(('url' in entry) !== ('data' in entry), 'each entry needs exactly one of url or data').toBe(true);
        }
      }
    });

    test('196. Costs are shown as labels, with one deliberate exception for an exact fee', async ({ page }) => {
      const html = fs.readFileSync(path.resolve('..', 'index.html'), 'utf8');
      const withAmounts = html.split('\n').filter(l => /[£€]\s?\d/.test(l));
      expect(withAmounts, 'fees change often, so only the statutory declaration swearing fee is given as an amount').toHaveLength(1);
      expect(withAmounts[0]).toContain('Statutory declaration for GRC');
      const { extractContentMap } = require('./content-snapshot-lib');
      const content = await page.evaluate(extractContentMap);
      const priced = Object.entries(content).filter(([, text]) => /[£€]\s?\d/.test(text)).map(([key]) => key);
      expect(priced, 'plan and service text uses Free, Small cost, Medium cost or Higher cost instead').toEqual([]);
    });

    test('197. The page title, heading, search description, preview image and sitemap date are correct and within limits', async ({ page }) => {
      test.setTimeout(40000);
      {
        const meta = await page.evaluate(() => {
          const get = (sel) => document.querySelector(sel)?.getAttribute('content');
          return {
            title: document.title,
            ogTitle: get('meta[property="og:title"]'),
            twitterTitle: get('meta[name="twitter:title"]'),
            description: get('meta[name="description"]'),
            ogDescription: get('meta[property="og:description"]'),
            twitterDescription: get('meta[name="twitter:description"]'),
            ogImage: get('meta[property="og:image"]'),
            twitterImage: get('meta[name="twitter:image"]'),
            twitterCard: get('meta[name="twitter:card"]'),
            ogImageWidth: get('meta[property="og:image:width"]'),
            ogImageHeight: get('meta[property="og:image:height"]'),
            ogImageAlt: get('meta[property="og:image:alt"]'),
            twitterImageAlt: get('meta[name="twitter:image:alt"]'),
            ld: Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map(s => s.textContent),
          };
        });
        expect(meta.title.length, 'longer titles are cut off in search results').toBeLessThanOrEqual(60);
        expect(meta.description.length, 'longer descriptions are cut off in search results').toBeLessThanOrEqual(160);
        expect(meta.ogTitle).toBe(meta.title);
        expect(meta.twitterTitle).toBe(meta.title);
        expect(meta.ogDescription).toBe(meta.description);
        expect(meta.twitterDescription).toBe(meta.description);
        expect(meta.ogImage).toBe('https://bemyself.uk/og-image.png');
        expect(meta.twitterImage).toBe(meta.ogImage);
        expect(meta.twitterCard, 'the image is wide, and a plain summary card crops it to a small square').toBe('summary_large_image');
        const png = fs.readFileSync(path.resolve('..', 'og-image.png'));
        expect([meta.ogImageWidth, meta.ogImageHeight], 'the declared size must match the PNG itself')
          .toEqual([String(png.readUInt32BE(16)), String(png.readUInt32BE(20))]);
        expect(meta.ogImageAlt).toBeTruthy();
        expect(meta.twitterImageAlt).toBe(meta.ogImageAlt);
        const blocks = meta.ld.map(text => JSON.parse(text));
        const entries = blocks.flatMap(b => Array.isArray(b) ? b : [b]);
        const app = entries.find(e => e['@type'] === 'WebApplication');
        expect(app.applicationCategory, 'a category Google supports for web applications').toBe('ReferenceApplication');
        expect(app.description).toBe(meta.description);
        expect(app.image).toBe(meta.ogImage);
        expect(app.featureList.length).toBeGreaterThan(5);
        expect(entries.some(e => e['@type'] === 'WebSite' && e.url === 'https://bemyself.uk/')).toBe(true);
      }
      await freshPage(page);
      {
        const h1 = page.getByRole('heading', { level: 1 });
        await expect(h1).toHaveAccessibleName(/Change your name and gender marker in the UK/);
        await expect(page.locator('.hero p'), 'the tagline is part of the h1 now').toHaveCount(0);
        await openChecklist(page);
        await expect(page.locator('.hero .hero-tagline')).toBeVisible();
      }
      await freshPage(page);
      {
        const png = fs.readFileSync(path.resolve('..', 'og-image.png'));
        expect(png.subarray(0, 8).toString('hex'), 'PNG signature').toBe('89504e470d0a1a0a');
        expect(png.subarray(12, 16).toString('ascii')).toBe('IHDR');
        expect([png.readUInt32BE(16), png.readUInt32BE(20)], 'the usual size for wide link previews').toEqual([1200, 630]);
        const sitemap = fs.readFileSync(path.resolve('..', 'sitemap.xml'), 'utf8');
        const lastmod = sitemap.match(/<lastmod>(\d{4}-\d{2}-\d{2})<\/lastmod>/);
        expect(lastmod, 'bump-version.yml keeps this date current').not.toBeNull();
        const date = new Date(lastmod[1] + 'T00:00:00Z');
        expect(date.toISOString().slice(0, 10)).toBe(lastmod[1]);
      }
      await freshPage(page);
      {
        const line = (await page.locator('.hero .hero-tagline').textContent()).trim();
        const title = 'Be myself: ' + (/^[A-Z]{2,}\b/.test(line) ? line : line[0].toLowerCase() + line.slice(1));
        expect(await page.title(), 'the page title and the heading line must say the same thing').toBe(title);
        expect(title.length, 'titles of 50 to 60 characters fill the space search results give them').toBeGreaterThanOrEqual(50);
        expect(title.length, 'longer titles are cut off in search results').toBeLessThanOrEqual(60);
        const alt = await page.locator('meta[property="og:image:alt"]').getAttribute('content');
        expect(alt.startsWith(title + '.'), 'the preview image shows the heading line, so its alt text starts with the title').toBe(true);
        const site = await page.evaluate(() => [...document.querySelectorAll('script[type="application/ld+json"]')]
          .map(s => JSON.parse(s.textContent)).flat().find(e => e['@type'] === 'WebSite'));
        expect(site.alternateName, 'Google may not use a common phrase as a site name, so the domain is given as the fallback').toBe('bemyself.uk');
      }
    });

    test('214. The source and link domain checks pass their self-tests and report changes clearly', async ({ page }) => {
      test.setTimeout(40000);
      {
        const { sourcesToCheck, normaliseText } = require('./source-snapshot-lib');
        const entries = [
          { name: 'Home page', url: 'https://www.nhsinform.scot/', lastVerified: '2026-10-01' },
          { name: 'Guidance page', url: 'https://www.nhsinform.scot/healthy-living/screening/', lastVerified: '2026-10-01' },
          { name: 'Form', url: 'https://www.experian.co.uk/consumer/product-factsheets/GRA-Welcome-Pack-2018.pdf', lastVerified: '2026-10-01' },
        ];
        expect(sourcesToCheck(entries).map(e => e.name),
          'a home page changes all the time and carries no specific guidance').toEqual(['Guidance page', 'Form']);
        expect(normaliseText('            Read more about\u00a0AAA   screening\n        \n\nNext line  '),
          'issues #1, #5 and #9 were full of lines that differed only in spacing').toBe('Read more about AAA screening\nNext line');
      }
      await freshPage(page);
      {
        const { execFileSync } = require('child_process');
        expect(() => execFileSync('python3', [path.resolve('..', '.github', 'scripts', 'check_link_domains.py'), '--selftest'], { stdio: 'pipe' }),
          'run python3 .github/scripts/check_link_domains.py --selftest to see which rule failed').not.toThrow();
      }
      await freshPage(page);
      {
        const { formatSourceChanges } = require('./source-snapshot-lib');
        const before = [
          'Same line',
          'Registering ‘a charge’ release',
          'You register release of a charge at Land Registry by',
          'A document confirming you have paid off your mortgage debt is called ‘a release’.',
          'This paragraph was taken out completely and has nothing like it below.',
        ].join('\n');
        const after = [
          'Same line',
          'Registering release of a charge at Land Registry',
          'You can register release of a charge at Land Registry by',
          'A document confirming you have paid off your mortgage debt is called a release.',
          'A brand new paragraph with ```code fences``` in it.',
        ].join('\n');
        const report = formatSourceChanges(before, after);
        expect(report).toContain('3 changed lines: 2 with wording changes, 1 with punctuation, spacing or capitals only. 1 line removed, 1 line added.');
        expect(report, 'issue #15 listed every old line, then every new line, so small edits were hard to spot').toContain(
          '  2. added `can`\n     ```diff\n     - You register release of a charge at Land Registry by\n     + You can register release of a charge at Land Registry by\n     ```');
        expect(report, 'quote marks alone are not a wording change, so the line is folded away').toMatch(
          /<details><summary>1 line with punctuation, spacing or capitals only<\/summary>[\s\S]*called ‘a release’\.[\s\S]*<\/details>/);
        expect(report).toContain('**Removed lines**\n\n  ```diff\n  - This paragraph was taken out completely');
        expect(report, 'page text must not be able to close the code fence').not.toContain('```code');
        const many = Array.from({ length: 16 }, (_, i) => `Line number ${i} says ‘hello’ here`);
        expect(formatSourceChanges(many.join('\n'), many.map(l => l.replace(/[‘’]/g, '')).join('\n'))).toContain('  And 1 more.');
      }
      await freshPage(page);
      {
        const { execFileSync } = require('child_process');
        expect(() => execFileSync('python3', [path.resolve('..', '.github', 'scripts', 'check_source_updates.py'), '--selftest'], { stdio: 'pipe' }),
          'run python3 .github/scripts/check_source_updates.py --selftest to see which rule failed').not.toThrow();
        const { sourcesToCheck } = require('./source-snapshot-lib');
        const entries = [
          { name: 'Section one', url: 'https://www.gov.uk/government/publications/x/y#one', lastVerified: '2026-10-01' },
          { name: 'Section two', url: 'https://www.gov.uk/government/publications/x/y#two', lastVerified: '2026-10-01' },
        ];
        expect(sourcesToCheck(entries).map(e => e.url), 'two anchors on one page are one page to fetch').toEqual(['https://www.gov.uk/government/publications/x/y']);
        const lib = fs.readFileSync(path.resolve('source-snapshot-lib.js'), 'utf8');
        expect(lib, 'a 404 or 500 page must count as a failed check, not as new page text').toMatch(/status\(\) >= 400/);
        const check = fs.readFileSync(path.resolve('source-content-check.js'), 'utf8');
        expect(check, 'writing a new snapshot keeps the old text for any page that could not be fetched').toMatch(/keepPrevious\(entry\.url\)/);
      }
    });

    test('237. Every link to an official site has its own entry in SOURCES.md', async () => {
      const community = new Set(['transactual.org.uk', 'github.com', 'www.rainbowmigration.org.uk', 'teni.ie', 'mermaidsuk.org.uk',
        'genderedintelligence.co.uk', 'freedeedpoll.org.uk', 'www.scottishtrans.org', 'www.reddit.com', 'www.gires.org.uk',
        'transaid.cymru', 'switchboard.lgbt', 'lgbt.foundation', 'creativecommons.org', 'cliniq.org.uk', 'bemyself.uk']);
      const norm = u => u.split('#')[0].replace(/\/$/, '');
      const html = fs.readFileSync(path.resolve('..', 'index.html'), 'utf8');
      const sources = fs.readFileSync(path.resolve('..', 'SOURCES.md'), 'utf8');
      const listed = new Set([...sources.matchAll(/<(https?:\/\/[^>\s]+)>/g)].map(m => norm(m[1])));
      const links = [...new Set([...html.matchAll(/href="(https?:\/\/[^"]+)"/g)].map(m => norm(m[1])))];
      expect(links.length, 'the page should have links to check').toBeGreaterThan(50);
      const missing = links.filter(u => !community.has(new URL(u).hostname) && !listed.has(u));
      expect(missing, 'add an entry to SOURCES.md for each official link, or add a community organisation\'s host to the list in this test').toEqual([]);
    });

    test('239. No file in the repository uses an em dash or an en dash', async () => {
      const { execFileSync } = require('child_process');
      const root = path.resolve('..');
      const files = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n')
        .filter(f => f && !/\.png$/.test(f) && f !== 'tests/source-content-snapshots.json');
      expect(files.length, 'git should list the repository files').toBeGreaterThan(20);
      const withDashes = files.filter(f => /[\u2013\u2014]/.test(fs.readFileSync(path.join(root, f), 'utf8')));
      expect(withDashes, 'use a comma, a full stop or brackets instead; the source snapshots are skipped because they quote other sites').toEqual([]);
    });

    test('249. The privacy wording matches what New plan keeps, makes no unqualified claims, and ends with when it last changed', async ({ page }) => {
      test.setTimeout(20000);
      {
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await page.locator('#settingsBtn').click();
        await page.locator('#dlgSettings').getByLabel('Dark').check();
        await page.locator('#dlgSettings').getByRole('button', { name: 'Close' }).click();
        await page.locator('#ubRestartBtn').click();
        await page.getByRole('button', { name: /Confirm/ }).click();
        await expect(page.locator('#startView')).toBeVisible();
        const kept = await page.evaluate(() => Object.keys(localStorage).sort());
        expect(kept, 'the Privacy panel and README name exactly what New plan keeps').toEqual(['disclaimerSeen', 'theme']);
        const privacy = await page.evaluate(() => document.querySelector('#dlgPrivacy .dialog-body').textContent.replace(/\s+/g, ' '));
        const about = await page.evaluate(() => document.querySelector('#dlgAbout').textContent.replace(/\s+/g, ' '));
        const readme = fs.readFileSync(path.resolve('..', 'README.md'), 'utf8').replace(/\s+/g, ' ');
        for (const [where, text] of Object.entries({ privacy, readme })) {
          expect(text, `${where}: any host receives request details, so nothing can promise that no personal data is collected`).not.toMatch(/No personal (information|data) is collected/i);
          expect(text, `${where}: New plan keeps the theme, the keyboard shortcut setting and a note that the disclaimer was seen`).toMatch(/keeps your theme and keyboard shortcut choices and a note that you have seen the disclaimer/);
          expect(text, `${where}: those kept settings can show that the planner was used`).toMatch(/could show that the planner has been used/);
          expect(text, `${where}: Base64 is encoding, not encryption`).toMatch(/not encrypted/);
          expect(text, `${where}: the host receives technical request information`).toContain('IP address');
          expect(text, `${where}: quick exit hides the page but deletes nothing`).toMatch(/does not delete your saved plan, your browser history, anything you have copied, or any link you have shared/);
          expect(text, `${where}: the host's security settings can change without notice`).toMatch(/may change at any time without notice/);
        }
        expect(about, 'the answer to "Is my information safe?" should not start with an unqualified yes').not.toMatch(/Is my information safe\? Yes\./);
      }
      await freshPage(page);
      {
        const recorded = {
          dlgPrivacy: { date: 'December 2026', fingerprint: '75303bbc71cf1c11' },
          dlgDisclaimer: { date: 'December 2026', fingerprint: '6ebfaa56859cccab' },
        };
        for (const [id, { date, fingerprint }] of Object.entries(recorded)) {
          const found = await page.evaluate((id) => {
            const body = document.querySelector(`#${id} .dialog-body`);
            const last = body.lastElementChild;
            const copy = body.cloneNode(true);
            copy.querySelectorAll('.panel-updated, button').forEach((el) => el.remove());
            return { lastClass: last.className, lastText: last.textContent.trim(), count: body.querySelectorAll('.panel-updated').length, wording: copy.textContent.replace(/\s+/g, ' ').trim() };
          }, id);
          expect(found.count, `${id} has one Last updated line`).toBe(1);
          expect(found.lastClass, `${id}: the Last updated line is the last thing in the panel`).toBe('panel-updated');
          expect(found.lastText, `${id}: month and year in words, like the footer and the changelogs`).toMatch(/^Last updated: (January|February|March|April|May|June|July|August|September|October|November|December) 20\d\d$/);
          expect(found.lastText, `${id}: the date recorded here goes with the wording below`).toBe(`Last updated: ${date}`);
          const actual = require('crypto').createHash('sha256').update(found.wording).digest('hex').slice(0, 16);
          expect(actual, `${id}: the wording changed. Set its Last updated line to the month the release goes live, then record the new date and this fingerprint here`).toBe(fingerprint);
        }
      }
    });

    test('250. Returning visitors see a privacy update notice until they dismiss it or it expires', async ({ page }) => {
      await beforePrivacyUpdateEnds(page);
      const tip = page.locator('#privacyUpdateTip');
      await expect(tip, 'a first visit has no saved plan, so there is nothing to tell them about').toBeHidden();
      await openChecklist(page);
      await page.getByRole('button', { name: 'Show my plan' }).click();
      await reloadUntil(page, () => page.locator('#welcomeNormal').isVisible());
      await expect(tip).toBeVisible();
      await expect(tip).toContainText('Privacy policy recently updated. Use is not impacted.');
      await tip.getByRole('button', { name: 'Privacy policy' }).click();
      await expect(page.locator('#dlgPrivacy')).toBeVisible();
      await page.keyboard.press('Escape');
      await tip.getByRole('button', { name: 'Dismiss the privacy update notice' }).click();
      await expect(tip).toBeHidden();
      await expect(page.getByRole('button', { name: 'Continue my plan' }), 'focus moves on rather than being lost with the hidden notice').toBeFocused();
      await reloadUntil(page, () => page.evaluate(() => localStorage.getItem('privacyUpdateSeen') === window.PRIVACY_UPDATE_ID && !document.getElementById('welcomeNormal').classList.contains('hidden')));
      await expect(tip, 'a dismissed notice stays dismissed').toBeHidden();
      await page.evaluate(() => localStorage.setItem('privacyUpdateSeen', '1'));
      await reloadUntil(page, () => page.evaluate(() => localStorage.getItem('privacyUpdateSeen') === '1' && !document.getElementById('welcomeNormal').classList.contains('hidden')));
      await expect(tip, 'someone who dismissed the earlier notice sees it once more after the privacy panel changed again').toBeVisible();
      await page.evaluate(() => localStorage.removeItem('privacyUpdateSeen'));
      await page.clock.setFixedTime(new Date('2027-02-01T00:00:00Z'));
      await reloadUntil(page, () => page.locator('#welcomeNormal').isVisible());
      await expect(tip, 'the notice is temporary and stops showing after its end date').toBeHidden();
    });

    test('254. Both changelogs list every release at the top, linked to its heading, and have the same releases', async () => {
      const slug = name => name.toLowerCase().replace(/[^\w\s-]/g, '').replace(/\s/g, '-');
      expect(slug('October 2026 /2'), 'GitHub drops the brackets and the slash, as its own anchors on main show').toBe('october-2026-2');
      const releasesOf = {};
      for (const file of ['CHANGELOG.md', 'CHANGELOG-TECHNICAL.md']) {
        const log = fs.readFileSync(path.resolve('..', file), 'utf8');
        const releases = [...log.matchAll(/^## \[(.+)\]$/gm)].map(m => m[1]);
        expect(releases.length, file).toBeGreaterThan(10);
        const list = log.slice(log.indexOf('Releases:'), log.indexOf('\n## ['));
        const entries = [...list.matchAll(/^- \[(.+)\]\(#(.+)\)$/gm)].map(m => ({ name: m[1], anchor: m[2] }));
        expect(entries.map(e => e.name), `${file}: add each new release to the list at the top, newest first`).toEqual(releases);
        for (const e of entries) {
          expect(e.anchor, `${file}: ${e.name} links to the anchor GitHub gives its heading`).toBe(slug(e.name));
        }
        releasesOf[file] = releases;
      }
      expect(releasesOf['CHANGELOG.md'], 'a release in one changelog is in the other').toEqual(releasesOf['CHANGELOG-TECHNICAL.md']);
      const simple = fs.readFileSync(path.resolve('..', 'CHANGELOG.md'), 'utf8');
      expect(simple, 'the short changelog points to the full one').toContain('](CHANGELOG-TECHNICAL.md)');
      expect([...new Set([...simple.matchAll(/^### (.+)$/gm)].map(m => m[1]))].sort(), 'the short changelog uses only its three headings')
        .toEqual(['The website', 'Guidance', '⚠️ Government or policy changes'].sort());
    });

    test('271. favicon.ico holds the site icon at 16, 32 and 48 pixels, and the page never loads it', async ({ page }) => {
      const source = fs.readFileSync(filePath.replace(/^file:\/\//, ''), 'utf8');
      expect(source, 'the page must not load favicon.ico, so a saved copy still works offline with no other files').not.toContain('favicon.ico');
      const ico = fs.readFileSync(path.resolve('..', 'favicon.ico'));
      expect([ico.readUInt16LE(0), ico.readUInt16LE(2)], 'an ICO file starts with 0 then 1').toEqual([0, 1]);
      const count = ico.readUInt16LE(4);
      const images = [];
      for (let i = 0; i < count; i++) {
        const e = 6 + 16 * i;
        const w = ico.readUInt8(e), h = ico.readUInt8(e + 1), size = ico.readUInt32LE(e + 8), offset = ico.readUInt32LE(e + 12);
        expect(w, 'Google needs a square favicon').toBe(h);
        expect(offset + size, 'every image must lie inside the file').toBeLessThanOrEqual(ico.length);
        const png = ico.subarray(offset, offset + size);
        expect(png.subarray(1, 4).toString(), 'each image is stored as a PNG').toBe('PNG');
        images.push({ size: w, png: png.toString('base64') });
      }
      expect(images.map(i => i.size), 'Google recommends larger than 48 by 48, and browsers use 16 and 32').toEqual([16, 32, 48]);
      const svg = source.match(/<link rel="icon" href="data:image\/svg\+xml,([^"]+)">/)[1];
      const diffs = await page.evaluate(async ({ svg, images }) => {
        const load = async src => { const img = new Image(); img.src = src; await img.decode(); return img; };
        const pixels = (img, n) => {
          const c = document.createElement('canvas');
          c.width = c.height = n;
          const ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0, n, n);
          return ctx.getImageData(0, 0, n, n).data;
        };
        const vector = await load('data:image/svg+xml,' + encodeURIComponent(decodeURIComponent(svg)));
        const out = [];
        for (const { size, png } of images) {
          const a = pixels(vector, size), b = pixels(await load('data:image/png;base64,' + png), size);
          let total = 0;
          for (let i = 0; i < a.length; i++) total += Math.abs(a[i] - b[i]);
          out.push(total / a.length);
        }
        return out;
      }, { svg, images });
      for (const d of diffs) {
        expect(d, 'favicon.ico is out of date with the icon in index.html: run npm run generate-favicon in tests/').toBeLessThan(2);
      }
    });

    test('323. The plan text covers living abroad, other passports, and new GP rules for each nation', async ({ page }) => {
      test.setTimeout(36000);
      const gp = page.locator('li.plan-item[data-item-id="trk_newgp"]');
      const pass = page.locator('li.plan-item[data-item-id="trk_ukpass"]');
      const dl = page.locator('li.plan-item[data-item-id^="trk_dvla"], li.plan-item[data-item-id^="trk_driving"]');

      await openLinkedPlan(page, { goal: 'gender', reg: 'e', newgp: true });
      await expect(gp).toContainText('Ask the practice about the effects of a new NHS number');
      await expect(gp).toContainText('Primary Care Support England (PCSE)');
      await openLinkedPlan(page, { goal: 'name', reg: 'e', newgp: true });
      await expect(gp).toContainText('Register at a new GP practice using your new name from the start.');
      await expect(gp, 'a name-only plan has no gender marker warnings').not.toContainText('Waiting list note');
      await openLinkedPlan(page, { goal: 'gender', reg: 'w', newgp: true });
      await expect(gp).toContainText('NHS Wales has not published how it handles a gender marker change');
      await expect(gp, 'guidance written for NHS England is not given as the rule in Wales').not.toContainText('Primary Care Support England (PCSE), which manages this');

      await openLinkedPlan(page, { goal: 'name', reg: 'e', pass: 'needs_update' });
      await expect(pass).toContainText('deed poll or statutory declaration and evidence that you are using your new name');
      await expect(pass).toContainText('If you have another nationality:');
      await expect(pass).toContainText('If you are 16 or 17:');
      await expect(pass, 'a name change does not need the gender change evidence').not.toContainText('medical professional');
      await expect(pass.locator('a[href*="names-aligning-names-on-foreign-documents"]')).toHaveCount(1);

      await openLinkedPlan(page, { goal: 'both', reg: 'e', ro: true, dl: 'needs_update', srv: 'landreg' });
      await expect(page.locator('#planContent')).toContainText('you cannot register your new address on your British driving licence');
      const land = page.locator('#svc_detail_landreg');
      await expect(land).toContainText('HM Land Registry in England and Wales, Registers of Scotland in Scotland, and Land & Property Services in Northern Ireland');
      await expect(land.locator('a.links')).toHaveCount(3);
      await openLinkedPlan(page, { goal: 'both', reg: 'e', ro: false, dl: 'needs_update' });
      await expect(page.locator('#planContent'), 'the abroad note is only for people living outside the UK').not.toContainText('you cannot register your new address');
    });

    test('393. A multiple-choice question left empty says "Choose at least one option to continue." in both views, and Documents and Glossary are left out of a printout', async ({ page }) => {
      await openWizard(page);
      await page.evaluate(() => { step = questions.findIndex(q => q.type === 'multi'); renderWizard(false); });
      await page.locator('.multi-opt:checked').evaluateAll(bs => bs.forEach(b => b.click()));
      await page.getByRole('button', { name: /Continue/ }).click();
      await expect(page.locator('#wizardWarning'), 'the same words as the checklist').toHaveText('Choose at least one option to continue.');

      await openLinkedPlan(page, { goal: 'both', dl: 'needs_update', pass: 'needs_update' });
      await page.locator('#glossInfoTab').click().catch(() => {});
      await page.emulateMedia({ media: 'print' });
      await expect(page.locator('#planSummaryBox'), 'Time and costs still prints').toBeVisible();
      for (const id of ['#docsInfoBox', '#glossInfoBox']) await expect(page.locator(id), `${id} is not printed, open or closed`).toBeHidden();
      await page.emulateMedia({ media: 'screen' });
    });

    test('394. Back to start with a saved plan keeps the age and disclaimer answers, drops answers changed but not saved, and keeps an out-of-date plan out of date', async ({ page }) => {
      await openLinkedPlan(page, { goal: 'name' });
      await page.locator('#ubMakeChangesBtn').click();
      await page.locator('#wrapRegion input[value="s"]').check();
      await page.getByRole('button', { name: 'Back to start' }).click();
      await expect(page.locator('#welcomeNormal')).toBeVisible();
      expect(await page.evaluate(() => [localStorage.getItem('ageConfirmed'), localStorage.getItem('disclaimerConfirmed')]), 'someone with a plan is not asked the two questions again').toEqual(['true', 'true']);
      await page.getByRole('button', { name: 'Continue my plan' }).click();
      await expect(page.locator('#planView')).toBeVisible();
      expect(await page.evaluate(() => wizardState.region), 'the answer changed and then abandoned is not used for the plan').toBe('e');

      const older = await getShareUrl(page, { pv: 4, reg: 'e', goal: 'name', emp: 'no', dp: true, dl: 'none', pass: 'none' });
      await page.evaluate(() => localStorage.clear());
      await page.evaluate(() => { localStorage.setItem('ageConfirmed', 'true'); localStorage.setItem('disclaimerConfirmed', 'true'); });
      await gotoUntil(page, older, () => page.locator('#welcomeOutdated').isVisible());
      await page.locator('#welcomeOutdated').getByRole('button', { name: 'Review my answers' }).click();
      await page.getByRole('button', { name: 'Back to start' }).click();
      await expect(page.locator('#welcomeOutdated'), 'Back to start cannot be used to skip checking an out-of-date plan').toBeVisible();
      await expect(page.locator('#welcomeNormal')).toBeHidden();
    });

    test('399. After answering the two questions in the step-by-step questions, a link loaded from Settings opens its plan, and the checklist shows both answers', async ({ page }) => {
      await page.getByRole('button', { name: 'Start here' }).click();
      for (let i = 0; i < 2; i++) { await page.locator('input[name=ans][value=yes]').check(); await page.getByRole('button', { name: 'Continue' }).click(); }
      const load = async url => {
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await page.locator('#offlineLinkInput').fill(url);
        await page.locator('#dlgSettings').getByRole('button', { name: 'Load plan' }).click();
      };
      await load(await getShareUrl(page, { reg: 'e', goal: 'name', emp: 'no', dp: true, dl: 'none', pass: 'none' }));
      await expect(page.locator('#planView'), 'the page used to be left blank').toBeVisible();

      await freshPage(page);
      await page.getByRole('button', { name: 'Start here' }).click();
      for (let i = 0; i < 2; i++) { await page.locator('input[name=ans][value=yes]').check(); await page.getByRole('button', { name: 'Continue' }).click(); }
      await load(await getShareUrl(page, { pv: 4, reg: 'e', goal: 'name', emp: 'no', dp: true, dl: 'none', pass: 'none' }));
      await page.locator('#welcomeOutdated').getByRole('button', { name: 'Review my answers' }).click();
      await expect(page.locator('#checklistAgeConfirm'), 'the age answer given in the step-by-step questions').toBeChecked();
      await expect(page.locator('#checklistDisclaimerConfirm')).toBeChecked();
    });

    test('401. A date on the GRC paperwork step is compared with the 22-week panel timeframe in every nation, and the Northern Ireland medical step has the same title as elsewhere', async ({ page }) => {
      await page.clock.setFixedTime(new Date('2026-12-22T12:00:00'));
      for (const reg of ['e', 'ni', 's']) {
        await openLinkedPlan(page, { reg, goal: 'both', grc: true });
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await page.locator('#setExtra_d').check();
        await page.keyboard.press('Escape');
        await expect(page.locator('li.plan-item[data-item-id="trk_grc_med"] .tmpl-title').first(), `${reg}: the medical step is named the same everywhere`).toHaveText('Medical proof for UK GRC');
        const docs = page.locator('li.plan-item[data-item-id="trk_grc_docs"]');
        await docs.locator('.sx-add').click();
        await docs.locator('.sx-date input').fill('2026-10-01');
        await expect(docs.locator('.sx-date'), `${reg}: the paperwork step is where the application is sent, so it is compared with 22 weeks`).toHaveClass(/sx-ok/);
        await docs.locator('.sx-ago').click();
        await expect(page.locator('#cnPop')).toContainText('within 22 weeks of applying');
        await page.keyboard.press('Escape');
        const med = page.locator('li.plan-item[data-item-id="trk_grc_med"]');
        await med.locator('.sx-add').click();
        await med.locator('.sx-date input').fill('2026-10-01');
        await expect(med.locator('.sx-date'), `${reg}: gathering medical reports has no official timeframe`).not.toHaveClass(/sx-(ok|slow|late)/);
      }
    });

    test('403. Opening a link keeps the Plan extras chosen on this device, and a link waiting to replace a plan deleted in another tab asks the two questions again', async ({ page, context }) => {
      test.setTimeout(60000);
      const data = { reg: 'e', goal: 'both', emp: 'no', dp: true, dl: 'none', pass: 'none' };
      const extras = () => page.evaluate(() => localStorage.getItem('planExtras'));
      {
        const url = await getShareUrl(page, data);
        await page.evaluate(() => { localStorage.clear(); localStorage.setItem('disclaimerSeen', '1'); localStorage.setItem('planExtras', '{"d":true,"r":true}'); });
        await gotoUntil(page, url, async () => await page.locator('#ageConfirmShared').isVisible() && await extras() !== null);
        await checkAgeGateShared(page);
        await expect(page.locator('#planView')).toBeVisible();
        expect(await extras(), 'opening a link used to turn dates and references off').toBe('{"d":true,"r":true}');
        await expect(page.locator('#planContent .sx-add[title="Add date"]').first()).toBeVisible();
        await expect(page.locator('#planContent .sx-add[title="Add reference"]').first()).toBeVisible();
      }
      await freshPage(page);
      {
        await openLinkedPlan(page, data);
        expect(await extras(), 'the extras question was never asked, so no answer to it is saved').toBeNull();
        await page.locator('#ubMakeChangesBtn').click();
        await page.locator('#cbSwitchView').click();
        const legend = page.locator('.wizard-legend');
        for (let i = 0; i < 30 && !/extras/.test(await legend.innerText()) && !(await page.locator('#planView').isVisible()); i++) await page.locator('#wizardView').getByRole('button', { name: /^(Continue|Show my plan)/ }).click();
        await expect(legend, 'the step-by-step questions still ask about extras').toContainText('Would you like any extras on your plan?');
      }
      await freshPage(page);
      {
        await openLinkedPlan(page, Object.assign({}, data, { goal: 'name' }));
        await page.locator('.footer-links').getByRole('button', { name: 'Settings', exact: true }).click();
        await page.locator('#setExtra_d').check();
        await page.locator('#offlineLinkInput').fill(await getShareUrl(page, data));
        await page.locator('#dlgSettings').getByRole('button', { name: 'Load plan' }).click();
        await openSharedPlanIfAsked(page);
        await expect(page.locator('#planView')).toBeVisible();
        expect(await extras(), 'a link loaded from Settings keeps the choice made there').toBe('{"d":true,"r":false}');
      }
      await freshPage(page);
      {
        const origin = 'https://bemyself.test';
        const served = fs.readFileSync(path.resolve('..', 'index.html'), 'utf8');
        await context.route(`${origin}/**`, route => route.fulfill({ status: 200, contentType: 'text/html', body: served }));
        await page.goto(`${origin}/`);
        await openChecklist(page);
        await page.getByRole('button', { name: 'Show my plan' }).click();
        await expect(page.locator('#planView')).toBeVisible();
        const link = await getShareUrl(page, Object.assign({}, data, { reg: 's' }));
        await page.goto('about:blank');
        await page.goto(link);
        await expect(page.locator('#welcomeSharedReplace')).toBeVisible();
        const other = await context.newPage();
        await other.goto(`${origin}/`);
        await expect(other.locator('#welcomeNormal'), 'both tabs load the page from a test web address, because Chromium does not reliably share saved data between tabs for file:// pages').toBeVisible();
        await other.locator('#welcomeNormal [data-action="confirmRestart"]').click();
        await other.getByRole('button', { name: /Confirm/ }).click();
        await expect(other.locator('#startView')).toBeVisible();
        expect(await page.evaluate(() => localStorage.getItem('ageConfirmed')), 'New plan in the other tab deleted the answers').toBeNull();
        await page.getByRole('button', { name: 'Open shared plan' }).click();
        await expect(page.locator('#welcomeNewDevice'), 'the two questions are asked again, as for a new device').toBeVisible();
        await expect(page.locator('#ageConfirmShared')).not.toBeChecked();
        await expect(page.locator('#checklistView'), 'the checklist used to open under Welcome back, with the questions unanswered').toBeHidden();
        await checkAgeGateShared(page);
        await expect(page.locator('#planView')).toBeVisible();
        await expect(page.locator('#welcomeBackView')).toBeHidden();
        expect(await page.evaluate(() => JSON.parse(localStorage.getItem('wizardState')).region), 'the plan in the link is saved').toBe('s');
        await other.close();
      }
    });
    test('404. A missing address gets a small Page not found page, not the whole planner, and it links back to the planner', async ({ page }) => {
      const file = path.resolve('..', '404.html');
      expect(fs.existsSync(file), 'without 404.html, Cloudflare Pages answers every missing address, such as /wp-login.php or /.env, with the whole planner and a 200').toBe(true);
      const html = fs.readFileSync(file, 'utf8');
      expect(html.length, 'bots ask for thousands of missing addresses, so the page must stay small').toBeLessThan(2000);
      expect(html, 'no scripts on the page').not.toMatch(/<script/i);
      expect(html.match(/https?:\/\//g), 'nothing is loaded from any other website').toBeNull();
      expect(html).toContain('<meta name="robots" content="noindex">');
      const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
      const hash = require('crypto').createHash('sha256').update(css).digest('base64');
      expect(html, 'the security policy allows the page\'s own styles by their hash: update it after changing them').toContain(`style-src 'sha256-${hash}'`);
      await page.goto(`file://${file}`);
      await expect(page).toHaveTitle('Page not found: Be myself');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en-GB');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
      await expect(page.getByRole('link', { name: 'Go to bemyself.uk' })).toHaveAttribute('href', '/');
      const colour = () => page.locator('h1').evaluate(el => getComputedStyle(el).color);
      expect(await colour(), 'the styles are applied, so the hash is right').toBe('rgb(21, 88, 176)');
      await page.emulateMedia({ colorScheme: 'dark' });
      expect(await colour(), 'dark mode uses the site\'s dark link colour').toBe('rgb(138, 180, 248)');
      expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(0, 0, 0)');
    });
  });

});
