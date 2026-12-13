import { createHash } from 'node:crypto';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const NON_WORKING_DAY = 'Thuis';

function parseDate(value, label) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) {
    throw new Error(`${label} must use YYYY-MM-DD format`);
  }

  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new Error(`${label} is not a valid calendar date`);
  }
  return date;
}

function dateString(date) {
  return date.toISOString().slice(0, 10);
}

function addDays(date, count) {
  return new Date(date.getTime() + count * DAY_MS);
}

function parseTime(value, label) {
  if (typeof value !== 'string' || !TIME_PATTERN.test(value)) {
    throw new Error(`${label} must use 24-hour HH:MM format`);
  }
  const [, hours, minutes] = TIME_PATTERN.exec(value);
  return { hours: Number(hours), minutes: Number(minutes) };
}

function makeFormatter(timeZone) {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    });
  } catch {
    throw new Error(`timeZone must be a valid IANA time zone: ${timeZone}`);
  }
}

function localParts(formatter, instant) {
  const parts = Object.fromEntries(
    formatter
      .formatToParts(instant)
      .filter(({ type }) => type !== 'literal')
      .map(({ type, value }) => [type, Number(value)])
  );
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hours: parts.hour,
    minutes: parts.minute
  };
}

function sameLocalTime(a, b) {
  return (
    a.year === b.year &&
    a.month === b.month &&
    a.day === b.day &&
    a.hours === b.hours &&
    a.minutes === b.minutes
  );
}

function zonedDateTimeToUtc(date, time, formatter) {
  const [year, month, day] = date.split('-').map(Number);
  const local = {
    year,
    month,
    day,
    ...parseTime(time, `shift time "${time}"`)
  };
  const localEpoch = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hours,
    local.minutes
  );
  const offsets = new Set();

  for (let hours = -36; hours <= 36; hours += 6) {
    const sample = new Date(localEpoch + hours * 60 * 60 * 1000);
    const sampleLocal = localParts(formatter, sample);
    const representedAsUtc = Date.UTC(
      sampleLocal.year,
      sampleLocal.month - 1,
      sampleLocal.day,
      sampleLocal.hours,
      sampleLocal.minutes
    );
    offsets.add(representedAsUtc - sample.getTime());
  }

  const candidates = [...offsets]
    .map((offset) => new Date(localEpoch - offset))
    .filter((candidate) => sameLocalTime(localParts(formatter, candidate), local))
    .sort((a, b) => a - b);

  if (candidates.length === 0) {
    throw new Error(
      `${date} ${time} does not exist in the selected time zone because of a clock change`
    );
  }
  return candidates[0];
}

