# Shift Calendar

Generate a single `.ics` file from a repeating multi-week shift schedule. Each
shift is written as its own event (no recurring iCalendar rules), and the
calendar includes the configured IANA time zone.

## Requirements

- Node.js 20 or newer

## Usage

```sh
npm test
npm start -- sample-schema.json shifts.ics
```

The output path is optional and defaults to `shifts.ics`:

```sh
npm start -- sample-schema.json
```

## Input format

The input is a UTF-8 JSON file with these fields:

- `calendarName` (optional): name shown for the calendar.
- `timeZone`: an IANA time zone, such as `Europe/Brussels`.
- `location`: the one location used for all events.
- `notificationMinutes` (optional): minutes before each shift to show a
  reminder, such as `15`. Use `0` for a reminder at the shift start. Leave it
  blank, set it to `null`, or omit it to disable reminders. Generated events
  include Apple's no-default-alarm marker when no reminder is configured.
- `startDate` and `endDate`: inclusive dates in `YYYY-MM-DD` format. The first
  day of `startDate` is day zero of the first pattern week.
- `shifts`: an object defining the shift names used by this schedule. Names are
  dynamic and can be added or removed, for example `Dag`, `Vroeg1`, or
  `Nacht`. Each named shift has a `start` and `end` time in 24-hour `HH:MM`
  local time. `Thuis` is reserved for non-working days and cannot be a shift name.
- `pattern`: one or more seven-element arrays, one for each week. Array indices
  run from the first day of the pattern week (`0`) through the following six
  days (`6`); index `0` corresponds to `startDate`, regardless of its weekday.
  Each element is one of the names defined under `shifts` or `Thuis` for a
  non-working day.
  `Thuis` days do not create calendar events. Shift times are entered once
  under `shifts`, and the shared location is entered once under `location`. If
  a shift's `end` is earlier than or equal to its `start`, the event ends on
  the following local date; this allows `Nacht` shifts to span two days.

The weeks repeat until `endDate`, including that date. Local shift times are
converted to UTC instants for the calendar; `X-WR-TIMEZONE` and
`X-SHIFT-TIMEZONE` retain the selected zone. On an ambiguous local time during
the autumn clock change, the earlier occurrence is selected. Nonexistent local
times during the spring clock change are rejected with an error.

See [sample-schema.json](./sample-schema.json) for a complete example.