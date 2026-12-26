/* Drawer with the keyboard: name, focus in and back, and Escape for the top layer only. */
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CommandPalette, ShortcutsHelp } from "../command-palette";
import { Drawer } from "./Drawer";

afterEach(cleanup);

/** Like the app: the drawer is page content, palette and help come after it. */
function Page() {
  const [open, setOpen] = React.useState(false);
  const [layer, setLayer] = React.useState<"palette" | "help" | null>(null);
  const closeLayer = () => setLayer(null);
  return (
    <>
      <button onClick={() => setOpen(true)}>View trace</button>
      {open && (
        <Drawer title="Agent run" onClose={() => setOpen(false)}>
          <button onClick={() => setLayer("palette")}>palette</button>
          <button onClick={() => setLayer("help")}>help</button>
        </Drawer>
      )}
      <CommandPalette open={layer === "palette"} commands={[]} onClose={closeLayer} />
      <ShortcutsHelp open={layer === "help"} onClose={closeLayer} />
    </>
  );
}

const escape = () => fireEvent.keyDown(document.activeElement!, { key: "Escape" });

function openDrawer() {
  render(<Page />);
  const opener = screen.getByRole("button", { name: "View trace" });
  opener.focus();
  fireEvent.click(opener);
  return { opener, drawer: screen.getByRole("dialog", { name: "Agent run" }) };
}

describe("Drawer", () => {
  it("is named by its title, takes the focus, and gives it back on Escape and on Close", () => {
    const { opener, drawer } = openDrawer();
    expect(drawer).toHaveFocus();
    escape();
    expect(drawer).not.toBeInTheDocument();
    expect(opener).toHaveFocus();

    fireEvent.click(opener);
    const close = screen.getByRole("button", { name: "Close" });
    close.focus();
    fireEvent.click(close);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it.each([
    ["palette", "Command palette"],
    ["help", "Keyboard shortcuts"],
  ])("Escape closes the %s over it first", (button, name) => {
    const { drawer } = openDrawer();
    fireEvent.click(screen.getByRole("button", { name: button }));
    const layer = screen.getByRole("dialog", { name });
    fireEvent.keyDown(button === "palette" ? screen.getByPlaceholderText(/Type a command/) : drawer, { key: "Escape" });
    expect(layer).not.toBeInTheDocument();
    expect(drawer).toBeInTheDocument();
    escape();
    expect(drawer).not.toBeInTheDocument();
  });
});
