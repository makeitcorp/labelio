import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { TextElement } from "../model/types";
import { fontFamilyCss } from "./assets";
import { INK, PAPER } from "./ElementNode";
import { groupOrigin, localSize, textConfig } from "./geometry";
import { liftToShow } from "./touch";
import { toScreen, type View } from "./view";

interface Props {
  element: TextElement;
  view: View;
  /** 입력을 끝낼 때 한 번 부른다 */
  onFinish: (text: string) => void;
  /** 지금 캔버스를 올려 둔 거리 (px) */
  lift: number;
  /** 화면 키보드에 가려지지 않게 올릴 거리를 알린다. 마우스로 쓸 때는 주지 않는다 */
  onLift?: (px: number) => void;
}

/** 캔버스 글자 위에 같은 모양으로 겹치는 입력칸. 요소마다 key를 달아 새로 만든다 */
export function TextEditor({ element, view, onFinish, lift, onLift }: Props) {
  const [text, setText] = useState(element.text);
  const ref = useRef<HTMLTextAreaElement>(null);
  const finished = useRef(false);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const settle = useRef(() => {});
  // 글자·배율·창 크기 중 무엇이 바뀌어도 자리가 달라지므로 그릴 때마다 다시 잰다
  useLayoutEffect(() => {
    settle.current = () => {
      const host = ref.current?.offsetParent;
      if (!ref.current || !host || !onLift) return;
      const box = ref.current.getBoundingClientRect();
      const area = host.getBoundingClientRect();
      // 키보드는 창 크기가 아니라 visualViewport만 줄이는 브라우저가 많다
      const vv = window.visualViewport;
      const top = vv?.offsetTop ?? 0;
      onLift(
        liftToShow(
          { top: box.top + lift, bottom: box.bottom + lift },
          {
            top: Math.max(area.top + lift, top),
            bottom: Math.min(area.bottom + lift, top + (vv?.height ?? window.innerHeight)),
          },
        ),
      );
    };
    settle.current();
  });
  useEffect(() => {
    const vv = window.visualViewport;
    const onChange = () => settle.current();
    vv?.addEventListener("resize", onChange);
    vv?.addEventListener("scroll", onChange);
    return () => {
      vv?.removeEventListener("resize", onChange);
      vv?.removeEventListener("scroll", onChange);
    };
  }, []);

  const finish = () => {
    // Esc로 끝내면 입력칸이 사라지면서 blur도 온다
    if (finished.current) return;
    finished.current = true;
    onFinish(text);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // WebKit은 조합을 끝내는 키에서 isComposing이 이미 false고 keyCode만 229다
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    const command = e.metaKey || e.ctrlKey;
    if (e.key === "Escape" || (command && e.key === "Enter")) {
      e.preventDefault();
      e.stopPropagation();
      finish();
    } else if (command && ["s", "o", "n", "p"].includes(e.key.toLowerCase())) {
      // 저장·열기 단축키가 입력 중인 글자까지 담긴 문서를 보게 먼저 확정한다
      finish();
    }
  };

  const draft = { ...element, text };
  const size = localSize(draft);
  // 자동 줄임이 켜져 있으면 입력하는 동안에도 줄어든 크기로 보인다
  const { fontSize, padding } = textConfig(draft);
  const origin = toScreen(view, groupOrigin(draft, size));
  const wraps = element.width !== undefined;
  // 캔버스 측정과 소수점 차이로 글자가 가려지지 않게 폭이 자유로우면 여유를 준다
  const slack = wraps ? 0 : fontSize;
  const slackShift = { left: 0, center: slack / 2, right: slack }[element.align];

  return (
    <textarea
      ref={ref}
      aria-label="글자 편집"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={onKeyDown}
      onBlur={() => {
        // 다른 앱으로 잠깐 넘어간 것이면 입력을 이어 간다
        if (document.activeElement !== ref.current) finish();
      }}
      spellCheck={false}
      className="absolute top-0 left-0 m-0 resize-none overflow-hidden border-0 outline-2 outline-ring"
      style={{
        width: size.width + slack,
        height: size.height,
        padding,
        boxSizing: "border-box",
        transformOrigin: "0 0",
        transform: `translate(${origin.x}px, ${origin.y}px) rotate(${element.rotation}deg) scale(${view.scale}) translateX(${-slackShift}px)`,
        fontFamily: fontFamilyCss(element.fontFamily),
        fontSize,
        fontWeight: element.fontWeight,
        fontStyle: element.italic ? "italic" : "normal",
        lineHeight: element.lineHeight,
        letterSpacing: element.letterSpacing,
        textAlign: element.align,
        whiteSpace: wraps ? "pre-wrap" : "pre",
        // Konva는 한글을 띄어쓰기에서만 나눈다
        wordBreak: "keep-all",
        overflowWrap: "break-word",
        color: element.invert ? PAPER : INK,
        background: element.invert ? INK : PAPER,
      }}
    />
  );
}
