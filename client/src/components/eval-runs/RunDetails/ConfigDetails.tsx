"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalConfig } from "@devdigest/shared";
import { shared } from "../styles";
import { Fold } from "./Fold";
import { s } from "./styles";

/** What the agent was at the launch. */
export function ConfigDetails({ config }: { config: EvalConfig }) {
  const t = useTranslations("evalRuns");
  return (
    <section>
      <h3 style={shared.heading}>{t("details.configuration")}</h3>
      <dl style={s.facts}>
        {(["provider", "model", "strategy"] as const).map((field) => (
          <div key={field}>
            <dt style={s.factName}>{t(`compare.field.${field}`)}</dt>
            <dd className="mono" style={s.factValue}>
              {config[field]}
            </dd>
          </div>
        ))}
      </dl>
      <Fold title={t("details.systemPrompt")}>
        <pre className="mono" tabIndex={0} style={shared.pre}>
          {config.system_prompt}
        </pre>
      </Fold>
      {config.skills.length === 0 && <p style={s.text}>{t("details.noSkills")}</p>}
      {config.skills.map((skill) => (
        <Fold key={skill.id} title={t("details.skill", { name: skill.name })}>
          <pre className="mono" tabIndex={0} style={shared.pre}>
            {skill.text}
          </pre>
        </Fold>
      ))}
    </section>
  );
}
