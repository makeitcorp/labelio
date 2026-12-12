// 요소 종류별 속성
import * as React from "react";
import { AlignCenter, AlignLeft, AlignRight, Link2, Link2Off } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { checkDoc } from "@/editor";
import { errorMessage } from "@/lib/error-message";
import { dotsToMm, mmToDots } from "@/model/units";
import type {
  BarcodeElement,
  BarcodeFormat,
  ImageElement,
  LabelElement,
  LineElement,
  QrElement,
  RectElement,
  TextElement,
} from "@/model/types";
import { applyVars, fillTemplate } from "@/model/vars";
import { useDocStore } from "@/store/doc-store";
import { visibleBounds } from "./bounds";
import { patchElement } from "./element-info";
import { Field, MmField, NumberField } from "./fields";
import { FontPicker } from "./font-picker";
import { loadImageFile } from "./load-image";
import { clamp } from "./number";
import { TemplateField } from "./template-field";
import { turnOnFit } from "./text-fit";

interface FieldsProps<T extends LabelElement> {
  el: T;
  dpi: number;
}

const WEIGHTS = [
  { value: "100", label: "아주 가늘게 (100)" },
  { value: "300", label: "가늘게 (300)" },
  { value: "400", label: "보통 (400)" },
  { value: "500", label: "중간 (500)" },
  { value: "600", label: "조금 굵게 (600)" },
  { value: "700", label: "굵게 (700)" },
  { value: "900", label: "아주 굵게 (900)" },
];

const ECC_ITEMS = [
  { value: "L", label: "L - 낮음 (7%)" },
  { value: "M", label: "M - 보통 (15%)" },
  { value: "Q", label: "Q - 높음 (25%)" },
  { value: "H", label: "H - 가장 높음 (30%)" },
];

const FORMAT_ITEMS: { value: BarcodeFormat; label: string }[] = [
  { value: "CODE128", label: "Code 128" },
  { value: "EAN13", label: "EAN-13" },
  { value: "EAN8", label: "EAN-8" },
  { value: "UPC", label: "UPC-A" },
  { value: "CODE39", label: "Code 39" },
  { value: "ITF", label: "ITF (2 of 5)" },
];

const FORMAT_HELP: Record<BarcodeFormat, string> = {
  CODE128: "영문, 숫자, 기호. 길이 제한이 없어 보통은 이것을 씁니다.",
  EAN13: "숫자 12자리(마지막 검사 숫자는 자동) 또는 검사 숫자까지 13자리.",
  EAN8: "숫자 7자리(마지막 검사 숫자는 자동) 또는 검사 숫자까지 8자리.",
  UPC: "숫자 11자리(마지막 검사 숫자는 자동) 또는 검사 숫자까지 12자리.",
  CODE39: "영문 대문자, 숫자, 빈칸과 - . $ / + %. 소문자는 대문자로 바뀝니다.",
  ITF: "숫자만, 짝수 자리.",
};

function SwitchRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="col-span-2 flex h-7 items-center justify-between text-xs text-muted-foreground">
      {label}
      <Switch size="sm" aria-label={label} checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

