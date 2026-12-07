"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { Check, ChevronDown, Globe, Search, X } from "lucide-react";

interface TimezoneGroup {
  label: string;
  timezones: string[];
}

const TIMEZONE_GROUPS: TimezoneGroup[] = [
  {
    label: "UTC",
    timezones: ["UTC"],
  },
  {
    label: "United States",
    timezones: [
      "America/New_York",
      "America/Chicago",
      "America/Denver",
      "America/Los_Angeles",
      "America/Anchorage",
      "Pacific/Honolulu",
    ],
  },
  {
    label: "Canada",
    timezones: [
      "America/Toronto",
      "America/Vancouver",
      "America/Edmonton",
      "America/Winnipeg",
      "America/Halifax",
      "America/St_Johns",
    ],
  },
  {
    label: "Latin America",
    timezones: [
      "America/Sao_Paulo",
      "America/Mexico_City",
      "America/Argentina/Buenos_Aires",
      "America/Bogota",
      "America/Santiago",
      "America/Caracas",
      "America/Lima",
    ],
  },
  {
    label: "Europe",
    timezones: [
      "Europe/London",
      "Europe/Paris",
      "Europe/Berlin",
      "Europe/Madrid",
      "Europe/Rome",
      "Europe/Amsterdam",
      "Europe/Stockholm",
      "Europe/Oslo",
      "Europe/Copenhagen",
      "Europe/Zurich",
      "Europe/Vienna",
      "Europe/Brussels",
      "Europe/Lisbon",
      "Europe/Dublin",
      "Europe/Moscow",
      "Europe/Istanbul",
      "Europe/Warsaw",
      "Europe/Prague",
      "Europe/Budapest",
      "Europe/Athens",
      "Europe/Helsinki",
      "Europe/Kyiv",
      "Europe/Bucharest",
    ],
  },
  {
    label: "Middle East",
    timezones: [
      "Asia/Dubai",
      "Asia/Riyadh",
      "Asia/Tehran",
      "Asia/Jerusalem",
      "Asia/Baghdad",
      "Asia/Qatar",
      "Asia/Kuwait",
      "Asia/Muscat",
    ],
  },
  {
    label: "South Asia",
    timezones: [
      "Asia/Kolkata",
      "Asia/Karachi",
      "Asia/Dhaka",
      "Asia/Colombo",
      "Asia/Kathmandu",
    ],
  },
  {
    label: "Southeast Asia",
    timezones: [
      "Asia/Bangkok",
      "Asia/Singapore",
      "Asia/Jakarta",
      "Asia/Manila",
      "Asia/Ho_Chi_Minh",
      "Asia/Kuala_Lumpur",
      "Asia/Yangon",
    ],
  },
  {
    label: "East Asia",
    timezones: [
      "Asia/Shanghai",
      "Asia/Tokyo",
      "Asia/Seoul",
      "Asia/Taipei",
      "Asia/Hong_Kong",
      "Asia/Macau",
    ],
  },
  {
    label: "Oceania",
    timezones: [
      "Australia/Sydney",
      "Australia/Melbourne",
      "Australia/Brisbane",
      "Australia/Perth",
      "Australia/Adelaide",
      "Australia/Darwin",
      "Pacific/Auckland",
      "Pacific/Fiji",
      "Pacific/Guam",
    ],
  },
  {
    label: "Africa",
    timezones: [
      "Africa/Cairo",
      "Africa/Lagos",
      "Africa/Johannesburg",
      "Africa/Nairobi",
      "Africa/Casablanca",
      "Africa/Tunis",
      "Africa/Algiers",
      "Africa/Accra",
      "Africa/Addis_Ababa",
    ],
  },
];

function formatTimezoneName(tz: string): string {
  const parts = tz.split("/");
  const city = parts[parts.length - 1].replace(/_/g, " ");
  const region = parts.length > 1 ? parts.slice(0, -1).join(" / ") : "";
  return region ? `${city} (${region})` : city;
}

function getCountryFlag(tz: string): string {
  const flags: Record<string, string> = {
    "America/New_York": "🇺🇸",
    "America/Chicago": "🇺🇸",
    "America/Denver": "🇺🇸",
    "America/Los_Angeles": "🇺🇸",
    "America/Anchorage": "🇺🇸",
    "Pacific/Honolulu": "🇺🇸",
    "America/Toronto": "🇨🇦",
    "America/Vancouver": "🇨🇦",
    "America/Edmonton": "🇨🇦",
    "America/Winnipeg": "🇨🇦",
    "America/Halifax": "🇨🇦",
    "America/St_Johns": "🇨🇦",
    "America/Sao_Paulo": "🇧🇷",
    "America/Mexico_City": "🇲🇽",
    "America/Argentina/Buenos_Aires": "🇦🇷",
    "America/Bogota": "🇨🇴",
    "America/Santiago": "🇨🇱",
    "America/Lima": "🇵🇪",
    "Europe/London": "🇬🇧",
    "Europe/Paris": "🇫🇷",
    "Europe/Berlin": "🇩🇪",
    "Europe/Madrid": "🇪🇸",
    "Europe/Rome": "🇮🇹",
    "Europe/Amsterdam": "🇳🇱",
    "Europe/Stockholm": "🇸🇪",
    "Europe/Oslo": "🇳🇴",
    "Europe/Copenhagen": "🇩🇰",
    "Europe/Zurich": "🇨🇭",
    "Europe/Vienna": "🇦🇹",
    "Europe/Brussels": "🇧🇪",
    "Europe/Lisbon": "🇵🇹",
    "Europe/Dublin": "🇮🇪",
    "Europe/Moscow": "🇷🇺",
    "Europe/Istanbul": "🇹🇷",
    "Europe/Warsaw": "🇵🇱",
    "Europe/Prague": "🇨🇿",
    "Europe/Budapest": "🇭🇺",
    "Europe/Athens": "🇬🇷",
    "Europe/Helsinki": "🇫🇮",
    "Europe/Kyiv": "🇺🇦",
    "Europe/Bucharest": "🇷🇴",
    "Asia/Dubai": "🇦🇪",
    "Asia/Riyadh": "🇸🇦",
    "Asia/Tehran": "🇮🇷",
    "Asia/Jerusalem": "🇮🇱",
    "Asia/Kolkata": "🇮🇳",
    "Asia/Karachi": "🇵🇰",
    "Asia/Dhaka": "🇧🇩",
    "Asia/Bangkok": "🇹🇭",
    "Asia/Singapore": "🇸🇬",
    "Asia/Jakarta": "🇮🇩",
    "Asia/Manila": "🇵🇭",
    "Asia/Shanghai": "🇨🇳",
    "Asia/Tokyo": "🇯🇵",
    "Asia/Seoul": "🇰🇷",
    "Australia/Sydney": "🇦🇺",
    "Australia/Melbourne": "🇦🇺",
    "Pacific/Auckland": "🇳🇿",
    "Africa/Cairo": "🇪🇬",
    "Africa/Lagos": "🇳🇬",
    "Africa/Johannesburg": "🇿🇦",
    "Africa/Nairobi": "🇰🇪",
    "Africa/Casablanca": "🇲🇦",
  };
  return flags[tz] || "";
}

