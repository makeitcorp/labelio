import * as React from "react";
import { DownloadIcon, Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RecordNavigator } from "@/data";
import { renderDocToPng } from "@/editor";
import { safeFileName } from "@/file/file-name";
import type { ExportTarget } from "@/ipc/commands";
import { errorMessage } from "@/lib/error-message";
import type { LabelDoc } from "@/model/types";
import { dotsToMm } from "@/model/units";
import { applyVars, collectVars } from "@/model/vars";
import { platform } from "@/platform";
import { useDataStore } from "@/store/data-store";
import { useDocStore } from "@/store/doc-store";
import { base64ToBytes, dataUrlToBytes, renderMono } from "./mono";
import { CommandFileButton } from "./command-file-button";
import { MonoImage } from "./mono-image";
import { PrintRotationNote } from "./print-rotation-note";
import { useMonoPreview } from "./use-mono-preview";

const { monoPreview, commandFiles, nativeFileDialogs } = platform.capabilities;

// 화면에 떠 있는 그림은 디바운스만큼 늦을 수 있어, 저장할 때 지금 문서로 다시 그린다
const savePng = (doc: LabelDoc) =>
  platform.saveFile({
    title: "PNG 저장",
    suggestedName: `${safeFileName(doc.name)}.png`,
    typeName: "PNG 그림",
    extension: "png",
    read: async () =>
      dataUrlToBytes(monoPreview ? (await renderMono(doc)).pngDataUrl : await renderDocToPng(doc)),
  });

async function saveCommands(doc: LabelDoc, target: ExportTarget): Promise<boolean> {
  const pngDataUrl = await renderDocToPng(doc, { forPrint: true });
  // 확장자가 언어마다 달라 명령을 먼저 만든다
  const { base64, extension } = await platform.exportCommands(
    target,
    [{ pngDataUrl, copies: 1 }],
    doc.mono,
  );
  return platform.saveFile({
    title: "명령 파일 저장",
    suggestedName: `${safeFileName(doc.name)}.${extension}`,
    typeName: "프린터 명령",
    extension,
    read: async () => base64ToBytes(base64),
  });
}

export function PreviewPane() {
  const doc = useDocStore((s) => s.doc);
  const previewVars = useDocStore((s) => s.previewVars);
  const setPreviewVars = useDocStore((s) => s.setPreviewVars);
  const hasTable = useDataStore((s) => s.table !== null);
  const filled = React.useMemo(
    () => (previewVars ? applyVars(doc, previewVars) : doc),
    [doc, previewVars],
  );
  const { result, error, loading } = useMonoPreview(filled);
  const vars = React.useMemo(() => collectVars(doc), [doc]);
  const [exporting, setExporting] = React.useState(false);
  const [zoomed, setZoomed] = React.useState(false);

  const setVar = (name: string, value: string) => {
    const next = { ...previewVars };
    if (value) next[name] = value;
    else delete next[name];
    setPreviewVars(Object.keys(next).length > 0 ? next : null);
  };

  const runExport = async (job: (doc: LabelDoc) => Promise<boolean>) => {
    setExporting(true);
    try {
      if (await job(filled)) {
        toast.success(nativeFileDialogs ? "저장했습니다" : "내려받았습니다");
      }
    } catch (e) {
      toast.error(errorMessage(e, "저장하지 못했습니다"));
    } finally {
      setExporting(false);
    }
  };

  const { widthDots, heightDots, dpi } = doc.label;

  return (
    <section className="flex flex-col gap-2 p-3 text-sm" aria-label="인쇄 미리보기">
      <div className="flex items-center justify-between">
        <h2 className="font-medium">인쇄 미리보기</h2>
        {loading && <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" />}
      </div>
      <RecordNavigator />

      <div className="flex min-h-24 items-center justify-center rounded-md bg-muted p-2">
        {!monoPreview ? (
          <p className="text-center text-xs text-muted-foreground">
            여기서는 인쇄와 같은 흑백 미리보기를 만들 수 없습니다. PNG는 흑백으로 바꾸기 전 그림으로
            저장됩니다.
          </p>
        ) : error ? (
          <p role="alert" className="text-center text-xs break-all text-destructive">
            {error}
          </p>
        ) : result ? (
          <button
            type="button"
            title="크게 보기"
            className="cursor-zoom-in"
            onClick={() => setZoomed(true)}
          >
            <MonoImage preview={result} className="h-auto max-h-44 w-auto max-w-full" />
          </button>
        ) : (
          <span className="text-xs text-muted-foreground">그리는 중</span>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        {dotsToMm(widthDots, dpi)} x {dotsToMm(heightDots, dpi)} mm ({widthDots} x {heightDots}{" "}
        도트)
        {result && `, 검정 ${(result.blackRatio * 100).toFixed(1)}%`}
      </p>
      <PrintRotationNote label={doc.label} />

      {!hasTable && vars.length > 0 && (
        <div className="flex max-h-28 flex-col gap-1 overflow-auto">
          {vars.map((name) => (
            <Label key={name} className="grid grid-cols-[5rem_1fr] gap-2 text-xs font-normal">
              <span className="truncate" title={name}>
                {name}
              </span>
              <Input
                className="h-7"
                value={previewVars?.[name] ?? ""}
                placeholder="미리보기 값"
                onChange={(e) => setVar(name, e.target.value)}
              />
            </Label>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={exporting}
          onClick={() => void runExport(savePng)}
        >
          <DownloadIcon />
          PNG 저장
        </Button>
        {commandFiles && (
          <CommandFileButton
            labelDpi={dpi}
            disabled={exporting}
            onSave={(target) => void runExport((doc) => saveCommands(doc, target))}
          />
        )}
      </div>

      <Dialog open={zoomed && result !== null} onOpenChange={setZoomed}>
        <DialogContent className="max-h-[90vh] w-fit overflow-hidden sm:max-w-[90vw]">
          <DialogHeader>
            <DialogTitle>인쇄 미리보기 (도트 1:1)</DialogTitle>
          </DialogHeader>
          <div className="max-h-[75vh] overflow-auto rounded-md bg-muted p-3">
            {result && <MonoImage preview={result} className="max-w-none" />}
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
