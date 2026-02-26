
import {
  FieldDescription,
  FieldGroup,
  FieldLegend,
  FieldSet
} from "@/components/ui/field";

export function GenericToolView({ title, isBackToHomeTransition }) {
  return (
    <FieldGroup
      className={`relative z-10 rounded-xl border p-6 ${
        isBackToHomeTransition ? "tool-view-back-exit" : "tool-view-reveal tool-view-reveal-body"
      }`}
    >
      <FieldSet>
        <FieldLegend variant="label">{title || "Tool Detail"}</FieldLegend>
        <FieldDescription>
          This tool detail page is reserved and will be implemented next.
        </FieldDescription>
      </FieldSet>
    </FieldGroup>
  );
}
