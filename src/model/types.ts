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
  /** 글상자에 안 들어가면 글자를 줄인다. width가 있을 때만 동작 */
  fit?: TextFit;
}

export interface TextFit {
  /** 이 크기(도트)까지만 줄인다. 그래도 넘치면 넘침으로 보고한다(자르지 않는다) */
  minFontSize: number;
  /** 허용하는 최대 줄 수 */
  maxLines: number;
}

export interface QrElement extends ElementBase {
  type: "qr";
  /** `{{변수}}`를 쓸 수 있다 */
  content: string;
  /** QR 한 칸의 크기 (도트, 정수). 전체 크기는 칸 수 x 이 값 */
  moduleSize: number;
  ecc: "L" | "M" | "Q" | "H";
}

export type BarcodeFormat = "CODE128" | "EAN13" | "EAN8" | "UPC" | "CODE39" | "ITF";

export interface BarcodeElement extends ElementBase {
  type: "barcode";
  /** `{{변수}}`를 쓸 수 있다 */
  value: string;
  format: BarcodeFormat;
  /** 가장 얇은 막대의 폭 (도트, 정수). 전체 폭은 막대 수 x 이 값 */
  moduleWidth: number;
  /** 막대 높이 (도트). 아래 글자는 포함하지 않는다 */
  height: number;
  /** 막대 아래에 값을 글자로 보여 줄지 */
  showText: boolean;
  /** 아래 글자 높이 (도트) */
  textSize: number;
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
  | BarcodeElement
  | LineElement
  | RectElement
  | ImageElement;

export type ElementType = LabelElement["type"];

export interface LabelSize {
  widthDots: number;
  heightDots: number;
  dpi: number;
  /**
   * 프린터로 보낼 때 그림을 시계 방향으로 돌리는 각도. 편집 화면과 미리보기는 그대로 둔다.
   * 가로로 디자인한 라벨을 세로로 나오는 롤에 찍을 때 쓴다. 없으면 0
   */
  printRotation?: Rotation;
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
  /** 데이터 표와 변수의 연결. 표 내용 자체는 양식에 저장하지 않는다 */
  merge?: MergeSettings;
}

export interface MergeSettings {
  /** 변수 이름 -> 표의 열 이름 */
  columnOf: Record<string, string>;
  /** 행마다 인쇄 장수를 읽을 열 이름 */
  copiesColumn?: string;
}

/** 변수 값 한 벌 = 라벨 한 장 */
export type VarRow = Record<string, string>;