function SimpleSelect({
  label,
  items,
  value,
  onChange,
}: {
  label: string;
  items: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Select
      items={items}
      value={value}
      onValueChange={(next) => {
        if (next && next !== value) onChange(next);
      }}
    >
      <SelectTrigger size="sm" className="w-full" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function TextFields({ el, dpi }: FieldsProps<TextElement>) {
  const set = (patch: Partial<TextElement>) => patchElement(el.id, patch);
  const { fit } = el;
  // 최소 크기가 글자 크기보다 크면 줄일 여지가 없어지므로 같이 내린다
  const setFontSize = (fontSize: number) =>
    set({
      fontSize,
      ...(fit && fit.minFontSize > fontSize ? { fit: { ...fit, minFontSize: fontSize } } : {}),
    });
  const setMinFontSize = (dots: number) => {
    if (fit) set({ fit: { ...fit, minFontSize: clamp(dots, 1, el.fontSize) } });
  };
  /** 회전과 자동 줄임을 빼고 잰, 지금 보이는 내용의 크기 */
  const naturalSize = () => visibleBounds({ ...el, rotation: 0, fit: undefined });
  const weight = String(el.fontWeight);
  const weights = WEIGHTS.some((w) => w.value === weight)
    ? WEIGHTS
    : [...WEIGHTS, { value: weight, label: weight }];

  return (
    <div className="grid grid-cols-2 gap-2">
      <TemplateField elementId={el.id} value={el.text} toPatch={(text) => ({ text })} />
      <Field label="글꼴" className="col-span-2">
        <FontPicker value={el.fontFamily} onChange={(fontFamily) => set({ fontFamily })} />
      </Field>
      <NumberField
        label={fit ? "최대 크기" : "크기"}
        unit="mm"
        step={0.5}
        value={dotsToMm(el.fontSize, dpi)}
        onCommit={(mm) => setFontSize(Math.max(1, mmToDots(mm, dpi)))}
      />
      <NumberField
        label={fit ? "최대 크기 (도트)" : "크기 (도트)"}
        integer
        min={1}
        value={el.fontSize}
        onCommit={setFontSize}
      />
      <Field label="굵기" className="col-span-2">
        <SimpleSelect
          label="굵기"
          items={weights}
          value={weight}
          onChange={(v) => set({ fontWeight: Number(v) })}
        />
      </Field>
      <Field label="정렬">
        <ToggleGroup
          variant="outline"
          size="sm"
          spacing={0}
          value={[el.align]}
          onValueChange={(next) => {
            const align = next[0] as TextElement["align"] | undefined;
            if (align) set({ align });
          }}
        >
          <ToggleGroupItem value="left" aria-label="왼쪽 정렬">
            <AlignLeft />
          </ToggleGroupItem>
          <ToggleGroupItem value="center" aria-label="가운데 정렬">
            <AlignCenter />
          </ToggleGroupItem>
          <ToggleGroupItem value="right" aria-label="오른쪽 정렬">
            <AlignRight />
          </ToggleGroupItem>
        </ToggleGroup>
      </Field>
      <Field label="모양">
        <Toggle
          variant="outline"
          size="sm"
          className="w-full italic"
          pressed={el.italic}
          onPressedChange={(italic) => set({ italic })}
        >
          기울임
        </Toggle>
      </Field>
      <SwitchRow
        label="폭 고정 (넘치면 줄바꿈)"
        checked={el.width !== undefined}
        onChange={(on) =>
          set(
            on
              ? // 켤 때 보이던 크기에서 시작해야 글자가 갑자기 줄바꿈되지 않는다
                { width: Math.max(1, naturalSize().width) }
              : // 자동 줄임은 폭이 있어야 동작한다
                { width: undefined, fit: undefined },
          )
        }
      />
      {el.width !== undefined && (
        <MmField
          label="폭"
          dots={el.width}
          dpi={dpi}
          minDots={1}
          className="col-span-2"
          onCommit={(width) => set({ width })}
        />
      )}
      <SwitchRow
        label="자동 줄임 (안 들어가면 글자를 작게)"
        checked={fit !== undefined}
        onChange={(on) =>
          set(
            on
              ? turnOnFit(el, naturalSize(), useDocStore.getState().doc.label)
              : { fit: undefined },
          )
        }
      />
      {fit && (
        <>
          <NumberField
            label="최소 크기"
            unit="mm"
            step={0.5}
            value={dotsToMm(fit.minFontSize, dpi)}
            onCommit={(mm) => setMinFontSize(mmToDots(mm, dpi))}
          />
          <NumberField
            label="최소 크기 (도트)"
            integer
            min={1}
            max={el.fontSize}
            value={fit.minFontSize}
            onCommit={setMinFontSize}
          />
          <NumberField
            label="최대 줄 수"
            unit="줄"
            integer
            min={1}
            max={50}
            value={fit.maxLines}
            className="col-span-2"
            onCommit={(maxLines) => set({ fit: { ...fit, maxLines } })}
          />
        </>
      )}
      <NumberField
        label="줄 간격"
        unit="배"
        step={0.1}
        min={0.5}
        max={5}
        value={el.lineHeight}
        onCommit={(lineHeight) => set({ lineHeight })}
      />
      <NumberField
        label="자간"
        unit="도트"
        integer
        min={-100}
        max={500}
        value={el.letterSpacing}
        onCommit={(letterSpacing) => set({ letterSpacing })}
      />
      <SwitchRow
        label="반전 (검은 바탕에 흰 글자)"
        checked={el.invert}
        onChange={(invert) => set({ invert })}
      />
    </div>
  );
}

export function QrFields({ el, dpi }: FieldsProps<QrElement>) {
  // 미리보기 값이 바뀌면 QR 칸 수도 달라진다
  const previewVars = useDocStore((s) => s.previewVars);
  const set = (patch: Partial<QrElement>) => patchElement(el.id, patch);
  const { width } = visibleBounds(el);
  const qrContent = fillTemplate(el.content, previewVars ?? {});

  return (
    <div className="grid grid-cols-2 gap-2">
      <TemplateField elementId={el.id} value={el.content} toPatch={(content) => ({ content })} />
      {!qrContent && (
        <p className="col-span-2 text-xs text-destructive">
          내용이 비어 있어 QR이 인쇄되지 않습니다.
        </p>
      )}
      <NumberField
        label="칸 크기"
        hint={`${dotsToMm(el.moduleSize, dpi)}mm`}
        unit="도트"
        integer
        min={1}
        max={100}
        value={el.moduleSize}
        onCommit={(moduleSize) => set({ moduleSize })}
      />
      <Field label="전체 크기">
        <output className="flex h-7 items-center text-sm tabular-nums">
          {dotsToMm(width, dpi)}mm
          <span className="ml-1 text-xs text-muted-foreground">({width}도트)</span>
        </output>
      </Field>
      <Field label="오류 복원 수준" className="col-span-2">
        <SimpleSelect
          label="오류 복원 수준"
          items={ECC_ITEMS}
          value={el.ecc}
          onChange={(ecc) => set({ ecc: ecc as QrElement["ecc"] })}
        />
      </Field>
      <p className="col-span-2 text-xs text-muted-foreground">
        잘 읽히려면 QR 둘레를 4칸({dotsToMm(el.moduleSize * 4, dpi)}mm) 이상 비워 두세요.
      </p>
    </div>
  );
}

export function BarcodeFields({ el, dpi }: FieldsProps<BarcodeElement>) {
  const doc = useDocStore((s) => s.doc);
  const previewVars = useDocStore((s) => s.previewVars);
  const set = (patch: Partial<BarcodeElement>) => patchElement(el.id, patch);
  const { width } = visibleBounds({ ...el, rotation: 0 });
  // 형식에 안 맞는 값은 자리표시 크기라 폭을 보여 주면 실제 폭으로 오해한다
  const invalid = checkDoc(applyVars({ ...doc, elements: [el] }, previewVars ?? {})).some(
    (issue) => (issue.kind as string) === "barcode-invalid",
  );

  return (
    <div className="grid grid-cols-2 gap-2">
      <TemplateField
        label="값"
        elementId={el.id}
        value={el.value}
        // Code 128은 줄바꿈도 막대로 바꾸므로 실수로 친 Enter가 값에 섞이지 않게 한다
        toPatch={(value) => ({ value: value.replace(/[\r\n]+/g, "") })}
      />
      <Field label="형식" className="col-span-2">
        <SimpleSelect
          label="형식"
          items={FORMAT_ITEMS}
          value={el.format}
          onChange={(format) => set({ format: format as BarcodeFormat })}
        />
        <p className="text-xs text-muted-foreground">{FORMAT_HELP[el.format]}</p>
      </Field>
      <NumberField
        label="막대 폭"
        hint={`${dotsToMm(el.moduleWidth, dpi)}mm`}
        unit="도트"
        integer
        min={1}
        max={50}
        value={el.moduleWidth}
        onCommit={(moduleWidth) => set({ moduleWidth })}
      />
      <Field label="전체 폭">
        <output className="flex h-7 items-center text-sm tabular-nums">
          {invalid ? (
            "-"
          ) : (
            <>
              {dotsToMm(width, dpi)}mm
              <span className="ml-1 text-xs text-muted-foreground">({width}도트)</span>
            </>
          )}
        </output>
      </Field>
      <MmField
        label="막대 높이"
        dots={el.height}
        dpi={dpi}
        minDots={1}
        className="col-span-2"
        onCommit={(height) => set({ height })}
      />
      <SwitchRow
        label="막대 아래에 값 표시"
        checked={el.showText}
        onChange={(showText) => set({ showText })}
      />
      {el.showText && (
        <MmField
          label="글자 크기"
          dots={el.textSize}
          dpi={dpi}
          minDots={1}
          className="col-span-2"
          onCommit={(textSize) => set({ textSize })}
        />
      )}
      <p className="col-span-2 text-xs text-muted-foreground">
        잘 읽히려면 좌우를 {dotsToMm(el.moduleWidth * 10, dpi)}mm 이상 비워 두세요.
      </p>
    </div>
  );
}

export function LineFields({ el, dpi }: FieldsProps<LineElement>) {
  const set = (patch: Partial<LineElement>) => patchElement(el.id, patch);
  const length = Math.max(1, Math.round(Math.hypot(el.dx, el.dy)));
  return (
    <div className="grid grid-cols-2 gap-2">
      <MmField label="끝점 가로" dots={el.dx} dpi={dpi} onCommit={(dx) => set({ dx })} />
      <MmField label="끝점 세로" dots={el.dy} dpi={dpi} onCommit={(dy) => set({ dy })} />
      <NumberField
        label="굵기"
        hint={`${dotsToMm(el.thickness, dpi)}mm`}
        unit="도트"
        integer
        min={1}
        max={200}
        value={el.thickness}
        onCommit={(thickness) => set({ thickness })}
      />
      <Field label="방향">
        <div className="flex gap-1">
          <Button
            variant="outline"
            size="sm"
            className="flex-1"
            onClick={() => set({ dx: length, dy: 0, rotation: 0 })}
          >
            가로
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="flex-1"
            onClick={() => set({ dx: 0, dy: length, rotation: 0 })}
          >
            세로
          </Button>
        </div>
      </Field>
    </div>
  );
}

export function RectFields({ el, dpi }: FieldsProps<RectElement>) {
  const set = (patch: Partial<RectElement>) => patchElement(el.id, patch);
  return (
    <div className="grid grid-cols-2 gap-2">
      <MmField label="폭" dots={el.width} dpi={dpi} minDots={1} onCommit={(width) => set({ width })} />
      <MmField
        label="높이"
        dots={el.height}
        dpi={dpi}
        minDots={1}
        onCommit={(height) => set({ height })}
      />
      <NumberField
        label="테두리"
        hint={el.strokeWidth === 0 ? "없음" : `${dotsToMm(el.strokeWidth, dpi)}mm`}
        unit="도트"
        integer
        min={0}
        max={200}
        value={el.strokeWidth}
        onCommit={(strokeWidth) => set({ strokeWidth })}
      />
      <MmField
        label="모서리 둥글기"
        dots={el.cornerRadius}
        dpi={dpi}
        minDots={0}
        onCommit={(cornerRadius) => set({ cornerRadius })}
      />
      <SwitchRow label="검게 채우기" checked={el.filled} onChange={(filled) => set({ filled })} />
      {!el.filled && el.strokeWidth === 0 && (
        <p className="col-span-2 text-xs text-destructive">
          테두리도 채움도 없어서 인쇄되지 않습니다.
        </p>
      )}
    </div>
  );
}

export function ImageFields({ el, dpi }: FieldsProps<ImageElement>) {
  const [keepRatio, setKeepRatio] = React.useState(true);
  const fileInput = React.useRef<HTMLInputElement>(null);
  const set = (patch: Partial<ImageElement>) => patchElement(el.id, patch);
  const ratio = el.width / el.height;
  const scaled = (n: number) => Math.max(1, Math.round(n));

  const replace = async (file: File) => {
    try {
      const { widthDots, heightDots } = useDocStore.getState().doc.label;
      const image = await loadImageFile(file, widthDots, heightDots);
      // 자리 폭은 그대로 두고 새 그림 비율에 높이만 맞춘다
      set({ src: image.src, height: scaled((el.width * image.height) / image.width) });
    } catch (e) {
      toast.error(errorMessage(e, "그림을 바꾸지 못했습니다"));
    }
  };

  return (
    <div className="grid grid-cols-2 gap-2">
      <MmField
        label="폭"
        dots={el.width}
        dpi={dpi}
        minDots={1}
        onCommit={(width) => set(keepRatio ? { width, height: scaled(width / ratio) } : { width })}
      />
      <MmField
        label="높이"
        dots={el.height}
        dpi={dpi}
        minDots={1}
        onCommit={(height) => set(keepRatio ? { height, width: scaled(height * ratio) } : { height })}
      />
      <Toggle variant="outline" size="sm" pressed={keepRatio} onPressedChange={setKeepRatio}>
        {keepRatio ? <Link2 /> : <Link2Off />}
        비율 유지
      </Toggle>
      <Button variant="outline" size="sm" onClick={() => fileInput.current?.click()}>
        그림 바꾸기
      </Button>
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (file) void replace(file);
        }}
      />
      <p className="col-span-2 text-xs text-muted-foreground">
        사진은 라벨 설정에서 디더링을 켜면 더 잘 나옵니다.
      </p>
    </div>
  );
}
