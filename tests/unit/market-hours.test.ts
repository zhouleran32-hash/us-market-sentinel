import { describe, expect, it } from "vitest";
import {
  formatDisplayTime,
  getNyseEarlyCloses,
  getNyseHolidays,
  getUsMarketStatus,
} from "@/lib/time/market-hours";

describe("timezone formatting and NYSE market calendar", () => {
  it("formats UTC timestamps into HKT and ET accurately", () => {
    // 2026-11-25 15:00 UTC -> 23:00 HKT, 10:00 ET (EST, UTC-5)
    const utc = new Date("2026-11-25T15:00:00.000Z");
    expect(formatDisplayTime(utc, "Asia/Hong_Kong", true)).toContain("23:00 HKT");
    expect(formatDisplayTime(utc, "America/New_York", true)).toContain("10:00 ET");
  });

  it("detects 2026 NYSE holidays and early closes correctly", () => {
    const holidays2026 = getNyseHolidays(2026);
    expect(holidays2026.get("2026-01-01")).toBe("New Year's Day");
    expect(holidays2026.get("2026-04-03")).toBe("Good Friday");
    expect(holidays2026.get("2026-07-03")).toBe("Independence Day"); // July 4 is Saturday -> Fri Jul 3
    expect(holidays2026.get("2026-11-26")).toBe("Thanksgiving Day");
    expect(holidays2026.get("2026-12-25")).toBe("Christmas Day");

    const early2026 = getNyseEarlyCloses(2026);
    expect(early2026.has("2026-11-27")).toBe(true); // Black Friday
    expect(early2026.has("2026-12-24")).toBe(true); // Christmas Eve (Thursday)
    expect(early2026.has("2026-07-02")).toBe(false); // Observed holiday on Jul 3 -> no Jul 2 early close
  });

  it("identifies pre-market, open, after-hours, holiday, and early-close states", () => {
    // Normal Wednesday 2026-11-25 (EST = UTC-5):
    expect(getUsMarketStatus(new Date("2026-11-25T13:00:00.000Z")).state).toBe("pre-market"); // 08:00 ET
    expect(getUsMarketStatus(new Date("2026-11-25T15:00:00.000Z")).state).toBe("open"); // 10:00 ET
    expect(getUsMarketStatus(new Date("2026-11-25T22:00:00.000Z")).state).toBe("after-hours"); // 17:00 ET
    expect(getUsMarketStatus(new Date("2026-11-26T02:00:00.000Z")).state).toBe("closed"); // 21:00 ET

    // Thanksgiving 2026-11-26 -> closed all day
    const tg = getUsMarketStatus(new Date("2026-11-26T15:00:00.000Z"));
    expect(tg.state).toBe("closed");
    expect(tg.label).toContain("Thanksgiving");

    // Black Friday 2026-11-27 -> 13:00 ET is after-hours (regular close at 13:00 ET)
    const bf1230 = getUsMarketStatus(new Date("2026-11-27T17:30:00.000Z")); // 12:30 ET
    expect(bf1230.state).toBe("open");
    expect(bf1230.isEarlyClose).toBe(true);

    const bf1330 = getUsMarketStatus(new Date("2026-11-27T18:30:00.000Z")); // 13:30 ET
    expect(bf1330.state).toBe("after-hours");
  });
});
