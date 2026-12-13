import test from 'node:test';
import assert from 'node:assert/strict';
import { createCalendar } from '../src/calendar.js';

function schema(overrides = {}) {
  return {
    calendarName: 'Test shifts',
    timeZone: 'Europe/Brussels',
    location: 'Ward, B',
    startDate: '2026-03-27',
    endDate: '2026-03-30',
    shifts: {
      Dag: { start: '08:00', end: '16:00' },
      Vroeg: { start: '07:00', end: '15:00' },
      Laat: { start: '14:00', end: '22:00' },
      Nacht: { start: '22:00', end: '06:00' }
    },
    pattern: [
      ['Dag', 'Nacht', 'Thuis', 'Vroeg', 'Thuis', 'Thuis', 'Thuis']
    ],
    ...overrides
  };
}

test('creates explicit events from shift names and includes the shared location and timezone', () => {
  const calendar = createCalendar(schema());
  assert.match(calendar, /X-WR-TIMEZONE:Europe\/Brussels/);
  assert.match(calendar, /SUMMARY:Dag/);
  assert.match(calendar, /LOCATION:Ward\\, B/);
  assert.equal((calendar.match(/BEGIN:VEVENT/g) ?? []).length, 3);
  assert.match(calendar, /DTSTART:20260327T070000Z/);
  assert.match(calendar, /DTEND:20260327T150000Z/);
  assert.doesNotMatch(calendar, /RRULE/);
});

test('Nacht spans two local dates and handles daylight-saving time', () => {
  const calendar = createCalendar(schema());
  assert.match(calendar, /DTSTART:20260328T210000Z/);
  assert.match(calendar, /DTEND:20260329T040000Z/);
});

test('expands a multi-week pattern through the inclusive end date', () => {
  const input = schema({
    startDate: '2026-03-27',
    endDate: '2026-04-04',
    pattern: [
      ['Dag', 'Thuis', 'Thuis', 'Thuis', 'Thuis', 'Thuis', 'Thuis'],
      ['Thuis', 'Vroeg', 'Thuis', 'Thuis', 'Thuis', 'Thuis', 'Thuis']
    ]
  });
  const calendar = createCalendar(input);
  assert.equal((calendar.match(/BEGIN:VEVENT/g) ?? []).length, 2);
  assert.match(calendar, /SUMMARY:Dag/);
  assert.match(calendar, /SUMMARY:Vroeg/);
  assert.match(calendar, /DTSTART:20260404T050000Z/);
});

test('rejects invalid date ranges, patterns, shift types, and nonexistent local clock times', () => {
  assert.throws(() => createCalendar(schema({ startDate: '2026-02-30' })), /valid calendar date/);
  assert.throws(() => createCalendar(schema({ endDate: '2026-03-26' })), /on or before/);
  assert.throws(
    () => createCalendar(schema({ pattern: [['Dag', 'Thuis']] })),
    /exactly 7 days/
  );
  assert.throws(
    () => createCalendar(schema({ pattern: [['Day', 'Thuis', 'Thuis', 'Thuis', 'Thuis', 'Thuis', 'Thuis']] })),
    /Shift "Day".*pattern\[0\]\[0\].*not defined in shifts.*Available shifts: Dag, Vroeg, Laat, Nacht/
  );
  assert.throws(
    () => createCalendar(schema({ shifts: {} })),
    /shifts must define at least one shift/
  );

  const daylightSavingGap = schema({
    startDate: '2026-03-29',
    endDate: '2026-03-29',
    shifts: {
      Dag: { start: '02:30', end: '04:00' },
      Vroeg: { start: '07:00', end: '15:00' },
      Laat: { start: '14:00', end: '22:00' },
      Nacht: { start: '22:00', end: '06:00' }
    },
    pattern: [['Dag', 'Thuis', 'Thuis', 'Thuis', 'Thuis', 'Thuis', 'Thuis']]
  });
  assert.throws(() => createCalendar(daylightSavingGap), /does not exist/);
});

