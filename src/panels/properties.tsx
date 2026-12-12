import * as React from "react";
import { Copy, LockOpen, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { LabelDoc, LabelElement, Rotation } from "@/model/types";
import { useDocStore } from "@/store/doc-store";
import { ArrangeButtons } from "./arrange-buttons";
import { BarcodeFields, ImageFields, LineFields, QrFields, RectFields, TextFields } from "./element-fields";
import { ELEMENT_INFO, patchElement } from "./element-info";
import { Field, MmField } from "./fields";
import { IconButton } from "./icon-button";
import { IssueNotice } from "./issue-notice";
import { LabelSizeForm } from "./label-size-form";

const ROTATIONS: Rotation[] = [0, 90, 180, 270];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{title}</h3>
      {children}
    </section>
  );
}

function ThresholdSlider() {
  const threshold = useDocStore((s) => s.doc.mono.threshold);
  const before = React.useRef<LabelDoc | null>(null);
  return (
    <Field label="검정으로 볼 밝기 (임계값)" hint={threshold}>
      <Slider
        className="py-2"
        aria-label="임계값"
        min={1}
        max={255}
        value={[threshold]}
        // 끄는 동안 미리보기는 따라오되 실행 취소는 한 번에 되돌아가게
        onValueChange={(v) => {
          const { doc, setTransient } = useDocStore.getState();
          before.current ??= doc;
          setTransient({ ...doc, mono: { ...doc.mono, threshold: (v as readonly number[])[0] } });
        }}
        onValueCommitted={() => {
          if (before.current) useDocStore.getState().commitTransient(before.current);
          before.current = null;
        }}
      />
      <p className="text-xs text-muted-foreground">값이 클수록 더 많은 부분이 검게 찍힙니다.</p>
    </Field>
  );
}

function LabelSettings() {
  const mono = useDocStore((s) => s.doc.mono);
  return (
    <div className="flex flex-col gap-4">
      <Section title="라벨 크기">
        <LabelSizeForm />
      </Section>
      <Separator />
      <Section title="흑백 변환">
        <ThresholdSlider />
        <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          디더링 (사진용, 글자와 QR 위주면 끄기)
          <Switch
            size="sm"
            aria-label="디더링"
            checked={mono.dither}
            onCheckedChange={(dither) => {
              const { doc, setMono } = useDocStore.getState();
              setMono({ ...doc.mono, dither });
            }}
          />
        </label>
      </Section>
    </div>
  );
}

function TypeFields({ el, dpi }: { el: LabelElement; dpi: number }) {
  switch (el.type) {
    case "text":
      return <TextFields el={el} dpi={dpi} />;
    case "qr":
      return <QrFields el={el} dpi={dpi} />;
    case "barcode":
      return <BarcodeFields el={el} dpi={dpi} />;
    case "line":
      return <LineFields el={el} dpi={dpi} />;
    case "rect":
      return <RectFields el={el} dpi={dpi} />;
    case "image":
      return <ImageFields el={el} dpi={dpi} />;
  }
}

function ElementActions({ ids }: { ids: string[] }) {
  const duplicate = useDocStore((s) => s.duplicateElements);
  const remove = useDocStore((s) => s.removeElements);
  return (
    <div className="flex">
      <IconButton icon={Copy} label="복제" onClick={() => duplicate(ids)} />
      <IconButton icon={Trash2} label="삭제" onClick={() => remove(ids)} />
    </div>
  );
}

function ElementProperties({ el }: { el: LabelElement }) {
  const dpi = useDocStore((s) => s.doc.label.dpi);

  if (el.locked) {
    return (
      <div className="flex flex-col items-start gap-2">
        <h3 className="text-sm font-medium">{ELEMENT_INFO[el.type].label}</h3>
        <IssueNotice elements={[el]} />
        <p className="text-xs text-muted-foreground">잠긴 요소입니다. 고치려면 잠금을 푸세요.</p>
        <Button variant="outline" size="sm" onClick={() => patchElement(el.id, { locked: false })}>
          <LockOpen />
          잠금 풀기
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">{ELEMENT_INFO[el.type].label}</h3>
        <ElementActions ids={[el.id]} />
      </div>
      <IssueNotice elements={[el]} />
      <TypeFields el={el} dpi={dpi} />
      <Separator />
      <div className="grid grid-cols-2 gap-2">
        <MmField label="위치 X" dots={el.x} dpi={dpi} onCommit={(x) => patchElement(el.id, { x })} />
        <MmField label="위치 Y" dots={el.y} dpi={dpi} onCommit={(y) => patchElement(el.id, { y })} />
        <Field label="회전" className="col-span-2">
          <ToggleGroup
            variant="outline"
            size="sm"
            spacing={0}
            className="w-full"
            value={[String(el.rotation)]}
            onValueChange={(next) => {
              if (next[0]) patchElement(el.id, { rotation: Number(next[0]) as Rotation });
            }}
          >
            {ROTATIONS.map((r) => (
              <ToggleGroupItem key={r} value={String(r)} className="flex-1">
                {r}°
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <p className="text-xs text-muted-foreground pointer-coarse:hidden">
            R 키로 시계 방향, Shift+R로 반대 방향 90도씩 돌립니다.
          </p>
        </Field>
      </div>
      <ArrangeButtons ids={[el.id]} />
    </div>
  );
}

export function Properties() {
  const elements = useDocStore((s) => s.doc.elements);
  const selectedIds = useDocStore((s) => s.selectedIds);
  const selected = elements.filter((el) => selectedIds.includes(el.id));

  if (selected.length === 0) return <LabelSettings />;
  // key: 다른 요소를 고르면 입력 중이던 값이 옮겨 가지 않게 칸을 새로 만든다
  if (selected.length === 1) return <ElementProperties key={selected[0].id} el={selected[0]} />;

  const ids = selected.map((el) => el.id);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">{ids.length}개 선택</h3>
        <ElementActions ids={selected.filter((el) => !el.locked).map((el) => el.id)} />
      </div>
      <IssueNotice elements={selected} />
      <ArrangeButtons ids={ids} />
    </div>
  );
}
