// 요소 종류별 속성
import * as React from "react";
import { AlignCenter, AlignLeft, AlignRight, Link2, Link2Off } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { elementBounds } from "@/editor";
import { qrMatrix } from "@/editor/qr";
import { errorMessage } from "@/lib/error-message";
import { dotsToMm, mmToDots } from "@/model/units";
import type {
  ImageElement,
  LabelElement,
  LineElement,
  QrElement,
  RectElement,
  TextElement,
} from "@/model/types";
import { fillTemplate } from "@/model/vars";
import { useDocStore } from "@/store/doc-store";
import { visibleBounds } from "./bounds";
import { patchElement } from "./element-info";
import { Field, LiveTextArea, MmField, NumberField } from "./fields";
import { FontPicker } from "./font-picker";
import { loadImageFile } from "./load-image";

interface FieldsProps<T extends LabelElement> {
  el: T;
  dpi: number;
}

const VAR_HELP = "{{이름}}처럼 쓰면 인쇄할 때 값을 바꿔 넣을 수 있습니다.";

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
  const weight = String(el.fontWeight);
  const weights = WEIGHTS.some((w) => w.value === weight)
    ? WEIGHTS
    : [...WEIGHTS, { value: weight, label: weight }];

  return (
    <div className="grid grid-cols-2 gap-2">
      <Field label="내용" className="col-span-2">
        <LiveTextArea
          label="내용"
          elementId={el.id}
          value={el.text}
          toPatch={(text) => ({ text })}
        />
        <p className="text-xs text-muted-foreground">{VAR_HELP}</p>
      </Field>
      <Field label="글꼴" className="col-span-2">
        <FontPicker value={el.fontFamily} onChange={(fontFamily) => set({ fontFamily })} />
      </Field>
      <NumberField
        label="크기"
        unit="mm"
        step={0.5}
        value={dotsToMm(el.fontSize, dpi)}
        onCommit={(mm) => set({ fontSize: Math.max(1, mmToDots(mm, dpi)) })}
      />
      <NumberField
        label="크기 (도트)"
        integer
        min={1}
        value={el.fontSize}
        onCommit={(fontSize) => set({ fontSize })}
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
          set({
            // 켤 때 보이던 크기에서 시작해야 글자가 갑자기 줄바꿈되지 않는다
            width: on ? Math.max(1, elementBounds({ ...el, rotation: 0 }).width) : undefined,
          })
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
  const drawable = qrMatrix({ ecc: el.ecc, content: fillTemplate(el.content, previewVars ?? {}) });

  return (
    <div className="grid grid-cols-2 gap-2">
      <Field label="내용" className="col-span-2">
        <LiveTextArea
          label="내용"
          elementId={el.id}
          value={el.content}
          toPatch={(content) => ({ content })}
        />
        {!drawable && (
          <p className="text-xs text-destructive">
            {el.content
              ? "내용이 너무 길어 QR을 만들 수 없습니다. 줄이거나 오류 복원 수준을 낮추세요."
              : "내용이 비어 있어 QR이 인쇄되지 않습니다."}
          </p>
        )}
        <p className="text-xs text-muted-foreground">{VAR_HELP}</p>
      </Field>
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
