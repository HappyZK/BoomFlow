import { useTranslation } from "react-i18next";
import {
  FieldDescription,
  FieldGroup,
  FieldLegend,
  FieldSet
} from "@/components/ui/field";

interface GenericToolViewProps {
  title?: string;
}

export function GenericToolView({ title }: GenericToolViewProps) {
  const { t } = useTranslation("common");
  return (
    <FieldGroup className="relative z-10 rounded-xl border p-6">
      <FieldSet>
        <FieldLegend variant="label">{title || t("toolDetail", "Tool Detail")}</FieldLegend>
        <FieldDescription>
          {t("toolDetailDesc", "This tool detail page is reserved and will be implemented next.")}
        </FieldDescription>
      </FieldSet>
    </FieldGroup>
  );
}
