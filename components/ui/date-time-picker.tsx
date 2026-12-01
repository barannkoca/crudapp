"use client";

import * as React from "react";
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  isToday,
  startOfMonth,
  startOfWeek,
  subMonths,
} from "date-fns";
import { tr } from "date-fns/locale";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Clock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface DateTimePickerProps {
  value: string; // ISO string or empty string
  onChange: (isoValue: string) => void;
  placeholder?: string;
}

const WEEKDAYS = ["Pt", "Sa", "Ça", "Pe", "Cu", "Ct", "Pz"];
const QUICK_TIMES = ["09:00", "11:00", "14:00", "16:00", "18:00"];

export function DateTimePicker({
  value,
  onChange,
  placeholder = "Tarih ve saat seçin...",
}: DateTimePickerProps) {
  const selectedDate = React.useMemo(() => {
    if (!value) return null;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }, [value]);

  const [open, setOpen] = React.useState(false);
  const [viewMonth, setViewMonth] = React.useState<Date>(() => selectedDate || new Date());
  const containerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (selectedDate) {
      setViewMonth(selectedDate);
    }
  }, [value]);

  React.useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  const days = React.useMemo(() => {
    const monthStart = startOfMonth(viewMonth);
    const monthEnd = endOfMonth(viewMonth);
    const calStart = startOfWeek(monthStart, { weekStartsOn: 1 });
    const calEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });
    return eachDayOfInterval({ start: calStart, end: calEnd });
  }, [viewMonth]);

  const currentHour = selectedDate ? selectedDate.getHours() : 9;
  const currentMinute = selectedDate ? selectedDate.getMinutes() : 0;

  const commitDate = (date: Date, hour: number, minute: number) => {
    const next = new Date(date);
    next.setHours(hour, minute, 0, 0);
    onChange(next.toISOString());
  };

  const handleDaySelect = (day: Date) => {
    commitDate(day, currentHour, currentMinute);
  };

  const handleTimeChange = (timeStr: string) => {
    const [hStr, mStr] = timeStr.split(":");
    const h = Number(hStr);
    const m = Number(mStr);
    if (Number.isNaN(h) || Number.isNaN(m)) return;
    const base = selectedDate || new Date();
    commitDate(base, h, m);
  };

  const applyPreset = (preset: "today18" | "tomorrow9" | "nextWeek") => {
    const d = new Date();
    if (preset === "today18") {
      d.setHours(18, 0, 0, 0);
      if (d <= new Date()) {
        d.setTime(Date.now() + 60 * 60 * 1000);
        d.setSeconds(0, 0);
      }
    } else if (preset === "tomorrow9") {
      d.setDate(d.getDate() + 1);
      d.setHours(9, 0, 0, 0);
    } else {
      d.setDate(d.getDate() + 7);
      d.setHours(9, 0, 0, 0);
    }
    setViewMonth(d);
    onChange(d.toISOString());
  };

  const timeInputValue = `${String(currentHour).padStart(2, "0")}:${String(currentMinute).padStart(2, "0")}`;

  return (
    <div className="relative" ref={containerRef}>
      {/* Trigger Alanı */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className={cn(
            "flex h-9 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs transition-colors hover:bg-accent/40 focus:outline-none focus:ring-2 focus:ring-ring",
            !selectedDate && "text-muted-foreground"
          )}
        >
          <span className="flex items-center gap-2 truncate">
            <CalendarIcon className="h-4 w-4 text-muted-foreground shrink-0" />
            {selectedDate
              ? format(selectedDate, "d MMMM yyyy, HH:mm", { locale: tr })
              : placeholder}
          </span>
        </button>

        {selectedDate && (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-9 w-9 shrink-0 text-muted-foreground hover:text-destructive"
            onClick={() => onChange("")}
            title="Tarihi temizle"
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      {/* Açılır Takvim + Saat Paneli */}
      {open && (
        <div className="absolute left-0 right-0 sm:right-auto sm:w-[320px] z-50 mt-2 rounded-xl border bg-popover p-3.5 text-popover-foreground shadow-lg animate-in fade-in-0 zoom-in-95">
          {/* Hızlı Kısayollar */}
          <div className="flex items-center gap-1.5 pb-3 mb-3 border-b">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-7 text-xs flex-1 px-2"
              onClick={() => applyPreset("today18")}
            >
              Bugün 18:00
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-7 text-xs flex-1 px-2"
              onClick={() => applyPreset("tomorrow9")}
            >
              Yarın 09:00
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-7 text-xs flex-1 px-2"
              onClick={() => applyPreset("nextWeek")}
            >
              Haftaya
            </Button>
          </div>

          {/* Ay Navigasyonu */}
          <div className="flex items-center justify-between mb-2">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-7 w-7"
              onClick={() => setViewMonth((m) => subMonths(m, 1))}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="text-sm font-semibold capitalize">
              {format(viewMonth, "MMMM yyyy", { locale: tr })}
            </span>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-7 w-7"
              onClick={() => setViewMonth((m) => addMonths(m, 1))}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>

          {/* Haftanın Günleri */}
          <div className="grid grid-cols-7 mb-1 text-center">
            {WEEKDAYS.map((day) => (
              <div
                key={day}
                className="text-[11px] font-medium text-muted-foreground py-1"
              >
                {day}
              </div>
            ))}
          </div>

          {/* Günler Grid */}
          <div className="grid grid-cols-7 gap-0.5">
            {days.map((day) => {
              const inMonth = isSameMonth(day, viewMonth);
              const selected = selectedDate ? isSameDay(day, selectedDate) : false;
              const today = isToday(day);

              return (
                <button
                  key={day.toISOString()}
                  type="button"
                  onClick={() => handleDaySelect(day)}
                  className={cn(
                    "h-8 w-full rounded-md text-xs font-medium transition-colors flex items-center justify-center",
                    !inMonth && "text-muted-foreground/40",
                    inMonth && !selected && "hover:bg-accent hover:text-accent-foreground",
                    today && !selected && "border border-primary/50 text-primary font-semibold",
                    selected && "bg-primary text-primary-foreground shadow-xs"
                  )}
                >
                  {format(day, "d")}
                </button>
              );
            })}
          </div>

          {/* Saat Seçici */}
          <div className="mt-3 pt-3 border-t space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5" />
                Saat
              </span>
              <input
                type="time"
                value={timeInputValue}
                onChange={(e) => handleTimeChange(e.target.value)}
                className="h-8 rounded-md border border-input bg-background px-2 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <div className="flex flex-wrap gap-1">
              {QUICK_TIMES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => handleTimeChange(t)}
                  className={cn(
                    "px-2 py-1 rounded text-[11px] font-medium border transition-colors",
                    timeInputValue === t && selectedDate
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-muted/40 hover:bg-muted text-foreground border-transparent"
                  )}
                >
                  {t}
                </button>
              ))}
            </div>

            <div className="flex justify-end pt-1">
              <Button
                type="button"
                size="sm"
                className="h-7 text-xs px-3"
                onClick={() => setOpen(false)}
              >
                Tamam
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
