import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { DriverList, MediaKind } from "@/ipc/commands";
import { Choice, FieldInput } from "./field-input";
import {
  autoName,
  findLanguage,
  findTransport,
  languageLabel,
  MEDIA_LABELS,
  needsGap,
  transportsFor,
  withLanguage,
  withTransport,
  type PrinterForm,
} from "./profile";

interface Props {
  drivers: DriverList;
  form: PrinterForm;
  busy: boolean;
  onChange: (form: PrinterForm) => void;
  onSubmit: () => void;
  /** 돌아갈 목록이 없으면 null */
  onCancel: (() => void) | null;
}

/** 언어를 고르고 연결을 고르면, 그 조합에 필요한 칸만 나온다 */
export function PrinterFormView({ drivers, form, busy, onChange, onSubmit, onCancel }: Props) {
  const language = findLanguage(drivers, form.language);
  const transport = findTransport(drivers, form.transportKind);
  const capabilities = language?.capabilities;

  const setMedia = (patch: Partial<PrinterForm["media"]>) =>
    onChange({ ...form, media: { ...form.media, ...patch } });

  const dpiItems = (capabilities?.dpi ?? []).map((d) => ({ value: String(d), label: `${d}dpi` }));
  if (!capabilities?.dpi.includes(form.dpi)) {
    dpiItems.unshift({ value: String(form.dpi), label: `${form.dpi}dpi (지원하지 않음)` });
  }
  const hasMedia =
    capabilities &&
    (capabilities.mediaKinds.length > 0 || capabilities.density || capabilities.speed);

  return (
    <form
      className="-mx-1 flex min-h-0 flex-col gap-3 overflow-y-auto px-1 pb-1 *:shrink-0"
      onSubmit={(e: React.FormEvent) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <div className="grid gap-1.5">
        <Choice
          id="printer-language"
          label="프린터 언어"
          value={language ? form.language : ""}
          items={drivers.languages.map((l) => ({ value: l.id, label: languageLabel(l) }))}
          onChange={(id) => {
            const next = findLanguage(drivers, id);
            if (!next) return;
            const changed = withLanguage(form, next);
            const usable = transportsFor(drivers, next);
            const keep = usable.some((t) => t.id === form.transportKind) || !usable[0];
            onChange(keep ? changed : withTransport(changed, usable[0]));
          }}
        />
        {capabilities?.experimental && (
          <p className="text-xs text-muted-foreground">
            이 언어는 실제 프린터로 시험하지 않았습니다. 처음에는 한 장만 인쇄해 확인해 주세요.
          </p>
        )}
        {!language && form.language && (
          <p className="text-xs text-destructive">
            이 버전이 모르는 언어입니다 ({form.language}). 앱을 업데이트하거나 다시 골라 주세요.
          </p>
        )}
      </div>

      <div className="grid gap-1.5">
        <Choice
          id="printer-transport"
          label="연결 방식"
          value={transport ? form.transportKind : ""}
          items={transportsFor(drivers, language).map((t) => ({ value: t.id, label: t.name }))}
          onChange={(id) => {
            const next = findTransport(drivers, id);
            if (next) onChange(withTransport(form, next));
          }}
        />
        {transport?.note && <p className="text-xs text-muted-foreground">{transport.note}</p>}
        {!transport && form.transportKind && (
          <p className="text-xs text-destructive">
            이 버전이 모르는 연결입니다 ({form.transportKind}). 앱을 업데이트하거나 다시 골라 주세요.
          </p>
        )}
      </div>

      {transport?.fields.map((field) => (
        <FieldInput
          key={`${transport.id}-${field.key}`}
          idPrefix="printer-transport"
          field={field}
          value={form.transport[field.key] ?? ""}
          onChange={(value) =>
            onChange({ ...form, transport: { ...form.transport, [field.key]: value } })
          }
        />
      ))}

      <div className="grid gap-1.5">
        <Label htmlFor="printer-name">이름 (선택)</Label>
        <Input
          id="printer-name"
          value={form.name}
          placeholder={autoName(drivers, form)}
          onChange={(e) => onChange({ ...form, name: e.target.value })}
        />
      </div>

      <Choice
        id="printer-dpi"
        label="해상도"
        value={String(form.dpi)}
        items={dpiItems}
        onChange={(dpi) => onChange({ ...form, dpi: Number(dpi) })}
      />

      {hasMedia && (
        <fieldset className="grid gap-3 border-t border-border pt-3">
          <legend className="sr-only">용지 설정</legend>
          <p className="text-xs text-muted-foreground">
            아래 칸을 비워 두면 프린터에 설정된 값을 그대로 씁니다.
          </p>
          {capabilities.mediaKinds.length > 0 && (
            <Choice
              id="printer-media"
              label="용지 종류"
              value={form.media.kind}
              items={capabilities.mediaKinds.map((k) => ({ value: k, label: MEDIA_LABELS[k] ?? k }))}
              emptyLabel="프린터 설정 그대로"
              onChange={(kind) => setMedia({ kind: kind as MediaKind | "" })}
            />
          )}
          {needsGap(capabilities, form.media.kind) && (
            <div className="grid gap-1.5">
              <Label htmlFor="printer-gap">
                {form.media.kind === "mark" ? "검은 표시 길이 (mm)" : "라벨 사이 간격 (mm)"}
              </Label>
              <Input
                id="printer-gap"
                inputMode="decimal"
                value={form.media.gapMm}
                onChange={(e) => setMedia({ gapMm: e.target.value })}
              />
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            {capabilities.density && (
              <div className="grid gap-1.5">
                <Label htmlFor="printer-density">
                  농도 ({capabilities.density.min}~{capabilities.density.max})
                </Label>
                <Input
                  id="printer-density"
                  inputMode="numeric"
                  value={form.media.density}
                  onChange={(e) => setMedia({ density: e.target.value })}
                />
              </div>
            )}
            {capabilities.speed && (
              <div className="grid gap-1.5">
                <Label htmlFor="printer-speed">
                  속도 ({capabilities.speed.min}~{capabilities.speed.max}인치/초)
                </Label>
                <Input
                  id="printer-speed"
                  inputMode="numeric"
                  value={form.media.speed}
                  onChange={(e) => setMedia({ speed: e.target.value })}
                />
              </div>
            )}
          </div>
        </fieldset>
      )}

      {language?.options.map((field) => (
        <FieldInput
          key={`${language.id}-${field.key}`}
          idPrefix="printer-option"
          field={field}
          value={form.options[field.key] ?? ""}
          onChange={(value) => onChange({ ...form, options: { ...form.options, [field.key]: value } })}
        />
      ))}

      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            취소
          </Button>
        )}
        <Button type="submit" disabled={busy}>
          저장
        </Button>
      </div>
    </form>
  );
}
