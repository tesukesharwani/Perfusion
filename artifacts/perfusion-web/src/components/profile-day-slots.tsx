import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Copy, Plus, X } from "lucide-react";
import type { SlotSeries } from "@shared/schema";

export type ProfileSlotSeries = SlotSeries & { paused?: boolean; disabled?: boolean };
export const WEEK_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const matchesDay = (value: string, day: string) => value.slice(0, 3).toLowerCase() === day.toLowerCase();

export function profileInitialSeries(
  saved: ProfileSlotSeries[] | null | undefined,
  legacy: string[] | null | undefined,
  days: string[] | null | undefined,
  from: string | null | undefined,
  to: string | null | undefined,
): ProfileSlotSeries[] {
  if (saved?.length) return saved;
  if (legacy?.length) return legacy.flatMap(slot => {
    const match = slot.match(/^\s*(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sun|Mon|Tue|Wed|Thu|Fri|Sat)\s*,?\s+(.+?)\s*$/i);
    if (!match) return [];
    const [fromTime, toTime] = match[2].match(/\d{1,2}(?::\d{2})?\s*(?:AM|PM)/gi) ?? [];
    return fromTime ? [{ days: [match[1]], from: fromTime, to: toTime ?? "" }] : [];
  });
  return days?.length && typeof from === "string" && from ? [{ days, from, to: to || "05:00 PM" }] : [];
}

export function enabledScheduleDays(series: ProfileSlotSeries[]) {
  return WEEK_DAYS.filter(day => series.some(window =>
    !window.disabled && window.days.some(value => matchesDay(value, day)),
  ));
}

export function scheduleDaysWithDuplicates(series: ProfileSlotSeries[]) {
  return WEEK_DAYS.filter(day =>
    series.filter(window => window.days.some(value => matchesDay(value, day))).length > 1,
  ).map(day => DAY_NAMES[WEEK_DAYS.indexOf(day)]);
}

export function ProfileDaySlots({ series, onChange, day, onDayChange, times, compact = false, disabled = false }: {
  series: ProfileSlotSeries[];
  onChange: (series: ProfileSlotSeries[]) => void;
  day: string;
  onDayChange: (day: string) => void;
  times: string[];
  compact?: boolean;
  disabled?: boolean;
}) {
  const windows = series.flatMap((window, index) =>
    window.days.some(value => matchesDay(value, day)) ? [{ window, index }] : [],
  );
  const enabled = windows.some(({ window }) => !window.disabled);

  // Split only the edited day out of a shared window; other weekdays retain
  // their original times and pause/off flags.
  function editWindow(index: number, patch: Partial<ProfileSlotSeries> | null) {
    onChange(series.flatMap((window, current) => {
      if (current !== index) return [window];
      const remaining = window.days.filter(value => !matchesDay(value, day));
      return [
        ...(remaining.length ? [{ ...window, days: remaining }] : []),
        ...(patch ? [{ ...window, ...patch, days: [day] }] : []),
      ];
    }));
  }

  function toggleDay(next: boolean) {
    onChange(series.flatMap(window => {
      if (!window.days.some(value => matchesDay(value, day))) return [window];
      const remaining = window.days.filter(value => !matchesDay(value, day));
      return [
        ...(remaining.length ? [{ ...window, days: remaining }] : []),
        { ...window, days: [day], disabled: !next },
      ];
    }));
  }

  return (
    <div className="space-y-3">
      <label className="block text-sm font-medium" htmlFor="profile-availability-day">Availability</label>
      <Select value={day} onValueChange={onDayChange} disabled={disabled}>
        <SelectTrigger id="profile-availability-day" data-testid="select-profile-availability-day"><SelectValue /></SelectTrigger>
        <SelectContent>
          {WEEK_DAYS.map((value, index) => <SelectItem key={value} value={value}>{DAY_NAMES[index]}</SelectItem>)}
        </SelectContent>
      </Select>
      {windows.length > 0 && !compact && (
        <div className="flex items-center justify-between">
          <span className="text-sm">Available on this day</span>
          <Switch checked={enabled} onCheckedChange={toggleDay} disabled={disabled} aria-label={`Available on ${day}`} />
        </div>
      )}
      {windows.length === 0 && <p className="text-sm text-muted-foreground">No slots</p>}
      {windows.map(({ window, index }) => (
        <div key={index} className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/30 px-3 py-2">
          {compact ? (
            <span className="text-sm">{window.from} – {window.to}</span>
          ) : (
            <>
              {(["from", "to"] as const).map(field => (
                <div key={field} className="min-w-28 flex-1">
                  <label className="text-xs text-muted-foreground">{field === "from" ? "From" : "To"}</label>
                  <Select value={window[field]} onValueChange={value => editWindow(index, { [field]: value })} disabled={disabled}>
                    <SelectTrigger aria-label={`${field === "from" ? "Start" : "End"} time for ${day}`}><SelectValue placeholder="—" /></SelectTrigger>
                    <SelectContent>
                      {[...new Set([...times, window[field]])].filter(Boolean).map(time => <SelectItem key={time} value={time}>{time}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              ))}
              <Button type="button" size="icon" variant="ghost" disabled={disabled} onClick={() => editWindow(index, null)} aria-label={`Remove ${day} window ${window.from} to ${window.to}`}>
                <X className="h-4 w-4" />
              </Button>
            </>
          )}
          {(window.disabled || window.paused) && <span className="text-xs text-muted-foreground">{window.disabled ? "Off" : "Paused"}</span>}
        </div>
      ))}
      {!compact && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={disabled || windows.length > 0} onClick={() => onChange([
            ...series,
            { days: [day], from: "09:00 AM", to: "05:00 PM" },
          ])}>
            <Plus className="mr-2 h-4 w-4" />Add Window
          </Button>
          <Button type="button" variant="outline" disabled={disabled || windows.length === 0} onClick={() => onChange(
            WEEK_DAYS.flatMap(value => windows.map(({ window }) => ({ ...window, days: [value] }))),
          )} data-testid="button-copy-profile-day-to-all">
            <Copy className="mr-2 h-4 w-4" />Copy this day to all days
          </Button>
        </div>
      )}
    </div>
  );
}
