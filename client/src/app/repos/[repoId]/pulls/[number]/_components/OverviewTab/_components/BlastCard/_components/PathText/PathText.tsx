/* PathText — a repo path on one line that loses its MIDDLE when it does not fit:
   "client/src/app/rep…/IntentCard.tsx:112". The full text stays in the DOM. */
import { s } from "../../styles";

export function PathText({ path, title }: { path: string; title?: string }) {
  const cut = path.lastIndexOf("/");
  return (
    <span className="mono" style={s.path} title={title ?? path}>
      {cut > 0 && <span style={s.pathHead}>{path.slice(0, cut)}</span>}
      <span style={s.pathTail}>{cut > 0 ? path.slice(cut) : path}</span>
    </span>
  );
}
