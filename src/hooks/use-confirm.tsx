import * as React from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export interface ConfirmOptions {
  title: string;
  description?: React.ReactNode;
  /** 실행 버튼 문구. 기본 "확인" */
  confirmText?: string;
  /** 있으면 되돌릴 수 없는 다른 선택지를 빨간 버튼으로 더한다. useAsk에서만 쓴다 */
  altText?: string;
  /** 되돌릴 수 없는 동작이면 켠다. 실행 버튼이 빨간색이 된다 */
  destructive?: boolean;
  /** 떠 있는 질문을 밖에서 거둘 때. abort하면 이 질문만 취소로 끝난다 */
  signal?: AbortSignal;
}

export type Answer = "confirm" | "alt" | "cancel";
export type Ask = (options: ConfirmOptions) => Promise<Answer>;
export type Confirm = (options: Omit<ConfirmOptions, "altText">) => Promise<boolean>;

const ConfirmContext = React.createContext<{ ask: Ask; confirm: Confirm } | null>(null);

function useConfirmContext() {
  const value = React.useContext(ConfirmContext);
  if (!value) throw new Error("useConfirm은 ConfirmProvider 안에서만 쓸 수 있습니다");
  return value;
}

/**
 * 확인 모달을 띄우고 사용자가 고른 결과를 기다린다. 취소·Esc면 false.
 *
 * const confirm = useConfirm();
 * if (!(await confirm({ title: "새로 만들까요?", destructive: true }))) return;
 */
export const useConfirm = (): Confirm => useConfirmContext().confirm;

/** 선택지가 셋일 때. 취소·Esc면 "cancel" */
export const useAsk = (): Ask => useConfirmContext().ask;

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  // open과 options를 나눈다. 닫히는 애니메이션 동안에도 문구가 그대로 보이게
  const [open, setOpen] = React.useState(false);
  const [options, setOptions] = React.useState<ConfirmOptions | null>(null);
  const resolver = React.useRef<((answer: Answer) => void) | null>(null);

  const settle = React.useCallback((answer: Answer) => {
    setOpen(false);
    resolver.current?.(answer);
    resolver.current = null;
  }, []);

  const ask = React.useCallback<Ask>((next) => {
    if (next.signal?.aborted) return Promise.resolve("cancel");
    // 이미 떠 있던 확인은 취소로 끝낸다. 안 그러면 앞선 호출이 영원히 기다린다
    resolver.current?.("cancel");
    setOptions(next);
    setOpen(true);
    return new Promise<Answer>((resolve) => {
      resolver.current = resolve;
      next.signal?.addEventListener(
        "abort",
        () => {
          // 이미 답했거나 다른 질문으로 바뀌었으면 그 질문을 건드리지 않는다
          if (resolver.current === resolve) settle("cancel");
        },
        { once: true },
      );
    });
  }, [settle]);

  const value = React.useMemo(
    () => ({ ask, confirm: async (o: ConfirmOptions) => (await ask(o)) === "confirm" }),
    [ask],
  );

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (!next) settle("cancel");
        }}
      >
        <AlertDialogContent
          onKeyDown={(e) => {
            // 다른 대화상자 위에 뜬 경우 Esc 한 번에 둘 다 닫히지 않게 여기서 끝낸다
            if (e.key !== "Escape") return;
            e.stopPropagation();
            settle("cancel");
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{options?.title}</AlertDialogTitle>
            {options?.description && (
              <AlertDialogDescription>{options.description}</AlertDialogDescription>
            )}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            {options?.altText && (
              <AlertDialogAction variant="destructive" onClick={() => settle("alt")}>
                {options.altText}
              </AlertDialogAction>
            )}
            <AlertDialogAction
              variant={options?.destructive ? "destructive" : "default"}
              onClick={() => settle("confirm")}
            >
              {options?.confirmText ?? "확인"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ConfirmContext.Provider>
  );
}