function escapeText(value) {
  return String(value)
    .replaceAll('\\', '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replaceAll(',', '\\,')
    .replaceAll(';', '\\;');
}

function foldLine(line) {
  const chunks = [];
  let chunk = '';
  let bytes = 0;
  let limit = 75;

  for (const character of line) {
    const characterBytes = Buffer.byteLength(character, 'utf8');
    if (bytes + characterBytes > limit) {
      chunks.push(chunk);
      chunk = character;
      bytes = characterBytes;
      limit = 74;
    } else {
      chunk += character;
      bytes += characterBytes;
    }
  }
  chunks.push(chunk);
  return chunks.join('\r\n ');
}

function formatUtc(date) {
  return date.toISOString().replaceAll('-', '').replaceAll(':', '').replace(/\.\d{3}Z$/, 'Z');
}

function validateSchema(schema) {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    throw new Error('Input must be a JSON object');
  }

  const startDate = parseDate(schema.startDate, 'startDate');
  const endDate = parseDate(schema.endDate, 'endDate');
  if (startDate > endDate) {
    throw new Error('startDate must be on or before endDate');
  }
  if (typeof schema.timeZone !== 'string' || schema.timeZone.trim() === '') {
    throw new Error('timeZone must be a non-empty IANA time zone');
  }
  const formatter = makeFormatter(schema.timeZone);

  if (typeof schema.location !== 'string' || schema.location.trim() === '') {
    throw new Error('location must be a non-empty string');
  }
  if (!schema.shifts || typeof schema.shifts !== 'object' || Array.isArray(schema.shifts)) {
    throw new Error('shifts must be a non-empty object');
  }
  const shiftTypes = Object.keys(schema.shifts);
  if (shiftTypes.length === 0) {
    throw new Error('shifts must define at least one shift');
  }
  for (const shiftType of shiftTypes) {
    if (shiftType.trim() === '') {
      throw new Error('shift names must be non-empty strings');
    }
    if (shiftType === NON_WORKING_DAY) {
      throw new Error(`"${NON_WORKING_DAY}" is reserved for non-working days and cannot be a shift name`);
    }
    const shift = schema.shifts[shiftType];
    if (!shift || typeof shift !== 'object' || Array.isArray(shift)) {
      throw new Error(`shifts.${shiftType} must define start and end times`);
    }
    parseTime(shift.start, `shifts.${shiftType}.start`);
    parseTime(shift.end, `shifts.${shiftType}.end`);
  }

  if (!Array.isArray(schema.pattern) || schema.pattern.length === 0) {
    throw new Error('pattern must contain at least one week');
  }
  schema.pattern.forEach((week, weekIndex) => {
    if (!Array.isArray(week) || week.length !== 7) {
      throw new Error(`pattern[${weekIndex}] must contain exactly 7 days`);
    }
    week.forEach((shift, dayIndex) => {
      if (shift !== NON_WORKING_DAY && !Object.hasOwn(schema.shifts, shift)) {
        throw new Error(
          `Shift "${shift}" in pattern[${weekIndex}][${dayIndex}] is not defined in shifts. ` +
          `Available shifts: ${shiftTypes.join(', ')}`
        );
      }
    });
  });

  if (schema.calendarName !== undefined && typeof schema.calendarName !== 'string') {
    throw new Error('calendarName must be a string');
  }
  const notificationMinutes = schema.notificationMinutes;
  if (
    notificationMinutes !== undefined &&
    notificationMinutes !== null &&
    notificationMinutes !== '' &&
    (!Number.isInteger(notificationMinutes) || notificationMinutes < 0)
  ) {
    throw new Error('notificationMinutes must be a non-negative integer, blank, or null');
  }
  return {
    startDate,
    endDate,
    formatter,
    notificationMinutes:
      notificationMinutes === '' || notificationMinutes === null
        ? undefined
        : notificationMinutes
  };
}

function eventUid(date, shift, timeZone) {
  const input = JSON.stringify([date, shift.title, shift.start, shift.end, shift.location, timeZone]);
  return `${createHash('sha256').update(input).digest('hex')}@shift-calendar`;
}

export function createCalendar(schema) {
  const { startDate, endDate, formatter, notificationMinutes } = validateSchema(schema);
  const events = [];
  const totalDays = Math.floor((endDate - startDate) / DAY_MS) + 1;

  for (let offset = 0; offset < totalDays; offset += 1) {
    const date = addDays(startDate, offset);
    const dayIndex = offset % 7;
    const weekIndex = Math.floor(offset / 7) % schema.pattern.length;
    const shiftType = schema.pattern[weekIndex][dayIndex];
    if (shiftType === NON_WORKING_DAY) continue;

    const shift = schema.shifts[shiftType];
    const eventDate = dateString(date);
    const start = zonedDateTimeToUtc(eventDate, shift.start, formatter);
    const endDateForEvent =
      shift.end <= shift.start ? dateString(addDays(date, 1)) : eventDate;
    const end = zonedDateTimeToUtc(endDateForEvent, shift.end, formatter);
    if (end <= start) {
      throw new Error(`Shift on ${eventDate} must end after it starts`);
    }

    events.push([
      'BEGIN:VEVENT',
      `UID:${eventUid(eventDate, { ...shift, title: shiftType, location: schema.location }, schema.timeZone)}`,
      `DTSTAMP:${formatUtc(new Date())}`,
      `DTSTART:${formatUtc(start)}`,
      `DTEND:${formatUtc(end)}`,
      `SUMMARY:${escapeText(shiftType)}`,
      `LOCATION:${escapeText(schema.location)}`,
      `X-SHIFT-TIMEZONE:${escapeText(schema.timeZone)}`,
      'X-APPLE-DEFAULT-ALARM:FALSE',
      ...(notificationMinutes === undefined
        ? []
        : [
            'BEGIN:VALARM',
            `TRIGGER:${notificationMinutes === 0 ? 'PT0M' : `-PT${notificationMinutes}M`}`,
            'ACTION:DISPLAY',
            `DESCRIPTION:${escapeText(shiftType)}`,
            'END:VALARM'
          ]),
      'END:VEVENT'
    ]);
  }

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Shift Calendar//EN',
    'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${escapeText(schema.calendarName ?? 'Shift Calendar')}`,
    `X-WR-TIMEZONE:${escapeText(schema.timeZone)}`,
    ...events.flat(),
    'END:VCALENDAR'
  ];
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}
