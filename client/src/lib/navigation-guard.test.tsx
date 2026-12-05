/* GuardedLink — the Link the app shell hands to the sidebar and breadcrumbs. */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { GuardedLink, NavigationGuardProvider, useNavigationBlocker } from "./navigation-guard";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

afterEach(() => {
  cleanup();
  push.mockClear();
});

function Blocker({ blocked, confirm }: { blocked: boolean; confirm: (go: () => void) => void }) {
  useNavigationBlocker({ isBlocked: () => blocked, confirm });
  return null;
}

function setup(blocked: boolean) {
  const confirm = vi.fn();
  render(
    <NavigationGuardProvider>
      <Blocker blocked={blocked} confirm={confirm} />
      <GuardedLink href="/agents">Agents</GuardedLink>
    </NavigationGuardProvider>,
  );
  const link = screen.getByRole("link", { name: "Agents" });
  return { confirm, link };
}

describe("GuardedLink", () => {
  it("lets a plain click through when nothing is blocked", () => {
    const { confirm, link } = setup(false);
    const ev = new MouseEvent("click", { bubbles: true, cancelable: true });
    link.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("stops the click and asks while blocked; proceed navigates", () => {
    const { confirm, link } = setup(true);
    fireEvent.click(link);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();
    confirm.mock.calls[0]![0]();
    expect(push).toHaveBeenCalledWith("/agents");
  });

  it("does not intercept Cmd/Ctrl-click (opens a new tab, loses nothing)", () => {
    const { confirm, link } = setup(true);
    fireEvent.click(link, { metaKey: true });
    fireEvent.click(link, { ctrlKey: true });
    expect(confirm).not.toHaveBeenCalled();
  });
});
