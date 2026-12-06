import { useTranslation } from "react-i18next";
import {
  FieldDescription,
  FieldGroup,
  FieldLegend,
  FieldSet
} from "@/components/ui/field";
import { SHADCN_PANEL_RADIUS } from "@/features/boomflow/constants";
import { cn } from "@/lib/utils";

interface GenericToolViewProps {
  title?: string;
}

export function GenericToolView({ title }: GenericToolViewProps) {
  const { t } = useTranslation("common");
  return (
    <FieldGroup className={cn("relative z-10 border p-6", SHADCN_PANEL_RADIUS)}>
      <FieldSet>
        <FieldLegend variant="label">{title || t("toolDetail", "Tool Detail")}</FieldLegend>
        <FieldDescription>
          {t("toolDetailDesc", "This tool detail page is reserved and will be implemented next.")}
        </FieldDescription>
      </FieldSet>
    </FieldGroup>
  );
}
