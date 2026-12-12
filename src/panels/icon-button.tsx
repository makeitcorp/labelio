import type * as React from "react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

interface IconButtonProps extends Omit<React.ComponentProps<typeof Button>, "children"> {
  icon: LucideIcon;
  label: string;
  shortcut?: string;
  side?: React.ComponentProps<typeof TooltipContent>["side"];
}

/** 아이콘만 있는 버튼. 이름은 툴팁과 aria-label로 알린다 */
export function IconButton({
  icon: Icon,
  label,
  shortcut,
  side = "bottom",
  variant = "ghost",
  size = "icon-sm",
  ...props
}: IconButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant={variant} size={size} aria-label={label} {...props} />}
      >
        <Icon />
      </TooltipTrigger>
      <TooltipContent side={side}>
        {label}
        {shortcut && <span className="opacity-60">{shortcut}</span>}
      </TooltipContent>
    </Tooltip>
  );
}
