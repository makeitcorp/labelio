import type { PrinterProfile, PrinterStatus } from "@/ipc/commands";
import type { LabelSize } from "@/model/types";
import { dotsToMm, mmToDots } from "@/model/units";

/** 프린터로 나가는 그림의 폭. 90도·270도로 돌려 보내면 가로세로가 바뀐다 */
function printWidthDots(label: LabelSize): number {
  const turned = label.printRotation === 90 || label.printRotation === 270;
  return turned ? label.heightDots : label.widthDots;
}

function printLengthDots(label: LabelSize): number {
  const turned = label.printRotation === 90 || label.printRotation === 270;
  return turned ? label.widthDots : label.heightDots;
}

/** 인쇄 전에 알려 줄 문제. 막지는 않는다 */
export function printWarnings(
  label: LabelSize,
  printer: PrinterProfile,
  status: PrinterStatus | null,
): string[] {
  const warnings: string[] = [];
  if (status && !status.ready) {
    warnings.push(status.message || "프린터가 인쇄할 준비가 되지 않았습니다");
  }
  const width = printWidthDots(label);
  if (status?.labelWidthDots != null && status.labelWidthDots !== width) {
    const mm = (dots: number) => `${dotsToMm(dots, label.dpi)}mm`;
    warnings.push(
      `라벨 폭이 프린터 설정과 다릅니다: ${label.printRotation ? `${label.printRotation}° 돌린 양식` : "양식"} ${mm(width)}(${width}도트), 프린터 ${mm(status.labelWidthDots)}(${status.labelWidthDots}도트)`,
    );
  }
  const length = printLengthDots(label);
  // 길이는 롤을 읽어 알려 주는 프린터만 본다. 다른 언어의 값은 명령이 덮어쓰는 설정값이다
  if (
    printer.language === "niimbot" &&
    status?.labelWidthDots === width &&
    status.labelLengthDots != null &&
    status.labelLengthDots !== length
  ) {
    const mm = (dots: number) => `${dotsToMm(dots, label.dpi)}mm`;
    warnings.push(`라벨 길이가 끼워진 용지와 다릅니다: 양식 ${mm(length)}, 용지 ${mm(status.labelLengthDots)}`);
  }
  // 200과 203은 같은 밀도로 다루므로 값이 아니라 도트 수로 비교한다
  if (mmToDots(100, label.dpi) !== mmToDots(100, printer.dpi)) {
    warnings.push(
      `양식은 ${label.dpi}dpi, 프린터는 ${printer.dpi}dpi라 실제 크기가 달라집니다`,
    );
  }
  return warnings;
}

/** 센서로 잰 길이는 규격과 조금 다르다(40mm 라벨이 40.3mm로 온다). 이만큼은 같은 용지로 본다 */
const ROLL_TOLERANCE_MM = 0.5;

/** 끼워진 용지에 맞춘 라벨 크기. 용지를 모르거나 이미 맞으면 null */
export function rollFit(label: LabelSize, status: PrinterStatus | null): LabelSize | null {
  const width = status?.labelWidthDots;
  const length = status?.labelLengthDots;
  if (width == null || length == null) return null;
  const tolerance = mmToDots(ROLL_TOLERANCE_MM, label.dpi);
  const same = (a: number, b: number) => Math.abs(a - b) <= tolerance;
  if (same(printWidthDots(label), width) && same(printLengthDots(label), length)) return null;
  return { widthDots: width, heightDots: length, dpi: label.dpi };
}

/**
 * 이 값이 바뀌면 용지를 바꿔 끼운 것으로 본다. 모르면 null.
 * 폭은 롤을 읽는 님봇만 믿는다. 다른 프린터의 폭은 마지막에 인쇄한 라벨이 남긴 설정값이라,
 * 다른 양식을 인쇄했을 뿐인데 용지가 바뀐 것으로 보인다
 */
export function rollKey(language: string | undefined, status: PrinterStatus | null): string | null {
  if (status?.labelWidthDots == null || status.labelLengthDots == null) return null;
  return language === "niimbot"
    ? `${status.labelWidthDots}x${status.labelLengthDots}`
    : String(status.labelLengthDots);
}

/** 끼워진 용지가 지금 라벨과 다를 때 window에 알리는 이벤트. detail은 맞춘 LabelSize, 지금 라벨과 맞으면 null */
export const ROLL_CHANGED = "labelio:roll-changed";
