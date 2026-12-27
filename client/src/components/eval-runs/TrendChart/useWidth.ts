import React from "react";

/** Width of the element in pixels, kept up to date; `initial` until it is measured. The ref
    is a callback: the element can come into the document later than its component. */
export function useWidth(initial: number) {
  const [width, setWidth] = React.useState(initial);
  const ref = React.useCallback((element: HTMLDivElement) => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0) setWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}
