import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { Language } from "../lib/camelot";
import { MESSAGES, type Messages } from "./messages";

const STORAGE_KEY = "dj-organizer:language";

type Context = { t: Messages; language: Language; setLanguage: (language: Language) => void };

const I18nContext = createContext<Context>({
  t: MESSAGES.en,
  language: "en",
  setLanguage: () => undefined,
});

function saved(): Language {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === "pt" ? "pt" : "en";
  } catch {
    return "en";
  }
}

/** English first; the choice is kept in this browser. */
export function LanguageProvider({
  children,
  initial,
}: {
  children: ReactNode;
  initial?: Language;
}) {
  const [language, setState] = useState<Language>(() => initial ?? saved());

  useEffect(() => {
    document.documentElement.lang = language === "pt" ? "pt-BR" : "en";
  }, [language]);

  const setLanguage = useCallback((next: Language) => {
    setState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Private mode: the choice lasts until the page is closed.
    }
  }, []);

  const value = useMemo(
    () => ({ t: MESSAGES[language], language, setLanguage }),
    [language, setLanguage],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useI18n(): Context {
  return useContext(I18nContext);
}
