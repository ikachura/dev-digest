/* SymbolList — changed symbols without callers: name + declaring file. Scrolls
   inside itself (a big PR has hundreds), hence focusable for the keyboard. */
import type { ChangedSymbol } from "@devdigest/shared";
import { symbolLabel } from "../../helpers";
import { s } from "../../styles";
import { PathText } from "../PathText";

export function SymbolList({ symbols, label }: { symbols: ChangedSymbol[]; label: string }) {
  return (
    <ul aria-label={label} tabIndex={0} style={s.symbolList}>
      {symbols.map((c, i) => (
        // Static list; overloads repeat the same name, file and kind.
        <li key={i} style={s.symbolListRow}>
          <span className="mono" style={s.symbolListName} title={c.name}>
            {symbolLabel(c.name, c.kind)}
          </span>
          <span style={s.symbolListFile}>
            <PathText path={c.file} />
          </span>
        </li>
      ))}
    </ul>
  );
}