interface TimezonePickerProps {
  value: string;
  onChange: (value: string) => void;
}

export function TimezonePicker({ value, onChange }: TimezonePickerProps) {
  const [open, setOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [dropdownStyle, setDropdownStyle] = React.useState<React.CSSProperties>({});
  const inputRef = React.useRef<HTMLInputElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const containerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (open && inputRef.current) {
      inputRef.current.focus();
    }
  }, [open]);

  React.useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setSearch("");
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  React.useEffect(() => {
    if (open && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      const dropdownHeight = Math.min(400, spaceBelow > 300 ? 320 : spaceAbove > 300 ? 320 : 260);

      if (spaceBelow >= dropdownHeight || spaceBelow >= spaceAbove) {
        setDropdownStyle({
          position: "fixed",
          top: `${rect.bottom + 4}px`,
          left: `${rect.left}px`,
          width: `${Math.max(rect.width, 300)}px`,
        });
      } else {
        setDropdownStyle({
          position: "fixed",
          bottom: `${window.innerHeight - rect.top + 4}px`,
          left: `${rect.left}px`,
          width: `${Math.max(rect.width, 300)}px`,
        });
      }
    }
  }, [open]);

  const filteredGroups = React.useMemo(() => {
    if (!search) return TIMEZONE_GROUPS;
    const lower = search.toLowerCase();
    return TIMEZONE_GROUPS.map((group) => ({
      ...group,
      timezones: group.timezones.filter(
        (tz) =>
          tz.toLowerCase().includes(lower) ||
          formatTimezoneName(tz).toLowerCase().includes(lower),
      ),
    })).filter((group) => group.timezones.length > 0);
  }, [search]);

  const formattedValue = value ? formatTimezoneName(value) : "";

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(!open)}
        className={cn(
          "flex h-10 w-full items-center justify-between rounded-lg border border-input bg-transparent px-3 py-2 text-sm transition-smooth",
          "placeholder:text-muted-foreground/50",
          "focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring/30",
          value ? "text-foreground" : "text-muted-foreground",
        )}
      >
        <div className="flex items-center gap-2 truncate">
          <Globe className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{formattedValue || "Select timezone..."}</span>
        </div>
        <ChevronDown
          className={cn(
            "h-4 w-4 text-muted-foreground transition-transform duration-200 shrink-0 ml-2",
            open && "rotate-180",
          )}
        />
      </button>

      {open && (
        <div
          style={dropdownStyle}
          className="z-50 min-w-[300px] rounded-xl border bg-popover shadow-lg animate-in fade-in-0 zoom-in-95"
        >
          {/* Search */}
          <div className="relative border-b border-border/50">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input
              ref={inputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search timezones..."
              className="w-full bg-transparent py-2.5 pl-10 pr-9 text-sm outline-none placeholder:text-muted-foreground/50"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground/50 hover:text-muted-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Options */}
          <div className="max-h-64 overflow-y-auto p-1">
            {filteredGroups.length === 0 ? (
              <div className="py-6 text-center text-sm text-muted-foreground">
                No timezones found
              </div>
            ) : (
              filteredGroups.map((group) => (
                <div key={group.label}>
                  <div className="px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                    {group.label}
                  </div>
                  {group.timezones.map((tz) => {
                    const selected = value === tz;
                    return (
                      <button
                        key={tz}
                        type="button"
                        onClick={() => {
                          onChange(tz);
                          setOpen(false);
                          setSearch("");
                        }}
                        className={cn(
                          "relative flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition-smooth",
                          "hover:bg-accent hover:text-accent-foreground",
                          selected && "bg-accent/50 text-accent-foreground font-medium",
                        )}
                      >
                        <span className="text-base">{getCountryFlag(tz)}</span>
                        <span className="flex-1 text-left truncate">
                          {formatTimezoneName(tz)}
                        </span>
                        <span className="text-xs text-muted-foreground/60 font-mono">
                          {tz}
                        </span>
                        {selected && (
                          <Check className="h-4 w-4 shrink-0 text-primary" />
                        )}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
