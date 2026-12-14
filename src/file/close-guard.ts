import type { Ask } from "@/hooks/use-confirm";
import type { CloseGuard } from "@/platform/types";

interface Deps {
  /** 아직 확정하지 않은 입력까지 반영한 뒤의 값이어야 한다 */
  hasUnsaved: () => boolean;
  /** 양식 파일에 들어가지 않아 닫으면 사라지는 표가 있는지 */
  hasLooseTable?: () => boolean;
  ask: Ask;
  /** 실패와 취소는 스스로 알리고 던지지 않는다 */
  save: () => Promise<void>;
}

/** 저장하지 않은 변경이 있을 때 창을 닫아도 되는지 묻는다 */
export function createCloseGuard({
  hasUnsaved,
  hasLooseTable = () => false,
  ask,
  save,
}: Deps): CloseGuard {
  let asking = false;
  return {
    hasUnsaved: () => hasUnsaved() || hasLooseTable(),
    confirmClose: async () => {
      // 묻는 동안 닫기를 또 눌러도 같은 질문을 겹쳐 띄우지 않는다
      if (asking) return false;
      asking = true;
      try {
        const table = hasLooseTable();
        if (!hasUnsaved()) {
          // 표는 저장할 곳이 없어 알려 주기만 한다
          const leave = await ask({
            title: "데이터 표는 저장되지 않습니다",
            description: "닫으면 표에 직접 넣은 값이 사라집니다. 다시 쓸 값이면 먼저 엑셀 등에 옮겨 두세요.",
            confirmText: "닫기",
            destructive: true,
          });
          return leave === "confirm";
        }
        const answer = await ask({
          title: "저장하지 않은 변경이 있습니다",
          description: table
            ? "그냥 닫으면 지금 라벨에서 바꾼 내용이 사라집니다. 데이터 표에 직접 넣은 값은 저장해도 남지 않습니다."
            : "그냥 닫으면 지금 라벨에서 바꾼 내용이 사라집니다.",
          confirmText: "저장하고 닫기",
          altText: "저장하지 않고 닫기",
        });
        if (answer !== "confirm") return answer === "alt";
        await save();
        // 저장 창을 취소했거나 저장에 실패했으면 닫지 않는다
        return !hasUnsaved();
      } finally {
        asking = false;
      }
    },
  };
}
