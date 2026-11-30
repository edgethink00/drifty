import { useCallback, useEffect, useRef, useState } from "react";
import { resolveInitialDisplayLanguage, type DisplayLanguage } from "./languagePreference";
import { isDisplayLanguageLoaded, loadDisplayLanguage, resolveLoadedDisplayLanguage } from "./translate";

/** Keep the current copy visible until the most recent language request is ready. */
export function useLoadedDisplayLanguage() {
  const [language, setLanguage] = useState(resolveLoadedDisplayLanguage);
  const latestRequest = useRef(0);

  const applyLanguage = useCallback((nextLanguage: DisplayLanguage, onLoaded?: () => void) => {
    const request = ++latestRequest.current;
    const commit = () => {
      if (request !== latestRequest.current) return;
      setLanguage(nextLanguage);
      onLoaded?.();
    };
    if (isDisplayLanguageLoaded(nextLanguage)) {
      commit();
    } else {
      void loadDisplayLanguage(nextLanguage).then((table) => {
        if (table) commit();
      });
    }
  }, []);

  useEffect(() => {
    applyLanguage(resolveInitialDisplayLanguage());
    return () => { latestRequest.current += 1; };
  }, [applyLanguage]);

  return [language, applyLanguage] as const;
}
