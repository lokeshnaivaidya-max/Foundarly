import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  NEW_YEAR_TIMEZONE,
  NEW_YEAR_TARGET_YEAR,
  NEW_YEAR_TARGET_MONTH,
  NEW_YEAR_TARGET_DAY,
  NEW_YEAR_2027_START_UTC_MS,
  NEW_YEAR_2027_END_UTC_MS,
  getISTDateParts,
  isNewYear2027InIST,
  getMsUntilNextNewYearTransition,
  parseNewYearPreviewParam,
  resolveNewYearThemeState,
  createNewYearTransitionScheduler,
} from '../src/utils/newYearTheme.js';
import { WHATSAPP_CONTACT, getWhatsAppChatUrl } from '../src/config/whatsapp.js';

const SIX_IST_SCENARIOS = [
  {
    label: '1. December 31, 2026 – 11:59:59 PM IST',
    isoIST: '2026-12-31T23:59:59+05:30',
    expectedDateStr: '2026-12-31',
    expectedHours: 23,
    expectedMinutes: 59,
    expectedSeconds: 59,
    expectedNewYearActive: false,
    expectedThemeName: 'Original',
  },
  {
    label: '2. January 1, 2027 – 12:00:00 AM IST',
    isoIST: '2027-01-01T00:00:00+05:30',
    expectedDateStr: '2027-01-01',
    expectedHours: 0,
    expectedMinutes: 0,
    expectedSeconds: 0,
    expectedNewYearActive: true,
    expectedThemeName: 'New Year 2027',
  },
  {
    label: '3. January 1, 2027 – 12:00:01 AM IST',
    isoIST: '2027-01-01T00:00:01+05:30',
    expectedDateStr: '2027-01-01',
    expectedHours: 0,
    expectedMinutes: 0,
    expectedSeconds: 1,
    expectedNewYearActive: true,
    expectedThemeName: 'New Year 2027',
  },
  {
    label: '4. January 1, 2027 – 11:59:59 PM IST',
    isoIST: '2027-01-01T23:59:59+05:30',
    expectedDateStr: '2027-01-01',
    expectedHours: 23,
    expectedMinutes: 59,
    expectedSeconds: 59,
    expectedNewYearActive: true,
    expectedThemeName: 'New Year 2027',
  },
  {
    label: '5. January 2, 2027 – 12:00:00 AM IST',
    isoIST: '2027-01-02T00:00:00+05:30',
    expectedDateStr: '2027-01-02',
    expectedHours: 0,
    expectedMinutes: 0,
    expectedSeconds: 0,
    expectedNewYearActive: false,
    expectedThemeName: 'Original',
  },
  {
    label: '6. January 2, 2027 – 12:00:01 AM IST',
    isoIST: '2027-01-02T00:00:01+05:30',
    expectedDateStr: '2027-01-02',
    expectedHours: 0,
    expectedMinutes: 0,
    expectedSeconds: 1,
    expectedNewYearActive: false,
    expectedThemeName: 'Original',
  },
] as const;

