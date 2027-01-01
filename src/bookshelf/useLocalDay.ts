// The user's current local calendar day, kept up to date while the page is open.

import { useEffect, useState } from 'react';
import { localDateKey } from './localDate';
import { createDayWatcher } from './localDay';

export function useLocalDay(): string {
  const [day, setDay] = useState(() => localDateKey(new Date()));

  useEffect(() => {
    const watcher = createDayWatcher({
      now: () => Date.now(),
      timer: {
        set: (callback, ms) => window.setTimeout(callback, ms),
        clear: handle => window.clearTimeout(handle as number),
      },
      onChange: setDay,
    });
    watcher.start();
    // A page that was hidden, or a device that slept, may have missed the midnight timer.
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') watcher.refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      watcher.stop();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, []);

  return day;
}
