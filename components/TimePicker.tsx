"use client";

import { useState } from "react";
import { DAYS, showDate } from "@/lib/format";
import type { OpenDay } from "@/lib/opd";

/** A day, then one of the times still free on it. */
export function TimePicker({ days }: { days: OpenDay[] }) {
  const [chosen, setDay] = useState(days[0].day);
  // The list is refreshed after each booking, and the chosen day may have filled up.
  const open = days.find((d) => d.day === chosen) ?? days[0];
  return (
    <>
      <label className="field">
        <span>Day</span>
        <select name="day" value={open.day} onChange={(e) => setDay(e.target.value)}>
          {days.map(({ day, times }) => <option key={day} value={day}>{DAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]}, {showDate(day)} ({times.length} free)</option>)}
        </select>
      </label>
      <fieldset className="kinds" key={open.day}>
        <legend>Time</legend>
        {open.times.map((t) => <label key={t}><input type="radio" name="time" value={t} required />{t}</label>)}
      </fieldset>
    </>
  );
}
