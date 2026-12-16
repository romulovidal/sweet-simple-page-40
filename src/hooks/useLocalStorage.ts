 import { useCallback, useEffect, useRef, useState } from "react";
 import { LOCAL_DATA_CHANGED_EVENT, readJsonStorage, writeJsonStorage } from "@/lib/localData";
 import { supabase } from "@/integrations/supabase/client";
 import { toast } from "sonner";
 import { getBrazilDateKey, getBrazilYesterdayDateKey } from "@/lib/date";

function readLocalStorageValue<T>(key: string, initialValue: T): T {
  return readJsonStorage(key, initialValue);
}

export function useLocalStorage<T>(key: string, initialValue: T) {
  const initialValueRef = useRef(initialValue);
  const readValue = useCallback(() => readLocalStorageValue(key, initialValueRef.current), [key]);
  const [storedValue, setStoredValue] = useState<T>(readValue);

  const setValue = useCallback(
    (value: T | ((val: T) => T)) => {
      setStoredValue((currentValue) => {
        const valueToStore = value instanceof Function ? value(currentValue) : value;
        writeJsonStorage(key, valueToStore);
        return valueToStore;
      });
    },
    [key]
  );

  useEffect(() => {
    setStoredValue(readValue());
  }, [readValue]);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key && event.key !== key) return;
      setStoredValue(readValue());
    };

    const handleLocalDataChange = (event: Event) => {
      const detail = (event as CustomEvent<{ key?: string }>).detail;
      if (detail?.key && detail.key !== key) return;
      setStoredValue(readValue());
    };

    window.addEventListener("storage", handleStorage);
    window.addEventListener(LOCAL_DATA_CHANGED_EVENT, handleLocalDataChange as EventListener);

    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(LOCAL_DATA_CHANGED_EVENT, handleLocalDataChange as EventListener);
    };
  }, [key, readValue]);

  return [storedValue, setValue] as const;
}

export interface SavedVerse {
  text: string;
  reference: string;
  savedAt: string;
  highlightColor?: string;
}

export interface HighlightedVerse {
  reference: string;
  color: string;
}

export interface DailyVerseEntry {
  date: string;
  text: string;
  ref: string;
}

export interface ReadingProgress {
  bookAbbrev: string;
  bookName: string;
  chapter: number;
  /** Último versículo lido no capítulo (opcional: dados salvos
   *  antes do modelo livro->capítulo->versículo não têm o campo). */
  verse?: number;
  lastRead: string;
}

export interface StreakData {
  current: number;
  lastDate: string;
  history: string[];
}

export function getToday(): string {
  return getBrazilDateKey();
}

/** Returns the display streak: 0 if user hasn't read today or yesterday */
export function getDisplayStreak(streak: StreakData): number {
  const today = getToday();
  if (streak.lastDate === today) return streak.current;

  const yesterdayStr = getBrazilYesterdayDateKey();

  if (streak.lastDate === yesterdayStr) return streak.current;

  // Check if there are any activities in history for today or yesterday
  const hasActivityTodayOrYesterday = streak.history.some(date => date === today || date === yesterdayStr);
  
  // If we have activity today or yesterday, keep the current count.
  // If lastDate was more than 1 day ago, the streak is broken (0).
  return hasActivityTodayOrYesterday ? streak.current : 0;
}

export function updateStreak(streak: StreakData): StreakData {
  const today = getToday();
  // If already registered activity today, do nothing
  if (streak.history.includes(today)) return streak;

  const yesterdayStr = getBrazilYesterdayDateKey();

  // Consecutive if the last activity was yesterday
  const isConsecutive = streak.lastDate === yesterdayStr;
  
  // Also handle cases where there might be gaps but we want to be lenient
  // (e.g. user was active earlier but didn't update lastDate)
  const hadActivityYesterday = streak.history.includes(yesterdayStr);
  
  const history = [...streak.history, today].sort();
  const newCount = (isConsecutive || hadActivityYesterday) ? streak.current + 1 : 1;

  return {
    current: newCount,
    lastDate: today,
    history,
  };
}
