import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeShortName, parseWaitwhileHtml } from '../parser.mjs';

function makeRscHtml(locationData) {
  const line = `23:${JSON.stringify([['$', 'script', null, {}], null, null, { locationData }])}`;
  const encoded = JSON.stringify(line);
  return `<!DOCTYPE html><html><body><script>self.__next_f.push([1,${encoded}])</script></body></html>`;
}

test('normalizeShortName accepts shortNames and full Waitwhile URLs', () => {
  assert.equal(normalizeShortName('costcoopt-00006'), 'costcoopt-00006');
  assert.equal(normalizeShortName('  COSTCOOPT-00006  '), 'costcoopt-00006');
  assert.equal(
    normalizeShortName('https://waitwhile.com/locations/costcoopt-00006?utm=1'),
    'costcoopt-00006',
  );
  assert.equal(normalizeShortName('locations/costcoopt-00123'), 'costcoopt-00123');
  assert.equal(normalizeShortName('https://waitwhile.com/'), null);
  assert.equal(normalizeShortName('../etc/passwd'), null);
  assert.equal(normalizeShortName(''), null);
});

test('parseWaitwhileHtml extracts queue counts, highlights, services, and estWaitDuration', () => {
  const html = makeRscHtml({
    name: '6 - TUKWILA',
    businessName: 'Costco Optical',
    shortName: 'costcoopt-00006',
    address: {
      street: '400 COSTCO DRIVE SUITE 150',
      city: 'TUKWILA',
      state: { code: 'WA' },
      zip: '98188',
    },
    isOpen: true,
    isWaitlistOpen: true,
    isForceClosed: false,
    lastActive: '2026-12-31T21:23:52.445Z',
    countersUpdated: '2026-12-31T08:01:34.658Z',
    timezone: 'America/Los_Angeles',
    numWaiting: 24,
    numAllWaiting: 24,
    numWaitingGuests: 24,
    numAllServing: 4,
    numServing: 4,
    numWaitingByService: {
      VzfZIrio5CaZjEInwC1k: 12,
      zp14RihNTMxD7jUP5o7C: 4,
      nWEeXLPzgRLJcL94gq1P: 4,
      tW24shuXz1XAJOzoLFZv: 3,
      N2m0CtomGH3N8pU89IOw: 0,
    },
    numServingByService: {
      VzfZIrio5CaZjEInwC1k: 2,
      zp14RihNTMxD7jUP5o7C: 1,
      nWEeXLPzgRLJcL94gq1P: 1,
      tW24shuXz1XAJOzoLFZv: 0,
      N2m0CtomGH3N8pU89IOw: 0,
    },
    servicesById: {
      VzfZIrio5CaZjEInwC1k: { name: 'Order Eyeglasses', displayName: 'Buy Eyeglasses', isActive: true },
      zp14RihNTMxD7jUP5o7C: { name: 'Order Contact Lenses', displayName: 'Buy Contact Lenses', isActive: true },
      nWEeXLPzgRLJcL94gq1P: { name: 'Pick Up Products', displayName: 'Pick Up Prepaid Products', isActive: true },
      tW24shuXz1XAJOzoLFZv: { name: 'General Question', displayName: 'General Question', isActive: true },
      N2m0CtomGH3N8pU89IOw: { name: 'Eyeglass Adjustments', displayName: 'Eyeglass Adjustments', isActive: true },
    },
    wait: 4815,
    visitDisplayProperties: [{ name: 'estWaitDuration', show: false }],
  });

  const parsed = parseWaitwhileHtml(html, 'costcoopt-00006');
  assert.equal(parsed.location.name, '6 - TUKWILA');
  assert.equal(parsed.location.address, '400 COSTCO DRIVE SUITE 150, TUKWILA, WA 98188');
  assert.equal(parsed.status.isOpen, true);
  assert.equal(parsed.status.isWaitlistOpen, true);
  assert.equal(parsed.status.isForceClosed, false);
  assert.equal(parsed.counts.numAllWaiting, 24);
  assert.equal(parsed.counts.numAllServing, 4);
  assert.equal(parsed.highlights.eyeglasses.displayName, 'Buy Eyeglasses');
  assert.equal(parsed.highlights.eyeglasses.waiting, 12);
  assert.equal(parsed.highlights.eyeglasses.serving, 2);
  assert.equal(parsed.highlights.contacts.displayName, 'Buy Contact Lenses');
  assert.equal(parsed.highlights.contacts.waiting, 4);
  assert.equal(parsed.otherServices.length, 3);
  assert.equal(parsed.estWaitDuration.show, false);
  assert.equal(parsed.estWaitDuration.minutes, null);
  assert.equal(parsed.estWaitDuration.displayText, 'Not published');
});

test('parseWaitwhileHtml maps services dynamically for other Costco locations', () => {
  const html = makeRscHtml({
    name: '999 - SEATTLE',
    shortName: 'costcoopt-00999',
    isOpen: false,
    numWaiting: 0,
    numAllWaiting: 0,
    numAllServing: 0,
    numWaitingByService: {
      custom_glasses_id: 2,
      custom_contacts_id: 1,
      custom_pickup_id: 5,
    },
    servicesById: {
      custom_glasses_id: { name: 'Order Eyeglasses', displayName: 'Buy Eyeglasses' },
      custom_contacts_id: { name: 'Order Contact Lenses', displayName: 'Buy Contact Lenses' },
      custom_pickup_id: { name: 'Pick Up Orders', displayName: 'Pick Up Orders' },
    },
  });

  const parsed = parseWaitwhileHtml(html, 'costcoopt-00999');
  assert.equal(parsed.status.isOpen, false);
  assert.equal(parsed.highlights.eyeglasses.waiting, 2);
  assert.equal(parsed.highlights.contacts.waiting, 1);
  assert.equal(parsed.otherServices[0].displayName, 'Pick Up Orders');
  assert.equal(parsed.otherServices[0].waiting, 5);
});

test('parseWaitwhileHtml surfaces warning when numWaitingByService is missing', () => {
  const html = makeRscHtml({
    name: 'EMPTY TEST',
    shortName: 'costcoopt-test',
    isOpen: false,
    numWaiting: 0,
  });
  const parsed = parseWaitwhileHtml(html, 'costcoopt-test');
  assert.ok(parsed.warnings.length > 0);
  assert.equal(parsed.estWaitDuration.displayText, 'Not published');
});

test('parseWaitwhileHtml throws clear error when HTML has no RSC payload', () => {
  assert.throws(
    () => parseWaitwhileHtml('<html><body>Not Waitwhile</body></html>', 'bad-loc'),
    /No Next\.js RSC payload/,
  );
});
