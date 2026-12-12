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
  /** 되돌릴 수 없는 동작이면 켠다. 실행 버튼이 빨간색이 된다 */
  destructive?: boolean;
}

export type Confirm = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = React.createContext<Confirm | null>(null);

/**
 * 확인 모달을 띄우고 사용자가 고른 결과를 기다린다. 취소·Esc면 false.
 *
 * const confirm = useConfirm();
 * if (!(await confirm({ title: "새로 만들까요?", destructive: true }))) return;
 */
export function useConfirm(): Confirm {
  const confirm = React.useContext(ConfirmContext);
  if (!confirm) throw new Error("useConfirm은 ConfirmProvider 안에서만 쓸 수 있습니다");
  return confirm;
}

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  // open과 options를 나눈다. 닫히는 애니메이션 동안에도 문구가 그대로 보이게
  const [open, setOpen] = React.useState(false);
  const [options, setOptions] = React.useState<ConfirmOptions | null>(null);
  const resolver = React.useRef<((ok: boolean) => void) | null>(null);

  const settle = React.useCallback((ok: boolean) => {
    setOpen(false);
    resolver.current?.(ok);
    resolver.current = null;
  }, []);

  const confirm = React.useCallback<Confirm>((next) => {
    // 이미 떠 있던 확인은 취소로 끝낸다. 안 그러면 앞선 호출이 영원히 기다린다
    resolver.current?.(false);
    setOptions(next);
    setOpen(true);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (!next) settle(false);
        }}
      >
        <AlertDialogContent
          onKeyDown={(e) => {
            // 다른 대화상자 위에 뜬 경우 Esc 한 번에 둘 다 닫히지 않게 여기서 끝낸다
            if (e.key !== "Escape") return;
            e.stopPropagation();
            settle(false);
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
            <AlertDialogAction
              variant={options?.destructive ? "destructive" : "default"}
              onClick={() => settle(true)}
            >
              {options?.confirmText ?? "확인"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ConfirmContext.Provider>
  );
}