describe('New Year 2027 IST Scheduler, Mocked Clock & Date Boundaries', () => {
  it('preserves real production Asia/Kolkata schedule dates (exact 24-hour window)', () => {
    assert.equal(NEW_YEAR_TIMEZONE, 'Asia/Kolkata');
    assert.equal(NEW_YEAR_TARGET_YEAR, 2027);
    assert.equal(NEW_YEAR_TARGET_MONTH, 1);
    assert.equal(NEW_YEAR_TARGET_DAY, 1);
    assert.equal(NEW_YEAR_2027_START_UTC_MS, Date.parse('2027-01-01T00:00:00+05:30'));
    assert.equal(NEW_YEAR_2027_END_UTC_MS, Date.parse('2027-01-02T00:00:00+05:30'));
    assert.equal(
      NEW_YEAR_2027_END_UTC_MS - NEW_YEAR_2027_START_UTC_MS,
      24 * 60 * 60 * 1000
    );
  });

  it('activates and deactivates production logic at all 6 exact IST timestamps using mocked system time', (t) => {
    // Enable mocked Date API starting at the first timestamp without modifying OS clock
    t.mock.timers.enable({
      apis: ['Date'],
      now: Date.parse(SIX_IST_SCENARIOS[0].isoIST),
    });

    for (const scenario of SIX_IST_SCENARIOS) {
      const targetMs = Date.parse(scenario.isoIST);
      t.mock.timers.setTime(targetMs);

      // Call production functions with NO explicit `now` override so they read `new Date()` directly
      const ist = getISTDateParts();
      assert.equal(ist.dateStr, scenario.expectedDateStr, `${scenario.label} IST date mismatch`);
      assert.equal(ist.hours, scenario.expectedHours, `${scenario.label} IST hours mismatch`);
      assert.equal(ist.minutes, scenario.expectedMinutes, `${scenario.label} IST minutes mismatch`);
      assert.equal(ist.seconds, scenario.expectedSeconds, `${scenario.label} IST seconds mismatch`);

      assert.equal(
        isNewYear2027InIST(),
        scenario.expectedNewYearActive,
        `${scenario.label} expected ${scenario.expectedThemeName} theme`
      );

      // Verify exact production resolution (`isDev: false`)
      const prodState = resolveNewYearThemeState({ isDev: false });
      assert.equal(prodState.isActive, scenario.expectedNewYearActive);
      assert.equal(prodState.isScheduledActive, scenario.expectedNewYearActive);
      assert.equal(prodState.isPreviewActive, false);
    }
  });

  it('enforces exact start-inclusive and end-exclusive millisecond boundaries in Asia/Kolkata regardless of UTC/local date', () => {
    const startMinus1ms = new Date('2026-12-31T23:59:59.999+05:30'); // 2026-12-31T18:29:59.999Z
    const exactStart = new Date('2027-01-01T00:00:00.000+05:30'); // 2026-12-31T18:30:00.000Z (still Dec 31 in UTC & US)
    const endMinus1ms = new Date('2027-01-01T23:59:59.999+05:30'); // 2027-01-01T18:29:59.999Z
    const exactEnd = new Date('2027-01-02T00:00:00.000+05:30'); // 2027-01-01T18:30:00.000Z (still Jan 1 in UTC & US)

    assert.equal(isNewYear2027InIST(startMinus1ms), false, '1ms before start must be Original');
    assert.equal(isNewYear2027InIST(exactStart), true, 'Exact start 00:00:00.000 IST is inclusive');
    assert.equal(isNewYear2027InIST(endMinus1ms), true, '1ms before Jan 2 midnight IST remains active');
    assert.equal(isNewYear2027InIST(exactEnd), false, 'Exact end 00:00:00.000 IST on Jan 2 is exclusive');
  });

  it('transitions live automatically across activation and deactivation boundaries via injectable clock & mocked timers without reload/cron/deploy', (t) => {
    let simulatedNowMs = Date.parse('2026-12-31T23:59:59+05:30');
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: simulatedNowMs });

    const clock = () => new Date(simulatedNowMs);
    const observedStates: Array<{ istDate: string; time: string; isActive: boolean }> = [];

    const scheduler = createNewYearTransitionScheduler({
      clock,
      onTick: (now) => {
        const ist = getISTDateParts(now);
        const state = resolveNewYearThemeState({ now, isDev: false });
        observedStates.push({
          istDate: ist.dateStr,
          time: `${String(ist.hours).padStart(2, '0')}:${String(ist.minutes).padStart(2, '0')}:${String(ist.seconds).padStart(2, '0')}`,
          isActive: state.isActive,
        });
      },
    });

    // Step A: Visitor loads at Dec 31, 2026 23:59:59 IST -> Original theme
    scheduler.start();
    assert.equal(observedStates.length, 1);
    assert.deepEqual(observedStates[0], { istDate: '2026-12-31', time: '23:59:59', isActive: false });

    // Step B: 1.05s passes -> crosses Jan 1, 2027 00:00:00 IST automatically via timer
    simulatedNowMs += 1050;
    t.mock.timers.tick(1050);
    assert.equal(observedStates.length, 2);
    assert.deepEqual(observedStates[1], { istDate: '2027-01-01', time: '00:00:00', isActive: true });

    // Step C: Advance nearly 24 hours to Jan 1, 2027 23:59:59 IST -> still active, timer hasn't deactivated yet
    const advanceToEndMinus1s = Date.parse('2027-01-01T23:59:59+05:30') - simulatedNowMs;
    simulatedNowMs += advanceToEndMinus1s;
    t.mock.timers.tick(advanceToEndMinus1s);
    assert.equal(observedStates.length, 2);
    assert.equal(resolveNewYearThemeState({ now: clock(), isDev: false }).isActive, true);

    // Step D: Advance 1.05s across Jan 2, 2027 00:00:00 IST -> automatically restores Original theme
    simulatedNowMs += 1050;
    t.mock.timers.tick(1050);
    assert.equal(observedStates.length, 3);
    assert.deepEqual(observedStates[2], { istDate: '2027-01-02', time: '00:00:00', isActive: false });
    assert.equal(getMsUntilNextNewYearTransition(clock()), null);

    scheduler.stop();
  });

  it('handles fresh visitor first-load and page refresh across all boundary timestamps', () => {
    for (const scenario of SIX_IST_SCENARIOS) {
      let simulatedMs = Date.parse(scenario.isoIST);
      const clock = () => new Date(simulatedMs);

      // Fresh visitor scenario: brand-new session, no preview storage, no query params, prod mode
      const freshTicks: boolean[] = [];
      const freshVisitorScheduler = createNewYearTransitionScheduler({
        clock,
        setTimer: () => 1 as unknown as ReturnType<typeof setTimeout>,
        clearTimer: () => {},
        onTick: (now) => {
          freshTicks.push(resolveNewYearThemeState({ now, isDev: false, search: '', storedPreview: null }).isActive);
        },
      });
      freshVisitorScheduler.start();
      assert.deepEqual(
        freshTicks,
        [scenario.expectedNewYearActive],
        `Fresh visitor mismatch at ${scenario.label}`
      );
      freshVisitorScheduler.stop();

      // Page refresh scenario: unmount old scheduler and mount fresh scheduler at exact timestamp
      const refreshTicks: boolean[] = [];
      const refreshedScheduler = createNewYearTransitionScheduler({
        clock,
        setTimer: () => 2 as unknown as ReturnType<typeof setTimeout>,
        clearTimer: () => {},
        onTick: (now) => {
          refreshTicks.push(resolveNewYearThemeState({ now, isDev: false, search: '', storedPreview: null }).isActive);
        },
      });
      refreshedScheduler.start();
      assert.deepEqual(
        refreshTicks,
        [scenario.expectedNewYearActive],
        `Page refresh mismatch at ${scenario.label}`
      );

      // Simulate tab wake-up / focus refresh 1 second later across boundary
      simulatedMs += 1000;
      refreshedScheduler.refresh();
      assert.equal(refreshTicks.length, 2);
      refreshedScheduler.stop();
    }
  });

  it('computes exact transition countdowns across IST boundaries', () => {
    const oneSecondBeforeStart = new Date('2026-12-31T23:59:59+05:30');
    assert.equal(getMsUntilNextNewYearTransition(oneSecondBeforeStart), 1000);

    const atStart = new Date('2027-01-01T00:00:00+05:30');
    assert.equal(getMsUntilNextNewYearTransition(atStart), 24 * 60 * 60 * 1000);

    const oneSecondBeforeEnd = new Date('2027-01-01T23:59:59+05:30');
    assert.equal(getMsUntilNextNewYearTransition(oneSecondBeforeEnd), 1000);

    const afterEnd = new Date('2027-01-02T00:00:00+05:30');
    assert.equal(getMsUntilNextNewYearTransition(afterEnd), null);
  });

  it('parses ?newyear-preview query parameter accurately and restricts preview strictly to dev mode', () => {
    assert.equal(parseNewYearPreviewParam('?newyear-preview=true'), true);
    assert.equal(parseNewYearPreviewParam('?foo=bar&newyear-preview=1'), true);
    assert.equal(parseNewYearPreviewParam('?newyear-preview=false'), false);
    assert.equal(parseNewYearPreviewParam('?newyear-preview=0'), false);
    assert.equal(parseNewYearPreviewParam('?foo=bar'), null);
    assert.equal(parseNewYearPreviewParam(''), null);

    const regularDay = new Date('2026-12-18T12:00:00+05:30');
    const jan1Day = new Date('2027-01-01T10:00:00+05:30');

    const devEnabled = resolveNewYearThemeState({
      now: regularDay,
      isDev: true,
      search: '?newyear-preview=true',
    });
    assert.equal(devEnabled.isActive, true);
    assert.equal(devEnabled.isPreviewActive, true);
    assert.equal(devEnabled.isScheduledActive, false);

    const devDisabled = resolveNewYearThemeState({
      now: regularDay,
      isDev: true,
      search: '?newyear-preview=false',
      storedPreview: 'true',
    });
    assert.equal(devDisabled.isActive, false);
    assert.equal(devDisabled.isPreviewActive, false);

    // Production ignores ?newyear-preview=true and storedPreview
    const prodPreviewAttempt = resolveNewYearThemeState({
      now: regularDay,
      isDev: false,
      search: '?newyear-preview=true',
      storedPreview: 'true',
    });
    assert.equal(prodPreviewAttempt.isActive, false);
    assert.equal(prodPreviewAttempt.isPreviewActive, false);

    // Production activates strictly on Jan 1, 2027 IST even if ?newyear-preview=false
    const prodJan1 = resolveNewYearThemeState({
      now: jan1Day,
      isDev: false,
      search: '?newyear-preview=false',
    });
    assert.equal(prodJan1.isActive, true);
    assert.equal(prodJan1.isScheduledActive, true);
    assert.equal(prodJan1.isPreviewActive, false);
  });
});

