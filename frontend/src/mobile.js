import { useEffect, useRef, useState } from 'react';

const QUERY = '(max-width: 760px)';

export function useIsMobile() {
  const [is, setIs] = useState(() => window.matchMedia(QUERY).matches);
  useEffect(() => {
    const m = window.matchMedia(QUERY);
    const on = () => setIs(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return is;
}

/**
 * Makes the phone's Back button / swipe close the top layer instead of leaving the site.
 * `depth` is how many layers are open; one history entry is kept per layer.
 */
export function useBackToClose(depth, closeTop) {
  const hist = useRef(0);
  const skip = useRef(0);
  const close = useRef(closeTop);
  close.current = closeTop;

  useEffect(() => {
    const onPop = () => {
      if (skip.current) {
        skip.current -= 1;
      } else if (hist.current) {
        hist.current -= 1;
        close.current();
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (depth > hist.current) {
      for (let i = hist.current; i < depth; i++) window.history.pushState({ layer: i + 1 }, '');
    } else if (depth < hist.current) {
      skip.current += 1;
      window.history.go(depth - hist.current);
    }
    hist.current = depth;
  }, [depth]);
}
