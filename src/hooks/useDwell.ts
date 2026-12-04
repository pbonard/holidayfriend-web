import { useEffect } from 'react';

// how long a page is read before it counts as more than a look
const DWELL_MS = 20_000;

// calls onDwell once the page has been shown DWELL_MS while enabled, once per page opened. only the time the tab is
// in front counts: hidden, the clock stops and picks up where it was when it's back. a page left behind is hidden
// by next's <Activity>, which cleans up effects, so leaving it stops the clock too and coming back starts over
export function useDwell(enabled: boolean, onDwell: () => void) {
  useEffect(() => {
    if (!enabled) return;
    let left = DWELL_MS;
    let startedAt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = () => {
      startedAt = Date.now();
      timer = setTimeout(onDwell, left);
    };
    const stop = () => {
      clearTimeout(timer);
      timer = undefined;
      left -= Date.now() - startedAt;
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        if (timer !== undefined) stop();
      } else if (timer === undefined) {
        start();
      }
    };
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      clearTimeout(timer);
    };
  }, [enabled, onDwell]);
}