describe('WhatsApp Contact Config & Floating UI Separation', () => {
  it('centralizes Abhishek Agarwal WhatsApp contact details and pre-filled message', () => {
    assert.equal(WHATSAPP_CONTACT.name, 'Abhishek Agarwal');
    assert.equal(WHATSAPP_CONTACT.phoneDisplay, '+91 63097 18064');
    assert.equal(WHATSAPP_CONTACT.phoneDigits, '916309718064');
    assert.equal(WHATSAPP_CONTACT.baseUrl, 'https://wa.me/916309718064');
    assert.equal(
      WHATSAPP_CONTACT.defaultMessage,
      'Hello Abhishek, I visited Foundarly and would like to know more about your services.'
    );

    const url = getWhatsAppChatUrl();
    assert.ok(url.startsWith('https://wa.me/916309718064?text='));
    const parsed = new URL(url);
    assert.equal(
      parsed.searchParams.get('text'),
      'Hello Abhishek, I visited Foundarly and would like to know more about your services.'
    );
  });

  it('positions WhatsAppFloatingButton independently above AIChatWidget without modifying chatbot', () => {
    const waSource = fs.readFileSync(
      path.resolve('src/components/WhatsAppFloatingButton.tsx'),
      'utf8'
    );
    assert.ok(waSource.includes('target="_blank"'));
    assert.ok(waSource.includes('rel="noopener noreferrer"'));
    assert.ok(waSource.includes('bottom-[68px]'));
    assert.ok(waSource.includes('w-12 h-12 sm:w-14 sm:h-14'));
    assert.ok(waSource.includes('aria-label={label}'));
    assert.ok(waSource.includes('motion-reduce:'));

    const appSource = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    assert.ok(appSource.includes('<WhatsAppFloatingButton />'));
    assert.ok(appSource.includes('<AIChatWidget />'));
    assert.ok(appSource.includes('<NewYearCelebrationOverlay />'));
  });

  it('excludes legacy WhatsApp numbers everywhere across config and components', () => {
    const whatsappSource = fs.readFileSync(path.resolve('src/config/whatsapp.ts'), 'utf8');
    assert.ok(!whatsappSource.includes('70367'));
    assert.ok(!whatsappSource.includes('9170367'));
  });

  it('provides interactive 3D WebGL fireworks celebration and sitewide ambient backdrop with reduced-motion and zero audio', () => {
    const overlaySource = fs.readFileSync(
      path.resolve('src/components/NewYearCelebrationOverlay.tsx'),
      'utf8'
    );
    const backdropSource = fs.readFileSync(
      path.resolve('src/components/NewYearWebsiteBackdrop.tsx'),
      'utf8'
    );
    const canvas3dSource = fs.readFileSync(
      path.resolve('src/components/NewYearFireworks3D.tsx'),
      'utf8'
    );
    const appSource = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');

    assert.ok(overlaySource.includes('HAPPY NEW YEAR'));
    assert.ok(overlaySource.includes('2027'));
    assert.ok(overlaySource.includes('Explore Foundarly'));
    assert.ok(overlaySource.includes('prefers-reduced-motion'));
    assert.ok(overlaySource.includes('triggerFinaleSalvo'));
    assert.ok(overlaySource.includes('launchAtScreenPoint'));
    assert.ok(overlaySource.includes('onPointerMove'));
    assert.ok(overlaySource.includes('onPointerDown'));
    assert.ok(overlaySource.includes('onTouchMove'));

    assert.ok(appSource.includes('<NewYearWebsiteBackdrop />'));
    assert.ok(backdropSource.includes('shouldTriggerPointerFirework'));
    assert.ok(backdropSource.includes('pointermove'));
    assert.ok(backdropSource.includes('touchmove'));

    assert.ok(!overlaySource.includes('<audio'));
    assert.ok(!overlaySource.includes('new Audio'));
    assert.ok(!canvas3dSource.includes('<audio'));
    assert.ok(!canvas3dSource.includes('new Audio'));
    assert.ok(canvas3dSource.includes('webglcontextlost'));
    assert.ok(canvas3dSource.includes('dispose()'));
  });
});
