import { DownloadIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ExportTarget, LanguageInfo } from "@/ipc/commands";
import { errorMessage } from "@/lib/error-message";
import { selectedPrinter, usePrinterStore } from "@/print/printer-store";
import { exportTargetFor, findLanguage, languageLabel } from "@/print/profile";

/** 고른 프린터의 언어로 저장한다. 프린터가 없으면 언어를 고르게 한다 */
export function CommandFileButton({
  labelDpi,
  disabled,
  onSave,
}: {
  labelDpi: number;
  disabled: boolean;
  onSave: (target: ExportTarget) => void;
}) {
  const drivers = usePrinterStore((s) => s.drivers);
  const printer = usePrinterStore(selectedPrinter);
  const content = (
    <>
      <DownloadIcon />
      명령 파일 저장
    </>
  );

  if (printer) {
    const language = findLanguage(drivers, printer.language);
    const canSave = !!language?.capabilities.exportExtension;
    return (
      <Button
        variant="outline"
        size="sm"
        disabled={disabled || !canSave}
        title={
          canSave
            ? `${printer.name}의 설정으로 ${language.name} 명령 저장`
            : "이 프린터의 명령은 파일로 저장할 수 없습니다"
        }
        onClick={() => onSave({ printerId: printer.id })}
      >
        {content}
      </Button>
    );
  }

  const languages = drivers?.languages.filter((l) => l.capabilities.exportExtension) ?? [];
  const saveAs = (language: LanguageInfo) => {
    try {
      onSave(exportTargetFor(language, labelDpi));
    } catch (e) {
      toast.error(errorMessage(e, "저장하지 못했습니다"));
    }
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled || languages.length === 0}
        render={<Button variant="outline" size="sm" title="프린터 언어를 골라 저장" />}
      >
        {content}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto">
        {languages.map((l) => (
          <DropdownMenuItem key={l.id} onClick={() => saveAs(l)}>
            {languageLabel(l)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
