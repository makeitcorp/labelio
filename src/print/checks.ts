import { parseIntIn } from "@/data/int";
import type { PrinterProfile, PrinterStatus } from "@/ipc/commands";
import type { LabelSize } from "@/model/types";
import { dotsToMm, mmToDots } from "@/model/units";

/** 프린터로 나가는 그림의 폭. 90도·270도로 돌려 보내면 가로세로가 바뀐다 */
function printWidthDots(label: LabelSize): number {
  const turned = label.printRotation === 90 || label.printRotation === 270;
  return turned ? label.heightDots : label.widthDots;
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
  // 200과 203은 같은 밀도로 다루므로 값이 아니라 도트 수로 비교한다
  if (mmToDots(100, label.dpi) !== mmToDots(100, printer.dpi)) {
    warnings.push(
      `양식은 ${label.dpi}dpi, 프린터는 ${printer.dpi}dpi라 실제 크기가 달라집니다`,
    );
  }
  return warnings;
}

export interface PrinterForm {
  name: string;
  host: string;
  port: string;
  dpi: number;
}

export function parsePrinterForm(form: PrinterForm): Omit<PrinterProfile, "id" | "driver"> {
  const name = form.name.trim();
  const host = form.host.trim();
  if (!name) throw new Error("프린터 이름을 넣어 주세요");
  if (!host) throw new Error("호스트(IP 주소나 이름)를 넣어 주세요");
  if (/[\s/]/.test(host)) throw new Error("호스트에는 주소만 넣어 주세요 (예: 192.0.2.10)");
  const port = parseIntIn(form.port, 1, 65535);
  if (port === null) throw new Error("포트는 1~65535로 넣어 주세요");
  return { name, host, port, dpi: form.dpi };
}
