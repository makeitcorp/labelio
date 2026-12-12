import type { LabelElement, Rotation } from "../model/types";
import { elementBounds, type Size } from "./geometry";

export const addRotation = (a: Rotation, b: number): Rotation =>
  ((((a + b) % 360) + 360) % 360) as Rotation;

/**
 * 보이는 상자의 가운데를 제자리에 두고 돌린다.
 * 폭과 높이의 차가 홀수면 반 도트가 남는데, 0 쪽으로 버려야 여러 번 돌려도 밀리지 않는다.
 */
export function rotateElement(
  el: LabelElement,
  rotation: Rotation,
): Pick<LabelElement, "x" | "y" | "rotation"> {
  const before = elementBounds(el);
  const after = elementBounds({ ...el, rotation });
  const shift = (b: number, bSize: number, a: number, aSize: number) =>
    Math.trunc((b * 2 + bSize - (a * 2 + aSize)) / 2) + 0;
  return {
    x: el.x + shift(before.x, before.width, after.x, after.width),
    y: el.y + shift(before.y, before.height, after.y, after.height),
    rotation,
  };
}

export interface PrintTransform extends Size {
  /** canvas setTransform 인자. 원래 그림을 (0, 0)에 그리면 돌아간 자리에 놓인다 */
  matrix: [number, number, number, number, number, number];
}

/** 그림을 시계 방향으로 돌리는 변환. 삼각함수를 쓰면 소수 오차로 가장자리가 흐려진다 */
export function printTransform(rotation: Rotation, { width: w, height: h }: Size): PrintTransform {
  switch (rotation) {
    case 0:
      return { width: w, height: h, matrix: [1, 0, 0, 1, 0, 0] };
    case 90:
      return { width: h, height: w, matrix: [0, 1, -1, 0, h, 0] };
    case 180:
      return { width: w, height: h, matrix: [-1, 0, 0, -1, w, h] };
    case 270:
      return { width: h, height: w, matrix: [0, -1, 1, 0, 0, w] };
  }
}