test('folds long UTF-8 lines without exceeding iCalendar byte limits', () => {
  const longLocation = 'Nursing ward '.repeat(12) + 'é';
  const calendar = createCalendar(schema({
    startDate: '2026-03-27',
    endDate: '2026-03-27',
    location: longLocation,
    pattern: [['Dag', 'Thuis', 'Thuis', 'Thuis', 'Thuis', 'Thuis', 'Thuis']]
  }));
  for (const line of calendar.split('\r\n')) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75);
  }
});

test('escapes embedded line breaks in the shared location', () => {
  const calendar = createCalendar(schema({
    startDate: '2026-03-27',
    endDate: '2026-03-27',
    location: 'Ward\r\nSouth',
    pattern: [['Dag', 'Thuis', 'Thuis', 'Thuis', 'Thuis', 'Thuis', 'Thuis']]
  }));
  assert.match(calendar, /LOCATION:Ward\\nSouth/);
  assert.equal((calendar.match(/BEGIN:VEVENT/g) ?? []).length, 1);
});

test('Thuis days never create calendar events', () => {
  const calendar = createCalendar(schema({
    startDate: '2026-03-27',
    endDate: '2026-03-30',
    pattern: [['Thuis', 'Thuis', 'Thuis', 'Thuis', 'Thuis', 'Thuis', 'Thuis']]
  }));
  assert.equal((calendar.match(/BEGIN:VEVENT/g) ?? []).length, 0);
});

test('adds a display reminder the configured number of minutes before each shift', () => {
  const calendar = createCalendar(schema({
    startDate: '2026-03-27',
    endDate: '2026-03-27',
    pattern: [['Dag', 'Thuis', 'Thuis', 'Thuis', 'Thuis', 'Thuis', 'Thuis']],
    notificationMinutes: 15
  }));
  assert.match(calendar, /BEGIN:VALARM\r\nTRIGGER:-PT15M\r\nACTION:DISPLAY\r\nDESCRIPTION:Dag\r\nEND:VALARM/);
});

test('supports an on-time reminder and omits reminders for blank, null, or missing values', () => {
  const eventSchema = {
    startDate: '2026-03-27',
    endDate: '2026-03-27',
    pattern: [['Dag', 'Thuis', 'Thuis', 'Thuis', 'Thuis', 'Thuis', 'Thuis']]
  };
  const onTimeCalendar = createCalendar(schema({ ...eventSchema, notificationMinutes: 0 }));
  assert.match(onTimeCalendar, /TRIGGER:PT0M/);

  for (const notificationMinutes of ['', null, undefined]) {
    const calendar = createCalendar(schema({ ...eventSchema, notificationMinutes }));
    assert.doesNotMatch(calendar, /BEGIN:VALARM/);
    assert.match(calendar, /X-APPLE-DEFAULT-ALARM:FALSE/);
  }
});

test('rejects invalid notification minute values', () => {
  for (const notificationMinutes of [-1, 1.5, '15']) {
    assert.throws(
      () => createCalendar(schema({ notificationMinutes })),
      /notificationMinutes must be a non-negative integer/
    );
  }
});

test('supports dynamic shift names added or removed by the input', () => {
  const input = schema({
    startDate: '2026-03-27',
    endDate: '2026-03-29',
    shifts: {
      Ochtend: { start: '06:30', end: '14:30' },
      Standby: { start: '18:00', end: '23:00' }
    },
    pattern: [
      ['Ochtend', 'Standby', 'Thuis', 'Thuis', 'Thuis', 'Thuis', 'Thuis']
    ]
  });

  const calendar = createCalendar(input);
  assert.match(calendar, /SUMMARY:Ochtend/);
  assert.match(calendar, /SUMMARY:Standby/);
  assert.equal((calendar.match(/BEGIN:VEVENT/g) ?? []).length, 2);
  assert.doesNotMatch(calendar, /SUMMARY:Dag/);
});

test('reports a friendly error when a pattern shift is not defined', () => {
  assert.throws(
    () => createCalendar(schema({
      shifts: {
        Ochtend: { start: '06:30', end: '14:30' }
      },
      pattern: [['Onbekend', 'Thuis', 'Thuis', 'Thuis', 'Thuis', 'Thuis', 'Thuis']]
    })),
    /Shift "Onbekend".*pattern\[0\]\[0\].*not defined in shifts.*Available shifts: Ochtend/
  );
});
