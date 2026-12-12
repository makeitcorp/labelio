import * as React from "react";
import { ChevronDownIcon, FilePlusIcon, FolderOpenIcon, SaveAllIcon, SaveIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { letterOf } from "@/hooks/shortcut-keys";
import { useAsk, useConfirm } from "@/hooks/use-confirm";
import { errorMessage } from "@/lib/error-message";
import { newDoc } from "@/model/defaults";
import { platform } from "@/platform";
import { useDocStore } from "@/store/doc-store";
import { createCloseGuard } from "./close-guard";
import { fileTitle, LABEL_EXT, safeFileName } from "./file-name";
import { parseLabelDoc, serializeLabelDoc } from "./parse-doc";

const isMac = /mac/i.test(navigator.platform);
const keyLabel = (key: string, shift = false) =>
  isMac ? `${shift ? "⇧" : ""}⌘${key}` : `Ctrl+${shift ? "Shift+" : ""}${key}`;

/** 입력칸은 포커스를 잃을 때 값을 확정하므로, 저장 전에 놓아 줘야 마지막 입력이 빠지지 않는다 */
function flushPendingInput() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

const { nativeFileDialogs } = platform.capabilities;

/** write는 저장한 곳을 돌려준다. 취소하면 null */
async function saveDoc(write: (text: string) => Promise<string | null>) {
  const { doc } = useDocStore.getState();
  const path = await write(serializeLabelDoc(doc));
  if (path === null) return;
  const store = useDocStore.getState();
  store.markSaved(path);
  // 쓰는 동안 고친 내용은 아직 파일에 없다
  if (store.doc !== doc) useDocStore.setState({ dirty: true });
  toast.success(nativeFileDialogs ? "저장했습니다" : "내려받았습니다");
}

/** 상단 막대에 들어가는 새로 만들기·열기·저장 버튼 */
export function FileControls() {
  const confirm = useConfirm();
  const ask = useAsk();
  const filePath = useDocStore((s) => s.filePath);
  const dirty = useDocStore((s) => s.dirty);
  const busy = React.useRef(false);

  React.useEffect(() => {
    const title = `${dirty ? "● " : ""}${filePath ? fileTitle(filePath) : "새 라벨"} - 라벨리오`;
    platform.setTitle(title);
  }, [filePath, dirty]);

  const actions = React.useMemo(() => {
    const confirmDiscard = async () =>
      !useDocStore.getState().dirty ||
      (await confirm({
        title: "저장하지 않은 변경이 있습니다",
        description: "계속하면 지금 라벨에서 바꾼 내용이 사라집니다.",
        confirmText: "저장하지 않고 계속",
        destructive: true,
      }));

    // 대화상자가 떠 있을 때 단축키로 같은 일이 겹치지 않게 한 번에 하나만
    const run = (fallback: string, job: () => Promise<void>) => async () => {
      if (busy.current) return;
      busy.current = true;
      try {
        flushPendingInput();
        await job();
      } catch (e) {
        toast.error(errorMessage(e, fallback));
      } finally {
        busy.current = false;
      }
    };

    const saveAs = async () => {
      const { doc, filePath: current } = useDocStore.getState();
      const suggested = current ?? `${safeFileName(doc.name)}${LABEL_EXT}`;
      await saveDoc((text) => platform.saveLabelFileAs(suggested, text));
    };

    return {
      create: run("새로 만들지 못했습니다", async () => {
        if (await confirmDiscard()) useDocStore.getState().load(newDoc(), null);
      }),
      open: run("파일을 열지 못했습니다", async () => {
        if (!(await confirmDiscard())) return;
        const file = await platform.openLabelFile();
        if (file) useDocStore.getState().load(parseLabelDoc(file.text), file.path);
      }),
      save: run("저장하지 못했습니다", async () => {
        const path = useDocStore.getState().filePath;
        if (!path) return saveAs();
        await saveDoc(async (text) => {
          await platform.saveLabelFile(path, text);
          return path;
        });
      }),
      saveAs: run("저장하지 못했습니다", saveAs),
    };
  }, [confirm]);

  React.useEffect(
    () =>
      platform.onCloseRequest(
        createCloseGuard({
          hasUnsaved: () => {
            flushPendingInput();
            return useDocStore.getState().dirty;
          },
          ask,
          save: actions.save,
        }),
      ),
    [ask, actions],
  );

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(isMac ? e.metaKey : e.ctrlKey) || e.altKey || e.isComposing) return;
      const key = letterOf(e);
      const action =
        key === "s"
          ? e.shiftKey
            ? actions.saveAs
            : actions.save
          : e.shiftKey
            ? null
            : key === "o"
              ? actions.open
              : key === "n"
                ? actions.create
                : null;
      if (!action) return;
      e.preventDefault();
      // 인쇄 대화상자 뒤에서 문서가 바뀌면 안 된다
      const modalOpen = document.querySelector(
        '[data-slot="dialog-content"], [data-slot="alert-dialog-content"]',
      );
      if (!e.repeat && !modalOpen) void action();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [actions]);

  return (
    <div className="flex items-center gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="sm" />}>
          파일
          <ChevronDownIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-56">
          <DropdownMenuItem onClick={actions.create}>
            <FilePlusIcon />
            새로 만들기
            <DropdownMenuShortcut>{keyLabel("N")}</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={actions.open}>
            <FolderOpenIcon />
            열기
            <DropdownMenuShortcut>{keyLabel("O")}</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={actions.save}>
            <SaveIcon />
            저장
            <DropdownMenuShortcut>{keyLabel("S")}</DropdownMenuShortcut>
          </DropdownMenuItem>
          {nativeFileDialogs && (
            <DropdownMenuItem onClick={actions.saveAs}>
              <SaveAllIcon />
              다른 이름으로 저장
              <DropdownMenuShortcut>{keyLabel("S", true)}</DropdownMenuShortcut>
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button variant="ghost" size="icon-sm" onClick={actions.save} aria-label="저장" title="저장">
        <SaveIcon />
      </Button>
    </div>
  );
}
