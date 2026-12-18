// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The work plan plugin's time-zone hook repeats its note on the user's time zone when the date on this machine, the
 * date in the user's zone or the user's offset is not what it was at the last note (tell-time-zone.py due). The window
 * test (test/vscode/ui.js) reads these three at each turn with test/vscode/lib/zone-clock.js; this file checks that
 * module. This machine's zone is given as UTC here, as on the CI machines.
 */
const path = require('path');

module.exports = ({ eq, root }) => {
  const clock = require(path.join(root, 'test', 'vscode', 'lib', 'zone-clock.js'));
  const at = (iso) => Date.parse(iso);
  const seen = (iso, zone) => clock.seenAt(at(iso), zone, 'UTC');
  eq(seen('2026-12-17T23:59:40Z', 'Asia/Tokyo'), '2026-12-17 2026-12-18 GMT+09:00', 'it reads the date here, the date in the user\'s zone and the user\'s offset');
  eq(seen('2026-12-17T23:59:40Z', 'Asia/Tokyo') === seen('2026-12-18T00:00:05Z', 'Asia/Tokyo'), false,
    'two turns either side of midnight here read differently, though the user\'s date is the same');
  eq(seen('2026-12-17T14:59:30Z', 'Asia/Tokyo') === seen('2026-12-17T15:00:30Z', 'Asia/Tokyo'), false,
    'two turns either side of midnight in the user\'s zone read differently, though the date here is the same');
  eq(seen('2026-10-03T15:59:30Z', 'Australia/Sydney') === seen('2026-10-03T16:00:30Z', 'Australia/Sydney'), false,
    'two turns either side of a change of the user\'s offset read differently, though neither date changes');
  eq(seen('2026-12-17T10:00:00Z', 'Europe/Berlin') === seen('2026-12-17T10:30:00Z', 'Europe/Berlin'), true,
    'two turns on the same day here and in the user\'s zone read the same');
  eq([clock.changesWithin(at('2026-12-17T23:59:00Z'), 'Asia/Tokyo', 75000, 'UTC'), clock.changesWithin(at('2026-12-17T23:58:00Z'), 'Asia/Tokyo', 75000, 'UTC')],
    [true, false], 'changesWithin sees a change that comes within a 75 s span, and not one after it');
};
