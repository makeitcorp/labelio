import { ArrowLeftRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { LABEL_PRESETS } from "@/model/defaults";
import { dotsToMm, mmToDots } from "@/model/units";
import type { LabelDoc, Rotation } from "@/model/types";
import { useDocStore } from "@/store/doc-store";
import { Field, NumberField } from "./fields";
import { DPI_OPTIONS, LABEL_MM, changeDpi, resizeLabel, setPrintRotation, swapLabel } from "./label-size";

const CUSTOM = "custom";
const ROTATIONS: Rotation[] = [0, 90, 180, 270];

function apply(change: (doc: LabelDoc) => LabelDoc) {
  const { doc, commit } = useDocStore.getState();
  commit(change(doc));
}

/** 라벨 크기 입력. 상단 막대 팝오버와 속성 패널이 같이 쓴다 */
export function LabelSizeForm() {
  const label = useDocStore((s) => s.doc.label);
  const { widthDots, heightDots, dpi } = label;
  const widthMm = dotsToMm(widthDots, dpi);
  const heightMm = dotsToMm(heightDots, dpi);
  const rotation = label.printRotation ?? 0;

  const preset = LABEL_PRESETS.find(
    (p) => mmToDots(p.widthMm, dpi) === widthDots && mmToDots(p.heightMm, dpi) === heightDots,
  );
  const presetItems = [
    ...LABEL_PRESETS.map((p) => ({ value: p.name, label: p.name })),
    ...(preset ? [] : [{ value: CUSTOM, label: "직접 입력" }]),
  ];
  // 불러온 파일의 해상도가 목록에 없어도 그대로 보여 준다
  const dpiItems = [...new Set([...DPI_OPTIONS, dpi])]
    .sort((a, b) => a - b)
    .map((n) => ({ value: String(n), label: `${n} dpi` }));

  return (
    <div className="grid grid-cols-2 gap-2">
      <Field label="규격" className="col-span-2">
        <Select
          items={presetItems}
          value={preset?.name ?? CUSTOM}
          onValueChange={(name) => {
            const next = LABEL_PRESETS.find((p) => p.name === name);
            if (next && next !== preset) apply((d) => resizeLabel(d, next.widthMm, next.heightMm));
          }}
        >
          <SelectTrigger size="sm" className="w-full" aria-label="라벨 규격">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {presetItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <NumberField
        label="가로"
        hint={`${widthDots}도트`}
        unit="mm"
        value={widthMm}
        {...LABEL_MM}
        onCommit={(mm) => apply((d) => resizeLabel(d, mm, dotsToMm(d.label.heightDots, d.label.dpi)))}
      />
      <NumberField
        label="세로"
        hint={`${heightDots}도트`}
        unit="mm"
        value={heightMm}
        {...LABEL_MM}
        onCommit={(mm) => apply((d) => resizeLabel(d, dotsToMm(d.label.widthDots, d.label.dpi), mm))}
      />
      <Button
        variant="outline"
        size="sm"
        className="col-span-2"
        disabled={widthDots === heightDots}
        onClick={() => apply(swapLabel)}
      >
        <ArrowLeftRight />
        가로세로 바꾸기
      </Button>
      <Field
        label="인쇄 방향"
        hint={
          rotation === 90 || rotation === 270
            ? `프린터에는 ${heightMm} x ${widthMm} mm`
            : undefined
        }
        className="col-span-2"
      >
        <ToggleGroup
          aria-label="인쇄 방향"
          variant="outline"
          size="sm"
          spacing={0}
          className="w-full"
          value={[String(rotation)]}
          onValueChange={(next) => {
            if (next[0]) apply((d) => setPrintRotation(d, Number(next[0]) as Rotation));
          }}
        >
          {ROTATIONS.map((r) => (
            <ToggleGroupItem key={r} value={String(r)} className="flex-1">
              {r}°
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <p className="text-xs text-muted-foreground">
          편집 화면은 그대로 두고 프린터로 보낼 때만 돌립니다. 세로로 나오는 롤에 가로 라벨을 찍을
          때 씁니다.
        </p>
      </Field>
      <Field label="해상도" className="col-span-2">
        <Select
          items={dpiItems}
          value={String(dpi)}
          onValueChange={(next) => {
            if (next && Number(next) !== dpi) apply((d) => changeDpi(d, Number(next)));
          }}
        >
          <SelectTrigger size="sm" className="w-full" aria-label="해상도">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {dpiItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <p className="col-span-2 text-xs text-muted-foreground">
        해상도를 바꾸면 인쇄 크기가 그대로이도록 요소도 함께 맞춥니다.
      </p>
    </div>
  );
}
