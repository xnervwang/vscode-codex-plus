// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The clock as the work plan plugin's time-zone hook sees it when it decides whether to tell the model the user's
 * time zone again (tell-time-zone.py due): the date in this machine's zone, the date in the user's zone, and the
 * user's offset from UTC. The hook says the note again when any of the three has changed since it last said it, so a
 * window test reads them at each turn and expects the note again exactly when two readings differ.
 *
 *   seenAt(ms, zone, local)               the three at `ms`, as one string; `local` is this machine's zone, by
 *                                         default the one this process runs in, which is the hook's too
 *   changesWithin(ms, zone, span, local)  whether they change between `ms` and `ms + span`; dates and offsets change
 *                                         at most once in a span of minutes, so comparing the two ends is enough
 */
const dayIn = (ms, timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);

function offsetIn(ms, timeZone) {
  const part = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' }).formatToParts(ms).find((p) => p.type === 'timeZoneName');
  return part ? part.value : '';
}

function seenAt(ms, zone, local = undefined) {
  return `${dayIn(ms, local)} ${dayIn(ms, zone)} ${offsetIn(ms, zone)}`;
}

function changesWithin(ms, zone, span, local = undefined) {
  return seenAt(ms, zone, local) !== seenAt(ms + span, zone, local);
}

module.exports = { seenAt, changesWithin };
