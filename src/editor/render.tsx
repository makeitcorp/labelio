import type Konva from "konva";
import { createRef } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Layer, Rect, Stage } from "react-konva";
import type { LabelDoc } from "../model/types";
import { loadFont, loadImage } from "./assets";
import { ElementNode, PAPER } from "./ElementNode";
import { qrMatrix } from "./qr";

/** 그림·글꼴을 준비하고, 빠진 채 인쇄되면 안 되는 문제가 있으면 던진다 */
async function prepare(doc: LabelDoc): Promise<void> {
  await Promise.all(
    doc.elements.map(async (el) => {
      if (el.hidden) return;
      if (el.type === "text") await loadFont(el);
      if (el.type === "image" && el.src) await loadImage(el.src);
      if (el.type === "qr" && el.content && !qrMatrix(el)) {
        throw new Error("QR 내용이 너무 깁니다. 내용을 줄이거나 오류 복원 수준을 낮춰 주세요");
      }
    }),
  );
}

/** 문서를 도트 1:1 크기의 PNG data URL로 그린다 (흰 바탕). 미리보기와 인쇄가 이 결과를 쓴다 */
export async function renderDocToPng(doc: LabelDoc): Promise<string> {
  await prepare(doc);
  const { widthDots: width, heightDots: height } = doc.label;
  const root = createRoot(document.createElement("div"));
  const stageRef = createRef<Konva.Stage>();
  try {
    flushSync(() =>
      root.render(
        <Stage ref={stageRef} width={width} height={height} listening={false}>
          <Layer listening={false}>
            <Rect width={width} height={height} fill={PAPER} />
            {doc.elements
              .filter((el) => !el.hidden)
              .map((el) => (
                <ElementNode key={el.id} element={el} />
              ))}
          </Layer>
        </Stage>,
      ),
    );
    const canvas = stageRef.current?.toCanvas({ x: 0, y: 0, width, height, pixelRatio: 1 });
    if (!canvas || canvas.width !== width || canvas.height !== height) {
      throw new Error("라벨 그림을 만들지 못했습니다");
    }
    return canvas.toDataURL("image/png");
  } finally {
    root.unmount();
  }
}
