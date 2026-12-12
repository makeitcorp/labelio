// 양식 데이터 모델. 좌표와 크기는 전부 프린터 도트 단위(정수)다.
// 화면에는 mm로 보여 준다: mm = dots / (dpi / 25.4)

export type Rotation = 0 | 90 | 180 | 270;

interface ElementBase {
  id: string;
  /** 왼쪽 위 기준 위치 (도트) */
  x: number;
  y: number;
  rotation: Rotation;
  /** 레이어 목록에 보이는 이름. 없으면 종류와 내용으로 만든다 */
  name?: string;
  locked?: boolean;
  hidden?: boolean;
}

export interface TextElement extends ElementBase {
  type: "text";
  /** `{{변수}}`를 쓸 수 있다 */
  text: string;
  fontFamily: string;
  /** 글자 높이 (도트) */
  fontSize: number;
  /** 100~900 */
  fontWeight: number;
  italic: boolean;
  align: "left" | "center" | "right";
  /** 글상자 폭 (도트). 없으면 내용만큼, 있으면 그 폭에서 줄바꿈·정렬 */
  width?: number;
  lineHeight: number;
  letterSpacing: number;
  /** 검은 바탕에 흰 글자 */
  invert: boolean;
}

export interface QrElement extends ElementBase {
  type: "qr";
  /** `{{변수}}`를 쓸 수 있다 */
  content: string;
  /** QR 한 칸의 크기 (도트, 정수). 전체 크기는 칸 수 x 이 값 */
  moduleSize: number;
  ecc: "L" | "M" | "Q" | "H";
}

export interface LineElement extends ElementBase {
  type: "line";
  /** 끝점. (x, y) 기준 상대 좌표 (도트) */
  dx: number;
  dy: number;
  thickness: number;
}

export interface RectElement extends ElementBase {
  type: "rect";
  width: number;
  height: number;
  /** 0이면 테두리 없음 */
  strokeWidth: number;
  filled: boolean;
  cornerRadius: number;
}

export interface ImageElement extends ElementBase {
  type: "image";
  width: number;
  height: number;
  /** data URL (양식 파일 안에 포함) */
  src: string;
}

export type LabelElement =
  | TextElement
  | QrElement
  | LineElement
  | RectElement
  | ImageElement;

export type ElementType = LabelElement["type"];

export interface LabelSize {
  widthDots: number;
  heightDots: number;
  dpi: number;
}

export interface MonoOptions {
  /** 0~255. 이 값보다 어두운 픽셀이 검정 */
  threshold: number;
  /** 사진용 디더링 (Floyd-Steinberg). 글자·QR 위주면 false */
  dither: boolean;
}

export interface LabelDoc {
  /** 파일 형식 버전 */
  version: 1;
  name: string;
  label: LabelSize;
  mono: MonoOptions;
  /** 배열 뒤쪽이 위에 그려진다 */
  elements: LabelElement[];
}

/** 변수 값 한 벌 = 라벨 한 장 */
export type VarRow = Record<string, string>;
