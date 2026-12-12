import * as React from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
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
import { useConfirm } from "@/hooks/use-confirm";
import { errorMessage } from "@/lib/error-message";
import { newDoc } from "@/model/defaults";
import { useDocStore } from "@/store/doc-store";
import { fileTitle, LABEL_EXT, safeFileName } from "./file-name";
import { parseLabelDoc, serializeLabelDoc } from "./parse-doc";

const FILTERS = [{ name: "라벨리오 라벨", extensions: ["json"] }];
const isMac = /mac/i.test(navigator.platform);
const keyLabel = (key: string, shift = false) =>
  isMac ? `${shift ? "⇧" : ""}⌘${key}` : `Ctrl+${shift ? "Shift+" : ""}${key}`;

/** 입력칸은 포커스를 잃을 때 값을 확정하므로, 저장 전에 놓아 줘야 마지막 입력이 빠지지 않는다 */
function flushPendingInput() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

async function writeDoc(path: string) {
  const { doc } = useDocStore.getState();
  await writeTextFile(path, serializeLabelDoc(doc));
  const store = useDocStore.getState();
  store.markSaved(path);
  // 쓰는 동안 고친 내용은 아직 파일에 없다
  if (store.doc !== doc) useDocStore.setState({ dirty: true });
  toast.success("저장했습니다");
}

/** 상단 막대에 들어가는 새로 만들기·열기·저장 버튼 */
export function FileControls() {
  const confirm = useConfirm();
  const filePath = useDocStore((s) => s.filePath);
  const dirty = useDocStore((s) => s.dirty);
  const busy = React.useRef(false);

  React.useEffect(() => {
    const title = `${dirty ? "● " : ""}${filePath ? fileTitle(filePath) : "새 라벨"} - 라벨리오`;
    getCurrentWindow().setTitle(title).catch(() => {});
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
      const path = await save({
        title: "라벨 저장",
        filters: FILTERS,
        defaultPath: current ?? `${safeFileName(doc.name)}${LABEL_EXT}`,
      });
      if (path) await writeDoc(path);
    };

    return {
      create: run("새로 만들지 못했습니다", async () => {
        if (await confirmDiscard()) useDocStore.getState().load(newDoc(), null);
      }),
      open: run("파일을 열지 못했습니다", async () => {
        if (!(await confirmDiscard())) return;
        const path = await open({ title: "라벨 열기", multiple: false, filters: FILTERS });
        if (!path) return;
        const doc = parseLabelDoc(await readTextFile(path));
        useDocStore.getState().load(doc, path);
      }),
      save: run("저장하지 못했습니다", async () => {
        const path = useDocStore.getState().filePath;
        if (path) await writeDoc(path);
        else await saveAs();
      }),
      saveAs: run("저장하지 못했습니다", saveAs),
    };
  }, [confirm]);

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
          <DropdownMenuItem onClick={actions.saveAs}>
            <SaveAllIcon />
            다른 이름으로 저장
            <DropdownMenuShortcut>{keyLabel("S", true)}</DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button variant="ghost" size="icon-sm" onClick={actions.save} aria-label="저장" title="저장">
        <SaveIcon />
      </Button>
    </div>
  );
}
