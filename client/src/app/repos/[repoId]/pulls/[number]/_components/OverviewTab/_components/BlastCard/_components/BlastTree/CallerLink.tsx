/* CallerLink — a caller's file:line; a GitHub link in a new tab when `href` is
   known, plain mono text otherwise. */
import { useTranslations } from "next-intl";
import { MonoLink } from "@devdigest/ui";
import { s } from "../../styles";
import { PathText } from "../PathText";

export function CallerLink({ location, href }: { location: string; href: string | undefined }) {
  const t = useTranslations("blast");
  if (!href) {
    return (
      <span style={{ ...s.callerPath, color: "var(--text-secondary)" }}>
        <PathText path={location} />
      </span>
    );
  }
  const action = t("openOnGitHub", { location });
  return (
    <span style={s.callerPath}>
      <MonoLink href={href}>
        {/* MonoLink takes no aria-label, so the spoken name is hidden text. */}
        <span style={s.srOnly}>{action}</span>
        <span aria-hidden>
          <PathText path={location} title={action} />
        </span>
      </MonoLink>
    </span>
  );
}
