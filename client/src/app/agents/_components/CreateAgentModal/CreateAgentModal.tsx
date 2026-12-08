/* CreateAgentModal — name / description / provider / model (live list from the
   provider, as in the editor) / system prompt.
   Nothing is created until "Create agent"; name, model and system prompt are
   required (the button says which are missing). After creating, the user stays
   where they were (list or editor) and gets a toast — no redirect. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Modal, FormField, TextInput, SelectInput, SearchableSelect, Textarea } from "@devdigest/ui";
import type { Agent, Provider } from "@devdigest/shared";
import { useCreateAgent, useProviderModels } from "../../../../lib/hooks/agents";
import { toModelOptions } from "../../../../lib/model-label";
import { useToast } from "../../../../lib/toast";
import { DEFAULT_MODEL, DEFAULT_PROVIDER, MODAL_WIDTH, PROVIDER_OPTIONS } from "./constants";
import { missingAgentFields } from "./helpers";
import { s } from "./styles";

export function CreateAgentModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  /** Called with the new agent after the modal closed (e.g. to highlight it). */
  onCreated?: (agent: Agent) => void;
}) {
  const t = useTranslations("agents");
  const toast = useToast();
  const create = useCreateAgent();
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [provider, setProvider] = React.useState<Provider>(DEFAULT_PROVIDER);
  const [model, setModel] = React.useState(DEFAULT_MODEL);
  const [systemPrompt, setSystemPrompt] = React.useState(t("create.defaultSystemPrompt"));

  // Same live list as the agent editor (with OpenRouter prices). A model kept
  // from another provider makes no sense, so switching the provider clears it.
  const { data: models } = useProviderModels(provider);
  const modelOptions = toModelOptions(models);
  if (model && !modelOptions.some((o) => (typeof o === "string" ? o : o.value) === model)) modelOptions.unshift(model);
  const noModels = models !== undefined && models.length === 0;
  const changeProvider = (p: Provider) => {
    setProvider(p);
    setModel("");
  };

  const missing = missingAgentFields({ name, model, systemPrompt });
  const canCreate = missing.length === 0 && !create.isPending;

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !create.isPending) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, create.isPending]);

  const submit = () => {
    if (!canCreate) return;
    create.mutate(
      {
        name: name.trim(),
        description: description.trim(),
        provider,
        model: model.trim(),
        system_prompt: systemPrompt,
      },
      {
        onSuccess: (agent) => {
          toast.success(t("create.createdToast", { name: agent.name }));
          onClose();
          onCreated?.(agent);
        },
      },
    );
  };

  return (
    <Modal
      width={MODAL_WIDTH}
      title={t("create.title")}
      subtitle={t("create.subtitle")}
      onClose={create.isPending ? undefined : onClose}
      footer={
        <div style={s.footer}>
          {missing.length > 0 && (
            <span role="status" style={s.missing}>
              {t("create.missing", { fields: missing.map((f) => t(`create.fields.${f}`)).join(", ") })}
            </span>
          )}
          <Button kind="ghost" onClick={onClose} disabled={create.isPending}>
            {t("create.cancel")}
          </Button>
          <Button kind="primary" icon="Plus" onClick={submit} disabled={!canCreate}>
            {create.isPending ? t("create.creating") : t("create.create")}
          </Button>
        </div>
      }
    >
      <div style={s.body}>
        <FormField label={t("create.fields.name")} required>
          <TextInput
            value={name}
            onChange={setName}
            placeholder={t("create.fields.namePlaceholder")}
            aria-label={t("create.fields.name")}
            autoFocus
          />
        </FormField>
        <FormField label={t("create.fields.description")}>
          <TextInput
            value={description}
            onChange={setDescription}
            placeholder={t("create.fields.descriptionPlaceholder")}
            aria-label={t("create.fields.description")}
          />
        </FormField>
        <FormField label={t("create.fields.provider")}>
          <SelectInput
            value={provider}
            onChange={(v) => changeProvider(v as Provider)}
            options={[...PROVIDER_OPTIONS]}
          />
        </FormField>
        <FormField
          label={t("create.fields.model")}
          required
          hint={noModels ? t("config.modelEmptyHint", { provider }) : t("config.modelHint")}
        >
          <SearchableSelect
            value={model}
            onChange={setModel}
            options={modelOptions}
            placeholder={t("config.modelSearch")}
          />
        </FormField>
        <FormField label={t("create.fields.systemPrompt")} required>
          <Textarea
            value={systemPrompt}
            onChange={setSystemPrompt}
            rows={6}
            mono
            aria-label={t("create.fields.systemPrompt")}
          />
        </FormField>
        {create.error && (
          <div role="alert" style={s.error}>
            {create.error.message}
          </div>
        )}
      </div>
    </Modal>
  );
}
