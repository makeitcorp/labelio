import { Group, Image as KonvaImage, Line, Rect, Shape, Text } from "react-konva";
import type {
  ImageElement,
  LabelElement,
  LineElement,
  QrElement,
  RectElement,
  TextElement,
} from "../model/types";
import { useAssetsVersion, useImage } from "./assets";
import { groupOrigin, linePolygon, localSize, textConfig } from "./geometry";
import { darkRuns, qrMatrix } from "./qr";

// 화면 테마가 아니라 종이에 찍힐 색이다
export const INK = "#000000";
export const PAPER = "#ffffff";

/**
 * 요소 하나를 라벨 좌표에 그린다. 편집 화면과 인쇄(renderDocToPng)가 같이 쓴다.
 * 선택 표시나 안내처럼 인쇄되면 안 되는 것은 여기에 넣지 않는다.
 */
export function ElementNode({ element }: { element: LabelElement }) {
  if (element.type === "line") return <LineNode el={element} />;
  return <BoxNode el={element} />;
}

function BoxNode({ el }: { el: Exclude<LabelElement, LineElement> }) {
  // 글꼴이 늦게 준비되면 크기가 달라지므로 다시 잰다
  const assets = useAssetsVersion();
  const origin = groupOrigin(el, localSize(el));
  return (
    <Group x={origin.x} y={origin.y} rotation={el.rotation} listening={false}>
      {el.type === "text" && <TextNode key={assets} el={el} />}
      {el.type === "qr" && <QrNode el={el} />}
      {el.type === "rect" && <RectNode el={el} />}
      {el.type === "image" && <ImageNode el={el} />}
    </Group>
  );
}

function TextNode({ el }: { el: TextElement }) {
  return (
    <>
      {el.invert && <Rect {...localSize(el)} fill={INK} />}
      <Text {...textConfig(el)} fill={el.invert ? PAPER : INK} />
    </>
  );
}

function QrNode({ el }: { el: QrElement }) {
  const matrix = qrMatrix(el);
  if (!matrix) return null;
  const m = el.moduleSize;
  return (
    <Shape
      fill={INK}
      sceneFunc={(ctx, shape) => {
        ctx.beginPath();
        for (const run of darkRuns(matrix)) ctx.rect(run.col * m, run.row * m, run.length * m, m);
        ctx.fillShape(shape);
      }}
      width={matrix.size * m}
      height={matrix.size * m}
    />
  );
}

function RectNode({ el }: { el: RectElement }) {
  const { width, height } = localSize(el);
  const stroke = Math.max(0, Math.round(el.strokeWidth));
  const radius = Math.min(el.cornerRadius, width / 2, height / 2);
  if (el.filled || stroke * 2 >= Math.min(width, height)) {
    return <Rect width={width} height={height} cornerRadius={radius} fill={INK} />;
  }
  if (stroke === 0) return null;
  // 테두리를 안쪽으로 넣어 바깥 크기가 width x height 그대로, 가장자리가 정수 도트에 온다
  return (
    <Rect
      x={stroke / 2}
      y={stroke / 2}
      width={width - stroke}
      height={height - stroke}
      cornerRadius={Math.max(0, radius - stroke / 2)}
      stroke={INK}
      strokeWidth={stroke}
    />
  );
}

function ImageNode({ el }: { el: ImageElement }) {
  const image = useImage(el.src);
  if (!image) return null;
  return <KonvaImage image={image} {...localSize(el)} />;
}

function LineNode({ el }: { el: LineElement }) {
  return (
    <Line
      points={linePolygon(el).flatMap((p) => [p.x, p.y])}
      closed
      fill={INK}
      listening={false}
    />
  );
}
