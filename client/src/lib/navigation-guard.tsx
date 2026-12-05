/* navigation-guard.tsx — lets a page with unsaved edits intercept app-wide
   navigation (sidebar / breadcrumb links, g-shortcuts, command palette, repo
   switch) and ask the user first. Generic on purpose: the page that registers a
   blocker owns the dialog; this module only routes "about to leave" to it.
   Closing or reloading the tab gets the browser's native beforeunload prompt. */
"use client";

import React from "react";
import NextLink from "next/link";
import { useRouter } from "next/navigation";

export interface NavigationBlocker {
  /** True while leaving would lose work. Read at navigation time. */
  isBlocked: () => boolean;
  /** Ask the user; call `proceed` only if they chose to leave (after save/discard). */
  confirm: (proceed: () => void) => void;
}

type BlockerRef = React.MutableRefObject<NavigationBlocker | null>;

const GuardContext = React.createContext<BlockerRef | null>(null);

export function NavigationGuardProvider({ children }: { children: React.ReactNode }) {
  const ref = React.useRef<NavigationBlocker | null>(null);

  React.useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!ref.current?.isBlocked()) return;
      e.preventDefault();
      e.returnValue = ""; // Chrome needs a value set to show its prompt
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  return <GuardContext.Provider value={ref}>{children}</GuardContext.Provider>;
}

/** Register a blocker while the calling component is mounted. */
export function useNavigationBlocker(blocker: NavigationBlocker): void {
  const ref = React.useContext(GuardContext);
  const latest = React.useRef(blocker);
  latest.current = blocker;

  React.useEffect(() => {
    if (!ref) return;
    const stable: NavigationBlocker = {
      isBlocked: () => latest.current.isBlocked(),
      confirm: (proceed) => latest.current.confirm(proceed),
    };
    ref.current = stable;
    return () => {
      if (ref.current === stable) ref.current = null;
    };
  }, [ref]);
}

/** Run `action` now, or after the registered blocker lets the user leave. */
export function useGuard(): (action: () => void) => void {
  const ref = React.useContext(GuardContext);
  return React.useCallback(
    (action: () => void) => {
      const blocker = ref?.current;
      if (blocker?.isBlocked()) blocker.confirm(action);
      else action();
    },
    [ref],
  );
}

/** `useRouter()` whose push/replace go through the guard. */
export function useGuardedRouter() {
  const router = useRouter();
  const guard = useGuard();
  return React.useMemo(
    () => ({
      push: (href: string) => guard(() => router.push(href)),
      replace: (href: string) => guard(() => router.replace(href)),
    }),
    [router, guard],
  );
}

type LinkProps = {
  href: string;
  style?: React.CSSProperties;
  onClick?: (e: React.MouseEvent<HTMLAnchorElement>) => void;
  children?: React.ReactNode;
};

/** next/link that asks first when a blocker is active. Plain clicks only —
    Cmd/Ctrl/Shift/middle click open a new tab, which loses nothing. */
export function GuardedLink({ href, onClick, ...rest }: LinkProps) {
  const ref = React.useContext(GuardContext);
  const router = useRouter();
  return (
    <NextLink
      href={href}
      {...rest}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented) return;
        const blocker = ref?.current;
        const newTab = e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0;
        if (newTab || !blocker?.isBlocked()) return;
        e.preventDefault();
        blocker.confirm(() => router.push(href));
      }}
    />
  );
}
